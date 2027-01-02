import crypto from 'crypto';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  merchantCheckoutSessions,
  merchantCoupons,
  merchantCustomers,
  merchantOrders,
  merchantPaymentPages,
  merchantProducts,
  merchantRefundRequests,
  merchantWorkspaces,
  orders,
  saasPlans,
  saasSubscriptions,
} from '../db/schema.ts';
import { getOrCreateMerchantWorkspace } from './merchantVault.service.ts';
import { NotificationService } from './notification.service.ts';

export type WorkspaceFeatureKey =
  | 'custom_checkout'
  | 'products'
  | 'orders'
  | 'order_tracking'
  | 'analytics'
  | 'custom_domain';

export interface WorkspaceEntitlements {
  workspaceId: number;
  hasActiveSubscription: boolean;
  reason: 'ACTIVE' | 'NO_SUBSCRIPTION' | 'EXPIRED';
  subscription: {
    id: number;
    subscriptionCode: string;
    planId: number;
    planSlug: string;
    planName: string;
    status: string;
    billingCycle: string;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    nextBillingDate: string | null;
    daysRemaining: number | null;
  } | null;
  features: {
    custom_checkout: boolean;
    products: boolean;
    orders: boolean;
    order_tracking: boolean;
    analytics: boolean;
    custom_domain: boolean;
    byo_keys: boolean;
  };
  limits: {
    maxProducts: number; // -1 = unlimited
    maxPaymentGateways: number;
    seatLimit: number;
  };
  usage: {
    productsCount: number;
    activeProductsCount: number;
    ordersCount: number;
    customersCount: number;
    pagesCount: number;
    sessionsCount: number;
  };
}

export class SubscriptionRequiredError extends Error {
  status = 403;
  upgradeRequired = true;
  featureKey: WorkspaceFeatureKey;
  reason: string;

  constructor(message: string, featureKey: WorkspaceFeatureKey, reason = 'NO_SUBSCRIPTION') {
    super(message);
    this.name = 'SubscriptionRequiredError';
    this.featureKey = featureKey;
    this.reason = reason;
  }
}

export const ALLOWED_ORDER_STATUSES = [
  'Pending',
  'Processing',
  'Dispatched',
  'Delivered',
  'Cancelled',
] as const;

export const ALLOWED_PAYMENT_STATUSES = [
  'Pending',
  'Paid',
  'Failed',
  'Refunded',
] as const;

export const ALLOWED_CURRENCIES = new Set(['INR', 'USD', 'EUR', 'GBP']);

const FEATURE_LABELS: Record<WorkspaceFeatureKey, string> = {
  custom_checkout: 'Custom Private Checkout & Payment Links',
  products: 'Product Management',
  orders: 'Order Management',
  order_tracking: 'Customer Order Tracking',
  analytics: 'Revenue & Order Analytics',
  custom_domain: 'Custom White-Label Domain',
};

const MAX_IMAGE_DATA_BYTES = 1_500_000; // 1.5 MB decoded image cap

export function sanitizeImageUrl(raw: unknown): string | null {
  const val = String(raw ?? '').trim();
  if (!val) return null;

  // Reject SVG or non-image data URIs to prevent XSS
  if (val.toLowerCase().startsWith('data:')) {
    const match = val.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      throw new Error('Only PNG, JPEG, WebP, or GIF image uploads are supported.');
    }
    const b64 = match[2];
    const approxBytes = Math.floor((b64.length * 3) / 4);
    if (approxBytes > MAX_IMAGE_DATA_BYTES) {
      throw new Error('Uploaded image exceeds the 1.5 MB size limit. Please compress and try again.');
    }
    return `data:image/${match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase()};base64,${b64}`;
  }

  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 1024);
    }
    throw new Error('Image URL must use https:// or http://.');
  } catch {
    throw new Error('Invalid image URL. Upload an image file or provide a valid https:// URL.');
  }
}

export function sanitizeExternalUrl(raw: unknown): string | null {
  const val = String(raw ?? '').trim();
  if (!val) return null;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 512);
    }
    return null;
  } catch {
    return null;
  }
}

function slugifyProduct(raw: string): string {
  const base = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || `item-${crypto.randomBytes(2).toString('hex')}`;
}

