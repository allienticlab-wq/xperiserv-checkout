import crypto from 'crypto';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const VERIFICATION_TOKEN_TTL_MS = 45 * 60 * 1000; // 45 minutes
const RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_SENDS_PER_EMAIL = 5;
const MAX_SENDS_PER_IP = 15;
const MAX_VERIFY_ATTEMPTS = 5;

const SIGNING_SECRET =
  process.env.EMAIL_VERIFICATION_SECRET ||
  process.env.SESSION_SECRET ||
  crypto.randomBytes(32).toString('hex');

interface PendingOtpRecord {
  email: string;
  otpHash: string;
  salt: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
  sendTimestamps: number[];
}

const otpStore = new Map<string, PendingOtpRecord>();
const ipSendHistory = new Map<string, number[]>();

export function normalizeCheckoutEmail(raw?: string | null): string {
  return String(raw || '').trim().toLowerCase();
}

export function isValidCheckoutEmail(email: string): boolean {
  return email.length > 3 && email.length <= 160 && EMAIL_REGEX.test(email);
}

function hashOtp(otp: string, salt: string): string {
  return crypto.createHmac('sha256', SIGNING_SECRET).update(`${salt}:${otp}`).digest('hex');
}

function signTokenPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`checkout_email_verified_v1:${payloadB64}`)
    .digest('base64url');
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function pruneExpiredRecords(now: number) {
  if (otpStore.size > 5000) {
    for (const [key, rec] of otpStore.entries()) {
      if (rec.expiresAt < now && now - rec.lastSentAt > RATE_WINDOW_MS) {
        otpStore.delete(key);
      }
    }
  }
  if (ipSendHistory.size > 5000) {
    for (const [ip, times] of ipSendHistory.entries()) {
      const recent = times.filter((t) => now - t < RATE_WINDOW_MS);
      if (recent.length === 0) ipSendHistory.delete(ip);
      else ipSendHistory.set(ip, recent);
    }
  }
}

export function createCheckoutEmailOtp(
  rawEmail: string,
  clientIp = 'unknown'
):
  | {
      ok: true;
      email: string;
      otp: string;
      expiresInSeconds: number;
      cooldownSeconds: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
      retryAfterSeconds?: number;
    } {
  const now = Date.now();
  pruneExpiredRecords(now);

  const email = normalizeCheckoutEmail(rawEmail);
  if (!isValidCheckoutEmail(email)) {
    return { ok: false, status: 400, error: 'Please enter a valid email address.' };
  }

  const existing = otpStore.get(email);
  if (existing) {
    const sinceLast = now - existing.lastSentAt;
    if (sinceLast < RESEND_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - sinceLast) / 1000));
      return {
        ok: false,
        status: 429,
        error: `Please wait ${waitSec} seconds before requesting another verification code.`,
        retryAfterSeconds: waitSec,
      };
    }
    const recentEmailSends = existing.sendTimestamps.filter((t) => now - t < RATE_WINDOW_MS);
    if (recentEmailSends.length >= MAX_SENDS_PER_EMAIL) {
      return {
        ok: false,
        status: 429,
        error: 'Too many verification codes requested for this email. Please try again later.',
      };
    }
  }

  const recentIpSends = (ipSendHistory.get(clientIp) || []).filter(
    (t) => now - t < RATE_WINDOW_MS
  );
  if (recentIpSends.length >= MAX_SENDS_PER_IP) {
    return {
      ok: false,
      status: 429,
      error: 'Too many verification requests from this network. Please wait a few minutes.',
    };
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashOtp(otp, salt);

  const sendTimestamps = [
    ...(existing?.sendTimestamps.filter((t) => now - t < RATE_WINDOW_MS) || []),
    now,
  ];
  otpStore.set(email, {
    email,
    otpHash,
    salt,
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
    lastSentAt: now,
    sendTimestamps,
  });

  ipSendHistory.set(clientIp, [...recentIpSends, now]);

  return {
    ok: true,
    email,
    otp,
    expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
    cooldownSeconds: Math.round(RESEND_COOLDOWN_MS / 1000),
  };
}

export function rollbackCheckoutEmailOtpSend(rawEmail: string) {
  const email = normalizeCheckoutEmail(rawEmail);
  const existing = otpStore.get(email);
  if (!existing) return;
  existing.lastSentAt = 0;
  existing.expiresAt = 0;
  existing.sendTimestamps = existing.sendTimestamps.slice(0, -1);
}

