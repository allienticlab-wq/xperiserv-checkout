import crypto from 'crypto';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  paymentGateways,
  zohoMandateEvents,
  zohoMandates,
} from '../db/schema.ts';
import { ensureSeeded, resolveZohoCredentials } from '../db/repository.ts';
import {
  checkNpciExecutionWindow,
  formatZohoMandateDate,
  ZohoMandateDebitRule,
  ZohoMandateFrequency,
  ZohoPaymentsAdapter,
  ZOHO_AUTOPAY_FREQUENCIES,
} from './gateways/zoho.adapter.ts';

const VALID_FREQUENCIES = new Set<string>(ZOHO_AUTOPAY_FREQUENCIES.map((f) => f.value));
const VALID_DEBIT_RULES = new Set<string>(['on', 'before', 'after']);

function normalizeMandateStatus(rawStatus?: string): string {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (!s) return 'PendingAuthorization';
  if (s === 'active' || s === 'approved' || s === 'authorized' || s === 'mandate_activated') {
    return 'Active';
  }
  if (s === 'paused' || s === 'mandate_paused') return 'Paused';
  if (
    s === 'revoked' ||
    s === 'cancelled' ||
    s === 'canceled' ||
    s === 'mandate_revoked' ||
    s === 'mandate_cancelled'
  ) {
    return 'Cancelled';
  }
  if (s === 'expired' || s === 'mandate_expired') return 'Expired';
  if (s === 'failed' || s === 'rejected' || s === 'mandate_failed') return 'Failed';
  if (s === 'completed') return 'Completed';
  return 'PendingAuthorization';
}

function isSameDayInIndia(dateStr: string): boolean {
  const normalized = formatZohoMandateDate(dateStr); // DD-MM-YYYY
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  const today = `${String(istNow.getUTCDate()).padStart(2, '0')}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${istNow.getUTCFullYear()}`;
  return normalized === today;
}

async function getZohoGatewayAndConfig() {
  await ensureSeeded();
  const rows = await db
    .select()
    .from(paymentGateways)
    .where(eq(paymentGateways.code, 'ZOHO_PAYMENTS'));
  const gateway = rows[0];
  const config = resolveZohoCredentials(gateway);
  return { gateway, config };
}

async function logMandateEvent(params: {
  mandateId: number;
  eventType: string;
  amountPaise?: number | null;
  externalId?: string | null;
  status: string;
  message: string;
  payloadJson?: string | null;
  actorEmail?: string | null;
}) {
  await db.insert(zohoMandateEvents).values({
    mandateId: params.mandateId,
    eventType: params.eventType,
    amountPaise: params.amountPaise ?? null,
    externalId: params.externalId ?? null,
    status: params.status,
    message: params.message,
    payloadJson: params.payloadJson ?? null,
    actorEmail: params.actorEmail ?? null,
  });
}

async function writeAudit(actorEmail: string, action: string, resourceId: string, details: Record<string, any>) {
  try {
    await db.insert(auditLogs).values({
      actorEmail,
      actorRole: 'Administrator',
      action,
      resourceType: 'ZOHO_AUTOPAY_MANDATE',
      resourceId,
      severity: 'INFO',
      detailsJson: JSON.stringify(details),
    });
  } catch {
    // Non-fatal
  }
}