function parseJsonArray<T = any>(raw: string | null | undefined): T[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatProductRow(row: typeof merchantProducts.$inferSelect) {
  return {
    ...row,
    variants: parseJsonArray<{ name: string; priceMinor?: number | null; stock?: number }>(row.variantsJson),
  };
}

function formatOrderRow(row: typeof merchantOrders.$inferSelect) {
  return {
    ...row,
    items: parseJsonArray<{ name: string; quantity: number; unitPriceMinor: number; variant?: string | null }>(row.itemsJson),
    timeline: parseJsonArray<{ status: string; message: string; timestamp: string }>(row.timelineJson),
  };
}

export async function getWorkspaceEntitlements(
  ownerEmailOrWorkspace: string | typeof merchantWorkspaces.$inferSelect
): Promise<WorkspaceEntitlements> {
  const ws =
    typeof ownerEmailOrWorkspace === 'string'
      ? await getOrCreateMerchantWorkspace(ownerEmailOrWorkspace)
      : ownerEmailOrWorkspace;

  const ownerEmail = ws.ownerEmail.toLowerCase().trim();

  // Fetch latest active/trialing subscription owned by this workspace email
  const subRows = await db
    .select({
      sub: saasSubscriptions,
      plan: saasPlans,
    })
    .from(saasSubscriptions)
    .leftJoin(saasPlans, eq(saasSubscriptions.planId, saasPlans.id))
    .where(
      and(
        sql`LOWER(${saasSubscriptions.subscriberEmail}) = ${ownerEmail}`,
        or(eq(saasSubscriptions.status, 'Active'), eq(saasSubscriptions.status, 'Trialing'))
      )
    )
    .orderBy(desc(saasSubscriptions.currentPeriodEnd), desc(saasSubscriptions.id))
    .limit(5);

  const now = Date.now();
  let matched: (typeof subRows)[number] | null = subRows[0] || null;
  let reason: WorkspaceEntitlements['reason'] = 'NO_SUBSCRIPTION';

  if (matched) {
    const endMs = matched.sub.currentPeriodEnd ? new Date(matched.sub.currentPeriodEnd).getTime() : null;
    if (endMs !== null && endMs < now) {
      reason = 'EXPIRED';
      matched = null;
    } else {
      reason = 'ACTIVE';
    }
  } else {
    // Check if there is an expired/cancelled record so UI shows accurate context
    const prevRows = await db
      .select({ id: saasSubscriptions.id, status: saasSubscriptions.status, currentPeriodEnd: saasSubscriptions.currentPeriodEnd })
      .from(saasSubscriptions)
      .where(sql`LOWER(${saasSubscriptions.subscriberEmail}) = ${ownerEmail}`)
      .orderBy(desc(saasSubscriptions.id))
      .limit(1);
    if (prevRows[0] && (prevRows[0].status === 'Expired' || (prevRows[0].currentPeriodEnd && new Date(prevRows[0].currentPeriodEnd).getTime() < now))) {
      reason = 'EXPIRED';
    }
  }

  // Count live workspace usage in parallel
  const [prodStats, orderCountRes, custCountRes, pageCountRes, sessCountRes] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)::int`,
        active: sql<number>`count(*) filter (where ${merchantProducts.active} = true)::int`,
      })
      .from(merchantProducts)
      .where(eq(merchantProducts.workspaceId, ws.id)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(merchantOrders)
      .where(eq(merchantOrders.workspaceId, ws.id)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(merchantCustomers)
      .where(eq(merchantCustomers.workspaceId, ws.id)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(merchantPaymentPages)
      .where(eq(merchantPaymentPages.workspaceId, ws.id)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(merchantCheckoutSessions)
      .where(eq(merchantCheckoutSessions.workspaceId, ws.id)),
  ]);

  const usage = {
    productsCount: Number(prodStats[0]?.total || 0),
    activeProductsCount: Number(prodStats[0]?.active || 0),
    ordersCount: Number(orderCountRes[0]?.count || 0),
    customersCount: Number(custCountRes[0]?.count || 0),
    pagesCount: Number(pageCountRes[0]?.count || 0),
    sessionsCount: Number(sessCountRes[0]?.count || 0),
  };

  if (!matched) {
    return {
      workspaceId: ws.id,
      hasActiveSubscription: false,
      reason,
      subscription: null,
      features: {
        custom_checkout: false,
        products: false,
        orders: false,
        order_tracking: false,
        analytics: false,
        custom_domain: Boolean(ws.whiteLabelOverride),
        byo_keys: false,
      },
      limits: {
        maxProducts: 0,
        maxPaymentGateways: 0,
        seatLimit: 1,
      },
      usage,
    };
  }

  const { sub, plan } = matched;
  const endDate = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd) : null;
  const daysRemaining = endDate ? Math.max(0, Math.ceil((endDate.getTime() - now) / (1000 * 60 * 60 * 24))) : null;

  return {
    workspaceId: ws.id,
    hasActiveSubscription: true,
    reason: 'ACTIVE',
    subscription: {
      id: sub.id,
      subscriptionCode: sub.subscriptionCode,
      planId: sub.planId,
      planSlug: sub.planSlug,
      planName: sub.planName,
      status: sub.status,
      billingCycle: sub.billingCycle,
      currentPeriodStart: sub.currentPeriodStart ? new Date(sub.currentPeriodStart).toISOString() : null,
      currentPeriodEnd: endDate ? endDate.toISOString() : null,
      nextBillingDate: sub.nextBillingDate ? new Date(sub.nextBillingDate).toISOString() : null,
      daysRemaining,
    },
    features: {
      custom_checkout: plan ? Boolean(plan.allowCustomCheckout) : true,
      products: plan ? Boolean(plan.allowProducts) : true,
      orders: plan ? Boolean(plan.allowOrders) : true,
      order_tracking: plan ? Boolean(plan.allowOrderTracking) : true,
      analytics: plan ? Boolean(plan.allowAnalytics) : true,
      custom_domain: Boolean(ws.whiteLabelOverride) || Boolean(plan?.allowCustomDomain),
      byo_keys: plan ? Boolean(plan.allowByoKeys) : true,
    },
    limits: {
      maxProducts: plan ? Number(plan.maxProducts) : 25,
      maxPaymentGateways: plan ? Number(plan.maxPaymentGateways) : 2,
      seatLimit: Number(sub.seatLimit || plan?.seatLimit || 5),
    },
    usage,
  };
}

export async function requireWorkspaceFeature(
  ownerEmail: string,
  featureKey: WorkspaceFeatureKey
): Promise<{ workspace: typeof merchantWorkspaces.$inferSelect; entitlements: WorkspaceEntitlements }> {
  const workspace = await getOrCreateMerchantWorkspace(ownerEmail);
  if (workspace.isSuspended) {
    throw new SubscriptionRequiredError(
      workspace.suspendedReason || 'Your merchant workspace is temporarily suspended. Please contact support@allienticlab.in.',
      featureKey,
      'SUSPENDED'
    );
  }
  const entitlements = await getWorkspaceEntitlements(workspace);

  if (!entitlements.hasActiveSubscription) {
    const label = FEATURE_LABELS[featureKey];
    const msg =
      entitlements.reason === 'EXPIRED'
        ? `Your subscription has expired. Renew your plan to continue using ${label}.`
        : `An active subscription is required to access ${label}. Choose a plan in Subscription & Billing.`;
    throw new SubscriptionRequiredError(msg, featureKey, entitlements.reason);
  }

  if (!entitlements.features[featureKey]) {
    throw new SubscriptionRequiredError(
      `Your current ${entitlements.subscription?.planName || 'plan'} does not include ${FEATURE_LABELS[featureKey]}. Upgrade your plan to unlock it.`,
      featureKey,
      'PLAN_RESTRICTED'
    );
  }

  return { workspace, entitlements };
}

// ============================
// MERCHANT PRODUCTS CRUD
// ============================

export async function listMerchantProducts(ownerEmail: string) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const entitlements = await getWorkspaceEntitlements(ws);
  if (!entitlements.features.products) {
    return { products: [], entitlements };
  }
  const rows = await db
    .select()
    .from(merchantProducts)
    .where(eq(merchantProducts.workspaceId, ws.id))
    .orderBy(desc(merchantProducts.createdAt), desc(merchantProducts.id));
  return { products: rows.map(formatProductRow), entitlements };
}

function normalizeVariants(raw: unknown): Array<{ name: string; priceMinor?: number | null; stock: number }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((v: any) => {
      const name = String(v?.name || '').trim().slice(0, 80);
      if (!name) return null;
      const priceMajor = v?.price !== undefined && v?.price !== '' && v?.price !== null ? Number(v.price) : null;
      const priceMinor =
        v?.priceMinor !== undefined && v?.priceMinor !== null && Number.isFinite(Number(v.priceMinor))
          ? Math.max(0, Math.round(Number(v.priceMinor)))
          : priceMajor !== null && Number.isFinite(priceMajor)
            ? Math.max(0, Math.round(priceMajor * 100))
            : null;
      const stock = Math.max(0, Math.round(Number(v?.stock ?? 0)));
      return { name, priceMinor, stock };
    })
    .filter(Boolean) as Array<{ name: string; priceMinor?: number | null; stock: number }>;
}

export async function createMerchantProduct(ownerEmail: string, body: any) {
  const { workspace, entitlements } = await requireWorkspaceFeature(ownerEmail, 'products');

  if (entitlements.limits.maxProducts >= 0 && entitlements.usage.productsCount >= entitlements.limits.maxProducts) {
    throw new SubscriptionRequiredError(
      `You have reached your plan limit of ${entitlements.limits.maxProducts} products. Upgrade your plan to add more.`,
      'products',
      'LIMIT_REACHED'
    );
  }

  const name = String(body.name || '').trim().slice(0, 140);
  if (!name) throw new Error('Product name is required.');

  const currency = String(body.currency || 'INR').toUpperCase();
  if (!ALLOWED_CURRENCIES.has(currency)) throw new Error('Unsupported currency.');

  const priceMajor = Number(body.price ?? (body.priceMinor !== undefined ? Number(body.priceMinor) / 100 : NaN));
  if (!Number.isFinite(priceMajor) || priceMajor < 1) {
    throw new Error('Price must be at least 1.00.');
  }
  const priceMinor = Math.round(priceMajor * 100);

  const compareAtMajor = body.compareAtPrice !== undefined && body.compareAtPrice !== '' && body.compareAtPrice !== null
    ? Number(body.compareAtPrice)
    : null;
  const compareAtPriceMinor =
    compareAtMajor !== null && Number.isFinite(compareAtMajor) && compareAtMajor > priceMajor
      ? Math.round(compareAtMajor * 100)
      : null;

  const discountPercent = Math.min(90, Math.max(0, Math.round(Number(body.discountPercent ?? 0))));
  const sku = String(body.sku || `SKU-${crypto.randomBytes(3).toString('hex').toUpperCase()}`)
    .trim()
    .toUpperCase()
    .slice(0, 48);
  const slug = `${slugifyProduct(name)}-${crypto.randomBytes(2).toString('hex')}`;
  const imageUrl = sanitizeImageUrl(body.imageUrl);
  const variants = normalizeVariants(body.variants);

  const [created] = await db
    .insert(merchantProducts)
    .values({
      workspaceId: workspace.id,
      sku,
      name,
      slug,
      description: String(body.description || '').trim().slice(0, 2000),
      category: String(body.category || 'General').trim().slice(0, 64) || 'General',
      imageUrl,
      currency,
      priceMinor,
      compareAtPriceMinor,
      discountPercent,
      variantsJson: JSON.stringify(variants),
      stockQuantity: Math.max(0, Math.round(Number(body.stockQuantity ?? 0))),
      trackInventory: body.trackInventory !== undefined ? Boolean(body.trackInventory) : true,
      active: body.active !== undefined ? Boolean(body.active) : true,
    })
    .returning();

  return formatProductRow(created);
}

export async function updateMerchantProduct(ownerEmail: string, id: number, body: any) {
  const { workspace } = await requireWorkspaceFeature(ownerEmail, 'products');
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid product ID.');

  const existingRows = await db
    .select()
    .from(merchantProducts)
    .where(and(eq(merchantProducts.id, id), eq(merchantProducts.workspaceId, workspace.id)))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) throw new Error('Product not found in your workspace.');

  const updates: Record<string, any> = { updatedAt: new Date() };
  if (body.name !== undefined) {
    const name = String(body.name).trim().slice(0, 140);
    if (!name) throw new Error('Product name cannot be empty.');
    updates.name = name;
  }
  if (body.sku !== undefined) updates.sku = String(body.sku).trim().toUpperCase().slice(0, 48) || existing.sku;
  if (body.description !== undefined) updates.description = String(body.description).trim().slice(0, 2000);
  if (body.category !== undefined) updates.category = String(body.category).trim().slice(0, 64) || 'General';
  if (body.imageUrl !== undefined) updates.imageUrl = sanitizeImageUrl(body.imageUrl);
  if (body.currency !== undefined) {
    const curr = String(body.currency).toUpperCase();
    if (!ALLOWED_CURRENCIES.has(curr)) throw new Error('Unsupported currency.');
    updates.currency = curr;
  }
  if (body.price !== undefined) {
    const p = Number(body.price);
    if (!Number.isFinite(p) || p < 1) throw new Error('Price must be at least 1.00.');
    updates.priceMinor = Math.round(p * 100);
  }
  if (body.compareAtPrice !== undefined) {
    const c = body.compareAtPrice === '' || body.compareAtPrice === null ? null : Number(body.compareAtPrice);
    updates.compareAtPriceMinor = c !== null && Number.isFinite(c) && c > 0 ? Math.round(c * 100) : null;
  }
  if (body.discountPercent !== undefined) {
    updates.discountPercent = Math.min(90, Math.max(0, Math.round(Number(body.discountPercent || 0))));
  }
  if (body.variants !== undefined) {
    updates.variantsJson = JSON.stringify(normalizeVariants(body.variants));
  }
  if (body.stockQuantity !== undefined) {
    updates.stockQuantity = Math.max(0, Math.round(Number(body.stockQuantity || 0)));
  }
  if (body.trackInventory !== undefined) updates.trackInventory = Boolean(body.trackInventory);
  if (body.active !== undefined) updates.active = Boolean(body.active);

  const [updated] = await db
    .update(merchantProducts)
    .set(updates)
    .where(and(eq(merchantProducts.id, id), eq(merchantProducts.workspaceId, workspace.id)))
    .returning();

  return formatProductRow(updated);
}

export async function deleteMerchantProduct(ownerEmail: string, id: number) {
  const { workspace } = await requireWorkspaceFeature(ownerEmail, 'products');
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid product ID.');

  const deleted = await db
    .delete(merchantProducts)
    .where(and(eq(merchantProducts.id, id), eq(merchantProducts.workspaceId, workspace.id)))
    .returning({ id: merchantProducts.id });

  if (!deleted[0]) throw new Error('Product not found in your workspace.');
  return { deleted: true, id };
}

export async function createCheckoutPageForProduct(
  ownerEmail: string,
  productId: number,
  gatewayCode?: string
) {
  const { workspace } = await requireWorkspaceFeature(ownerEmail, 'products');
  await requireWorkspaceFeature(ownerEmail, 'custom_checkout');

  const prodRows = await db
    .select()
    .from(merchantProducts)
    .where(and(eq(merchantProducts.id, productId), eq(merchantProducts.workspaceId, workspace.id)))
    .limit(1);
  const product = prodRows[0];
  if (!product) throw new Error('Product not found in your workspace.');

  // Reuse existing private checkout page if still present
  if (product.checkoutSlug) {
    const existingPage = await db
      .select()
      .from(merchantPaymentPages)
      .where(
        and(
          eq(merchantPaymentPages.slug, product.checkoutSlug),
          eq(merchantPaymentPages.workspaceId, workspace.id)
        )
      )
      .limit(1);
    if (existingPage[0]) {
      return {
        page: existingPage[0],
        product: formatProductRow(product),
        reused: true,
      };
    }
  }

  const effectivePriceMinor =
    product.discountPercent > 0
      ? Math.max(100, Math.round(product.priceMinor * (1 - product.discountPercent / 100)))
      : product.priceMinor;

  const slug = `${slugifyProduct(product.name)}-${crypto.randomBytes(3).toString('hex')}`;
  const chosenGateway = ['PAYU', 'ZOHO_PAYMENTS', 'PAYGLOCAL', 'EASEBUZZ', 'PAYPAL'].includes(
    String(gatewayCode || '').toUpperCase()
  )
    ? String(gatewayCode).toUpperCase()
    : 'PAYU';

  const [page] = await db
    .insert(merchantPaymentPages)
    .values({
      workspaceId: workspace.id,
      slug,
      title: product.name,
      description: product.description || `Private checkout for ${product.name}`,
      pricingMode: 'ONE_TIME',
      currency: product.currency,
      amountMinor: effectivePriceMinor,
      allowQuantity: true,
      gatewayCode: chosenGateway,
      customFieldsJson: JSON.stringify([
        { id: 'shipping_address', label: 'Delivery Address', type: 'text', required: false },
        { id: 'shipping_city', label: 'City', type: 'text', required: false },
      ]),
      thankYouMessage: `Thank you for ordering ${product.name}. Use your tracking link to follow your order status.`,
      accentColor: workspace.brandAccentColor || '#2563EB',
      active: true,
    })
    .returning();

  const [updatedProduct] = await db
    .update(merchantProducts)
    .set({ checkoutSlug: page.slug, updatedAt: new Date() })
    .where(and(eq(merchantProducts.id, product.id), eq(merchantProducts.workspaceId, workspace.id)))
    .returning();

  return {
    page,
    product: formatProductRow(updatedProduct),
    reused: false,
  };
}

// ============================
// AUTOMATIC ORDER CREATION
// ============================

function generateOrderNumber(): string {
  return `ORD-M-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function generateTrackingCode(): string {
  return `TRK-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

export async function recordMerchantOrderFromCheckout(input: {
  workspaceId: number;
  checkoutSessionId?: number | null;
  paymentPageId?: number | null;
  pageSlug?: string | null;
  itemName: string;
  quantity?: number;
  subtotalMinor?: number;
  discountMinor?: number;
  totalMinor: number;
  currency: string;
  gatewayCode: string;
  customerName: string;
  customerEmail: string;
  customerMobile?: string | null;
  shippingAddress?: string | null;
  shippingCity?: string | null;
  paymentStatus?: 'Pending' | 'Paid' | 'Failed' | 'Refunded';
}) {
  const email = input.customerEmail.toLowerCase().trim();
  const qty = Math.max(1, Math.round(Number(input.quantity || 1)));
  const totalMinor = Math.max(0, Math.round(Number(input.totalMinor || 0)));
  const discountMinor = Math.max(0, Math.round(Number(input.discountMinor || 0)));
  const subtotalMinor = Math.max(totalMinor, Math.round(Number(input.subtotalMinor || totalMinor + discountMinor)));
  const paymentStatus = input.paymentStatus || 'Paid';

  // Idempotency check if checkoutSessionId already generated an order
  if (input.checkoutSessionId) {
    const existing = await db
      .select()
      .from(merchantOrders)
      .where(
        and(
          eq(merchantOrders.workspaceId, input.workspaceId),
          eq(merchantOrders.checkoutSessionId, input.checkoutSessionId)
        )
      )
      .limit(1);
    if (existing[0]) return formatOrderRow(existing[0]);
  }

  // Try matching product linked to pageSlug inside same workspace only
  let matchedProductId: number | null = null;
  if (input.pageSlug) {
    const prods = await db
      .select()
      .from(merchantProducts)
      .where(
        and(
          eq(merchantProducts.workspaceId, input.workspaceId),
          eq(merchantProducts.checkoutSlug, input.pageSlug)
        )
      )
      .limit(1);
    if (prods[0]) {
      matchedProductId = prods[0].id;
      if (prods[0].trackInventory && prods[0].stockQuantity > 0 && paymentStatus === 'Paid') {
        await db
          .update(merchantProducts)
          .set({
            stockQuantity: sql`GREATEST(0, ${merchantProducts.stockQuantity} - ${qty})`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(merchantProducts.id, prods[0].id),
              eq(merchantProducts.workspaceId, input.workspaceId)
            )
          );
      }
    }
  }

  // Upsert isolated merchant customer record
  let customerId: number | null = null;
  const existingCust = await db
    .select()
    .from(merchantCustomers)
    .where(
      and(
        eq(merchantCustomers.workspaceId, input.workspaceId),
        sql`LOWER(${merchantCustomers.email}) = ${email}`
      )
    )
    .limit(1);

  if (existingCust[0]) {
    customerId = existingCust[0].id;
    await db
      .update(merchantCustomers)
      .set({
        name: input.customerName.slice(0, 120) || existingCust[0].name,
        mobile: input.customerMobile || existingCust[0].mobile,
        address: input.shippingAddress || existingCust[0].address,
        city: input.shippingCity || existingCust[0].city,
        ordersCount: sql`${merchantCustomers.ordersCount} + 1`,
        totalSpentMinor:
          paymentStatus === 'Paid'
            ? sql`${merchantCustomers.totalSpentMinor} + ${totalMinor}`
            : existingCust[0].totalSpentMinor,
        lastOrderAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(merchantCustomers.id, existingCust[0].id));
  } else {
    const [newCust] = await db
      .insert(merchantCustomers)
      .values({
        workspaceId: input.workspaceId,
        name: input.customerName.slice(0, 120),
        email,
        mobile: input.customerMobile ? input.customerMobile.slice(0, 32) : null,
        address: input.shippingAddress ? input.shippingAddress.slice(0, 240) : null,
        city: input.shippingCity ? input.shippingCity.slice(0, 80) : null,
        ordersCount: 1,
        totalSpentMinor: paymentStatus === 'Paid' ? totalMinor : 0,
        currency: input.currency || 'INR',
        lastOrderAt: new Date(),
      })
      .returning();
    customerId = newCust.id;
  }

  const nowIso = new Date().toISOString();
  const initialOrderStatus = paymentStatus === 'Paid' ? 'Processing' : 'Pending';
  const timeline = [
    {
      status: 'Pending',
      message: 'Order created via private checkout.',
      timestamp: nowIso,
    },
    ...(paymentStatus === 'Paid'
      ? [
          {
            status: 'Processing',
            message: `Payment confirmed via ${input.gatewayCode}. Preparing order.`,
            timestamp: nowIso,
          },
        ]
      : []),
  ];

  const [createdOrder] = await db
    .insert(merchantOrders)
    .values({
      workspaceId: input.workspaceId,
      customerId,
      productId: matchedProductId,
      checkoutSessionId: input.checkoutSessionId || null,
      paymentPageId: input.paymentPageId || null,
      orderNumber: generateOrderNumber(),
      trackingCode: generateTrackingCode(),
      customerName: input.customerName.slice(0, 120),
      customerEmail: email,
      customerMobile: input.customerMobile ? input.customerMobile.slice(0, 32) : null,
      shippingAddress: input.shippingAddress ? input.shippingAddress.slice(0, 240) : null,
      shippingCity: input.shippingCity ? input.shippingCity.slice(0, 80) : null,
      itemsJson: JSON.stringify([
        {
          name: input.itemName.slice(0, 140),
          quantity: qty,
          unitPriceMinor: Math.round(subtotalMinor / qty),
        },
      ]),
      subtotalMinor,
      discountMinor,
      totalMinor,
      currency: input.currency || 'INR',
      gatewayCode: input.gatewayCode || 'PAYU',
      paymentStatus,
      orderStatus: initialOrderStatus,
      timelineJson: JSON.stringify(timeline),
    })
    .returning();

  // Fire automated order confirmation + tracking email asynchronously (non-blocking)
  if (email && email.includes('@')) {
    db.select({
      businessName: merchantWorkspaces.businessName,
      brandName: merchantWorkspaces.brandName,
      checkoutSubdomain: merchantWorkspaces.checkoutSubdomain,
      customDomain: merchantWorkspaces.customDomain,
      domainStatus: merchantWorkspaces.domainStatus,
    })
      .from(merchantWorkspaces)
      .where(eq(merchantWorkspaces.id, input.workspaceId))
      .limit(1)
      .then((wsRows) => {
        const ws = wsRows[0];
        const host =
          ws?.customDomain && ws.domainStatus === 'Verified'
            ? ws.customDomain
            : ws?.checkoutSubdomain
              ? `${ws.checkoutSubdomain}.checkout.allienticlab.in`
              : 'checkout.allienticlab.in';
        const formattedAmt = new Intl.NumberFormat(input.currency === 'USD' ? 'en-US' : 'en-IN', {
          style: 'currency',
          currency: input.currency === 'USD' ? 'USD' : 'INR',
          maximumFractionDigits: 2,
        }).format((totalMinor || 0) / 100);
        return NotificationService.sendMerchantOrderConfirmationEmail({
          toEmail: email,
          customerName: input.customerName.slice(0, 120),
          businessName: ws?.brandName || ws?.businessName || 'Merchant Store',
          orderNumber: createdOrder.orderNumber,
          trackingCode: createdOrder.trackingCode,
          trackingUrl: `https://${host}/track/${encodeURIComponent(createdOrder.trackingCode)}`,
          itemName: input.itemName.slice(0, 140),
          quantity: qty,
          amountLabel: formattedAmt,
        });
      })
      .catch(() => {});
  }

  return formatOrderRow(createdOrder);
}

