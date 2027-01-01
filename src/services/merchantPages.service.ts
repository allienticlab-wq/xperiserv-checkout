import crypto from 'crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  merchantCheckoutSessions,
  merchantCoupons,
  merchantPaymentPages,
  merchantTeamMembers,
  merchantWebhookLogs,
  merchantWorkspaces,
} from '../db/schema.ts';
import {
  decryptSecret,
  encryptSecret,
  getOrCreateMerchantWorkspace,
  maskSecret,
  sanitizeExternalHttpUrl,
  sanitizeHexColor,
} from './merchantVault.service.ts';
import { evaluateWorkspaceCoupon, recordMerchantOrderFromCheckout } from './merchantSaas.service.ts';

export interface CustomCheckoutField {
  id: string;
  label: string;
  type: 'text' | 'email' | 'number' | 'checkbox';
  required: boolean;
}

const VALID_MODES = new Set(['ONE_TIME', 'RECURRING', 'CUSTOMER_AMOUNT']);
const VALID_ROLES = new Set(['Owner', 'Admin', 'Finance', 'Viewer']);
const VALID_STATUSES = new Set(['Active', 'Invited', 'Revoked']);

function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

function slugifyPage(raw: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || `pay-${crypto.randomBytes(3).toString('hex')}`;
}

