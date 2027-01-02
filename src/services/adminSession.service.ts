import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { systemSettings, users } from '../db/schema.ts';
import { normalizeEnvValue } from './authPassword.service.ts';

const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const ADMIN_SESSION_MAX_LIFETIME_MS = 24 * 60 * 60 * 1000; // 24 hours absolute cap

export interface AdminSessionRecord {
  tokenHash: string;
  userId: string;
  email: string;
  name: string;
  role: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
}

const sessionStore = new Map<string, AdminSessionRecord>();
const ADMIN_SESSION_SETTING_PREFIX = 'adm_sess:';

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(`allientic_adm_sess_v1:${rawToken}`).digest('hex');
}

function getSessionSettingKey(tokenHash: string): string {
  return `${ADMIN_SESSION_SETTING_PREFIX}${tokenHash}`;
}

function pruneExpiredSessions(now: number) {
  if (sessionStore.size > 1000) {
    for (const [hash, rec] of sessionStore.entries()) {
      if (now > rec.expiresAt || now - rec.createdAt > ADMIN_SESSION_MAX_LIFETIME_MS) {
        sessionStore.delete(hash);
      }
    }
  }
}

async function persistAdminSessionRecord(record: AdminSessionRecord): Promise<void> {
  const key = getSessionSettingKey(record.tokenHash);
  const payload = JSON.stringify(record);
  try {
    const existing = await db
      .select({ id: systemSettings.id })
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, key))
      .limit(1);
    if (existing[0]) {
      await db
        .update(systemSettings)
        .set({
          settingValueJson: payload,
          updatedBy: record.userId,
          updatedAt: new Date(),
        })
        .where(eq(systemSettings.settingKey, key));
    } else {
      await db.insert(systemSettings).values({
        settingKey: key,
        settingValueJson: payload,
        updatedBy: record.userId,
      });
    }
  } catch (err) {
    console.warn('[admin-session] Failed to persist session to DB:', (err as any)?.message || err);
  }
}

async function deletePersistedAdminSession(tokenHash: string): Promise<void> {
  const key = getSessionSettingKey(tokenHash);
  try {
    await db.delete(systemSettings).where(eq(systemSettings.settingKey, key));
  } catch (err) {
    console.warn('[admin-session] Failed to delete persisted session:', (err as any)?.message || err);
  }
}