// ============================
// ORDERS MANAGEMENT
// ============================

export async function listMerchantOrders(ownerEmail: string, query?: string) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const entitlements = await getWorkspaceEntitlements(ws);
  if (!entitlements.features.orders) {
    return { orders: [], entitlements };
  }
  const q = String(query || '').trim();
  const rows = await db
    .select()
    .from(merchantOrders)
    .where(
      q
        ? and(
            eq(merchantOrders.workspaceId, ws.id),
            or(
              ilike(merchantOrders.orderNumber, `%${q}%`),
              ilike(merchantOrders.trackingCode, `%${q}%`),
              ilike(merchantOrders.customerName, `%${q}%`),
              ilike(merchantOrders.customerEmail, `%${q}%`),
              ilike(merchantOrders.trackingNumber, `%${q}%`)
            )
          )
        : eq(merchantOrders.workspaceId, ws.id)
    )
    .orderBy(desc(merchantOrders.createdAt), desc(merchantOrders.id))
    .limit(200);

  return { orders: rows.map(formatOrderRow), entitlements };
}

export async function updateMerchantOrder(ownerEmail: string, id: number, body: any) {
  const { workspace, entitlements } = await requireWorkspaceFeature(ownerEmail, 'orders');
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid order ID.');

  const existingRows = await db
    .select()
    .from(merchantOrders)
    .where(and(eq(merchantOrders.id, id), eq(merchantOrders.workspaceId, workspace.id)))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) throw new Error('Order not found in your workspace.');

  const updates: Record<string, any> = { updatedAt: new Date() };
  const timeline = parseJsonArray<{ status: string; message: string; timestamp: string }>(
    existing.timelineJson
  );

  let statusChanged = false;
  if (body.orderStatus !== undefined) {
    const nextStatus = String(body.orderStatus);
    if (!ALLOWED_ORDER_STATUSES.includes(nextStatus as any)) {
      throw new Error('Invalid order status.');
    }
    if (nextStatus !== existing.orderStatus) {
      updates.orderStatus = nextStatus;
      statusChanged = true;
    }
  }

  if (body.paymentStatus !== undefined) {
    const nextPay = String(body.paymentStatus);
    if (!ALLOWED_PAYMENT_STATUSES.includes(nextPay as any)) {
      throw new Error('Invalid payment status.');
    }
    updates.paymentStatus = nextPay;
  }

  if (body.courierName !== undefined || body.trackingNumber !== undefined || body.trackingUrl !== undefined) {
    if (!entitlements.features.order_tracking) {
      throw new SubscriptionRequiredError(
        'Your plan does not include courier & order tracking updates.',
        'order_tracking',
        'PLAN_RESTRICTED'
      );
    }
    if (body.courierName !== undefined) {
      updates.courierName = String(body.courierName || '').trim().slice(0, 80) || null;
    }
    if (body.trackingNumber !== undefined) {
      updates.trackingNumber = String(body.trackingNumber || '').trim().slice(0, 80) || null;
    }
    if (body.trackingUrl !== undefined) {
      updates.trackingUrl = sanitizeExternalUrl(body.trackingUrl);
    }
  }

  if (body.notes !== undefined) {
    updates.notes = String(body.notes || '').trim().slice(0, 1000) || null;
  }

  if (statusChanged || body.timelineMessage) {
    const msg = String(
      body.timelineMessage ||
        (updates.courierName && updates.trackingNumber
          ? `Order marked ${updates.orderStatus || existing.orderStatus} via ${updates.courierName} (${updates.trackingNumber}).`
          : `Order status updated to ${updates.orderStatus || existing.orderStatus}.`)
    )
      .trim()
      .slice(0, 240);
    timeline.push({
      status: updates.orderStatus || existing.orderStatus,
      message: msg,
      timestamp: new Date().toISOString(),
    });
    updates.timelineJson = JSON.stringify(timeline);
  }

  const [updated] = await db
    .update(merchantOrders)
    .set(updates)
    .where(and(eq(merchantOrders.id, id), eq(merchantOrders.workspaceId, workspace.id)))
    .returning();

  const courierChanged =
    (body.courierName !== undefined && (updates.courierName ?? existing.courierName) !== existing.courierName) ||
    (body.trackingNumber !== undefined && (updates.trackingNumber ?? existing.trackingNumber) !== existing.trackingNumber);

  if ((statusChanged || courierChanged) && updated.customerEmail && updated.customerEmail.includes('@')) {
    const host =
      workspace.customDomain && workspace.domainStatus === 'Verified'
        ? workspace.customDomain
        : workspace.checkoutSubdomain
          ? `${workspace.checkoutSubdomain}.checkout.allienticlab.in`
          : 'checkout.allienticlab.in';
    const noteMsg = body.timelineMessage ? String(body.timelineMessage).trim().slice(0, 240) : null;
    NotificationService.sendMerchantOrderStatusEmail({
      toEmail: updated.customerEmail,
      customerName: updated.customerName,
      businessName: workspace.brandName || workspace.businessName || 'Merchant Store',
      orderNumber: updated.orderNumber,
      trackingCode: updated.trackingCode,
      trackingUrl: `https://${host}/track/${encodeURIComponent(updated.trackingCode)}`,
      orderStatus: updated.orderStatus,
      courierName: updated.courierName,
      trackingNumber: updated.trackingNumber,
      courierUrl: updated.trackingUrl,
      message: noteMsg,
    }).catch(() => {});
  }

  return formatOrderRow(updated);
}