export async function listZohoMandates() {
  const { gateway, config } = await getZohoGatewayAndConfig();
  const [mandates, events] = await Promise.all([
    db.select().from(zohoMandates).orderBy(desc(zohoMandates.createdAt)),
    db.select().from(zohoMandateEvents).orderBy(desc(zohoMandateEvents.createdAt)),
  ]);

  const eventsByMandate = new Map<number, typeof events>();
  for (const ev of events) {
    const list = eventsByMandate.get(ev.mandateId) || [];
    if (list.length < 25) list.push(ev);
    eventsByMandate.set(ev.mandateId, list);
  }

  const enriched = mandates.map((m) => ({
    ...m,
    events: eventsByMandate.get(m.id) || [],
  }));

  const activeMandates = mandates.filter((m) => m.status === 'Active');
  const authorizedCapPaise = activeMandates.reduce((sum, m) => sum + Number(m.maxAmountPaise || 0), 0);
  const totalCollectedPaise = mandates.reduce((sum, m) => sum + Number(m.totalCollectedPaise || 0), 0);
  const pendingCount = mandates.filter((m) => m.status === 'PendingAuthorization').length;

  return {
    mandates: enriched,
    kpis: {
      totalMandates: mandates.length,
      activeMandates: activeMandates.length,
      pendingAuthorization: pendingCount,
      authorizedCapPaise,
      totalCollectedPaise,
    },
    npciWindow: checkNpciExecutionWindow(),
    zohoReadiness: {
      enabled: Boolean(gateway?.enabled),
      environment: config.environment,
      region: config.region || 'IN',
      hasAccountId: Boolean(config.accountId),
      hasClientCredentials: Boolean(config.clientId && config.clientSecret),
      hasRefreshToken: Boolean(config.refreshToken),
      hasWebhookSecret: Boolean(config.webhookSecret),
      readyForLiveCalls: Boolean(
        config.accountId && config.clientId && config.clientSecret && config.refreshToken
      ),
    },
    frequencies: ZOHO_AUTOPAY_FREQUENCIES,
  };
}

export async function getZohoMandateById(id: number) {
  await ensureSeeded();
  const rows = await db.select().from(zohoMandates).where(eq(zohoMandates.id, id));
  const mandate = rows[0];
  if (!mandate) {
    throw new Error('Zoho AutoPay mandate not found.');
  }
  const events = await db
    .select()
    .from(zohoMandateEvents)
    .where(eq(zohoMandateEvents.mandateId, id))
    .orderBy(desc(zohoMandateEvents.createdAt));

  return { mandate, events, npciWindow: checkNpciExecutionWindow() };
}