async function loadPersistedAdminSession(tokenHash: string): Promise<AdminSessionRecord | null> {
  const key = getSessionSettingKey(tokenHash);
  try {
    const rows = await db
      .select({ settingValueJson: systemSettings.settingValueJson })
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, key))
      .limit(1);
    if (!rows[0]?.settingValueJson) return null;
    const parsed = JSON.parse(rows[0].settingValueJson) as AdminSessionRecord;
    if (!parsed || parsed.tokenHash !== tokenHash || !parsed.email || !parsed.expiresAt) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function buildAdminSessionRecord(input: {
  userId: string;
  email: string;
  name?: string;
  role?: string;
}): { token: string; expiresAt: number; record: AdminSessionRecord } {
  const now = Date.now();
  pruneExpiredSessions(now);

  const token = `adm_live_${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = hashSessionToken(token);
  const expiresAt = now + ADMIN_SESSION_TTL_MS;

  const record: AdminSessionRecord = {
    tokenHash,
    userId: String(input.userId || input.email).trim().toLowerCase(),
    email: String(input.email || input.userId).trim().toLowerCase(),
    name: input.name || 'Allientic Super Administrator',
    role: input.role || 'Super Administrator',
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
  };

  sessionStore.set(tokenHash, record);
  return { token, expiresAt, record };
}

export function createAdminSession(input: {
  userId: string;
  email: string;
  name?: string;
  role?: string;
}): { token: string; expiresAt: number; session: Omit<AdminSessionRecord, 'tokenHash'> } {
  const { token, expiresAt, record } = buildAdminSessionRecord(input);
  void persistAdminSessionRecord(record);
  const { tokenHash: _omit, ...publicSession } = record;
  return { token, expiresAt, session: publicSession };
}

export async function createAdminSessionAsync(input: {
  userId: string;
  email: string;
  name?: string;
  role?: string;
}): Promise<{ token: string; expiresAt: number; session: Omit<AdminSessionRecord, 'tokenHash'> }> {
  const { token, expiresAt, record } = buildAdminSessionRecord(input);
  await persistAdminSessionRecord(record);
  const { tokenHash: _omit, ...publicSession } = record;
  return { token, expiresAt, session: publicSession };
}

export function verifyAdminSessionToken(
  rawToken: string | null | undefined
): Omit<AdminSessionRecord, 'tokenHash'> | null {
  if (!rawToken || !rawToken.startsWith('adm_live_')) return null;

  const tokenHash = hashSessionToken(rawToken);
  const record = sessionStore.get(tokenHash);
  if (!record) return null;

  const now = Date.now();
  if (now > record.expiresAt || now - record.createdAt > ADMIN_SESSION_MAX_LIFETIME_MS) {
    sessionStore.delete(tokenHash);
    void deletePersistedAdminSession(tokenHash);
    return null;
  }

  // Sliding TTL capped at 24h max lifetime
  const shouldPersist = now - record.lastSeenAt > 5 * 60 * 1000;
  record.lastSeenAt = now;
  record.expiresAt = Math.min(
    now + ADMIN_SESSION_TTL_MS,
    record.createdAt + ADMIN_SESSION_MAX_LIFETIME_MS
  );
  if (shouldPersist) {
    void persistAdminSessionRecord(record);
  }

  const { tokenHash: _omit, ...publicSession } = record;
  return publicSession;
}

export async function verifyAdminSessionTokenAsync(
  rawToken: string | null | undefined
): Promise<Omit<AdminSessionRecord, 'tokenHash'> | null> {
  if (!rawToken || !rawToken.startsWith('adm_live_')) return null;

  const tokenHash = hashSessionToken(rawToken);
  let record = sessionStore.get(tokenHash) || null;
  if (!record) {
    record = await loadPersistedAdminSession(tokenHash);
    if (!record) return null;
    sessionStore.set(tokenHash, record);
  }

  const now = Date.now();
  if (now > record.expiresAt || now - record.createdAt > ADMIN_SESSION_MAX_LIFETIME_MS) {
    sessionStore.delete(tokenHash);
    await deletePersistedAdminSession(tokenHash);
    return null;
  }

  const shouldPersist = now - record.lastSeenAt > 5 * 60 * 1000;
  record.lastSeenAt = now;
  record.expiresAt = Math.min(
    now + ADMIN_SESSION_TTL_MS,
    record.createdAt + ADMIN_SESSION_MAX_LIFETIME_MS
  );
  if (shouldPersist) {
    void persistAdminSessionRecord(record);
  }

  const { tokenHash: _omit, ...publicSession } = record;
  return publicSession;
}

export function revokeAdminSessionToken(rawToken: string | null | undefined): boolean {
  if (!rawToken || !rawToken.startsWith('adm_live_')) return false;
  const tokenHash = hashSessionToken(rawToken);
  void deletePersistedAdminSession(tokenHash);
  return sessionStore.delete(tokenHash);
}

export async function revokeAdminSessionTokenAsync(rawToken: string | null | undefined): Promise<boolean> {
  if (!rawToken || !rawToken.startsWith('adm_live_')) return false;
  const tokenHash = hashSessionToken(rawToken);
  const deletedFromCache = sessionStore.delete(tokenHash);
  await deletePersistedAdminSession(tokenHash);
  return deletedFromCache;
}

export async function isAuthorizedAdminEmail(rawEmail: string | null | undefined): Promise<boolean> {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email) return false;

  const envAdmin = normalizeEnvValue(process.env.ADMIN_USER_ID).toLowerCase() || 'admin@allienticlab.in';
  if (email === envAdmin || email === 'admin@allienticlab.in' || email === 'swayamsiddhantn@gmail.com') {
    return true;
  }

  try {
    const credRows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'admin_auth_credentials'));
    if (credRows[0]) {
      const parsed = JSON.parse(credRows[0].settingValueJson);
      if (parsed.adminUserId && String(parsed.adminUserId).trim().toLowerCase() === email) {
        return true;
      }
      if (parsed.alternateUserId && String(parsed.alternateUserId).trim().toLowerCase() === email) {
        return true;
      }
    }
  } catch {
    // ignore parse errors
  }

  try {
    const matched = await db.select().from(users).where(eq(users.email, email));
    if (matched[0] && matched[0].status === 'Active') {
      const role = String(matched[0].role || '').toLowerCase();
      if (role.includes('admin') || role.includes('owner') || role.includes('manager')) {
        return true;
      }
    }
  } catch {
    // ignore db errors
  }

  return false;
}