export async function getMerchantOrderInvoice(ownerEmail: string, orderId: number) {
  const { workspace } = await requireWorkspaceFeature(ownerEmail, 'orders');
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new Error('Invalid order ID.');
  }

  const rows = await db
    .select()
    .from(merchantOrders)
    .where(and(eq(merchantOrders.id, orderId), eq(merchantOrders.workspaceId, workspace.id)))
    .limit(1);
  const order = rows[0];
  if (!order) return null;

  const items = parseJsonArray<{ name: string; quantity: number; unitPriceMinor: number }>(order.itemsJson);
  const taxRatePercent = workspace.merchantGstin
    ? Math.max(0, Math.min(28, Number(workspace.defaultTaxRatePercent ?? 18)))
    : 0;
  const totalMinor = Number(order.totalMinor || 0);
  const taxableMinor =
    taxRatePercent > 0 ? Math.round(totalMinor / (1 + taxRatePercent / 100)) : totalMinor;
  const taxTotalMinor = Math.max(0, totalMinor - taxableMinor);
  const cgstMinor = Math.round(taxTotalMinor / 2);
  const sgstMinor = taxTotalMinor - cgstMinor;
  const prefix = String(workspace.invoicePrefix || 'INV')
    .replace(/[^A-Z0-9-]/gi, '')
    .toUpperCase()
    .slice(0, 12) || 'INV';
  const invoiceNumber = `${prefix}-${String(order.id).padStart(4, '0')}`;

  return {
    invoiceNumber,
    issuedAt: order.createdAt,
    isTaxInvoice: Boolean(workspace.merchantGstin && taxRatePercent > 0),
    currency: order.currency || 'INR',
    orderNumber: order.orderNumber,
    trackingCode: order.trackingCode,
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus,
    gatewayCode: order.gatewayCode,
    seller: {
      legalName: workspace.merchantLegalName || workspace.brandName || workspace.businessName,
      brandName: workspace.brandName || workspace.businessName,
      gstin: workspace.merchantGstin || null,
      address: workspace.merchantBillingAddress || null,
      email: workspace.ownerEmail,
      logoUrl: workspace.brandLogoUrl || null,
      accentColor: workspace.brandAccentColor || '#2563EB',
    },
    buyer: {
      name: order.customerName,
      email: order.customerEmail,
      mobile: order.customerMobile || null,
      address: order.shippingAddress || null,
      city: order.shippingCity || null,
    },
    items: items.map((it) => ({
      name: it.name,
      quantity: Math.max(1, Number(it.quantity || 1)),
      unitPriceMinor: Number(it.unitPriceMinor || 0),
      lineTotalMinor: Math.max(1, Number(it.quantity || 1)) * Number(it.unitPriceMinor || 0),
    })),
    summary: {
      subtotalMinor: Number(order.subtotalMinor || totalMinor),
      discountMinor: Number(order.discountMinor || 0),
      taxRatePercent,
      taxableMinor,
      cgstMinor,
      sgstMinor,
      taxTotalMinor,
      grandTotalMinor: totalMinor,
    },
  };
}

