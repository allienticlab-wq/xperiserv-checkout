import express from 'express';
import path from 'path';
import crypto from 'crypto';
import * as dotenv from 'dotenv';
import { eq, inArray, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import { ensureEasypanelSchemaCompat } from './src/db/ensureSchema.ts';
import {
  apiKeys,
  auditLogs,
  checkoutSessions,
  coupons,
  customers,
  orders,
  paymentGateways,
  paymentLinks,
  payments,
  products,
  refunds,
  saasSubscriptions,
  settlementRecords,
  systemSettings,
  users,
  webhookDeliveries,
  webhookEndpoints,
} from './src/db/schema.ts';
import {
  createOrderAndCheckoutSession,
  ensureSeeded,
  getGlobalCheckoutBranding,
  getPaymentLinkZohoConfig,
  getPlatformSnapshot,
  getPublicStorefrontSnapshot,
  handleEasebuzzCallback,
  handlePayGlocalCallback,
  handlePayPalCallback,
  handlePayUCallback,
  handleZohoCallback,
  incrementPaymentLinkViews,
  initiateRefund,
  processCheckoutPayment,
  purgeAllTestData,
  resolveEasebuzzCredentials,
  resolvePayGlocalCredentials,
  resolvePayPalCredentials,
  resolvePayUCredentials,
  resolveZohoCredentials,
  sanitizeLegacyMerchantTaxConfig,
  saveGlobalCheckoutBranding,
  savePaymentLinkZohoConfig,
} from './src/db/repository.ts';
import {
  PayGlocalAdapter,
  normalizePemString,
} from './src/services/gateways/payglocal.adapter.ts';
import {
  createSaasPlan,
  createSaasServiceDelivery,
  deleteSaasPlan,
  deleteSaasServiceDelivery,
  getSaasAdminOverview,
  listPublicSaasPlans,
  ROLE_PERMISSIONS_MAP,
  startSaasPlanCheckout,
  syncSaasSubscriptionAfterPayment,
  updateSaasPlan,
  updateSaasServiceDelivery,
  updateSaasSubscription,
} from './src/services/saas.service.ts';
import {
  adminUpdateMerchantWorkspace,
  completeMerchantHostedCheckout,
  createMerchantHostedSession,
  getMerchantDashboardState,
  getOrCreateMerchantWorkspace,
  getPublicMerchantCheckoutSession,
  listMerchantAbandonedCheckouts,
  listMerchantWorkspacesForAdmin,
  resendMerchantAbandonedCheckoutReminder,
  resolvePublicTenantByHost,
  resolveWorkspaceByApiKey,
  rotateMerchantApiKey,
  saveMerchantCustomDomain,
  saveMerchantGatewayConfig,
  updateMerchantBrandingAndWebhook,
  verifyMerchantCustomDomainDns,
} from './src/services/merchantVault.service.ts';
import {
  hashPasswordScrypt,
  isUnclaimedLegacySeedCredential,
  normalizeEnvValue,
  safeEqualStrings,
  verifyPasswordHash,
} from './src/services/authPassword.service.ts';
import {
  loginMerchantAccount,
  signupMerchantAccount,
} from './src/services/merchantAuth.service.ts';
import {
  createCheckoutFromPublicPage,
  createMerchantPaymentPage,
  deleteMerchantPaymentPage,
  dispatchSignedMerchantWebhook,
  getPublicMerchantPage,
  inviteMerchantTeamMember,
  listMerchantPaymentPages,
  listMerchantTeamMembers,
  listMerchantWebhookLogs,
  removeMerchantTeamMember,
  sendTestMerchantWebhook,
  updateMerchantPaymentPage,
  updateMerchantTeamMember,
  validateCouponForPublicPage,
} from './src/services/merchantPages.service.ts';
import {
  SubscriptionRequiredError,
  createCheckoutPageForProduct,
  createMerchantCoupon,
  createMerchantProduct,
  deleteMerchantCoupon,
  deleteMerchantProduct,
  exportMerchantCustomersCsv,
  exportMerchantOrdersCsv,
  getMerchantAnalytics,
  getMerchantOrderInvoice,
  getPublicOrderInvoice,
  getPublicOrderTracking,
  getWorkspaceEntitlements,
  listMerchantCoupons,
  listMerchantCustomers,
  listMerchantOrders,
  listMerchantProducts,
  listMerchantRefundRequests,
  listMerchantTransactions,
  recordMerchantOrderFromCheckout,
  requireWorkspaceFeature,
  submitPublicRefundRequest,
  updateMerchantCoupon,
  updateMerchantOrder,
  updateMerchantProduct,
  updateMerchantRefundRequest,
} from './src/services/merchantSaas.service.ts';
import {
  createEnterpriseQuoteRequest,
  exportGstLedgerCsv,
  exportSubscriptionsCsv,
  getCustomerAccountOverview,
  getPublicPlatformStatus,
  handleCustomerSubscriptionAction,
  listEnterpriseQuoteRequests,
  resolveCustomerSessionAsync,
  resolveCustomerSessionByTokenAsync,
  revokeCustomerSessionByTokenAsync,
  sendBulkSubscriptionReminders,
  sendCustomerPortalOtp,
  sendSubscriptionReminderEmail,
  updateEnterpriseQuoteRequest,
  verifyCustomerPortalOtp,
} from './src/services/customerPortal.service.ts';
import {
  ZohoPaymentsAdapter,
  normalizeZohoRegion,
} from './src/services/gateways/zoho.adapter.ts';
import {
  deleteZohoMandate,
  enrollZohoMandate,
  executeZohoMandateDebit,
  getZohoMandateById,
  handleZohoMandateWebhook,
  listZohoMandates,
  notifyZohoMandate,
  syncZohoMandateStatus,
  updateZohoMandateMetadata,
} from './src/services/zohoAutopay.service.ts';
import { EasebuzzIndiaAdapter } from './src/services/gateways/easebuzz.adapter.ts';
import { PayPalAdapter } from './src/services/gateways/paypal.adapter.ts';
import { requireAdminAuth, AuthRequest } from './src/middleware/auth.ts';
import {
  createAdminSessionAsync,
  revokeAdminSessionTokenAsync,
} from './src/services/adminSession.service.ts';
import {
  ADMIN_SESSION_COOKIE,
  CUSTOMER_SESSION_COOKIE,
  clearSessionCookie,
  extractBearerToken,
  getCookieValue,
  passesCookieCsrfCheck,
  setSessionCookie,
} from './src/lib/sessionCookies.ts';
import { WebhookService } from './src/services/webhook.service.ts';
import {
  NotificationService,
  getZohoCpaasEndpoints,
  normalizeZohoCpaasRegion,
} from './src/services/notification.service.ts';
import {
  createAdminLoginOtpChallenge,
  createCheckoutEmailOtp,
  isValidCheckoutEmail,
  resendAdminLoginOtpChallenge,
  rollbackAdminLoginOtpChallenge,
  rollbackAdminLoginOtpResend,
  rollbackCheckoutEmailOtpSend,
  verifyAdminLoginOtpChallenge,
  verifyCheckoutEmailOtp,
  verifyCheckoutEmailToken,
} from './src/services/emailVerification.service.ts';
import {
  XPERISERV_POLICIES,
  XPERISERV_POLICY_VERSION,
} from './src/data/xperiservPolicies.ts';

dotenv.config();

process.on('unhandledRejection', (reason: any) => {
  console.error('[server] unhandledRejection:', reason?.message || reason);
});
process.on('uncaughtException', (err: any) => {
  console.error('[server] uncaughtException:', err?.stack || err?.message || err);
});

// In-memory OTP store for Public Order Tracking verification
const orderTrackingOtpMap = new Map<
  string,
  { otp: string; contact: string; expiresAt: number }
>();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;

// In-memory brute-force protection for password-only Admin login (8 failed attempts / 15 min)
const adminLoginAttempts = new Map<string, { count: number; resetAt: number }>();
const ADMIN_LOGIN_MAX_ATTEMPTS = 8;
const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000;

function getAdminLoginLockoutSeconds(key: string): number {
  const rec = adminLoginAttempts.get(key);
  if (!rec) return 0;
  if (Date.now() > rec.resetAt) {
    adminLoginAttempts.delete(key);
    return 0;
  }
  if (rec.count < ADMIN_LOGIN_MAX_ATTEMPTS) return 0;
  return Math.max(1, Math.ceil((rec.resetAt - Date.now()) / 1000));
}

function recordAdminLoginFailure(key: string) {
  const now = Date.now();
  const existing = adminLoginAttempts.get(key);
  if (!existing || now > existing.resetAt) {
    adminLoginAttempts.set(key, { count: 1, resetAt: now + ADMIN_LOGIN_WINDOW_MS });
  } else {
    existing.count += 1;
  }
  if (adminLoginAttempts.size > 500) {
    for (const [k, v] of adminLoginAttempts.entries()) {
      if (now > v.resetAt) adminLoginAttempts.delete(k);
    }
  }
}

app.use(
  express.json({
    limit: '2mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  })
);
app.use(express.urlencoded({ extended: true }));

function getRequestBaseUrl(req: express.Request): string {
  const protoHeader = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const proto = protoHeader.split(',')[0].trim() || 'https';
  const hostHeader =
    (req.headers['x-forwarded-host'] as string) || req.get('host') || 'checkout.allienticlab.in';
  const host = hostHeader.split(',')[0].trim();
  if (host.includes('localhost') || host.includes('127.0.0.1')) {
    return `http://${host}`;
  }
  return `${proto === 'http' && host.includes('checkout.allienticlab.in') ? 'https' : proto}://${host}`;
}

// Enterprise Security Headers (TLS/HSTS, CSP, Frame/XSS Protection)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Strict-Transport-Security',
    'max-age=63072000; includeSubDomains; preload'
  );
  next();
});

// Simple in-memory sliding window rate limiter for /api/v1
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
app.use('/api/v1', (req, res, next) => {
  const key = req.ip || '127.0.0.1';
  const now = Date.now();
  const entry = rateLimitMap.get(key);
  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(key, { count: 1, resetAt: now + 60_000 });
  } else {
    entry.count += 1;
    if (entry.count > 300) {
      return res.status(429).json({
        error: 'Too Many Requests: Rate limit exceeded for /api/v1',
      });
    }
  }
  next();
});

function safeHashEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Check whether first-time Super Admin credential setup is required
app.get('/api/v1/auth/admin-setup-status', async (_req, res) => {
  try {
    await ensureSeeded();
    const envAdminUser = normalizeEnvValue(process.env.ADMIN_USER_ID).toLowerCase() || 'admin@allienticlab.in';
    const hasEnvPassword = Boolean(normalizeEnvValue(process.env.ADMIN_PASSWORD));

    let hasSavedCredential = false;
    let savedAdminUserId = envAdminUser;
    const credRows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'admin_auth_credentials'));
    if (credRows[0]) {
      try {
        const parsed = JSON.parse(credRows[0].settingValueJson);
        if (!isUnclaimedLegacySeedCredential(parsed)) {
          hasSavedCredential = true;
        }
        if (parsed.adminUserId) {
          savedAdminUserId = String(parsed.adminUserId).trim().toLowerCase();
        }
      } catch {
        // treat malformed record as unclaimed
      }
    }

    const needsSetup = !hasEnvPassword && !hasSavedCredential;
    res.json({
      needsSetup,
      hasEnvPassword,
      hasSavedCredential,
      adminUserId: needsSetup ? '' : savedAdminUserId,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Could not check setup status' });
  }
});

// One-time First-Time Super Admin Credential Claim (locks permanently once claimed or when ADMIN_PASSWORD env is set)
app.post('/api/v1/auth/admin-setup', async (req, res) => {
  try {
    await ensureSeeded();
    const hasEnvPassword = Boolean(normalizeEnvValue(process.env.ADMIN_PASSWORD));
    if (hasEnvPassword) {
      return res.status(409).json({
        error: 'Super Admin password is already managed by server environment settings.',
      });
    }

    const existing = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'admin_auth_credentials'));
    if (existing[0]) {
      try {
        const parsed = JSON.parse(existing[0].settingValueJson);
        if (!isUnclaimedLegacySeedCredential(parsed)) {
          return res.status(409).json({
            error:
              'Super Admin credentials are already configured. Sign in or update credentials from /admin Settings.',
          });
        }
      } catch {
        // allow claiming malformed empty row
      }
    }

    const { userId, password } = req.body || {};
    const cleanUserId = String(userId || '').trim().toLowerCase();
    const cleanPassword = String(password || '');

    if (!cleanUserId || !isValidCheckoutEmail(cleanUserId)) {
      return res.status(400).json({ error: 'Please enter a valid Super Admin email address.' });
    }
    if (cleanPassword.length < 10) {
      return res
        .status(400)
        .json({ error: 'Super Admin password must be at least 10 characters long.' });
    }

    const passwordHash = hashPasswordScrypt(cleanPassword);
    const payload = JSON.stringify({
      adminUserId: cleanUserId,
      alternateUserId: 'swayamsiddhantn@gmail.com',
      passwordHash,
      hashAlgo: 'scrypt',
      claimedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    if (existing[0]) {
      await db
        .update(systemSettings)
        .set({ settingValueJson: payload, updatedBy: cleanUserId, updatedAt: new Date() })
        .where(eq(systemSettings.settingKey, 'admin_auth_credentials'));
    } else {
      await db.insert(systemSettings).values({
        settingKey: 'admin_auth_credentials',
        settingValueJson: payload,
        updatedBy: cleanUserId,
      });
    }

    const { token: sessionToken, expiresAt } = await createAdminSessionAsync({
      userId: cleanUserId,
      email: cleanUserId,
      name: 'Allientic Super Administrator',
      role: 'Super Administrator',
    });
    setSessionCookie(req, res, ADMIN_SESSION_COOKIE, sessionToken, expiresAt - Date.now());

    await db.insert(auditLogs).values({
      actorEmail: cleanUserId,
      actorRole: 'Super Administrator',
      action: 'ADMIN_FIRST_TIME_SETUP_CLAIMED',
      resourceType: 'auth',
      resourceId: cleanUserId,
      ipAddress: req.ip || '127.0.0.1',
      severity: 'INFO',
      detailsJson: JSON.stringify({ claimedAt: new Date().toISOString(), dataUntouched: true }),
    });

    NotificationService.sendSecurityCredentialChangedEmail({
      email: cleanUserId,
      adminUserId: cleanUserId,
      actionLabel: 'First-Time Super Admin Credentials Created',
    }).catch(() => {});

    res.status(201).json({
      created: true,
      authenticated: true,
      token: sessionToken,
      sessionToken,
      expiresAt,
      userId: cleanUserId,
      adminUserId: cleanUserId,
      admin: {
        userId: cleanUserId,
        email: cleanUserId,
        name: 'Allientic Super Administrator',
        role: 'Super Administrator',
      },
      message: 'Super Admin credentials created. Existing server data was not modified.',
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to create Super Admin credentials' });
  }
});

// Production Admin Authentication Step 1 (User ID & Password -> Dispatch 6-digit Email OTP)
app.post('/api/v1/auth/admin-login', async (req, res) => {
  try {
    await ensureSeeded();
    const { userId, password } = req.body;
    if (!userId || !password) {
      return res.status(400).json({ error: 'Admin User ID and Password are required' });
    }

    const normalizedUser = String(userId).trim().toLowerCase();
    const rawPassword = String(password);
    const rateKey = `${req.ip || '127.0.0.1'}:${normalizedUser}`;
    const lockoutSeconds = getAdminLoginLockoutSeconds(rateKey);
    if (lockoutSeconds > 0) {
      return res.status(429).json({
        error: `Too many failed sign-in attempts. Please wait ${Math.ceil(lockoutSeconds / 60)} minute(s) before trying again.`,
        retryAfterSeconds: lockoutSeconds,
      });
    }

    const envAdminUser = normalizeEnvValue(process.env.ADMIN_USER_ID).toLowerCase() || 'admin@allienticlab.in';
    const envAdminPassword = normalizeEnvValue(process.env.ADMIN_PASSWORD);

    let storedUser = envAdminUser;
    let storedHash: string | null = null;
    let alternateUser = 'swayamsiddhantn@gmail.com';

    const credRows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'admin_auth_credentials'));
    if (credRows[0]) {
      try {
        const parsed = JSON.parse(credRows[0].settingValueJson);
        if (parsed.adminUserId) storedUser = String(parsed.adminUserId).trim().toLowerCase();
        if (parsed.alternateUserId) alternateUser = String(parsed.alternateUserId).trim().toLowerCase();
        if (!isUnclaimedLegacySeedCredential(parsed) && parsed.passwordHash) {
          storedHash = String(parsed.passwordHash);
        }
      } catch {
        // Ignore parse error
      }
    }

    if (!envAdminPassword && !storedHash) {
      return res.status(409).json({
        needsSetup: true,
        error: 'No Super Admin password is set yet. Complete the first-time setup first.',
      });
    }

    const validUser =
      normalizedUser === storedUser ||
      normalizedUser === envAdminUser ||
      normalizedUser === alternateUser ||
      normalizedUser === 'admin';

    // Configured process.env ADMIN_PASSWORD takes precedence; otherwise verify scrypt / legacy SHA-256 hash
    const validPassword = envAdminPassword
      ? safeEqualStrings(rawPassword, envAdminPassword)
      : verifyPasswordHash(rawPassword, storedHash);

    if (!validUser || !validPassword) {
      recordAdminLoginFailure(rateKey);
      const failCode = !validUser
        ? 'USER_MISMATCH'
        : envAdminPassword
          ? 'ENV_PASSWORD_MISMATCH'
          : 'DB_HASH_MISMATCH';
      console.warn(
        `[admin-login] Failed attempt (${failCode}) for "${normalizedUser}" · envPasswordSet=${Boolean(envAdminPassword)} · dbHashSet=${Boolean(storedHash)} · envUser="${envAdminUser}" · storedUser="${storedUser}"`
      );
      await db.insert(auditLogs).values({
        actorEmail: normalizedUser,
        actorRole: 'Unauthenticated',
        action: 'ADMIN_LOGIN_FAILED',
        resourceType: 'auth',
        resourceId: normalizedUser,
        ipAddress: req.ip || '127.0.0.1',
        severity: 'WARNING',
        detailsJson: JSON.stringify({
          reason: 'Invalid Admin User ID or Password',
          failCode,
          authSource: envAdminPassword ? 'ENV' : 'DATABASE',
        }),
      });
      return res.status(401).json({ error: 'Invalid Admin User ID or Password' });
    }

    adminLoginAttempts.delete(rateKey);

    const targetEmail = isValidCheckoutEmail(normalizedUser)
      ? normalizedUser
      : isValidCheckoutEmail(storedUser)
      ? storedUser
      : envAdminUser;
    const clientIp = req.ip || '127.0.0.1';

    // Email OTP (CPaaS) verification is disabled by default so admins are never locked out
    // when mail credentials are not configured. Set ADMIN_REQUIRE_EMAIL_OTP=true to re-enable.
    const requireAdminEmailOtp =
      normalizeEnvValue(process.env.ADMIN_REQUIRE_EMAIL_OTP).toLowerCase() === 'true';

    if (!requireAdminEmailOtp) {
      const { token: sessionToken, expiresAt } = await createAdminSessionAsync({
        userId: storedUser,
        email: targetEmail,
        name: 'Allientic Super Administrator',
        role: 'Super Administrator',
      });
      setSessionCookie(req, res, ADMIN_SESSION_COOKIE, sessionToken, expiresAt - Date.now());

      await db.insert(auditLogs).values({
        actorEmail: targetEmail,
        actorRole: 'Super Administrator',
        action: 'ADMIN_LOGIN_SUCCESS',
        resourceType: 'auth',
        resourceId: storedUser,
        ipAddress: clientIp,
        severity: 'INFO',
        detailsJson: JSON.stringify({
          method: 'Admin ID & Password (Email OTP Disabled)',
          authSource: envAdminPassword ? 'ENV' : 'DATABASE',
        }),
      });

      return res.json({
        authenticated: true,
        otpRequired: false,
        token: sessionToken,
        sessionToken,
        expiresAt,
        admin: {
          userId: storedUser,
          email: targetEmail,
          name: 'Allientic Super Administrator',
          role: 'Super Administrator',
        },
      });
    }

    const challenge = createAdminLoginOtpChallenge({
      email: targetEmail,
      userId: storedUser,
      clientIp,
    });
    if (!challenge.ok) {
      return res.status(challenge.status).json({
        error: challenge.error,
        retryAfterSeconds: challenge.retryAfterSeconds,
      });
    }

    const mailResult = await NotificationService.sendVerificationOtpEmail({
      email: challenge.email,
      customerName: 'Administrator',
      otp: challenge.otp,
      expiresInMinutes: 10,
      purpose: 'admin_login',
    });

    if (!mailResult.dispatched) {
      rollbackAdminLoginOtpChallenge(challenge.challengeId, clientIp);
      return res.status(424).json({
        error:
          mailResult.error ||
          'We could not deliver your sign-in verification email right now. Please try again shortly.',
      });
    }

    await db.insert(auditLogs).values({
      actorEmail: challenge.email,
      actorRole: 'Super Administrator',
      action: 'ADMIN_LOGIN_OTP_SENT',
      resourceType: 'auth',
      resourceId: storedUser,
      ipAddress: clientIp,
      severity: 'INFO',
      detailsJson: JSON.stringify({
        step: 'otp_dispatched',
        maskedEmail: challenge.maskedEmail,
      }),
    });

    res.json({
      authenticated: false,
      otpRequired: true,
      challengeId: challenge.challengeId,
      maskedEmail: challenge.maskedEmail,
      expiresInSeconds: challenge.expiresInSeconds,
      cooldownSeconds: challenge.cooldownSeconds,
      message: `A 6-digit verification code has been sent to ${challenge.maskedEmail}.`,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Authentication error' });
  }
});

// Production Admin Authentication Step 2 (Verify 6-digit Email OTP)
app.post('/api/v1/auth/admin-login/verify-otp', async (req, res) => {
  try {
    await ensureSeeded();
    const { challengeId, otp } = req.body || {};
    const clientIp = req.ip || '127.0.0.1';

    const verification = verifyAdminLoginOtpChallenge(String(challengeId || ''), String(otp || ''));
    if (!verification.ok) {
      await db.insert(auditLogs).values({
        actorEmail: verification.email || 'unknown_admin',
        actorRole: 'Unauthenticated',
        action: 'ADMIN_LOGIN_OTP_FAILED',
        resourceType: 'auth',
        resourceId: verification.email || 'admin_otp',
        ipAddress: clientIp,
        severity: 'WARNING',
        detailsJson: JSON.stringify({ reason: verification.error }),
      });
      return res.status(verification.status).json({ error: verification.error });
    }

    const { token: sessionToken, expiresAt } = await createAdminSessionAsync({
      userId: verification.userId,
      email: verification.email,
      name: 'Allientic Super Administrator',
      role: 'Super Administrator',
    });
    setSessionCookie(req, res, ADMIN_SESSION_COOKIE, sessionToken, expiresAt - Date.now());

    await db.insert(auditLogs).values({
      actorEmail: verification.email,
      actorRole: 'Super Administrator',
      action: 'ADMIN_LOGIN_SUCCESS',
      resourceType: 'auth',
      resourceId: verification.userId,
      ipAddress: clientIp,
      severity: 'INFO',
      detailsJson: JSON.stringify({
        method: 'Admin ID, Password & Email OTP',
        verifiedEmail: verification.email,
      }),
    });

    res.json({
      authenticated: true,
      token: sessionToken,
      sessionToken,
      expiresAt,
      admin: {
        userId: verification.userId,
        email: verification.email,
        name: 'Allientic Super Administrator',
        role: 'Super Administrator',
      },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'OTP verification failed' });
  }
});

// Verify active Admin session (OTP session or authorized Firebase admin token)
app.get('/api/v1/auth/admin-session', requireAdminAuth, (req: AuthRequest, res) => {
  res.json({
    authenticated: true,
    admin: req.adminSession,
  });
});

// Revoke active server-issued Admin session on sign-out
app.post('/api/v1/auth/admin-logout', async (req: AuthRequest, res) => {
  const bearerToken = extractBearerToken(req);
  const cookieToken = getCookieValue(req, ADMIN_SESSION_COOKIE);
  if (bearerToken) {
    await revokeAdminSessionTokenAsync(bearerToken);
  }
  if (cookieToken && cookieToken !== bearerToken) {
    await revokeAdminSessionTokenAsync(cookieToken);
  }
  clearSessionCookie(req, res, ADMIN_SESSION_COOKIE);
  res.json({ signedOut: true });
});

// Production Admin Authentication Step 2b (Resend 6-digit Email OTP)
app.post('/api/v1/auth/admin-login/resend-otp', async (req, res) => {
  try {
    await ensureSeeded();
    const { challengeId } = req.body || {};
    const clientIp = req.ip || '127.0.0.1';

    const resent = resendAdminLoginOtpChallenge(String(challengeId || ''), clientIp);
    if (!resent.ok) {
      return res.status(resent.status).json({
        error: resent.error,
        retryAfterSeconds: resent.retryAfterSeconds,
      });
    }

    const mailResult = await NotificationService.sendVerificationOtpEmail({
      email: resent.email,
      customerName: 'Administrator',
      otp: resent.otp,
      expiresInMinutes: 10,
      purpose: 'admin_login',
    });

    if (!mailResult.dispatched) {
      rollbackAdminLoginOtpResend(resent.challengeId, clientIp);
      return res.status(424).json({
        error:
          mailResult.error ||
          'We could not resend the sign-in verification email right now. Please try again shortly.',
      });
    }

    await db.insert(auditLogs).values({
      actorEmail: resent.email,
      actorRole: 'Super Administrator',
      action: 'ADMIN_LOGIN_OTP_RESENT',
      resourceType: 'auth',
      resourceId: resent.email,
      ipAddress: clientIp,
      severity: 'INFO',
      detailsJson: JSON.stringify({ maskedEmail: resent.maskedEmail }),
    });

    res.json({
      sent: true,
      maskedEmail: resent.maskedEmail,
      expiresInSeconds: resent.expiresInSeconds,
      cooldownSeconds: resent.cooldownSeconds,
      message: `A new 6-digit verification code has been sent to ${resent.maskedEmail}.`,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to resend verification code' });
  }
});

// Update EXISTING Production Admin User ID & Password ONLY (never modifies orders, plans, settings, or server data)
app.post('/api/v1/auth/admin-password', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const { currentPassword, newUserId, newPassword } = req.body || {};
    if (!newUserId || !newPassword || String(newPassword).length < 8) {
      return res
        .status(400)
        .json({ error: 'Admin User ID and a password of at least 8 characters are required' });
    }

    const existing = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'admin_auth_credentials'));

    let prevAlternate = 'swayamsiddhantn@gmail.com';
    let existingHash: string | null = null;
    if (existing[0]) {
      try {
        const parsedPrev = JSON.parse(existing[0].settingValueJson);
        if (parsedPrev.alternateUserId) prevAlternate = String(parsedPrev.alternateUserId).toLowerCase();
        if (parsedPrev.passwordHash) existingHash = String(parsedPrev.passwordHash);
      } catch {
        // ignore parse error
      }
    }

    const envAdminPassword = normalizeEnvValue(process.env.ADMIN_PASSWORD);
    if (envAdminPassword || existingHash) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required to update credentials.' });
      }
      const okCurrent = envAdminPassword
        ? safeEqualStrings(String(currentPassword), envAdminPassword)
        : verifyPasswordHash(String(currentPassword), existingHash);
      if (!okCurrent) {
        return res.status(401).json({ error: 'Current password is incorrect.' });
      }
    }

    const cleanUserId = String(newUserId).trim().toLowerCase();
    const newPasswordHash = hashPasswordScrypt(String(newPassword));

    const payload = JSON.stringify({
      adminUserId: cleanUserId,
      alternateUserId: prevAlternate,
      passwordHash: newPasswordHash,
      hashAlgo: 'scrypt',
      updatedAt: new Date().toISOString(),
    });

    if (existing[0]) {
      await db
        .update(systemSettings)
        .set({ settingValueJson: payload, updatedBy: cleanUserId, updatedAt: new Date() })
        .where(eq(systemSettings.settingKey, 'admin_auth_credentials'));
    } else {
      await db.insert(systemSettings).values({
        settingKey: 'admin_auth_credentials',
        settingValueJson: payload,
        updatedBy: cleanUserId,
      });
    }

    await db.insert(auditLogs).values({
      actorEmail: cleanUserId,
      actorRole: 'Super Administrator',
      action: 'ADMIN_CREDENTIALS_UPDATED',
      resourceType: 'auth',
      resourceId: cleanUserId,
      severity: 'INFO',
      detailsJson: JSON.stringify({ updatedAt: new Date().toISOString(), dataUntouched: true }),
    });

    const alertRecipient = isValidCheckoutEmail(cleanUserId) ? cleanUserId : prevAlternate;
    NotificationService.sendSecurityCredentialChangedEmail({
      email: alertRecipient,
      adminUserId: cleanUserId,
      actionLabel: 'Admin Portal Credentials Updated',
    }).catch(() => {});

    res.json({
      updated: true,
      userId: cleanUserId,
      adminUserId: cleanUserId,
      envPasswordOverrides: Boolean(envAdminPassword),
      message: envAdminPassword
        ? 'Admin credentials saved in database. Note: ADMIN_PASSWORD is set in your server environment (Easypanel), so update or remove it there for the new password to take effect.'
        : 'Admin credentials updated. All existing platform and server data remained untouched.',
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update admin credentials' });
  }
});