export async function enrollZohoMandate(input: {
  customerName: string;
  customerEmail: string;
  customerMobile: string;
  description: string;
  maxAmountMajor: number;
  authAmountMajor?: number;
  frequency: string;
  debitDay?: number | null;
  debitRule?: string | null;
  startDate: string;
  endDate: string;
  orderId?: number | null;
  returnUrlBase: string;
  actorEmail: string;
  notes?: string;
}) {
  const { config } = await getZohoGatewayAndConfig();

  if (!config.accountId || !config.clientId || !config.clientSecret || !config.refreshToken) {
    throw new Error(
      'Zoho Payments India is not fully connected yet. Configure Account ID, Client ID, Client Secret, and complete OAuth authorization in Payment Gateways before enrolling AutoPay mandates.'
    );
  }

  const customerName = String(input.customerName || '').trim();
  const customerEmail = String(input.customerEmail || '').trim().toLowerCase();
  const customerMobile = String(input.customerMobile || '').replace(/[^\d+]/g, '').trim();
  if (!customerName) throw new Error('Customer name is required.');
  if (!customerEmail || !customerEmail.includes('@')) {
    throw new Error('A valid customer email is required.');
  }
  if (customerMobile.replace(/[^\d]/g, '').length < 10) {
    throw new Error('A valid 10-digit Indian mobile number is required for UPI AutoPay.');
  }

  const frequencyRaw = String(input.frequency || 'monthly').trim().toLowerCase();
  if (!VALID_FREQUENCIES.has(frequencyRaw)) {
    throw new Error(`Unsupported mandate frequency "${frequencyRaw}".`);
  }
  const frequency = frequencyRaw as ZohoMandateFrequency;

  const debitRuleRaw = String(input.debitRule || 'on').trim().toLowerCase();
  const debitRule = (VALID_DEBIT_RULES.has(debitRuleRaw) ? debitRuleRaw : 'on') as ZohoMandateDebitRule;

  const maxAmountMajor = Number(input.maxAmountMajor);
  if (!Number.isFinite(maxAmountMajor) || maxAmountMajor < 1 || maxAmountMajor > 100000) {
    throw new Error('Max AutoPay debit amount must be between ₹1 and ₹1,00,000.');
  }

  const startDate = formatZohoMandateDate(input.startDate);
  const endDate = formatZohoMandateDate(input.endDate);

  const sameDay = isSameDayInIndia(startDate);
  const minAuthMajor = sameDay ? 6 : 1;
  const authAmountMajor =
    input.authAmountMajor !== undefined && Number.isFinite(Number(input.authAmountMajor))
      ? Number(input.authAmountMajor)
      : minAuthMajor;

  if (authAmountMajor < minAuthMajor) {
    throw new Error(
      sameDay
        ? 'For same-day UPI AutoPay mandates, Zoho Payments requires a minimum authorization amount of ₹6.'
        : 'For future-dated UPI AutoPay mandates, Zoho Payments requires a minimum authorization amount of ₹1.'
    );
  }
  if (authAmountMajor > maxAmountMajor) {
    throw new Error('Authorization amount cannot exceed the maximum recurring debit limit.');
  }

  const debitDay =
    frequency !== 'as_presented' && input.debitDay
      ? Math.min(31, Math.max(1, Math.round(Number(input.debitDay))))
      : null;

  const mandateRef = `ZAP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const cleanBase = String(input.returnUrlBase || 'https://checkout.allienticlab.in').replace(/\/+$/, '');
  const returnUrl = `${cleanBase}/api/v1/callbacks/zoho?mandate_ref=${encodeURIComponent(mandateRef)}`;

  // 1. Create Zoho Payments Customer
  const customerRes = await ZohoPaymentsAdapter.createCustomer(
    {
      name: customerName,
      email: customerEmail,
      phone: customerMobile,
      phoneCountryCode: 'IN',
    },
    { ...config, region: 'IN' }
  );

  // 2. Create Zoho Mandate Enrollment Payment Session
  const sessionRes = await ZohoPaymentsAdapter.createMandateEnrollmentSession(
    {
      customerId: customerRes.customerId,
      amountMajor: authAmountMajor,
      maxAmountMajor,
      currency: 'INR',
      frequency,
      startDate,
      endDate,
      debitDay: debitDay || undefined,
      debitRule,
      description: input.description || `UPI AutoPay (${frequency}) for ${customerName}`,
      referenceNumber: mandateRef,
      returnUrl,
    },
    { ...config, region: 'IN' }
  );

  const inserted = await db
    .insert(zohoMandates)
    .values({
      mandateRef,
      zohoMandateId: sessionRes.mandateId || null,
      zohoCustomerId: customerRes.customerId,
      zohoSessionId: sessionRes.paymentSessionId || null,
      orderId: input.orderId || null,
      customerName,
      customerEmail,
      customerMobile,
      description: String(input.description || `UPI AutoPay (${frequency})`).slice(0, 200),
      currency: 'INR',
      authAmountPaise: Math.round(authAmountMajor * 100),
      maxAmountPaise: Math.round(maxAmountMajor * 100),
      totalCollectedPaise: 0,
      executionCount: 0,
      frequency,
      debitDay,
      debitRule,
      startDate,
      endDate,
      paymentMethod: 'upi',
      status: normalizeMandateStatus(sessionRes.status),
      enrollmentUrl: sessionRes.redirectUrl || null,
      environment: config.environment,
      rawResponseJson: JSON.stringify({
        customer: customerRes.rawResponse,
        session: sessionRes.rawResponse,
      }),
      notes: input.notes ? String(input.notes).slice(0, 500) : null,
      createdBy: input.actorEmail,
    })
    .returning();

  const mandate = inserted[0];

  await logMandateEvent({
    mandateId: mandate.id,
    eventType: 'enrollment_created',
    amountPaise: mandate.authAmountPaise,
    externalId: sessionRes.mandateId || sessionRes.paymentSessionId || null,
    status: mandate.status,
    message: `Created Zoho UPI AutoPay mandate enrollment (${frequency}, max ₹${maxAmountMajor.toFixed(2)}, auth ₹${authAmountMajor.toFixed(2)}) for ${customerEmail}.`,
    payloadJson: JSON.stringify(sessionRes.rawResponse),
    actorEmail: input.actorEmail,
  });

  await writeAudit(input.actorEmail, 'ZOHO_AUTOPAY_ENROLLED', mandate.mandateRef, {
    mandateId: mandate.id,
    zohoMandateId: mandate.zohoMandateId,
    zohoCustomerId: mandate.zohoCustomerId,
    frequency,
    maxAmountMajor,
    authAmountMajor,
  });

  return { mandate, redirectUrl: mandate.enrollmentUrl };
}

export async function syncZohoMandateStatus(id: number, actorEmail: string) {
  const { config } = await getZohoGatewayAndConfig();
  const rows = await db.select().from(zohoMandates).where(eq(zohoMandates.id, id));
  const mandate = rows[0];
  if (!mandate) throw new Error('Zoho AutoPay mandate not found.');
  if (!mandate.zohoMandateId) {
    throw new Error(
      'This mandate has not received a Zoho mandate_id yet. Once the customer approves it in their UPI app, Zoho sends it via webhook.'
    );
  }

  const fetched = await ZohoPaymentsAdapter.fetchMandate(mandate.zohoMandateId, {
    ...config,
    region: 'IN',
  });
  const nextStatus = normalizeMandateStatus(fetched.status);

  let lastNotifStatus = mandate.lastNotificationStatus;
  if (mandate.lastNotificationId) {
    try {
      const notifRes = await ZohoPaymentsAdapter.fetchMandateNotification(
        mandate.lastNotificationId,
        { ...config, region: 'IN' }
      );
      lastNotifStatus = notifRes.status;
    } catch {
      // Keep prior status if notification check fails
    }
  }

  const updated = await db
    .update(zohoMandates)
    .set({
      status: nextStatus,
      lastNotificationStatus: lastNotifStatus,
      rawResponseJson: JSON.stringify(fetched.rawResponse),
      updatedAt: new Date(),
    })
    .where(eq(zohoMandates.id, id))
    .returning();

  await logMandateEvent({
    mandateId: id,
    eventType: 'status_synced',
    externalId: mandate.zohoMandateId,
    status: nextStatus,
    message: `Synced live status from Zoho Payments API: ${nextStatus}${lastNotifStatus ? ` (last notice: ${lastNotifStatus})` : ''}.`,
    payloadJson: JSON.stringify(fetched.rawResponse),
    actorEmail,
  });

  return updated[0];
}

export async function notifyZohoMandate(
  id: number,
  input: { amountMajor: number; executionDate: string; actorEmail: string }
) {
  const { config } = await getZohoGatewayAndConfig();
  const rows = await db.select().from(zohoMandates).where(eq(zohoMandates.id, id));
  const mandate = rows[0];
  if (!mandate) throw new Error('Zoho AutoPay mandate not found.');
  if (!mandate.zohoMandateId) {
    throw new Error('Cannot send pre-debit notice: Zoho mandate_id is missing.');
  }
  if (mandate.status !== 'Active') {
    throw new Error(`Cannot send pre-debit notice while mandate status is "${mandate.status}".`);
  }

  const amountMajor = Number(input.amountMajor);
  if (!Number.isFinite(amountMajor) || amountMajor <= 0) {
    throw new Error('Debit amount must be greater than ₹0.');
  }
  if (Math.round(amountMajor * 100) > mandate.maxAmountPaise) {
    throw new Error(
      `Amount ₹${amountMajor.toFixed(2)} exceeds this mandate's authorized cap of ₹${(mandate.maxAmountPaise / 100).toFixed(2)}.`
    );
  }

  const notifyRes = await ZohoPaymentsAdapter.sendMandateNotification(
    {
      mandateId: mandate.zohoMandateId,
      amountMajor,
      executionDate: input.executionDate,
    },
    { ...config, region: 'IN' }
  );

  const updated = await db
    .update(zohoMandates)
    .set({
      lastNotificationId: notifyRes.notificationId || null,
      lastNotificationStatus: notifyRes.status,
      lastNotifiedAt: new Date(),
      lastExecutionDate: notifyRes.executionDate,
      updatedAt: new Date(),
    })
    .where(eq(zohoMandates.id, id))
    .returning();

  await logMandateEvent({
    mandateId: id,
    eventType: 'pre_debit_notified',
    amountPaise: Math.round(amountMajor * 100),
    externalId: notifyRes.notificationId || null,
    status: notifyRes.status,
    message: `Sent NPCI 24h pre-debit notification for ₹${amountMajor.toFixed(2)} scheduled on ${notifyRes.executionDate}.`,
    payloadJson: JSON.stringify(notifyRes.rawResponse),
    actorEmail: input.actorEmail,
  });

  await writeAudit(input.actorEmail, 'ZOHO_AUTOPAY_NOTIFIED', mandate.mandateRef, {
    notificationId: notifyRes.notificationId,
    amountMajor,
    executionDate: notifyRes.executionDate,
  });

  return updated[0];
}