// ============================
// CUSTOMERS, TRANSACTIONS, ANALYTICS
// ============================

export async function listMerchantCustomers(ownerEmail: string) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const entitlements = await getWorkspaceEntitlements(ws);
  if (!entitlements.hasActiveSubscription) {
    return { customers: [], entitlements };
  }
  const rows = await db
    .select()
    .from(merchantCustomers)
    .where(eq(merchantCustomers.workspaceId, ws.id))
    .orderBy(desc(merchantCustomers.lastOrderAt), desc(merchantCustomers.id))
    .limit(200);
  return { customers: rows, entitlements };
}

export async function listMerchantTransactions(ownerEmail: string) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const entitlements = await getWorkspaceEntitlements(ws);
  const rows = await db
    .select({
      id: merchantCheckoutSessions.id,
      sessionToken: merchantCheckoutSessions.sessionToken,
      orderReference: merchantCheckoutSessions.orderReference,
      description: merchantCheckoutSessions.description,
      amountMinor: merchantCheckoutSessions.amountMinor,
      currency: merchantCheckoutSessions.currency,
      customerName: merchantCheckoutSessions.customerName,
      customerEmail: merchantCheckoutSessions.customerEmail,
      gatewayCode: merchantCheckoutSessions.gatewayCode,
      status: merchantCheckoutSessions.status,
      externalPaymentRef: merchantCheckoutSessions.externalPaymentRef,
      createdAt: merchantCheckoutSessions.createdAt,
      completedAt: merchantCheckoutSessions.completedAt,
    })
    .from(merchantCheckoutSessions)
    .where(eq(merchantCheckoutSessions.workspaceId, ws.id))
    .orderBy(desc(merchantCheckoutSessions.createdAt), desc(merchantCheckoutSessions.id))
    .limit(200);
  return { transactions: rows, entitlements };
}

export async function getMerchantAnalytics(ownerEmail: string) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const entitlements = await getWorkspaceEntitlements(ws);
  if (!entitlements.features.analytics) {
    return { analytics: null, entitlements };
  }

  const [orderRows, sessionRows] = await Promise.all([
    db
      .select()
      .from(merchantOrders)
      .where(eq(merchantOrders.workspaceId, ws.id))
      .orderBy(desc(merchantOrders.createdAt))
      .limit(500),
    db
      .select()
      .from(merchantCheckoutSessions)
      .where(eq(merchantCheckoutSessions.workspaceId, ws.id))
      .orderBy(desc(merchantCheckoutSessions.createdAt))
      .limit(500),
  ]);

  const paidOrders = orderRows.filter((o) => o.paymentStatus === 'Paid');
  const paidSessions = sessionRows.filter((s) => s.status === 'Paid');

  const grossRevenueMinor =
    paidOrders.length > 0
      ? paidOrders.reduce((sum, o) => sum + Number(o.totalMinor || 0), 0)
      : paidSessions.reduce((sum, s) => sum + Number(s.amountMinor || 0), 0);

  const avgOrderMinor =
    paidOrders.length > 0
      ? Math.round(grossRevenueMinor / paidOrders.length)
      : paidSessions.length > 0
        ? Math.round(grossRevenueMinor / paidSessions.length)
        : 0;

  const statusBreakdown: Record<string, number> = {};
  for (const o of orderRows) {
    statusBreakdown[o.orderStatus] = (statusBreakdown[o.orderStatus] || 0) + 1;
  }

  // Build 14-day revenue bucket series
  const dailyMap = new Map<string, { date: string; revenueMinor: number; orders: number }>();
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    dailyMap.set(key, { date: key, revenueMinor: 0, orders: 0 });
  }
  const sourceForSeries = paidOrders.length > 0 ? paidOrders : paidSessions;
  for (const row of sourceForSeries) {
    const dt = row.createdAt ? new Date(row.createdAt).toISOString().slice(0, 10) : '';
    const bucket = dailyMap.get(dt);
    if (bucket) {
      bucket.revenueMinor += Number((row as any).totalMinor ?? (row as any).amountMinor ?? 0);
      bucket.orders += 1;
    }
  }

  const productTotals = new Map<string, { name: string; revenueMinor: number; units: number }>();
  for (const o of paidOrders) {
    const items = parseJsonArray<{ name: string; quantity: number; unitPriceMinor: number }>(o.itemsJson);
    for (const item of items) {
      const prev = productTotals.get(item.name) || { name: item.name, revenueMinor: 0, units: 0 };
      prev.units += Number(item.quantity || 1);
      prev.revenueMinor += Number(item.unitPriceMinor || 0) * Number(item.quantity || 1);
      productTotals.set(item.name, prev);
    }
  }

  return {
    entitlements,
    analytics: {
      currency: orderRows[0]?.currency || sessionRows[0]?.currency || 'INR',
      grossRevenueMinor,
      avgOrderMinor,
      totalOrders: orderRows.length,
      paidOrdersCount: paidOrders.length,
      pendingOrdersCount: orderRows.filter((o) => o.orderStatus === 'Pending' || o.orderStatus === 'Processing').length,
      dispatchedCount: orderRows.filter((o) => o.orderStatus === 'Dispatched').length,
      deliveredCount: orderRows.filter((o) => o.orderStatus === 'Delivered').length,
      totalCustomers: entitlements.usage.customersCount,
      totalProducts: entitlements.usage.productsCount,
      conversionRate:
        sessionRows.length > 0
          ? Math.round((paidSessions.length / sessionRows.length) * 1000) / 10
          : 0,
      statusBreakdown,
      dailySeries: Array.from(dailyMap.values()),
      topProducts: Array.from(productTotals.values())
        .sort((a, b) => b.revenueMinor - a.revenueMinor)
        .slice(0, 5),
    },
  };
}

// ============================
// PUBLIC PRIVACY-SAFE TRACKING
// ============================