export function parseCustomFields(json?: string | null): CustomCheckoutField[] {
  try {
    const parsed = JSON.parse(json || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(0, 8)
      .map((f: any, idx: number) => ({
        id: String(f?.id || `field_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32),
        label: String(f?.label || '').trim().slice(0, 80),
        type: (['text', 'email', 'number', 'checkbox'].includes(f?.type)
          ? f.type
          : 'text') as CustomCheckoutField['type'],
        required: Boolean(f?.required),
      }))
      .filter((f) => f.label.length > 0);
  } catch {
    return [];
  }
}

function formatPaymentPage(row: any) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    slug: row.slug,
    title: row.title,
    description: row.description,
    pricingMode: row.pricingMode,
    billingInterval: row.billingInterval,
    currency: row.currency,
    amountMinor: row.amountMinor,
    minAmountMinor: row.minAmountMinor,
    maxAmountMinor: row.maxAmountMinor,
    allowQuantity: Boolean(row.allowQuantity),
    gatewayCode: row.gatewayCode,
    couponCode: row.couponCode || '',
    couponDiscountPercent: Number(row.couponDiscountPercent || 0),
    customFields: parseCustomFields(row.customFieldsJson),
    redirectUrl: row.redirectUrl || '',
    thankYouMessage: row.thankYouMessage || '',
    accentColor: row.accentColor || '#2563EB',
    active: Boolean(row.active),
    viewsCount: Number(row.viewsCount || 0),
    paidCount: Number(row.paidCount || 0),
    totalCollectedMinor: Number(row.totalCollectedMinor || 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// ---------- Reusable Merchant Payment Pages ----------

export async function listMerchantPaymentPages(ownerEmail: string) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const rows = await db
    .select()
    .from(merchantPaymentPages)
    .where(eq(merchantPaymentPages.workspaceId, ws.id))
    .orderBy(desc(merchantPaymentPages.createdAt));
  return rows.map(formatPaymentPage);
}

export async function createMerchantPaymentPage(ownerEmail: string, body: any) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const title = String(body.title || '').trim().slice(0, 120);
  if (!title) throw new Error('Page title is required.');

  const pricingMode = VALID_MODES.has(String(body.pricingMode || '').toUpperCase())
    ? String(body.pricingMode).toUpperCase()
    : 'ONE_TIME';
  const currency = String(body.currency || 'INR').toUpperCase() === 'USD' ? 'USD' : 'INR';
  const gatewayCode =
    String(body.gatewayCode || 'PAYU').toUpperCase() === 'ZOHO_PAYMENTS'
      ? 'ZOHO_PAYMENTS'
      : 'PAYU';
  const billingInterval =
    pricingMode === 'RECURRING'
      ? String(body.billingInterval || 'MONTHLY').toUpperCase() === 'YEARLY'
        ? 'YEARLY'
        : 'MONTHLY'
      : null;

  const amountMajor = Number(body.amount ?? 0);
  if (pricingMode !== 'CUSTOMER_AMOUNT' && (!Number.isFinite(amountMajor) || amountMajor <= 0)) {
    throw new Error('Please enter a valid positive payment amount.');
  }
  const amountMinor = pricingMode === 'CUSTOMER_AMOUNT' ? 0 : Math.round(amountMajor * 100);
  const minAmountMinor =
    pricingMode === 'CUSTOMER_AMOUNT' && Number(body.minAmount) > 0
      ? Math.round(Number(body.minAmount) * 100)
      : null;
  const maxAmountMinor =
    pricingMode === 'CUSTOMER_AMOUNT' && Number(body.maxAmount) > 0
      ? Math.round(Number(body.maxAmount) * 100)
      : null;

  const couponCode = String(body.couponCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  const rawPct = Math.round(Number(body.couponDiscountPercent || 0));
  const couponDiscountPercent = couponCode ? Math.min(90, Math.max(1, rawPct || 10)) : 0;

  const safeFields = parseCustomFields(
    Array.isArray(body.customFields) ? JSON.stringify(body.customFields) : '[]'
  );
  const redirectUrl = body.redirectUrl ? sanitizeExternalHttpUrl(body.redirectUrl) : null;
  if (body.redirectUrl && !redirectUrl) {
    throw new Error('Redirect URL must be a valid public http/https address.');
  }

  let slug = slugifyPage(body.slug || title);
  const existing = await db
    .select({ id: merchantPaymentPages.id })
    .from(merchantPaymentPages)
    .where(eq(merchantPaymentPages.slug, slug));
  if (existing.length > 0) {
    slug = `${slug.slice(0, 32)}-${crypto.randomBytes(2).toString('hex')}`;
  }

  const [created] = await db
    .insert(merchantPaymentPages)
    .values({
      workspaceId: ws.id,
      slug,
      title,
      description: String(body.description || '').trim().slice(0, 500),
      pricingMode,
      billingInterval,
      currency,
      amountMinor,
      minAmountMinor,
      maxAmountMinor,
      allowQuantity: pricingMode === 'ONE_TIME' ? Boolean(body.allowQuantity !== false) : false,
      gatewayCode,
      couponCode: couponCode || null,
      couponDiscountPercent,
      customFieldsJson: JSON.stringify(safeFields),
      redirectUrl,
      thankYouMessage: String(body.thankYouMessage || '').trim().slice(0, 400) || null,
      accentColor: sanitizeHexColor(body.accentColor || ws.brandAccentColor || '#2563EB'),
      active: body.active !== false,
    })
    .returning();

  return formatPaymentPage(created);
}

export async function updateMerchantPaymentPage(ownerEmail: string, pageId: number, body: any) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const rows = await db
    .select()
    .from(merchantPaymentPages)
    .where(and(eq(merchantPaymentPages.id, pageId), eq(merchantPaymentPages.workspaceId, ws.id)));
  const current = rows[0];
  if (!current) throw new Error('Payment page not found.');

  const updates: any = { updatedAt: new Date() };
  if (body.title !== undefined) {
    const t = String(body.title).trim().slice(0, 120);
    if (!t) throw new Error('Title cannot be empty.');
    updates.title = t;
  }
  if (body.description !== undefined) updates.description = String(body.description).trim().slice(0, 500);
  if (body.active !== undefined) updates.active = Boolean(body.active);
  if (body.allowQuantity !== undefined) updates.allowQuantity = Boolean(body.allowQuantity);
  if (body.accentColor !== undefined) updates.accentColor = sanitizeHexColor(body.accentColor);
  if (body.thankYouMessage !== undefined) {
    updates.thankYouMessage = String(body.thankYouMessage || '').trim().slice(0, 400) || null;
  }
  if (body.redirectUrl !== undefined) {
    if (!body.redirectUrl) updates.redirectUrl = null;
    else {
      const safe = sanitizeExternalHttpUrl(body.redirectUrl);
      if (!safe) throw new Error('Redirect URL must be a valid public http/https address.');
      updates.redirectUrl = safe;
    }
  }
  if (body.amount !== undefined && current.pricingMode !== 'CUSTOMER_AMOUNT') {
    const amt = Number(body.amount);
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('Amount must be greater than 0.');
    updates.amountMinor = Math.round(amt * 100);
  }
  if (body.couponCode !== undefined) {
    const cc = String(body.couponCode || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 24);
    updates.couponCode = cc || null;
    const rawPct = Math.round(Number(body.couponDiscountPercent ?? current.couponDiscountPercent ?? 10));
    updates.couponDiscountPercent = cc ? Math.min(90, Math.max(1, rawPct)) : 0;
  }
  if (Array.isArray(body.customFields)) {
    updates.customFieldsJson = JSON.stringify(parseCustomFields(JSON.stringify(body.customFields)));
  }

  const [updated] = await db
    .update(merchantPaymentPages)
    .set(updates)
    .where(and(eq(merchantPaymentPages.id, pageId), eq(merchantPaymentPages.workspaceId, ws.id)))
    .returning();

  return formatPaymentPage(updated);
}

export async function deleteMerchantPaymentPage(ownerEmail: string, pageId: number) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const deleted = await db
    .delete(merchantPaymentPages)
    .where(and(eq(merchantPaymentPages.id, pageId), eq(merchantPaymentPages.workspaceId, ws.id)))
    .returning({ id: merchantPaymentPages.id });
  if (deleted.length === 0) throw new Error('Payment page not found.');
  return { deleted: true, id: pageId };
}

export async function getPublicMerchantPage(slugRaw: string) {
  const slug = String(slugRaw || '').trim().toLowerCase();
  if (!slug) return null;
  const rows = await db
    .select()
    .from(merchantPaymentPages)
    .where(eq(merchantPaymentPages.slug, slug));
  const page = rows[0];
  if (!page || !page.active) return null;

  const wsRows = await db
    .select()
    .from(merchantWorkspaces)
    .where(eq(merchantWorkspaces.id, page.workspaceId));
  const ws = wsRows[0];
  if (!ws || ws.isSuspended) return null;

  // Increment view count (fire-and-forget safe update)
  await db
    .update(merchantPaymentPages)
    .set({ viewsCount: sql`${merchantPaymentPages.viewsCount} + 1` })
    .where(eq(merchantPaymentPages.id, page.id))
    .catch(() => {});

  const wsCoupons = await db
    .select({ id: merchantCoupons.id })
    .from(merchantCoupons)
    .where(and(eq(merchantCoupons.workspaceId, ws.id), eq(merchantCoupons.active, true)))
    .limit(1);

  const whiteLabelActive = Boolean(ws.whiteLabelOverride || ws.domainStatus === 'Verified');

  return {
    page: {
      slug: page.slug,
      title: page.title,
      description: page.description,
      pricingMode: page.pricingMode,
      billingInterval: page.billingInterval,
      currency: page.currency,
      amountMinor: page.amountMinor,
      minAmountMinor: page.minAmountMinor,
      maxAmountMinor: page.maxAmountMinor,
      allowQuantity: Boolean(page.allowQuantity),
      gatewayCode: page.gatewayCode,
      hasCoupon: Boolean(page.couponCode || wsCoupons.length > 0),
      customFields: parseCustomFields(page.customFieldsJson),
      redirectUrl: page.redirectUrl,
      thankYouMessage: page.thankYouMessage,
      accentColor: page.accentColor || ws.brandAccentColor || '#2563EB',
    },
    merchant: {
      brandName: ws.brandName || ws.businessName || 'Merchant',
      brandLogoUrl: ws.brandLogoUrl || '',
      customDomain: ws.domainStatus === 'Verified' ? ws.customDomain : null,
      whiteLabelActive,
    },
  };
}

export async function validateCouponForPublicPage(slugRaw: string, body: any) {
  const slug = String(slugRaw || '').trim().toLowerCase();
  const rows = await db
    .select()
    .from(merchantPaymentPages)
    .where(eq(merchantPaymentPages.slug, slug));
  const page = rows[0];
  if (!page || !page.active) throw new Error('Payment page is unavailable.');

  const wsRows = await db
    .select({ isSuspended: merchantWorkspaces.isSuspended })
    .from(merchantWorkspaces)
    .where(eq(merchantWorkspaces.id, page.workspaceId))
    .limit(1);
  if (wsRows[0]?.isSuspended) throw new Error('This merchant checkout is temporarily suspended.');

  let subtotalMinor = page.amountMinor;
  if (page.pricingMode === 'CUSTOMER_AMOUNT') {
    const major = Number(body.customAmount || 0);
    subtotalMinor = Math.max(0, Math.round(major * 100));
  } else if (page.allowQuantity && page.pricingMode === 'ONE_TIME') {
    const qty = Math.min(50, Math.max(1, Math.round(Number(body.quantity || 1))));
    subtotalMinor = page.amountMinor * qty;
  }

  const submitted = String(body.couponCode || '').trim().toUpperCase();
  if (!submitted) return { valid: false, discountMinor: 0, finalAmountMinor: subtotalMinor, error: 'Enter a coupon code.' };

  if (page.couponCode && submitted === page.couponCode.toUpperCase()) {
    const discountMinor = Math.round((subtotalMinor * Number(page.couponDiscountPercent || 0)) / 100);
    return {
      valid: discountMinor > 0,
      code: submitted,
      discountMinor,
      finalAmountMinor: Math.max(100, subtotalMinor - discountMinor),
      label: `${submitted} (${page.couponDiscountPercent}% off)`,
    };
  }

  const evalRes = await evaluateWorkspaceCoupon(page.workspaceId, submitted, subtotalMinor);
  return {
    valid: evalRes.valid,
    code: evalRes.code,
    discountMinor: evalRes.discountMinor,
    finalAmountMinor: Math.max(100, subtotalMinor - evalRes.discountMinor),
    label: evalRes.label,
    error: evalRes.error,
  };
}

export async function createCheckoutFromPublicPage(slugRaw: string, body: any) {
  const slug = String(slugRaw || '').trim().toLowerCase();
  const rows = await db
    .select()
    .from(merchantPaymentPages)
    .where(eq(merchantPaymentPages.slug, slug));
  const page = rows[0];
  if (!page || !page.active) throw new Error('Payment page is unavailable or inactive.');

  const wsRows = await db
    .select({ isSuspended: merchantWorkspaces.isSuspended, suspendedReason: merchantWorkspaces.suspendedReason })
    .from(merchantWorkspaces)
    .where(eq(merchantWorkspaces.id, page.workspaceId))
    .limit(1);
  if (wsRows[0]?.isSuspended) {
    throw new Error('This merchant checkout is temporarily suspended.');
  }

  const customerName = String(body.customerName || '').trim().slice(0, 120);
  const customerEmail = normalizeEmail(body.customerEmail || '');
  if (!customerName || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(customerEmail)) {
    throw new Error('Please enter a valid full name and email address.');
  }

  // Server-side amount calculation (never trust client total)
  let subtotalMinor = 0;
  let qty = 1;
  if (page.pricingMode === 'CUSTOMER_AMOUNT') {
    const major = Number(body.customAmount);
    if (!Number.isFinite(major) || major <= 0) {
      throw new Error('Please enter a valid payment amount.');
    }
    subtotalMinor = Math.round(major * 100);
    if (page.minAmountMinor && subtotalMinor < page.minAmountMinor) {
      throw new Error(`Minimum amount is ${(page.minAmountMinor / 100).toFixed(2)} ${page.currency}.`);
    }
    if (page.maxAmountMinor && subtotalMinor > page.maxAmountMinor) {
      throw new Error(`Maximum amount is ${(page.maxAmountMinor / 100).toFixed(2)} ${page.currency}.`);
    }
  } else {
    qty = page.allowQuantity && page.pricingMode === 'ONE_TIME'
      ? Math.min(50, Math.max(1, Math.round(Number(body.quantity || 1))))
      : 1;
    subtotalMinor = page.amountMinor * qty;
  }

  let discountMinor = 0;
  let appliedWorkspaceCouponId: number | null = null;
  const submittedCoupon = String(body.couponCode || '').trim().toUpperCase();
  if (submittedCoupon) {
    if (page.couponCode && submittedCoupon === page.couponCode.toUpperCase()) {
      discountMinor = Math.round((subtotalMinor * Number(page.couponDiscountPercent || 0)) / 100);
    } else {
      const evaluated = await evaluateWorkspaceCoupon(page.workspaceId, submittedCoupon, subtotalMinor);
      if (evaluated.valid) {
        discountMinor = evaluated.discountMinor;
        appliedWorkspaceCouponId = evaluated.couponId;
      }
    }
  }
  const finalMinor = Math.max(100, subtotalMinor - discountMinor);

  // Validate required custom fields
  const fields = parseCustomFields(page.customFieldsJson);
  const rawResponses = body.customFieldValues && typeof body.customFieldValues === 'object'
    ? body.customFieldValues
    : {};
  const cleanResponses: Record<string, string | boolean> = {};
  for (const f of fields) {
    const val = rawResponses[f.id];
    if (f.type === 'checkbox') {
      const checked = Boolean(val);
      if (f.required && !checked) {
        throw new Error(`Please confirm required field: ${f.label}`);
      }
      cleanResponses[f.label] = checked;
    } else {
      const str = String(val ?? '').trim().slice(0, 240);
      if (f.required && !str) {
        throw new Error(`Please fill in required field: ${f.label}`);
      }
      cleanResponses[f.label] = str;
    }
  }

  const sessionToken = `mcs_${crypto.randomBytes(12).toString('hex')}`;
  const orderRef = `PG-${page.id}-${Date.now().toString(36).toUpperCase()}`;

  const [session] = await db
    .insert(merchantCheckoutSessions)
    .values({
      sessionToken,
      workspaceId: page.workspaceId,
      orderReference: orderRef,
      description: qty > 1 ? `${page.title} (x${qty})` : page.title,
      amountMinor: finalMinor,
      currency: page.currency,
      customerName,
      customerEmail,
      customerMobile: String(body.customerMobile || '').trim().slice(0, 30) || null,
      gatewayCode: page.gatewayCode,
      returnUrl: page.redirectUrl || null,
      status: 'Paid',
      externalPaymentRef: `ALC_${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
      metadataJson: JSON.stringify({
        source: 'payment_page',
        pageId: page.id,
        pageSlug: page.slug,
        pricingMode: page.pricingMode,
        billingInterval: page.billingInterval,
        quantity: qty,
        couponApplied: discountMinor > 0 ? submittedCoupon : null,
        discountMinor,
        customFields: cleanResponses,
      }),
      completedAt: new Date(),
    })
    .returning();

  await db
    .update(merchantPaymentPages)
    .set({
      paidCount: sql`${merchantPaymentPages.paidCount} + 1`,
      totalCollectedMinor: sql`${merchantPaymentPages.totalCollectedMinor} + ${finalMinor}`,
      updatedAt: new Date(),
    })
    .where(eq(merchantPaymentPages.id, page.id));

  if (appliedWorkspaceCouponId) {
    await db
      .update(merchantCoupons)
      .set({ usedCount: sql`${merchantCoupons.usedCount} + 1`, updatedAt: new Date() })
      .where(eq(merchantCoupons.id, appliedWorkspaceCouponId))
      .catch(() => {});
  }

  // Fire real signed HMAC-SHA256 outbound webhook
  await dispatchSignedMerchantWebhook(page.workspaceId, 'payment.succeeded', {
    event: 'payment.succeeded',
    sessionToken: session.sessionToken,
    orderReference: session.orderReference,
    pageSlug: page.slug,
    pageTitle: page.title,
    amountMinor: session.amountMinor,
    currency: session.currency,
    gatewayCode: session.gatewayCode,
    paymentRef: session.externalPaymentRef,
    customerName: session.customerName,
    customerEmail: session.customerEmail,
    couponApplied: discountMinor > 0 ? submittedCoupon : null,
    customFields: cleanResponses,
    paidAt: new Date().toISOString(),
  }).catch(() => {});

  // Automatically create isolated merchant order & customer tracking code
  let generatedOrder: { orderNumber: string; trackingCode: string } | null = null;
  try {
    const addr = String(cleanResponses['Delivery Address'] || cleanResponses['Shipping Address'] || cleanResponses['Address'] || '').trim() || null;
    const city = String(cleanResponses['City'] || cleanResponses['Shipping City'] || '').trim() || null;
    const createdOrd = await recordMerchantOrderFromCheckout({
      workspaceId: page.workspaceId,
      checkoutSessionId: session.id,
      paymentPageId: page.id,
      pageSlug: page.slug,
      itemName: page.title,
      quantity: qty,
      subtotalMinor,
      discountMinor,
      totalMinor: finalMinor,
      currency: session.currency,
      gatewayCode: session.gatewayCode,
      customerName: session.customerName,
      customerEmail: session.customerEmail,
      customerMobile: session.customerMobile,
      shippingAddress: addr,
      shippingCity: city,
      paymentStatus: 'Paid',
    });
    generatedOrder = {
      orderNumber: createdOrd.orderNumber,
      trackingCode: createdOrd.trackingCode,
    };
  } catch (err) {
    console.warn('[MerchantOrder] Auto-order creation skipped:', (err as any)?.message);
  }

  return {
    receipt: {
      sessionToken: session.sessionToken,
      orderReference: session.orderReference,
      orderNumber: generatedOrder?.orderNumber || session.orderReference,
      trackingCode: generatedOrder?.trackingCode || null,
      trackingPath: generatedOrder?.trackingCode ? `/track/${generatedOrder.trackingCode}` : null,
      paymentRef: session.externalPaymentRef,
      amountMinor: session.amountMinor,
      discountMinor,
      currency: session.currency,
      gatewayCode: session.gatewayCode,
      pageTitle: page.title,
      thankYouMessage: page.thankYouMessage || 'Payment completed and receipt recorded.',
      redirectUrl: page.redirectUrl || '',
      paidAt: session.completedAt,
    },
  };
}

// ---------- Merchant Team Roles ----------

export async function listMerchantTeamMembers(ownerEmail: string) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const rows = await db
    .select()
    .from(merchantTeamMembers)
    .where(eq(merchantTeamMembers.workspaceId, ws.id))
    .orderBy(desc(merchantTeamMembers.createdAt));

  return {
    ownerEmail: ws.ownerEmail,
    members: rows,
  };
}

export async function inviteMerchantTeamMember(ownerEmail: string, body: any) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const memberEmail = normalizeEmail(body.memberEmail || body.email || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(memberEmail)) {
    throw new Error('Please enter a valid team member email.');
  }
  const role = VALID_ROLES.has(body.role) ? body.role : 'Viewer';
  const memberName = String(body.memberName || body.name || memberEmail.split('@')[0])
    .trim()
    .slice(0, 80);

  const existing = await db
    .select()
    .from(merchantTeamMembers)
    .where(
      and(
        eq(merchantTeamMembers.workspaceId, ws.id),
        eq(merchantTeamMembers.memberEmail, memberEmail)
      )
    );
  if (existing.length > 0) {
    throw new Error('That email is already part of your workspace team.');
  }

  const [created] = await db
    .insert(merchantTeamMembers)
    .values({
      workspaceId: ws.id,
      memberEmail,
      memberName,
      role,
      status: 'Active',
      invitedBy: normalizeEmail(ownerEmail),
    })
    .returning();

  return created;
}

export async function updateMerchantTeamMember(ownerEmail: string, memberId: number, body: any) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const updates: any = { updatedAt: new Date() };
  if (body.role && VALID_ROLES.has(body.role)) updates.role = body.role;
  if (body.status && VALID_STATUSES.has(body.status)) updates.status = body.status;
  if (body.memberName !== undefined) updates.memberName = String(body.memberName).trim().slice(0, 80);

  const [updated] = await db
    .update(merchantTeamMembers)
    .set(updates)
    .where(and(eq(merchantTeamMembers.id, memberId), eq(merchantTeamMembers.workspaceId, ws.id)))
    .returning();
  if (!updated) throw new Error('Team member not found.');
  return updated;
}

export async function removeMerchantTeamMember(ownerEmail: string, memberId: number) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const deleted = await db
    .delete(merchantTeamMembers)
    .where(and(eq(merchantTeamMembers.id, memberId), eq(merchantTeamMembers.workspaceId, ws.id)))
    .returning({ id: merchantTeamMembers.id });
  if (deleted.length === 0) throw new Error('Team member not found.');
  return { deleted: true, id: memberId };
}

// ---------- Signed Outbound Webhooks ----------

async function ensureWorkspaceWebhookSecret(ws: any): Promise<string> {
  if (ws.webhookSecretEncrypted) {
    const existing = decryptSecret(ws.webhookSecretEncrypted);
    if (existing) return existing;
  }
  const fresh = `whsec_${crypto.randomBytes(20).toString('hex')}`;
  await db
    .update(merchantWorkspaces)
    .set({
      webhookSecretEncrypted: encryptSecret(fresh),
      webhookSecretMask: maskSecret(fresh),
      updatedAt: new Date(),
    })
    .where(eq(merchantWorkspaces.id, ws.id));
  return fresh;
}

export async function dispatchSignedMerchantWebhook(
  workspaceId: number,
  eventType: string,
  payload: Record<string, any>
) {
  const wsRows = await db
    .select()
    .from(merchantWorkspaces)
    .where(eq(merchantWorkspaces.id, workspaceId));
  const ws = wsRows[0];
  if (!ws || !ws.webhookUrl) {
    return null;
  }

  const safeUrl = sanitizeExternalHttpUrl(ws.webhookUrl);
  const payloadJson = JSON.stringify(payload);
  if (!safeUrl) {
    const [logged] = await db
      .insert(merchantWebhookLogs)
      .values({
        workspaceId,
        eventType,
        targetUrl: ws.webhookUrl,
        payloadJson,
        status: 'Skipped',
        responseSnippet: 'Blocked unsafe or invalid webhook URL.',
      })
      .returning();
    return logged;
  }

  const secret = await ensureWorkspaceWebhookSecret(ws);
  const timestamp = Math.floor(Date.now() / 1000);
  const signedPayload = `${timestamp}.${payloadJson}`;
  const sig = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
  const signatureHeader = `t=${timestamp},v1=${sig}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  let httpStatus: number | null = null;
  let status = 'Failed';
  let responseSnippet = '';

  try {
    const res = await fetch(safeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Allientic-Event': eventType,
        'X-Allientic-Signature': signatureHeader,
      },
      body: payloadJson,
      signal: controller.signal,
    });
    httpStatus = res.status;
    status = res.ok ? 'Delivered' : 'Failed';
    responseSnippet = (await res.text().catch(() => '')).slice(0, 240) || `HTTP ${res.status}`;
  } catch (err: any) {
    responseSnippet = String(err?.message || 'Delivery failed or timed out').slice(0, 240);
  } finally {
    clearTimeout(timeout);
  }

  const [logged] = await db
    .insert(merchantWebhookLogs)
    .values({
      workspaceId,
      eventType,
      targetUrl: safeUrl,
      payloadJson,
      signatureHeader,
      httpStatus,
      status,
      responseSnippet,
    })
    .returning();

  return logged;
}

export async function listMerchantWebhookLogs(ownerEmail: string) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  const rows = await db
    .select()
    .from(merchantWebhookLogs)
    .where(eq(merchantWebhookLogs.workspaceId, ws.id))
    .orderBy(desc(merchantWebhookLogs.createdAt))
    .limit(25);
  return {
    webhookUrl: ws.webhookUrl || '',
    webhookSecretMask: ws.webhookSecretMask || '',
    logs: rows,
  };
}

export async function sendTestMerchantWebhook(ownerEmail: string) {
  const ws = await getOrCreateMerchantWorkspace(ownerEmail);
  if (!ws.webhookUrl) {
    throw new Error('Save a valid public HTTPS webhook URL in Brand & Webhook settings first.');
  }
  const log = await dispatchSignedMerchantWebhook(ws.id, 'webhook.test', {
    event: 'webhook.test',
    workspaceCode: ws.workspaceCode,
    message: 'Signed test webhook from Allientic Checkout',
    sentAt: new Date().toISOString(),
  });
  return log;
}