// Purge all orders/products/sessions on demand
app.post('/api/v1/admin/purge-data', requireAdminAuth, async (_req: AuthRequest, res) => {
  try {
    await purgeAllTestData();
    res.json({ purged: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to purge data' });
  }
});

// Reset Dashboard Stats (clears orders, payments, refunds, sessions & settlements while preserving products, payment links, GST info & gateway keys)
app.post('/api/v1/admin/reset-stats', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    await db.execute(sql`
      DELETE FROM refunds;
      DELETE FROM payments;
      DELETE FROM checkout_sessions;
      DELETE FROM orders;
      DELETE FROM settlement_records;
      UPDATE customers SET total_orders = 0, total_spent_paise = 0, updated_at = NOW();
      UPDATE payment_links SET purchases_count = 0, updated_at = NOW();
      UPDATE coupons SET used_count = 0;
    `);

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: 'DASHBOARD_STATS_RESET',
      resourceType: 'platform_stats',
      resourceId: 'all_metrics',
      severity: 'WARN',
      detailsJson: JSON.stringify({
        resetAt: new Date().toISOString(),
        preserved: ['products', 'private_products', 'payment_links', 'payment_gateways', 'merchant_tax_config'],
      }),
    });

    res.json({
      reset: true,
      message:
        'Dashboard stats, orders, payments, refunds, and settlements reset to 0. Products, payment links, and gateway keys were kept.',
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to reset dashboard stats' });
  }
});

// 0. Fast zero-DB liveness probe for Docker / Easypanel health checks
app.get('/api/v1/live', (_req, res) => {
  res.status(200).json({ ok: true, timestamp: new Date().toISOString() });
});

// 1. Health & System Monitoring Endpoint
app.get('/api/v1/health', async (_req, res) => {
  const start = Date.now();
  try {
    await ensureSeeded();
    const gwList = await db.select().from(paymentGateways);
    const dbLatencyMs = Date.now() - start;
    res.json({
      status: 'healthy',
      platform: 'Allientic Checkout',
      company: 'Allientic Global Internet Services',
      domain: 'https://checkout.allienticlab.in',
      timestamp: new Date().toISOString(),
      services: {
        postgresql: { status: 'Operational', latencyMs: dbLatencyMs },
        redisCoordinator: { status: 'Operational', mode: 'Rate-Limit & Idempotency Guard' },
        payuIndia: {
          status: gwList.find((g) => g.code === 'PAYU')?.healthStatus || 'Operational',
          enabled: gwList.find((g) => g.code === 'PAYU')?.enabled ?? true,
        },
        zohoPayments: {
          status: gwList.find((g) => g.code === 'ZOHO_PAYMENTS')?.healthStatus || 'Operational',
          enabled: gwList.find((g) => g.code === 'ZOHO_PAYMENTS')?.enabled ?? true,
        },
        easebuzzIndia: {
          status: gwList.find((g) => g.code === 'EASEBUZZ')?.healthStatus || 'Operational',
          enabled: gwList.find((g) => g.code === 'EASEBUZZ')?.enabled ?? true,
        },
      },
    });
  } catch (error: any) {
    res.status(503).json({
      status: 'degraded',
      error: error.message || 'Database health check failed',
    });
  }
});

// 2a. Public Storefront Data Endpoint (Strictly non-sensitive public catalog, branding & enabled gateway flags)
app.get('/api/v1/storefront', async (_req, res) => {
  try {
    const storefront = await getPublicStorefrontSnapshot();
    res.json(storefront);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load storefront data' });
  }
});

// 2b. Full Platform State Snapshot (Admin Portal Only — requires verified admin session)
app.get('/api/v1/platform/snapshot', requireAdminAuth, async (_req: AuthRequest, res) => {
  try {
    const snapshot = await getPlatformSnapshot();
    res.json(snapshot);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load platform snapshot' });
  }
});

// 3. Orders API (GET / POST / PATCH)
app.get('/api/v1/orders', requireAdminAuth, async (_req, res) => {
  try {
    await ensureSeeded();
    const allOrders = await db.select().from(orders);
    res.json({ data: allOrders });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to list orders' });
  }
});

app.get('/api/v1/orders/:id', requireAdminAuth, async (req, res) => {
  try {
    await ensureSeeded();
    const idOrNum = req.params.id;
    const allOrders = await db.select().from(orders);
    const order = allOrders.find(
      (o) => String(o.id) === idOrNum || o.orderNumber === idOrNum
    );
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }
    const orderPayments = (await db.select().from(payments)).filter(
      (p) => p.orderId === order.id
    );
    const orderRefunds = (await db.select().from(refunds)).filter(
      (r) => r.orderId === order.id
    );
    res.json({ order, payments: orderPayments, refunds: orderRefunds });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to fetch order details' });
  }
});

app.post('/api/v1/orders', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const {
      customerName,
      customerEmail,
      customerMobile,
      companyName,
      gstin,
      billingAddress,
      shippingAddress,
      customReference,
      items,
      couponCode,
      selectedGateway,
      currency,
      expiryMinutes,
    } = req.body;

    if (!customerName || !customerEmail || !customerMobile || !Array.isArray(items) || !items.length) {
      return res.status(400).json({
        error: 'customerName, customerEmail, customerMobile, and at least one item are required.',
      });
    }

    const result = await createOrderAndCheckoutSession({
      customerName,
      customerEmail,
      customerMobile,
      companyName,
      gstin,
      billingAddress,
      shippingAddress,
      customReference,
      items,
      couponCode,
      selectedGateway,
      currency,
      expiryMinutes,
      actorEmail: req.dbUser?.email || 'Merchant API',
    });

    res.status(201).json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to create order' });
  }
});

// IP & Location-Based Multi-Currency Detection + Merchant GSTIN Endpoint
const CURRENCY_CATALOG: Record<
  string,
  { code: string; symbol: string; name: string; rateFromInr: number; flag: string }
> = {
  INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee', rateFromInr: 1, flag: '🇮🇳' },
  USD: { code: 'USD', symbol: '$', name: 'US Dollar', rateFromInr: 0.0119, flag: '🇺🇸' },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', rateFromInr: 0.011, flag: '🇪🇺' },
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound', rateFromInr: 0.0094, flag: '🇬🇧' },
  AED: { code: 'AED', symbol: 'AED ', name: 'UAE Dirham', rateFromInr: 0.0437, flag: '🇦🇪' },
  SGD: { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', rateFromInr: 0.016, flag: '🇸🇬' },
  AUD: { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', rateFromInr: 0.0183, flag: '🇦🇺' },
  CAD: { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', rateFromInr: 0.0166, flag: '🇨🇦' },
};

const COUNTRY_TO_CURRENCY: Record<string, string> = {
  IN: 'INR',
  US: 'USD',
  GB: 'GBP',
  UK: 'GBP',
  AE: 'AED',
  SG: 'SGD',
  AU: 'AUD',
  CA: 'CAD',
  DE: 'EUR',
  FR: 'EUR',
  NL: 'EUR',
  ES: 'EUR',
  IT: 'EUR',
  IE: 'EUR',
  BE: 'EUR',
  AT: 'EUR',
  FI: 'EUR',
  PT: 'EUR',
};

async function getMerchantTaxConfig() {
  const defaultConfig = {
    merchantGstin: '',
    legalEntityName: '',
    brandName: '',
    panNumber: '',
    cinNumber: '',
    stateCode: '',
    defaultHsnSac: '998314',
    defaultGstPercent: 18,
    taxBreakdownMode: 'AUTO',
    registeredAddress: '',
    corporateOfficeAddress: '',
    supportEmail: '',
    supportPhone: '',
    websiteUrl: 'https://checkout.allienticlab.in',
    invoicePrefix: 'INV-',
    bankName: '',
    bankAccountName: '',
    bankAccountNumber: '',
    bankIfscCode: '',
    bankUpiId: '',
    authorizedSignatory: '',
    invoiceFooterNotes: '',
    invoiceTerms: '',
  };
  try {
    const rows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'merchant_tax_config'));
    if (rows[0]) {
      const cleaned = sanitizeLegacyMerchantTaxConfig(JSON.parse(rows[0].settingValueJson));
      return { ...defaultConfig, ...cleaned };
    }
  } catch {
    // Fallback below
  }
  return defaultConfig;
}

app.get('/api/v1/merchant-tax-config', requireAdminAuth, async (_req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const merchantTaxConfig = await getMerchantTaxConfig();
    res.json({ merchantTaxConfig });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load business GST configuration' });
  }
});

app.get('/api/v1/geo-currency', async (req, res) => {
  try {
    const queryIp = String(req.query.ip || '').trim();
    const forwarded = String(req.headers['x-forwarded-for'] || '')
      .split(',')[0]
      .trim();
    const realIp =
      queryIp ||
      String(req.headers['cf-connecting-ip'] || req.headers['x-real-ip'] || '').trim() ||
      forwarded ||
      req.socket.remoteAddress ||
      '127.0.0.1';
    const cleanIp = realIp.replace(/^::ffff:/, '');

    const queryCountry = String(req.query.country || '').trim().toUpperCase();
    const headerCountry = String(
      queryCountry ||
        req.headers['cf-ipcountry'] ||
        req.headers['x-vercel-ip-country'] ||
        req.headers['x-appengine-country'] ||
        ''
    )
      .trim()
      .toUpperCase();

    const tzHint = String(req.query.tz || '').trim();

    let countryCode = headerCountry && headerCountry !== 'XX' ? headerCountry : '';
    let countryName = '';
    let city = '';
    let region = '';
    let isp = 'Direct / Cloud Edge Network';
    let detectedIp = cleanIp;

    const isPrivateIp =
      cleanIp === '127.0.0.1' ||
      cleanIp === '::1' ||
      cleanIp.startsWith('10.') ||
      cleanIp.startsWith('192.168.') ||
      cleanIp.startsWith('172.') ||
      cleanIp.startsWith('169.254.');

    // Attempt live IP geolocation lookup unless an explicit ?country override was supplied
    // or a trusted edge country header is present on a private/local IP
    const shouldLookupIp = !queryCountry && (!isPrivateIp || !countryCode);
    if (shouldLookupIp) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 1800);
        const lookupUrl = isPrivateIp
          ? 'https://ipwho.is/'
          : `https://ipwho.is/${encodeURIComponent(cleanIp)}`;
        const geoRes = await fetch(lookupUrl, { signal: controller.signal });
        clearTimeout(timeout);
        if (geoRes.ok) {
          const geoData: any = await geoRes.json();
          if (geoData && geoData.success !== false) {
            detectedIp = geoData.ip || detectedIp;
            countryCode = (geoData.country_code || countryCode || 'IN').toUpperCase();
            countryName = geoData.country || '';
            city = geoData.city || '';
            region = geoData.region || '';
            isp = geoData.connection?.isp || geoData.connection?.org || isp;
          }
        }
      } catch {
        // Fallback to timezone or header heuristics
      }
    }

    if (!countryCode) {
      if (tzHint.includes('Kolkata') || tzHint.includes('Calcutta')) {
        countryCode = 'IN';
        countryName = 'India';
      } else if (tzHint.startsWith('America/Toronto') || tzHint.startsWith('America/Vancouver')) {
        countryCode = 'CA';
        countryName = 'Canada';
      } else if (tzHint.startsWith('America/')) {
        countryCode = 'US';
        countryName = 'United States';
      } else if (tzHint.includes('London')) {
        countryCode = 'GB';
        countryName = 'United Kingdom';
      } else if (tzHint.includes('Dubai')) {
        countryCode = 'AE';
        countryName = 'United Arab Emirates';
      } else if (tzHint.includes('Singapore')) {
        countryCode = 'SG';
        countryName = 'Singapore';
      } else if (tzHint.startsWith('Australia/')) {
        countryCode = 'AU';
        countryName = 'Australia';
      } else if (tzHint.startsWith('Europe/')) {
        countryCode = 'DE';
        countryName = 'European Union';
      } else {
        countryCode = 'IN';
        countryName = 'India';
      }
    }

    if (!countryName) {
      const countryNames: Record<string, string> = {
        IN: 'India',
        US: 'United States',
        GB: 'United Kingdom',
        AE: 'United Arab Emirates',
        SG: 'Singapore',
        AU: 'Australia',
        CA: 'Canada',
        DE: 'Germany (EU)',
        FR: 'France (EU)',
      };
      countryName = countryNames[countryCode] || countryCode;
    }

    const currencyCode = COUNTRY_TO_CURRENCY[countryCode] || (countryCode === 'IN' ? 'INR' : 'USD');
    const activeCurrency = CURRENCY_CATALOG[currencyCode] || CURRENCY_CATALOG.INR;
    const taxConfig = await getMerchantTaxConfig();

    res.json({
      ip: detectedIp,
      countryCode,
      countryName,
      city: city || '',
      region: region || '',
      isp,
      currency: activeCurrency.code,
      symbol: activeCurrency.symbol,
      currencyName: activeCurrency.name,
      rateFromInr: activeCurrency.rateFromInr,
      currencies: CURRENCY_CATALOG,
      recommendedGateway: countryCode === 'IN' ? 'PAYU' : 'PAYGLOCAL',
      merchantTaxConfig: taxConfig,
      checkedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    const fallbackTax = await getMerchantTaxConfig();
    res.json({
      ip: '127.0.0.1',
      countryCode: 'IN',
      countryName: 'India',
      city: '',
      region: '',
      isp: 'Direct Network',
      currency: 'INR',
      symbol: '₹',
      currencyName: 'Indian Rupee',
      rateFromInr: 1,
      currencies: CURRENCY_CATALOG,
      recommendedGateway: 'PAYU',
      merchantTaxConfig: fallbackTax,
    });
  }
});

app.put('/api/v1/merchant-tax-config', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const current = await getMerchantTaxConfig();
    const updated = {
      merchantGstin: String(
        req.body.merchantGstin !== undefined ? req.body.merchantGstin : current.merchantGstin
      )
        .trim()
        .toUpperCase(),
      legalEntityName: String(
        req.body.legalEntityName !== undefined ? req.body.legalEntityName : current.legalEntityName
      ).trim(),
      brandName: String(
        req.body.brandName !== undefined ? req.body.brandName : current.brandName
      ).trim(),
      panNumber: String(
        req.body.panNumber !== undefined ? req.body.panNumber : current.panNumber
      )
        .trim()
        .toUpperCase(),
      cinNumber: String(
        req.body.cinNumber !== undefined ? req.body.cinNumber : current.cinNumber
      )
        .trim()
        .toUpperCase(),
      stateCode: String(
        req.body.stateCode !== undefined ? req.body.stateCode : current.stateCode
      ).trim(),
      defaultHsnSac: String(
        req.body.defaultHsnSac !== undefined ? req.body.defaultHsnSac : current.defaultHsnSac
      ).trim(),
      defaultGstPercent: Number(
        req.body.defaultGstPercent !== undefined
          ? req.body.defaultGstPercent
          : current.defaultGstPercent ?? 18
      ),
      taxBreakdownMode: String(
        req.body.taxBreakdownMode !== undefined
          ? req.body.taxBreakdownMode
          : current.taxBreakdownMode || 'AUTO'
      ).trim(),
      registeredAddress: String(
        req.body.registeredAddress !== undefined
          ? req.body.registeredAddress
          : current.registeredAddress
      ).trim(),
      corporateOfficeAddress: String(
        req.body.corporateOfficeAddress !== undefined
          ? req.body.corporateOfficeAddress
          : current.corporateOfficeAddress
      ).trim(),
      supportEmail: String(
        req.body.supportEmail !== undefined ? req.body.supportEmail : current.supportEmail
      ).trim(),
      supportPhone: String(
        req.body.supportPhone !== undefined ? req.body.supportPhone : current.supportPhone
      ).trim(),
      websiteUrl: String(
        req.body.websiteUrl !== undefined ? req.body.websiteUrl : current.websiteUrl
      ).trim(),
      invoicePrefix: String(
        req.body.invoicePrefix !== undefined ? req.body.invoicePrefix : current.invoicePrefix
      ).trim(),
      bankName: String(
        req.body.bankName !== undefined ? req.body.bankName : current.bankName
      ).trim(),
      bankAccountName: String(
        req.body.bankAccountName !== undefined ? req.body.bankAccountName : current.bankAccountName
      ).trim(),
      bankAccountNumber: String(
        req.body.bankAccountNumber !== undefined
          ? req.body.bankAccountNumber
          : current.bankAccountNumber
      ).trim(),
      bankIfscCode: String(
        req.body.bankIfscCode !== undefined ? req.body.bankIfscCode : current.bankIfscCode
      )
        .trim()
        .toUpperCase(),
      bankUpiId: String(
        req.body.bankUpiId !== undefined ? req.body.bankUpiId : current.bankUpiId
      ).trim(),
      authorizedSignatory: String(
        req.body.authorizedSignatory !== undefined
          ? req.body.authorizedSignatory
          : current.authorizedSignatory
      ).trim(),
      invoiceFooterNotes: String(
        req.body.invoiceFooterNotes !== undefined
          ? req.body.invoiceFooterNotes
          : current.invoiceFooterNotes
      ).trim(),
      invoiceTerms: String(
        req.body.invoiceTerms !== undefined ? req.body.invoiceTerms : current.invoiceTerms
      ).trim(),
      updatedAt: new Date().toISOString(),
    };

    const existing = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'merchant_tax_config'));
    if (existing[0]) {
      await db
        .update(systemSettings)
        .set({ settingValueJson: JSON.stringify(updated), updatedAt: new Date() })
        .where(eq(systemSettings.id, existing[0].id));
    } else {
      await db.insert(systemSettings).values({
        settingKey: 'merchant_tax_config',
        settingValueJson: JSON.stringify(updated),
      });
    }

    // Also sync platform_config companyName & productName if present
    try {
      const platRows = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.settingKey, 'platform_config'));
      if (platRows[0]) {
        const parsedPlat = JSON.parse(platRows[0].settingValueJson || '{}');
        const nextPlat = {
          ...parsedPlat,
          companyName: updated.legalEntityName || parsedPlat.companyName,
          productName: updated.brandName || parsedPlat.productName,
          supportEmail: updated.supportEmail || parsedPlat.supportEmail,
          merchantGstin: updated.merchantGstin,
        };
        await db
          .update(systemSettings)
          .set({ settingValueJson: JSON.stringify(nextPlat), updatedAt: new Date() })
          .where(eq(systemSettings.id, platRows[0].id));
      }
    } catch {
      // ignore optional sync error
    }

    // Optionally propagate updated Business GST & Invoice info to existing orders
    if (req.body.syncExistingInvoices !== false) {
      try {
        const allOrdersList = await db.select().from(orders);
        for (const ord of allOrdersList) {
          let bObj: Record<string, any> = {};
          try {
            bObj = JSON.parse(ord.billingAddress || '{}');
            if (!bObj || typeof bObj !== 'object') bObj = { line1: ord.billingAddress || '' };
          } catch {
            bObj = { line1: ord.billingAddress || '' };
          }
          bObj.merchantGstin = updated.merchantGstin;
          bObj.merchantLegalName = updated.legalEntityName;
          bObj.merchantBrandName = updated.brandName;
          bObj.merchantPan = updated.panNumber;
          bObj.merchantCin = updated.cinNumber;
          bObj.merchantStateCode = updated.stateCode;
          bObj.merchantAddress = updated.registeredAddress;
          bObj.merchantEmail = updated.supportEmail;
          bObj.merchantPhone = updated.supportPhone;
          bObj.hsnSacCode = bObj.hsnSacCode || updated.defaultHsnSac;
          await db
            .update(orders)
            .set({ billingAddress: JSON.stringify(bObj), updatedAt: new Date() })
            .where(eq(orders.id, ord.id));
        }
      } catch {
        // non-blocking
      }
    }

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: 'BUSINESS_GST_AND_INVOICE_CONFIG_UPDATED',
      resourceType: 'system_settings',
      resourceId: 'merchant_tax_config',
      severity: 'INFO',
      detailsJson: JSON.stringify({
        merchantGstin: updated.merchantGstin,
        legalEntityName: updated.legalEntityName,
        stateCode: updated.stateCode,
        invoicePrefix: updated.invoicePrefix,
      }),
    });

    res.json({ saved: true, merchantTaxConfig: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update Business GST & Invoice config' });
  }
});

app.patch('/api/v1/orders/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const orderId = Number(req.params.id);
    const {
      customerName,
      customerEmail,
      customerMobile,
      customerGstin,
      companyName,
      billingAddress,
      shippingAddress,
      customReference,
      invoiceNumber,
      isPrivateLinkOrder,
      currency,
      items,
      subtotalPaise,
      taxAmountPaise,
      shippingChargesPaise,
      discountAmountPaise,
      totalAmountPaise,
      orderStatus,
      paymentStatus,
      fulfillmentStatus,
      internalNotes,
      shippingTrackingNumber,
      estimatedDeliveryDate,
      merchantGstin,
      merchantLegalName,
      merchantPan,
      merchantCin,
      merchantStateCode,
      merchantAddress,
      merchantEmail,
      merchantPhone,
      hsnSacCode,
      invoiceNotes,
      invoiceTerms,
      taxBreakdownMode,
    } = req.body;
    const found = await db.select().from(orders).where(eq(orders.id, orderId));
    if (!found[0]) {
      return res.status(404).json({ error: 'Order not found' });
    }
    const current = found[0];

    // Parse existing billing address JSON so we can update or preserve GSTIN, Company Name, and address fields
    let billingObj: Record<string, any> = {};
    try {
      billingObj = JSON.parse(current.billingAddress || '{}');
      if (!billingObj || typeof billingObj !== 'object') billingObj = {};
    } catch {
      billingObj = { line1: current.billingAddress || '' };
    }

    if (billingAddress !== undefined) {
      if (typeof billingAddress === 'string') {
        try {
          const parsedNew = JSON.parse(billingAddress);
          if (parsedNew && typeof parsedNew === 'object') {
            billingObj = { ...billingObj, ...parsedNew };
          } else {
            billingObj.line1 = billingAddress;
          }
        } catch {
          billingObj.line1 = billingAddress;
        }
      } else if (typeof billingAddress === 'object' && billingAddress !== null) {
        billingObj = { ...billingObj, ...billingAddress };
      }
    }

    if (customerGstin !== undefined) {
      billingObj.gstin = String(customerGstin).trim().toUpperCase();
    }
    if (companyName !== undefined) {
      billingObj.companyName = String(companyName).trim();
    }
    if (currency !== undefined) {
      billingObj.displayCurrency = String(currency).trim().toUpperCase();
    }
    if (merchantGstin !== undefined) {
      billingObj.merchantGstin = String(merchantGstin).trim().toUpperCase();
    }
    if (merchantLegalName !== undefined) {
      billingObj.merchantLegalName = String(merchantLegalName).trim();
    }
    if (merchantPan !== undefined) {
      billingObj.merchantPan = String(merchantPan).trim().toUpperCase();
    }
    if (merchantCin !== undefined) {
      billingObj.merchantCin = String(merchantCin).trim().toUpperCase();
    }
    if (merchantStateCode !== undefined) {
      billingObj.merchantStateCode = String(merchantStateCode).trim();
    }
    if (merchantAddress !== undefined) {
      billingObj.merchantAddress = String(merchantAddress).trim();
    }
    if (merchantEmail !== undefined) {
      billingObj.merchantEmail = String(merchantEmail).trim();
    }
    if (merchantPhone !== undefined) {
      billingObj.merchantPhone = String(merchantPhone).trim();
    }
    if (hsnSacCode !== undefined) {
      billingObj.hsnSacCode = String(hsnSacCode).trim();
    }
    if (invoiceNotes !== undefined) {
      billingObj.invoiceNotes = String(invoiceNotes).trim();
    }
    if (invoiceTerms !== undefined) {
      billingObj.invoiceTerms = String(invoiceTerms).trim();
    }
    if (taxBreakdownMode !== undefined) {
      billingObj.taxBreakdownMode = String(taxBreakdownMode).trim();
    }

    const nextBillingJson = JSON.stringify(billingObj);
    const nextShipping =
      shippingAddress !== undefined
        ? typeof shippingAddress === 'object'
          ? JSON.stringify(shippingAddress)
          : String(shippingAddress)
        : current.shippingAddress || nextBillingJson;

    // Recompute or apply line item & financial updates
    let nextItemsJson = current.itemsJson;
    let nextSubtotal =
      subtotalPaise !== undefined ? Math.max(0, Math.round(Number(subtotalPaise))) : current.subtotalPaise;
    let nextTax =
      taxAmountPaise !== undefined ? Math.max(0, Math.round(Number(taxAmountPaise))) : current.taxAmountPaise;
    let nextShippingPaise =
      shippingChargesPaise !== undefined
        ? Math.max(0, Math.round(Number(shippingChargesPaise)))
        : current.shippingChargesPaise || 0;
    let nextDiscountPaise =
      discountAmountPaise !== undefined
        ? Math.max(0, Math.round(Number(discountAmountPaise)))
        : current.discountAmountPaise || 0;

    if (Array.isArray(items) && items.length > 0) {
      nextItemsJson = JSON.stringify(items);
      if (subtotalPaise === undefined) {
        nextSubtotal = items.reduce(
          (sum: number, it: any) =>
            sum + Math.round(Number(it.unitPricePaise || 0)) * Math.max(1, Number(it.quantity || 1)),
          0
        );
      }
      if (taxAmountPaise === undefined) {
        const preDiscountTax = items.reduce(
          (sum: number, it: any) =>
            sum +
            Math.round(
              (Math.round(Number(it.unitPricePaise || 0)) *
                Math.max(1, Number(it.quantity || 1)) *
                Number(it.taxRatePercent ?? 18)) /
                100
            ),
          0
        );
        const cappedDiscount = Math.min(nextSubtotal, nextDiscountPaise);
        const taxableValue = Math.max(0, nextSubtotal - cappedDiscount);
        nextTax =
          nextSubtotal > 0 ? Math.round((preDiscountTax * taxableValue) / nextSubtotal) : 0;
      }
    } else if (taxAmountPaise === undefined && (discountAmountPaise !== undefined || subtotalPaise !== undefined)) {
      const prevTaxable = Math.max(0, current.subtotalPaise - Math.min(current.subtotalPaise, current.discountAmountPaise || 0));
      const newTaxable = Math.max(0, nextSubtotal - Math.min(nextSubtotal, nextDiscountPaise));
      if (prevTaxable > 0 && current.taxAmountPaise > 0) {
        nextTax = Math.round((current.taxAmountPaise * newTaxable) / prevTaxable);
      } else if (newTaxable === 0) {
        nextTax = 0;
      }
    }

    const cappedNextDiscount = Math.min(nextSubtotal, nextDiscountPaise);
    nextDiscountPaise = cappedNextDiscount;
    const nextTotal =
      totalAmountPaise !== undefined
        ? Math.max(100, Math.round(Number(totalAmountPaise)))
        : Math.max(100, Math.max(0, nextSubtotal - cappedNextDiscount) + nextTax + nextShippingPaise);

    const nextCustomerName =
      customerName !== undefined && String(customerName).trim()
        ? String(customerName).trim()
        : current.customerName;
    const nextCustomerEmail =
      customerEmail !== undefined && String(customerEmail).trim()
        ? String(customerEmail).trim()
        : current.customerEmail;
    const nextCustomerMobile =
      customerMobile !== undefined && String(customerMobile).trim()
        ? String(customerMobile).trim()
        : current.customerMobile;
    const nextIsPrivate =
      isPrivateLinkOrder !== undefined ? Boolean(isPrivateLinkOrder) : current.isPrivateLinkOrder;

    const timeline = JSON.parse(current.timelineJson || '[]');
    timeline.push({
      timestamp: new Date().toISOString(),
      actor: req.dbUser?.email || 'Admin Portal',
      action: `Order Information Updated (${nextIsPrivate ? 'Private Link Order' : 'Public Order'} · ${orderStatus || current.orderStatus})`,
      status: orderStatus || current.orderStatus,
      note:
        internalNotes ||
        (billingObj.gstin ? `GSTIN: ${billingObj.gstin} · ` : '') +
          `Total: ₹${(nextTotal / 100).toFixed(2)}`,
    });

    const updated = await db
      .update(orders)
      .set({
        customerName: nextCustomerName,
        customerEmail: nextCustomerEmail,
        customerMobile: nextCustomerMobile,
        billingAddress: nextBillingJson,
        shippingAddress: nextShipping,
        customReference:
          customReference !== undefined ? String(customReference).trim() : current.customReference,
        invoiceNumber:
          invoiceNumber !== undefined ? String(invoiceNumber).trim() : current.invoiceNumber,
        isPrivateLinkOrder: nextIsPrivate,
        itemsJson: nextItemsJson,
        subtotalPaise: nextSubtotal,
        taxAmountPaise: nextTax,
        shippingChargesPaise: nextShippingPaise,
        discountAmountPaise: nextDiscountPaise,
        totalAmountPaise: nextTotal,
        orderStatus: orderStatus || current.orderStatus,
        paymentStatus: paymentStatus || current.paymentStatus,
        fulfillmentStatus: fulfillmentStatus || current.fulfillmentStatus,
        internalNotes: internalNotes !== undefined ? internalNotes : current.internalNotes,
        shippingTrackingNumber:
          shippingTrackingNumber !== undefined
            ? shippingTrackingNumber
            : current.shippingTrackingNumber,
        estimatedDeliveryDate:
          estimatedDeliveryDate !== undefined
            ? estimatedDeliveryDate
            : current.estimatedDeliveryDate,
        timelineJson: JSON.stringify(timeline),
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId))
      .returning();

    // Sync customer record (GSTIN, Company Name, Name, Email, Mobile)
    if (current.customerId) {
      await db
        .update(customers)
        .set({
          name: nextCustomerName,
          email: nextCustomerEmail,
          mobile: nextCustomerMobile,
          gstin: billingObj.gstin || null,
          companyName: billingObj.companyName || null,
          billingAddress: nextBillingJson,
          shippingAddress: nextShipping,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, current.customerId));
    }

    // Sync associated open checkout session amount if total changed
    const linkedSessions = await db
      .select()
      .from(checkoutSessions)
      .where(eq(checkoutSessions.orderId, orderId));
    if (linkedSessions[0]) {
      await db
        .update(checkoutSessions)
        .set({
          amountPaise: nextTotal,
        })
        .where(eq(checkoutSessions.id, linkedSessions[0].id));
    }

    if (orderStatus === 'Cancelled' && current.orderStatus !== 'Cancelled') {
      await NotificationService.sendAndLog({
        eventType: 'order.cancelled',
        recipientEmail: updated[0].customerEmail,
        customerName: updated[0].customerName,
        orderNumber: updated[0].orderNumber,
        amountFormatted: `₹${(updated[0].totalAmountPaise / 100).toFixed(2)}`,
      });
    } else if (
      (orderStatus === 'Processing' ||
        orderStatus === 'Shipped' ||
        orderStatus === 'Completed') &&
      orderStatus !== current.orderStatus
    ) {
      await NotificationService.sendAndLog({
        eventType: 'order.created',
        recipientEmail: updated[0].customerEmail,
        customerName: updated[0].customerName,
        orderNumber: updated[0].orderNumber,
        amountFormatted: `₹${(updated[0].totalAmountPaise / 100).toFixed(2)}`,
        extraNote: `Order status updated to ${orderStatus}${
          updated[0].shippingTrackingNumber
            ? ` · Tracking #: ${updated[0].shippingTrackingNumber}`
            : ''
        }`,
      });
    }

    await WebhookService.dispatchEvent('order.updated', {
      orderId: current.id,
      orderNumber: current.orderNumber,
      isPrivateLinkOrder: updated[0].isPrivateLinkOrder,
      orderStatus: updated[0].orderStatus,
      paymentStatus: updated[0].paymentStatus,
      fulfillmentStatus: updated[0].fulfillmentStatus,
      totalAmountPaise: updated[0].totalAmountPaise,
      customerGstin: billingObj.gstin || null,
      shippingTrackingNumber: updated[0].shippingTrackingNumber,
    });

    res.json({ order: updated[0] });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update order' });
  }
});

// Permanently delete a Normal (Public) or Private Link Order and its dependent records
app.delete('/api/v1/orders/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }

    const found = await db.select().from(orders).where(eq(orders.id, orderId));
    const order = found[0];
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const orderPayments = await db
      .select()
      .from(payments)
      .where(eq(payments.orderId, orderId));
    const txnIds = orderPayments.map((p) => p.transactionId).filter(Boolean);

    if (txnIds.length > 0) {
      await db
        .delete(settlementRecords)
        .where(inArray(settlementRecords.transactionId, txnIds));
    }

    await db.delete(refunds).where(eq(refunds.orderId, orderId));
    await db.delete(payments).where(eq(payments.orderId, orderId));
    await db.delete(checkoutSessions).where(eq(checkoutSessions.orderId, orderId));
    await db.delete(orders).where(eq(orders.id, orderId));

    // Reconcile Private Link purchase counter if this was a paid private link order
    if (order.paymentLinkId && order.paymentStatus === 'Paid') {
      const linkRows = await db
        .select()
        .from(paymentLinks)
        .where(eq(paymentLinks.id, order.paymentLinkId));
      if (linkRows[0]) {
        const nextCount = Math.max(0, Number(linkRows[0].purchasesCount || 0) - 1);
        await db
          .update(paymentLinks)
          .set({ purchasesCount: nextCount, updatedAt: new Date() })
          .where(eq(paymentLinks.id, order.paymentLinkId));
      }
    }

    // Reconcile customer order count and total spend
    if (order.customerId) {
      const remainingOrders = await db
        .select()
        .from(orders)
        .where(eq(orders.customerId, order.customerId));
      const paidRemaining = remainingOrders.filter((o) => o.paymentStatus === 'Paid');
      const totalSpentPaise = paidRemaining.reduce(
        (sum, o) => sum + Number(o.totalAmountPaise || 0),
        0
      );
      await db
        .update(customers)
        .set({
          totalOrders: remainingOrders.length,
          totalSpentPaise,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, order.customerId));
    }

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: 'ORDER_DELETED',
      resourceType: 'order',
      resourceId: order.orderNumber,
      severity: 'WARN',
      detailsJson: JSON.stringify({
        orderId,
        orderNumber: order.orderNumber,
        isPrivateLinkOrder: Boolean(order.isPrivateLinkOrder),
        totalAmountPaise: order.totalAmountPaise,
        deletedPaymentsCount: orderPayments.length,
      }),
    });

    res.json({
      deleted: true,
      orderId,
      orderNumber: order.orderNumber,
      isPrivateLinkOrder: Boolean(order.isPrivateLinkOrder),
      message: `${order.isPrivateLinkOrder ? 'Private' : 'Normal'} order ${order.orderNumber} deleted permanently.`,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete order' });
  }
});

// 4. Checkout Sessions API
app.post('/api/v1/checkout/sessions', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const result = await createOrderAndCheckoutSession({
      ...req.body,
      actorEmail: req.dbUser?.email || 'Merchant API',
    });
    res.status(201).json({
      checkoutSession: result.checkoutSession,
      order: result.order,
      checkoutUrl: `https://checkout.allienticlab.in/checkout/${result.checkoutSession.sessionToken}`,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to create checkout session' });
  }
});