export async function getPublicOrderTracking(codeRaw: string) {
  const code = String(codeRaw || '').trim().toUpperCase();
  if (!code || code.length < 4 || code.length > 64 || !/^[A-Z0-9-]+$/.test(code)) {
    return null;
  }

  const rows = await db
    .select({
      order: merchantOrders,
      businessName: merchantWorkspaces.businessName,
      brandName: merchantWorkspaces.brandName,
      brandAccentColor: merchantWorkspaces.brandAccentColor,
      brandLogoUrl: merchantWorkspaces.brandLogoUrl,
    })
    .from(merchantOrders)
    .leftJoin(merchantWorkspaces, eq(merchantOrders.workspaceId, merchantWorkspaces.id))
    .where(or(eq(merchantOrders.trackingCode, code), eq(merchantOrders.orderNumber, code)))
    .limit(1);

  const match = rows[0];
  if (match) {
    const { order } = match;
    const firstName = (order.customerName || 'Customer').split(/\s+/)[0];
    const reqRows = await db
      .select({
        requestCode: merchantRefundRequests.requestCode,
        requestType: merchantRefundRequests.requestType,
        status: merchantRefundRequests.status,
        reason: merchantRefundRequests.reason,
        createdAt: merchantRefundRequests.createdAt,
      })
      .from(merchantRefundRequests)
      .where(eq(merchantRefundRequests.orderId, order.id))
      .orderBy(desc(merchantRefundRequests.createdAt))
      .limit(1);
    const latestRefund = reqRows[0] || null;

    // Return strictly safe public fulfillment fields (NO email, phone, full address, notes, workspaceId)
    return {
      orderType: 'MERCHANT_ORDER' as const,
      orderNumber: order.orderNumber,
      trackingCode: order.trackingCode,
      businessName: match.brandName || match.businessName || 'Allientic Partner Store',
      brandAccentColor: match.brandAccentColor || '#2563EB',
      brandLogoUrl: match.brandLogoUrl || null,
      recipientFirstName: firstName,
      destinationCity: order.shippingCity || null,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
      courierName: order.courierName || null,
      trackingNumber: order.trackingNumber || null,
      trackingUrl: sanitizeExternalUrl(order.trackingUrl),
      items: parseJsonArray<{ name: string; quantity: number; unitPriceMinor: number }>(order.itemsJson).map((it) => ({
        name: it.name,
        quantity: it.quantity,
        unitPriceMinor: it.unitPriceMinor,
      })),
      subtotalMinor: order.subtotalMinor,
      taxMinor: 0,
      totalMinor: order.totalMinor,
      currency: order.currency,
      invoiceNumber: null,
      hasGstInvoice: order.paymentStatus === 'Paid',
      gstApplied: false,
      refundRequest: latestRefund
        ? {
            requestCode: latestRefund.requestCode,
            requestType: latestRefund.requestType,
            status: latestRefund.status,
            reason: latestRefund.reason,
            createdAt: latestRefund.createdAt ? new Date(latestRefund.createdAt).toISOString() : null,
          }
        : null,
      timeline: parseJsonArray<{ status: string; message: string; timestamp: string }>(order.timelineJson),
      createdAt: order.createdAt ? new Date(order.createdAt).toISOString() : null,
      updatedAt: order.updatedAt ? new Date(order.updatedAt).toISOString() : null,
    };
  }

  // Fallback: Look up platform / SaaS subscription plan orders (both by orderNumber, invoiceNumber, or subscriptionCode)
  let platformRows = await db
    .select()
    .from(orders)
    .where(
      or(
        sql`UPPER(${orders.orderNumber}) = ${code}`,
        sql`UPPER(COALESCE(${orders.invoiceNumber}, '')) = ${code}`,
        sql`UPPER(COALESCE(${orders.customReference}, '')) = ${code}`
      )
    )
    .limit(1);

  let matchedSub: typeof saasSubscriptions.$inferSelect | null = null;
  if (!platformRows[0]) {
    const subLookup = await db
      .select()
      .from(saasSubscriptions)
      .where(sql`UPPER(${saasSubscriptions.subscriptionCode}) = ${code}`)
      .limit(1);
    if (subLookup[0]) {
      matchedSub = subLookup[0];
      if (matchedSub.orderId) {
        platformRows = await db.select().from(orders).where(eq(orders.id, matchedSub.orderId)).limit(1);
      }
    }
  } else {
    const subLookup = await db
      .select()
      .from(saasSubscriptions)
      .where(eq(saasSubscriptions.orderId, platformRows[0].id))
      .limit(1);
    matchedSub = subLookup[0] || null;
  }

  const pOrder = platformRows[0];
  if (!pOrder) return null;

  let gstApplied = false;
  try {
    const parsedBill = JSON.parse(pOrder.billingAddress || '{}');
    gstApplied = Boolean(parsedBill?.gstin || matchedSub?.gstin);
  } catch {
    gstApplied = Boolean(matchedSub?.gstin);
  }

  const paid = ['Captured', 'Paid', 'PartiallyRefunded'].includes(pOrder.paymentStatus);
  const fulfilled =
    pOrder.fulfillmentStatus === 'Delivered' ||
    pOrder.fulfillmentStatus === 'Fulfilled' ||
    matchedSub?.status === 'Active';
  const mappedStatus =
    pOrder.orderStatus === 'Cancelled'
      ? 'Cancelled'
      : fulfilled
        ? 'Delivered'
        : paid
          ? 'Processing'
          : 'Pending';

  const createdIso = pOrder.createdAt ? new Date(pOrder.createdAt).toISOString() : new Date().toISOString();
  const updatedIso = pOrder.updatedAt ? new Date(pOrder.updatedAt).toISOString() : createdIso;
  const planTimeline = [
    { status: 'Pending', message: 'Order created on Allientic Checkout.', timestamp: createdIso },
    ...(paid
      ? [{ status: 'Processing', message: `Payment verified (${pOrder.paymentStatus}). Preparing plan & GST invoice.`, timestamp: updatedIso }]
      : []),
    ...(fulfilled
      ? [
          {
            status: 'Delivered',
            message: matchedSub
              ? `${matchedSub.planName} subscription is active in your workspace.`
              : 'Order fulfilled and invoice ready inside My Account.',
            timestamp: updatedIso,
          },
        ]
      : []),
  ];

  const firstName = (pOrder.customerName || 'Customer').split(/\s+/)[0];
  return {
    orderType: 'PLAN_ORDER' as const,
    orderNumber: pOrder.orderNumber,
    trackingCode: matchedSub?.subscriptionCode || pOrder.invoiceNumber || pOrder.orderNumber,
    businessName: 'Allientic Checkout',
    brandAccentColor: '#2563EB',
    brandLogoUrl: null,
    recipientFirstName: firstName,
    destinationCity: null,
    paymentStatus: paid ? 'Paid' : pOrder.paymentStatus,
    orderStatus: mappedStatus,
    courierName: matchedSub ? `SaaS Plan · ${matchedSub.billingCycle}` : 'Digital Delivery',
    trackingNumber: pOrder.invoiceNumber || matchedSub?.subscriptionCode || null,
    trackingUrl: null,
    items: parseJsonArray<{ name: string; quantity: number; unitPricePaise?: number; unitPriceMinor?: number }>(
      pOrder.itemsJson
    ).map((it) => ({
      name: it.name,
      quantity: Number(it.quantity || 1),
      unitPriceMinor: Number(it.unitPricePaise ?? it.unitPriceMinor ?? 0),
    })),
    subtotalMinor: pOrder.subtotalPaise,
    taxMinor: pOrder.taxAmountPaise,
    totalMinor: pOrder.totalAmountPaise,
    currency: pOrder.currency,
    invoiceNumber: pOrder.invoiceNumber || null,
    hasGstInvoice: Boolean(paid || pOrder.taxAmountPaise > 0),
    gstApplied,
    timeline: planTimeline,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

// ============================
// PUBLIC PRIVACY-SAFE INVOICE & REFUND REQUESTS
// ============================

export async function getPublicOrderInvoice(codeRaw: string) {
  const code = String(codeRaw || '').trim().toUpperCase();
  if (!code || code.length < 4 || code.length > 64 || !/^[A-Z0-9-]+$/.test(code)) {
    return null;
  }

  const mRows = await db
    .select({
      order: merchantOrders,
      ws: merchantWorkspaces,
    })
    .from(merchantOrders)
    .leftJoin(merchantWorkspaces, eq(merchantOrders.workspaceId, merchantWorkspaces.id))
    .where(or(eq(merchantOrders.trackingCode, code), eq(merchantOrders.orderNumber, code)))
    .limit(1);

  if (mRows[0]) {
    const { order, ws } = mRows[0];
    const items = parseJsonArray<{ name: string; quantity: number; unitPriceMinor: number }>(order.itemsJson);
    const taxRatePercent = ws?.merchantGstin
      ? Math.max(0, Math.min(28, Number(ws.defaultTaxRatePercent ?? 18)))
      : 0;
    const totalMinor = Number(order.totalMinor || 0);
    const taxableMinor =
      taxRatePercent > 0 ? Math.round(totalMinor / (1 + taxRatePercent / 100)) : totalMinor;
    const taxTotalMinor = Math.max(0, totalMinor - taxableMinor);
    const cgstMinor = Math.round(taxTotalMinor / 2);
    const sgstMinor = taxTotalMinor - cgstMinor;
    const prefix = String(ws?.invoicePrefix || 'INV')
      .replace(/[^A-Z0-9-]/gi, '')
      .toUpperCase()
      .slice(0, 12) || 'INV';

    return {
      invoiceNumber: `${prefix}-${String(order.id).padStart(4, '0')}`,
      issuedAt: order.createdAt ? new Date(order.createdAt).toISOString() : new Date().toISOString(),
      isTaxInvoice: Boolean(ws?.merchantGstin && taxRatePercent > 0),
      currency: order.currency || 'INR',
      orderNumber: order.orderNumber,
      trackingCode: order.trackingCode,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
      gatewayCode: order.gatewayCode,
      seller: {
        legalName: ws?.merchantLegalName || ws?.brandName || ws?.businessName || 'Merchant',
        brandName: ws?.brandName || ws?.businessName || 'Merchant',
        gstin: ws?.merchantGstin || null,
        address: ws?.merchantBillingAddress || null,
        email: ws?.ownerEmail || null,
        logoUrl: ws?.brandLogoUrl || null,
        accentColor: ws?.brandAccentColor || '#2563EB',
      },
      buyer: {
        name: order.customerName || 'Customer',
        email: null, // Privacy-safe: omit full email/phone on public tracking link
        mobile: null,
        address: null,
        city: order.shippingCity || null,
      },
      items: items.map((it) => ({
        name: it.name,
        quantity: Math.max(1, Number(it.quantity || 1)),
        unitPriceMinor: Number(it.unitPriceMinor || 0),
        lineTotalMinor: Math.max(1, Number(it.quantity || 1)) * Number(it.unitPriceMinor || 0),
      })),
      summary: {
        subtotalMinor: Number(order.subtotalMinor || totalMinor),
        discountMinor: Number(order.discountMinor || 0),
        taxRatePercent,
        taxableMinor,
        cgstMinor,
        sgstMinor,
        taxTotalMinor,
        grandTotalMinor: totalMinor,
      },
    };
  }

  // Platform / SaaS subscription order invoice (privacy-safe)
  let pRows = await db
    .select()
    .from(orders)
    .where(
      or(
        sql`UPPER(${orders.orderNumber}) = ${code}`,
        sql`UPPER(COALESCE(${orders.invoiceNumber}, '')) = ${code}`,
        sql`UPPER(COALESCE(${orders.customReference}, '')) = ${code}`
      )
    )
    .limit(1);
  let matchedSub: typeof saasSubscriptions.$inferSelect | null = null;
  if (!pRows[0]) {
    const subRows = await db
      .select()
      .from(saasSubscriptions)
      .where(sql`UPPER(${saasSubscriptions.subscriptionCode}) = ${code}`)
      .limit(1);
    if (subRows[0]?.orderId) {
      matchedSub = subRows[0];
      pRows = await db.select().from(orders).where(eq(orders.id, subRows[0].orderId)).limit(1);
    }
  } else {
    const subRows = await db
      .select()
      .from(saasSubscriptions)
      .where(eq(saasSubscriptions.orderId, pRows[0].id))
      .limit(1);
    matchedSub = subRows[0] || null;
  }

  const pOrder = pRows[0];
  if (!pOrder) return null;

  let billGstin: string | null = null;
  let billCompany: string | null = null;
  try {
    const parsed = JSON.parse(pOrder.billingAddress || '{}');
    billGstin = parsed?.gstin || matchedSub?.gstin || null;
    billCompany = parsed?.companyName || matchedSub?.companyName || null;
  } catch {
    billGstin = matchedSub?.gstin || null;
    billCompany = matchedSub?.companyName || null;
  }

  const taxTotalMinor = Number(pOrder.taxAmountPaise || 0);
  const cgstMinor = Math.round(taxTotalMinor / 2);
  const sgstMinor = taxTotalMinor - cgstMinor;
  const subtotalMinor = Number(pOrder.subtotalPaise || 0);
  const discountMinor = Math.min(subtotalMinor, Math.max(0, Number(pOrder.discountAmountPaise || 0)));
  const taxableMinor = Math.max(0, subtotalMinor - discountMinor);
  const taxRatePercent = taxableMinor > 0 && taxTotalMinor > 0 ? Math.round((taxTotalMinor / taxableMinor) * 100) : 0;

  return {
    invoiceNumber: pOrder.invoiceNumber || `ALC-${pOrder.orderNumber}`,
    issuedAt: pOrder.createdAt ? new Date(pOrder.createdAt).toISOString() : new Date().toISOString(),
    isTaxInvoice: taxTotalMinor > 0,
    currency: pOrder.currency || 'INR',
    orderNumber: pOrder.orderNumber,
    trackingCode: matchedSub?.subscriptionCode || pOrder.invoiceNumber || pOrder.orderNumber,
    paymentStatus: ['Captured', 'Paid', 'PartiallyRefunded'].includes(pOrder.paymentStatus) ? 'Paid' : pOrder.paymentStatus,
    orderStatus: matchedSub?.status === 'Active' ? 'Delivered' : pOrder.orderStatus,
    gatewayCode: matchedSub?.paymentGateway || 'ALLIENTIC',
    seller: {
      legalName: 'Allientic Global Internet Services',
      brandName: 'Allientic Checkout',
      gstin: null,
      address: 'https://checkout.allienticlab.in',
      email: 'support@allienticlab.in',
      logoUrl: null,
      accentColor: '#2563EB',
    },
    buyer: {
      name: billCompany || pOrder.customerName || 'Subscriber',
      email: null,
      mobile: null,
      address: billGstin ? `Buyer GSTIN: ${billGstin}` : null,
      city: null,
    },
    items: parseJsonArray<{ name: string; quantity: number; unitPricePaise?: number; unitPriceMinor?: number }>(pOrder.itemsJson).map((it) => {
      const unit = Number(it.unitPricePaise ?? it.unitPriceMinor ?? 0);
      const qty = Math.max(1, Number(it.quantity || 1));
      return { name: it.name, quantity: qty, unitPriceMinor: unit, lineTotalMinor: qty * unit };
    }),
    summary: {
      subtotalMinor,
      discountMinor: 0,
      taxRatePercent,
      taxableMinor: subtotalMinor,
      cgstMinor,
      sgstMinor,
      taxTotalMinor,
      grandTotalMinor: Number(pOrder.totalAmountPaise || subtotalMinor + taxTotalMinor),
    },
  };
}

export async function submitPublicRefundRequest(codeRaw: string, body: any) {
  const code = String(codeRaw || '').trim().toUpperCase();
  if (!code || code.length < 4 || code.length > 64) {
    throw new Error('Invalid order tracking code.');
  }

  const email = String(body.buyerEmail || '').trim().toLowerCase();
  const reason = String(body.reason || '').trim().slice(0, 300);
  const buyerNote = String(body.buyerNote || '').trim().slice(0, 800) || null;
  const requestType = body.requestType === 'RETURN' ? 'RETURN' : 'REFUND';

  if (!email || !email.includes('@')) {
    throw new Error('Please enter the email address used during checkout.');
  }
  if (!reason) {
    throw new Error('Please select or describe a reason for your request.');
  }

  const rows = await db
    .select()
    .from(merchantOrders)
    .where(or(eq(merchantOrders.trackingCode, code), eq(merchantOrders.orderNumber, code)))
    .limit(1);
  const order = rows[0];
  if (!order) {
    throw new Error('Refund/return requests are available only for merchant store orders.');
  }
  if (order.customerEmail.toLowerCase().trim() !== email) {
    throw new Error('Email does not match the buyer email on this order.');
  }
  if (order.paymentStatus === 'Refunded') {
    throw new Error('This order has already been refunded.');
  }

  const existingOpen = await db
    .select()
    .from(merchantRefundRequests)
    .where(
      and(
        eq(merchantRefundRequests.orderId, order.id),
        eq(merchantRefundRequests.status, 'Pending')
      )
    )
    .limit(1);
  if (existingOpen[0]) {
    throw new Error(`A pending request (${existingOpen[0].requestCode}) already exists for this order.`);
  }

  const requestCode = `RF-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const [created] = await db
    .insert(merchantRefundRequests)
    .values({
      workspaceId: order.workspaceId,
      orderId: order.id,
      requestCode,
      requestType,
      reason,
      buyerEmail: email,
      buyerNote,
      requestedAmountMinor: order.totalMinor,
      status: 'Pending',
    })
    .returning();

  const timeline = parseJsonArray<{ status: string; message: string; timestamp: string }>(order.timelineJson);
  timeline.push({
    status: order.orderStatus,
    message: `${requestType === 'RETURN' ? 'Return' : 'Refund'} request ${requestCode} submitted by buyer.`,
    timestamp: new Date().toISOString(),
  });
  await db
    .update(merchantOrders)
    .set({ timelineJson: JSON.stringify(timeline), updatedAt: new Date() })
    .where(eq(merchantOrders.id, order.id));

  return {
    requestCode: created.requestCode,
    requestType: created.requestType,
    status: created.status,
    reason: created.reason,
    createdAt: created.createdAt,
  };
}

export async function listMerchantRefundRequests(ownerEmail: string) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const entitlements = await getWorkspaceEntitlements(ws);
  if (!entitlements.features.orders) {
    return { requests: [], entitlements };
  }

  const rows = await db
    .select({
      request: merchantRefundRequests,
      orderNumber: merchantOrders.orderNumber,
      trackingCode: merchantOrders.trackingCode,
      customerName: merchantOrders.customerName,
      totalMinor: merchantOrders.totalMinor,
      currency: merchantOrders.currency,
      paymentStatus: merchantOrders.paymentStatus,
    })
    .from(merchantRefundRequests)
    .innerJoin(merchantOrders, eq(merchantRefundRequests.orderId, merchantOrders.id))
    .where(eq(merchantRefundRequests.workspaceId, ws.id))
    .orderBy(desc(merchantRefundRequests.createdAt), desc(merchantRefundRequests.id))
    .limit(200);

  return {
    requests: rows.map((r) => ({
      ...r.request,
      orderNumber: r.orderNumber,
      trackingCode: r.trackingCode,
      customerName: r.customerName,
      totalMinor: r.totalMinor,
      currency: r.currency,
      paymentStatus: r.paymentStatus,
    })),
    entitlements,
  };
}

export async function updateMerchantRefundRequest(ownerEmail: string, id: number, body: any) {
  const { workspace } = await requireWorkspaceFeature(ownerEmail, 'orders');
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid request ID.');

  const status = String(body.status || '');
  if (!['Pending', 'Approved', 'Rejected', 'Refunded'].includes(status)) {
    throw new Error('Invalid refund request status.');
  }

  const existingRows = await db
    .select()
    .from(merchantRefundRequests)
    .where(and(eq(merchantRefundRequests.id, id), eq(merchantRefundRequests.workspaceId, workspace.id)))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) throw new Error('Refund request not found in your workspace.');

  const merchantNote =
    body.merchantNote !== undefined ? String(body.merchantNote || '').trim().slice(0, 600) || null : existing.merchantNote;

  const [updated] = await db
    .update(merchantRefundRequests)
    .set({
      status,
      merchantNote,
      resolvedAt: ['Approved', 'Rejected', 'Refunded'].includes(status) ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(and(eq(merchantRefundRequests.id, id), eq(merchantRefundRequests.workspaceId, workspace.id)))
    .returning();

  const orderRows = await db
    .select()
    .from(merchantOrders)
    .where(and(eq(merchantOrders.id, existing.orderId), eq(merchantOrders.workspaceId, workspace.id)))
    .limit(1);
  const order = orderRows[0];
  if (order) {
    const timeline = parseJsonArray<{ status: string; message: string; timestamp: string }>(order.timelineJson);
    timeline.push({
      status: status === 'Refunded' ? 'Cancelled' : order.orderStatus,
      message: `${existing.requestType === 'RETURN' ? 'Return' : 'Refund'} request ${existing.requestCode} marked ${status}${merchantNote ? `: ${merchantNote}` : '.'}`,
      timestamp: new Date().toISOString(),
    });
    const orderUpdates: Record<string, any> = {
      timelineJson: JSON.stringify(timeline),
      updatedAt: new Date(),
    };
    if (status === 'Refunded') {
      orderUpdates.paymentStatus = 'Refunded';
    }
    await db
      .update(merchantOrders)
      .set(orderUpdates)
      .where(and(eq(merchantOrders.id, order.id), eq(merchantOrders.workspaceId, workspace.id)));

    if (order.customerEmail && order.customerEmail.includes('@')) {
      const host =
        workspace.customDomain && workspace.domainStatus === 'Verified'
          ? workspace.customDomain
          : workspace.checkoutSubdomain
            ? `${workspace.checkoutSubdomain}.checkout.allienticlab.in`
            : 'checkout.allienticlab.in';
      NotificationService.sendMerchantOrderStatusEmail({
        toEmail: order.customerEmail,
        customerName: order.customerName,
        businessName: workspace.brandName || workspace.businessName || 'Merchant Store',
        orderNumber: order.orderNumber,
        trackingCode: order.trackingCode,
        trackingUrl: `https://${host}/track/${encodeURIComponent(order.trackingCode)}`,
        orderStatus: `${existing.requestType === 'RETURN' ? 'Return' : 'Refund'} ${status}`,
        message: merchantNote || `Your request ${existing.requestCode} has been updated to ${status}.`,
      }).catch(() => {});
    }
  }

  return updated;
}