export async function executeZohoMandateDebit(
  id: number,
  input: {
    amountMajor: number;
    invoiceNumber?: string;
    description?: string;
    useLastNotificationId?: boolean;
    mandateNotificationId?: string;
    actorEmail: string;
  }
) {
  const { config } = await getZohoGatewayAndConfig();
  const rows = await db.select().from(zohoMandates).where(eq(zohoMandates.id, id));
  const mandate = rows[0];
  if (!mandate) throw new Error('Zoho AutoPay mandate not found.');
  if (!mandate.zohoMandateId || !mandate.zohoCustomerId) {
    throw new Error('Cannot execute debit: Zoho mandate_id or customer_id is missing.');
  }
  if (mandate.status !== 'Active') {
    throw new Error(`Only Active mandates can be debited (current status: "${mandate.status}").`);
  }

  const amountMajor = Number(input.amountMajor);
  const amountPaise = Math.round(amountMajor * 100);
  if (!Number.isFinite(amountMajor) || amountMajor <= 0) {
    throw new Error('Execution amount must be greater than ₹0.');
  }
  if (amountPaise > mandate.maxAmountPaise) {
    throw new Error(
      `Debit amount ₹${amountMajor.toFixed(2)} exceeds this mandate's authorized cap of ₹${(mandate.maxAmountPaise / 100).toFixed(2)}.`
    );
  }

  const invoiceNumber = String(
    input.invoiceNumber || `INV-AP-${mandate.id}-${Date.now().toString(36).toUpperCase()}`
  ).slice(0, 50);
  const description = String(
    input.description || `${mandate.description} (${invoiceNumber})`
  ).slice(0, 200);

  // Step 1: Create mandate_execution session
  const execSession = await ZohoPaymentsAdapter.createMandateExecutionSession(
    {
      customerId: mandate.zohoCustomerId,
      amountMajor,
      invoiceNumber,
      description,
    },
    { ...config, region: 'IN' }
  );

  // Step 2: Execute mandate
  const notifId =
    input.mandateNotificationId ||
    (input.useLastNotificationId ? mandate.lastNotificationId || undefined : undefined);

  const execRes = await ZohoPaymentsAdapter.executeMandate(
    {
      customerId: mandate.zohoCustomerId,
      mandateId: mandate.zohoMandateId,
      paymentsSessionId: execSession.paymentSessionId,
      invoiceNumber,
      amountMajor,
      mandateNotificationId: notifId,
      receiptEmail: mandate.customerEmail,
      phone: mandate.customerMobile,
      phoneCountryCode: 'IN',
      description,
    },
    { ...config, region: 'IN' }
  );

  const statusLower = execRes.status.toLowerCase();
  const isImmediateSuccess =
    statusLower === 'succeeded' || statusLower === 'paid' || statusLower === 'captured';

  const updated = await db
    .update(zohoMandates)
    .set({
      lastExecutedAt: new Date(),
      executionCount: mandate.executionCount + 1,
      totalCollectedPaise: isImmediateSuccess
        ? mandate.totalCollectedPaise + amountPaise
        : mandate.totalCollectedPaise,
      updatedAt: new Date(),
    })
    .where(eq(zohoMandates.id, id))
    .returning();

  const npciWindow = checkNpciExecutionWindow();
  await logMandateEvent({
    mandateId: id,
    eventType: 'debit_executed',
    amountPaise,
    externalId: execRes.paymentId || execSession.paymentSessionId,
    status: execRes.status,
    message: `Triggered ₹${amountMajor.toFixed(2)} debit (${invoiceNumber}) via Zoho Payments API.${!npciWindow.permitted ? ` Note: Currently in restricted NPCI peak window (${npciWindow.istTime}); Zoho will process in the next window (${npciWindow.nextPermittedWindow}).` : ''}`,
    payloadJson: JSON.stringify(execRes.rawResponse),
    actorEmail: input.actorEmail,
  });

  await writeAudit(input.actorEmail, 'ZOHO_AUTOPAY_EXECUTED', mandate.mandateRef, {
    invoiceNumber,
    amountMajor,
    paymentId: execRes.paymentId,
    status: execRes.status,
    npciPermittedNow: npciWindow.permitted,
  });

  return { mandate: updated[0], execution: execRes, npciWindow };
}

