import crypto from 'crypto';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { ensureEasypanelSchemaCompat } from '../db/ensureSchema.ts';
import {
  auditLogs,
  orders,
  payments,
  saasPlans,
  saasServiceDeliveries,
  saasSubscriptions,
  users,
} from '../db/schema.ts';
import {
  createOrderAndCheckoutSession,
  ensureSeeded,
} from '../db/repository.ts';
import { XPERISERV_POLICY_VERSION } from '../data/xperiservPolicies.ts';

export const ALLOWED_SUBSCRIPTION_STATUSES = new Set([
  'PendingPayment',
  'Active',
  'PastDue',
  'Paused',
  'Cancelled',
  'Expired',
]);

export const ALLOWED_SERVICE_STATUSES = new Set([
  'Queued',
  'Provisioning',
  'Active',
  'Paused',
  'Completed',
]);

export const ALLOWED_SERVICE_CATEGORIES = new Set([
  'Cloud Setup',
  'API Access',
  'Onboarding',
  'Managed Ops',
  'Support SLA',
  'Custom Dev',
]);

export const ROLE_PERMISSIONS_MAP: Record<string, string[]> = {
  'Super Administrator': ['*'],
  Administrator: [
    'orders:*',
    'payments:*',
    'refunds:approve',
    'gateways:configure',
    'apikeys:manage',
    'webhooks:manage',
    'saas:*',
  ],
  'Finance Manager': [
    'orders:read',
    'payments:read',
    'refunds:initiate',
    'refunds:approve',
    'reports:export',
    'reconciliation:manage',
    'saas:subscriptions:read',
  ],
  'Operations Manager': [
    'orders:read',
    'orders:write',
    'checkout:manage',
    'customers:manage',
    'products:manage',
    'saas:services:manage',
  ],
  'Support Agent': [
    'orders:read',
    'payments:read',
    'customers:read',
    'refunds:request',
    'saas:services:read',
  ],
  'Read-only Analyst': ['orders:read', 'payments:read', 'reports:read', 'saas:read'],
};

let saasTablesReady = false;
let saasSeeded = false;