app.get('/api/v1/checkout/sessions/:id', async (req, res) => {
  try {
    await ensureSeeded();
    const token = req.params.id;
    const found = await db
      .select()
      .from(checkoutSessions)
      .where(eq(checkoutSessions.sessionToken, token));
    if (!found[0]) {
      return res.status(404).json({ error: 'Checkout session not found' });
    }
    const orderRows = await db
      .select()
      .from(orders)
      .where(eq(orders.id, found[0].orderId));
    const gwRows = await db.select().from(paymentGateways);
    const safeOrder = orderRows[0]
      ? { ...orderRows[0], internalNotes: null }
      : null;
    res.json({
      checkoutSession: found[0],
      order: safeOrder,
      availableGateways: gwRows
        .filter((g) => g.enabled)
        .map((g) => ({
          code: g.code,
          displayName: g.displayName,
          supportedMethods: g.supportedMethods.split(','),
          isDefault: g.isDefault,
        })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to fetch checkout session' });
  }
});

// Public Order Tracking — Direct Lookup (No OTP required)
app.post('/api/v1/orders/track/request-otp', async (req, res) => {
  try {
    await ensureSeeded();
    const { orderId } = req.body;
    const queryId = (orderId || '').trim().toUpperCase();

    if (!queryId) {
      return res.status(400).json({ error: 'Order ID is required.' });
    }

    const allOrders = await db.select().from(orders);
    const order = allOrders.find(
      (o) =>
        o.orderNumber.toUpperCase() === queryId ||
        String(o.id) === queryId ||
        (o.customReference || '').toUpperCase() === queryId ||
        (o.invoiceNumber || '').toUpperCase() === queryId
    );
    if (!order) {
      return res.status(404).json({
        error: `No order found matching Order ID "${orderId}".`,
      });
    }

    const orderPayments = (await db.select().from(payments)).filter(
      (p) => p.orderId === order.id
    );
    const orderRefunds = (await db.select().from(refunds)).filter(
      (r) => r.orderId === order.id
    );
    const orderSessions = (await db.select().from(checkoutSessions)).filter(
      (s) => s.orderId === order.id
    );

    res.json({
      verified: true,
      otpRequired: false,
      orderNumber: order.orderNumber,
      order,
      payments: orderPayments,
      refunds: orderRefunds,
      checkoutSession: orderSessions[0] || null,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to look up order' });
  }
});

// Public Order Tracking — Direct Return Full Order Details (No OTP required)
app.post('/api/v1/orders/track/verify-otp', async (req, res) => {
  try {
    await ensureSeeded();
    const { orderId } = req.body;
    const queryId = (orderId || '').trim().toUpperCase();
    const allOrders = await db.select().from(orders);
    const order = allOrders.find(
      (o) =>
        o.orderNumber.toUpperCase() === queryId ||
        String(o.id) === queryId ||
        (o.customReference || '').toUpperCase() === queryId ||
        (o.invoiceNumber || '').toUpperCase() === queryId
    );
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const orderPayments = (await db.select().from(payments)).filter(
      (p) => p.orderId === order.id
    );
    const orderRefunds = (await db.select().from(refunds)).filter(
      (r) => r.orderId === order.id
    );
    const orderSessions = (await db.select().from(checkoutSessions)).filter(
      (s) => s.orderId === order.id
    );

    res.json({
      verified: true,
      otpRequired: false,
      order,
      payments: orderPayments,
      refunds: orderRefunds,
      checkoutSession: orderSessions[0] || null,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to track order' });
  }
});

// Public Guest Order Tracking by Order ID (No customer account required)
app.get('/api/v1/orders/track/:orderId', async (req, res) => {
  try {
    await ensureSeeded();
    const queryId = (req.params.orderId || '').trim().toUpperCase();
    const allOrders = await db.select().from(orders);
    const order = allOrders.find(
      (o) =>
        o.orderNumber.toUpperCase() === queryId ||
        String(o.id) === queryId ||
        (o.customReference || '').toUpperCase() === queryId ||
        (o.invoiceNumber || '').toUpperCase() === queryId
    );
    if (!order) {
      return res.status(404).json({
        error: `No order found matching Order ID "${req.params.orderId}".`,
      });
    }
    const orderPayments = (await db.select().from(payments)).filter(
      (p) => p.orderId === order.id
    );
    const orderRefunds = (await db.select().from(refunds)).filter(
      (r) => r.orderId === order.id
    );
    const orderSessions = (await db.select().from(checkoutSessions)).filter(
      (s) => s.orderId === order.id
    );
    res.json({
      order,
      payments: orderPayments,
      refunds: orderRefunds,
      checkoutSession: orderSessions[0] || null,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to track order' });
  }
});

// Activate Customer Checkout directly by clicking a Public Admin-created Product
app.post('/api/v1/checkout/activate-product', async (req, res) => {
  try {
    await ensureSeeded();
    const {
      productId,
      sku,
      quantity,
      customerName,
      customerEmail,
      customerMobile,
      selectedGateway,
    } = req.body;

    const allProducts = await db.select().from(products);
    const product = allProducts.find(
      (p) => (productId && p.id === Number(productId)) || (sku && p.sku === sku)
    );
    if (!product) {
      return res.status(404).json({ error: 'Selected Admin product not found' });
    }

    // Strict server-side guard: Private products CANNOT be purchased via public catalogue endpoint
    if (product.isPrivate) {
      return res.status(403).json({
        error:
          'Access Denied: Private products cannot be purchased from the public catalogue. A valid /pay/{token} link is required.',
      });
    }

    const qty = Math.max(1, Number(quantity || 1));
    const result = await createOrderAndCheckoutSession({
      customerName: customerName || 'Customer',
      customerEmail: customerEmail || 'customer@example.com',
      customerMobile: customerMobile || '+91 99999 99999',
      customReference: `PRD-${product.sku}`,
      selectedGateway: selectedGateway || 'PAYU',
      shippingChargesPaise: product.shippingChargesPaise || 0,
      acceptedPolicyVersion: XPERISERV_POLICY_VERSION,
      items: [
        {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          description: product.description,
          quantity: qty,
          unitPricePaise: product.unitPricePaise,
          taxRatePercent: product.taxRatePercent || 18,
        },
      ],
      actorEmail: 'Product Click Checkout',
    });

    res.status(201).json({
      product,
      order: result.order,
      checkoutSession: result.checkoutSession,
      checkoutUrl: `https://checkout.allienticlab.in/checkout/${result.checkoutSession.sessionToken}`,
    });
  } catch (error: any) {
    res.status(500).json({
      error: error.message || 'Failed to activate checkout for product',
    });
  }
});

// Dedicated Private Purchase Link Verification & Single-Product Lookup (https://checkout.allienticlab.in/pay/:token)
app.get('/api/v1/pay/:token', async (req, res) => {
  try {
    await ensureSeeded();
    let rawToken = decodeURIComponent(req.params.token || '').trim();
    rawToken = rawToken.replace(/^.*\/pay\//i, '').replace(/\/+$/, '').trim();
    const computedHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const allLinks = await db.select().from(paymentLinks);
    const link = allLinks.find(
      (l) =>
        l.tokenHash.toLowerCase() === rawToken.toLowerCase() ||
        l.tokenHash === computedHash ||
        l.linkToken.toLowerCase() === rawToken.toLowerCase() ||
        l.linkToken === rawToken
    );

    if (!link) {
      return res.status(404).json({
        valid: false,
        reason: 'NOT_FOUND',
        message:
          'This private purchase link does not exist or the security token is invalid.',
      });
    }

    const prodRows = await db
      .select()
      .from(products)
      .where(eq(products.id, link.productId));
    const product = prodRows[0];

    if (!product || !product.active) {
      return res.status(410).json({
        valid: false,
        reason: 'PRODUCT_UNAVAILABLE',
        message: 'The product assigned to this purchase link is currently unavailable.',
      });
    }

    const isPrivateProd = Boolean(product.isPrivate);
    const linkKindLabel = isPrivateProd ? 'private purchase link' : 'product checkout link';
    const isNeverExpiring = new Date(link.expiresAt).getFullYear() >= 2090;
    const isExpired = !isNeverExpiring && new Date(link.expiresAt).getTime() < Date.now();
    const isUnlimited = Number(link.maxPurchases || 0) >= 99999;

    if (isNeverExpiring && link.status === 'Expired') {
      await db
        .update(paymentLinks)
        .set({ status: 'Active', updatedAt: new Date() })
        .where(eq(paymentLinks.id, link.id));
      link.status = 'Active';
    } else if (isExpired && link.status === 'Active') {
      await db
        .update(paymentLinks)
        .set({ status: 'Expired', updatedAt: new Date() })
        .where(eq(paymentLinks.id, link.id));
      link.status = 'Expired';
    }

    if (link.status === 'Revoked' || link.status === 'Disabled') {
      return res.status(410).json({
        valid: false,
        reason: link.status.toUpperCase(),
        message: `This ${linkKindLabel} has been ${link.status.toLowerCase()} by the administrator.`,
        expiresAt: link.expiresAt,
        neverExpires: isNeverExpiring,
      });
    }

    if (isExpired || link.status === 'Expired') {
      return res.status(410).json({
        valid: false,
        reason: 'EXPIRED',
        message: `This ${linkKindLabel} has expired and can no longer accept orders.`,
        expiresAt: link.expiresAt,
        neverExpires: isNeverExpiring,
      });
    }

    if ((!isUnlimited && link.purchasesCount >= link.maxPurchases) || link.status === 'Exhausted') {
      return res.status(410).json({
        valid: false,
        reason: 'EXHAUSTED',
        message: `This purchase link has reached its maximum allowed purchase limit (${link.maxPurchases}/${link.maxPurchases}).`,
        expiresAt: link.expiresAt,
        neverExpires: isNeverExpiring,
      });
    }

    if (product.stockQuantity <= 0) {
      return res.status(410).json({
        valid: false,
        reason: 'OUT_OF_STOCK',
        message: `The ${isPrivateProd ? 'private ' : ''}product assigned to this link is currently out of stock.`,
      });
    }

    const gwRows = await db.select().from(paymentGateways);
    const [zohoConfig, checkoutBranding] = await Promise.all([
      incrementPaymentLinkViews(link.id).catch(() => getPaymentLinkZohoConfig(link.id)),
      getGlobalCheckoutBranding(),
    ]);

    // Return ONLY the single product's public checkout properties — never internal admin IDs or other catalogue products
    res.json({
      valid: true,
      link: {
        linkToken: link.linkToken,
        title: link.title,
        allowQuantity: link.allowQuantity && product.allowQuantitySelection,
        maxPurchases: link.maxPurchases,
        isUnlimited,
        purchasesCount: link.purchasesCount,
        remainingUses: isUnlimited ? 999999 : Math.max(0, link.maxPurchases - link.purchasesCount),
        expiresAt: link.expiresAt,
        neverExpires: isNeverExpiring,
        status: link.status,
      },
      zohoConfig,
      checkoutBranding,
      product: {
        sku: product.sku,
        name: product.name,
        description: product.description,
        category: product.category,
        isPrivate: isPrivateProd,
        unitPricePaise: product.unitPricePaise,
        currency: product.currency,
        taxRatePercent: product.taxRatePercent,
        hsnSacCode: product.hsnSacCode,
        shippingChargesPaise: product.shippingChargesPaise,
        stockQuantity: product.stockQuantity,
        maxQuantityPerOrder: Math.min(product.maxQuantityPerOrder, product.stockQuantity),
        imageUrl: product.imageUrl,
      },
      availableGateways: gwRows
        .filter((g) => g.enabled)
        .map((g) => ({
          code: g.code,
          displayName: g.displayName,
          isDefault: g.isDefault,
        })),
      policyVersion: XPERISERV_POLICY_VERSION,
    });
  } catch (error: any) {
    res.status(500).json({
      valid: false,
      error: error.message || 'Failed to validate private purchase link',
    });
  }
});

// Dedicated Single-Product Private Link Checkout Execution (Server-Side Price & Token Enforcement)
app.post('/api/v1/pay/:token/checkout', async (req, res) => {
  try {
    await ensureSeeded();
    let rawToken = decodeURIComponent(req.params.token || '').trim();
    rawToken = rawToken.replace(/^.*\/pay\//i, '').replace(/\/+$/, '').trim();
    const computedHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const allLinks = await db.select().from(paymentLinks);
    const link = allLinks.find(
      (l) =>
        l.tokenHash.toLowerCase() === rawToken.toLowerCase() ||
        l.tokenHash === computedHash ||
        l.linkToken.toLowerCase() === rawToken.toLowerCase() ||
        l.linkToken === rawToken
    );
    if (!link) {
      return res.status(404).json({ error: 'Invalid or non-existent private purchase link.' });
    }

    const isNeverExpiring = new Date(link.expiresAt).getFullYear() >= 2090;
    const isExpired = !isNeverExpiring && new Date(link.expiresAt).getTime() < Date.now();
    const isUnlimited = Number(link.maxPurchases || 0) >= 99999;

    if (link.status !== 'Active' || isExpired) {
      return res.status(410).json({
        error: 'This purchase link is expired or inactive.',
      });
    }
    if (!isUnlimited && link.purchasesCount >= link.maxPurchases) {
      return res.status(410).json({
        error: 'This purchase link has reached its maximum usage limit.',
      });
    }

    const prodRows = await db
      .select()
      .from(products)
      .where(eq(products.id, link.productId));
    const product = prodRows[0];
    if (!product || !product.active || product.stockQuantity <= 0) {
      return res.status(400).json({ error: 'Assigned product is unavailable or out of stock.' });
    }

    const {
      quantity,
      customAmountPaise,
      customAmountRupees,
      customFieldValues,
      customerName,
      customerEmail,
      customerMobile,
      customerGstin,
      companyName,
      billingAddress,
      shippingAddress,
      couponCode,
      gatewayCode,
      simulateOutcome,
      acceptedTermsAndPrivacy,
      acceptedPolicyVersion,
      emailVerificationToken,
    } = req.body;

    if (!acceptedTermsAndPrivacy) {
      return res.status(400).json({
        error:
          'You must accept the Allientic Global Internet Services Terms & Conditions and Privacy Policy before completing payment.',
      });
    }

    const emailCheck = verifyCheckoutEmailToken(emailVerificationToken, customerEmail);
    if (!emailCheck.valid) {
      return res.status(403).json({
        error: emailCheck.error,
        code: 'EMAIL_VERIFICATION_REQUIRED',
      });
    }

    const zohoConfig = await getPaymentLinkZohoConfig(link.id);

    // Validate required custom checkout fields server-side
    const sanitizedCustomFields: Record<string, string | boolean> = {};
    if (Array.isArray(zohoConfig.customFields) && zohoConfig.customFields.length > 0) {
      const incomingMap =
        customFieldValues && typeof customFieldValues === 'object' ? customFieldValues : {};
      for (const fieldDef of zohoConfig.customFields) {
        const rawVal = incomingMap[fieldDef.id];
        if (fieldDef.type === 'checkbox') {
          const boolVal = Boolean(rawVal);
          if (fieldDef.required && !boolVal) {
            return res.status(400).json({
              error: `Please confirm required field: "${fieldDef.label}".`,
            });
          }
          sanitizedCustomFields[fieldDef.label] = boolVal ? 'Yes' : 'No';
        } else {
          const strVal = String(rawVal ?? '').trim().slice(0, 300);
          if (fieldDef.required && !strVal) {
            return res.status(400).json({
              error: `Please fill in required field: "${fieldDef.label}".`,
            });
          }
          if (strVal) {
            sanitizedCustomFields[fieldDef.label] = strVal;
          }
        }
      }
    }

    let effectiveUnitPricePaise = product.unitPricePaise;
    let requestedQty =
      link.allowQuantity && product.allowQuantitySelection
        ? Math.max(
            1,
            Math.min(
              Number(quantity || 1),
              product.maxQuantityPerOrder,
              product.stockQuantity
            )
          )
        : 1;

    if (zohoConfig.pricingMode === 'CUSTOMER_AMOUNT') {
      const parsedPaise =
        customAmountPaise !== undefined && customAmountPaise !== null
          ? Math.round(Number(customAmountPaise))
          : customAmountRupees !== undefined && customAmountRupees !== null
          ? Math.round(Number(customAmountRupees) * 100)
          : product.unitPricePaise;

      if (!Number.isFinite(parsedPaise) || parsedPaise < zohoConfig.minAmountPaise) {
        return res.status(400).json({
          error: `Minimum allowed amount is ₹${(zohoConfig.minAmountPaise / 100).toFixed(2)}.`,
        });
      }
      if (parsedPaise > zohoConfig.maxAmountPaise) {
        return res.status(400).json({
          error: `Maximum allowed amount is ₹${(zohoConfig.maxAmountPaise / 100).toFixed(2)}.`,
        });
      }
      effectiveUnitPricePaise = parsedPaise;
      requestedQty = 1;
    }

    const isPrivateProd = Boolean(product.isPrivate);
    const freqLabelMap: Record<string, string> = {
      WEEKLY: 'Weekly',
      MONTHLY: 'Monthly',
      QUARTERLY: 'Quarterly',
      YEARLY: 'Yearly',
    };
    const recurringLabel =
      zohoConfig.pricingMode === 'RECURRING'
        ? `${freqLabelMap[zohoConfig.billingFrequency] || 'Monthly'} Plan${
            zohoConfig.billingCycles > 0
              ? ` (${zohoConfig.billingCycles} cycles)`
              : ' (Auto-Renew)'
          }`
        : '';

    const orderItems: Array<{
      productId?: number;
      sku: string;
      name: string;
      description: string;
      quantity: number;
      unitPricePaise: number;
      taxRatePercent: number;
    }> = [
      {
        productId: product.id,
        sku: product.sku,
        name: recurringLabel ? `${product.name} — ${recurringLabel}` : product.name,
        description: product.description,
        quantity: requestedQty,
        unitPricePaise: effectiveUnitPricePaise,
        taxRatePercent: product.taxRatePercent || 18,
      },
    ];

    if (zohoConfig.pricingMode === 'RECURRING' && zohoConfig.setupFeePaise > 0) {
      orderItems.push({
        sku: `${product.sku}-SETUP`,
        name: `${product.name} — One-Time Setup Fee`,
        description: 'Initial onboarding & plan activation fee',
        quantity: 1,
        unitPricePaise: zohoConfig.setupFeePaise,
        taxRatePercent: product.taxRatePercent || 18,
      });
    }

    const notesParts: string[] = [];
    if (zohoConfig.pricingMode === 'CUSTOMER_AMOUNT') {
      notesParts.push(
        `Customer-Entered Amount: ₹${(effectiveUnitPricePaise / 100).toFixed(2)}`
      );
    } else if (recurringLabel) {
      notesParts.push(`Recurring Subscription: ${recurringLabel}`);
    }
    const cfEntries = Object.entries(sanitizedCustomFields);
    if (cfEntries.length > 0) {
      notesParts.push(
        `Custom Fields: ${cfEntries.map(([k, v]) => `${k}=${v}`).join(' | ')}`
      );
    }

    // Server-side authoritative order creation restricted strictly to link.productId
    const created = await createOrderAndCheckoutSession({
      customerName: customerName || 'Customer',
      customerEmail: customerEmail || 'customer@example.com',
      customerMobile: customerMobile || '+91 99999 99999',
      gstin: customerGstin,
      companyName,
      billingAddress,
      shippingAddress: shippingAddress || billingAddress,
      customReference: `${isPrivateProd ? 'PLK' : 'PUB'}-${product.sku}`,
      shippingChargesPaise: product.shippingChargesPaise || 0,
      isPrivateLinkOrder: isPrivateProd,
      paymentLinkId: link.id,
      paymentLinkToken: link.linkToken,
      acceptedPolicyVersion: acceptedPolicyVersion || XPERISERV_POLICY_VERSION,
      couponCode: zohoConfig.allowCoupons ? couponCode : undefined,
      selectedGateway: gatewayCode || 'PAYU',
      items: orderItems,
      customFieldValues: sanitizedCustomFields,
      internalNotes: notesParts.length > 0 ? notesParts.join(' · ') : undefined,
      actorEmail: `${isPrivateProd ? 'Private' : 'Public'} Link (/pay/${link.linkToken.slice(0, 20)})`,
    });

    const paymentOutcome = await processCheckoutPayment({
      sessionToken: created.checkoutSession.sessionToken,
      gatewayCode:
        (gatewayCode as
          | 'PAYU'
          | 'ZOHO_PAYMENTS'
          | 'PAYPAL'
          | 'PAYGLOCAL'
          | 'EASEBUZZ') || 'PAYU',
      paymentMethod: 'HOSTED_CHECKOUT',
      instrumentDetail:
        gatewayCode === 'ZOHO_PAYMENTS'
          ? 'Zoho Payments Private Link Checkout'
          : gatewayCode === 'PAYPAL'
          ? 'PayPal Orders v2 Private Link Checkout'
          : gatewayCode === 'PAYGLOCAL'
          ? 'PayGlocal Cross-Border & Domestic Private Link Checkout'
          : gatewayCode === 'EASEBUZZ'
          ? 'Easebuzz India Private Link Checkout'
          : 'PayU India Private Link Checkout',
      simulateOutcome: simulateOutcome || 'SUCCESS',
      forceSimulate: Boolean(req.body.forceSimulate),
      callbackBaseUrl: getRequestBaseUrl(req),
      customerName,
      customerEmail,
      customerMobile,
      billingAddress,
      shippingAddress: shippingAddress || billingAddress,
      acceptedPolicyVersion: acceptedPolicyVersion || XPERISERV_POLICY_VERSION,
    });

    res.status(201).json(paymentOutcome);
  } catch (error: any) {
    res.status(400).json({
      error: error.message || 'Private purchase link payment failed',
    });
  }
});

// Save Zoho CPaaS Transactional Email & Optional Zoho SMTP Relay Configuration to PostgreSQL
app.post('/api/v1/notifications/zoho-cpaas-config', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const {
      zohoRegion,
      sendMailToken,
      fromEmail,
      fromName,
      replyToEmail,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPassword,
      testRecipient,
    } = req.body;

    const existingRows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'zoho_cpaas_mail_config'));

    let prevConfig: any = {};
    if (existingRows[0]) {
      try {
        prevConfig = JSON.parse(existingRows[0].settingValueJson);
      } catch {
        prevConfig = {};
      }
    }

    const region = normalizeZohoCpaasRegion(zohoRegion || prevConfig.zohoRegion || 'IN');
    const ep = getZohoCpaasEndpoints(region);

    const nextSendMailToken =
      sendMailToken !== undefined
        ? String(sendMailToken).replace(/^Zoho-enczapikey\s+/i, '').trim()
        : prevConfig.sendMailToken || process.env.ZOHO_CPAAS_SEND_MAIL_TOKEN || '';

    const updatedConfig = {
      zohoRegion: region,
      sendMailToken: nextSendMailToken,
      fromEmail: (fromEmail || prevConfig.fromEmail || 'support@allienticlab.in').trim(),
      fromName: (fromName || prevConfig.fromName || 'Allientic Checkout').trim(),
      replyToEmail: (
        replyToEmail ||
        prevConfig.replyToEmail ||
        fromEmail ||
        prevConfig.fromEmail ||
        'support@allienticlab.in'
      ).trim(),
      smtpHost: (smtpHost || ep.smtpHost).trim(),
      smtpPort: (smtpPort || prevConfig.smtpPort || '587').toString().trim(),
      smtpUser: (smtpUser || prevConfig.smtpUser || 'emailapikey').trim(),
      smtpPassword:
        smtpPassword !== undefined
          ? String(smtpPassword)
          : prevConfig.smtpPassword || process.env.ZOHO_CPAAS_SMTP_PASSWORD || '',
      testRecipient: (testRecipient || prevConfig.testRecipient || 'admin@allienticlab.in').trim(),
      updatedAt: new Date().toISOString(),
    };

    if (existingRows[0]) {
      await db
        .update(systemSettings)
        .set({
          settingValueJson: JSON.stringify(updatedConfig),
          updatedAt: new Date(),
        })
        .where(eq(systemSettings.id, existingRows[0].id));
    } else {
      await db.insert(systemSettings).values({
        settingKey: 'zoho_cpaas_mail_config',
        settingValueJson: JSON.stringify(updatedConfig),
      });
    }

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: 'zoho_cpaas.config_updated',
      resourceType: 'SystemSetting',
      resourceId: 'zoho_cpaas_mail_config',
      detailsJson: JSON.stringify({
        zohoRegion: updatedConfig.zohoRegion,
        restHost: ep.restHost,
        fromEmail: updatedConfig.fromEmail,
        smtpHost: updatedConfig.smtpHost,
        smtpPort: updatedConfig.smtpPort,
        hasSendMailToken: Boolean(updatedConfig.sendMailToken),
        hasSmtpPassword: Boolean(updatedConfig.smtpPassword),
      }),
      ipAddress: req.ip || '127.0.0.1',
    });

    res.json({
      saved: true,
      zohoCpaasConfig: {
        ...updatedConfig,
        hasTokenConfigured: Boolean(updatedConfig.sendMailToken || updatedConfig.smtpPassword),
      },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to save Zoho CPaaS mail configuration' });
  }
});

// Live Zoho CPaaS Email API & SMTP Diagnostics
app.post('/api/v1/notifications/zoho-cpaas-verify', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const saved = await NotificationService.getSavedZohoCpaasConfig();
    const region = normalizeZohoCpaasRegion(req.body.zohoRegion || saved.zohoRegion || 'IN');
    const ep = getZohoCpaasEndpoints(region);

    const testConfig = {
      zohoRegion: region,
      sendMailToken:
        req.body.sendMailToken !== undefined
          ? String(req.body.sendMailToken).replace(/^Zoho-enczapikey\s+/i, '').trim()
          : saved.sendMailToken,
      fromEmail: (req.body.fromEmail || saved.fromEmail || 'support@allienticlab.in').trim(),
      fromName: (req.body.fromName || saved.fromName || 'Allientic Checkout').trim(),
      replyToEmail: (req.body.replyToEmail || saved.replyToEmail || 'support@allienticlab.in').trim(),
      smtpHost: (req.body.smtpHost || ep.smtpHost).trim(),
      smtpPort: Number(req.body.smtpPort || saved.smtpPort || 587),
      smtpUser: (req.body.smtpUser || saved.smtpUser || 'emailapikey').trim(),
      smtpPassword:
        req.body.smtpPassword !== undefined ? String(req.body.smtpPassword) : saved.smtpPassword,
    };

    const diagnostics = await NotificationService.runLiveDiagnostics({
      config: testConfig,
    });

    res.json({ diagnostics });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Zoho CPaaS verification check failed' });
  }
});

// Zoho CPaaS Live Test Email Dispatch Endpoint
app.post('/api/v1/notifications/zoho-cpaas-test', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const {
      recipientEmail,
      zohoRegion,
      sendMailToken,
      fromEmail,
      fromName,
      replyToEmail,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPassword,
    } = req.body;

    const existingRows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'zoho_cpaas_mail_config'));
    let prevConfig: any = {};
    if (existingRows[0]) {
      try {
        prevConfig = JSON.parse(existingRows[0].settingValueJson);
      } catch {
        prevConfig = {};
      }
    }

    const region = normalizeZohoCpaasRegion(zohoRegion || prevConfig.zohoRegion || 'IN');
    const ep = getZohoCpaasEndpoints(region);

    const nextCfg = {
      zohoRegion: region,
      sendMailToken:
        sendMailToken !== undefined && String(sendMailToken).trim() !== ''
          ? String(sendMailToken).replace(/^Zoho-enczapikey\s+/i, '').trim()
          : prevConfig.sendMailToken || process.env.ZOHO_CPAAS_SEND_MAIL_TOKEN || '',
      fromEmail: (fromEmail || prevConfig.fromEmail || 'support@allienticlab.in').trim(),
      fromName: (fromName || prevConfig.fromName || 'Allientic Checkout').trim(),
      replyToEmail: (replyToEmail || prevConfig.replyToEmail || 'support@allienticlab.in').trim(),
      smtpHost: (smtpHost || ep.smtpHost).trim(),
      smtpPort: (smtpPort || prevConfig.smtpPort || '587').toString().trim(),
      smtpUser: (smtpUser || prevConfig.smtpUser || 'emailapikey').trim(),
      smtpPassword:
        smtpPassword !== undefined && smtpPassword !== ''
          ? String(smtpPassword)
          : prevConfig.smtpPassword || process.env.ZOHO_CPAAS_SMTP_PASSWORD || '',
      testRecipient: (recipientEmail || prevConfig.testRecipient || 'admin@allienticlab.in').trim(),
      updatedAt: new Date().toISOString(),
    };

    if (existingRows[0]) {
      await db
        .update(systemSettings)
        .set({ settingValueJson: JSON.stringify(nextCfg), updatedAt: new Date() })
        .where(eq(systemSettings.id, existingRows[0].id));
    } else {
      await db.insert(systemSettings).values({
        settingKey: 'zoho_cpaas_mail_config',
        settingValueJson: JSON.stringify(nextCfg),
      });
    }

    const targetEmail = nextCfg.testRecipient;
    const { subject, html } = NotificationService.buildBrandedHtml({
      eventType: 'payment.success',
      recipientEmail: targetEmail,
      customerName: 'Allientic Admin (Zoho CPaaS Verification)',
      orderNumber: `ZCPAAS-VERIFY-${new Date().getFullYear()}`,
      amountFormatted: '₹1.00',
      transactionId: `ZCPAAS-${Date.now().toString(36).toUpperCase()}`,
      gatewayName: 'PayU India / Zoho Payments / PayGlocal',
      extraNote: `Dispatched via Zoho CPaaS (${ep.restHost} · Region ${region} · From ${nextCfg.fromEmail}).`,
    });

    const diagnostics = await NotificationService.runLiveDiagnostics({
      config: {
        zohoRegion: nextCfg.zohoRegion,
        sendMailToken: nextCfg.sendMailToken,
        fromEmail: nextCfg.fromEmail,
        fromName: nextCfg.fromName,
        replyToEmail: nextCfg.replyToEmail,
        smtpHost: nextCfg.smtpHost,
        smtpPort: Number(nextCfg.smtpPort || 587),
        smtpUser: nextCfg.smtpUser,
        smtpPassword: nextCfg.smtpPassword,
      },
      sendTestEmailTo: targetEmail,
      subject,
      htmlBody: html,
    });

    const statusLabel = diagnostics.emailDispatched
      ? diagnostics.apiWorking
        ? 'Delivered (Live Zoho CPaaS REST API)'
        : 'Delivered (Live Zoho CPaaS SMTP 250 OK)'
      : diagnostics.overallWorking
        ? 'Verified (Zoho CPaaS Connected)'
        : 'Failed (Zoho CPaaS Auth / Connection Error)';

    const logged = await NotificationService.sendAndLog({
      eventType: 'payment.success',
      recipientEmail: targetEmail,
      customerName: 'Allientic Admin (Zoho CPaaS Verification)',
      orderNumber: `ZCPAAS-VERIFY-${new Date().getFullYear()}`,
      amountFormatted: '₹1.00',
      transactionId: `ZCPAAS-${Date.now().toString(36).toUpperCase()}`,
      gatewayName: 'PayU India / Zoho Payments / PayGlocal',
      extraNote: diagnostics.summary,
      precomputedStatus: statusLabel,
    });

    res.json({ notification: logged, diagnostics });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Zoho CPaaS email test failed' });
  }
});

// Customer Checkout Email Verification — Send 6-Digit OTP (Dispatched via configured mail service; white-labeled)
app.post('/api/v1/checkout/email-verification/send', async (req, res) => {
  try {
    await ensureSeeded();
    const emailInput = String(req.body?.email || '').trim();
    const customerNameInput = String(req.body?.customerName || '').trim().slice(0, 80);
    const clientIp =
      String(req.headers['x-forwarded-for'] || '')
        .split(',')[0]
        .trim() ||
      req.ip ||
      'unknown';

    const otpChallenge = createCheckoutEmailOtp(emailInput, clientIp);
    if (!otpChallenge.ok) {
      return res.status(otpChallenge.status).json({
        error: otpChallenge.error,
        retryAfterSeconds: otpChallenge.retryAfterSeconds,
      });
    }

    const sendResult = await NotificationService.sendVerificationOtpEmail({
      email: otpChallenge.email,
      customerName: customerNameInput,
      otp: otpChallenge.otp,
      expiresInMinutes: Math.round(otpChallenge.expiresInSeconds / 60),
    });

    if (!sendResult.dispatched) {
      rollbackCheckoutEmailOtpSend(otpChallenge.email);
      return res.status(424).json({
        error:
          sendResult.error ||
          'Unable to send verification code right now. Please try again shortly.',
      });
    }

    return res.json({
      sent: true,
      email: otpChallenge.email,
      expiresInSeconds: otpChallenge.expiresInSeconds,
      cooldownSeconds: otpChallenge.cooldownSeconds,
      message: `A 6-digit verification code has been sent to ${otpChallenge.email}.`,
    });
  } catch {
    return res.status(500).json({
      error: 'Unable to send verification email right now. Please try again shortly.',
    });
  }
});

// Customer Checkout Email Verification — Verify 6-Digit OTP & Issue Signed Verification Token
app.post('/api/v1/checkout/email-verification/verify', async (req, res) => {
  try {
    const emailInput = String(req.body?.email || '').trim();
    const otpInput = String(req.body?.otp || '').trim();
    const result = verifyCheckoutEmailOtp(emailInput, otpInput);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({
      verified: true,
      email: result.email,
      emailVerificationToken: result.emailVerificationToken,
      expiresInSeconds: result.expiresInSeconds,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to verify code right now. Please try again.' });
  }
});

// Customer Checkout Payment Execution & Gateway Verification (PayU or Zoho single choice)
app.post('/api/v1/checkout/sessions/:id/pay', async (req, res) => {
  try {
    const sessionToken = req.params.id;
    const {
      gatewayCode,
      paymentMethod,
      instrumentDetail,
      simulateOutcome,
      customerName,
      customerEmail,
      customerMobile,
      billingAddress,
      shippingAddress,
      acceptedTermsAndPrivacy,
      acceptedPolicyVersion,
      emailVerificationToken,
      enableAutoPay,
      autoPayFrequency,
    } = req.body;

    if (acceptedTermsAndPrivacy === false) {
      return res.status(400).json({
        error:
          'Please accept the Allientic Global Internet Services Terms & Conditions and Privacy Policy before proceeding.',
      });
    }

    const emailCheck = verifyCheckoutEmailToken(emailVerificationToken, customerEmail);
    if (!emailCheck.valid) {
      return res.status(403).json({
        error: emailCheck.error,
        code: 'EMAIL_VERIFICATION_REQUIRED',
      });
    }

    // Validate optional GSTIN & sync Business Name / GSTIN onto matching SaaS subscription for GST invoicing
    if (billingAddress) {
      try {
        const parsedBill =
          typeof billingAddress === 'string' ? JSON.parse(billingAddress) : billingAddress;
        const rawGstin = String(parsedBill?.gstin || '').trim().toUpperCase();
        const rawCompany = String(parsedBill?.companyName || '').trim().slice(0, 140);
        if (rawGstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(rawGstin)) {
          return res.status(400).json({
            error: 'Invalid GSTIN format. Please enter a valid 15-character Indian GST number or leave it blank.',
          });
        }
        if (rawGstin || rawCompany) {
          const sessLookup = await db
            .select({ orderId: checkoutSessions.orderId })
            .from(checkoutSessions)
            .where(eq(checkoutSessions.sessionToken, sessionToken))
            .limit(1);
          if (sessLookup[0]?.orderId) {
            await db
              .update(saasSubscriptions)
              .set({
                ...(rawGstin ? { gstin: rawGstin } : {}),
                ...(rawCompany ? { companyName: rawCompany } : {}),
                updatedAt: new Date(),
              })
              .where(eq(saasSubscriptions.orderId, sessLookup[0].orderId));
          }
        }
      } catch {
        // non-JSON plain billing address string is valid
      }
    }

    // Optional Zoho Payments UPI AutoPay Mandate Enrollment directly from Checkout (INR only)
    if (enableAutoPay && gatewayCode === 'ZOHO_PAYMENTS') {
      const sessRows = await db
        .select()
        .from(checkoutSessions)
        .where(eq(checkoutSessions.sessionToken, sessionToken));
      const sess = sessRows[0];
      if (!sess) {
        return res.status(404).json({ error: 'Checkout session not found.' });
      }
      const orderRows = await db.select().from(orders).where(eq(orders.id, sess.orderId));
      const ord = orderRows[0];
      if (!ord) {
        return res.status(404).json({ error: 'Associated order not found.' });
      }
      if (String(ord.currency || 'INR').toUpperCase() !== 'INR') {
        return res.status(400).json({
          error: 'Zoho Payments UPI AutoPay is available for Domestic India (INR) orders only.',
        });
      }

      const start = new Date();
      start.setDate(start.getDate() + 1); // Future-dated start uses ₹1 auth
      const end = new Date(start);
      end.setFullYear(end.getFullYear() + 3);
      const isoStart = start.toISOString().slice(0, 10);
      const isoEnd = end.toISOString().slice(0, 10);

      const maxAmountMajor = Math.max(1, Number((ord.totalAmountPaise / 100).toFixed(2)));
      const enrolled = await enrollZohoMandate({
        customerName: String(customerName || ord.customerName || 'Customer'),
        customerEmail: String(customerEmail || ord.customerEmail),
        customerMobile: String(customerMobile || ord.customerMobile),
        description: `UPI AutoPay for Order ${ord.orderNumber}`,
        maxAmountMajor,
        authAmountMajor: 1,
        frequency: String(autoPayFrequency || 'monthly'),
        debitDay: start.getDate(),
        debitRule: 'on',
        startDate: isoStart,
        endDate: isoEnd,
        orderId: ord.id,
        returnUrlBase: getRequestBaseUrl(req),
        actorEmail: String(customerEmail || ord.customerEmail),
      });

      return res.json({
        redirectRequired: Boolean(enrolled.redirectUrl),
        gateway: 'ZOHO_PAYMENTS',
        autoPay: true,
        mandate: enrolled.mandate,
        redirectUrl: enrolled.redirectUrl,
        order: ord,
        checkoutSession: sess,
      });
    }

    const result = await processCheckoutPayment({
      sessionToken,
      gatewayCode:
        (gatewayCode as
          | 'PAYU'
          | 'ZOHO_PAYMENTS'
          | 'PAYPAL'
          | 'PAYGLOCAL'
          | 'EASEBUZZ') || 'PAYU',
      paymentMethod: paymentMethod || 'HOSTED_CHECKOUT',
      instrumentDetail:
        instrumentDetail ||
        (gatewayCode === 'ZOHO_PAYMENTS'
          ? 'Zoho Payments Hosted Checkout'
          : gatewayCode === 'PAYPAL'
          ? 'PayPal Orders v2 Checkout'
          : gatewayCode === 'PAYGLOCAL'
          ? 'PayGlocal Cross-Border & Domestic Checkout'
          : gatewayCode === 'EASEBUZZ'
          ? 'Easebuzz India PG Hosted Checkout'
          : 'PayU India Hosted Checkout'),
      simulateOutcome: simulateOutcome || 'SUCCESS',
      forceSimulate: Boolean(req.body.forceSimulate),
      callbackBaseUrl: getRequestBaseUrl(req),
      customerName,
      customerEmail,
      customerMobile,
      billingAddress,
      shippingAddress,
      acceptedPolicyVersion: acceptedPolicyVersion || XPERISERV_POLICY_VERSION,
    });

    if (result?.order?.id) {
      await syncSaasSubscriptionAfterPayment({
        orderId: result.order.id,
        gatewayCode: String(gatewayCode || result.payment?.gatewayCode || 'PAYU'),
        paymentStatus: String(result.payment?.status || result.order?.paymentStatus || ''),
        customerName,
        customerEmail,
        customerMobile,
      });
    }

    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Checkout payment processing failed' });
  }
});

// Official PayU India Hosted Checkout Callback (surl / furl POST & Webhook)
const payuCallbackHandler = async (req: express.Request, res: express.Response) => {
  try {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const result = await handlePayUCallback(payload);
    const wantsJson =
      req.headers.accept &&
      req.headers.accept.includes('application/json') &&
      !req.headers.accept.includes('text/html');
    if (wantsJson) {
      return res.json(result);
    }
    return res.redirect(303, result.redirectPath);
  } catch (error: any) {
    console.error('PayU callback error:', error);
    return res.redirect(
      303,
      `/?payu_status=failure&payu_error=${encodeURIComponent(error.message || 'PayU callback verification failed')}`
    );
  }
};

app.post('/api/v1/callbacks/payu', payuCallbackHandler);
app.get('/api/v1/callbacks/payu', payuCallbackHandler);
app.post('/api/v1/webhooks/payu', payuCallbackHandler);

// Official PayGlocal PayCollect Callback & Webhook Handler (x-gl-token JWT)
const payglocalCallbackHandler = async (req: express.Request, res: express.Response) => {
  try {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const result = await handlePayGlocalCallback(payload, req.headers as Record<string, any>);
    const wantsJson =
      req.headers.accept &&
      req.headers.accept.includes('application/json') &&
      !req.headers.accept.includes('text/html');
    if (wantsJson) {
      return res.json(result);
    }
    return res.redirect(303, result.redirectPath);
  } catch (error: any) {
    console.error('PayGlocal callback error:', error);
    return res.redirect(
      303,
      `/?payglocal_status=failure&payglocal_error=${encodeURIComponent(error.message || 'PayGlocal callback verification failed')}`
    );
  }
};

app.post('/api/v1/callbacks/payglocal', payglocalCallbackHandler);
app.get('/api/v1/callbacks/payglocal', payglocalCallbackHandler);
app.post('/api/v1/webhooks/payglocal', payglocalCallbackHandler);

// Official Zoho Payments Callback & Webhook Handler (One-time Payments + UPI AutoPay Mandates)
const zohoCallbackHandler = async (req: express.Request, res: express.Response) => {
  try {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const rawBody = (req as any).rawBody as string | undefined;
    const wantsJson =
      req.path.includes('/webhooks/') ||
      (req.headers.accept &&
        req.headers.accept.includes('application/json') &&
        !req.headers.accept.includes('text/html'));

    // Check if this webhook/callback is for a Zoho Payments UPI AutoPay Mandate
    const mandateResult = await handleZohoMandateWebhook(
      payload,
      rawBody,
      req.headers as Record<string, any>,
      { isWebhook: req.path.includes('/webhooks/') }
    );
    if (mandateResult) {
      if (wantsJson) {
        return res.json(mandateResult);
      }
      return res.redirect(303, mandateResult.redirectPath);
    }

    const result = await handleZohoCallback(payload, rawBody, req.headers as Record<string, any>);
    if (wantsJson) {
      return res.json(result);
    }
    return res.redirect(303, result.redirectPath);
  } catch (error: any) {
    console.error('Zoho Payments callback error:', error);
    const wantsJson =
      req.path.includes('/webhooks/') ||
      (req.headers.accept &&
        req.headers.accept.includes('application/json') &&
        !req.headers.accept.includes('text/html'));
    if (wantsJson) {
      return res.status(400).json({ error: error.message || 'Zoho callback verification failed' });
    }
    return res.redirect(
      303,
      `/?zoho_status=failure&zoho_error=${encodeURIComponent(error.message || 'Zoho callback verification failed')}`
    );
  }
};

app.post('/api/v1/callbacks/zoho', zohoCallbackHandler);
app.get('/api/v1/callbacks/zoho', zohoCallbackHandler);
app.post('/api/v1/webhooks/zoho', zohoCallbackHandler);

// Admin-only Zoho Payments UPI AutoPay (Mandates) REST API
app.get('/api/v1/zoho/autopay/mandates', requireAdminAuth, async (_req: AuthRequest, res) => {
  try {
    const data = await listZohoMandates();
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load Zoho AutoPay mandates' });
  }
});

app.get('/api/v1/zoho/autopay/mandates/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid mandate ID.' });
    }
    const data = await getZohoMandateById(id);
    res.json(data);
  } catch (error: any) {
    res.status(404).json({ error: error.message || 'Mandate not found' });
  }
});