export async function updateZohoMandateMetadata(
  id: number,
  input: { status?: string; notes?: string; actorEmail: string }
) {
  await ensureSeeded();
  const rows = await db.select().from(zohoMandates).where(eq(zohoMandates.id, id));
  const mandate = rows[0];
  if (!mandate) throw new Error('Zoho AutoPay mandate not found.');

  const allowedStatuses = new Set(['Active', 'Paused', 'Cancelled', 'PendingAuthorization']);
  const nextStatus =
    input.status && allowedStatuses.has(input.status) ? input.status : mandate.status;

  const updated = await db
    .update(zohoMandates)
    .set({
      status: nextStatus,
      notes: input.notes !== undefined ? String(input.notes).slice(0, 500) : mandate.notes,
      updatedAt: new Date(),
    })
    .where(eq(zohoMandates.id, id))
    .returning();

  await logMandateEvent({
    mandateId: id,
    eventType: 'status_updated',
    status: nextStatus,
    message: `Updated mandate status to ${nextStatus}${input.notes ? ` — ${input.notes.slice(0, 120)}` : ''}.`,
    actorEmail: input.actorEmail,
  });

  await writeAudit(input.actorEmail, 'ZOHO_AUTOPAY_UPDATED', mandate.mandateRef, {
    status: nextStatus,
  });

  return updated[0];
}