// ============================
// MERCHANT DISCOUNT COUPONS CRUD
// ============================

function normalizeCouponCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

export async function listMerchantCoupons(ownerEmail: string) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const entitlements = await getWorkspaceEntitlements(ws);
  if (!entitlements.features.custom_checkout) {
    return { coupons: [], entitlements };
  }
  const rows = await db
    .select()
    .from(merchantCoupons)
    .where(eq(merchantCoupons.workspaceId, ws.id))
    .orderBy(desc(merchantCoupons.createdAt), desc(merchantCoupons.id))
    .limit(200);
  return { coupons: rows, entitlements };
}

export async function createMerchantCoupon(ownerEmail: string, body: any) {
  const { workspace } = await requireWorkspaceFeature(ownerEmail, 'custom_checkout');
  const code = normalizeCouponCode(body.code);
  if (!code || code.length < 3) {
    throw new Error('Coupon code must be at least 3 letters/numbers.');
  }

  const dup = await db
    .select({ id: merchantCoupons.id })
    .from(merchantCoupons)
    .where(and(eq(merchantCoupons.workspaceId, workspace.id), eq(merchantCoupons.code, code)))
    .limit(1);
  if (dup[0]) {
    throw new Error(`Coupon code "${code}" already exists in your workspace.`);
  }

  const discountType = body.discountType === 'FIXED' ? 'FIXED' : 'PERCENT';
  const rawVal = Number(body.discountValue || 0);
  const discountValue =
    discountType === 'PERCENT'
      ? Math.min(90, Math.max(1, Math.round(rawVal || 10)))
      : Math.max(100, Math.round(rawVal * 100)); // input in major units (INR/USD), stored in minor units

  const minOrderMinor = Math.max(0, Math.round(Number(body.minOrderAmount || 0) * 100));
  const maxDiscountMinor =
    body.maxDiscountAmount !== undefined && body.maxDiscountAmount !== '' && Number(body.maxDiscountAmount) > 0
      ? Math.round(Number(body.maxDiscountAmount) * 100)
      : null;
  const usageLimit =
    body.usageLimit !== undefined && body.usageLimit !== '' && Number(body.usageLimit) > 0
      ? Math.floor(Number(body.usageLimit))
      : null;
  const expiresAt = body.expiresAt ? new Date(String(body.expiresAt)) : null;

  const [created] = await db
    .insert(merchantCoupons)
    .values({
      workspaceId: workspace.id,
      code,
      description: String(body.description || '').trim().slice(0, 180) || null,
      discountType,
      discountValue,
      minOrderMinor,
      maxDiscountMinor,
      usageLimit,
      expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
      active: body.active !== undefined ? Boolean(body.active) : true,
    })
    .returning();

  return created;
}