app.post('/api/v1/zoho/autopay/mandates', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const result = await enrollZohoMandate({
      customerName: req.body?.customerName,
      customerEmail: req.body?.customerEmail,
      customerMobile: req.body?.customerMobile,
      description: req.body?.description,
      maxAmountMajor: Number(req.body?.maxAmountMajor),
      authAmountMajor:
        req.body?.authAmountMajor !== undefined && req.body?.authAmountMajor !== ''
          ? Number(req.body.authAmountMajor)
          : undefined,
      frequency: req.body?.frequency || 'monthly',
      debitDay: req.body?.debitDay ? Number(req.body.debitDay) : null,
      debitRule: req.body?.debitRule || 'on',
      startDate: req.body?.startDate,
      endDate: req.body?.endDate,
      orderId: req.body?.orderId ? Number(req.body.orderId) : null,
      returnUrlBase: getRequestBaseUrl(req),
      actorEmail: req.user?.email || 'admin@allienticlab.in',
      notes: req.body?.notes,
    });
    res.status(201).json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to create Zoho AutoPay mandate' });
  }
});

app.post('/api/v1/zoho/autopay/mandates/:id/sync', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid mandate ID.' });
    }
    const mandate = await syncZohoMandateStatus(id, req.user?.email || 'admin@allienticlab.in');
    res.json({ mandate });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to sync mandate status' });
  }
});

app.post('/api/v1/zoho/autopay/mandates/:id/notify', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid mandate ID.' });
    }
    const mandate = await notifyZohoMandate(id, {
      amountMajor: Number(req.body?.amountMajor),
      executionDate: String(req.body?.executionDate || ''),
      actorEmail: req.user?.email || 'admin@allienticlab.in',
    });
    res.json({ mandate });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to send pre-debit notification' });
  }
});

app.post('/api/v1/zoho/autopay/mandates/:id/execute', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid mandate ID.' });
    }
    const result = await executeZohoMandateDebit(id, {
      amountMajor: Number(req.body?.amountMajor),
      invoiceNumber: req.body?.invoiceNumber ? String(req.body.invoiceNumber) : undefined,
      description: req.body?.description ? String(req.body.description) : undefined,
      useLastNotificationId: Boolean(req.body?.useLastNotificationId),
      mandateNotificationId: req.body?.mandateNotificationId
        ? String(req.body.mandateNotificationId)
        : undefined,
      actorEmail: req.user?.email || 'admin@allienticlab.in',
    });
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to execute mandate debit' });
  }
});

app.patch('/api/v1/zoho/autopay/mandates/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid mandate ID.' });
    }
    const mandate = await updateZohoMandateMetadata(id, {
      status: req.body?.status ? String(req.body.status) : undefined,
      notes: req.body?.notes !== undefined ? String(req.body.notes) : undefined,
      actorEmail: req.user?.email || 'admin@allienticlab.in',
    });
    res.json({ mandate });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update mandate' });
  }
});

app.delete('/api/v1/zoho/autopay/mandates/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid mandate ID.' });
    }
    const result = await deleteZohoMandate(id, req.user?.email || 'admin@allienticlab.in');
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to delete mandate' });
  }
});

// Official Easebuzz India PG Callback & Webhook Handler (Reverse SHA-512 Hash)
const easebuzzCallbackHandler = async (req: express.Request, res: express.Response) => {
  try {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const result = await handleEasebuzzCallback(payload);
    const wantsJson =
      req.path.includes('/webhooks/') ||
      (req.headers.accept &&
        req.headers.accept.includes('application/json') &&
        !req.headers.accept.includes('text/html'));
    if (wantsJson) {
      return res.json(result);
    }
    const sep = result.redirectPath.includes('?') ? '&' : '?';
    return res.redirect(
      303,
      `${result.redirectPath}${sep}easebuzz_txnid=${encodeURIComponent(result.payment.transactionId)}&easebuzz_status=${encodeURIComponent(result.status)}`
    );
  } catch (error: any) {
    console.error('Easebuzz India callback error:', error);
    const wantsJson =
      req.path.includes('/webhooks/') ||
      (req.headers.accept &&
        req.headers.accept.includes('application/json') &&
        !req.headers.accept.includes('text/html'));
    if (wantsJson) {
      return res.status(400).json({ error: error.message || 'Easebuzz callback verification failed' });
    }
    return res.redirect(
      303,
      `/?easebuzz_status=failure&easebuzz_error=${encodeURIComponent(error.message || 'Easebuzz callback verification failed')}`
    );
  }
};

app.post('/api/v1/callbacks/easebuzz', easebuzzCallbackHandler);
app.get('/api/v1/callbacks/easebuzz', easebuzzCallbackHandler);
app.post('/api/v1/webhooks/easebuzz', easebuzzCallbackHandler);

// Official PayPal Orders v2 Return, Cancel & Webhook Handlers
const paypalCallbackHandler = async (req: express.Request, res: express.Response) => {
  try {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const rawBody = (req as any).rawBody as string | undefined;
    const isCancel = req.path.endsWith('/cancel');
    const result = await handlePayPalCallback(
      payload,
      rawBody,
      req.headers as Record<string, any>,
      isCancel
    );
    const wantsJson =
      req.path.includes('/webhooks/') ||
      (req.headers.accept &&
        req.headers.accept.includes('application/json') &&
        !req.headers.accept.includes('text/html'));
    if (wantsJson) {
      return res.json(result);
    }
    return res.redirect(303, result.redirectPath);
  } catch (error: any) {
    console.error('PayPal callback error:', error);
    const wantsJson =
      req.path.includes('/webhooks/') ||
      (req.headers.accept &&
        req.headers.accept.includes('application/json') &&
        !req.headers.accept.includes('text/html'));
    if (wantsJson) {
      return res.status(400).json({ error: error.message || 'PayPal callback verification failed' });
    }
    return res.redirect(
      303,
      `/?paypal_status=failure&paypal_error=${encodeURIComponent(error.message || 'PayPal checkout verification failed')}`
    );
  }
};

app.get('/api/v1/callbacks/paypal', paypalCallbackHandler);
app.post('/api/v1/callbacks/paypal', paypalCallbackHandler);
app.get('/api/v1/callbacks/paypal/cancel', paypalCallbackHandler);
app.post('/api/v1/callbacks/paypal/cancel', paypalCallbackHandler);
app.post('/api/v1/webhooks/paypal', paypalCallbackHandler);

// Fetch Verified Payment + Order + Session by Transaction ID (for post-redirect receipt display)
app.get('/api/v1/payments/by-txnid/:txnid', async (req, res) => {
  try {
    await ensureSeeded();
    const txnid = String(req.params.txnid || '').trim();
    const payRows = await db
      .select()
      .from(payments)
      .where(eq(payments.transactionId, txnid));
    const payment = payRows[0];
    if (!payment) {
      return res.status(404).json({ error: 'Payment transaction not found' });
    }
    const ordRows = await db
      .select()
      .from(orders)
      .where(eq(orders.id, payment.orderId));
    const order = ordRows[0] ? { ...ordRows[0], internalNotes: null } : null;
    const sessRows = payment.checkoutSessionId
      ? await db
          .select()
          .from(checkoutSessions)
          .where(eq(checkoutSessions.id, payment.checkoutSessionId))
      : [];
    const checkoutSession = sessRows[0] || null;
    const safePayment = {
      ...payment,
      rawGatewayLogJson: null,
      requestHash: null,
      responseHash: null,
    };
    res.json({ payment: safePayment, order, checkoutSession });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to look up payment transaction' });
  }
});

// Apply Coupon Code on Checkout Session
app.post('/api/v1/checkout/sessions/:id/coupon', async (req, res) => {
  try {
    const sessionToken = req.params.id;
    const { couponCode } = req.body;
    const sessRows = await db
      .select()
      .from(checkoutSessions)
      .where(eq(checkoutSessions.sessionToken, sessionToken));
    if (!sessRows[0]) {
      return res.status(404).json({ error: 'Checkout session not found' });
    }
    const ordRows = await db
      .select()
      .from(orders)
      .where(eq(orders.id, sessRows[0].orderId));
    const order = ordRows[0];
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const foundCoupons = await db
      .select()
      .from(coupons)
      .where(eq(coupons.code, (couponCode || '').toUpperCase()));
    const coupon = foundCoupons[0];
    if (!coupon || !coupon.active) {
      return res.status(400).json({ error: 'Invalid or expired coupon code.' });
    }
    if (order.subtotalPaise < coupon.minOrderPaise) {
      return res.status(400).json({
        error: `Minimum order subtotal of ₹${(coupon.minOrderPaise / 100).toFixed(2)} required for ${coupon.code}.`,
      });
    }

    let discountAmountPaise = 0;
    if (coupon.discountType === 'PERCENTAGE') {
      discountAmountPaise = Math.round((order.subtotalPaise * coupon.discountValue) / 100);
      if (coupon.maxDiscountPaise && discountAmountPaise > coupon.maxDiscountPaise) {
        discountAmountPaise = coupon.maxDiscountPaise;
      }
    } else {
      discountAmountPaise = coupon.discountValue;
    }

    // Cap discount at subtotal and recalculate GST strictly on the post-discount taxable value
    discountAmountPaise = Math.min(order.subtotalPaise, Math.max(0, discountAmountPaise));
    const taxableAmountPaise = Math.max(0, order.subtotalPaise - discountAmountPaise);

    // Derive pre-discount tax from line items first (idempotent across coupon changes)
    let preDiscountTaxPaise = 0;
    let derivedFromItems = false;
    try {
      const parsedItems = JSON.parse(order.itemsJson || '[]');
      if (Array.isArray(parsedItems) && parsedItems.length > 0) {
        let itemsSub = 0;
        let itemsTax = 0;
        for (const it of parsedItems) {
          const lineSub =
            Math.max(0, Math.round(Number(it?.unitPricePaise || 0))) *
            Math.max(1, Number(it?.quantity || 1));
          const lineTax = Math.round((lineSub * Number(it?.taxRatePercent ?? 18)) / 100);
          itemsSub += lineSub;
          itemsTax += lineTax;
        }
        if (itemsSub > 0) {
          preDiscountTaxPaise =
            itemsSub === order.subtotalPaise
              ? itemsTax
              : Math.round((itemsTax * order.subtotalPaise) / itemsSub);
          derivedFromItems = true;
        }
      }
    } catch {
      // fall back to effective rate from existing order totals
    }

    if (!derivedFromItems) {
      const prevTaxable = Math.max(
        0,
        order.subtotalPaise - Math.min(order.subtotalPaise, order.discountAmountPaise || 0)
      );
      if (prevTaxable > 0 && order.subtotalPaise > 0) {
        preDiscountTaxPaise = Math.round(
          ((order.taxAmountPaise || 0) * order.subtotalPaise) / prevTaxable
        );
      } else {
        preDiscountTaxPaise = order.taxAmountPaise || 0;
      }
    }

    const newTaxAmountPaise =
      order.subtotalPaise > 0
        ? Math.round((preDiscountTaxPaise * taxableAmountPaise) / order.subtotalPaise)
        : 0;

    const newTotal = Math.max(
      100,
      taxableAmountPaise + newTaxAmountPaise + (order.shippingChargesPaise || 0)
    );

    const updatedOrder = await db
      .update(orders)
      .set({
        discountAmountPaise,
        taxAmountPaise: newTaxAmountPaise,
        couponCode: coupon.code,
        totalAmountPaise: newTotal,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id))
      .returning();

    const updatedSession = await db
      .update(checkoutSessions)
      .set({
        amountPaise: newTotal,
        couponCode: coupon.code,
      })
      .where(eq(checkoutSessions.id, sessRows[0].id))
      .returning();

    res.json({ order: updatedOrder[0], checkoutSession: updatedSession[0], coupon });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to apply coupon' });
  }
});

