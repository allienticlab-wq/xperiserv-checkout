import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs, merchantAuthAccounts } from '../db/schema.ts';
import { hashPasswordScrypt, verifyPasswordHash } from './authPassword.service.ts';
import { issueCustomerSessionAsync } from './customerPortal.service.ts';
import { NotificationService } from './notification.service.ts';

let merchantAuthTableEnsured = false;

async function ensureMerchantAuthTable() {
  if (merchantAuthTableEnsured) return;
  try {
    await db.execute(
      sql`CREATE TABLE IF NOT EXISTS merchant_auth_accounts (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        company_name TEXT,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'Merchant Admin',
        status TEXT NOT NULL DEFAULT 'Active',
        welcome_email_sent BOOLEAN NOT NULL DEFAULT false,
        last_login_at TIMESTAMP DEFAULT NOW(),
        created_at TIMESTAMP DEFAULT NOW()
      )`
    );
    merchantAuthTableEnsured = true;
  } catch (err) {
    console.warn('Could not auto-ensure merchant_auth_accounts table:', err);
  }
}

function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 180;
}

export async function signupMerchantAccount(input: {
  name: string;
  email: string;
  password: string;
  companyName?: string;
  loginBaseUrl?: string;
  ipAddress?: string;
}) {
  await ensureMerchantAuthTable();

  const email = normalizeEmail(input.email);
  const name = String(input.name || '').trim().slice(0, 120);
  const companyName = String(input.companyName || '').trim().slice(0, 140) || null;
  const password = String(input.password || '');

  if (!name || name.length < 2) {
    throw new Error('Please enter your full name (at least 2 characters).');
  }
  if (!isValidEmail(email)) {
    throw new Error('Please enter a valid email address.');
  }
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  if (password.length > 200) {
    throw new Error('Password is too long.');
  }

  const existing = await db
    .select({ id: merchantAuthAccounts.id })
    .from(merchantAuthAccounts)
    .where(eq(merchantAuthAccounts.email, email));
  if (existing[0]) {
    throw new Error('An account with this email already exists. Please sign in instead.');
  }

  const passwordHash = hashPasswordScrypt(password);
  const [created] = await db
    .insert(merchantAuthAccounts)
    .values({
      email,
      name,
      companyName,
      passwordHash,
      role: 'Merchant Admin',
      status: 'Active',
      welcomeEmailSent: false,
    })
    .returning({
      id: merchantAuthAccounts.id,
      email: merchantAuthAccounts.email,
      name: merchantAuthAccounts.name,
      companyName: merchantAuthAccounts.companyName,
      role: merchantAuthAccounts.role,
      status: merchantAuthAccounts.status,
      createdAt: merchantAuthAccounts.createdAt,
    });

  const cleanBase = String(input.loginBaseUrl || 'https://checkout.allienticlab.in').replace(/\/+$/, '');
  const loginUrl = `${cleanBase}/account`;

  const welcomeResult = await NotificationService.sendWelcomeEmail({
    email: created.email,
    name: created.name,
    companyName: created.companyName || undefined,
    loginUrl,
    accountRole: created.role,
  });

  if (welcomeResult.dispatched) {
    try {
      await db
        .update(merchantAuthAccounts)
        .set({ welcomeEmailSent: true })
        .where(eq(merchantAuthAccounts.id, created.id));
    } catch {
      // non-fatal
    }
  }

  try {
    await db.insert(auditLogs).values({
      actorEmail: created.email,
      actorRole: created.role,
      action: 'MERCHANT_SIGNUP_CREATED',
      resourceType: 'merchant_auth_account',
      resourceId: String(created.id),
      ipAddress: input.ipAddress || '127.0.0.1',
      severity: 'INFO',
      detailsJson: JSON.stringify({
        companyName: created.companyName,
        welcomeEmailSent: welcomeResult.dispatched,
        welcomeVia: welcomeResult.via || null,
      }),
    });
  } catch {
    // non-fatal audit log
  }

  const session = await issueCustomerSessionAsync(created.email);

  return {
    ok: true,
    sessionToken: session.sessionToken,
    expiresAt: session.expiresAt,
    email: created.email,
    account: {
      id: created.id,
      email: created.email,
      name: created.name,
      companyName: created.companyName,
      role: created.role,
    },
    welcomeEmail: {
      sent: welcomeResult.dispatched,
      via: welcomeResult.via || null,
      message: welcomeResult.dispatched
        ? `Welcome email sent to ${created.email}.`
        : welcomeResult.error || 'Account created. Configure Brevo email settings in /admin to send welcome emails.',
    },
  };
}

export async function loginMerchantAccount(input: {
  email: string;
  password: string;
  ipAddress?: string;
}) {
  await ensureMerchantAuthTable();

  const email = normalizeEmail(input.email);
  const password = String(input.password || '');

  if (!isValidEmail(email) || !password) {
    throw new Error('Email and password are required.');
  }

  const rows = await db
    .select()
    .from(merchantAuthAccounts)
    .where(eq(merchantAuthAccounts.email, email));
  const account = rows[0];

  if (!account || account.status !== 'Active') {
    throw new Error('Invalid email or password.');
  }

  const valid = verifyPasswordHash(password, account.passwordHash);
  if (!valid) {
    try {
      await db.insert(auditLogs).values({
        actorEmail: email,
        actorRole: 'Unauthenticated',
        action: 'MERCHANT_LOGIN_FAILED',
        resourceType: 'merchant_auth_account',
        resourceId: String(account.id),
        ipAddress: input.ipAddress || '127.0.0.1',
        severity: 'WARNING',
        detailsJson: JSON.stringify({ reason: 'Invalid password' }),
      });
    } catch {
      // non-fatal
    }
    throw new Error('Invalid email or password.');
  }

  try {
    await db
      .update(merchantAuthAccounts)
      .set({ lastLoginAt: new Date() })
      .where(eq(merchantAuthAccounts.id, account.id));
  } catch {
    // non-fatal
  }

  const session = await issueCustomerSessionAsync(account.email);

  return {
    ok: true,
    sessionToken: session.sessionToken,
    expiresAt: session.expiresAt,
    email: account.email,
    account: {
      id: account.id,
      email: account.email,
      name: account.name,
      companyName: account.companyName,
      role: account.role,
    },
  };
}