export async function updateMerchantCoupon(ownerEmail: string, id: number, body: any) {
  const { workspace } = await requireWorkspaceFeature(ownerEmail, 'custom_checkout');
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid coupon ID.');

  const existing = await db
    .select()
    .from(merchantCoupons)
    .where(and(eq(merchantCoupons.id, id), eq(merchantCoupons.workspaceId, workspace.id)))
    .limit(1);
  if (!existing[0]) throw new Error('Coupon not found in your workspace.');

  const updates: Record<string, any> = { updatedAt: new Date() };
  if (body.active !== undefined) updates.active = Boolean(body.active);
  if (body.description !== undefined) {
    updates.description = String(body.description || '').trim().slice(0, 180) || null;
  }
  if (body.usageLimit !== undefined) {
    updates.usageLimit =
      body.usageLimit === '' || body.usageLimit === null ? null : Math.max(1, Math.floor(Number(body.usageLimit)));
  }
  if (body.expiresAt !== undefined) {
    if (!body.expiresAt) updates.expiresAt = null;
    else {
      const dt = new Date(String(body.expiresAt));
      updates.expiresAt = Number.isNaN(dt.getTime()) ? null : dt;
    }
  }

  const [updated] = await db
    .update(merchantCoupons)
    .set(updates)
    .where(and(eq(merchantCoupons.id, id), eq(merchantCoupons.workspaceId, workspace.id)))
    .returning();
  return updated;
}

export async function deleteMerchantCoupon(ownerEmail: string, id: number) {
  const { workspace } = await requireWorkspaceFeature(ownerEmail, 'custom_checkout');
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid coupon ID.');

  const [deleted] = await db
    .delete(merchantCoupons)
    .where(and(eq(merchantCoupons.id, id), eq(merchantCoupons.workspaceId, workspace.id)))
    .returning();
  if (!deleted) throw new Error('Coupon not found in your workspace.');
  return { deleted: true, id: deleted.id };
}

export async function evaluateWorkspaceCoupon(
  workspaceId: number,
  rawCode: string,
  subtotalMinor: number
): Promise<{
  valid: boolean;
  couponId: number | null;
  code: string;
  discountMinor: number;
  label: string;
  error?: string;
}> {
  const code = normalizeCouponCode(rawCode);
  if (!code) return { valid: false, couponId: null, code: '', discountMinor: 0, label: '' };

  const rows = await db
    .select()
    .from(merchantCoupons)
    .where(and(eq(merchantCoupons.workspaceId, workspaceId), eq(merchantCoupons.code, code)))
    .limit(1);
  const coupon = rows[0];
  if (!coupon || !coupon.active) {
    return { valid: false, couponId: null, code, discountMinor: 0, label: '', error: 'Coupon code is invalid or inactive.' };
  }
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
    return { valid: false, couponId: null, code, discountMinor: 0, label: '', error: 'This coupon has expired.' };
  }
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, couponId: null, code, discountMinor: 0, label: '', error: 'This coupon has reached its usage limit.' };
  }
  if (subtotalMinor < (coupon.minOrderMinor || 0)) {
    return {
      valid: false,
      couponId: null,
      code,
      discountMinor: 0,
      label: '',
      error: `Minimum order value for ${code} is ${(coupon.minOrderMinor / 100).toFixed(2)}.`,
    };
  }

  let discountMinor =
    coupon.discountType === 'FIXED'
      ? Number(coupon.discountValue || 0)
      : Math.round((subtotalMinor * Number(coupon.discountValue || 0)) / 100);

  if (coupon.maxDiscountMinor && discountMinor > coupon.maxDiscountMinor) {
    discountMinor = coupon.maxDiscountMinor;
  }
  discountMinor = Math.max(0, Math.min(subtotalMinor - 100, discountMinor));

  const label =
    coupon.discountType === 'FIXED'
      ? `${code} applied`
      : `${code} (${coupon.discountValue}% off)`;

  return {
    valid: discountMinor > 0,
    couponId: coupon.id,
    code,
    discountMinor,
    label,
  };
}

// ============================
// WORKSPACE-SCOPED CSV EXPORTS
// ============================

function csvEscapeCell(val: unknown): string {
  let str = val === null || val === undefined ? '' : String(val);
  // Prevent CSV formula injection in Excel / Google Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportMerchantOrdersCsv(ownerEmail: string): Promise<string> {
  const { workspace } = await requireWorkspaceFeature(ownerEmail, 'orders');
  const rows = await db
    .select()
    .from(merchantOrders)
    .where(eq(merchantOrders.workspaceId, workspace.id))
    .orderBy(desc(merchantOrders.createdAt))
    .limit(2000);

  const header = [
    'Order Number',
    'Tracking Code',
    'Customer Name',
    'Customer Email',
    'Mobile',
    'City',
    'Subtotal',
    'Discount',
    'Total',
    'Currency',
    'Gateway',
    'Payment Status',
    'Order Status',
    'Courier',
    'AWB / Tracking No',
    'Created At',
  ];

  const lines = [header.map(csvEscapeCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.orderNumber,
        r.trackingCode,
        r.customerName,
        r.customerEmail,
        r.customerMobile || '',
        r.shippingCity || '',
        ((r.subtotalMinor || 0) / 100).toFixed(2),
        ((r.discountMinor || 0) / 100).toFixed(2),
        ((r.totalMinor || 0) / 100).toFixed(2),
        r.currency,
        r.gatewayCode,
        r.paymentStatus,
        r.orderStatus,
        r.courierName || '',
        r.trackingNumber || '',
        r.createdAt ? new Date(r.createdAt).toISOString() : '',
      ]
        .map(csvEscapeCell)
        .join(',')
    );
  }
  return lines.join('\r\n');
}

export async function exportMerchantCustomersCsv(ownerEmail: string): Promise<string> {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const entitlements = await getWorkspaceEntitlements(ws);
  if (!entitlements.hasActiveSubscription) {
    throw new SubscriptionRequiredError(
      'An active subscription is required to export customers.',
      'orders',
      entitlements.reason
    );
  }
  const rows = await db
    .select()
    .from(merchantCustomers)
    .where(eq(merchantCustomers.workspaceId, ws.id))
    .orderBy(desc(merchantCustomers.lastOrderAt))
    .limit(2000);

  const header = [
    'Customer Name',
    'Email',
    'Mobile',
    'City',
    'Orders Count',
    'Total Spent',
    'Currency',
    'Last Order At',
  ];

  const lines = [header.map(csvEscapeCell).join(',')];
  for (const c of rows) {
    lines.push(
      [
        c.name,
        c.email,
        c.mobile || '',
        c.city || '',
        c.ordersCount,
        ((c.totalSpentMinor || 0) / 100).toFixed(2),
        c.currency,
        c.lastOrderAt ? new Date(c.lastOrderAt).toISOString() : '',
      ]
        .map(csvEscapeCell)
        .join(',')
    );
  }
  return lines.join('\r\n');
}

