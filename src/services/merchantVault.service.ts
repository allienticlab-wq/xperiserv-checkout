import crypto from 'crypto';
import dns from 'dns/promises';
import { desc, eq, and } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  merchantCheckoutSessions,
  merchantCustomers,
  merchantGatewayConfigs,
  merchantOrders,
  merchantPaymentPages,
  merchantProducts,
  merchantWorkspaces,
  saasPlans,
  saasSubscriptions,
} from '../db/schema.ts';
import { NotificationService } from './notification.service.ts';

const PLACEHOLDER_VAULT_KEYS = new Set([
  '',
  'replace_with_32_byte_hex_master_key_for_aes_256_gcm',
]);

// Reuse ENCRYPTION_MASTER_KEY from environment when set; fallback to in-memory ephemeral key.
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function getVaultKey(): Buffer {
  const raw = String(process.env.ENCRYPTION_MASTER_KEY || '').trim();
  if (!PLACEHOLDER_VAULT_KEYS.has(raw) && raw.length >= 16) {
    return crypto.createHash('sha256').update(raw).digest();
  }
  return EPHEMERAL_FALLBACK_KEY;
}

export function encryptSecret(plaintext: string): string {
  const clean = String(plaintext || '').trim();
  if (!clean) return '';
  const key = getVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(ciphertext?: string | null): string {
  if (!ciphertext || !ciphertext.startsWith('v1:')) return '';
  const parts = ciphertext.split(':');
  if (parts.length !== 4) return '';
  try {
    const [, ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getVaultKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(secret: string): string {
  const clean = String(secret || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••••••${clean.slice(-4)}`;
}

function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(String(rawKey || '').trim()).digest('hex');
}

function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function sanitizeHexColor(raw?: string | null): string {
  const val = String(raw || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(val) ? val : '#059669';
}

export function sanitizeExternalHttpUrl(raw?: string | null): string | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    // Block loopback, metadata, and obvious private ranges
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeCustomDomain(raw?: string | null): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
  if (!cleaned) {
    throw new Error('Please enter a valid domain name (for example: pay.yourcompany.com).');
  }
  if (
    cleaned.length > 180 ||
    !/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(cleaned) ||
    cleaned.includes('..') ||
    cleaned === 'localhost' ||
    cleaned.endsWith('.local') ||
    cleaned.endsWith('.internal') ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned)
  ) {
    throw new Error(
      'Enter a valid public hostname without http:// or paths (e.g. pay.yourbrand.com).'
    );
  }
  return cleaned;
}

export const SUPPORTED_MERCHANT_GATEWAYS = new Set(['PAYU', 'ZOHO_PAYMENTS']);

export async function isWhiteLabelEligible(emailRaw: string, workspaceOverride = false) {
  if (workspaceOverride) {
    return { eligible: true, planName: 'Enterprise White-Label', reason: 'Admin approved' };
  }
  const email = normalizeEmail(emailRaw);
  const subs = await db
    .select()
    .from(saasSubscriptions)
    .where(eq(saasSubscriptions.subscriberEmail, email))
    .orderBy(desc(saasSubscriptions.createdAt));

  const activeSub = subs.find((s) => s.status === 'Active');
  if (!activeSub) {
    return {
      eligible: false,
      planName: null,
      reason: 'Upgrade to Growth or Enterprise to unlock custom white-label domains.',
    };
  }

  const plans = await db.select().from(saasPlans).where(eq(saasPlans.id, activeSub.planId));
  const plan = plans[0];
  const allowed =
    Boolean(plan?.allowCustomDomain) ||
    activeSub.planSlug === 'growth' ||
    activeSub.planSlug === 'enterprise';

  return {
    eligible: allowed,
    planName: activeSub.planName,
    reason: allowed
      ? 'Included in your active plan'
      : 'Your current plan uses the hosted Allientic Checkout domain. Upgrade to Growth or Enterprise for custom white-label domains.',
  };
}

export const PLATFORM_CHECKOUT_DOMAIN = 'checkout.allienticlab.in';

const RESERVED_SUBDOMAINS = new Set([
  'www', 'api', 'admin', 'superadmin', 'app', 'mail', 'smtp', 'imap', 'pop',
  'checkout', 'pay', 'track', 'static', 'cdn', 'docs', 'status', 'ftp',
  'ns1', 'ns2', 'support', 'billing', 'auth', 'login', 'account', 'portal',
]);

function sanitizeSubdomainLabel(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  if (!cleaned || cleaned.length < 3 || RESERVED_SUBDOMAINS.has(cleaned)) {
    return '';
  }
  return cleaned;
}

export async function generateUniqueCheckoutSubdomain(
  businessName: string,
  email: string,
  workspaceCode: string
): Promise<string> {
  const baseCandidates = [
    sanitizeSubdomainLabel(businessName),
    sanitizeSubdomainLabel(email.split('@')[0] || ''),
    sanitizeSubdomainLabel(workspaceCode),
  ].filter(Boolean);
  const base = baseCandidates[0] || `shop-${crypto.randomBytes(2).toString('hex')}`;

  for (let attempt = 0; attempt < 12; attempt++) {
    const candidate =
      attempt === 0
        ? base
        : `${base.slice(0, 22)}-${crypto.randomBytes(2).toString('hex')}`;
    const existing = await db
      .select({ id: merchantWorkspaces.id })
      .from(merchantWorkspaces)
      .where(eq(merchantWorkspaces.checkoutSubdomain, candidate))
      .limit(1);
    if (!existing[0]) return candidate;
  }
  return `store-${crypto.randomBytes(4).toString('hex')}`;
}

export async function resolvePublicTenantByHost(rawHost: string) {
  const host = String(rawHost || '').split(':')[0].trim().toLowerCase();
  if (!host || host === 'localhost' || host === '127.0.0.1' || host === PLATFORM_CHECKOUT_DOMAIN) {
    return null;
  }

  let ws: typeof merchantWorkspaces.$inferSelect | undefined;
  const suffix = `.${PLATFORM_CHECKOUT_DOMAIN}`;
  if (host.endsWith(suffix)) {
    const sub = host.slice(0, -suffix.length);
    if (/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(sub) && !RESERVED_SUBDOMAINS.has(sub)) {
      const rows = await db
        .select()
        .from(merchantWorkspaces)
        .where(eq(merchantWorkspaces.checkoutSubdomain, sub))
        .limit(1);
      ws = rows[0];
    }
  } else {
    const rows = await db
      .select()
      .from(merchantWorkspaces)
      .where(and(eq(merchantWorkspaces.customDomain, host), eq(merchantWorkspaces.domainStatus, 'Verified')))
      .limit(1);
    ws = rows[0];
  }

  if (!ws) return null;
  return {
    checkoutSubdomain: ws.checkoutSubdomain,
    checkoutHost: ws.checkoutSubdomain ? `${ws.checkoutSubdomain}.${PLATFORM_CHECKOUT_DOMAIN}` : host,
    businessName: ws.businessName,
    brandName: ws.brandName || ws.businessName,
    brandAccentColor: sanitizeHexColor(ws.brandAccentColor),
    brandLogoUrl: ws.brandLogoUrl || '',
    isSuspended: Boolean(ws.isSuspended),
    suspendedReason: ws.isSuspended ? ws.suspendedReason || 'Workspace temporarily suspended.' : null,
  };
}

export async function getOrCreateMerchantWorkspace(emailRaw: string) {
  const email = normalizeEmail(emailRaw);
  const existing = await db
    .select()
    .from(merchantWorkspaces)
    .where(eq(merchantWorkspaces.ownerEmail, email));
  if (existing[0]) {
    if (!existing[0].checkoutSubdomain) {
      const sub = await generateUniqueCheckoutSubdomain(
        existing[0].businessName,
        email,
        existing[0].workspaceCode
      );
      const [updated] = await db
        .update(merchantWorkspaces)
        .set({ checkoutSubdomain: sub, updatedAt: new Date() })
        .where(eq(merchantWorkspaces.id, existing[0].id))
        .returning();
      return updated || existing[0];
    }
    return existing[0];
  }

  const code = `MCH-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const defaultBiz = email.split('@')[0]?.replace(/[._-]+/g, ' ') || 'Merchant Workspace';
  const businessName = defaultBiz.charAt(0).toUpperCase() + defaultBiz.slice(1);
  const checkoutSubdomain = await generateUniqueCheckoutSubdomain(businessName, email, code);
  const verifyToken = `allientic-verify=${crypto.randomBytes(12).toString('hex')}`;
  const [created] = await db
    .insert(merchantWorkspaces)
    .values({
      workspaceCode: code,
      ownerEmail: email,
      businessName,
      checkoutSubdomain,
      domainVerificationToken: verifyToken,
      domainStatus: 'NotConfigured',
      brandAccentColor: '#2563EB',
      whiteLabelOverride: false,
    })
    .returning();
  return created;
}

function formatWorkspaceSafe(
  ws: typeof merchantWorkspaces.$inferSelect,
  whiteLabel: { eligible: boolean; planName: string | null; reason: string }
) {
  const checkoutHost = ws.checkoutSubdomain
    ? `${ws.checkoutSubdomain}.${PLATFORM_CHECKOUT_DOMAIN}`
    : '';
  return {
    id: ws.id,
    workspaceCode: ws.workspaceCode,
    ownerEmail: ws.ownerEmail,
    businessName: ws.businessName,
    hasApiKey: Boolean(ws.apiKeyHash),
    apiKeyPrefix: ws.apiKeyPrefix || null,
    apiKeyMask: ws.apiKeyMask || null,
    checkoutSubdomain: ws.checkoutSubdomain || '',
    checkoutHost,
    checkoutUrl: checkoutHost ? `https://${checkoutHost}` : '',
    platformCheckoutDomain: PLATFORM_CHECKOUT_DOMAIN,
    customDomain: ws.customDomain || '',
    domainVerificationToken: ws.domainVerificationToken || '',
    domainStatus: ws.domainStatus,
    domainVerifiedAt: ws.domainVerifiedAt,
    brandName: ws.brandName || ws.businessName,
    brandAccentColor: sanitizeHexColor(ws.brandAccentColor),
    brandLogoUrl: ws.brandLogoUrl || '',
    merchantGstin: ws.merchantGstin || '',
    merchantLegalName: ws.merchantLegalName || '',
    merchantBillingAddress: ws.merchantBillingAddress || '',
    invoicePrefix: ws.invoicePrefix || 'INV',
    defaultTaxRatePercent: ws.defaultTaxRatePercent ?? 18,
    webhookUrl: ws.webhookUrl || '',
    hasWebhookSecret: Boolean(ws.webhookSecretEncrypted),
    webhookSecretMask: ws.webhookSecretMask || '',
    whiteLabelEligible: whiteLabel.eligible,
    whiteLabelPlanName: whiteLabel.planName,
    whiteLabelReason: whiteLabel.reason,
    whiteLabelOverride: Boolean(ws.whiteLabelOverride),
    isSuspended: Boolean(ws.isSuspended),
    suspendedReason: ws.suspendedReason || '',
    createdAt: ws.createdAt,
    updatedAt: ws.updatedAt,
  };
}

function formatGatewaySafe(row: typeof merchantGatewayConfigs.$inferSelect) {
  return {
    id: row.id,
    gatewayCode: row.gatewayCode,
    environment: row.environment,
    enabled: row.enabled,
    publicKeyOrClientId: row.publicKeyOrClientId || '',
    accountOrOrgId: row.accountOrOrgId || '',
    hasSecret: Boolean(row.encryptedSecret),
    secretMask: row.secretMask || '',
    hasRefreshToken: Boolean(row.encryptedRefreshToken),
    refreshTokenMask: row.refreshTokenMask || '',
    region: row.region || 'IN',
    updatedAt: row.updatedAt,
  };
}

export async function getMerchantDashboardState(emailRaw: string) {
  const ws = await getOrCreateMerchantWorkspace(emailRaw);
  const [whiteLabel, gwRows, sessionRows] = await Promise.all([
    isWhiteLabelEligible(emailRaw, Boolean(ws.whiteLabelOverride)),
    db
      .select()
      .from(merchantGatewayConfigs)
      .where(eq(merchantGatewayConfigs.workspaceId, ws.id)),
    db
      .select()
      .from(merchantCheckoutSessions)
      .where(eq(merchantCheckoutSessions.workspaceId, ws.id))
      .orderBy(desc(merchantCheckoutSessions.createdAt))
      .limit(50),
  ]);

  return {
    workspace: formatWorkspaceSafe(ws, whiteLabel),
    gateways: ['PAYU', 'ZOHO_PAYMENTS'].map((code) => {
      const found = gwRows.find((g) => g.gatewayCode === code);
      if (found) return formatGatewaySafe(found);
      return {
        id: null,
        gatewayCode: code,
        environment: 'SANDBOX',
        enabled: false,
        publicKeyOrClientId: '',
        accountOrOrgId: '',
        hasSecret: false,
        secretMask: '',
        hasRefreshToken: false,
        refreshTokenMask: '',
        region: 'IN',
        updatedAt: null,
      };
    }),
    sessions: sessionRows,
    vaultConfigured: !PLACEHOLDER_VAULT_KEYS.has(String(process.env.ENCRYPTION_MASTER_KEY || '').trim()),
  };
}

export async function saveMerchantGatewayConfig(
  emailRaw: string,
  gatewayCodeRaw: string,
  body: {
    environment?: string;
    enabled?: boolean;
    publicKeyOrClientId?: string;
    accountOrOrgId?: string;
    secret?: string;
    refreshToken?: string;
    region?: string;
  }
) {
  const gatewayCode = String(gatewayCodeRaw || '').trim().toUpperCase();
  if (!SUPPORTED_MERCHANT_GATEWAYS.has(gatewayCode)) {
    throw new Error('Supported gateways are PayU (PAYU) and Zoho Payments (ZOHO_PAYMENTS).');
  }

  const ws = await getOrCreateMerchantWorkspace(emailRaw);
  const existingRows = await db
    .select()
    .from(merchantGatewayConfigs)
    .where(
      and(
        eq(merchantGatewayConfigs.workspaceId, ws.id),
        eq(merchantGatewayConfigs.gatewayCode, gatewayCode)
      )
    );
  const existing = existingRows[0];

  const env = String(body.environment || existing?.environment || 'SANDBOX').toUpperCase() === 'PRODUCTION'
    ? 'PRODUCTION'
    : 'SANDBOX';
  const publicKey =
    body.publicKeyOrClientId !== undefined
      ? String(body.publicKeyOrClientId).trim().slice(0, 200)
      : existing?.publicKeyOrClientId || '';
  const accountId =
    body.accountOrOrgId !== undefined
      ? String(body.accountOrOrgId).trim().slice(0, 200)
      : existing?.accountOrOrgId || '';
  const region = ['IN', 'US', 'EU', 'AU', 'UK'].includes(String(body.region || '').toUpperCase())
    ? String(body.region).toUpperCase()
    : existing?.region || 'IN';

  const newSecretRaw = String(body.secret || '').trim();
  const nextEncryptedSecret =
    newSecretRaw && !newSecretRaw.includes('••••')
      ? encryptSecret(newSecretRaw)
      : existing?.encryptedSecret || null;
  const nextSecretMask =
    newSecretRaw && !newSecretRaw.includes('••••')
      ? maskSecret(newSecretRaw)
      : existing?.secretMask || null;

  const newRefreshRaw = String(body.refreshToken || '').trim();
  const nextEncryptedRefresh =
    newRefreshRaw && !newRefreshRaw.includes('••••')
      ? encryptSecret(newRefreshRaw)
      : existing?.encryptedRefreshToken || null;
  const nextRefreshMask =
    newRefreshRaw && !newRefreshRaw.includes('••••')
      ? maskSecret(newRefreshRaw)
      : existing?.refreshTokenMask || null;

  const wantsEnable = body.enabled !== undefined ? Boolean(body.enabled) : Boolean(existing?.enabled);
  if (wantsEnable && (!publicKey || !nextEncryptedSecret)) {
    throw new Error(
      gatewayCode === 'PAYU'
        ? 'Enter both PayU Merchant Key and Merchant Salt before enabling.'
        : 'Enter Zoho Payments Client ID and Client Secret before enabling.'
    );
  }

  let saved;
  if (existing) {
    [saved] = await db
      .update(merchantGatewayConfigs)
      .set({
        environment: env,
        enabled: wantsEnable,
        publicKeyOrClientId: publicKey || null,
        accountOrOrgId: accountId || null,
        encryptedSecret: nextEncryptedSecret,
        secretMask: nextSecretMask,
        encryptedRefreshToken: nextEncryptedRefresh,
        refreshTokenMask: nextRefreshMask,
        region,
        lastUpdatedBy: normalizeEmail(emailRaw),
        updatedAt: new Date(),
      })
      .where(eq(merchantGatewayConfigs.id, existing.id))
      .returning();
  } else {
    [saved] = await db
      .insert(merchantGatewayConfigs)
      .values({
        workspaceId: ws.id,
        gatewayCode,
        environment: env,
        enabled: wantsEnable,
        publicKeyOrClientId: publicKey || null,
        accountOrOrgId: accountId || null,
        encryptedSecret: nextEncryptedSecret,
        secretMask: nextSecretMask,
        encryptedRefreshToken: nextEncryptedRefresh,
        refreshTokenMask: nextRefreshMask,
        region,
        lastUpdatedBy: normalizeEmail(emailRaw),
      })
      .returning();
  }

  await db.insert(auditLogs).values({
    actorEmail: normalizeEmail(emailRaw),
    actorRole: 'Customer',
    action: 'MERCHANT_GATEWAY_CONFIG_SAVED',
    resourceType: 'merchant_gateway',
    resourceId: `${ws.workspaceCode}:${gatewayCode}`,
    severity: 'INFO',
    detailsJson: JSON.stringify({ environment: env, enabled: wantsEnable, region }),
  });

  return formatGatewaySafe(saved);
}

export async function rotateMerchantApiKey(emailRaw: string) {
  const ws = await getOrCreateMerchantWorkspace(emailRaw);
  const rawKey = `ak_live_${crypto.randomBytes(24).toString('base64url')}`;
  const prefix = rawKey.slice(0, 14);
  const mask = `${prefix}••••••••${rawKey.slice(-4)}`;
  const keyHash = hashApiKey(rawKey);

  await db
    .update(merchantWorkspaces)
    .set({
      apiKeyPrefix: prefix,
      apiKeyHash: keyHash,
      apiKeyMask: mask,
      updatedAt: new Date(),
    })
    .where(eq(merchantWorkspaces.id, ws.id));

  await db.insert(auditLogs).values({
    actorEmail: normalizeEmail(emailRaw),
    actorRole: 'Customer',
    action: 'MERCHANT_API_KEY_ROTATED',
    resourceType: 'merchant_workspace',
    resourceId: ws.workspaceCode,
    severity: 'INFO',
    detailsJson: JSON.stringify({ apiKeyPrefix: prefix }),
  });

  return {
    apiKey: rawKey, // Returned ONCE only
    apiKeyPrefix: prefix,
    apiKeyMask: mask,
  };
}

export async function updateMerchantBrandingAndWebhook(
  emailRaw: string,
  body: {
    businessName?: string;
    brandName?: string;
    brandAccentColor?: string;
    brandLogoUrl?: string;
    merchantGstin?: string;
    merchantLegalName?: string;
    merchantBillingAddress?: string;
    invoicePrefix?: string;
    defaultTaxRatePercent?: number;
    webhookUrl?: string;
    webhookSecret?: string;
  }
) {
  const ws = await getOrCreateMerchantWorkspace(emailRaw);
  const updates: Record<string, any> = { updatedAt: new Date() };

  if (body.businessName !== undefined) {
    updates.businessName = String(body.businessName).trim().slice(0, 120) || ws.businessName;
  }
  if (body.brandName !== undefined) {
    updates.brandName = String(body.brandName).trim().slice(0, 120) || null;
  }
  if (body.brandAccentColor !== undefined) {
    updates.brandAccentColor = sanitizeHexColor(body.brandAccentColor);
  }
  if (body.brandLogoUrl !== undefined) {
    const rawLogo = String(body.brandLogoUrl || '').trim();
    if (!rawLogo) {
      updates.brandLogoUrl = null;
    } else {
      const safe = sanitizeExternalHttpUrl(rawLogo);
      if (!safe) throw new Error('Logo URL must be a valid public https:// URL.');
      updates.brandLogoUrl = safe;
    }
  }
  if (body.merchantGstin !== undefined) {
    const cleanGstin = String(body.merchantGstin || '').trim().toUpperCase();
    if (cleanGstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(cleanGstin)) {
      throw new Error('Invalid seller GSTIN format. Enter a valid 15-character Indian GST number.');
    }
    updates.merchantGstin = cleanGstin || null;
  }
  if (body.merchantLegalName !== undefined) {
    updates.merchantLegalName = String(body.merchantLegalName || '').trim().slice(0, 140) || null;
  }
  if (body.merchantBillingAddress !== undefined) {
    updates.merchantBillingAddress = String(body.merchantBillingAddress || '').trim().slice(0, 320) || null;
  }
  if (body.invoicePrefix !== undefined) {
    const cleanPrefix = String(body.invoicePrefix || 'INV').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
    updates.invoicePrefix = cleanPrefix || 'INV';
  }
  if (body.defaultTaxRatePercent !== undefined) {
    const rate = Math.round(Number(body.defaultTaxRatePercent));
    if (Number.isFinite(rate)) {
      updates.defaultTaxRatePercent = Math.min(28, Math.max(0, rate));
    }
  }
  if (body.webhookUrl !== undefined) {
    const rawHook = String(body.webhookUrl || '').trim();
    if (!rawHook) {
      updates.webhookUrl = null;
    } else {
      const safe = sanitizeExternalHttpUrl(rawHook);
      if (!safe) throw new Error('Webhook URL must be a valid public https:// URL.');
      updates.webhookUrl = safe;
    }
  }
  if (body.webhookSecret && !String(body.webhookSecret).includes('••••')) {
    const clean = String(body.webhookSecret).trim();
    updates.webhookSecretEncrypted = encryptSecret(clean);
    updates.webhookSecretMask = maskSecret(clean);
  }

  const [updated] = await db
    .update(merchantWorkspaces)
    .set(updates)
    .where(eq(merchantWorkspaces.id, ws.id))
    .returning();

  const whiteLabel = await isWhiteLabelEligible(emailRaw, Boolean(updated.whiteLabelOverride));
  return formatWorkspaceSafe(updated, whiteLabel);
}

export async function saveMerchantCustomDomain(emailRaw: string, rawDomain: string) {
  const ws = await getOrCreateMerchantWorkspace(emailRaw);
  const eligibility = await isWhiteLabelEligible(emailRaw, Boolean(ws.whiteLabelOverride));
  if (!eligibility.eligible) {
    throw new Error(eligibility.reason);
  }

  const trimmed = String(rawDomain || '').trim();
  if (!trimmed) {
    const [cleared] = await db
      .update(merchantWorkspaces)
      .set({
        customDomain: null,
        domainStatus: 'NotConfigured',
        domainVerifiedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(merchantWorkspaces.id, ws.id))
      .returning();
    return formatWorkspaceSafe(cleared, eligibility);
  }

  const domain = sanitizeCustomDomain(trimmed);
  const verifyToken = ws.domainVerificationToken || `allientic-verify=${crypto.randomBytes(12).toString('hex')}`;

  try {
    const [updated] = await db
      .update(merchantWorkspaces)
      .set({
        customDomain: domain,
        domainVerificationToken: verifyToken,
        domainStatus: 'PendingDNS',
        domainVerifiedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(merchantWorkspaces.id, ws.id))
      .returning();

    await db.insert(auditLogs).values({
      actorEmail: normalizeEmail(emailRaw),
      actorRole: 'Customer',
      action: 'MERCHANT_CUSTOM_DOMAIN_SET',
      resourceType: 'merchant_workspace',
      resourceId: ws.workspaceCode,
      severity: 'INFO',
      detailsJson: JSON.stringify({ customDomain: domain }),
    });

    return formatWorkspaceSafe(updated, eligibility);
  } catch (err: any) {
    if (String(err?.message || '').toLowerCase().includes('unique')) {
      throw new Error('This custom domain is already connected to another workspace.');
    }
    throw err;
  }
}

export async function verifyMerchantCustomDomainDns(emailRaw: string) {
  const ws = await getOrCreateMerchantWorkspace(emailRaw);
  const eligibility = await isWhiteLabelEligible(emailRaw, Boolean(ws.whiteLabelOverride));
  if (!ws.customDomain) {
    throw new Error('Save a custom domain first before checking DNS verification.');
  }

  const expectedToken = ws.domainVerificationToken || '';
  let matched = false;
  try {
    const txtRecords = await dns.resolveTxt(`_allientic-verify.${ws.customDomain}`);
    const flattened = txtRecords.map((chunks) => chunks.join('').trim());
    matched = flattened.some((val) => val === expectedToken);
  } catch {
    matched = false;
  }

  const nextStatus = matched ? 'Verified' : 'PendingDNS';
  const [updated] = await db
    .update(merchantWorkspaces)
    .set({
      domainStatus: nextStatus,
      domainVerifiedAt: matched ? new Date() : ws.domainVerifiedAt,
      updatedAt: new Date(),
    })
    .where(eq(merchantWorkspaces.id, ws.id))
    .returning();

  return {
    verified: matched,
    message: matched
      ? `DNS TXT record verified! ${ws.customDomain} is ready for white-label checkout.`
      : `TXT record not detected yet at _allientic-verify.${ws.customDomain}. DNS changes can take up to a few minutes to propagate.`,
    workspace: formatWorkspaceSafe(updated, eligibility),
  };
}

export async function resolveWorkspaceByApiKey(authHeader?: string) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const raw = authHeader.slice(7).trim();
  if (!raw.startsWith('ak_live_')) return null;
  const hash = hashApiKey(raw);
  const rows = await db
    .select()
    .from(merchantWorkspaces)
    .where(eq(merchantWorkspaces.apiKeyHash, hash));
  return rows[0] || null;
}

export async function createMerchantHostedSession(
  ws: typeof merchantWorkspaces.$inferSelect,
  input: {
    orderReference?: string;
    description?: string;
    amount?: number;
    amountMinor?: number;
    currency?: string;
    customerName?: string;
    customerEmail?: string;
    customerMobile?: string;
    gatewayCode?: string;
    returnUrl?: string;
  }
) {
  const currency = String(input.currency || 'INR').toUpperCase() === 'USD' ? 'USD' : 'INR';
  const amountMinor =
    input.amountMinor !== undefined
      ? Math.round(Number(input.amountMinor))
      : Math.round(Number(input.amount || 0) * 100);

  if (!Number.isFinite(amountMinor) || amountMinor < 100) {
    throw new Error(currency === 'USD' ? 'Amount must be at least $1.00.' : 'Amount must be at least ₹1.00.');
  }

  const gwCode = String(input.gatewayCode || 'PAYU').toUpperCase();
  const chosenGateway = SUPPORTED_MERCHANT_GATEWAYS.has(gwCode) ? gwCode : 'PAYU';

  const customerName = String(input.customerName || 'Customer').trim().slice(0, 120);
  const customerEmail = normalizeEmail(input.customerEmail || 'customer@example.com');
  const orderRef =
    String(input.orderReference || `ORD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`)
      .trim()
      .slice(0, 80);
  const description = String(input.description || 'Checkout Payment').trim().slice(0, 200);
  const returnUrl = input.returnUrl ? sanitizeExternalHttpUrl(input.returnUrl) : null;
  const sessionToken = `mcs_${crypto.randomBytes(14).toString('hex')}`;

  const [created] = await db
    .insert(merchantCheckoutSessions)
    .values({
      sessionToken,
      workspaceId: ws.id,
      orderReference: orderRef,
      description,
      amountMinor,
      currency,
      customerName,
      customerEmail,
      customerMobile: String(input.customerMobile || '').trim().slice(0, 24) || null,
      gatewayCode: chosenGateway,
      returnUrl,
      status: 'Open',
    })
    .returning();

  const eligibility = await isWhiteLabelEligible(ws.ownerEmail, Boolean(ws.whiteLabelOverride));
  const useWhiteLabelHost = eligibility.eligible && ws.customDomain && ws.domainStatus === 'Verified';
  const checkoutPath = `/merchant-pay/${created.sessionToken}`;
  const checkoutUrl = useWhiteLabelHost ? `https://${ws.customDomain}${checkoutPath}` : checkoutPath;

  return {
    session: created,
    checkoutPath,
    checkoutUrl,
    whiteLabelActive: Boolean(useWhiteLabelHost),
  };
}

export async function getPublicMerchantCheckoutSession(sessionToken: string) {
  const token = String(sessionToken || '').trim();
  const rows = await db
    .select()
    .from(merchantCheckoutSessions)
    .where(eq(merchantCheckoutSessions.sessionToken, token));
  const session = rows[0];
  if (!session) return null;

  const wsRows = await db
    .select()
    .from(merchantWorkspaces)
    .where(eq(merchantWorkspaces.id, session.workspaceId));
  const ws = wsRows[0];
  if (!ws) return null;

  const [eligibility, gwRows] = await Promise.all([
    isWhiteLabelEligible(ws.ownerEmail, Boolean(ws.whiteLabelOverride)),
    db
      .select()
      .from(merchantGatewayConfigs)
      .where(eq(merchantGatewayConfigs.workspaceId, ws.id)),
  ]);

  const activeGateways = gwRows
    .filter((g) => g.enabled)
    .map((g) => ({
      code: g.gatewayCode,
      displayName: g.gatewayCode === 'PAYU' ? 'PayU India' : 'Zoho Payments',
      environment: g.environment,
    }));

  const isWhiteLabel = Boolean(
    eligibility.eligible && (ws.domainStatus === 'Verified' || ws.whiteLabelOverride)
  );

  return {
    session: {
      sessionToken: session.sessionToken,
      orderReference: session.orderReference,
      description: session.description,
      amountMinor: session.amountMinor,
      currency: session.currency,
      customerName: session.customerName,
      customerEmail: session.customerEmail,
      gatewayCode: session.gatewayCode,
      status: session.status,
      externalPaymentRef: session.externalPaymentRef,
      returnUrl: sanitizeExternalHttpUrl(session.returnUrl),
      createdAt: session.createdAt,
      completedAt: session.completedAt,
    },
    merchant: {
      brandName: ws.brandName || ws.businessName,
      accentColor: sanitizeHexColor(ws.brandAccentColor),
      logoUrl: sanitizeExternalHttpUrl(ws.brandLogoUrl),
      customDomain: isWhiteLabel ? ws.customDomain : null,
      hidePlatformBranding: isWhiteLabel,
    },
    gateways: activeGateways,
  };
}

export async function completeMerchantHostedCheckout(
  sessionToken: string,
  gatewayCodeRaw?: string
) {
  const token = String(sessionToken || '').trim();
  const rows = await db
    .select()
    .from(merchantCheckoutSessions)
    .where(eq(merchantCheckoutSessions.sessionToken, token));
  const session = rows[0];
  if (!session) throw new Error('Checkout session not found.');
  if (session.status === 'Completed') {
    return { session, alreadyCompleted: true };
  }

  const chosenGw = String(gatewayCodeRaw || session.gatewayCode || 'PAYU').toUpperCase();
  const gwCode = SUPPORTED_MERCHANT_GATEWAYS.has(chosenGw) ? chosenGw : session.gatewayCode;

  const ref = `${gwCode}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const [updated] = await db
    .update(merchantCheckoutSessions)
    .set({
      status: 'Completed',
      gatewayCode: gwCode,
      externalPaymentRef: ref,
      completedAt: new Date(),
    })
    .where(eq(merchantCheckoutSessions.id, session.id))
    .returning();

  return { session: updated, alreadyCompleted: false };
}

export async function listMerchantWorkspacesForAdmin() {
  const [workspaces, gwRows, sessions, products, mOrders, mCustomers, mPages, subs] = await Promise.all([
    db.select().from(merchantWorkspaces).orderBy(desc(merchantWorkspaces.updatedAt)),
    db.select().from(merchantGatewayConfigs),
    db.select().from(merchantCheckoutSessions),
    db.select({ id: merchantProducts.id, workspaceId: merchantProducts.workspaceId, active: merchantProducts.active }).from(merchantProducts),
    db.select({ id: merchantOrders.id, workspaceId: merchantOrders.workspaceId, totalMinor: merchantOrders.totalMinor, paymentStatus: merchantOrders.paymentStatus }).from(merchantOrders),
    db.select({ id: merchantCustomers.id, workspaceId: merchantCustomers.workspaceId }).from(merchantCustomers),
    db.select({ id: merchantPaymentPages.id, workspaceId: merchantPaymentPages.workspaceId }).from(merchantPaymentPages),
    db.select().from(saasSubscriptions).orderBy(desc(saasSubscriptions.id)),
  ]);

  const enriched = await Promise.all(
    workspaces.map(async (ws) => {
      const eligibility = await isWhiteLabelEligible(ws.ownerEmail, Boolean(ws.whiteLabelOverride));
      const gws = gwRows.filter((g) => g.workspaceId === ws.id).map(formatGatewaySafe);
      const wsSessions = sessions.filter((s) => s.workspaceId === ws.id);
      const wsProducts = products.filter((p) => p.workspaceId === ws.id);
      const wsOrders = mOrders.filter((o) => o.workspaceId === ws.id);
      const wsCustomers = mCustomers.filter((c) => c.workspaceId === ws.id);
      const wsPages = mPages.filter((p) => p.workspaceId === ws.id);
      const latestSub = subs.find((s) => s.subscriberEmail.toLowerCase() === ws.ownerEmail.toLowerCase()) || null;
      const grossRevenueMinor = wsOrders
        .filter((o) => o.paymentStatus === 'Paid')
        .reduce((sum, o) => sum + Number(o.totalMinor || 0), 0);

      return {
        ...formatWorkspaceSafe(ws, eligibility),
        gateways: gws,
        totalSessions: wsSessions.length,
        completedSessions: wsSessions.filter((s) => s.status === 'Paid' || s.status === 'Completed').length,
        productsCount: wsProducts.length,
        activeProductsCount: wsProducts.filter((p) => p.active).length,
        ordersCount: wsOrders.length,
        customersCount: wsCustomers.length,
        pagesCount: wsPages.length,
        grossRevenueMinor,
        activePlanName: latestSub?.planName || null,
        subscriptionStatus: latestSub?.status || 'None',
        currentPeriodEnd: latestSub?.currentPeriodEnd ? new Date(latestSub.currentPeriodEnd).toISOString() : null,
      };
    })
  );
  return enriched;
}

export async function adminUpdateMerchantWorkspace(
  workspaceId: number,
  body: {
    whiteLabelOverride?: boolean;
    domainStatus?: string;
    isSuspended?: boolean;
    suspendedReason?: string | null;
  },
  actorEmail: string
) {
  const updates: Record<string, any> = { updatedAt: new Date() };
  if (body.whiteLabelOverride !== undefined) {
    updates.whiteLabelOverride = Boolean(body.whiteLabelOverride);
  }
  if (body.domainStatus && ['NotConfigured', 'PendingDNS', 'Verified'].includes(body.domainStatus)) {
    updates.domainStatus = body.domainStatus;
    if (body.domainStatus === 'Verified') updates.domainVerifiedAt = new Date();
  }
  if (body.isSuspended !== undefined) {
    updates.isSuspended = Boolean(body.isSuspended);
    updates.suspendedReason = body.isSuspended
      ? String(body.suspendedReason || 'Suspended by platform administrator.').trim().slice(0, 300)
      : null;
  }
  const [updated] = await db
    .update(merchantWorkspaces)
    .set(updates)
    .where(eq(merchantWorkspaces.id, workspaceId))
    .returning();
  if (!updated) throw new Error('Merchant workspace not found.');

  const action =
    body.isSuspended !== undefined
      ? body.isSuspended
        ? 'MERCHANT_WORKSPACE_SUSPENDED'
        : 'MERCHANT_WORKSPACE_REACTIVATED'
      : 'MERCHANT_WORKSPACE_ADMIN_UPDATED';

  await db.insert(auditLogs).values({
    actorEmail,
    actorRole: 'Super Administrator',
    action,
    resourceType: 'merchant_workspace',
    resourceId: updated.workspaceCode,
    severity: body.isSuspended ? 'WARNING' : 'INFO',
    detailsJson: JSON.stringify(updates),
  });

  const eligibility = await isWhiteLabelEligible(updated.ownerEmail, Boolean(updated.whiteLabelOverride));
  return formatWorkspaceSafe(updated, eligibility);
}

export async function listMerchantAbandonedCheckouts(emailRaw: string, baseUrl: string) {
  const ws = await getOrCreateMerchantWorkspace(emailRaw);
  const rows = await db
    .select()
    .from(merchantCheckoutSessions)
    .where(
      and(
        eq(merchantCheckoutSessions.workspaceId, ws.id),
        eq(merchantCheckoutSessions.status, 'Open')
      )
    )
    .orderBy(desc(merchantCheckoutSessions.createdAt));

  const cleanBase = String(baseUrl || 'https://checkout.allienticlab.in').replace(/\/+$/, '');
  const now = Date.now();
  return rows.map((row) => {
    const createdAtMs = row.createdAt ? new Date(row.createdAt).getTime() : now;
    const ageMinutes = Math.max(0, Math.floor((now - createdAtMs) / 60000));
    const recoveryUrl = `${cleanBase}/merchant-pay/${row.sessionToken}`;
    const amountFormatted = new Intl.NumberFormat(row.currency === 'USD' ? 'en-US' : 'en-IN', {
      style: 'currency',
      currency: row.currency || 'INR',
      maximumFractionDigits: 2,
    }).format((row.amountMinor || 0) / 100);
    const digits = String(row.customerMobile || '').replace(/[^\d]/g, '');
    const waText = encodeURIComponent(
      `Hi ${row.customerName || 'there'}, your checkout for ${row.description || row.orderReference} (${amountFormatted}) is still open. Complete your payment securely here: ${recoveryUrl}`
    );
    const whatsappUrl = digits ? `https://wa.me/${digits}?text=${waText}` : null;
    return {
      id: row.id,
      sessionToken: row.sessionToken,
      orderReference: row.orderReference,
      description: row.description,
      amountMinor: row.amountMinor,
      currency: row.currency,
      amountFormatted,
      customerName: row.customerName,
      customerEmail: row.customerEmail,
      customerMobile: row.customerMobile,
      gatewayCode: row.gatewayCode,
      status: row.status,
      createdAt: row.createdAt,
      ageMinutes,
      recoveryUrl,
      whatsappUrl,
    };
  });
}

export async function resendMerchantAbandonedCheckoutReminder(
  emailRaw: string,
  sessionId: number,
  baseUrl: string
) {
  const ws = await getOrCreateMerchantWorkspace(emailRaw);
  const rows = await db
    .select()
    .from(merchantCheckoutSessions)
    .where(
      and(
        eq(merchantCheckoutSessions.id, sessionId),
        eq(merchantCheckoutSessions.workspaceId, ws.id)
      )
    )
    .limit(1);

  const session = rows[0];
  if (!session) {
    throw new Error('Checkout session not found for your workspace.');
  }
  if (session.status !== 'Open') {
    throw new Error('This checkout session is no longer open.');
  }

  const cleanBase = String(baseUrl || 'https://checkout.allienticlab.in').replace(/\/+$/, '');
  const recoveryUrl = `${cleanBase}/merchant-pay/${session.sessionToken}`;
  const amountFormatted = new Intl.NumberFormat(session.currency === 'USD' ? 'en-US' : 'en-IN', {
    style: 'currency',
    currency: session.currency || 'INR',
    maximumFractionDigits: 2,
  }).format((session.amountMinor || 0) / 100);
  const digits = String(session.customerMobile || '').replace(/[^\d]/g, '');
  const waText = encodeURIComponent(
    `Hi ${session.customerName || 'there'}, your checkout for ${session.description || session.orderReference} (${amountFormatted}) is still open. Complete your payment securely here: ${recoveryUrl}`
  );
  const whatsappUrl = digits ? `https://wa.me/${digits}?text=${waText}` : null;

  let emailSent = false;
  let emailNote = 'Copy the payment link or use WhatsApp follow-up to remind your customer.';

  try {
    const mailCfg = await NotificationService.getSavedZohoCpaasConfig();
    if (mailCfg.sendMailToken || mailCfg.smtpPassword) {
      const brandLabel = ws.brandName || ws.businessName || 'Allientic Checkout';
      const logged = await NotificationService.sendAndLog({
        eventType: 'order.created',
        recipientEmail: session.customerEmail,
        customerName: session.customerName || 'Customer',
        orderNumber: session.orderReference,
        amountFormatted,
        gatewayName: session.gatewayCode || 'Hosted Checkout',
        extraNote: `Your checkout for ${session.description || session.orderReference} with ${brandLabel} is still open. Complete your payment securely here: ${recoveryUrl}`,
      });
      emailSent = String(logged?.status || '').startsWith('Delivered');
      emailNote = emailSent
        ? `Reminder email sent to ${session.customerEmail}.`
        : 'Email could not be delivered right now. Use Copy Link or WhatsApp follow-up instead.';
    }
  } catch {
    emailNote = 'Email could not be delivered right now. Use Copy Link or WhatsApp follow-up instead.';
  }

  await db.insert(auditLogs).values({
    actorEmail: emailRaw,
    actorRole: 'Merchant Admin',
    action: 'MERCHANT_ABANDONED_CHECKOUT_REMINDER',
    resourceType: 'merchant_checkout_session',
    resourceId: String(session.id),
    severity: 'INFO',
    detailsJson: JSON.stringify({
      orderReference: session.orderReference,
      customerEmail: session.customerEmail,
      emailSent,
    }),
  });

  return {
    ok: true,
    emailSent,
    recoveryUrl,
    whatsappUrl,
    message: emailNote,
  };
}