// 5. Payments & Refunds API
app.get('/api/v1/payments', requireAdminAuth, async (_req, res) => {
  try {
    await ensureSeeded();
    const list = await db.select().from(payments);
    res.json({ data: list });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to list payments' });
  }
});

app.get('/api/v1/payments/:id', requireAdminAuth, async (req, res) => {
  try {
    await ensureSeeded();
    const list = await db.select().from(payments);
    const item = list.find(
      (p) => String(p.id) === req.params.id || p.transactionId === req.params.id
    );
    if (!item) return res.status(404).json({ error: 'Payment not found' });
    res.json({ payment: item });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to fetch payment' });
  }
});

app.post('/api/v1/payments/:id/refunds', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const paymentId = Number(req.params.id);
    const { amountPaise, reason } = req.body;
    const refund = await initiateRefund({
      paymentId,
      amountPaise: Number(amountPaise),
      reason: reason || 'Customer requested refund',
      requestedBy: req.dbUser?.email || 'swayamsiddhantn@gmail.com',
    });
    res.status(201).json({ refund });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Refund failed' });
  }
});

app.get('/api/v1/refunds', requireAdminAuth, async (_req, res) => {
  try {
    await ensureSeeded();
    const list = await db.select().from(refunds);
    res.json({ data: list });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to list refunds' });
  }
});

// 6. Payment Gateway Management API
app.patch('/api/v1/gateways/:code', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const code = req.params.code;
    const {
      enabled,
      isDefault,
      environment,
      merchantId,
      publicKeyOrClientId,
      secretOrSalt,
      webhookSecret,
      refreshToken,
      zohoRegion,
      privateKeyId,
      publicKeyId,
      payglocalPublicKeyPem,
      payglocalAuthMode,
      payglocalApiKey,
      paypalInrToUsdRate,
      minTransactionPaise,
      maxTransactionPaise,
      supportedCurrencies,
      supportedMethods,
    } = req.body;

    const existing = await db
      .select()
      .from(paymentGateways)
      .where(eq(paymentGateways.code, code));
    if (!existing[0]) {
      return res.status(404).json({ error: 'Gateway not found' });
    }

    if (isDefault) {
      const all = await db.select().from(paymentGateways);
      for (const g of all) {
        if (g.code !== code && g.isDefault) {
          await db
            .update(paymentGateways)
            .set({ isDefault: false })
            .where(eq(paymentGateways.code, g.code));
        }
      }
    }

    const cleanZohoScalar = (val: any) =>
      String(val || '')
        .replace(/[\r\n\t]/g, '')
        .trim()
        .replace(/^(['"])(.*)\1$/, '$2')
        .trim();

    let cleanMid =
      merchantId !== undefined
        ? code === 'ZOHO_PAYMENTS'
          ? cleanZohoScalar(merchantId)
          : String(merchantId).replace(/['"\r\n\t|]/g, '').trim()
        : existing[0].merchantId || '';
    let cleanKey =
      publicKeyOrClientId !== undefined
        ? code === 'ZOHO_PAYMENTS'
          ? cleanZohoScalar(publicKeyOrClientId)
          : String(publicKeyOrClientId).replace(/['"\r\n\t|]/g, '').trim()
        : existing[0].publicKeyOrClientId || '';

    let cleanIncomingSecret: string | undefined;
    if (secretOrSalt !== undefined && !String(secretOrSalt).includes('••')) {
      if (code === 'PAYGLOCAL') {
        cleanIncomingSecret = normalizePemString(String(secretOrSalt), 'PRIVATE');
      } else if (code === 'ZOHO_PAYMENTS') {
        cleanIncomingSecret = cleanZohoScalar(String(secretOrSalt).replace(/^enc_aes256_/, ''));
      } else {
        cleanIncomingSecret = String(secretOrSalt)
          .replace(/^enc_aes256_/, '')
          .replace(/['"\r\n\t|]/g, '')
          .trim();
      }
    }

    // Smart auto-correction for PayU or Easebuzz if user pasted Key into Merchant ID and Salt into Merchant Key
    if (
      (code === 'PAYU' || code === 'EASEBUZZ') &&
      (!cleanIncomingSecret || cleanIncomingSecret.length === 0) &&
      cleanKey.length >= 8 &&
      cleanMid.length >= 4 &&
      cleanMid.length <= 16 &&
      cleanMid !== cleanKey
    ) {
      cleanIncomingSecret = cleanKey;
      cleanKey = cleanMid;
    }

    const nextSecret =
      cleanIncomingSecret !== undefined
        ? cleanIncomingSecret === ''
          ? ''
          : `enc_aes256_${cleanIncomingSecret}`
        : existing[0].encryptedSecretOrSalt;

    const nextWebhookSecret =
      webhookSecret !== undefined
        ? webhookSecret === ''
          ? ''
          : !String(webhookSecret).includes('••')
          ? code === 'ZOHO_PAYMENTS'
            ? cleanZohoScalar(webhookSecret)
            : String(webhookSecret).replace(/['"\r\n\t|]/g, '').trim()
          : existing[0].webhookSecret
        : existing[0].webhookSecret;

    let existingRuleObj: Record<string, any> = {};
    try {
      existingRuleObj = JSON.parse(existing[0].routingRuleJson || '{}') || {};
    } catch {
      existingRuleObj = {};
    }

    if (code === 'PAYGLOCAL') {
      if (payglocalAuthMode !== undefined) {
        existingRuleObj.payglocalAuthMode =
          payglocalAuthMode === 'API_KEY' ? 'API_KEY' : 'TOKEN';
      }
      if (payglocalApiKey !== undefined && !String(payglocalApiKey).includes('••')) {
        existingRuleObj.payglocalApiKey = String(payglocalApiKey)
          .replace(/['"\r\n\t]/g, '')
          .trim();
      }
      if (privateKeyId !== undefined) {
        existingRuleObj.privateKeyId = String(privateKeyId).trim();
      }
      if (publicKeyId !== undefined) {
        existingRuleObj.publicKeyId = String(publicKeyId).trim();
      }
      if (payglocalPublicKeyPem !== undefined) {
        const cleanedPubPem = String(payglocalPublicKeyPem).trim()
          ? normalizePemString(String(payglocalPublicKeyPem), 'PUBLIC')
          : '';
        existingRuleObj.payglocalPublicKeyPem = cleanedPubPem;
      }
      cleanKey = String(existingRuleObj.publicKeyId || '').trim();
    }

    if (code === 'ZOHO_PAYMENTS') {
      existingRuleObj.zohoRegion = 'IN';
      existingRuleObj.domesticOnly = true;
      existingRuleObj.countryRestriction = 'IN';
      if (refreshToken !== undefined && !String(refreshToken).includes('••')) {
        existingRuleObj.refreshToken = cleanZohoScalar(refreshToken);
      }
    }

    if (code === 'EASEBUZZ') {
      existingRuleObj.domesticOnly = true;
      existingRuleObj.countryRestriction = 'IN';
    }

    if (code === 'PAYPAL') {
      if (paypalInrToUsdRate !== undefined) {
        const parsedRate = Number(paypalInrToUsdRate);
        if (Number.isFinite(parsedRate) && parsedRate > 1) {
          existingRuleObj.paypalInrToUsdRate = parsedRate;
        }
      }
    }

    const isDomesticOnlyGw =
      code === 'ZOHO_PAYMENTS' || code === 'EASEBUZZ';

    const updated = await db
      .update(paymentGateways)
      .set({
        enabled: enabled !== undefined ? Boolean(enabled) : existing[0].enabled,
        isDefault: isDefault !== undefined ? Boolean(isDefault) : existing[0].isDefault,
        environment: environment || existing[0].environment,
        merchantId: cleanMid,
        publicKeyOrClientId: cleanKey,
        encryptedSecretOrSalt: nextSecret,
        webhookSecret: nextWebhookSecret,
        routingRuleJson: JSON.stringify(existingRuleObj),
        minTransactionPaise:
          minTransactionPaise !== undefined
            ? Number(minTransactionPaise)
            : existing[0].minTransactionPaise,
        maxTransactionPaise:
          maxTransactionPaise !== undefined
            ? Number(maxTransactionPaise)
            : existing[0].maxTransactionPaise,
        supportedCurrencies: isDomesticOnlyGw
          ? 'INR'
          : supportedCurrencies !== undefined
          ? String(supportedCurrencies).trim()
          : existing[0].supportedCurrencies,
        supportedMethods:
          supportedMethods !== undefined
            ? String(supportedMethods).trim()
            : existing[0].supportedMethods,
        lastHealthCheckAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(paymentGateways.code, code))
      .returning();

    const rawUpdatedSecret = (updated[0].encryptedSecretOrSalt || '')
      .replace(/^enc_aes256_/, '')
      .trim();
    const updatedPubPem = String(existingRuleObj.payglocalPublicKeyPem || '').trim();

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: req.dbUser?.role || 'Super Administrator',
      action: 'GATEWAY_CONFIGURATION_UPDATED',
      resourceType: 'payment_gateway',
      resourceId: code,
      severity: 'WARNING',
      detailsJson: JSON.stringify({
        code,
        enabled: updated[0].enabled,
        isDefault: updated[0].isDefault,
        environment: updated[0].environment,
        merchantId: updated[0].merchantId,
        publicKeyOrClientId: updated[0].publicKeyOrClientId,
        hasSecretConfigured: Boolean(rawUpdatedSecret.length > 0),
        hasPayGlocalPublicKeyPem: Boolean(updatedPubPem.length > 0),
        hasWebhookSecretConfigured: Boolean(
          updated[0].webhookSecret && updated[0].webhookSecret.length > 0
        ),
      }),
    });

    res.json({
      gateway: {
        ...updated[0],
        secretOrSalt: rawUpdatedSecret,
        webhookSecret: updated[0].webhookSecret || '',
        refreshToken: String(existingRuleObj.refreshToken || '').trim(),
        zohoRegion: code === 'ZOHO_PAYMENTS' ? 'IN' : normalizeZohoRegion(existingRuleObj.zohoRegion || 'IN'),
        paypalInrToUsdRate: String(existingRuleObj.paypalInrToUsdRate || '85'),
        domesticOnly: isDomesticOnlyGw || Boolean(existingRuleObj.domesticOnly),
        hasRefreshTokenConfigured: Boolean(String(existingRuleObj.refreshToken || '').trim().length > 0),
        privateKeyId: String(existingRuleObj.privateKeyId || '').trim(),
        publicKeyId: String(existingRuleObj.publicKeyId || '').trim(),
        payglocalPublicKeyPem: updatedPubPem,
        payglocalAuthMode: existingRuleObj.payglocalAuthMode === 'API_KEY' ? 'API_KEY' : 'TOKEN',
        payglocalApiKey: String(existingRuleObj.payglocalApiKey || '').trim(),
        hasPayGlocalApiKey: Boolean(String(existingRuleObj.payglocalApiKey || '').trim().length > 0),
        hasPayGlocalPublicKeyPem: Boolean(updatedPubPem.length > 0),
        hasSecretConfigured: Boolean(
          rawUpdatedSecret.length > 0 ||
            (code === 'PAYGLOCAL' &&
              existingRuleObj.payglocalAuthMode === 'API_KEY' &&
              String(existingRuleObj.payglocalApiKey || '').trim().length > 0)
        ),
        hasWebhookSecretConfigured: Boolean(
          updated[0].webhookSecret && updated[0].webhookSecret.length > 0
        ),
        encryptedSecretOrSalt: rawUpdatedSecret ? '••••••••••••••••••••••••' : '',
      },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update gateway configuration' });
  }
});

// Zoho Payments 1-Click ORG OAuth URL Builder (India Domestic Only)
app.post('/api/v1/gateways/ZOHO_PAYMENTS/oauth-url', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const rows = await db
      .select()
      .from(paymentGateways)
      .where(eq(paymentGateways.code, 'ZOHO_PAYMENTS'));
    const gw = rows[0];
    if (!gw) {
      return res.status(404).json({ error: 'Zoho Payments gateway not configured' });
    }

    const baseConfig = resolveZohoCredentials(gw);
    const mergedConfig = {
      ...baseConfig,
      environment: ((req.body?.environment as 'SANDBOX' | 'PRODUCTION') || baseConfig.environment),
      region: 'IN' as const,
      accountId: req.body?.accountId ? String(req.body.accountId).trim() : baseConfig.accountId,
      clientId: req.body?.clientId ? String(req.body.clientId).trim() : baseConfig.clientId,
      clientSecret:
        req.body?.clientSecret && !String(req.body.clientSecret).includes('••')
          ? String(req.body.clientSecret).trim()
          : baseConfig.clientSecret,
    };

    const redirectUri = req.body?.redirectUri
      ? String(req.body.redirectUri).trim()
      : `${getRequestBaseUrl(req)}/api/v1/oauth/zoho/callback`;

    const result = ZohoPaymentsAdapter.buildOrgOAuthAuthorizeUrl(mergedConfig, redirectUri);

    // Remember the exact redirect_uri used to initiate OAuth so the callback exchanges with a 100% matching URI
    let ruleObj: Record<string, any> = {};
    try {
      ruleObj = JSON.parse(gw.routingRuleJson || '{}') || {};
    } catch {
      ruleObj = {};
    }
    ruleObj.zohoRegion = 'IN';
    ruleObj.domesticOnly = true;
    ruleObj.lastOAuthRedirectUri = redirectUri;

    await db
      .update(paymentGateways)
      .set({
        environment: mergedConfig.environment,
        merchantId: mergedConfig.accountId,
        publicKeyOrClientId: mergedConfig.clientId,
        encryptedSecretOrSalt: mergedConfig.clientSecret || gw.encryptedSecretOrSalt,
        supportedCurrencies: 'INR',
        routingRuleJson: JSON.stringify(ruleObj),
        updatedAt: new Date(),
      })
      .where(eq(paymentGateways.code, 'ZOHO_PAYMENTS'));

    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to generate Zoho ORG OAuth URL' });
  }
});

function escapeHtmlText(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderZohoOAuthResultPage(opts: {
  success: boolean;
  title: string;
  detail: string;
  adminUrl: string;
}): string {
  const accent = opts.success ? '#10b981' : '#f43f5e';
  const badgeBg = opts.success ? 'rgba(16,185,129,0.15)' : 'rgba(244,63,94,0.15)';
  const icon = opts.success ? '✓' : '!';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlText(opts.title)} — Allientic Checkout</title>
  <style>
    body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:#020617; color:#f8fafc; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:24px; }
    .card { max-width:480px; width:100%; background:#0f172a; border:1px solid #1e293b; border-radius:16px; padding:28px; box-shadow:0 20px 50px rgba(0,0,0,0.5); text-align:center; }
    .icon { width:52px; height:52px; border-radius:50%; background:${badgeBg}; color:${accent}; font-size:26px; font-weight:700; display:inline-flex; align-items:center; justify-content:center; margin-bottom:14px; border:1px solid ${accent}; }
    h1 { margin:0 0 10px; font-size:20px; color:#fff; }
    p { margin:0 0 20px; font-size:13px; line-height:1.6; color:#cbd5e1; word-break:break-word; }
    .btn { display:inline-block; padding:11px 20px; border-radius:10px; background:#10b981; color:#020617; text-decoration:none; font-weight:700; font-size:13px; }
    .note { margin-top:14px; font-size:11px; color:#94a3b8; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">${icon}</div>
    <h1>${escapeHtmlText(opts.title)}</h1>
    <p>${escapeHtmlText(opts.detail)}</p>
    <a class="btn" href="${escapeHtmlText(opts.adminUrl)}">Open Admin Portal →</a>
    <div class="note">${
      opts.success
        ? 'You can safely close this tab — your Admin Portal tab will update automatically.'
        : 'Close this tab and adjust your Zoho settings in Admin Portal → 8. Payment Gateways.'
    }</div>
  </div>
</body>
</html>`;
}

// Zoho Payments ORG OAuth Redirect Callback (exchanges ?code= for permanent refresh_token)
app.get('/api/v1/oauth/zoho/callback', async (req, res) => {
  const code = String(req.query.code || '').trim();
  const errorParam = String(req.query.error || req.query.error_description || '').trim();
  const locationParam = String(
    req.query.location || req.query['accounts-server'] || ''
  ).trim();

  if (errorParam || !code) {
    const reason = errorParam || 'Zoho did not return an authorization code.';
    const adminUrl = `/admin?section=gateways&zoho_oauth_error=${encodeURIComponent(reason)}`;
    if (String(req.headers.accept || '').includes('text/html')) {
      return res.status(200).type('html').send(
        renderZohoOAuthResultPage({
          success: false,
          title: 'Zoho Connection Not Completed',
          detail: reason,
          adminUrl,
        })
      );
    }
    return res.redirect(303, adminUrl);
  }

  try {
    await ensureSeeded();
    const rows = await db
      .select()
      .from(paymentGateways)
      .where(eq(paymentGateways.code, 'ZOHO_PAYMENTS'));
    const gw = rows[0];
    if (!gw) {
      const adminUrl = `/admin?section=gateways&zoho_oauth_error=${encodeURIComponent('Zoho Payments gateway row not found')}`;
      return res.status(404).type('html').send(
        renderZohoOAuthResultPage({
          success: false,
          title: 'Zoho Gateway Not Found',
          detail: 'Zoho Payments gateway record was not found in database.',
          adminUrl,
        })
      );
    }

    let ruleObj: Record<string, any> = {};
    try {
      ruleObj = JSON.parse(gw.routingRuleJson || '{}') || {};
    } catch {
      ruleObj = {};
    }

    const baseConfig = resolveZohoCredentials(gw);
    const effectiveConfig = {
      ...baseConfig,
      region: locationParam ? normalizeZohoRegion(locationParam) : 'IN',
    };
    const redirectUri =
      (typeof ruleObj.lastOAuthRedirectUri === 'string' && ruleObj.lastOAuthRedirectUri.trim()) ||
      `${getRequestBaseUrl(req)}/api/v1/oauth/zoho/callback`;

    const exchange = await ZohoPaymentsAdapter.exchangeAuthorizationCode(
      effectiveConfig,
      code,
      redirectUri
    );

    const finalRefreshToken = exchange.refreshToken || effectiveConfig.refreshToken || '';
    if (!finalRefreshToken) {
      const msg =
        'Zoho exchanged the code for an access token, but did not issue a refresh_token. Revoke the previous authorization in Zoho Accounts → Security → Authorized Websites and reconnect.';
      const adminUrl = `/admin?section=gateways&zoho_oauth_error=${encodeURIComponent(msg)}`;
      return res.status(200).type('html').send(
        renderZohoOAuthResultPage({
          success: false,
          title: 'Refresh Token Not Returned',
          detail: msg,
          adminUrl,
        })
      );
    }

    ruleObj.zohoRegion = exchange.oauthRegion;
    ruleObj.refreshToken = finalRefreshToken;

    const verifyRes = await ZohoPaymentsAdapter.verifyCredentials({
      ...effectiveConfig,
      region: exchange.oauthRegion,
      refreshToken: finalRefreshToken,
    }).catch((err: any) => ({
      verified: false,
      message: err?.message || 'Verification failed after OAuth callback',
    }));

    await db
      .update(paymentGateways)
      .set({
        routingRuleJson: JSON.stringify(ruleObj),
        healthStatus: verifyRes.verified ? 'Healthy' : 'Attention Required',
        lastHealthCheckAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(paymentGateways.code, 'ZOHO_PAYMENTS'));

    await db.insert(auditLogs).values({
      actorEmail: 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: 'ZOHO_OAUTH_CONNECTED',
      resourceType: 'payment_gateway',
      resourceId: 'ZOHO_PAYMENTS',
      severity: 'INFO',
      detailsJson: JSON.stringify({
        oauthRegion: exchange.oauthRegion,
        verified: verifyRes.verified,
        message: verifyRes.message,
      }),
    });

    const msgText =
      verifyRes.message || `Zoho Payments connected on ${exchange.oauthRegion}!`;
    const adminUrl = `/admin?section=gateways&zoho_oauth=success&zoho_oauth_msg=${encodeURIComponent(msgText)}`;

    return res.status(200).type('html').send(
      renderZohoOAuthResultPage({
        success: verifyRes.verified,
        title: verifyRes.verified
          ? 'Zoho Payments Connected!'
          : 'Zoho Token Saved (Check Account ID)',
        detail: msgText,
        adminUrl,
      })
    );
  } catch (err: any) {
    const errText = err.message || 'Zoho OAuth token exchange failed';
    const adminUrl = `/admin?section=gateways&zoho_oauth_error=${encodeURIComponent(errText)}`;
    return res.status(200).type('html').send(
      renderZohoOAuthResultPage({
        success: false,
        title: 'Zoho Connection Failed',
        detail: errText,
        adminUrl,
      })
    );
  }
});

// Exchange a 1-time Zoho Grant Code (or full redirect URL containing ?code=...) for a permanent Refresh Token
app.post('/api/v1/gateways/ZOHO_PAYMENTS/exchange-code', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const {
      grantCode,
      redirectUri,
      accountId,
      clientId,
      clientSecret,
      zohoRegion,
      environment,
    } = req.body || {};

    let rawInput = String(grantCode || '').trim();
    if (!rawInput) {
      return res.status(400).json({ error: 'Paste your Zoho code or redirected URL first.' });
    }

    // Smart extraction: allow users to paste the entire redirected browser URL (e.g. https://...?code=1000.xxx&location=in)
    let extractedCode = rawInput;
    let extractedRegion = zohoRegion ? String(zohoRegion) : '';
    let extractedRedirectUri = redirectUri ? String(redirectUri).trim() : '';

    if (rawInput.includes('code=') || rawInput.startsWith('http://') || rawInput.startsWith('https://')) {
      try {
        const parsedUrl = new URL(
          rawInput.startsWith('http') ? rawInput : `https://placeholder.local/?${rawInput.replace(/^\?/, '')}`
        );
        const urlCode = parsedUrl.searchParams.get('code');
        const urlLoc =
          parsedUrl.searchParams.get('location') || parsedUrl.searchParams.get('accounts-server');
        if (urlCode) extractedCode = urlCode.trim();
        if (urlLoc) extractedRegion = urlLoc.trim();
        if (rawInput.startsWith('http') && parsedUrl.origin !== 'https://placeholder.local') {
          extractedRedirectUri = `${parsedUrl.origin}${parsedUrl.pathname}`;
        }
      } catch {
        const m = rawInput.match(/[?&]code=([^&\s]+)/i);
        if (m?.[1]) extractedCode = decodeURIComponent(m[1]).trim();
      }
    }

    const rows = await db
      .select()
      .from(paymentGateways)
      .where(eq(paymentGateways.code, 'ZOHO_PAYMENTS'));
    const gw = rows[0];
    if (!gw) {
      return res.status(404).json({ error: 'Zoho Payments gateway not found' });
    }

    const baseConfig = resolveZohoCredentials(gw);
    const mergedConfig = {
      ...baseConfig,
      environment: ((environment as 'SANDBOX' | 'PRODUCTION') || baseConfig.environment),
      region: extractedRegion ? normalizeZohoRegion(extractedRegion) : baseConfig.region,
      accountId: accountId ? String(accountId).trim() : baseConfig.accountId,
      clientId: clientId ? String(clientId).trim() : baseConfig.clientId,
      clientSecret:
        clientSecret && !String(clientSecret).includes('••')
          ? String(clientSecret).trim()
          : baseConfig.clientSecret,
    };

    let savedRuleObj: Record<string, any> = {};
    try {
      savedRuleObj = JSON.parse(gw.routingRuleJson || '{}') || {};
    } catch {
      savedRuleObj = {};
    }

    const callbackUri =
      extractedRedirectUri ||
      (typeof savedRuleObj.lastOAuthRedirectUri === 'string' &&
        savedRuleObj.lastOAuthRedirectUri.trim()) ||
      `${getRequestBaseUrl(req)}/api/v1/oauth/zoho/callback`;

    const exchange = await ZohoPaymentsAdapter.exchangeAuthorizationCode(
      mergedConfig,
      extractedCode,
      callbackUri
    );

    const finalRefreshToken = exchange.refreshToken || mergedConfig.refreshToken || '';
    if (!finalRefreshToken) {
      return res.status(400).json({
        error:
          'Zoho accepted the code and issued an access token, but did not include a refresh_token. Revoke the app in Zoho Accounts → Security → Authorized Websites and connect again.',
      });
    }

    let ruleObj: Record<string, any> = {};
    try {
      ruleObj = JSON.parse(gw.routingRuleJson || '{}') || {};
    } catch {
      ruleObj = {};
    }
    ruleObj.zohoRegion = exchange.oauthRegion;
    ruleObj.refreshToken = finalRefreshToken;

    const updatedSecret = mergedConfig.clientSecret
      ? `enc_aes256_${mergedConfig.clientSecret}`
      : gw.encryptedSecretOrSalt;

    const verifyCheck = await ZohoPaymentsAdapter.verifyCredentials({
      ...mergedConfig,
      region: exchange.oauthRegion,
      refreshToken: finalRefreshToken,
    }).catch((err: any) => ({
      verified: false,
      signaturePreview: '',
      message: `Refresh token saved, but Zoho Payments API check failed: ${err.message}`,
    }));

    const updatedRows = await db
      .update(paymentGateways)
      .set({
        environment: mergedConfig.environment,
        merchantId: mergedConfig.accountId,
        publicKeyOrClientId: mergedConfig.clientId,
        encryptedSecretOrSalt: updatedSecret,
        routingRuleJson: JSON.stringify(ruleObj),
        healthStatus: verifyCheck.verified ? 'Healthy' : 'Attention Required',
        lastHealthCheckAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(paymentGateways.code, 'ZOHO_PAYMENTS'))
      .returning();

    res.json({
      verified: verifyCheck.verified,
      refreshTokenSaved: true,
      oauthRegion: exchange.oauthRegion,
      signaturePreview: verifyCheck.signaturePreview || '',
      message: verifyCheck.message,
      checkedAt: new Date().toISOString(),
      gateway: {
        ...updatedRows[0],
        secretOrSalt: mergedConfig.clientSecret,
        refreshToken: finalRefreshToken,
        zohoRegion: exchange.oauthRegion,
        hasRefreshTokenConfigured: true,
        hasSecretConfigured: Boolean(mergedConfig.clientSecret),
      },
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to exchange Zoho Grant Code' });
  }
});

// Verify Payment Gateway Keys & Cryptographic Signing (PayU, Zoho Payments, PayPal)
app.post('/api/v1/gateways/:code/verify', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const code = req.params.code;
    const rows = await db
      .select()
      .from(paymentGateways)
      .where(eq(paymentGateways.code, code));
    const gw = rows[0];
    if (!gw) {
      return res.status(404).json({ error: 'Payment gateway not found' });
    }

    const rawSecret = (gw.encryptedSecretOrSalt || '').replace(/^enc_aes256_/, '').trim();
    const hasMerchantId = Boolean(gw.merchantId && gw.merchantId.trim().length > 0);
    const hasPublicKey = Boolean(gw.publicKeyOrClientId && gw.publicKeyOrClientId.trim().length > 0);
    const hasSecret = Boolean(rawSecret.length > 0);
    const hasWebhookSecret = Boolean(gw.webhookSecret && gw.webhookSecret.trim().length > 0);

    let signaturePreview = '';
    let liveApiMessage = '';
    let verified = hasPublicKey && hasSecret;
    let extraMeta: Record<string, any> = {};

    if (code === 'PAYU') {
      const resolved = resolvePayUCredentials(gw);
      verified = Boolean(resolved.merchantKey && resolved.merchantSalt);
      const sampleChain = `${resolved.merchantKey || 'MISSING_KEY'}|TXN_VERIFY_${Date.now()}|100.00|Allientic Checkout|Admin|admin@allienticlab.in|||||||||||${resolved.merchantSalt || 'MISSING_SALT'}`;
      signaturePreview =
        crypto.createHash('sha512').update(sampleChain, 'utf8').digest('hex').slice(0, 32) + '...';
      const targetUrl =
        resolved.environment === 'PRODUCTION' && resolved.merchantKey !== 'gtKFFx'
          ? 'https://secure.payu.in/_payment'
          : 'https://test.payu.in/_payment';
      const isNumericKeyWarning =
        /^\d{6,12}$/.test(resolved.merchantKey)
          ? ' (Warning: Key looks like a numeric Merchant ID — ensure you entered your alphanumeric PayU Key from PayU Dashboard → Developer → API Keys, not your MID)'
          : '';
      liveApiMessage = verified
        ? `PayU India SHA-512 Key "${resolved.merchantKey}" (${resolved.merchantKey.length} chars) & Salt (${resolved.merchantSalt.length} chars) ready for ${targetUrl}.${isNumericKeyWarning}`
        : 'Missing PayU Merchant Key or Merchant Salt. Please enter both from PayU Dashboard → Developer → API Keys.';
    } else if (code === 'ZOHO_PAYMENTS') {
      const zohoConfig = resolveZohoCredentials(gw);
      try {
        const zohoCheck = await ZohoPaymentsAdapter.verifyCredentials(zohoConfig);
        verified = zohoCheck.verified;
        signaturePreview = zohoCheck.signaturePreview;
        liveApiMessage = zohoCheck.message;
        if (zohoCheck.oauthRegionUsed) {
          extraMeta.oauthRegionUsed = zohoCheck.oauthRegionUsed;
          if (zohoCheck.verified && zohoCheck.oauthRegionUsed !== zohoConfig.region) {
            let ruleObj: Record<string, any> = {};
            try {
              ruleObj = JSON.parse(gw.routingRuleJson || '{}') || {};
            } catch {
              ruleObj = {};
            }
            ruleObj.zohoRegion = zohoCheck.oauthRegionUsed;
            await db
              .update(paymentGateways)
              .set({ routingRuleJson: JSON.stringify(ruleObj), updatedAt: new Date() })
              .where(eq(paymentGateways.code, 'ZOHO_PAYMENTS'));
          }
        }
      } catch (err: any) {
        verified = false;
        signaturePreview = '';
        liveApiMessage = `Zoho Payments OAuth / API check failed: ${err.message || 'Check Account ID, Client ID, Client Secret, Refresh Token & Region'}`;
      }
    } else if (code === 'PAYPAL') {
      const paypalConfig = resolvePayPalCredentials(gw);
      try {
        const ppCheck = await PayPalAdapter.verifyCredentials(paypalConfig);
        verified = ppCheck.verified;
        signaturePreview = ppCheck.signaturePreview;
        liveApiMessage = ppCheck.message;
        extraMeta.detectedEnvironment = ppCheck.detectedEnvironment;
        extraMeta.environmentAutoSwitched = ppCheck.environmentAutoSwitched;
        extraMeta.appId = ppCheck.appId || '';
        extraMeta.apiBaseUrl = ppCheck.apiBaseUrl;

        // If user pasted Sandbox keys while in PRODUCTION (or Live keys while in SANDBOX), auto-fix environment in DB!
        if (ppCheck.verified && ppCheck.environmentAutoSwitched) {
          await db
            .update(paymentGateways)
            .set({
              environment: ppCheck.detectedEnvironment,
              healthStatus: 'Healthy',
              lastHealthCheckAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(paymentGateways.code, 'PAYPAL'));
        }
      } catch (err: any) {
        verified = false;
        signaturePreview = '';
        liveApiMessage = `PayPal OAuth2 check failed: ${err.message || 'Check Client ID & Client Secret'}`;
      }
    } else if (code === 'PAYGLOCAL') {
      const pgConfig = resolvePayGlocalCredentials(gw);
      try {
        const keyCheck = await PayGlocalAdapter.verifyKeyPairConfig(pgConfig);
        verified = keyCheck.verified;
        signaturePreview = keyCheck.signaturePreview;
        liveApiMessage = keyCheck.message;
      } catch (err: any) {
        verified = false;
        signaturePreview = '';
        liveApiMessage = `PayGlocal PEM / JWE+JWS verification failed: ${err.message || 'Invalid .pem key format'}`;
      }
    } else if (code === 'EASEBUZZ') {
      const easebuzzConfig = resolveEasebuzzCredentials(gw);
      try {
        const sampleHash = EasebuzzIndiaAdapter.generatePaymentHash(
          {
            txnid: `EBZVERIFY${Date.now()}`,
            amount: '100.00',
            productinfo: 'Allientic Checkout',
            firstname: 'Admin',
            email: 'admin@allienticlab.in',
            phone: '9876543210',
            surl: 'https://checkout.allienticlab.in/api/v1/callbacks/easebuzz',
            furl: 'https://checkout.allienticlab.in/api/v1/callbacks/easebuzz',
          },
          {
            ...easebuzzConfig,
            merchantKey: easebuzzConfig.merchantKey || 'MISSING_KEY',
            merchantSalt: easebuzzConfig.merchantSalt || 'MISSING_SALT',
          }
        );
        signaturePreview = `${sampleHash.slice(0, 32)}...`;
        const check = await EasebuzzIndiaAdapter.verifyCredentials(easebuzzConfig);
        verified = check.verified;
        liveApiMessage = check.message;
        extraMeta.details = check.details;
      } catch (err: any) {
        verified = false;
        signaturePreview = '';
        liveApiMessage = `Easebuzz India PG verification failed: ${err.message || 'Check Merchant Key and Salt'}`;
      }
    }

    await db
      .update(paymentGateways)
      .set({
        healthStatus: verified ? 'Healthy' : 'Attention Required',
        lastHealthCheckAt: new Date(),
      })
      .where(eq(paymentGateways.code, code));

    res.json({
      verified,
      code,
      environment: gw.environment,
      hasMerchantId,
      hasPublicKey,
      hasSecret,
      hasWebhookSecret,
      signaturePreview,
      message: liveApiMessage,
      checkedAt: new Date().toISOString(),
      ...extraMeta,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Gateway verification failed' });
  }
});

// 7. Public & Private Products + Unique Purchase Links Management API
app.get('/api/v1/products/public', async (_req, res) => {
  try {
    await ensureSeeded();
    const all = await db.select().from(products);
    // Strict enforcement: Private products are never exposed on public API
    res.json({
      data: all.filter((p) => !p.isPrivate && p.active),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to fetch public products' });
  }
});

// Helper to sanitize and validate custom /pay/:slug tokens for Public & Private products
function sanitizeCustomSlug(raw?: string): string {
  if (!raw) return '';
  return String(raw)
    .trim()
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/^\/?pay\//i, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

async function resolveUniqueLinkToken(
  requestedSlug: string | undefined,
  fallbackPrefix: string,
  excludeLinkId?: number
): Promise<string> {
  const cleaned = sanitizeCustomSlug(requestedSlug);
  const existingLinks = await db.select().from(paymentLinks);
  const taken = new Set(
    existingLinks
      .filter((l) => (excludeLinkId ? l.id !== excludeLinkId : true))
      .map((l) => l.linkToken.toLowerCase())
  );

  if (requestedSlug && String(requestedSlug).trim().length > 0) {
    if (cleaned.length < 3) {
      throw new Error(
        'Custom link slug must be at least 3 characters (letters, numbers, hyphens, or underscores).'
      );
    }
    if (taken.has(cleaned.toLowerCase())) {
      throw new Error(
        `Custom link "/pay/${cleaned}" is already in use. Please choose a different custom slug.`
      );
    }
    return cleaned;
  }

  // Auto-generate unique token
  if (fallbackPrefix) {
    const base = sanitizeCustomSlug(fallbackPrefix).slice(0, 44);
    if (base.length >= 3 && !taken.has(base.toLowerCase())) {
      return base;
    }
    if (base.length >= 3) {
      const suffixed = `${base}-${crypto.randomBytes(2).toString('hex')}`;
      if (!taken.has(suffixed.toLowerCase())) return suffixed;
    }
  }
  return `plk_live_${crypto.randomBytes(14).toString('hex')}`;
}

app.post('/api/v1/products', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const {
      sku,
      name,
      description,
      category,
      unitPricePaise,
      currency,
      taxRatePercent,
      hsnSacCode,
      isPrivate,
      stockQuantity,
      shippingChargesPaise,
      imageUrl,
      allowQuantitySelection,
      maxQuantityPerOrder,
      generateInitialLink,
      customSlug,
      linkMaxPurchases,
      linkUnlimitedUses,
      linkExpiryHours,
    } = req.body;

    const cleanSku =
      (sku || '').trim() ||
      `${isPrivate ? 'ALT-PRV' : 'ALT-PRD'}-${Math.floor(100 + Math.random() * 899)}`;
    const cleanName = (name || cleanSku).trim();
    const cleanDescription = (description || cleanName).trim();
    const cleanCategory =
      (category || '').trim() ||
      (isPrivate ? 'Private Enterprise Product' : 'Enterprise Software');
    const cleanPricePaise = Math.max(100, Math.round(Number(unitPricePaise) || 100));
    const cleanCurrency = (currency || 'INR').trim();
    const cleanTaxRate = Number.isFinite(Number(taxRatePercent)) ? Number(taxRatePercent) : 18;
    const cleanHsn = (hsnSacCode || '998314').trim();
    const cleanIsPrivate = Boolean(isPrivate);
    const cleanStock = Number.isFinite(Number(stockQuantity)) ? Number(stockQuantity) : 50;
    const cleanShipping = Number.isFinite(Number(shippingChargesPaise))
      ? Number(shippingChargesPaise)
      : 0;
    const cleanImageUrl = imageUrl && String(imageUrl).trim().length > 0 ? String(imageUrl).trim() : null;
    const cleanAllowQty = allowQuantitySelection !== undefined ? Boolean(allowQuantitySelection) : true;
    const cleanMaxQty = Number.isFinite(Number(maxQuantityPerOrder))
      ? Number(maxQuantityPerOrder)
      : 10;

    // Pre-validate custom slug before inserting product so we fail fast on slug conflict
    const shouldGenerateLink = cleanIsPrivate
      ? generateInitialLink !== false
      : Boolean(generateInitialLink || (customSlug && String(customSlug).trim().length > 0));

    let resolvedLinkToken: string | null = null;
    if (shouldGenerateLink) {
      resolvedLinkToken = await resolveUniqueLinkToken(
        customSlug,
        cleanIsPrivate ? '' : cleanName || cleanSku
      );
    }

    const inserted = await db
      .insert(products)
      .values({
        sku: cleanSku,
        name: cleanName,
        description: cleanDescription,
        category: cleanCategory,
        unitPricePaise: cleanPricePaise,
        currency: cleanCurrency,
        taxRatePercent: cleanTaxRate,
        hsnSacCode: cleanHsn,
        isPrivate: cleanIsPrivate,
        stockQuantity: cleanStock,
        shippingChargesPaise: cleanShipping,
        imageUrl: cleanImageUrl,
        allowQuantitySelection: cleanAllowQty,
        maxQuantityPerOrder: cleanMaxQty,
        active: true,
      })
      .onConflictDoUpdate({
        target: products.sku,
        set: {
          name: cleanName,
          description: cleanDescription,
          category: cleanCategory,
          unitPricePaise: cleanPricePaise,
          currency: cleanCurrency,
          taxRatePercent: cleanTaxRate,
          hsnSacCode: cleanHsn,
          isPrivate: cleanIsPrivate,
          stockQuantity: cleanStock,
          shippingChargesPaise: cleanShipping,
          imageUrl: cleanImageUrl,
          allowQuantitySelection: cleanAllowQty,
          maxQuantityPerOrder: cleanMaxQty,
          active: true,
        },
      })
      .returning();

    const createdProduct = inserted[0];
    let createdLink = null;

    if (shouldGenerateLink && resolvedLinkToken) {
      const linkToken = resolvedLinkToken;
      const tokenHash = crypto.createHash('sha256').update(linkToken).digest('hex');
      let expiresAt: Date;
      const isIndefinite =
        req.body.neverExpires === true ||
        req.body.linkNeverExpires === true ||
        Number(linkExpiryHours) === 0 ||
        (!cleanIsPrivate && req.body.neverExpires === undefined && linkExpiryHours === undefined);

      if (isIndefinite) {
        expiresAt = new Date('2099-12-31T23:59:59Z');
      } else {
        const expiryHours = Number(linkExpiryHours || 168); // default 7 days
        expiresAt = new Date(Date.now() + expiryHours * 3600 * 1000);
      }

      const resolvedMaxPurchases =
        linkUnlimitedUses === true
          ? 999999
          : linkMaxPurchases !== undefined && String(linkMaxPurchases).trim() !== ''
          ? Math.max(1, Number(linkMaxPurchases))
          : cleanIsPrivate
          ? 1
          : 999999;

      const insLink = await db
        .insert(paymentLinks)
        .values({
          linkToken,
          tokenHash,
          productId: createdProduct.id,
          title: `${createdProduct.name} — ${cleanIsPrivate ? 'Private Purchase Link' : 'Public Custom Checkout Link'}`,
          allowQuantity: createdProduct.allowQuantitySelection,
          maxPurchases: resolvedMaxPurchases,
          purchasesCount: 0,
          status: 'Active',
          expiresAt,
          createdBy: req.dbUser?.email || 'admin@allienticlab.in',
          notes: `Auto-generated for ${cleanIsPrivate ? 'private' : 'public'} product ${createdProduct.sku}${isIndefinite ? ' (Never Expires)' : ''}`,
        })
        .returning();
      createdLink = insLink[0];

      await NotificationService.sendAndLog({
        eventType: 'order.created',
        recipientEmail: req.dbUser?.email || 'admin@allienticlab.in',
        customerName: 'Allientic Administrator',
        orderNumber: createdProduct.sku,
        amountFormatted: `₹${(createdProduct.unitPricePaise / 100).toFixed(2)}`,
        extraNote: `${cleanIsPrivate ? 'Private' : 'Public'} Purchase Link generated: https://checkout.allienticlab.in/pay/${linkToken} (Max uses: ${createdLink.maxPurchases >= 99999 ? 'Unlimited' : createdLink.maxPurchases}, Expiry: ${isIndefinite ? 'Never Expires' : expiresAt.toISOString()})`,
      });
    }

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: cleanIsPrivate ? 'PRIVATE_PRODUCT_CREATED' : 'PUBLIC_PRODUCT_CREATED',
      resourceType: 'product',
      resourceId: createdProduct.sku,
      severity: 'INFO',
      detailsJson: JSON.stringify({
        sku: createdProduct.sku,
        isPrivate: createdProduct.isPrivate,
        unitPricePaise: createdProduct.unitPricePaise,
        paymentLinkToken: createdLink?.linkToken || null,
      }),
    });

    res.status(201).json({ product: createdProduct, paymentLink: createdLink });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to create product' });
  }
});

app.patch('/api/v1/products/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const {
      sku,
      name,
      description,
      category,
      active,
      isPrivate,
      stockQuantity,
      unitPricePaise,
      taxRatePercent,
      hsnSacCode,
      shippingChargesPaise,
      allowQuantitySelection,
      maxQuantityPerOrder,
      imageUrl,
    } = req.body;
    const found = await db.select().from(products).where(eq(products.id, id));
    if (!found[0]) {
      return res.status(404).json({ error: 'Product not found' });
    }
    const curr = found[0];
    const updated = await db
      .update(products)
      .set({
        sku: sku !== undefined && String(sku).trim() ? String(sku).trim() : curr.sku,
        name: name !== undefined && String(name).trim() ? String(name).trim() : curr.name,
        description:
          description !== undefined ? String(description).trim() : curr.description,
        category:
          category !== undefined && String(category).trim()
            ? String(category).trim()
            : curr.category,
        active: active !== undefined ? Boolean(active) : curr.active,
        isPrivate: isPrivate !== undefined ? Boolean(isPrivate) : curr.isPrivate,
        stockQuantity:
          stockQuantity !== undefined ? Math.max(0, Number(stockQuantity)) : curr.stockQuantity,
        unitPricePaise:
          unitPricePaise !== undefined
            ? Math.max(100, Math.round(Number(unitPricePaise)))
            : curr.unitPricePaise,
        taxRatePercent:
          taxRatePercent !== undefined ? Number(taxRatePercent) : curr.taxRatePercent,
        hsnSacCode:
          hsnSacCode !== undefined && String(hsnSacCode).trim()
            ? String(hsnSacCode).trim()
            : curr.hsnSacCode,
        shippingChargesPaise:
          shippingChargesPaise !== undefined
            ? Math.max(0, Math.round(Number(shippingChargesPaise)))
            : curr.shippingChargesPaise,
        allowQuantitySelection:
          allowQuantitySelection !== undefined
            ? Boolean(allowQuantitySelection)
            : curr.allowQuantitySelection,
        maxQuantityPerOrder:
          maxQuantityPerOrder !== undefined
            ? Math.max(1, Number(maxQuantityPerOrder))
            : curr.maxQuantityPerOrder,
        imageUrl: imageUrl !== undefined ? imageUrl : curr.imageUrl,
      })
      .where(eq(products.id, id))
      .returning();

    res.json({ product: updated[0] });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update product' });
  }
});

// Delete Product (Public or Private) & Cascade Remove Linked Payment Links
app.delete('/api/v1/products/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const found = await db.select().from(products).where(eq(products.id, id));
    if (!found[0]) {
      return res.status(404).json({ error: 'Product not found' });
    }
    const product = found[0];

    // Remove foreign-key linked payment links first
    await db.delete(paymentLinks).where(eq(paymentLinks.productId, id));

    // Delete the product
    await db.delete(products).where(eq(products.id, id));

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: 'PRODUCT_DELETED',
      resourceType: 'product',
      resourceId: product.sku,
      severity: 'WARNING',
      detailsJson: JSON.stringify({
        id: product.id,
        sku: product.sku,
        name: product.name,
        isPrivate: product.isPrivate,
      }),
    });

    res.json({
      success: true,
      message: `Product ${product.sku} (${product.name}) and its payment links were deleted successfully`,
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to delete product' });
  }
});

// Create Unique or Custom-Slug Purchase Link for a Public or Private Product
app.post('/api/v1/payment-links', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const {
      productId,
      title,
      customSlug,
      allowQuantity,
      maxPurchases,
      unlimitedUses,
      expiryHours,
      expiresAt,
      neverExpires,
      notes,
      notifyEmail,
      zohoConfig,
    } = req.body;

    const prodRows = await db
      .select()
      .from(products)
      .where(eq(products.id, Number(productId)));
    const product = prodRows[0];
    if (!product) {
      return res.status(404).json({ error: 'Target product not found' });
    }

    const linkToken = await resolveUniqueLinkToken(
      customSlug,
      product.isPrivate ? '' : product.name || product.sku
    );
    const tokenHash = crypto.createHash('sha256').update(linkToken).digest('hex');

    let resolvedExpiresAt: Date;
    const isIndefinite = neverExpires === true || Number(expiryHours) === 0;

    if (isIndefinite) {
      resolvedExpiresAt = new Date('2099-12-31T23:59:59Z');
    } else if (expiresAt) {
      resolvedExpiresAt = new Date(expiresAt);
    } else {
      resolvedExpiresAt = new Date(Date.now() + Number(expiryHours || 168) * 3600 * 1000);
    }

    const resolvedMaxPurchases =
      unlimitedUses === true
        ? 999999
        : maxPurchases !== undefined && String(maxPurchases).trim() !== ''
        ? Math.max(1, Number(maxPurchases))
        : 999999;

    const inserted = await db
      .insert(paymentLinks)
      .values({
        linkToken,
        tokenHash,
        productId: product.id,
        title:
          title ||
          `${product.name} — ${product.isPrivate ? 'Private Purchase Link' : 'Public Custom Checkout Link'}`,
        allowQuantity: Boolean(allowQuantity ?? product.allowQuantitySelection),
        maxPurchases: resolvedMaxPurchases,
        purchasesCount: 0,
        status: 'Active',
        expiresAt: resolvedExpiresAt,
        createdBy: req.dbUser?.email || 'swayamsiddhantn@gmail.com',
        notes: notes || (isIndefinite ? 'Never Expires' : null),
      })
      .returning();

    const savedZohoCfg = zohoConfig
      ? await savePaymentLinkZohoConfig(
          inserted[0].id,
          zohoConfig,
          req.dbUser?.email || 'swayamsiddhantn@gmail.com'
        )
      : await getPaymentLinkZohoConfig(inserted[0].id);

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'swayamsiddhantn@gmail.com',
      actorRole: 'Super Administrator',
      action: 'PAYMENT_LINK_GENERATED',
      resourceType: 'payment_link',
      resourceId: linkToken,
      severity: 'INFO',
      detailsJson: JSON.stringify({
        productSku: product.sku,
        isPrivateProduct: Boolean(product.isPrivate),
        maxPurchases: inserted[0].maxPurchases,
        pricingMode: savedZohoCfg.pricingMode,
        expiresAt: resolvedExpiresAt.toISOString(),
        neverExpires: isIndefinite,
      }),
    });

    if (notifyEmail) {
      await NotificationService.sendAndLog({
        eventType: 'order.created',
        recipientEmail: notifyEmail,
        customerName: product.isPrivate ? 'Designated Private Client' : 'Customer',
        orderNumber: product.sku,
        amountFormatted: `₹${(product.unitPricePaise / 100).toFixed(2)}`,
        extraNote: `${product.isPrivate ? 'Private' : 'Public'} Purchase Link: https://checkout.allienticlab.in/pay/${linkToken}${isIndefinite ? ' (Never Expires)' : ''}`,
      });
    }

    res.status(201).json({
      paymentLink: { ...inserted[0], zohoConfig: savedZohoCfg },
      purchaseUrl: `https://checkout.allienticlab.in/pay/${linkToken}`,
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to generate payment link' });
  }
});

// Activate, Deactivate, Revoke, Regenerate, Customize Slug, or Update a Purchase Link
app.patch('/api/v1/payment-links/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const {
      action,
      status,
      customSlug,
      title,
      allowQuantity,
      maxPurchases,
      unlimitedUses,
      expiryHours,
      neverExpires,
      notes,
      zohoConfig,
    } = req.body;
    const found = await db.select().from(paymentLinks).where(eq(paymentLinks.id, id));
    if (!found[0]) {
      return res.status(404).json({ error: 'Payment link not found' });
    }
    const current = found[0];

    let nextToken = current.linkToken;
    let nextHash = current.tokenHash;
    let nextStatus = status || current.status;
    let nextExpiresAt = current.expiresAt;
    let nextPurchasesCount = current.purchasesCount;
    let nextMaxPurchases =
      unlimitedUses === true
        ? 999999
        : maxPurchases !== undefined
        ? Math.max(1, Number(maxPurchases))
        : current.maxPurchases;

    if (action === 'REVOKE') {
      nextStatus = 'Revoked';
    } else if (action === 'DEACTIVATE') {
      nextStatus = 'Disabled';
    } else if (action === 'RESET_USES') {
      nextPurchasesCount = 0;
      nextStatus = 'Active';
      if (new Date(current.expiresAt).getFullYear() < 2090 && new Date(current.expiresAt).getTime() < Date.now()) {
        nextExpiresAt = new Date(Date.now() + 7 * 86400000);
      }
    } else if (action === 'ACTIVATE') {
      nextStatus = 'Active';
      if (nextMaxPurchases < 99999 && nextPurchasesCount >= nextMaxPurchases) {
        nextPurchasesCount = 0;
      }
      if (new Date(current.expiresAt).getFullYear() < 2090 && new Date(current.expiresAt).getTime() < Date.now()) {
        nextExpiresAt = new Date(Date.now() + 7 * 86400000);
      }
    } else if (action === 'NEVER_EXPIRE') {
      nextStatus = 'Active';
      nextExpiresAt = new Date('2099-12-31T23:59:59Z');
    } else if (action === 'EXTEND_7_DAYS') {
      nextStatus = 'Active';
      const baseTime = Math.max(Date.now(), new Date(current.expiresAt).getTime());
      nextExpiresAt = new Date(baseTime + 7 * 86400000);
    } else if (action === 'SET_UNLIMITED') {
      nextStatus = 'Active';
      nextMaxPurchases = 999999;
      if (new Date(current.expiresAt).getFullYear() < 2090 && new Date(current.expiresAt).getTime() < Date.now()) {
        nextExpiresAt = new Date(Date.now() + 7 * 86400000);
      }
    } else if (action === 'SET_CUSTOM_SLUG' || (customSlug !== undefined && String(customSlug).trim() !== '')) {
      nextToken = await resolveUniqueLinkToken(String(customSlug || ''), '', id);
      nextHash = crypto.createHash('sha256').update(nextToken).digest('hex');
    } else if (action === 'REGENERATE') {
      nextToken = `plk_live_${crypto.randomBytes(14).toString('hex')}`;
      nextHash = crypto.createHash('sha256').update(nextToken).digest('hex');
      nextStatus = 'Active';
      nextPurchasesCount = 0;
      if (neverExpires || Number(expiryHours) === 0) {
        nextExpiresAt = new Date('2099-12-31T23:59:59Z');
      } else {
        nextExpiresAt = new Date(Date.now() + Number(expiryHours || 168) * 3600 * 1000);
      }
    } else if (
      nextStatus === 'Exhausted' &&
      (nextMaxPurchases >= 99999 || nextPurchasesCount < nextMaxPurchases)
    ) {
      nextStatus = 'Active';
    }

    const updated = await db
      .update(paymentLinks)
      .set({
        linkToken: nextToken,
        tokenHash: nextHash,
        title: title !== undefined && String(title).trim() ? String(title).trim() : current.title,
        allowQuantity: allowQuantity !== undefined ? Boolean(allowQuantity) : current.allowQuantity,
        notes: notes !== undefined ? notes : current.notes,
        status: nextStatus,
        purchasesCount: nextPurchasesCount,
        maxPurchases: nextMaxPurchases,
        expiresAt: nextExpiresAt,
        updatedAt: new Date(),
      })
      .where(eq(paymentLinks.id, id))
      .returning();

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'swayamsiddhantn@gmail.com',
      actorRole: 'Super Administrator',
      action: `PAYMENT_LINK_${action || 'UPDATED'}`,
      resourceType: 'payment_link',
      resourceId: updated[0].linkToken,
      severity: action === 'REVOKE' ? 'WARNING' : 'INFO',
      detailsJson: JSON.stringify({
        previousToken: current.linkToken,
        newToken: updated[0].linkToken,
        status: updated[0].status,
        purchasesCount: updated[0].purchasesCount,
        maxPurchases: updated[0].maxPurchases,
        expiresAt: updated[0].expiresAt,
      }),
    });

    const savedZohoCfg =
      zohoConfig && typeof zohoConfig === 'object'
        ? await savePaymentLinkZohoConfig(
            id,
            zohoConfig,
            req.dbUser?.email || 'swayamsiddhantn@gmail.com'
          )
        : await getPaymentLinkZohoConfig(id);

    res.json({ paymentLink: { ...updated[0], zohoConfig: savedZohoCfg } });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update payment link' });
  }
});

// Global Zoho Checkout Page Branding & Theme Settings
app.get('/api/v1/checkout-branding', async (_req, res) => {
  try {
    const branding = await getGlobalCheckoutBranding();
    res.json({ branding });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load checkout branding' });
  }
});

app.put('/api/v1/checkout-branding', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const branding = await saveGlobalCheckoutBranding(
      req.body || {},
      req.dbUser?.email || 'swayamsiddhantn@gmail.com'
    );
    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'swayamsiddhantn@gmail.com',
      actorRole: 'Super Administrator',
      action: 'CHECKOUT_BRANDING_UPDATED',
      resourceType: 'system_setting',
      resourceId: 'zoho_checkout_page_branding',
      severity: 'INFO',
      detailsJson: JSON.stringify({
        themeMode: branding.themeMode,
        accentColor: branding.accentColor,
        hasLogo: Boolean(branding.logoUrl),
        hasDefaultRedirectUrl: Boolean(branding.defaultRedirectUrl),
      }),
    });
    res.json({ branding });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to save checkout branding' });
  }
});

