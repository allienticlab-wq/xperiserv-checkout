import crypto from 'crypto';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  orders,
  payments,
  saasPlans,
  saasServiceDeliveries,
  saasSubscriptions,
  systemSettings,
} from '../db/schema.ts';
import {
  ensureSaasSchemaAndSeed,
  listPublicSaasPlans,
  sanitizeSafeEndpointUrl,
  startSaasPlanCheckout,
} from './saas.service.ts';
import { NotificationService } from './notification.service.ts';

interface CustomerOtpRecord {
  email: string;
  otpHash: string;
  salt: string;
  expiresAt: number;
  attempts: number;
  sentAt: number;
}

interface CustomerSessionRecord {
  email: string;
  createdAt: number;
  expiresAt: number;
}

const customerOtpStore = new Map<string, CustomerOtpRecord>();
const customerSessionStore = new Map<string, CustomerSessionRecord>();

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 45 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const ENTERPRISE_QUOTES_KEY = 'enterprise_quote_requests';

function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 180;
}

function hashOtp(otp: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${otp}`).digest('hex');
}

function safeFormatINR(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format((paise || 0) / 100);
}

// Neutralize CSV formula injection (=, +, -, @, tab, CR) and apply RFC-4180 quoting
export function csvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export async function sendCustomerPortalOtp(rawEmail: string) {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    throw new Error('Please enter a valid email address.');
  }

  const existing = customerOtpStore.get(email);
  const now = Date.now();
  if (existing && now - existing.sentAt < OTP_RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existing.sentAt)) / 1000);
    throw new Error(`Please wait ${waitSec}s before requesting another code.`);
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  customerOtpStore.set(email, {
    email,
    otpHash: hashOtp(otp, salt),
    salt,
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
    sentAt: now,
  });

  const dispatch = await NotificationService.sendVerificationOtpEmail({
    email,
    otp,
    expiresInMinutes: 10,
    purpose: 'account_login',
  });

  if (!dispatch.dispatched) {
    customerOtpStore.delete(email);
    return {
      ok: false,
      notConfigured: Boolean(dispatch.notConfigured),
      error:
        dispatch.error ||
        'Verification email could not be sent right now. Please try again later.',
    };
  }

  return {
    ok: true,
    email,
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    message: `A 6-digit sign-in code has been sent to ${email}.`,
  };
}

export async function verifyCustomerPortalOtp(rawEmail: string, rawOtp: string) {
  const email = normalizeEmail(rawEmail);
  const otp = String(rawOtp || '').trim();
  if (!isValidEmail(email) || !/^\d{6}$/.test(otp)) {
    throw new Error('Enter your email and the 6-digit verification code.');
  }

  const record = customerOtpStore.get(email);
  if (!record) {
    throw new Error('No active code found for this email. Please request a new code.');
  }

  if (Date.now() > record.expiresAt) {
    customerOtpStore.delete(email);
    throw new Error('This verification code has expired. Please request a new one.');
  }

  record.attempts += 1;
  if (record.attempts > OTP_MAX_ATTEMPTS) {
    customerOtpStore.delete(email);
    throw new Error('Too many incorrect attempts. Please request a new verification code.');
  }

  const expected = Buffer.from(record.otpHash, 'hex');
  const candidate = Buffer.from(hashOtp(otp, record.salt), 'hex');
  if (expected.length !== candidate.length || !crypto.timingSafeEqual(expected, candidate)) {
    throw new Error('Invalid verification code. Please double-check and try again.');
  }

  customerOtpStore.delete(email);

  return issueCustomerSessionAsync(email);
}

const CUSTOMER_SESSION_SETTING_PREFIX = 'cust_sess:';

function hashCustomerSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(`allientic_cust_sess_v1:${rawToken}`).digest('hex');
}

function getCustomerSessionKey(tokenHash: string): string {
  return `${CUSTOMER_SESSION_SETTING_PREFIX}${tokenHash}`;
}

async function persistCustomerSession(tokenHash: string, record: CustomerSessionRecord): Promise<void> {
  const key = getCustomerSessionKey(tokenHash);
  const payload = JSON.stringify({ ...record, tokenHash });
  try {
    const existing = await db
      .select({ id: systemSettings.id })
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, key))
      .limit(1);
    if (existing[0]) {
      await db
        .update(systemSettings)
        .set({ settingValueJson: payload, updatedBy: record.email, updatedAt: new Date() })
        .where(eq(systemSettings.settingKey, key));
    } else {
      await db.insert(systemSettings).values({
        settingKey: key,
        settingValueJson: payload,
        updatedBy: record.email,
      });
    }
  } catch (err) {
    console.warn('[customer-session] Failed to persist session to DB:', (err as any)?.message || err);
  }
}

async function loadPersistedCustomerSession(tokenHash: string): Promise<CustomerSessionRecord | null> {
  const key = getCustomerSessionKey(tokenHash);
  try {
    const rows = await db
      .select({ settingValueJson: systemSettings.settingValueJson })
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, key))
      .limit(1);
    if (!rows[0]?.settingValueJson) return null;
    const parsed = JSON.parse(rows[0].settingValueJson) as CustomerSessionRecord & { tokenHash?: string };
    if (!parsed || parsed.tokenHash !== tokenHash || !parsed.email || !parsed.expiresAt) {
      return null;
    }
    return { email: parsed.email, createdAt: parsed.createdAt, expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

async function deletePersistedCustomerSession(tokenHash: string): Promise<void> {
  try {
    await db.delete(systemSettings).where(eq(systemSettings.settingKey, getCustomerSessionKey(tokenHash)));
  } catch (err) {
    console.warn('[customer-session] Failed to delete persisted session:', (err as any)?.message || err);
  }
}

function createCustomerSessionRecord(rawEmail: string) {
  const email = normalizeEmail(rawEmail);
  const now = Date.now();
  for (const [tok, sess] of customerSessionStore.entries()) {
    if (now > sess.expiresAt) customerSessionStore.delete(tok);
  }
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashCustomerSessionToken(sessionToken);
  const record: CustomerSessionRecord = {
    email,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
  customerSessionStore.set(tokenHash, record);
  return { sessionToken, tokenHash, record };
}

export function issueCustomerSession(rawEmail: string) {
  const { sessionToken, tokenHash, record } = createCustomerSessionRecord(rawEmail);
  void persistCustomerSession(tokenHash, record);
  return {
    ok: true,
    sessionToken,
    email: record.email,
    expiresAt: new Date(record.expiresAt).toISOString(),
  };
}

export async function issueCustomerSessionAsync(rawEmail: string) {
  const { sessionToken, tokenHash, record } = createCustomerSessionRecord(rawEmail);
  await persistCustomerSession(tokenHash, record);
  return {
    ok: true,
    sessionToken,
    email: record.email,
    expiresAt: new Date(record.expiresAt).toISOString(),
  };
}

function extractRawCustomerToken(authHeader?: string): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token === 'cookie_session') return null;
  return token;
}

export function resolveCustomerSession(authHeader?: string): string | null {
  const token = extractRawCustomerToken(authHeader);
  if (!token) return null;
  const tokenHash = hashCustomerSessionToken(token);
  const sess = customerSessionStore.get(tokenHash);
  if (!sess) return null;
  if (Date.now() > sess.expiresAt) {
    customerSessionStore.delete(tokenHash);
    void deletePersistedCustomerSession(tokenHash);
    return null;
  }
  return sess.email;
}

export async function resolveCustomerSessionByTokenAsync(rawToken?: string | null): Promise<string | null> {
  const token = String(rawToken || '').trim();
  if (!token || token === 'cookie_session') return null;
  const tokenHash = hashCustomerSessionToken(token);
  let sess = customerSessionStore.get(tokenHash) || null;
  if (!sess) {
    sess = await loadPersistedCustomerSession(tokenHash);
    if (!sess) return null;
    customerSessionStore.set(tokenHash, sess);
  }
  if (Date.now() > sess.expiresAt) {
    customerSessionStore.delete(tokenHash);
    await deletePersistedCustomerSession(tokenHash);
    return null;
  }
  return sess.email;
}

export async function resolveCustomerSessionAsync(authHeader?: string): Promise<string | null> {
  const token = extractRawCustomerToken(authHeader);
  return resolveCustomerSessionByTokenAsync(token);
}

export function revokeCustomerSession(authHeader?: string) {
  const token = extractRawCustomerToken(authHeader);
  if (!token) return;
  const tokenHash = hashCustomerSessionToken(token);
  customerSessionStore.delete(tokenHash);
  void deletePersistedCustomerSession(tokenHash);
}

export async function revokeCustomerSessionByTokenAsync(rawToken?: string | null) {
  const token = String(rawToken || '').trim();
  if (!token || token === 'cookie_session') return;
  const tokenHash = hashCustomerSessionToken(token);
  customerSessionStore.delete(tokenHash);
  await deletePersistedCustomerSession(tokenHash);
}

export async function getCustomerAccountOverview(rawEmail: string) {
  await ensureSaasSchemaAndSeed();
  const email = normalizeEmail(rawEmail);

  const [allSubs, allServices, allOrders, plans] = await Promise.all([
    db.select().from(saasSubscriptions).orderBy(desc(saasSubscriptions.createdAt)),
    db.select().from(saasServiceDeliveries).orderBy(desc(saasServiceDeliveries.createdAt)),
    db.select().from(orders).orderBy(desc(orders.createdAt)),
    listPublicSaasPlans(),
  ]);

  const mySubs = allSubs.filter((s) => normalizeEmail(s.subscriberEmail) === email);
  const mySubIds = new Set(mySubs.map((s) => s.id));
  const myServices = allServices
    .filter((svc) => normalizeEmail(svc.customerEmail) === email || (svc.subscriptionId && mySubIds.has(svc.subscriptionId)))
    .map((svc) => ({
      ...svc,
      accessEndpoint: sanitizeSafeEndpointUrl(svc.accessEndpoint),
    }));

  const myOrders = allOrders.filter((o) => normalizeEmail(o.customerEmail) === email);
  const myOrderIds = myOrders.map((o) => o.id);
  const myPayments =
    myOrderIds.length > 0
      ? await db
          .select()
          .from(payments)
          .where(inArray(payments.orderId, myOrderIds))
          .orderBy(desc(payments.createdAt))
      : [];

  return {
    email,
    subscriptions: mySubs,
    services: myServices,
    orders: myOrders,
    payments: myPayments.map((p) => ({
      id: p.id,
      transactionId: p.transactionId,
      orderId: p.orderId,
      gatewayCode: p.gatewayCode,
      paymentMethod: p.paymentMethod,
      amountPaise: p.amountPaise,
      currency: p.currency,
      status: p.status,
      createdAt: p.createdAt,
    })),
    availablePlans: plans,
  };
}

export async function handleCustomerSubscriptionAction(input: {
  email: string;
  subscriptionId: number;
  action: 'UPGRADE' | 'DOWNGRADE' | 'PAUSE' | 'RESUME' | 'CANCEL';
  targetPlanId?: number;
  billingCycle?: 'MONTHLY' | 'YEARLY';
  reason?: string;
}) {
  await ensureSaasSchemaAndSeed();
  const email = normalizeEmail(input.email);
  const subRows = await db
    .select()
    .from(saasSubscriptions)
    .where(eq(saasSubscriptions.id, input.subscriptionId))
    .limit(1);

  const sub = subRows[0];
  if (!sub || normalizeEmail(sub.subscriberEmail) !== email) {
    throw new Error('Subscription not found for your account.');
  }

  const cleanReason = String(input.reason || '').trim().slice(0, 400);

  if (input.action === 'UPGRADE') {
    if (!input.targetPlanId) {
      throw new Error('Please choose a target plan to upgrade to.');
    }
    const checkout = await startSaasPlanCheckout({
      planId: Number(input.targetPlanId),
      billingCycle: input.billingCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY',
      customerName: sub.subscriberName,
      customerEmail: sub.subscriberEmail,
      customerMobile: sub.subscriberMobile,
      companyName: sub.companyName || undefined,
      gstin: sub.gstin || undefined,
      selectedGateway: sub.paymentGateway || undefined,
    });
    await db.insert(auditLogs).values({
      actorEmail: email,
      actorRole: 'Customer',
      action: 'CUSTOMER_SUBSCRIPTION_UPGRADE_STARTED',
      resourceType: 'saas_subscription',
      resourceId: String(sub.id),
      severity: 'INFO',
      detailsJson: JSON.stringify({
        fromPlan: sub.planName,
        toPlanId: input.targetPlanId,
        billingCycle: input.billingCycle || 'MONTHLY',
        newOrderNumber: checkout.order.orderNumber,
      }),
    });
    return {
      ok: true,
      action: 'UPGRADE',
      message: `Checkout prepared for your upgraded plan (${checkout.order.orderNumber}).`,
      checkoutSession: checkout.checkoutSession,
      order: checkout.order,
    };
  }

  if (input.action === 'DOWNGRADE') {
    if (!input.targetPlanId) {
      throw new Error('Please choose a target plan to switch to.');
    }
    const targetPlanRows = await db
      .select()
      .from(saasPlans)
      .where(eq(saasPlans.id, Number(input.targetPlanId)))
      .limit(1);
    const targetPlan = targetPlanRows[0];
    if (!targetPlan || !targetPlan.active) {
      throw new Error('Selected target plan is not currently available.');
    }
    const cycle = input.billingCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY';
    const basePaise =
      cycle === 'YEARLY' ? targetPlan.yearlyPricePaise : targetPlan.monthlyPricePaise;
    const taxRate = Number(targetPlan.taxRatePercent ?? 18);
    const taxPaise = Math.round((basePaise * taxRate) / 100);
    const totalPaise = basePaise + taxPaise;

    if (targetPlan.id === sub.planId && cycle === sub.billingCycle) {
      throw new Error('You are already on this plan and billing cycle.');
    }
    if (basePaise > sub.amountPaise) {
      throw new Error('Selected plan costs more than your current plan — use Upgrade to complete checkout.');
    }

    const noteLine = `[${new Date().toISOString().slice(0, 10)}] Customer downgraded from ${sub.planName} (${sub.billingCycle}) to ${targetPlan.name} (${cycle})${
      cleanReason ? `: ${cleanReason}` : ''
    }`;
    const updatedNotes = [sub.notes, noteLine].filter(Boolean).join('\n');

    const [updatedSub] = await db
      .update(saasSubscriptions)
      .set({
        planId: targetPlan.id,
        planSlug: targetPlan.slug,
        planName: targetPlan.name,
        billingCycle: cycle,
        amountPaise: basePaise,
        taxAmountPaise: taxPaise,
        totalAmountPaise: totalPaise,
        seatLimit: targetPlan.seatLimit,
        notes: updatedNotes,
        updatedAt: new Date(),
      })
      .where(eq(saasSubscriptions.id, sub.id))
      .returning();

    await db.insert(auditLogs).values({
      actorEmail: email,
      actorRole: 'Customer',
      action: 'CUSTOMER_SUBSCRIPTION_DOWNGRADED',
      resourceType: 'saas_subscription',
      resourceId: String(sub.id),
      severity: 'INFO',
      detailsJson: JSON.stringify({
        fromPlan: sub.planName,
        toPlan: targetPlan.name,
        billingCycle: cycle,
        newTotal: safeFormatINR(totalPaise),
        reason: cleanReason,
      }),
    });

    return {
      ok: true,
      action: 'DOWNGRADE',
      subscription: updatedSub,
      message: `Switched your subscription to ${targetPlan.name} (${cycle.toLowerCase()}). Updated limits apply immediately.`,
    };
  }

  const nextStatus =
    input.action === 'PAUSE'
      ? 'Paused'
      : input.action === 'RESUME'
      ? 'Active'
      : 'Cancelled';

  if (input.action === 'CANCEL' && sub.status === 'Cancelled') {
    throw new Error('This subscription is already cancelled.');
  }

  const noteLine = `[${new Date().toISOString().slice(0, 10)}] Customer requested ${input.action}${
    cleanReason ? `: ${cleanReason}` : ''
  }`;
  const updatedNotes = [sub.notes, noteLine].filter(Boolean).join('\n');

  const updated = await db
    .update(saasSubscriptions)
    .set({
      status: nextStatus,
      autoRenew: input.action === 'RESUME' ? true : false,
      notes: updatedNotes,
      updatedAt: new Date(),
    })
    .where(eq(saasSubscriptions.id, sub.id))
    .returning();

  await db.insert(auditLogs).values({
    actorEmail: email,
    actorRole: 'Customer',
    action: `CUSTOMER_SUBSCRIPTION_${input.action}`,
    resourceType: 'saas_subscription',
    resourceId: String(sub.id),
    severity: input.action === 'CANCEL' ? 'WARN' : 'INFO',
    detailsJson: JSON.stringify({ subscriptionCode: sub.subscriptionCode, reason: cleanReason }),
  });

  return {
    ok: true,
    action: input.action,
    subscription: updated[0],
    message:
      input.action === 'PAUSE'
        ? 'Your subscription has been paused and auto-renewal is disabled.'
        : input.action === 'RESUME'
        ? 'Your subscription is active again with auto-renewal enabled.'
        : 'Your subscription has been cancelled. Existing paid invoices remain downloadable.',
  };
}

export interface EnterpriseQuoteRequest {
  id: string;
  referenceCode: string;
  name: string;
  email: string;
  phone: string;
  companyName: string;
  expectedSeats: number;
  monthlyVolume: string;
  requirements: string;
  status: 'New' | 'Contacted' | 'Quoted' | 'Closed';
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export async function listEnterpriseQuoteRequests(): Promise<EnterpriseQuoteRequest[]> {
  const rows = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, ENTERPRISE_QUOTES_KEY))
    .limit(1);
  if (!rows[0]) return [];
  try {
    const parsed = JSON.parse(rows[0].settingValueJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function createEnterpriseQuoteRequest(input: {
  name: string;
  email: string;
  phone?: string;
  companyName: string;
  expectedSeats?: number;
  monthlyVolume?: string;
  requirements: string;
}) {
  const name = String(input.name || '').trim().slice(0, 120);
  const email = normalizeEmail(input.email);
  const phone = String(input.phone || '').trim().slice(0, 32);
  const companyName = String(input.companyName || '').trim().slice(0, 140);
  const expectedSeats = Math.max(1, Math.min(100000, Number(input.expectedSeats || 25)));
  const monthlyVolume = String(input.monthlyVolume || 'Custom / High Volume').trim().slice(0, 80);
  const requirements = String(input.requirements || '').trim().slice(0, 1200);

  if (!name || !isValidEmail(email) || !companyName || !requirements) {
    throw new Error('Please fill in your name, valid email, company name, and requirements.');
  }

  const list = await listEnterpriseQuoteRequests();
  const nowIso = new Date().toISOString();
  const ref = `ENT-${new Date().getFullYear()}-${String(crypto.randomInt(1000, 9999))}`;
  const entry: EnterpriseQuoteRequest = {
    id: crypto.randomUUID(),
    referenceCode: ref,
    name,
    email,
    phone,
    companyName,
    expectedSeats,
    monthlyVolume,
    requirements,
    status: 'New',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const nextList = [entry, ...list].slice(0, 200);
  const existing = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, ENTERPRISE_QUOTES_KEY))
    .limit(1);
  if (existing[0]) {
    await db
      .update(systemSettings)
      .set({
        settingValueJson: JSON.stringify(nextList),
        updatedBy: email,
        updatedAt: new Date(),
      })
      .where(eq(systemSettings.id, existing[0].id));
  } else {
    await db.insert(systemSettings).values({
      settingKey: ENTERPRISE_QUOTES_KEY,
      settingValueJson: JSON.stringify(nextList),
      updatedBy: email,
    });
  }

  await db.insert(auditLogs).values({
    actorEmail: email,
    actorRole: 'Prospect',
    action: 'ENTERPRISE_QUOTE_REQUESTED',
    resourceType: 'enterprise_quote',
    resourceId: ref,
    severity: 'INFO',
    detailsJson: JSON.stringify({ companyName, expectedSeats, monthlyVolume }),
  });

  // Notify confirmation log asynchronously without blocking quote submission
  NotificationService.sendAndLog({
    eventType: 'enterprise.quote',
    recipientEmail: email,
    customerName: name,
    orderNumber: ref,
    amountFormatted: 'Custom Quote',
    extraNote: `We received your enterprise inquiry for ${companyName} (${expectedSeats} seats · ${monthlyVolume}). Our team at Allientic Global Internet Services will reply within 1 business day.`,
  }).catch(() => {});

  return { ok: true, quote: entry };
}

export async function updateEnterpriseQuoteRequest(
  quoteId: string,
  updates: { status?: EnterpriseQuoteRequest['status']; notes?: string },
  actorEmail: string
) {
  const list = await listEnterpriseQuoteRequests();
  const idx = list.findIndex((q) => q.id === quoteId);
  if (idx === -1) throw new Error('Enterprise quote request not found.');

  const allowedStatuses = new Set(['New', 'Contacted', 'Quoted', 'Closed']);
  const nextStatus =
    updates.status && allowedStatuses.has(updates.status)
      ? updates.status
      : list[idx].status;

  list[idx] = {
    ...list[idx],
    status: nextStatus,
    notes: updates.notes !== undefined ? String(updates.notes).slice(0, 600) : list[idx].notes,
    updatedAt: new Date().toISOString(),
  };

  await db
    .update(systemSettings)
    .set({
      settingValueJson: JSON.stringify(list),
      updatedBy: actorEmail,
      updatedAt: new Date(),
    })
    .where(eq(systemSettings.settingKey, ENTERPRISE_QUOTES_KEY));

  return { ok: true, quote: list[idx] };
}

export async function sendSubscriptionReminderEmail(
  subscriptionId: number,
  actorEmail: string
) {
  await ensureSaasSchemaAndSeed();
  const rows = await db
    .select()
    .from(saasSubscriptions)
    .where(eq(saasSubscriptions.id, subscriptionId))
    .limit(1);
  const sub = rows[0];
  if (!sub) throw new Error('Subscription not found.');

  const isOverdue =
    sub.status === 'PastDue' ||
    sub.status === 'PendingPayment' ||
    (sub.nextBillingDate && new Date(sub.nextBillingDate).getTime() < Date.now());

  const logged = await NotificationService.sendAndLog({
    eventType: isOverdue ? 'subscription.overdue' : 'subscription.reminder',
    recipientEmail: sub.subscriberEmail,
    customerName: sub.subscriberName,
    orderNumber: sub.subscriptionCode,
    amountFormatted: safeFormatINR(sub.totalAmountPaise),
    extraNote: isOverdue
      ? `Your ${sub.planName} (${sub.billingCycle}) subscription payment is due. Visit /account or /checkout to settle and keep your services active under Allientic Global Internet Services.`
      : `Friendly reminder: your ${sub.planName} (${sub.billingCycle}) subscription is scheduled to renew${
          sub.nextBillingDate ? ` on ${new Date(sub.nextBillingDate).toLocaleDateString('en-IN')}` : ' soon'
        }. Manage your plan anytime at /account.`,
  });

  await db.insert(auditLogs).values({
    actorEmail,
    actorRole: 'Super Administrator',
    action: isOverdue ? 'SUBSCRIPTION_OVERDUE_ALERT_SENT' : 'SUBSCRIPTION_RENEWAL_REMINDER_SENT',
    resourceType: 'saas_subscription',
    resourceId: String(sub.id),
    severity: 'INFO',
    detailsJson: JSON.stringify({
      subscriptionCode: sub.subscriptionCode,
      recipient: sub.subscriberEmail,
      deliveryStatus: logged?.status || 'Unknown',
    }),
  });

  return {
    ok: true,
    type: isOverdue ? 'overdue' : 'reminder',
    recipient: sub.subscriberEmail,
    status: logged?.status || 'Logged',
  };
}

export async function sendBulkSubscriptionReminders(actorEmail: string) {
  await ensureSaasSchemaAndSeed();
  const subs = await db.select().from(saasSubscriptions);
  const now = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  const eligible = subs.filter((s) => {
    if (s.status === 'PastDue' || s.status === 'PendingPayment') return true;
    if (s.status === 'Active' && s.nextBillingDate) {
      const due = new Date(s.nextBillingDate).getTime();
      return due <= now + sevenDaysMs;
    }
    return false;
  });

  const results: Array<{ subscriptionCode: string; email: string; type: string; status: string }> =
    [];
  for (const sub of eligible.slice(0, 25)) {
    const r = await sendSubscriptionReminderEmail(sub.id, actorEmail);
    results.push({
      subscriptionCode: sub.subscriptionCode,
      email: r.recipient,
      type: r.type,
      status: r.status,
    });
  }
  return { ok: true, count: results.length, results };
}

export async function exportSubscriptionsCsv(): Promise<string> {
  await ensureSaasSchemaAndSeed();
  const rows = await db
    .select()
    .from(saasSubscriptions)
    .orderBy(desc(saasSubscriptions.createdAt));

  const header = [
    'Subscription Code',
    'Plan Name',
    'Billing Cycle',
    'Status',
    'Subscriber Name',
    'Subscriber Email',
    'Subscriber Mobile',
    'Company',
    'Customer GSTIN',
    'Subtotal (INR)',
    'GST (INR)',
    'Total (INR)',
    'Gateway',
    'Order Number',
    'Seat Limit',
    'Seats Used',
    'Auto Renew',
    'Next Billing Date',
    'Created At',
  ].map(csvCell);

  const lines = rows.map((r) =>
    [
      r.subscriptionCode,
      r.planName,
      r.billingCycle,
      r.status,
      r.subscriberName,
      r.subscriberEmail,
      r.subscriberMobile,
      r.companyName || '',
      r.gstin || '',
      (r.amountPaise / 100).toFixed(2),
      (r.taxAmountPaise / 100).toFixed(2),
      (r.totalAmountPaise / 100).toFixed(2),
      r.paymentGateway || '',
      r.orderNumber || '',
      r.seatLimit,
      r.seatsUsed,
      r.autoRenew ? 'Yes' : 'No',
      r.nextBillingDate ? new Date(r.nextBillingDate).toISOString().slice(0, 10) : '',
      r.createdAt ? new Date(r.createdAt).toISOString() : '',
    ]
      .map(csvCell)
      .join(',')
  );

  return [header.join(','), ...lines].join('\r\n');
}

export async function exportGstLedgerCsv(merchantGstin: string): Promise<string> {
  const [allOrders, allPayments] = await Promise.all([
    db.select().from(orders).orderBy(desc(orders.createdAt)),
    db.select().from(payments).orderBy(desc(payments.createdAt)),
  ]);
  const paymentByOrder = new Map<number, typeof allPayments[number]>();
  for (const p of allPayments) {
    if (!paymentByOrder.has(p.orderId) || p.status === 'Captured' || p.status === 'Paid') {
      paymentByOrder.set(p.orderId, p);
    }
  }

  const header = [
    'Invoice Number',
    'Order Number',
    'Order Date',
    'Legal Entity',
    'Merchant GSTIN',
    'Customer Name',
    'Customer Email',
    'Company',
    'Customer GSTIN',
    'Tax Type',
    'Taxable Value (INR)',
    'GST Amount (INR)',
    'Total Invoice (INR)',
    'Currency',
    'Payment Status',
    'Gateway',
    'Transaction ID',
  ].map(csvCell);

  const merchantState = merchantGstin.slice(0, 2);
  const lines = allOrders.map((ord) => {
    let bill: Record<string, any> = {};
    try {
      bill = JSON.parse(ord.billingAddress || '{}');
    } catch {
      bill = {};
    }
    const custGstin = String(bill.gstin || '').trim().toUpperCase();
    const sameState =
      merchantState && custGstin.length >= 2 && custGstin.slice(0, 2) === merchantState;
    const taxType = sameState ? 'CGST+SGST (Intra-State)' : 'IGST (Inter-State)';
    const p = paymentByOrder.get(ord.id);

    return [
      ord.invoiceNumber || `INV-${ord.orderNumber}`,
      ord.orderNumber,
      ord.createdAt ? new Date(ord.createdAt).toISOString().slice(0, 10) : '',
      'Allientic Global Internet Services',
      merchantGstin || 'PENDING_CONFIG',
      ord.customerName,
      ord.customerEmail,
      bill.companyName || '',
      custGstin,
      taxType,
      (ord.subtotalPaise / 100).toFixed(2),
      (ord.taxAmountPaise / 100).toFixed(2),
      (ord.totalAmountPaise / 100).toFixed(2),
      ord.currency,
      ord.paymentStatus,
      p?.gatewayCode || '',
      p?.transactionId || '',
    ]
      .map(csvCell)
      .join(',');
  });

  return [header.join(','), ...lines].join('\r\n');
}

export async function getPublicPlatformStatus() {
  const started = Date.now();
  let dbHealthy = false;
  try {
    await db.execute(sql`SELECT 1`);
    dbHealthy = true;
  } catch {
    dbHealthy = false;
  }
  const latencyMs = Date.now() - started;

  return {
    status: dbHealthy ? 'operational' : 'degraded',
    slaTarget: '99.9%',
    checkedAt: new Date().toISOString(),
    components: [
      { name: 'Pricing & Billing API', status: dbHealthy ? 'operational' : 'degraded' },
      { name: 'Database & Order Ledger', status: dbHealthy ? 'operational' : 'degraded', latencyMs },
      { name: 'Account & OTP Verification', status: dbHealthy ? 'operational' : 'degraded' },
    ],
  };
}