export async function ensureSaasSchemaAndSeed() {
  if (!saasTablesReady) {
    try {
      await db.execute(sql`SELECT id FROM saas_plans LIMIT 1`);
      await db.execute(sql`SELECT id FROM saas_subscriptions LIMIT 1`);
      await db.execute(sql`SELECT id FROM saas_service_deliveries LIMIT 1`);
      saasTablesReady = true;
    } catch {
      const ddls = [
        sql`CREATE TABLE IF NOT EXISTS saas_plans (
          id SERIAL PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          tagline TEXT NOT NULL,
          description TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'SaaS Platform',
          monthly_price_paise INTEGER NOT NULL,
          yearly_price_paise INTEGER NOT NULL,
          monthly_price_usd_cents INTEGER NOT NULL DEFAULT 3900,
          yearly_price_usd_cents INTEGER NOT NULL DEFAULT 39000,
          currency TEXT NOT NULL DEFAULT 'INR',
          tax_rate_percent INTEGER NOT NULL DEFAULT 18,
          seat_limit INTEGER NOT NULL DEFAULT 5,
          usage_quota_label TEXT NOT NULL DEFAULT '100k API requests / mo',
          features_json TEXT NOT NULL DEFAULT '[]',
          services_included_json TEXT NOT NULL DEFAULT '[]',
          allow_byo_keys BOOLEAN NOT NULL DEFAULT true,
          allow_custom_domain BOOLEAN NOT NULL DEFAULT false,
          allow_custom_checkout BOOLEAN NOT NULL DEFAULT true,
          allow_products BOOLEAN NOT NULL DEFAULT true,
          max_products INTEGER NOT NULL DEFAULT 25,
          allow_orders BOOLEAN NOT NULL DEFAULT true,
          allow_order_tracking BOOLEAN NOT NULL DEFAULT true,
          allow_analytics BOOLEAN NOT NULL DEFAULT true,
          max_payment_gateways INTEGER NOT NULL DEFAULT 2,
          is_featured BOOLEAN NOT NULL DEFAULT false,
          badge_label TEXT,
          active BOOLEAN NOT NULL DEFAULT true,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
        sql`CREATE TABLE IF NOT EXISTS saas_subscriptions (
          id SERIAL PRIMARY KEY,
          subscription_code TEXT NOT NULL UNIQUE,
          plan_id INTEGER NOT NULL REFERENCES saas_plans(id),
          plan_slug TEXT NOT NULL,
          plan_name TEXT NOT NULL,
          billing_cycle TEXT NOT NULL DEFAULT 'MONTHLY',
          subscriber_name TEXT NOT NULL,
          subscriber_email TEXT NOT NULL,
          subscriber_mobile TEXT NOT NULL,
          company_name TEXT,
          gstin TEXT,
          amount_paise INTEGER NOT NULL,
          tax_amount_paise INTEGER NOT NULL,
          total_amount_paise INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'INR',
          status TEXT NOT NULL DEFAULT 'PendingPayment',
          payment_gateway TEXT,
          order_id INTEGER REFERENCES orders(id),
          order_number TEXT,
          checkout_session_token TEXT,
          seat_limit INTEGER NOT NULL DEFAULT 5,
          seats_used INTEGER NOT NULL DEFAULT 1,
          current_period_start TIMESTAMP,
          current_period_end TIMESTAMP,
          next_billing_date TIMESTAMP,
          auto_renew BOOLEAN NOT NULL DEFAULT true,
          notes TEXT,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
        sql`CREATE TABLE IF NOT EXISTS saas_service_deliveries (
          id SERIAL PRIMARY KEY,
          service_code TEXT NOT NULL UNIQUE,
          subscription_id INTEGER REFERENCES saas_subscriptions(id),
          customer_name TEXT NOT NULL,
          customer_email TEXT NOT NULL,
          company_name TEXT,
          service_name TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'Cloud Setup',
          status TEXT NOT NULL DEFAULT 'Queued',
          access_endpoint TEXT,
          assigned_to TEXT,
          sla_tier TEXT NOT NULL DEFAULT 'Standard',
          notes TEXT,
          provisioned_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      ];
      for (const stmt of ddls) {
        await db.execute(stmt);
      }
      saasTablesReady = true;
    }
  }
  await ensureEasypanelSchemaCompat();

  if (!saasSeeded) {
    const existing = await db.select({ id: saasPlans.id }).from(saasPlans).limit(1);
    if (existing.length === 0) {
      await db.insert(saasPlans).values([
        {
          slug: 'starter',
          name: 'Starter',
          tagline: 'For early teams launching paid access',
          description:
            'Core checkout, hosted GST invoicing, email verification, and essential customer management for growing digital products.',
          category: 'SaaS Platform',
          monthlyPricePaise: 299900,
          yearlyPricePaise: 2999000,
          currency: 'INR',
          taxRatePercent: 18,
          seatLimit: 5,
          usageQuotaLabel: 'Up to 1,000 orders / mo',
          featuresJson: JSON.stringify([
            'Up to 5 team member seats',
            'Multi-gateway checkout (UPI, Cards, NetBanking)',
            'Automatic GST tax invoices & receipts',
            'Email OTP verification at checkout',
            'Standard webhook notifications & API keys',
          ]),
          servicesIncludedJson: JSON.stringify([
            { name: 'Workspace & Checkout Provisioning', category: 'Cloud Setup', slaTier: 'Standard' },
            { name: 'Email Support (Business Hours)', category: 'Support SLA', slaTier: 'Standard' },
          ]),
          isFeatured: false,
          badgeLabel: null,
          active: true,
          sortOrder: 1,
        },
        {
          slug: 'growth',
          name: 'Growth',
          tagline: 'For scaling SaaS & subscription businesses',
          description:
            'Full recurring billing, private payment links, reconciliation tools, and priority onboarding to collect revenue reliably.',
          category: 'SaaS Platform',
          monthlyPricePaise: 799900,
          yearlyPricePaise: 7999000,
          currency: 'INR',
          taxRatePercent: 18,
          seatLimit: 20,
          usageQuotaLabel: 'Up to 10,000 orders / mo',
          featuresJson: JSON.stringify([
            'Up to 20 team member seats with RBAC roles',
            'Recurring UPI AutoPay mandate collection',
            'Unlimited private checkout links & coupons',
            'Global currencies (PayPal & PayGlocal)',
            'Settlement reconciliation & audit trail',
            'Priority onboarding & migration guidance',
          ]),
          servicesIncludedJson: JSON.stringify([
            { name: 'Managed Gateway & Webhook Setup', category: 'Cloud Setup', slaTier: 'Priority' },
            { name: 'Guided Onboarding Session', category: 'Onboarding', slaTier: 'Priority' },
            { name: 'Production API Credentials & Monitoring', category: 'API Access', slaTier: 'Priority' },
          ]),
          isFeatured: true,
          badgeLabel: 'Most Popular',
          active: true,
          sortOrder: 2,
        },
        {
          slug: 'enterprise',
          name: 'Enterprise',
          tagline: 'For multi-entity & high-volume operations',
          description:
            'Dedicated infrastructure setup, unlimited team seats, custom integration engineering, and 24/7 SLA-backed operations support.',
          category: 'Enterprise',
          monthlyPricePaise: 1999900,
          yearlyPricePaise: 19999000,
          currency: 'INR',
          taxRatePercent: 18,
          seatLimit: 100,
          usageQuotaLabel: 'Unlimited orders & custom throughput',
          featuresJson: JSON.stringify([
            'Up to 100+ seats & granular Superadmin RBAC',
            'Custom domain, branding & invoice templates',
            'Dedicated API throughput & custom webhooks',
            'Automated settlement & multi-gateway failover',
            'Dedicated technical account manager',
            '24/7 priority incident SLA (99.95% uptime)',
          ]),
          servicesIncludedJson: JSON.stringify([
            { name: 'Dedicated Cloud & Domain Deployment', category: 'Cloud Setup', slaTier: 'Dedicated 24/7' },
            { name: 'Custom Payment Workflow Integration', category: 'Custom Dev', slaTier: 'Dedicated 24/7' },
            { name: 'Managed Operations & Quarterly Audits', category: 'Managed Ops', slaTier: 'Dedicated 24/7' },
            { name: '24/7 Priority SLA Support Desk', category: 'Support SLA', slaTier: 'Dedicated 24/7' },
          ]),
          isFeatured: false,
          badgeLabel: 'Full Managed',
          active: true,
          sortOrder: 3,
        },
      ]).onConflictDoNothing();
    }
    saasSeeded = true;
  }
}

export function sanitizeSafeEndpointUrl(raw?: string | null): string | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function parseJsonArray<T = any>(raw: string | null | undefined): T[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || `plan-${crypto.randomBytes(3).toString('hex')}`;
}

export function formatPlanRow(row: any) {
  return {
    ...row,
    features: parseJsonArray<string>(row.featuresJson),
    servicesIncluded: parseJsonArray<{ name: string; category?: string; slaTier?: string }>(
      row.servicesIncludedJson
    ).map((s) => (typeof s === 'string' ? { name: s, category: 'Cloud Setup', slaTier: 'Standard' } : s)),
  };
}

export async function listPublicSaasPlans() {
  await ensureSeeded();
  await ensureSaasSchemaAndSeed();
  const rows = await db
    .select()
    .from(saasPlans)
    .where(eq(saasPlans.active, true))
    .orderBy(asc(saasPlans.sortOrder), asc(saasPlans.monthlyPricePaise));
  return rows.map(formatPlanRow);
}

export async function listAllSaasPlans() {
  await ensureSeeded();
  await ensureSaasSchemaAndSeed();
  const rows = await db
    .select()
    .from(saasPlans)
    .orderBy(asc(saasPlans.sortOrder), asc(saasPlans.monthlyPricePaise));
  return rows.map(formatPlanRow);
}

export async function startSaasPlanCheckout(input: {
  planId?: number;
  planSlug?: string;
  billingCycle: 'MONTHLY' | 'YEARLY';
  currency?: 'INR' | 'USD';
  customerName?: string;
  customerEmail?: string;
  customerMobile?: string;
  companyName?: string;
  gstin?: string;
  selectedGateway?: string;
}) {
  await ensureSeeded();
  await ensureSaasSchemaAndSeed();

  const cycle = String(input.billingCycle || 'MONTHLY').toUpperCase() === 'YEARLY' ? 'YEARLY' : 'MONTHLY';
  const currency = String(input.currency || 'INR').toUpperCase() === 'USD' ? 'USD' : 'INR';
  const allPlans = await db.select().from(saasPlans);
  const plan = allPlans.find(
    (p) =>
      p.active &&
      ((input.planId && p.id === Number(input.planId)) ||
        (input.planSlug && p.slug === String(input.planSlug).trim().toLowerCase()))
  );
  if (!plan) {
    throw new Error('Selected SaaS pricing plan was not found or is inactive.');
  }

  // Strictly compute price server-side from the database plan record
  const basePaise =
    currency === 'USD'
      ? cycle === 'YEARLY'
        ? plan.yearlyPriceUsdCents || 39000
        : plan.monthlyPriceUsdCents || 3900
      : cycle === 'YEARLY'
      ? plan.yearlyPricePaise
      : plan.monthlyPricePaise;
  const taxRate = currency === 'USD' ? 0 : Number(plan.taxRatePercent ?? 18);
  const taxPaise = Math.round((basePaise * taxRate) / 100);
  const totalPaise = basePaise + taxPaise;

  const billingLabel = cycle === 'YEARLY' ? 'Annual Plan (12 Months)' : 'Monthly Plan';
  const sku = `SAAS-${plan.slug.toUpperCase()}-${cycle}-${currency}`;

  const cleanCompany = String(input.companyName || '').trim().slice(0, 140) || null;
  const cleanGstin = String(input.gstin || '').trim().toUpperCase() || null;
  if (cleanGstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(cleanGstin)) {
    throw new Error('Invalid GSTIN format. Please enter a valid 15-character Indian GST number.');
  }

  const orderResult = await createOrderAndCheckoutSession({
    customerName: String(input.customerName || 'Customer').trim() || 'Customer',
    customerEmail: String(input.customerEmail || 'customer@example.com').trim().toLowerCase(),
    customerMobile: String(input.customerMobile || '+91 99999 99999').trim(),
    customReference: sku,
    selectedGateway: input.selectedGateway || 'PAYU',
    shippingChargesPaise: 0,
    acceptedPolicyVersion: XPERISERV_POLICY_VERSION,
    items: [
      {
        sku,
        name: `${plan.name} — ${billingLabel}`,
        description: `${plan.tagline} · ${plan.seatLimit} seats · ${plan.usageQuotaLabel}`,
        quantity: 1,
        unitPricePaise: basePaise,
        taxRatePercent: taxRate,
      },
    ],
    actorEmail: 'SaaS Pricing Checkout',
  });

  if (cleanCompany || cleanGstin) {
    await db
      .update(orders)
      .set({
        billingAddress: JSON.stringify({
          companyName: cleanCompany || undefined,
          gstin: cleanGstin || undefined,
        }),
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderResult.order.id));
  }

  const subscriptionCode = `SUB-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const inserted = await db
    .insert(saasSubscriptions)
    .values({
      subscriptionCode,
      planId: plan.id,
      planSlug: plan.slug,
      planName: plan.name,
      billingCycle: cycle,
      subscriberName: String(input.customerName || 'Customer').trim() || 'Customer',
      subscriberEmail: String(input.customerEmail || 'customer@example.com').trim().toLowerCase(),
      subscriberMobile: String(input.customerMobile || '+91 99999 99999').trim(),
      companyName: cleanCompany,
      gstin: cleanGstin,
      amountPaise: basePaise,
      taxAmountPaise: taxPaise,
      totalAmountPaise: totalPaise,
      currency,
      status: 'PendingPayment',
      paymentGateway: input.selectedGateway || 'PAYU',
      orderId: orderResult.order.id,
      orderNumber: orderResult.order.orderNumber,
      checkoutSessionToken: orderResult.checkoutSession.sessionToken,
      seatLimit: plan.seatLimit,
      seatsUsed: 1,
      autoRenew: true,
    })
    .returning();

  return {
    plan: formatPlanRow(plan),
    subscription: inserted[0],
    order: orderResult.order,
    checkoutSession: orderResult.checkoutSession,
  };
}

export async function provisionServicesForSubscription(
  sub: typeof saasSubscriptions.$inferSelect,
  actorEmail = 'system'
) {
  const existing = await db
    .select()
    .from(saasServiceDeliveries)
    .where(eq(saasServiceDeliveries.subscriptionId, sub.id));
  if (existing.length > 0) return existing;

  const planRows = await db.select().from(saasPlans).where(eq(saasPlans.id, sub.planId));
  const plan = planRows[0];
  const bundled = plan ? formatPlanRow(plan).servicesIncluded : [];
  const defaults =
    bundled.length > 0
      ? bundled
      : [{ name: `${sub.planName} Workspace Provisioning`, category: 'Cloud Setup', slaTier: 'Standard' }];

  const created = [];
  for (const svc of defaults) {
    const code = `SVC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const [row] = await db
      .insert(saasServiceDeliveries)
      .values({
        serviceCode: code,
        subscriptionId: sub.id,
        customerName: sub.subscriberName,
        customerEmail: sub.subscriberEmail,
        companyName: sub.companyName,
        serviceName: svc.name,
        category: ALLOWED_SERVICE_CATEGORIES.has(String(svc.category || ''))
          ? String(svc.category)
          : 'Cloud Setup',
        status: 'Provisioning',
        assignedTo: actorEmail === 'system' ? 'Operations Team' : actorEmail,
        slaTier: svc.slaTier || 'Standard',
        notes: `Auto-provisioned from ${sub.planName} (${sub.billingCycle}) subscription ${sub.subscriptionCode}.`,
      })
      .returning();
    created.push(row);
  }
  return created;
}

export async function syncSaasSubscriptionAfterPayment(params: {
  orderId: number;
  gatewayCode?: string;
  paymentStatus?: string;
  customerName?: string;
  customerEmail?: string;
  customerMobile?: string;
}) {
  try {
    await ensureSaasSchemaAndSeed();
    const subs = await db
      .select()
      .from(saasSubscriptions)
      .where(eq(saasSubscriptions.orderId, params.orderId));
    const sub = subs[0];
    if (!sub) return null;

    const statusUpper = String(params.paymentStatus || '').toUpperCase();
    const isPaid =
      statusUpper === 'CAPTURED' ||
      statusUpper === 'PAID' ||
      statusUpper === 'SUCCESS' ||
      statusUpper === 'COMPLETED';

    const now = new Date();
    const periodEnd = new Date(now);
    if (sub.billingCycle === 'YEARLY') {
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    } else {
      periodEnd.setMonth(periodEnd.getMonth() + 1);
    }

    const updatedStatus = isPaid ? 'Active' : sub.status;
    const [updated] = await db
      .update(saasSubscriptions)
      .set({
        status: updatedStatus,
        paymentGateway: params.gatewayCode || sub.paymentGateway,
        subscriberName: params.customerName || sub.subscriberName,
        subscriberEmail: params.customerEmail
          ? String(params.customerEmail).trim().toLowerCase()
          : sub.subscriberEmail,
        subscriberMobile: params.customerMobile || sub.subscriberMobile,
        currentPeriodStart: isPaid ? sub.currentPeriodStart || now : sub.currentPeriodStart,
        currentPeriodEnd: isPaid ? sub.currentPeriodEnd || periodEnd : sub.currentPeriodEnd,
        nextBillingDate: isPaid ? sub.nextBillingDate || periodEnd : sub.nextBillingDate,
        updatedAt: now,
      })
      .where(eq(saasSubscriptions.id, sub.id))
      .returning();

    if (isPaid && updated) {
      await provisionServicesForSubscription(updated, 'system');
    }
    return updated;
  } catch (err) {
    console.error('syncSaasSubscriptionAfterPayment error:', err);
    return null;
  }
}

export async function getSaasAdminOverview() {
  await ensureSeeded();
  await ensureSaasSchemaAndSeed();

  const [planRows, subRows, svcRows, userRows, paymentRows] = await Promise.all([
    db.select().from(saasPlans).orderBy(asc(saasPlans.sortOrder), asc(saasPlans.monthlyPricePaise)),
    db.select().from(saasSubscriptions).orderBy(desc(saasSubscriptions.createdAt)),
    db.select().from(saasServiceDeliveries).orderBy(desc(saasServiceDeliveries.createdAt)),
    db.select().from(users).orderBy(desc(users.createdAt)),
    db.select().from(payments),
  ]);

  // Auto-sync any PendingPayment subscription whose linked payment is already Captured
  const capturedOrderIds = new Set(
    paymentRows
      .filter((p) => p.status === 'Captured' || p.status === 'Paid' || p.status === 'Partially Refunded')
      .map((p) => p.orderId)
  );
  for (const s of subRows) {
    if (s.status === 'PendingPayment' && s.orderId && capturedOrderIds.has(s.orderId)) {
      const synced = await syncSaasSubscriptionAfterPayment({
        orderId: s.orderId,
        paymentStatus: 'Captured',
      });
      if (synced) {
        Object.assign(s, synced);
      }
    }
  }

  const activeSubs = subRows.filter((s) => s.status === 'Active');
  const mrrPaise = activeSubs.reduce((acc, s) => {
    const monthly =
      s.billingCycle === 'YEARLY' ? Math.round(s.amountPaise / 12) : s.amountPaise;
    return acc + monthly;
  }, 0);
  const collectedRevenuePaise = subRows
    .filter((s) => s.status === 'Active' || s.status === 'Paused' || s.status === 'Completed')
    .reduce((acc, s) => acc + (s.totalAmountPaise || 0), 0);

  // Real 30-day comparative period-over-period metrics
  const windowDays = 30;
  const nowMs = Date.now();
  const windowMs = windowDays * 24 * 60 * 60 * 1000;
  const currentStartMs = nowMs - windowMs;
  const previousStartMs = nowMs - windowMs * 2;
  const toMs = (value: any): number => {
    if (!value) return 0;
    const t = new Date(value).getTime();
    return Number.isFinite(t) ? t : 0;
  };
  const isCurrent = (value: any) => {
    const t = toMs(value);
    return t >= currentStartMs && t <= nowMs;
  };
  const isPrevious = (value: any) => {
    const t = toMs(value);
    return t >= previousStartMs && t < currentStartMs;
  };

  const billableSubs = subRows.filter(
    (s) => s.status === 'Active' || s.status === 'Paused' || s.status === 'Completed'
  );
  const subMonthlyValue = (s: any) =>
    s.billingCycle === 'YEARLY' ? Math.round((s.amountPaise || 0) / 12) : s.amountPaise || 0;

  const currentMrrAddedPaise = activeSubs
    .filter((s) => isCurrent(s.createdAt))
    .reduce((acc, s) => acc + subMonthlyValue(s), 0);
  const previousMrrAddedPaise = activeSubs
    .filter((s) => isPrevious(s.createdAt))
    .reduce((acc, s) => acc + subMonthlyValue(s), 0);

  const currentCollectedPaise = billableSubs
    .filter((s) => isCurrent(s.createdAt))
    .reduce((acc, s) => acc + (s.totalAmountPaise || 0), 0);
  const previousCollectedPaise = billableSubs
    .filter((s) => isPrevious(s.createdAt))
    .reduce((acc, s) => acc + (s.totalAmountPaise || 0), 0);

  const currentActiveServices = svcRows.filter(
    (sv) => sv.status === 'Active' && isCurrent(sv.createdAt)
  ).length;
  const previousActiveServices = svcRows.filter(
    (sv) => sv.status === 'Active' && isPrevious(sv.createdAt)
  ).length;

  const safeUsers = userRows.map((u) => ({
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
  }));

  const currentNewUsers = safeUsers.filter((u) => isCurrent(u.createdAt)).length;
  const previousNewUsers = safeUsers.filter((u) => isPrevious(u.createdAt)).length;

  return {
    plans: planRows.map(formatPlanRow),
    subscriptions: subRows,
    services: svcRows,
    users: safeUsers,
    kpis: {
      totalPlans: planRows.length,
      activePlans: planRows.filter((p) => p.active).length,
      totalSubscriptions: subRows.length,
      activeSubscriptions: activeSubs.length,
      pendingSubscriptions: subRows.filter((s) => s.status === 'PendingPayment').length,
      pastDueCount: subRows.filter((s) => s.status === 'PastDue').length,
      mrrPaise,
      arrPaise: mrrPaise * 12,
      collectedRevenuePaise,
      totalUsers: safeUsers.length,
      activeUsers: safeUsers.filter((u) => u.status === 'Active').length,
      suspendedUsers: safeUsers.filter((u) => u.status === 'Suspended').length,
      totalServices: svcRows.length,
      activeServices: svcRows.filter((sv) => sv.status === 'Active').length,
      pendingServices: svcRows.filter(
        (sv) => sv.status === 'Queued' || sv.status === 'Provisioning'
      ).length,
      growth: {
        windowDays,
        currentMrrAddedPaise,
        previousMrrAddedPaise,
        currentCollectedPaise,
        previousCollectedPaise,
        currentActiveServices,
        previousActiveServices,
        currentNewUsers,
        previousNewUsers,
      },
    },
  };
}

export async function createSaasPlan(body: any, actorEmail: string) {
  await ensureSaasSchemaAndSeed();
  const name = String(body.name || '').trim();
  if (!name) throw new Error('Plan name is required');
  const monthlyPriceRupees = Number(body.monthlyPriceRupees ?? (body.monthlyPricePaise ? body.monthlyPricePaise / 100 : 0));
  const yearlyPriceRupees = Number(body.yearlyPriceRupees ?? (body.yearlyPricePaise ? body.yearlyPricePaise / 100 : monthlyPriceRupees * 10));
  if (!Number.isFinite(monthlyPriceRupees) || monthlyPriceRupees < 1) {
    throw new Error('Monthly price must be at least ₹1');
  }
  const slug = slugify(body.slug || name);
  const features = Array.isArray(body.features)
    ? body.features.map((f: any) => String(f).trim()).filter(Boolean)
    : String(body.featuresText || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
  const servicesIncluded = Array.isArray(body.servicesIncluded)
    ? body.servicesIncluded
    : String(body.servicesText || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => ({ name: s, category: 'Cloud Setup', slaTier: body.isFeatured ? 'Priority' : 'Standard' }));

  const [created] = await db
    .insert(saasPlans)
    .values({
      slug,
      name,
      tagline: String(body.tagline || 'Flexible SaaS plan').trim(),
      description: String(body.description || name).trim(),
      category: String(body.category || 'SaaS Platform').trim(),
      monthlyPricePaise: Math.round(monthlyPriceRupees * 100),
      yearlyPricePaise: Math.round(yearlyPriceRupees * 100),
      monthlyPriceUsdCents: Math.max(100, Math.round(Number(body.monthlyPriceUsd ?? 39) * 100)),
      yearlyPriceUsdCents: Math.max(100, Math.round(Number(body.yearlyPriceUsd ?? (Number(body.monthlyPriceUsd ?? 39) * 10)) * 100)),
      currency: String(body.currency || 'INR').toUpperCase(),
      taxRatePercent: Math.min(28, Math.max(0, Number(body.taxRatePercent ?? 18))),
      seatLimit: Math.max(1, Number(body.seatLimit ?? 5)),
      usageQuotaLabel: String(body.usageQuotaLabel || 'Standard usage quota').trim(),
      featuresJson: JSON.stringify(features),
      servicesIncludedJson: JSON.stringify(servicesIncluded),
      allowByoKeys: body.allowByoKeys !== undefined ? Boolean(body.allowByoKeys) : true,
      allowCustomDomain: Boolean(body.allowCustomDomain),
      allowCustomCheckout: body.allowCustomCheckout !== undefined ? Boolean(body.allowCustomCheckout) : true,
      allowProducts: body.allowProducts !== undefined ? Boolean(body.allowProducts) : true,
      maxProducts: body.maxProducts !== undefined ? Math.max(-1, Math.round(Number(body.maxProducts))) : 25,
      allowOrders: body.allowOrders !== undefined ? Boolean(body.allowOrders) : true,
      allowOrderTracking: body.allowOrderTracking !== undefined ? Boolean(body.allowOrderTracking) : true,
      allowAnalytics: body.allowAnalytics !== undefined ? Boolean(body.allowAnalytics) : true,
      maxPaymentGateways: Math.max(1, Number(body.maxPaymentGateways ?? 2)),
      isFeatured: Boolean(body.isFeatured),
      badgeLabel: body.badgeLabel ? String(body.badgeLabel).trim() : null,
      active: body.active !== undefined ? Boolean(body.active) : true,
      sortOrder: Number(body.sortOrder ?? 10),
    })
    .returning();

  await db.insert(auditLogs).values({
    actorEmail,
    actorRole: 'Super Administrator',
    action: 'SAAS_PLAN_CREATED',
    resourceType: 'saas_plan',
    resourceId: created.slug,
    severity: 'INFO',
    detailsJson: JSON.stringify({ name: created.name, monthlyPricePaise: created.monthlyPricePaise }),
  });

  return formatPlanRow(created);
}

export async function updateSaasPlan(id: number, body: any, actorEmail: string) {
  await ensureSaasSchemaAndSeed();
  const existing = await db.select().from(saasPlans).where(eq(saasPlans.id, id));
  if (!existing[0]) throw new Error('SaaS plan not found');

  const updates: Record<string, any> = { updatedAt: new Date() };
  if (body.name !== undefined) updates.name = String(body.name).trim();
  if (body.tagline !== undefined) updates.tagline = String(body.tagline).trim();
  if (body.description !== undefined) updates.description = String(body.description).trim();
  if (body.category !== undefined) updates.category = String(body.category).trim();
  if (body.monthlyPriceRupees !== undefined) {
    const val = Number(body.monthlyPriceRupees);
    if (!Number.isFinite(val) || val < 1) throw new Error('Invalid monthly price');
    updates.monthlyPricePaise = Math.round(val * 100);
  }
  if (body.yearlyPriceRupees !== undefined) {
    const val = Number(body.yearlyPriceRupees);
    if (!Number.isFinite(val) || val < 1) throw new Error('Invalid yearly price');
    updates.yearlyPricePaise = Math.round(val * 100);
  }
  if (body.monthlyPriceUsd !== undefined) {
    const val = Number(body.monthlyPriceUsd);
    if (!Number.isFinite(val) || val < 1) throw new Error('Invalid monthly USD price');
    updates.monthlyPriceUsdCents = Math.round(val * 100);
  }
  if (body.yearlyPriceUsd !== undefined) {
    const val = Number(body.yearlyPriceUsd);
    if (!Number.isFinite(val) || val < 1) throw new Error('Invalid yearly USD price');
    updates.yearlyPriceUsdCents = Math.round(val * 100);
  }
  if (body.allowByoKeys !== undefined) updates.allowByoKeys = Boolean(body.allowByoKeys);
  if (body.allowCustomDomain !== undefined) updates.allowCustomDomain = Boolean(body.allowCustomDomain);
  if (body.allowCustomCheckout !== undefined) updates.allowCustomCheckout = Boolean(body.allowCustomCheckout);
  if (body.allowProducts !== undefined) updates.allowProducts = Boolean(body.allowProducts);
  if (body.maxProducts !== undefined) updates.maxProducts = Math.max(-1, Math.round(Number(body.maxProducts)));
  if (body.allowOrders !== undefined) updates.allowOrders = Boolean(body.allowOrders);
  if (body.allowOrderTracking !== undefined) updates.allowOrderTracking = Boolean(body.allowOrderTracking);
  if (body.allowAnalytics !== undefined) updates.allowAnalytics = Boolean(body.allowAnalytics);
  if (body.maxPaymentGateways !== undefined) updates.maxPaymentGateways = Math.max(1, Number(body.maxPaymentGateways));
  if (body.taxRatePercent !== undefined) {
    updates.taxRatePercent = Math.min(28, Math.max(0, Number(body.taxRatePercent)));
  }
  if (body.seatLimit !== undefined) updates.seatLimit = Math.max(1, Number(body.seatLimit));
  if (body.usageQuotaLabel !== undefined) updates.usageQuotaLabel = String(body.usageQuotaLabel).trim();
  if (body.badgeLabel !== undefined) updates.badgeLabel = body.badgeLabel ? String(body.badgeLabel).trim() : null;
  if (body.isFeatured !== undefined) updates.isFeatured = Boolean(body.isFeatured);
  if (body.active !== undefined) updates.active = Boolean(body.active);
  if (body.sortOrder !== undefined) updates.sortOrder = Number(body.sortOrder);
  if (body.featuresText !== undefined) {
    updates.featuresJson = JSON.stringify(
      String(body.featuresText).split('\n').map((s) => s.trim()).filter(Boolean)
    );
  } else if (Array.isArray(body.features)) {
    updates.featuresJson = JSON.stringify(body.features.map((f: any) => String(f).trim()).filter(Boolean));
  }
  if (body.servicesText !== undefined) {
    updates.servicesIncludedJson = JSON.stringify(
      String(body.servicesText)
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => ({ name: s, category: 'Cloud Setup', slaTier: updates.isFeatured ? 'Priority' : 'Standard' }))
    );
  } else if (Array.isArray(body.servicesIncluded)) {
    updates.servicesIncludedJson = JSON.stringify(body.servicesIncluded);
  }

  const [updated] = await db
    .update(saasPlans)
    .set(updates)
    .where(eq(saasPlans.id, id))
    .returning();

  await db.insert(auditLogs).values({
    actorEmail,
    actorRole: 'Super Administrator',
    action: 'SAAS_PLAN_UPDATED',
    resourceType: 'saas_plan',
    resourceId: updated.slug,
    severity: 'INFO',
    detailsJson: JSON.stringify({ id, fields: Object.keys(updates) }),
  });

  return formatPlanRow(updated);
}

export async function deleteSaasPlan(id: number, actorEmail: string) {
  await ensureSaasSchemaAndSeed();
  const linked = await db
    .select({ id: saasSubscriptions.id })
    .from(saasSubscriptions)
    .where(eq(saasSubscriptions.planId, id))
    .limit(1);
  if (linked.length > 0) {
    // Archive safely instead of breaking foreign keys
    const [archived] = await db
      .update(saasPlans)
      .set({ active: false, updatedAt: new Date() })
      .where(eq(saasPlans.id, id))
      .returning();
    if (!archived) throw new Error('Plan not found');
    return { archived: true, plan: formatPlanRow(archived) };
  }
  await db.delete(saasPlans).where(eq(saasPlans.id, id));
  await db.insert(auditLogs).values({
    actorEmail,
    actorRole: 'Super Administrator',
    action: 'SAAS_PLAN_DELETED',
    resourceType: 'saas_plan',
    resourceId: String(id),
    severity: 'INFO',
  });
  return { deleted: true };
}

export async function updateSaasSubscription(id: number, body: any, actorEmail: string) {
  await ensureSaasSchemaAndSeed();
  const existingRows = await db.select().from(saasSubscriptions).where(eq(saasSubscriptions.id, id));
  const sub = existingRows[0];
  if (!sub) throw new Error('Subscription not found');

  const updates: Record<string, any> = { updatedAt: new Date() };
  let shouldProvision = false;

  if (body.status !== undefined) {
    const nextStatus = String(body.status);
    if (!ALLOWED_SUBSCRIPTION_STATUSES.has(nextStatus)) {
      throw new Error('Invalid subscription status');
    }
    updates.status = nextStatus;
    if (nextStatus === 'Active' && sub.status !== 'Active') {
      const now = new Date();
      const end = new Date(now);
      if (sub.billingCycle === 'YEARLY') end.setFullYear(end.getFullYear() + 1);
      else end.setMonth(end.getMonth() + 1);
      updates.currentPeriodStart = sub.currentPeriodStart || now;
      updates.currentPeriodEnd = sub.currentPeriodEnd || end;
      updates.nextBillingDate = sub.nextBillingDate || end;
      shouldProvision = true;
    }
  }
  if (body.action === 'EXTEND_30_DAYS') {
    const base = sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) > new Date()
      ? new Date(sub.currentPeriodEnd)
      : new Date();
    base.setDate(base.getDate() + 30);
    updates.currentPeriodEnd = base;
    updates.nextBillingDate = base;
  }
  if (body.autoRenew !== undefined) updates.autoRenew = Boolean(body.autoRenew);
  if (body.seatsUsed !== undefined) updates.seatsUsed = Math.max(0, Number(body.seatsUsed));
  if (body.seatLimit !== undefined) updates.seatLimit = Math.max(1, Number(body.seatLimit));
  if (body.notes !== undefined) updates.notes = String(body.notes);

  const [updated] = await db
    .update(saasSubscriptions)
    .set(updates)
    .where(eq(saasSubscriptions.id, id))
    .returning();

  if (shouldProvision && updated) {
    await provisionServicesForSubscription(updated, actorEmail);
  }

  // If manually marked Active and linked order is still Unpaid, update order note
  if (shouldProvision && sub.orderId) {
    await db
      .update(orders)
      .set({
        paymentStatus: 'Captured',
        orderStatus: 'Confirmed',
        internalNotes: `Marked Active by Superadmin (${actorEmail})`,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, sub.orderId));
  }

  await db.insert(auditLogs).values({
    actorEmail,
    actorRole: 'Super Administrator',
    action: 'SAAS_SUBSCRIPTION_UPDATED',
    resourceType: 'saas_subscription',
    resourceId: updated.subscriptionCode,
    severity: 'INFO',
    detailsJson: JSON.stringify({ status: updated.status, action: body.action || null }),
  });

  return updated;
}

export async function createSaasServiceDelivery(body: any, actorEmail: string) {
  await ensureSaasSchemaAndSeed();
  const serviceName = String(body.serviceName || '').trim();
  const customerEmail = String(body.customerEmail || '').trim().toLowerCase();
  if (!serviceName || !customerEmail) {
    throw new Error('Service name and customer email are required.');
  }
  const category = ALLOWED_SERVICE_CATEGORIES.has(String(body.category || ''))
    ? String(body.category)
    : 'Cloud Setup';
  const status = ALLOWED_SERVICE_STATUSES.has(String(body.status || ''))
    ? String(body.status)
    : 'Queued';
  const safeEndpoint = sanitizeSafeEndpointUrl(body.accessEndpoint);
  const serviceCode = `SVC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const [created] = await db
    .insert(saasServiceDeliveries)
    .values({
      serviceCode,
      subscriptionId: body.subscriptionId ? Number(body.subscriptionId) : null,
      customerName: String(body.customerName || customerEmail.split('@')[0]).trim(),
      customerEmail,
      companyName: body.companyName ? String(body.companyName).trim() : null,
      serviceName,
      category,
      status,
      accessEndpoint: safeEndpoint,
      assignedTo: body.assignedTo ? String(body.assignedTo).trim() : actorEmail,
      slaTier: String(body.slaTier || 'Standard').trim(),
      notes: body.notes ? String(body.notes).trim() : null,
      provisionedAt: status === 'Active' || status === 'Completed' ? new Date() : null,
    })
    .returning();

  await db.insert(auditLogs).values({
    actorEmail,
    actorRole: 'Super Administrator',
    action: 'SAAS_SERVICE_CREATED',
    resourceType: 'saas_service',
    resourceId: created.serviceCode,
    severity: 'INFO',
    detailsJson: JSON.stringify({ serviceName, customerEmail, status }),
  });

  return created;
}

export async function updateSaasServiceDelivery(id: number, body: any, actorEmail: string) {
  await ensureSaasSchemaAndSeed();
  const existing = await db
    .select()
    .from(saasServiceDeliveries)
    .where(eq(saasServiceDeliveries.id, id));
  if (!existing[0]) throw new Error('Service delivery record not found');

  const updates: Record<string, any> = { updatedAt: new Date() };
  if (body.status !== undefined) {
    const nextStatus = String(body.status);
    if (!ALLOWED_SERVICE_STATUSES.has(nextStatus)) {
      throw new Error('Invalid service status');
    }
    updates.status = nextStatus;
    if ((nextStatus === 'Active' || nextStatus === 'Completed') && !existing[0].provisionedAt) {
      updates.provisionedAt = new Date();
    }
  }
  if (body.serviceName !== undefined) updates.serviceName = String(body.serviceName).trim();
  if (body.category !== undefined && ALLOWED_SERVICE_CATEGORIES.has(String(body.category))) {
    updates.category = String(body.category);
  }
  if (body.accessEndpoint !== undefined) {
    updates.accessEndpoint = sanitizeSafeEndpointUrl(body.accessEndpoint);
  }
  if (body.assignedTo !== undefined) updates.assignedTo = String(body.assignedTo).trim() || null;
  if (body.slaTier !== undefined) updates.slaTier = String(body.slaTier).trim();
  if (body.notes !== undefined) updates.notes = String(body.notes).trim() || null;

  const [updated] = await db
    .update(saasServiceDeliveries)
    .set(updates)
    .where(eq(saasServiceDeliveries.id, id))
    .returning();

  await db.insert(auditLogs).values({
    actorEmail,
    actorRole: 'Super Administrator',
    action: 'SAAS_SERVICE_UPDATED',
    resourceType: 'saas_service',
    resourceId: updated.serviceCode,
    severity: 'INFO',
    detailsJson: JSON.stringify({ status: updated.status }),
  });

  return updated;
}

export async function deleteSaasServiceDelivery(id: number, actorEmail: string) {
  await ensureSaasSchemaAndSeed();
  await db.delete(saasServiceDeliveries).where(eq(saasServiceDeliveries.id, id));
  await db.insert(auditLogs).values({
    actorEmail,
    actorRole: 'Super Administrator',
    action: 'SAAS_SERVICE_DELETED',
    resourceType: 'saas_service',
    resourceId: String(id),
    severity: 'INFO',
  });
  return { deleted: true };
}