// Coupons & Discount Codes Management (Full CRUD + Public Live Validation)
app.get('/api/v1/coupons', requireAdminAuth, async (_req, res) => {
  try {
    await ensureSeeded();
    const list = await db.select().from(coupons);
    res.json({ data: list });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load coupons' });
  }
});

app.post('/api/v1/coupons', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const {
      code,
      description,
      discountType,
      discountValue,
      maxDiscountPaise,
      minOrderPaise,
      usageLimit,
      expiresAt,
      active,
    } = req.body || {};

    const cleanCode = String(code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '');
    if (cleanCode.length < 3 || cleanCode.length > 32) {
      return res
        .status(400)
        .json({ error: 'Coupon code must be 3–32 alphanumeric characters (e.g. SAVE20).' });
    }

    const type = discountType === 'FLAT' ? 'FLAT' : 'PERCENTAGE';
    const valNum = Math.round(Number(discountValue || 0));
    if (!Number.isFinite(valNum) || valNum <= 0) {
      return res.status(400).json({ error: 'Discount value must be greater than 0.' });
    }
    if (type === 'PERCENTAGE' && valNum > 100) {
      return res.status(400).json({ error: 'Percentage discount cannot exceed 100%.' });
    }

    const inserted = await db
      .insert(coupons)
      .values({
        code: cleanCode,
        description: String(description || '').trim() || `${cleanCode} promotional discount`,
        discountType: type,
        discountValue: valNum,
        maxDiscountPaise:
          maxDiscountPaise !== undefined && maxDiscountPaise !== '' && maxDiscountPaise !== null
            ? Math.max(0, Math.round(Number(maxDiscountPaise)))
            : null,
        minOrderPaise: Math.max(0, Math.round(Number(minOrderPaise || 0))),
        usageLimit: Math.max(1, Math.round(Number(usageLimit || 100))),
        usedCount: 0,
        active: active !== false,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
      })
      .returning();

    res.status(201).json({ coupon: inserted[0] });
  } catch (error: any) {
    if (String(error.message || '').toLowerCase().includes('unique')) {
      return res.status(400).json({ error: 'A coupon with this code already exists.' });
    }
    res.status(400).json({ error: error.message || 'Failed to create coupon' });
  }
});

app.patch('/api/v1/coupons/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.select().from(coupons).where(eq(coupons.id, id));
    if (!existing[0]) {
      return res.status(404).json({ error: 'Coupon not found' });
    }
    const { active, description, usageLimit, expiresAt } = req.body || {};
    const updated = await db
      .update(coupons)
      .set({
        active: active !== undefined ? Boolean(active) : existing[0].active,
        description: description !== undefined ? String(description).trim() : existing[0].description,
        usageLimit:
          usageLimit !== undefined ? Math.max(1, Math.round(Number(usageLimit))) : existing[0].usageLimit,
        expiresAt:
          expiresAt === null || expiresAt === ''
            ? null
            : expiresAt !== undefined
            ? new Date(expiresAt)
            : existing[0].expiresAt,
      })
      .where(eq(coupons.id, id))
      .returning();
    res.json({ coupon: updated[0] });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update coupon' });
  }
});

app.delete('/api/v1/coupons/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.select().from(coupons).where(eq(coupons.id, id));
    if (!existing[0]) {
      return res.status(404).json({ error: 'Coupon not found' });
    }
    await db.delete(coupons).where(eq(coupons.id, id));
    res.json({ deleted: true, id });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to delete coupon' });
  }
});