export async function deleteZohoMandate(id: number, actorEmail: string) {
  await ensureSeeded();
  const rows = await db.select().from(zohoMandates).where(eq(zohoMandates.id, id));
  const mandate = rows[0];
  if (!mandate) throw new Error('Zoho AutoPay mandate not found.');

  await db.delete(zohoMandateEvents).where(eq(zohoMandateEvents.mandateId, id));
  await db.delete(zohoMandates).where(eq(zohoMandates.id, id));

  await writeAudit(actorEmail, 'ZOHO_AUTOPAY_DELETED', mandate.mandateRef, {
    zohoMandateId: mandate.zohoMandateId,
  });

  return { deleted: true, id };
}

/**
 * Handles Zoho Payments mandate & AutoPay webhooks/callbacks.
 * Returns null if the payload is not a mandate event (so standard payment handling proceeds).
 */
export async function handleZohoMandateWebhook(
  rawPayload: Record<string, any>,
  rawBody?: string,
  headers: Record<string, any> = {},
  options: { isWebhook?: boolean } = {}
) {
  const eventType = String(rawPayload.event_type || '').toLowerCase();
  const mandateRef = String(rawPayload.mandate_ref || rawPayload.reference_number || '').trim();
  const rawMandate =
    rawPayload.event_object?.mandate ||
    rawPayload.event_object?.mandates ||
    rawPayload.mandate ||
    null;
  const mandateObj = Array.isArray(rawMandate) ? rawMandate[0] : rawMandate;
  const zohoMandateId = String(rawPayload.mandate_id || mandateObj?.mandate_id || '').trim();
  const rawNotif =
    rawPayload.event_object?.mandate_notification || rawPayload.mandate_notification || null;
  const notifObj = Array.isArray(rawNotif) ? rawNotif[0] : rawNotif;

  const isMandatePayload =
    eventType.includes('mandate') ||
    Boolean(mandateRef) ||
    Boolean(zohoMandateId) ||
    Boolean(notifObj);

  if (!isMandatePayload) {
    return null;
  }

  const { config } = await getZohoGatewayAndConfig();

  // Verify X-Zoho-Webhook-Signature when secret is configured
  const sigHeader = String(
    headers['x-zoho-webhook-signature'] || headers['X-Zoho-Webhook-Signature'] || ''
  ).trim();
  let signatureVerified = false;
  if (options.isWebhook && config.webhookSecret && !sigHeader) {
    throw new Error('Missing X-Zoho-Webhook-Signature header on Zoho Mandate Webhook.');
  }
  if (sigHeader && rawBody && config.webhookSecret) {
    signatureVerified = ZohoPaymentsAdapter.verifyWebhookSignature(
      rawBody,
      sigHeader,
      config.webhookSecret
    );
    if (!signatureVerified) {
      throw new Error('Zoho Mandate Webhook X-Zoho-Webhook-Signature verification failed.');
    }
  }

  const allMandates = await db.select().from(zohoMandates);
  const found =
    (mandateRef ? allMandates.find((m) => m.mandateRef === mandateRef) : undefined) ||
    (zohoMandateId ? allMandates.find((m) => m.zohoMandateId === zohoMandateId) : undefined);

  if (!found) {
    return {
      handled: false,
      reason: 'mandate_not_found',
      redirectPath: '/?zoho_autopay=unknown',
    };
  }

  // Never trust an unsigned browser return query string to mark a mandate Active — confirm via Zoho API
  let nextStatus = found.status;
  if (signatureVerified) {
    nextStatus = eventType.includes('activated') || eventType.includes('approved')
      ? 'Active'
      : eventType.includes('paused')
      ? 'Paused'
      : eventType.includes('revoked') || eventType.includes('cancelled')
      ? 'Cancelled'
      : eventType.includes('failed')
      ? 'Failed'
      : mandateObj?.status
      ? normalizeMandateStatus(mandateObj.status)
      : rawPayload.status
      ? normalizeMandateStatus(rawPayload.status)
      : found.status;
  } else if (zohoMandateId && config.refreshToken && config.accountId) {
    try {
      const live = await ZohoPaymentsAdapter.fetchMandate(zohoMandateId, {
        ...config,
        region: 'IN',
      });
      nextStatus = normalizeMandateStatus(live.status);
    } catch {
      nextStatus = found.status;
    }
  }

  const updated = await db
    .update(zohoMandates)
    .set({
      zohoMandateId: zohoMandateId || found.zohoMandateId,
      status: nextStatus,
      lastNotificationId: signatureVerified && notifObj?.mandate_notification_id
        ? String(notifObj.mandate_notification_id)
        : found.lastNotificationId,
      lastNotificationStatus: signatureVerified && notifObj?.status
        ? String(notifObj.status)
        : found.lastNotificationStatus,
      rawResponseJson: JSON.stringify(rawPayload),
      updatedAt: new Date(),
    })
    .where(eq(zohoMandates.id, found.id))
    .returning();

  await logMandateEvent({
    mandateId: found.id,
    eventType: eventType || 'mandate_callback',
    externalId: zohoMandateId || notifObj?.mandate_notification_id || null,
    status: nextStatus,
    message: `Received Zoho AutoPay ${eventType || 'callback'} — status: ${nextStatus}${signatureVerified ? ' (signature verified)' : ' (pending API confirmation)'}.`,
    payloadJson: JSON.stringify(rawPayload),
  });

  return {
    handled: true,
    verified: signatureVerified,
    mandate: updated[0],
    status: nextStatus.toLowerCase(),
    redirectPath: `/?zoho_autopay=${encodeURIComponent(nextStatus.toLowerCase())}&mandate_ref=${encodeURIComponent(found.mandateRef)}`,
  };
}
