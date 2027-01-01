import crypto from 'crypto';

const LEGACY_ADMIN_SALT = 'allientic_admin_salt_v1';
const SCRYPT_KEY_LEN = 64;

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, SCRYPT_KEY_LEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function hashLegacySha256(password: string): string {
  return crypto
    .createHash('sha256')
    .update(`${LEGACY_ADMIN_SALT}:${String(password)}`)
    .digest('hex');
}

export function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Normalizes environment values pasted into Easypanel / Docker UIs by trimming
 * accidental surrounding whitespace and stripping a single pair of matching quotes.
 */
export function normalizeEnvValue(raw: string | undefined | null): string {
  let value = String(raw ?? '').trim();
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

export function isScryptHash(stored: string | null | undefined): boolean {
  return Boolean(stored && String(stored).startsWith('scrypt$'));
}

// One-way SHA-256 digest of the legacy uncustomized starter credential (no plaintext password stored).
const LEGACY_UNCLAIMED_SEED_HASH =
  'c96dab901dc1309218199917b9ab6888f9baf4b4336a34511bdee457c8e9e0b5';

export function isUnclaimedLegacySeedCredential(parsed: any): boolean {
  if (!parsed || typeof parsed !== 'object') return true;
  const hash = String(parsed.passwordHash || '').trim();
  if (!hash) return true;
  if (parsed.claimedAt) return false;
  if (parsed.hashAlgo === 'scrypt' || hash.startsWith('scrypt$')) return false;
  return safeEqualStrings(hash, LEGACY_UNCLAIMED_SEED_HASH);
}

/**
 * Verifies a plaintext password against either a modern scrypt hash
 * (`scrypt$<saltHex>$<hashHex>`) or a legacy SHA-256 hash so existing
 * EasePanel/production admin credentials remain valid until rotated.
 */
export function verifyPasswordHash(password: string, storedHash: string | null | undefined): boolean {
  if (!password || !storedHash) return false;
  const candidate = String(password);
  const stored = String(storedHash);

  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    try {
      const derivedHex = crypto.scryptSync(candidate, salt, expectedHex.length / 2).toString('hex');
      return safeEqualStrings(derivedHex, expectedHex);
    } catch {
      return false;
    }
  }

  // Legacy SHA-256 compatibility check for pre-existing credentials
  const legacyCandidate = hashLegacySha256(candidate);
  return safeEqualStrings(legacyCandidate, stored);
}