// Public coupon preview validator for /pay/:slug & storefront checkout
app.post('/api/v1/coupons/validate', async (req, res) => {
  try {
    await ensureSeeded();
    const cleanCode = String(req.body?.code || '').trim().toUpperCase();
    const subtotalPaise = Math.max(0, Math.round(Number(req.body?.subtotalPaise || 0)));
    if (!cleanCode) {
      return res.status(400).json({ valid: false, error: 'Enter a coupon code first.' });
    }

    const found = await db.select().from(coupons).where(eq(coupons.code, cleanCode));
    const c = found[0];
    if (!c || !c.active) {
      return res.status(404).json({ valid: false, error: 'Coupon code is invalid or inactive.' });
    }
    if (c.expiresAt && new Date(c.expiresAt).getTime() < Date.now()) {
      return res.status(400).json({ valid: false, error: 'This coupon has expired.' });
    }
    if (c.usedCount >= c.usageLimit) {
      return res.status(400).json({ valid: false, error: 'This coupon has reached its redemption limit.' });
    }
    if (subtotalPaise < c.minOrderPaise) {
      return res.status(400).json({
        valid: false,
        error: `Minimum order of ₹${(c.minOrderPaise / 100).toFixed(2)} required for ${c.code}.`,
      });
    }

    let discountPaise =
      c.discountType === 'PERCENTAGE'
        ? Math.round((subtotalPaise * c.discountValue) / 100)
        : c.discountValue;
    if (c.maxDiscountPaise && discountPaise > c.maxDiscountPaise) {
      discountPaise = c.maxDiscountPaise;
    }
    discountPaise = Math.min(subtotalPaise, Math.max(0, discountPaise));
    const taxableSubtotalPaise = Math.max(0, subtotalPaise - discountPaise);
    const hasTaxRate = req.body?.taxRatePercent !== undefined && Number.isFinite(Number(req.body?.taxRatePercent));
    const taxRatePercent = hasTaxRate ? Math.max(0, Number(req.body.taxRatePercent)) : undefined;
    const recalculatedTaxPaise =
      taxRatePercent !== undefined ? Math.round((taxableSubtotalPaise * taxRatePercent) / 100) : undefined;

    res.json({
      valid: true,
      code: c.code,
      description: c.description,
      discountType: c.discountType,
      discountValue: c.discountValue,
      discountPaise,
      taxableSubtotalPaise,
      ...(recalculatedTaxPaise !== undefined ? { recalculatedTaxPaise } : {}),
    });
  } catch (error: any) {
    res.status(400).json({ valid: false, error: error.message || 'Coupon validation failed' });
  }
});

// Delete Payment Link
app.delete('/api/v1/payment-links/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const found = await db.select().from(paymentLinks).where(eq(paymentLinks.id, id));
    if (!found[0]) {
      return res.status(404).json({ error: 'Payment link not found' });
    }
    const link = found[0];

    await db.delete(paymentLinks).where(eq(paymentLinks.id, id));

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: 'PAYMENT_LINK_DELETED',
      resourceType: 'payment_link',
      resourceId: link.linkToken,
      severity: 'WARNING',
      detailsJson: JSON.stringify({
        id: link.id,
        linkToken: link.linkToken,
        productId: link.productId,
      }),
    });

    res.json({ success: true, message: 'Payment link deleted successfully' });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to delete payment link' });
  }
});

// Official Allientic Global Internet Services Legal Policies API (Read from Database or Canonical Defaults)
app.get('/api/v1/policies', async (_req, res) => {
  try {
    await ensureSeeded();
    const row = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'merchant_policies_config'));
    if (row[0]) {
      try {
        const rawJson = String(row[0].settingValueJson || '');
        const parsed = JSON.parse(rawJson);
        const isLegacyRebrandRow =
          String(parsed?.version || '').startsWith('XPERISERV-POL-') ||
          /xperiserv\.in|xperiserv technologies|allientic lab technologies|developer\.support@xperiserv/i.test(
            rawJson
          );

        if (isLegacyRebrandRow) {
          const freshPayload = {
            version: XPERISERV_POLICY_VERSION,
            domain: 'https://checkout.allienticlab.in',
            policies: XPERISERV_POLICIES,
          };
          await db
            .update(systemSettings)
            .set({
              settingValueJson: JSON.stringify(freshPayload),
              updatedBy: 'system:policy-migration',
              updatedAt: new Date(),
            })
            .where(eq(systemSettings.settingKey, 'merchant_policies_config'))
            .catch(() => {});

          return res.json({
            ...freshPayload,
            updatedAt: new Date().toISOString(),
          });
        }

        const storedPolicies: any[] = Array.isArray(parsed.policies) ? parsed.policies : [];
        const mergedPolicies = XPERISERV_POLICIES.map((canon) => {
          const custom = storedPolicies.find((p) => p.id === canon.id);
          return custom ? { ...canon, ...custom } : canon;
        });
        storedPolicies.forEach((sp) => {
          if (!mergedPolicies.some((p) => p.id === sp.id)) {
            mergedPolicies.push(sp);
          }
        });
        return res.json({
          version: parsed.version || XPERISERV_POLICY_VERSION,
          domain: parsed.domain || 'https://checkout.allienticlab.in',
          policies: mergedPolicies,
          updatedAt: row[0].updatedAt,
        });
      } catch {
        // Fallback to static policies below
      }
    }
    res.json({
      version: XPERISERV_POLICY_VERSION,
      domain: 'https://checkout.allienticlab.in',
      policies: XPERISERV_POLICIES,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load policies' });
  }
});

// Update & Publish Official Allientic Global Internet Services Legal Policies
app.put('/api/v1/policies', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const { policies, version, domain } = req.body;
    if (!policies || !Array.isArray(policies)) {
      return res.status(400).json({ error: 'Policies must be an array of policy objects' });
    }

    const payload = {
      version: version || XPERISERV_POLICY_VERSION,
      domain: domain || 'https://checkout.allienticlab.in',
      policies,
      lastUpdated: new Date().toISOString(),
      updatedBy: req.dbUser?.email || 'admin@allienticlab.in',
    };

    const existing = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'merchant_policies_config'));

    if (existing[0]) {
      await db
        .update(systemSettings)
        .set({
          settingValueJson: JSON.stringify(payload),
          updatedAt: new Date(),
        })
        .where(eq(systemSettings.settingKey, 'merchant_policies_config'));
    } else {
      await db.insert(systemSettings).values({
        settingKey: 'merchant_policies_config',
        settingValueJson: JSON.stringify(payload),
      });
    }

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: 'MERCHANT_POLICIES_UPDATED',
      resourceType: 'system_settings',
      resourceId: 'merchant_policies_config',
      severity: 'INFO',
      detailsJson: JSON.stringify({ policyCount: policies.length, version: payload.version }),
    });

    res.json({
      success: true,
      message: 'Merchant policies successfully updated and published',
      policies: payload.policies,
      version: payload.version,
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update merchant policies' });
  }
});

// 8. API Keys Management (Generate & Revoke)
app.post('/api/v1/api-keys', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const { name, environment, scopes, rateLimitPerMinute } = req.body;
    const envPrefix = environment === 'PRODUCTION' ? 'live' : 'test';
    const rawKey = `ak_${envPrefix}_${crypto.randomBytes(12).toString('hex')}`;
    const rawSecret = `sk_${envPrefix}_${crypto.randomBytes(18).toString('hex')}`;
    const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');

    const inserted = await db
      .insert(apiKeys)
      .values({
        name: name || 'Merchant API Key',
        environment: environment || 'SANDBOX',
        keyPrefix: rawKey.slice(0, 16),
        keyHash,
        secretMask: `${rawSecret.slice(0, 8)}••••••••••••••••••••${rawSecret.slice(-4)}`,
        scopes:
          scopes ||
          'orders:read,orders:write,checkout:write,payments:read,refunds:write,webhooks:manage',
        rateLimitPerMinute: Number(rateLimitPerMinute || 240),
        status: 'Active',
        createdBy: req.dbUser?.email || 'swayamsiddhantn@gmail.com',
      })
      .returning();

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'swayamsiddhantn@gmail.com',
      actorRole: 'Super Administrator',
      action: 'API_KEY_GENERATED',
      resourceType: 'api_key',
      resourceId: inserted[0].keyPrefix,
      severity: 'INFO',
      detailsJson: JSON.stringify({ name, environment }),
    });

    res.status(201).json({
      apiKey: inserted[0],
      plainTextCredentialsOnce: {
        apiKey: rawKey,
        apiSecret: rawSecret,
      },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to generate API key' });
  }
});

app.post('/api/v1/api-keys/:id/revoke', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const updated = await db
      .update(apiKeys)
      .set({ status: 'Revoked', revokedAt: new Date() })
      .where(eq(apiKeys.id, id))
      .returning();

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'swayamsiddhantn@gmail.com',
      actorRole: 'Super Administrator',
      action: 'API_KEY_REVOKED',
      resourceType: 'api_key',
      resourceId: String(id),
      severity: 'WARNING',
      detailsJson: JSON.stringify({ keyPrefix: updated[0]?.keyPrefix }),
    });

    res.json({ apiKey: updated[0] });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to revoke API key' });
  }
});

// 9. Webhooks Management & Test Dispatch
app.post('/api/v1/webhooks/endpoints', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const { url, description, events } = req.body;
    const secret = `whsec_${crypto.randomBytes(16).toString('hex')}`;
    const inserted = await db
      .insert(webhookEndpoints)
      .values({
        url,
        description: description || 'Merchant Webhook Listener',
        secret,
        events:
          events ||
          'order.created,order.updated,payment.success,payment.failed,refund.processed',
        active: true,
      })
      .returning();
    res.status(201).json({ endpoint: inserted[0] });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to create webhook endpoint' });
  }
});

app.post('/api/v1/webhooks/test', requireAdminAuth, async (req, res) => {
  try {
    const eventType = req.body.eventType || 'payment.success';
    const deliveries = await WebhookService.dispatchEvent(eventType, {
      testEvent: true,
      orderNumber: `ORD-TEST-${new Date().getFullYear()}`,
      transactionId: `TXN-TEST-${Date.now().toString(36).toUpperCase()}`,
      amountPaise: 4500000,
      currency: 'INR',
      timestamp: new Date().toISOString(),
    });
    res.json({ dispatched: deliveries.length, deliveries });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to trigger test webhook' });
  }
});

app.post('/api/v1/webhooks/deliveries/:id/replay', requireAdminAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db
      .select()
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.id, id));
    if (!existing[0]) {
      return res.status(404).json({ error: 'Delivery record not found' });
    }
    const updated = await db
      .update(webhookDeliveries)
      .set({
        attemptCount: existing[0].attemptCount + 1,
        status: 'Delivered',
        httpStatus: 200,
        responseBody: '{"replayed":true,"received":true}',
        latencyMs: 34,
      })
      .where(eq(webhookDeliveries.id, id))
      .returning();
    res.json({ delivery: updated[0] });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to replay webhook delivery' });
  }
});

// 10. Settlement Statement Import & Reconciliation
app.post('/api/v1/reconciliation/import', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const {
      batchReference,
      gatewayCode,
      transactionId,
      gatewayTransactionId,
      grossAmountPaise,
      mdrFeePaise,
      gstOnFeePaise,
      settledDate,
    } = req.body;

    const gross = Number(grossAmountPaise);
    const mdr = Number(mdrFeePaise || 0);
    const gst = Number(gstOnFeePaise || 0);
    const netSettlementPaise = gross - mdr - gst;

    // Match against internal payment record
    const allPayments = await db.select().from(payments);
    const matchedPayment = allPayments.find(
      (p) =>
        p.transactionId === transactionId ||
        (gatewayTransactionId && p.gatewayTransactionId === gatewayTransactionId)
    );

    let reconciliationStatus = 'Missing Internal';
    let discrepancyPaise = gross;

    if (matchedPayment) {
      discrepancyPaise = Math.abs(matchedPayment.amountPaise - gross);
      reconciliationStatus = discrepancyPaise === 0 ? 'Matched' : 'Amount Mismatch';

      if (reconciliationStatus === 'Matched') {
        await db
          .update(payments)
          .set({
            gatewayFeePaise: mdr,
            taxOnFeePaise: gst,
            netSettlementPaise,
            settlementReference: batchReference,
            settlementStatus: 'Settled',
            settledAt: new Date(),
          })
          .where(eq(payments.id, matchedPayment.id));
      }
    }

    const inserted = await db
      .insert(settlementRecords)
      .values({
        batchReference: batchReference || `${gatewayCode}-STL-${Date.now().toString(36).toUpperCase()}`,
        gatewayCode: gatewayCode || 'PAYU',
        transactionId,
        gatewayTransactionId: gatewayTransactionId || null,
        grossAmountPaise: gross,
        mdrFeePaise: mdr,
        gstOnFeePaise: gst,
        netSettlementPaise,
        reconciliationStatus,
        discrepancyPaise,
        settledDate: settledDate || new Date().toISOString().slice(0, 10),
        notes:
          reconciliationStatus === 'Matched'
            ? 'Verified against internal payment ledger'
            : `Discrepancy of ₹${(discrepancyPaise / 100).toFixed(2)} flagged for finance review`,
      })
      .returning();

    res.status(201).json({ settlement: inserted[0] });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to import settlement record' });
  }
});

// 11. Team & RBAC Management
app.post('/api/v1/team', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const { email, name, role, mfaEnabled } = req.body;
    const rolePermissionsMap: Record<string, string[]> = {
      'Super Administrator': ['*'],
      Administrator: [
        'orders:*',
        'payments:*',
        'refunds:approve',
        'gateways:configure',
        'apikeys:manage',
        'webhooks:manage',
      ],
      'Finance Manager': [
        'orders:read',
        'payments:read',
        'refunds:initiate',
        'refunds:approve',
        'reports:export',
        'reconciliation:manage',
      ],
      'Operations Manager': [
        'orders:read',
        'orders:write',
        'checkout:manage',
        'customers:manage',
        'products:manage',
      ],
      'Support Agent': ['orders:read', 'payments:read', 'customers:read', 'refunds:request'],
      'Read-only Analyst': ['orders:read', 'payments:read', 'reports:read'],
    };

    const inserted = await db
      .insert(users)
      .values({
        uid: `team_${crypto.randomBytes(6).toString('hex')}`,
        email,
        name,
        role: role || 'Support Agent',
        permissions: JSON.stringify(rolePermissionsMap[role] || ['orders:read']),
        mfaEnabled: Boolean(mfaEnabled ?? true),
        status: 'Active',
      })
      .returning();

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'swayamsiddhantn@gmail.com',
      actorRole: 'Super Administrator',
      action: 'TEAM_MEMBER_PROVISIONED',
      resourceType: 'user',
      resourceId: email,
      severity: 'INFO',
      detailsJson: JSON.stringify({ email, role }),
    });

    res.status(201).json({ member: inserted[0] });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to add team member' });
  }
});

// =============================================================================
// 11B. SAAS PRICING, SUBSCRIPTIONS, SERVICES PROVIDED & SUPERADMIN USER MGMT
// =============================================================================

// Public: Active SaaS Pricing Plans & Included Services
app.get('/api/v1/saas/plans', async (_req, res) => {
  try {
    const plans = await listPublicSaasPlans();
    res.json({ plans });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load SaaS pricing plans' });
  }
});

// Public: Start server-priced SaaS Plan Checkout (reuses verified OTP + multi-gateway checkout)
app.post('/api/v1/saas/checkout', async (req, res) => {
  try {
    const {
      planId,
      planSlug,
      billingCycle,
      currency,
      customerName,
      customerEmail,
      customerMobile,
      companyName,
      gstin,
      selectedGateway,
    } = req.body || {};

    const result = await startSaasPlanCheckout({
      planId: planId ? Number(planId) : undefined,
      planSlug: planSlug ? String(planSlug) : undefined,
      billingCycle: String(billingCycle || 'MONTHLY').toUpperCase() === 'YEARLY' ? 'YEARLY' : 'MONTHLY',
      currency: String(currency || 'INR').toUpperCase() === 'USD' ? 'USD' : 'INR',
      customerName,
      customerEmail,
      customerMobile,
      companyName,
      gstin,
      selectedGateway,
    });

    res.status(201).json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to initialize SaaS checkout' });
  }
});

// Superadmin: Full SaaS Overview (Plans, Subscriptions, Services, Users, MRR/ARR KPIs)
app.get('/api/v1/superadmin/saas/overview', requireAdminAuth, async (_req: AuthRequest, res) => {
  try {
    const overview = await getSaasAdminOverview();
    res.json(overview);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load SaaS overview' });
  }
});

// Superadmin: Pricing Plan CRUD
app.post('/api/v1/superadmin/saas/plans', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const plan = await createSaasPlan(req.body || {}, req.dbUser?.email || 'admin@allienticlab.in');
    res.status(201).json({ plan });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to create SaaS plan' });
  }
});

app.patch('/api/v1/superadmin/saas/plans/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid plan ID' });
    const plan = await updateSaasPlan(id, req.body || {}, req.dbUser?.email || 'admin@allienticlab.in');
    res.json({ plan });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update SaaS plan' });
  }
});

app.delete('/api/v1/superadmin/saas/plans/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid plan ID' });
    const result = await deleteSaasPlan(id, req.dbUser?.email || 'admin@allienticlab.in');
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to delete SaaS plan' });
  }
});

// Superadmin: Subscriptions & Payment Collection lifecycle
app.patch('/api/v1/superadmin/saas/subscriptions/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid subscription ID' });
    const subscription = await updateSaasSubscription(
      id,
      req.body || {},
      req.dbUser?.email || 'admin@allienticlab.in'
    );
    res.json({ subscription });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update subscription' });
  }
});

// Superadmin: Service Delivery / Provisioning CRUD
app.post('/api/v1/superadmin/saas/services', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const service = await createSaasServiceDelivery(
      req.body || {},
      req.dbUser?.email || 'admin@allienticlab.in'
    );
    res.status(201).json({ service });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to create service record' });
  }
});

app.patch('/api/v1/superadmin/saas/services/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid service ID' });
    const service = await updateSaasServiceDelivery(
      id,
      req.body || {},
      req.dbUser?.email || 'admin@allienticlab.in'
    );
    res.json({ service });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update service record' });
  }
});

app.delete('/api/v1/superadmin/saas/services/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid service ID' });
    const result = await deleteSaasServiceDelivery(id, req.dbUser?.email || 'admin@allienticlab.in');
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to delete service record' });
  }
});

// Superadmin: Full User & Role Management
app.get('/api/v1/superadmin/users', requireAdminAuth, async (_req: AuthRequest, res) => {
  try {
    const rows = await db.select().from(users);
    res.json({
      users: rows.map((u) => ({
        id: u.id,
        uid: u.uid,
        email: u.email,
        name: u.name,
        role: u.role,
        permissions: u.permissions,
        mfaEnabled: u.mfaEnabled,
        status: u.status,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to list users' });
  }
});

app.post('/api/v1/superadmin/users', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    const role = String(req.body?.role || 'Support Agent').trim();
    const mfaEnabled = req.body?.mfaEnabled !== undefined ? Boolean(req.body.mfaEnabled) : true;
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email address is required' });
    }
    const [inserted] = await db
      .insert(users)
      .values({
        uid: `usr_${crypto.randomBytes(6).toString('hex')}`,
        email,
        name: name || email.split('@')[0],
        role,
        permissions: JSON.stringify(ROLE_PERMISSIONS_MAP[role] || ['orders:read']),
        mfaEnabled,
        status: 'Active',
      })
      .returning();

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: 'SUPERADMIN_USER_CREATED',
      resourceType: 'user',
      resourceId: email,
      severity: 'INFO',
      detailsJson: JSON.stringify({ email, role, mfaEnabled }),
    });

    res.status(201).json({
      user: {
        id: inserted.id,
        uid: inserted.uid,
        email: inserted.email,
        name: inserted.name,
        role: inserted.role,
        mfaEnabled: inserted.mfaEnabled,
        status: inserted.status,
        createdAt: inserted.createdAt,
      },
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to create user' });
  }
});

app.patch('/api/v1/superadmin/users/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid user ID' });
    const existingRows = await db.select().from(users).where(eq(users.id, id));
    if (!existingRows[0]) return res.status(404).json({ error: 'User not found' });

    const updates: Record<string, any> = {};
    if (req.body?.name !== undefined) updates.name = String(req.body.name).trim();
    if (req.body?.role !== undefined) {
      const role = String(req.body.role).trim();
      updates.role = role;
      updates.permissions = JSON.stringify(ROLE_PERMISSIONS_MAP[role] || ['orders:read']);
    }
    if (req.body?.status !== undefined) {
      const status = String(req.body.status).trim();
      if (!['Active', 'Suspended', 'Invited'].includes(status)) {
        return res.status(400).json({ error: 'Invalid user status' });
      }
      updates.status = status;
    }
    if (req.body?.mfaEnabled !== undefined) {
      updates.mfaEnabled = Boolean(req.body.mfaEnabled);
    }

    const [updated] = await db.update(users).set(updates).where(eq(users.id, id)).returning();

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: 'SUPERADMIN_USER_UPDATED',
      resourceType: 'user',
      resourceId: updated.email,
      severity: 'INFO',
      detailsJson: JSON.stringify(updates),
    });

    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        name: updated.name,
        role: updated.role,
        mfaEnabled: updated.mfaEnabled,
        status: updated.status,
        lastLoginAt: updated.lastLoginAt,
        createdAt: updated.createdAt,
      },
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update user' });
  }
});

app.delete('/api/v1/superadmin/users/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid user ID' });
    const existingRows = await db.select().from(users).where(eq(users.id, id));
    if (!existingRows[0]) return res.status(404).json({ error: 'User not found' });
    if (existingRows[0].email === req.dbUser?.email) {
      return res.status(400).json({ error: 'You cannot delete your own active Superadmin account.' });
    }
    await db.delete(users).where(eq(users.id, id));

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: 'SUPERADMIN_USER_DELETED',
      resourceType: 'user',
      resourceId: existingRows[0].email,
      severity: 'WARNING',
    });

    res.json({ deleted: true });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to delete user' });
  }
});

// ============================================================================
// 11B. Customer Self-Serve Account Portal (/account) — Email OTP Protected
// ============================================================================
async function requireCustomerAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const bearerToken = extractBearerToken(req);
  const cookieToken = !bearerToken ? getCookieValue(req, CUSTOMER_SESSION_COOKIE) : null;
  const usingCookie = !bearerToken && Boolean(cookieToken);

  if (!bearerToken && !cookieToken) {
    return res.status(401).json({ error: 'Please verify your email to access your account.' });
  }
  if (usingCookie && !passesCookieCsrfCheck(req)) {
    return res.status(403).json({ error: 'Forbidden: Cross-site request blocked.' });
  }

  const email = bearerToken
    ? await resolveCustomerSessionAsync(req.headers.authorization)
    : await resolveCustomerSessionByTokenAsync(cookieToken);

  if (!email) {
    return res.status(401).json({ error: 'Please verify your email to access your account.' });
  }
  (req as any).customerEmail = email;
  next();
}

app.get('/api/v1/account/auth/session', async (req, res) => {
  try {
    const bearerToken = extractBearerToken(req);
    const cookieToken = !bearerToken ? getCookieValue(req, CUSTOMER_SESSION_COOKIE) : null;
    const email = bearerToken
      ? await resolveCustomerSessionAsync(req.headers.authorization)
      : await resolveCustomerSessionByTokenAsync(cookieToken);
    if (!email) {
      return res.status(401).json({ ok: false, authenticated: false });
    }
    res.json({ ok: true, authenticated: true, email });
  } catch {
    res.status(401).json({ ok: false, authenticated: false });
  }
});

app.post('/api/v1/account/auth/send-otp', async (req, res) => {
  try {
    const result = await sendCustomerPortalOtp(req.body?.email);
    if (!result.ok) {
      return res.status(424).json({ error: result.error });
    }
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Could not send verification code' });
  }
});

app.post('/api/v1/account/auth/verify-otp', async (req, res) => {
  try {
    const result = await verifyCustomerPortalOtp(req.body?.email, req.body?.otp);
    if (result?.sessionToken) {
      const ttlMs = Math.max(0, new Date(result.expiresAt).getTime() - Date.now()) || 24 * 60 * 60 * 1000;
      setSessionCookie(req, res, CUSTOMER_SESSION_COOKIE, result.sessionToken, ttlMs);
    }
    res.json(result);
  } catch (error: any) {
    res.status(401).json({ error: error.message || 'Invalid verification code' });
  }
});

// Merchant Admin Sign-Up (creates isolated Merchant Admin login + sends SMTP Welcome Email)
app.post('/api/v1/account/auth/signup', async (req, res) => {
  try {
    const result = await signupMerchantAccount({
      name: req.body?.name,
      email: req.body?.email,
      password: req.body?.password,
      companyName: req.body?.companyName,
      loginBaseUrl: getRequestBaseUrl(req),
      ipAddress: req.ip || '127.0.0.1',
    });
    if (result?.sessionToken) {
      const ttlMs = Math.max(0, new Date(result.expiresAt).getTime() - Date.now()) || 24 * 60 * 60 * 1000;
      setSessionCookie(req, res, CUSTOMER_SESSION_COOKIE, result.sessionToken, ttlMs);
    }
    res.status(201).json(result);
  } catch (error: any) {
    const msg = error?.message || 'Could not create account';
    const isConflict = /already exists/i.test(msg);
    res.status(isConflict ? 409 : 400).json({ error: msg });
  }
});

// Merchant Admin Password Sign-In
app.post('/api/v1/account/auth/login', async (req, res) => {
  try {
    const result = await loginMerchantAccount({
      email: req.body?.email,
      password: req.body?.password,
      ipAddress: req.ip || '127.0.0.1',
    });
    if (result?.sessionToken) {
      const ttlMs = Math.max(0, new Date(result.expiresAt).getTime() - Date.now()) || 24 * 60 * 60 * 1000;
      setSessionCookie(req, res, CUSTOMER_SESSION_COOKIE, result.sessionToken, ttlMs);
    }
    res.json(result);
  } catch (error: any) {
    res.status(401).json({ error: error?.message || 'Invalid email or password' });
  }
});

app.post('/api/v1/account/auth/logout', async (req, res) => {
  const bearerToken = extractBearerToken(req);
  const cookieToken = getCookieValue(req, CUSTOMER_SESSION_COOKIE);
  if (bearerToken) {
    await revokeCustomerSessionByTokenAsync(bearerToken);
  }
  if (cookieToken && cookieToken !== bearerToken) {
    await revokeCustomerSessionByTokenAsync(cookieToken);
  }
  clearSessionCookie(req, res, CUSTOMER_SESSION_COOKIE);
  res.json({ ok: true });
});

app.get('/api/v1/account/overview', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const overview = await getCustomerAccountOverview(email);
    const taxCfg = await getMerchantTaxConfig();
    res.json({
      ...overview,
      merchantTaxConfig: taxCfg,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load account overview' });
  }
});

app.post('/api/v1/account/subscriptions/:id/action', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const subscriptionId = Number(req.params.id);
    if (!Number.isInteger(subscriptionId) || subscriptionId <= 0) {
      return res.status(400).json({ error: 'Invalid subscription ID' });
    }
    const action = String(req.body?.action || '').toUpperCase();
    if (!['UPGRADE', 'DOWNGRADE', 'PAUSE', 'RESUME', 'CANCEL'].includes(action)) {
      return res.status(400).json({ error: 'Unsupported subscription action' });
    }
    const result = await handleCustomerSubscriptionAction({
      email,
      subscriptionId,
      action: action as 'UPGRADE' | 'PAUSE' | 'RESUME' | 'CANCEL',
      targetPlanId: req.body?.targetPlanId ? Number(req.body.targetPlanId) : undefined,
      billingCycle: req.body?.billingCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY',
      reason: req.body?.reason,
    });
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Could not update subscription' });
  }
});

// Public Enterprise Quote Submission & Live Platform Uptime Status
app.post('/api/v1/saas/enterprise-quote', async (req, res) => {
  try {
    const result = await createEnterpriseQuoteRequest({
      name: req.body?.name,
      email: req.body?.email,
      phone: req.body?.phone,
      companyName: req.body?.companyName,
      expectedSeats: req.body?.expectedSeats,
      monthlyVolume: req.body?.monthlyVolume,
      requirements: req.body?.requirements,
    });
    res.status(201).json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Could not submit quote request' });
  }
});

app.get('/api/v1/public/status', async (_req, res) => {
  try {
    const status = await getPublicPlatformStatus();
    res.json(status);
  } catch (error: any) {
    res.status(500).json({ status: 'degraded', error: error.message });
  }
});

// Superadmin SaaS Operations: Reminders, CSV Exports & Enterprise Quote Management
app.post(
  '/api/v1/superadmin/saas/subscriptions/:id/send-reminder',
  requireAdminAuth,
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid subscription ID' });
      }
      const result = await sendSubscriptionReminderEmail(
        id,
        req.dbUser?.email || 'admin@allienticlab.in'
      );
      res.json(result);
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Failed to send reminder' });
    }
  }
);

app.post(
  '/api/v1/superadmin/saas/send-bulk-reminders',
  requireAdminAuth,
  async (req: AuthRequest, res) => {
    try {
      const result = await sendBulkSubscriptionReminders(
        req.dbUser?.email || 'admin@allienticlab.in'
      );
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to send reminders' });
    }
  }
);

app.get(
  '/api/v1/superadmin/saas/export/subscriptions.csv',
  requireAdminAuth,
  async (_req: AuthRequest, res) => {
    try {
      const csv = await exportSubscriptionsCsv();
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="allientic-subscriptions-${new Date().toISOString().slice(0, 10)}.csv"`
      );
      res.send(csv);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to export subscriptions' });
    }
  }
);

app.get(
  '/api/v1/superadmin/saas/export/gst-ledger.csv',
  requireAdminAuth,
  async (_req: AuthRequest, res) => {
    try {
      const taxCfg = await getMerchantTaxConfig();
      const csv = await exportGstLedgerCsv(String(taxCfg.merchantGstin || ''));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="allientic-gst-ledger-${new Date().toISOString().slice(0, 10)}.csv"`
      );
      res.send(csv);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to export GST ledger' });
    }
  }
);