export function verifyCheckoutEmailOtp(
  rawEmail: string,
  rawOtp: string
):
  | {
      ok: true;
      email: string;
      emailVerificationToken: string;
      expiresInSeconds: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
    } {
  const email = normalizeCheckoutEmail(rawEmail);
  const otp = String(rawOtp || '').trim();

  if (!isValidCheckoutEmail(email)) {
    return { ok: false, status: 400, error: 'Invalid email address.' };
  }
  if (!/^\d{6}$/.test(otp)) {
    return { ok: false, status: 400, error: 'Please enter the 6-digit verification code.' };
  }

  const record = otpStore.get(email);
  if (!record || record.expiresAt <= 0) {
    return {
      ok: false,
      status: 400,
      error: 'No active verification code found. Please request a new code.',
    };
  }

  const now = Date.now();
  if (now > record.expiresAt) {
    record.expiresAt = 0;
    return {
      ok: false,
      status: 400,
      error: 'Verification code has expired. Please request a new code.',
    };
  }

  if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
    record.expiresAt = 0;
    return {
      ok: false,
      status: 429,
      error: 'Too many incorrect attempts. Please request a new verification code.',
    };
  }

  const expectedHash = hashOtp(otp, record.salt);
  if (!safeEqualStrings(expectedHash, record.otpHash)) {
    record.attempts += 1;
    const remaining = Math.max(0, MAX_VERIFY_ATTEMPTS - record.attempts);
    if (remaining === 0) {
      record.expiresAt = 0;
      return {
        ok: false,
        status: 429,
        error: 'Too many incorrect attempts. Please request a new verification code.',
      };
    }
    return {
      ok: false,
      status: 400,
      error: `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
    };
  }

  // Consume OTP immediately so it cannot be replayed
  record.expiresAt = 0;
  record.otpHash = '';

  const payload = {
    email,
    iat: now,
    exp: now + VERIFICATION_TOKEN_TTL_MS,
    jti: crypto.randomBytes(8).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signTokenPayload(payloadB64);

  return {
    ok: true,
    email,
    emailVerificationToken: `${payloadB64}.${sig}`,
    expiresInSeconds: Math.round(VERIFICATION_TOKEN_TTL_MS / 1000),
  };
}

export function verifyCheckoutEmailToken(
  token: string | undefined | null,
  expectedEmail: string | undefined | null
): { valid: true; email: string } | { valid: false; error: string } {
  const email = normalizeCheckoutEmail(expectedEmail);
  if (!isValidCheckoutEmail(email)) {
    return { valid: false, error: 'Please provide a valid email address.' };
  }

  const raw = String(token || '').trim();
  if (!raw || !raw.includes('.')) {
    return {
      valid: false,
      error: 'Please verify your email address with the 6-digit verification code before completing checkout.',
    };
  }

  const parts = raw.split('.');
  if (parts.length !== 2) {
    return {
      valid: false,
      error: 'Email verification session is invalid. Please verify your email again.',
    };
  }

  const [payloadB64, providedSig] = parts;
  const expectedSig = signTokenPayload(payloadB64);
  if (!safeEqualStrings(providedSig, expectedSig)) {
    return {
      valid: false,
      error: 'Email verification signature failed. Please verify your email again.',
    };
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.email !== 'string' || typeof parsed.exp !== 'number') {
      return {
        valid: false,
        error: 'Email verification token is malformed. Please verify your email again.',
      };
    }
    if (Date.now() > parsed.exp) {
      return {
        valid: false,
        error: 'Your email verification has expired. Please request a fresh 6-digit code.',
      };
    }
    if (normalizeCheckoutEmail(parsed.email) !== email) {
      return {
        valid: false,
        error: 'The email address changed after verification. Please verify your current email address.',
      };
    }
    return { valid: true, email };
  } catch {
    return {
      valid: false,
      error: 'Email verification token could not be read. Please verify your email again.',
    };
  }
}

// ============================================================================
// Admin Portal 2-Step Login OTP Challenge Store
// ============================================================================

interface AdminLoginOtpChallenge {
  challengeId: string;
  userId: string;
  email: string;
  otpHash: string;
  salt: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

const adminOtpChallengeStore = new Map<string, AdminLoginOtpChallenge>();
const adminEmailSendHistory = new Map<string, number[]>();
const adminIpSendHistory = new Map<string, number[]>();

export function maskEmailAddress(rawEmail: string): string {
  const email = normalizeCheckoutEmail(rawEmail);
  const atIndex = email.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  if (local.length <= 2) {
    return `${local[0] || '*'}***@${domain}`;
  }
  return `${local.slice(0, 2)}***@${domain}`;
}

function pruneAdminOtpRecords(now: number) {
  if (adminOtpChallengeStore.size > 2000) {
    for (const [id, rec] of adminOtpChallengeStore.entries()) {
      if (rec.expiresAt < now) {
        adminOtpChallengeStore.delete(id);
      }
    }
  }
  if (adminEmailSendHistory.size > 2000) {
    for (const [email, times] of adminEmailSendHistory.entries()) {
      const recent = times.filter((t) => now - t < RATE_WINDOW_MS);
      if (recent.length === 0) adminEmailSendHistory.delete(email);
      else adminEmailSendHistory.set(email, recent);
    }
  }
  if (adminIpSendHistory.size > 2000) {
    for (const [ip, times] of adminIpSendHistory.entries()) {
      const recent = times.filter((t) => now - t < RATE_WINDOW_MS);
      if (recent.length === 0) adminIpSendHistory.delete(ip);
      else adminIpSendHistory.set(ip, recent);
    }
  }
}

export function createAdminLoginOtpChallenge(input: {
  email: string;
  userId: string;
  clientIp?: string;
}):
  | {
      ok: true;
      challengeId: string;
      email: string;
      maskedEmail: string;
      otp: string;
      expiresInSeconds: number;
      cooldownSeconds: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
      retryAfterSeconds?: number;
    } {
  const now = Date.now();
  pruneAdminOtpRecords(now);

  const email = normalizeCheckoutEmail(input.email);
  const userId = String(input.userId || email).trim().toLowerCase();
  const clientIp = input.clientIp || 'unknown';

  if (!isValidCheckoutEmail(email)) {
    return {
      ok: false,
      status: 400,
      error: 'A valid admin email address is required for OTP verification.',
    };
  }

  const recentEmailSends = (adminEmailSendHistory.get(email) || []).filter(
    (t) => now - t < RATE_WINDOW_MS
  );
  if (recentEmailSends.length > 0) {
    const lastEmailSend = recentEmailSends[recentEmailSends.length - 1];
    const sinceLast = now - lastEmailSend;
    if (sinceLast < RESEND_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - sinceLast) / 1000));
      return {
        ok: false,
        status: 429,
        error: `Please wait ${waitSec} seconds before requesting another admin verification code.`,
        retryAfterSeconds: waitSec,
      };
    }
  }
  if (recentEmailSends.length >= MAX_SENDS_PER_EMAIL) {
    return {
      ok: false,
      status: 429,
      error: 'Too many admin verification codes requested recently. Please wait a few minutes.',
    };
  }

  const recentIpSends = (adminIpSendHistory.get(clientIp) || []).filter(
    (t) => now - t < RATE_WINDOW_MS
  );
  if (recentIpSends.length >= MAX_SENDS_PER_IP) {
    return {
      ok: false,
      status: 429,
      error: 'Too many sign-in verification requests from this network. Please try again later.',
    };
  }

  const challengeId = crypto.randomBytes(24).toString('hex');
  const otp = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashOtp(otp, salt);

  adminOtpChallengeStore.set(challengeId, {
    challengeId,
    userId,
    email,
    otpHash,
    salt,
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
    lastSentAt: now,
  });

  adminEmailSendHistory.set(email, [...recentEmailSends, now]);
  adminIpSendHistory.set(clientIp, [...recentIpSends, now]);

  return {
    ok: true,
    challengeId,
    email,
    maskedEmail: maskEmailAddress(email),
    otp,
    expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
    cooldownSeconds: Math.round(RESEND_COOLDOWN_MS / 1000),
  };
}

export function rollbackAdminLoginOtpChallenge(challengeId: string, clientIp = 'unknown') {
  const existing = adminOtpChallengeStore.get(challengeId);
  if (!existing) return;
  adminOtpChallengeStore.delete(challengeId);

  const emailTimes = adminEmailSendHistory.get(existing.email);
  if (emailTimes && emailTimes.length > 0) {
    adminEmailSendHistory.set(existing.email, emailTimes.slice(0, -1));
  }
  const ipTimes = adminIpSendHistory.get(clientIp);
  if (ipTimes && ipTimes.length > 0) {
    adminIpSendHistory.set(clientIp, ipTimes.slice(0, -1));
  }
}

export function resendAdminLoginOtpChallenge(
  challengeId: string,
  clientIp = 'unknown'
):
  | {
      ok: true;
      challengeId: string;
      email: string;
      maskedEmail: string;
      otp: string;
      expiresInSeconds: number;
      cooldownSeconds: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
      retryAfterSeconds?: number;
    } {
  const now = Date.now();
  pruneAdminOtpRecords(now);

  const cleanId = String(challengeId || '').trim();
  const record = adminOtpChallengeStore.get(cleanId);
  if (!record || record.expiresAt <= 0) {
    return {
      ok: false,
      status: 400,
      error: 'Your sign-in verification session has expired. Please enter your password again.',
    };
  }

  const sinceLast = now - record.lastSentAt;
  if (sinceLast < RESEND_COOLDOWN_MS) {
    const waitSec = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - sinceLast) / 1000));
    return {
      ok: false,
      status: 429,
      error: `Please wait ${waitSec} seconds before requesting another verification code.`,
      retryAfterSeconds: waitSec,
    };
  }

  const recentEmailSends = (adminEmailSendHistory.get(record.email) || []).filter(
    (t) => now - t < RATE_WINDOW_MS
  );
  if (recentEmailSends.length >= MAX_SENDS_PER_EMAIL) {
    return {
      ok: false,
      status: 429,
      error: 'Too many admin verification codes requested recently. Please wait a few minutes.',
    };
  }

  const recentIpSends = (adminIpSendHistory.get(clientIp) || []).filter(
    (t) => now - t < RATE_WINDOW_MS
  );
  if (recentIpSends.length >= MAX_SENDS_PER_IP) {
    return {
      ok: false,
      status: 429,
      error: 'Too many sign-in verification requests from this network. Please try again later.',
    };
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  record.otpHash = hashOtp(otp, salt);
  record.salt = salt;
  record.expiresAt = now + OTP_TTL_MS;
  record.attempts = 0;
  record.lastSentAt = now;

  adminEmailSendHistory.set(record.email, [...recentEmailSends, now]);
  adminIpSendHistory.set(clientIp, [...recentIpSends, now]);

  return {
    ok: true,
    challengeId: record.challengeId,
    email: record.email,
    maskedEmail: maskEmailAddress(record.email),
    otp,
    expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
    cooldownSeconds: Math.round(RESEND_COOLDOWN_MS / 1000),
  };
}

export function rollbackAdminLoginOtpResend(challengeId: string, clientIp = 'unknown') {
  const existing = adminOtpChallengeStore.get(challengeId);
  if (!existing) return;
  existing.lastSentAt = 0;
  const emailTimes = adminEmailSendHistory.get(existing.email);
  if (emailTimes && emailTimes.length > 0) {
    adminEmailSendHistory.set(existing.email, emailTimes.slice(0, -1));
  }
  const ipTimes = adminIpSendHistory.get(clientIp);
  if (ipTimes && ipTimes.length > 0) {
    adminIpSendHistory.set(clientIp, ipTimes.slice(0, -1));
  }
}

export function verifyAdminLoginOtpChallenge(
  challengeId: string,
  rawOtp: string
):
  | {
      ok: true;
      userId: string;
      email: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
      email?: string;
    } {
  const cleanId = String(challengeId || '').trim();
  const otp = String(rawOtp || '').trim();

  if (!cleanId) {
    return {
      ok: false,
      status: 400,
      error: 'Sign-in verification session is missing. Please sign in with your password again.',
    };
  }
  if (!/^\d{6}$/.test(otp)) {
    return {
      ok: false,
      status: 400,
      error: 'Please enter the 6-digit verification code sent to your email.',
    };
  }

  const record = adminOtpChallengeStore.get(cleanId);
  if (!record || record.expiresAt <= 0) {
    return {
      ok: false,
      status: 400,
      error: 'Your verification session has expired or was already used. Please sign in again.',
    };
  }

  const now = Date.now();
  if (now > record.expiresAt) {
    adminOtpChallengeStore.delete(cleanId);
    return {
      ok: false,
      status: 400,
      error: 'Verification code has expired. Please request a new code or sign in again.',
      email: record.email,
    };
  }

  if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
    adminOtpChallengeStore.delete(cleanId);
    return {
      ok: false,
      status: 429,
      error: 'Too many incorrect attempts. Please sign in with your password again.',
      email: record.email,
    };
  }

  const expectedHash = hashOtp(otp, record.salt);
  if (!safeEqualStrings(expectedHash, record.otpHash)) {
    record.attempts += 1;
    const remaining = Math.max(0, MAX_VERIFY_ATTEMPTS - record.attempts);
    if (remaining === 0) {
      adminOtpChallengeStore.delete(cleanId);
      return {
        ok: false,
        status: 429,
        error: 'Too many incorrect attempts. Please sign in with your password again.',
        email: record.email,
      };
    }
    return {
      ok: false,
      status: 400,
      error: `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
      email: record.email,
    };
  }

  // Consume challenge immediately so it cannot be replayed
  const { userId, email } = record;
  adminOtpChallengeStore.delete(cleanId);

  return {
    ok: true,
    userId,
    email,
  };
}