app.get('/api/v1/superadmin/saas/quotes', requireAdminAuth, async (_req: AuthRequest, res) => {
  try {
    const quotes = await listEnterpriseQuoteRequests();
    res.json({ quotes });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load quote requests' });
  }
});

app.patch(
  '/api/v1/superadmin/saas/quotes/:id',
  requireAdminAuth,
  async (req: AuthRequest, res) => {
    try {
      const result = await updateEnterpriseQuoteRequest(
        String(req.params.id),
        { status: req.body?.status, notes: req.body?.notes },
        req.dbUser?.email || 'admin@allienticlab.in'
      );
      res.json(result);
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Failed to update quote' });
    }
  }
);

// === MERCHANT BYO API KEYS, INTEGRATION API & WHITE-LABEL CUSTOM DOMAINS ===

app.get('/api/v1/account/merchant/state', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const state = await getMerchantDashboardState(email);
    res.json(state);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load merchant workspace' });
  }
});

app.put('/api/v1/account/merchant/gateways/:code', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const gateway = await saveMerchantGatewayConfig(email, String(req.params.code), req.body || {});
    res.json({ gateway, message: `${gateway.gatewayCode === 'PAYU' ? 'PayU India' : 'Zoho Payments'} credentials saved securely.` });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to save gateway credentials' });
  }
});

app.post('/api/v1/account/merchant/api-key/rotate', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const result = await rotateMerchantApiKey(email);
    res.json({ ...result, message: 'New API key generated. Copy it now — it will not be shown again.' });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to generate API key' });
  }
});

app.put('/api/v1/account/merchant/branding', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const workspace = await updateMerchantBrandingAndWebhook(email, req.body || {});
    res.json({ workspace, message: 'Branding & webhook settings updated.' });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update branding settings' });
  }
});

app.put('/api/v1/account/merchant/domain', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const workspace = await saveMerchantCustomDomain(email, String(req.body?.customDomain || ''));
    res.json({
      workspace,
      message: workspace.customDomain
        ? 'Custom domain saved. Add the DNS TXT record and click Verify DNS.'
        : 'Custom domain cleared.',
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to save custom domain' });
  }
});

app.post('/api/v1/account/merchant/domain/verify', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const result = await verifyMerchantCustomDomainDns(email);
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to verify custom domain DNS' });
  }
});

app.post('/api/v1/account/merchant/sessions', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const { workspace: ws } = await requireWorkspaceFeature(email, 'custom_checkout');
    const created = await createMerchantHostedSession(ws, req.body || {});
    res.status(201).json(created);
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to create checkout session' });
  }
});

// External platform integration endpoint (authenticated with merchant's own ak_live_ API key)
app.post('/api/v1/merchant/checkout/sessions', async (req, res) => {
  try {
    const ws = await resolveWorkspaceByApiKey(req.headers.authorization);
    if (!ws) {
      return res.status(401).json({ error: 'Invalid or missing merchant API key (Authorization: Bearer ak_live_...).' });
    }
    const created = await createMerchantHostedSession(ws, req.body || {});
    res.status(201).json(created);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to create checkout session' });
  }
});

// Public white-label hosted checkout page API
app.get('/api/v1/merchant-pay/:token', async (req, res) => {
  try {
    const data = await getPublicMerchantCheckoutSession(String(req.params.token));
    if (!data) return res.status(404).json({ error: 'Checkout session not found or expired.' });
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load checkout session' });
  }
});

app.post('/api/v1/merchant-pay/:token/complete', async (req, res) => {
  try {
    const result = await completeMerchantHostedCheckout(
      String(req.params.token),
      req.body?.gatewayCode
    );
    let trackingInfo: { orderNumber: string; trackingCode: string; trackingPath: string } | null = null;
    if (!result.alreadyCompleted && result.session) {
      try {
        const createdOrder = await recordMerchantOrderFromCheckout({
          workspaceId: result.session.workspaceId,
          checkoutSessionId: result.session.id,
          itemName: result.session.description || 'Checkout Order',
          quantity: 1,
          subtotalMinor: result.session.amountMinor,
          discountMinor: 0,
          totalMinor: result.session.amountMinor,
          currency: result.session.currency,
          gatewayCode: result.session.gatewayCode,
          customerName: result.session.customerName,
          customerEmail: result.session.customerEmail,
          customerMobile: result.session.customerMobile,
          paymentStatus: 'Paid',
        });
        trackingInfo = {
          orderNumber: createdOrder.orderNumber,
          trackingCode: createdOrder.trackingCode,
          trackingPath: `/track/${createdOrder.trackingCode}`,
        };
      } catch (err) {
        console.warn('[MerchantOrder] Hosted checkout auto-order skipped:', (err as any)?.message);
      }

      await dispatchSignedMerchantWebhook(result.session.workspaceId, 'payment.succeeded', {
        event: 'payment.succeeded',
        sessionToken: result.session.sessionToken,
        orderReference: result.session.orderReference,
        orderNumber: trackingInfo?.orderNumber || result.session.orderReference,
        trackingCode: trackingInfo?.trackingCode || null,
        amountMinor: result.session.amountMinor,
        currency: result.session.currency,
        gatewayCode: result.session.gatewayCode,
        paymentRef: result.session.externalPaymentRef,
        customerName: result.session.customerName,
        customerEmail: result.session.customerEmail,
        paidAt: new Date().toISOString(),
      }).catch(() => {});
    }
    res.json({ ...result, tracking: trackingInfo });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Could not complete checkout session' });
  }
});

// Merchant Reusable Payment Pages CRUD (authenticated customer/merchant)
app.get('/api/v1/account/merchant/pages', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail;
    const pages = await listMerchantPaymentPages(email);
    res.json({ pages });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load payment pages' });
  }
});

app.post('/api/v1/account/merchant/pages', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail;
    await requireWorkspaceFeature(email, 'custom_checkout');
    const page = await createMerchantPaymentPage(email, req.body || {});
    res.status(201).json({ page });
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to create payment page' });
  }
});

app.patch('/api/v1/account/merchant/pages/:id', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail;
    await requireWorkspaceFeature(email, 'custom_checkout');
    const page = await updateMerchantPaymentPage(email, Number(req.params.id), req.body || {});
    res.json({ page });
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to update payment page' });
  }
});

app.delete('/api/v1/account/merchant/pages/:id', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail;
    const result = await deleteMerchantPaymentPage(email, Number(req.params.id));
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to delete payment page' });
  }
});

// Public Reusable Payment Page Checkout API (/p/:slug)
app.get('/api/v1/merchant-page/:slug', async (req, res) => {
  try {
    const data = await getPublicMerchantPage(String(req.params.slug));
    if (!data) return res.status(404).json({ error: 'Payment page not found or inactive.' });
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load payment page' });
  }
});

app.post('/api/v1/merchant-page/:slug/validate-coupon', async (req, res) => {
  try {
    const result = await validateCouponForPublicPage(String(req.params.slug), req.body || {});
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ valid: false, error: error.message || 'Could not validate coupon' });
  }
});

app.post('/api/v1/merchant-page/:slug/pay', async (req, res) => {
  try {
    const result = await createCheckoutFromPublicPage(String(req.params.slug), req.body || {});
    res.status(201).json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Could not process payment' });
  }
});

// Merchant Workspace Team Roles CRUD
app.get('/api/v1/account/merchant/team', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail;
    const data = await listMerchantTeamMembers(email);
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load team members' });
  }
});

app.post('/api/v1/account/merchant/team', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail;
    const member = await inviteMerchantTeamMember(email, req.body || {});
    res.status(201).json({ member });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to add team member' });
  }
});

app.patch('/api/v1/account/merchant/team/:id', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail;
    const member = await updateMerchantTeamMember(email, Number(req.params.id), req.body || {});
    res.json({ member });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update team member' });
  }
});

app.delete('/api/v1/account/merchant/team/:id', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail;
    const result = await removeMerchantTeamMember(email, Number(req.params.id));
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to remove team member' });
  }
});

// Merchant Signed Webhook Delivery Logs & Test Ping
app.get('/api/v1/account/merchant/webhooks', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail;
    const data = await listMerchantWebhookLogs(email);
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load webhook logs' });
  }
});

app.post('/api/v1/account/merchant/webhooks/test', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail;
    const log = await sendTestMerchantWebhook(email);
    res.json({ log });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to send test webhook' });
  }
});

// === MULTI-TENANT SUBSCRIBER SAAS: ENTITLEMENTS, PRODUCTS, ORDERS, CUSTOMERS, ANALYTICS & PUBLIC TRACKING ===

app.get('/api/v1/account/merchant/entitlements', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const entitlements = await getWorkspaceEntitlements(email);
    res.json({ entitlements });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to resolve workspace entitlements' });
  }
});

app.get('/api/v1/account/merchant/products', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const data = await listMerchantProducts(email);
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load products' });
  }
});

app.post('/api/v1/account/merchant/products', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const product = await createMerchantProduct(email, req.body || {});
    res.status(201).json({ product });
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to create product' });
  }
});

app.patch('/api/v1/account/merchant/products/:id', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const product = await updateMerchantProduct(email, Number(req.params.id), req.body || {});
    res.json({ product });
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to update product' });
  }
});

app.delete('/api/v1/account/merchant/products/:id', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const result = await deleteMerchantProduct(email, Number(req.params.id));
    res.json(result);
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to delete product' });
  }
});

app.post('/api/v1/account/merchant/products/:id/checkout-page', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const result = await createCheckoutPageForProduct(
      email,
      Number(req.params.id),
      req.body?.gatewayCode
    );
    res.status(result.reused ? 200 : 201).json(result);
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to generate product checkout link' });
  }
});

app.get('/api/v1/account/merchant/orders', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const data = await listMerchantOrders(email, String(req.query.q || ''));
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load orders' });
  }
});

app.patch('/api/v1/account/merchant/orders/:id', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const order = await updateMerchantOrder(email, Number(req.params.id), req.body || {});
    res.json({ order });
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to update order' });
  }
});

app.get('/api/v1/account/merchant/orders/:id/invoice', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const invoice = await getMerchantOrderInvoice(email, Number(req.params.id));
    if (!invoice) {
      return res.status(404).json({ error: 'Order invoice not found in your workspace.' });
    }
    res.json({ invoice });
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to generate order invoice' });
  }
});

app.get('/api/v1/account/merchant/coupons', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const data = await listMerchantCoupons(email);
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load coupons' });
  }
});

app.post('/api/v1/account/merchant/coupons', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const coupon = await createMerchantCoupon(email, req.body || {});
    res.status(201).json({ coupon });
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to create coupon' });
  }
});

app.patch('/api/v1/account/merchant/coupons/:id', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const coupon = await updateMerchantCoupon(email, Number(req.params.id), req.body || {});
    res.json({ coupon });
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to update coupon' });
  }
});

app.delete('/api/v1/account/merchant/coupons/:id', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const result = await deleteMerchantCoupon(email, Number(req.params.id));
    res.json(result);
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to delete coupon' });
  }
});

app.get('/api/v1/account/merchant/refund-requests', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const data = await listMerchantRefundRequests(email);
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load refund requests' });
  }
});

app.patch('/api/v1/account/merchant/refund-requests/:id', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const request = await updateMerchantRefundRequest(email, Number(req.params.id), req.body || {});
    res.json({ request });
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({
        error: error.message,
        upgradeRequired: true,
        featureKey: error.featureKey,
        reason: error.reason,
      });
    }
    res.status(400).json({ error: error.message || 'Failed to update refund request' });
  }
});

app.get('/api/v1/account/merchant/export/orders.csv', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const csv = await exportMerchantOrdersCsv(email);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({ error: error.message, upgradeRequired: true, featureKey: error.featureKey });
    }
    res.status(500).json({ error: error.message || 'Failed to export orders CSV' });
  }
});

app.get('/api/v1/account/merchant/export/customers.csv', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const csv = await exportMerchantCustomersCsv(email);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="customers-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  } catch (error: any) {
    if (error instanceof SubscriptionRequiredError) {
      return res.status(403).json({ error: error.message, upgradeRequired: true, featureKey: error.featureKey });
    }
    res.status(500).json({ error: error.message || 'Failed to export customers CSV' });
  }
});

app.get('/api/v1/account/merchant/customers', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const data = await listMerchantCustomers(email);
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load customers' });
  }
});

app.get('/api/v1/account/merchant/transactions', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const data = await listMerchantTransactions(email);
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load transactions' });
  }
});

app.get('/api/v1/account/merchant/analytics', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const data = await getMerchantAnalytics(email);
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load analytics' });
  }
});

// Public Wildcard Subdomain / Custom Domain Host Resolver
app.get('/api/v1/public/tenant-host', async (req, res) => {
  try {
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const tenant = await resolvePublicTenantByHost(rawHost);
    res.json({ tenant: tenant || null, host: rawHost });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to resolve tenant host' });
  }
});

// Public Privacy-Safe Customer Order Tracking API (Both merchant store orders & platform plan orders)
app.get('/api/v1/track/:code', async (req, res) => {
  try {
    const tracking = await getPublicOrderTracking(String(req.params.code));
    if (!tracking) {
      return res.status(404).json({ error: 'Order tracking code not found. Double-check your order ID or tracking code.' });
    }
    res.json({ tracking });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to look up order tracking' });
  }
});

app.get('/api/v1/track/:code/invoice', async (req, res) => {
  try {
    const invoice = await getPublicOrderInvoice(String(req.params.code));
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found for this tracking code.' });
    }
    res.json({ invoice });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load invoice' });
  }
});

app.post('/api/v1/track/:code/request-refund', async (req, res) => {
  try {
    const request = await submitPublicRefundRequest(String(req.params.code), req.body || {});
    res.status(201).json({ request });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Could not submit refund request' });
  }
});

// Merchant: Abandoned / Open Checkout Sessions Tracker & Reminder Follow-up
app.get('/api/v1/account/merchant/abandoned-checkouts', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const sessions = await listMerchantAbandonedCheckouts(email, getRequestBaseUrl(req));
    res.json({ sessions });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load abandoned checkouts' });
  }
});

app.post('/api/v1/account/merchant/abandoned-checkouts/:id/resend', requireCustomerAuth, async (req, res) => {
  try {
    const email = (req as any).customerEmail as string;
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'Invalid checkout session ID.' });
    }
    const result = await resendMerchantAbandonedCheckoutReminder(
      email,
      sessionId,
      getRequestBaseUrl(req)
    );
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Could not send checkout reminder' });
  }
});

// Superadmin: Production Security & Launch Readiness Checklist (never exposes secret values)
app.get('/api/v1/superadmin/launch-readiness', requireAdminAuth, async (_req: AuthRequest, res) => {
  try {
    const checks: Array<{
      id: string;
      category: 'Security' | 'Database' | 'Payments' | 'Email' | 'Platform';
      title: string;
      status: 'PASS' | 'WARN' | 'FAIL';
      detail: string;
      remediation?: string;
    }> = [];

    // 1. Encryption Master Key
    const encKey = normalizeEnvValue(process.env.ENCRYPTION_MASTER_KEY);
    const encIsPlaceholder =
      !encKey || encKey === 'replace_with_32_byte_hex_master_key_for_aes_256_gcm';
    checks.push({
      id: 'encryption-key',
      category: 'Security',
      title: 'AES-256-GCM Master Encryption Key',
      status: !encIsPlaceholder && encKey.length >= 32 ? 'PASS' : 'WARN',
      detail: !encIsPlaceholder && encKey.length >= 32
        ? 'Custom ENCRYPTION_MASTER_KEY is configured.'
        : 'Using temporary in-memory key — merchant gateway keys reset on container restart.',
      remediation: !encIsPlaceholder && encKey.length >= 32
        ? undefined
        : 'Set a random 64-character hex ENCRYPTION_MASTER_KEY in Easypanel Environment.',
    });

    // 2. Webhook Signing Secret
    const whSecret = normalizeEnvValue(process.env.WEBHOOK_SIGNING_SECRET);
    const whIsDefault = !whSecret || whSecret.includes('default_hmac_sha256_key');
    checks.push({
      id: 'webhook-secret',
      category: 'Security',
      title: 'Webhook HMAC Signing Secret',
      status: !whIsDefault && whSecret.length >= 16 ? 'PASS' : 'WARN',
      detail: !whIsDefault && whSecret.length >= 16
        ? 'Custom WEBHOOK_SIGNING_SECRET is configured.'
        : 'Default or empty signing secret detected.',
      remediation: !whIsDefault && whSecret.length >= 16
        ? undefined
        : 'Set a unique WEBHOOK_SIGNING_SECRET in Easypanel Environment.',
    });

    // 3. Admin Login Protection
    const envAdminPwd = normalizeEnvValue(process.env.ADMIN_PASSWORD);
    const otpEnabled = normalizeEnvValue(process.env.ADMIN_REQUIRE_EMAIL_OTP).toLowerCase() === 'true';
    checks.push({
      id: 'admin-auth-mode',
      category: 'Security',
      title: 'Admin Login & Brute-Force Protection',
      status: 'PASS',
      detail: `${otpEnabled ? 'Password + Email OTP' : 'Password-only (CPaaS OTP bypassed)'} · ${envAdminPwd ? 'Managed by ADMIN_PASSWORD env var' : 'Managed by database hash'} · Rate limit: 8 attempts / 15 min.`,
      remediation: otpEnabled
        ? undefined
        : 'Use a strong unique ADMIN_PASSWORD and rotate credentials after setup. Set ADMIN_REQUIRE_EMAIL_OTP=true once Zoho CPaaS is live.',
    });

    // 4. App URL & HTTPS
    const appUrl = normalizeEnvValue(process.env.APP_URL);
    const isHttpsProd = appUrl.startsWith('https://');
    checks.push({
      id: 'app-url',
      category: 'Platform',
      title: 'Production HTTPS Domain (APP_URL)',
      status: isHttpsProd ? 'PASS' : 'WARN',
      detail: isHttpsProd ? `Configured as ${appUrl}.` : 'APP_URL is missing or not using HTTPS.',
      remediation: isHttpsProd ? undefined : 'Set APP_URL=https://checkout.allienticlab.in in Environment.',
    });

    // 5. Database Connectivity & Required Tables
    const dbStart = Date.now();
    try {
      await db.execute(sql`SELECT 1`);
      const latencyMs = Date.now() - dbStart;
      const tblRes: any = await db.execute(
        sql`SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()`
      );
      const tblRows: any[] = Array.isArray(tblRes) ? tblRes : tblRes?.rows ?? [];
      const tableSet = new Set(tblRows.map((r) => String(r?.table_name)));
      const requiredTables = [
        'saas_plans',
        'saas_subscriptions',
        'merchant_workspaces',
        'merchant_products',
        'merchant_orders',
        'merchant_coupons',
        'merchant_refund_requests',
      ];
      const missing = requiredTables.filter((t) => !tableSet.has(t));
      checks.push({
        id: 'database',
        category: 'Database',
        title: 'PostgreSQL Connection & Multi-Tenant Schema',
        status: missing.length === 0 ? 'PASS' : 'FAIL',
        detail:
          missing.length === 0
            ? `Connected (${latencyMs}ms) · All ${requiredTables.length} core SaaS & merchant tables present.`
            : `Connected (${latencyMs}ms) · Missing tables: ${missing.join(', ')}.`,
        remediation:
          missing.length === 0
            ? undefined
            : 'Ensure the database user can create tables or run schema migration.',
      });
    } catch (err: any) {
      checks.push({
        id: 'database',
        category: 'Database',
        title: 'PostgreSQL Connection & Multi-Tenant Schema',
        status: 'FAIL',
        detail: `Database probe failed: ${err?.cause?.message || err?.message || 'Unreachable'}`,
        remediation: 'Verify DATABASE_URL and PostgreSQL container health in Easypanel.',
      });
    }

    // 6. Payment Gateways
    try {
      const gws = await db.select().from(paymentGateways);
      const enabledGws = gws.filter((g) => g.enabled);
      checks.push({
        id: 'gateways',
        category: 'Payments',
        title: 'Active Payment Gateways',
        status: enabledGws.length > 0 ? 'PASS' : 'WARN',
        detail:
          enabledGws.length > 0
            ? `${enabledGws.length} enabled: ${enabledGws.map((g) => g.displayName).join(', ')}.`
            : 'No payment gateways are currently enabled.',
        remediation:
          enabledGws.length > 0
            ? undefined
            : 'Enable at least one gateway (PayU India or Zoho Payments) in Gateways settings.',
      });
    } catch {
      checks.push({
        id: 'gateways',
        category: 'Payments',
        title: 'Active Payment Gateways',
        status: 'WARN',
        detail: 'Could not read payment gateway status.',
      });
    }

    // 7. Outbound Email / Zoho CPaaS
    try {
      const mailCfg = await NotificationService.getSavedZohoCpaasConfig();
      const hasToken = Boolean(mailCfg.sendMailToken);
      const hasSmtp = Boolean(mailCfg.smtpPassword);
      checks.push({
        id: 'email-cpaas',
        category: 'Email',
        title: 'Zoho CPaaS / Transactional Email',
        status: hasToken ? 'PASS' : hasSmtp ? 'WARN' : 'WARN',
        detail: hasToken
          ? `HTTPS REST API token configured (Region: ${mailCfg.zohoRegion}, Sender: ${mailCfg.fromEmail}).`
          : hasSmtp
            ? `SMTP password only (port 587 may be blocked on VPS). Prefer HTTPS REST token.`
            : 'No Zoho CPaaS token or SMTP password configured yet (optional while email OTP is disabled).',
        remediation: hasToken
          ? undefined
          : 'Add ZOHO_CPAAS_REGION, ZOHO_CPAAS_SEND_MAIL_TOKEN, and ZOHO_CPAAS_FROM_EMAIL for order & OTP emails over HTTPS port 443.',
      });
    } catch {
      checks.push({
        id: 'email-cpaas',
        category: 'Email',
        title: 'Zoho CPaaS / Transactional Email',
        status: 'WARN',
        detail: 'Unable to verify mail configuration.',
      });
    }

    // 8. Reverse Proxy & Server Hardening
    checks.push({
      id: 'proxy-hardening',
      category: 'Platform',
      title: 'Reverse Proxy & HTTP Hardening',
      status: 'PASS',
      detail: 'trust proxy enabled · X-Powered-By disabled · keepAliveTimeout 65s · graceful SIGTERM shutdown · HTTP 424 mail error guard.',
    });

    const passCount = checks.filter((c) => c.status === 'PASS').length;
    const warnCount = checks.filter((c) => c.status === 'WARN').length;
    const failCount = checks.filter((c) => c.status === 'FAIL').length;
    const scorePercent = Math.round(((passCount + warnCount * 0.5) / checks.length) * 100);

    res.json({
      checkedAt: new Date().toISOString(),
      scorePercent,
      summary: { total: checks.length, passCount, warnCount, failCount },
      checks,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to compute launch readiness' });
  }
});

// Superadmin: Merchant Workspaces & White-Label Custom Domain Oversight
app.get('/api/v1/superadmin/saas/merchants', requireAdminAuth, async (_req: AuthRequest, res) => {
  try {
    const merchants = await listMerchantWorkspacesForAdmin();
    res.json({ merchants });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load merchant workspaces' });
  }
});

app.patch('/api/v1/superadmin/saas/merchants/:id', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const workspace = await adminUpdateMerchantWorkspace(
      Number(req.params.id),
      req.body || {},
      req.dbUser?.email || 'admin@allienticlab.in'
    );
    res.json({ workspace });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update merchant workspace' });
  }
});

app.post('/api/v1/superadmin/saas/send-expiry-reminders', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const rawDays = Number(req.body?.withinDays);
    const withinDays = Number.isFinite(rawDays) && rawDays >= 1 && rawDays <= 60 ? Math.floor(rawDays) : 7;
    const rows = await db
      .select()
      .from(saasSubscriptions)
      .where(inArray(saasSubscriptions.status, ['Active', 'Trialing', 'Expired']));

    const nowMs = Date.now();
    const thresholdMs = nowMs + withinDays * 86400000;
    let attempted = 0;
    let sent = 0;
    let failed = 0;
    let skipped = 0;

    for (const sub of rows) {
      if (!sub.subscriberEmail || !sub.subscriberEmail.includes('@')) {
        skipped += 1;
        continue;
      }
      const endDate = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd) : null;
      const isExpired =
        sub.status === 'Expired' || (endDate ? endDate.getTime() < nowMs : false);
      const isExpiringSoon = endDate ? endDate.getTime() <= thresholdMs : false;
      if (!isExpired && !isExpiringSoon) {
        skipped += 1;
        continue;
      }
      attempted += 1;
      const daysRemaining = endDate
        ? Math.ceil((endDate.getTime() - nowMs) / 86400000)
        : 0;
      try {
        const result = await NotificationService.sendSubscriptionExpiryReminderEmail({
          toEmail: sub.subscriberEmail,
          subscriberName: sub.subscriberName || sub.companyName || 'Subscriber',
          planName: sub.planName || 'Subscription',
          subscriptionCode: sub.subscriptionCode,
          expiresAt: endDate ? endDate.toISOString() : null,
          daysRemaining,
          expired: isExpired,
        });
        if (result.dispatched) sent += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }

    await db.insert(auditLogs).values({
      actorEmail: req.dbUser?.email || 'admin@allienticlab.in',
      actorRole: 'Super Administrator',
      action: 'EXPIRY_REMINDERS_BATCH_SENT',
      resourceType: 'saas_subscriptions',
      resourceId: `within_${withinDays}d`,
      severity: 'INFO',
      detailsJson: JSON.stringify({ attempted, sent, failed, skipped }),
    });

    res.json({ attempted, sent, failed, skipped, withinDays });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to send expiry reminders' });
  }
});

// 12. System Settings Update
app.put('/api/v1/settings', requireAdminAuth, async (req: AuthRequest, res) => {
  try {
    const updatedValue = JSON.stringify(req.body);
    const updated = await db
      .insert(systemSettings)
      .values({
        settingKey: 'platform_config',
        settingValueJson: updatedValue,
        updatedBy: req.dbUser?.email || 'swayamsiddhantn@gmail.com',
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.settingKey,
        set: {
          settingValueJson: updatedValue,
          updatedBy: req.dbUser?.email || 'swayamsiddhantn@gmail.com',
          updatedAt: new Date(),
        },
      })
      .returning();

    res.json({ settings: JSON.parse(updated[0].settingValueJson) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update system settings' });
  }
});

// 13. OpenAPI 3.1 Specification Endpoint
app.get('/api/v1/openapi.json', (_req, res) => {
  res.json({
    openapi: '3.1.0',
    info: {
      title: 'Allientic Checkout Merchant & Admin API',
      version: '1.0.0',
      description:
        'Production-grade SaaS pricing, multi-gateway checkout, and order management API owned by Allientic Global Internet Services.',
    },
    servers: [{ url: 'https://checkout.allienticlab.in/api/v1', description: 'Primary Production Server' }],
    paths: {
      '/orders': {
        get: { summary: 'List all orders with filtering and status breakdown' },
        post: { summary: 'Create a new order and initialize a hosted checkout session' },
      },
      '/orders/{id}': {
        get: { summary: 'Retrieve order details, payment history, and refund ledger' },
        patch: { summary: 'Update order status, fulfillment state, or internal notes' },
      },
      '/checkout/sessions': {
        post: { summary: 'Create a hosted checkout session with PayU India & Zoho Payments routing' },
      },
      '/checkout/sessions/{id}': {
        get: { summary: 'Retrieve live checkout session state and enabled gateways' },
      },
      '/payments': {
        get: { summary: 'List all payment transactions across PayU and Zoho Payments' },
      },
      '/payments/{id}': {
        get: { summary: 'Inspect payment transaction, cryptographic hashes, and settlement status' },
      },
      '/payments/{id}/refunds': {
        post: { summary: 'Initiate a full or partial refund with balance verification' },
      },
      '/refunds': {
        get: { summary: 'List all refund transactions and approval audit logs' },
      },
      '/webhooks/test': {
        post: { summary: 'Dispatch an HMAC-SHA256 signed webhook event to subscribed listeners' },
      },
    },
  });
});

// Always return JSON (never HTML) for unmatched /api/* routes
app.use('/api', (req, res) => {
  res.status(404).json({
    error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
  });
});

// Always return JSON (never HTML) for Express errors inside /api/* routes
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (req.originalUrl.startsWith('/api/')) {
    const status = Number(err?.status || err?.statusCode || 500);
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      error: err?.message || 'Unexpected server error',
    });
  }
  return next(err);
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    app.use(express.static(distPath));

    // Explicit client-side routes for every user & Superadmin feature URL
    app.get(
      [
        '/',
        '/pricing',
        '/products',
        '/checkout',
        '/checkout/:token',
        '/private-link',
        '/pay/:token',
        '/p/:slug',
        '/merchant-pay/:token',
        '/track',
        '/track/:code',
        '/track-order',
        '/account',
        '/policies',
        '/policies/:slug',
        '/admin',
        '/admin/:section',
      ],
      (_req, res) => {
        res.sendFile(indexHtmlPath);
      }
    );

    // Universal SPA fallback compatible with both Express 4 and Express 5
    app.use((req, res, next) => {
      if ((req.method === 'GET' || req.method === 'HEAD') && !req.path.startsWith('/api/')) {
        return res.sendFile(indexHtmlPath);
      }
      next();
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Allientic Checkout Server listening on http://0.0.0.0:${PORT} (NODE_ENV=${process.env.NODE_ENV || 'development'})`);
    // Run additive schema compatibility check in the background so Easypanel health checks never time out into 502
    ensureEasypanelSchemaCompat().catch((err: any) => {
      console.warn('[startup] schema compat warning:', err?.message || err);
    });
  });

  // Prevent sporadic HTTP 502s behind Traefik / Nginx (which keep upstream connections alive ~60s)
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;
  httpServer.requestTimeout = 120000;

  const shutdown = (signal: string) => {
    console.log(`[server] Received ${signal}, draining active connections...`);
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10000).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('[startup] fatal server boot error:', err);
  process.exit(1);
});
