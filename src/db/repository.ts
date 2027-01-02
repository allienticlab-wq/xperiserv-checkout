import crypto from 'crypto';
import { hashPasswordScrypt, normalizeEnvValue } from '../services/authPassword.service.ts';
import { desc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  apiKeys,
  auditLogs,
  checkoutSessions,
  coupons,
  customers,
  notificationLogs,
  orders,
  paymentGateways,
  paymentLinks,
  payments,
  products,
  refunds,
  settlementRecords,
  systemSettings,
  users,
  webhookDeliveries,
  webhookEndpoints,
} from './schema.ts';
import { PayUIndiaAdapter } from '../services/gateways/payu.adapter.ts';
import {
  ZohoPaymentsAdapter,
  ZohoPaymentsConfig,
  normalizeZohoRegion,
} from '../services/gateways/zoho.adapter.ts';
import {
  PayGlocalAdapter,
  PayGlocalConfig,
  normalizePemString,
} from '../services/gateways/payglocal.adapter.ts';
import {
  EasebuzzIndiaAdapter,
  EasebuzzConfig,
} from '../services/gateways/easebuzz.adapter.ts';
import {
  PayPalAdapter,
  PayPalConfig,
} from '../services/gateways/paypal.adapter.ts';
import { WebhookService } from '../services/webhook.service.ts';
import {
  BREVO_API_HOST,
  BREVO_CONFIG_SETTING_KEY,
  NotificationService,
  maskBrevoApiKey,
} from '../services/notification.service.ts';
import { XPERISERV_POLICY_VERSION } from '../data/xperiservPolicies.ts';
import {
  DEFAULT_GLOBAL_CHECKOUT_BRANDING,
  DEFAULT_LINK_ZOHO_CONFIG,
  GlobalCheckoutBranding,
  PaymentLinkZohoConfig,
  normalizeGlobalCheckoutBranding,
  normalizePaymentLinkZohoConfig,
} from '../types/zohoCheckout.ts';

const LINK_ZOHO_CONFIGS_KEY = 'zoho_checkout_link_configs';
const GLOBAL_BRANDING_KEY = 'zoho_checkout_page_branding';

export async function getGlobalCheckoutBranding(): Promise<GlobalCheckoutBranding> {
  await ensureSeeded();
  const rows = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, GLOBAL_BRANDING_KEY));
  if (!rows[0]) return { ...DEFAULT_GLOBAL_CHECKOUT_BRANDING };
  try {
    return normalizeGlobalCheckoutBranding(JSON.parse(rows[0].settingValueJson));
  } catch {
    return { ...DEFAULT_GLOBAL_CHECKOUT_BRANDING };
  }
}

export async function saveGlobalCheckoutBranding(
  input: Partial<GlobalCheckoutBranding>,
  updatedBy = 'admin@allienticlab.in'
): Promise<GlobalCheckoutBranding> {
  await ensureSeeded();
  const current = await getGlobalCheckoutBranding();
  const next = normalizeGlobalCheckoutBranding({ ...current, ...input });
  const existing = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, GLOBAL_BRANDING_KEY));
  if (existing[0]) {
    await db
      .update(systemSettings)
      .set({
        settingValueJson: JSON.stringify(next),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(eq(systemSettings.id, existing[0].id));
  } else {
    await db.insert(systemSettings).values({
      settingKey: GLOBAL_BRANDING_KEY,
      settingValueJson: JSON.stringify(next),
      updatedBy,
    });
  }
  return next;
}

export async function getAllPaymentLinkZohoConfigs(): Promise<Record<string, PaymentLinkZohoConfig>> {
  await ensureSeeded();
  const rows = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, LINK_ZOHO_CONFIGS_KEY));
  if (!rows[0]) return {};
  try {
    const parsed = JSON.parse(rows[0].settingValueJson) || {};
    const out: Record<string, PaymentLinkZohoConfig> = {};
    for (const [k, v] of Object.entries(parsed)) {
      out[k] = normalizePaymentLinkZohoConfig(v as any);
    }
    return out;
  } catch {
    return {};
  }
}

export async function getPaymentLinkZohoConfig(linkId: number): Promise<PaymentLinkZohoConfig> {
  const all = await getAllPaymentLinkZohoConfigs();
  return all[String(linkId)] || { ...DEFAULT_LINK_ZOHO_CONFIG };
}

export async function savePaymentLinkZohoConfig(
  linkId: number,
  partial: Partial<PaymentLinkZohoConfig>,
  updatedBy = 'admin@allienticlab.in'
): Promise<PaymentLinkZohoConfig> {
  await ensureSeeded();
  const all = await getAllPaymentLinkZohoConfigs();
  const prev = all[String(linkId)] || { ...DEFAULT_LINK_ZOHO_CONFIG };
  const merged = normalizePaymentLinkZohoConfig({ ...prev, ...partial });
  all[String(linkId)] = merged;

  const existing = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, LINK_ZOHO_CONFIGS_KEY));
  if (existing[0]) {
    await db
      .update(systemSettings)
      .set({
        settingValueJson: JSON.stringify(all),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(eq(systemSettings.id, existing[0].id));
  } else {
    await db.insert(systemSettings).values({
      settingKey: LINK_ZOHO_CONFIGS_KEY,
      settingValueJson: JSON.stringify(all),
      updatedBy,
    });
  }
  return merged;
}

export async function incrementPaymentLinkViews(linkId: number): Promise<PaymentLinkZohoConfig> {
  const current = await getPaymentLinkZohoConfig(linkId);
  return savePaymentLinkZohoConfig(linkId, { viewsCount: (current.viewsCount || 0) + 1 }, 'system');
}

let isSchemaBootstrapped = false;
let isSeeded = false;
let isPrivateLinksSeeded = false;

const LEGACY_TEST_VALUES: Record<string, string[]> = {
  merchantGstin: ['29AABCA8921K1Z5'],
  panNumber: ['AABCA8921K'],
  cinNumber: ['U72900KA2024PTC182910'],
  stateCode: ['29 (Karnataka)'],
  registeredAddress: [
    'Allientic Tech Park, Outer Ring Road, Bellandur, Bengaluru, Karnataka - 560103, India',
  ],
  corporateOfficeAddress: ['Plot 42, Sector 6, CDA, Cuttack, Odisha - 753014, India'],
  supportPhone: ['+91 98112 00100'],
  bankName: ['HDFC Bank Ltd. — Enterprise Corporate Branch'],
  bankAccountNumber: ['50200089142310'],
  bankIfscCode: ['HDFC0001209'],
  bankUpiId: ['allientic@hdfcbank'],
  invoiceFooterNotes: [
    'Tax is payable on forward charge basis. All disputes are subject to exclusive jurisdiction of courts in Bengaluru / Cuttack.',
  ],
};

export function sanitizeLegacyMerchantTaxConfig(cfg: Record<string, any> | null | undefined) {
  const cleaned: Record<string, any> = { ...(cfg || {}) };
  for (const [key, testVals] of Object.entries(LEGACY_TEST_VALUES)) {
    const val = String(cleaned[key] || '').trim();
    if (testVals.includes(val)) {
      cleaned[key] = '';
    }
  }
  return cleaned;
}

export function resolvePayGlocalCredentials(gateway: any): PayGlocalConfig {
  let ruleObj: Record<string, any> = {};
  try {
    ruleObj = JSON.parse(gateway?.routingRuleJson || '{}') || {};
  } catch {
    ruleObj = {};
  }
  const rawPrivatePem = String(
    gateway?.encryptedSecretOrSalt || process.env.PAYGLOCAL_PRIVATE_KEY || ''
  ).replace(/^enc_aes256_/, '');
  const rawPublicPem = String(
    ruleObj.payglocalPublicKeyPem || process.env.PAYGLOCAL_PUBLIC_KEY_PEM || ''
  );

  const privateKeyId = String(
    ruleObj.privateKeyId || process.env.PAYGLOCAL_PRIVATE_KEY_ID || ''
  ).trim();
  const fallbackPubKid =
    ruleObj.publicKeyId === undefined &&
    gateway?.publicKeyOrClientId &&
    String(gateway.publicKeyOrClientId).trim() !== privateKeyId
      ? String(gateway.publicKeyOrClientId).trim()
      : '';
  const publicKeyId = String(
    ruleObj.publicKeyId ?? (fallbackPubKid || process.env.PAYGLOCAL_PUBLIC_KEY_ID || '')
  ).trim();
  const authMode: 'TOKEN' | 'API_KEY' =
    ruleObj.payglocalAuthMode === 'API_KEY' ? 'API_KEY' : 'TOKEN';
  const apiKey = String(ruleObj.payglocalApiKey || process.env.PAYGLOCAL_API_KEY || '').trim();

  return {
    environment: ((gateway?.environment as 'SANDBOX' | 'PRODUCTION') || 'PRODUCTION'),
    authMode,
    apiKey,
    merchantId: String(gateway?.merchantId || process.env.PAYGLOCAL_MERCHANT_ID || '').trim(),
    privateKeyId,
    publicKeyId,
    merchantPrivateKeyPem: normalizePemString(rawPrivatePem, 'PRIVATE'),
    payglocalPublicKeyPem: normalizePemString(rawPublicPem, 'PUBLIC'),
    webhookSecret: String(gateway?.webhookSecret || process.env.PAYGLOCAL_WEBHOOK_SECRET || '').trim(),
  };
}

export function resolvePayPalCredentials(gateway: any): PayPalConfig {
  let ruleObj: Record<string, any> = {};
  try {
    ruleObj = JSON.parse(gateway?.routingRuleJson || '{}') || {};
  } catch {
    ruleObj = {};
  }

  const rawSecret = String(
    gateway?.encryptedSecretOrSalt || process.env.PAYPAL_CLIENT_SECRET || ''
  )
    .replace(/^enc_aes256_/, '')
    .replace(/[\r\n\t]/g, '')
    .trim();

  const clientId = String(
    gateway?.publicKeyOrClientId || process.env.PAYPAL_CLIENT_ID || ''
  )
    .replace(/[\r\n\t]/g, '')
    .trim();

  const merchantId = String(
    gateway?.merchantId || process.env.PAYPAL_MERCHANT_ID || ''
  )
    .replace(/[\r\n\t]/g, '')
    .trim();

  const webhookId = String(
    gateway?.webhookSecret || process.env.PAYPAL_WEBHOOK_ID || ''
  )
    .replace(/[\r\n\t]/g, '')
    .trim();

  const parsedRate = Number(ruleObj.paypalInrToUsdRate || 85);
  const inrToUsdRate = Number.isFinite(parsedRate) && parsedRate > 1 ? parsedRate : 85;

  return {
    environment:
      String(gateway?.environment || process.env.PAYPAL_ENVIRONMENT || 'PRODUCTION').toUpperCase() ===
      'SANDBOX'
        ? 'SANDBOX'
        : 'PRODUCTION',
    clientId,
    clientSecret: rawSecret,
    merchantId,
    webhookId,
    inrToUsdRate,
  };
}

export function resolveZohoCredentials(gateway: any): ZohoPaymentsConfig {
  let ruleObj: Record<string, any> = {};
  try {
    ruleObj = JSON.parse(gateway?.routingRuleJson || '{}') || {};
  } catch {
    ruleObj = {};
  }
  const rawSecret = String(
    gateway?.encryptedSecretOrSalt ||
      process.env.ZOHO_OAUTH_CLIENT_SECRET ||
      process.env.ZOHO_PAYMENTS_CLIENT_SECRET ||
      ''
  )
    .replace(/^enc_aes256_/, '')
    .trim();

  return {
    environment: ((gateway?.environment as 'SANDBOX' | 'PRODUCTION') || 'PRODUCTION'),
    region: normalizeZohoRegion(
      ruleObj.zohoRegion || process.env.ZOHO_PAYMENTS_REGION || 'IN'
    ),
    accountId: String(
      gateway?.merchantId ||
        process.env.ZOHO_ACCOUNT_ID ||
        process.env.ZOHO_PAYMENTS_ACCOUNT_ID ||
        ''
    ).trim(),
    clientId: String(
      gateway?.publicKeyOrClientId ||
        process.env.ZOHO_OAUTH_CLIENT_ID ||
        process.env.ZOHO_PAYMENTS_CLIENT_ID ||
        ''
    ).trim(),
    clientSecret: rawSecret,
    refreshToken: String(
      ruleObj.refreshToken || process.env.ZOHO_OAUTH_REFRESH_TOKEN || ''
    ).trim(),
    webhookSecret: String(
      gateway?.webhookSecret ||
        process.env.ZOHO_WEBHOOK_SECRET ||
        process.env.ZOHO_PAYMENTS_WEBHOOK_SECRET ||
        ''
    ).trim(),
  };
}

export function resolvePayUCredentials(gateway: any): {
  environment: 'SANDBOX' | 'PRODUCTION';
  merchantKey: string;
  merchantSalt: string;
} {
  const rawMid = String(gateway?.merchantId || '')
    .replace(/['"\r\n\t|]/g, '')
    .trim();
  const rawKey = String(gateway?.publicKeyOrClientId || process.env.PAYU_MERCHANT_KEY || '')
    .replace(/['"\r\n\t|]/g, '')
    .trim();
  const rawSalt = String(gateway?.encryptedSecretOrSalt || process.env.PAYU_MERCHANT_SALT || '')
    .replace(/^enc_aes256_/, '')
    .replace(/['"\r\n\t|]/g, '')
    .trim();
  const rawWebhook = String(gateway?.webhookSecret || '')
    .replace(/['"\r\n\t|]/g, '')
    .trim();

  let merchantKey = rawKey || rawMid;
  let merchantSalt = rawSalt || rawWebhook;

  // Smart auto-detection: if user pasted 6-char Key in Merchant ID and 32/64-char Salt in Merchant Key
  if (!rawSalt && rawKey.length >= 24 && rawMid.length >= 4 && rawMid.length <= 12) {
    merchantKey = rawMid;
    merchantSalt = rawKey;
  }

  return {
    environment: ((gateway?.environment as 'SANDBOX' | 'PRODUCTION') || 'PRODUCTION'),
    merchantKey,
    merchantSalt,
  };
}

export function resolveEasebuzzCredentials(gateway: any): EasebuzzConfig {
  const rawMid = String(gateway?.merchantId || process.env.EASEBUZZ_SUB_MERCHANT_ID || '')
    .replace(/['"\r\n\t|]/g, '')
    .trim();
  const rawKey = String(
    gateway?.publicKeyOrClientId || process.env.EASEBUZZ_MERCHANT_KEY || ''
  )
    .replace(/['"\r\n\t|]/g, '')
    .trim();
  const rawSalt = String(
    gateway?.encryptedSecretOrSalt || process.env.EASEBUZZ_MERCHANT_SALT || ''
  )
    .replace(/^enc_aes256_/, '')
    .replace(/['"\r\n\t|]/g, '')
    .trim();
  const rawWebhook = String(gateway?.webhookSecret || '')
    .replace(/['"\r\n\t|]/g, '')
    .trim();

  let merchantKey = rawKey || rawMid;
  let merchantSalt = rawSalt || rawWebhook;

  // Smart auto-detection: if user pasted Key into Merchant ID and Salt into Merchant Key
  if (!rawSalt && rawKey.length >= 8 && rawMid.length >= 6 && rawMid !== rawKey) {
    merchantKey = rawMid;
    merchantSalt = rawKey;
  }

  return {
    environment: ((gateway?.environment as 'SANDBOX' | 'PRODUCTION') || 'PRODUCTION'),
    merchantKey,
    merchantSalt,
    subMerchantId: rawMid && rawMid !== merchantKey ? rawMid : undefined,
  };
}

export async function ensureSchemaBootstrap() {
  if (isSchemaBootstrapped) return;
  isSchemaBootstrapped = true;
  try {
    await db.execute(
      sql`CREATE TABLE IF NOT EXISTS zoho_mandates (id SERIAL PRIMARY KEY, mandate_ref TEXT NOT NULL UNIQUE, zoho_mandate_id TEXT, zoho_customer_id TEXT, zoho_session_id TEXT, order_id INTEGER REFERENCES orders(id), customer_name TEXT NOT NULL, customer_email TEXT NOT NULL, customer_mobile TEXT NOT NULL, description TEXT NOT NULL, currency TEXT NOT NULL DEFAULT 'INR', auth_amount_paise INTEGER NOT NULL DEFAULT 100, max_amount_paise INTEGER NOT NULL, total_collected_paise INTEGER NOT NULL DEFAULT 0, execution_count INTEGER NOT NULL DEFAULT 0, frequency TEXT NOT NULL DEFAULT 'monthly', debit_day INTEGER, debit_rule TEXT DEFAULT 'on', start_date TEXT NOT NULL, end_date TEXT NOT NULL, payment_method TEXT NOT NULL DEFAULT 'upi', status TEXT NOT NULL DEFAULT 'PendingAuthorization', enrollment_url TEXT, last_notification_id TEXT, last_notification_status TEXT, last_notified_at TIMESTAMP, last_executed_at TIMESTAMP, last_execution_date TEXT, environment TEXT NOT NULL DEFAULT 'PRODUCTION', raw_response_json TEXT, notes TEXT, created_by TEXT, created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())`
    );
    await db.execute(
      sql`CREATE TABLE IF NOT EXISTS zoho_mandate_events (id SERIAL PRIMARY KEY, mandate_id INTEGER NOT NULL REFERENCES zoho_mandates(id) ON DELETE CASCADE, event_type TEXT NOT NULL, amount_paise INTEGER, external_id TEXT, status TEXT NOT NULL, message TEXT NOT NULL, payload_json TEXT, actor_email TEXT, created_at TIMESTAMP DEFAULT NOW())`
    );
  } catch {
    // Will retry below if base tables are missing
  }

  try {
    // Fast read-only check: if schema is already provisioned (e.g. Cloud SQL or migrated DB), skip DDL completely
    await db.execute(sql`SELECT id, is_private, shipping_charges_paise FROM products LIMIT 1`);
    await db.execute(sql`SELECT id, link_token, expires_at FROM payment_links LIMIT 1`);
    await db.execute(sql`SELECT id, is_private_link_order, payment_link_token FROM orders LIMIT 1`);
    await db.execute(sql`SELECT id, mandate_ref FROM zoho_mandates LIMIT 1`);
    await db.execute(sql`SELECT id, slug FROM saas_plans LIMIT 1`);
    await db.execute(sql`SELECT id, subscription_code FROM saas_subscriptions LIMIT 1`);
    await db.execute(sql`SELECT id, service_code FROM saas_service_deliveries LIMIT 1`);
    return;
  } catch {
    // Fallback for uninitialized self-hosted Docker/Easypanel PostgreSQL instances
    const statements = [
      sql`CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY, uid TEXT NOT NULL UNIQUE, email TEXT NOT NULL, name TEXT DEFAULT 'Allientic Administrator', role TEXT NOT NULL DEFAULT 'Super Administrator', permissions TEXT NOT NULL DEFAULT '["*"]', mfa_enabled BOOLEAN NOT NULL DEFAULT true, mfa_secret TEXT, status TEXT NOT NULL DEFAULT 'Active', last_login_at TIMESTAMP DEFAULT NOW(), created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS customers (id SERIAL PRIMARY KEY, customer_code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, email TEXT NOT NULL, mobile TEXT NOT NULL, company_name TEXT, gstin TEXT, billing_address TEXT, shipping_address TEXT, total_orders INTEGER NOT NULL DEFAULT 0, total_spent_paise INTEGER NOT NULL DEFAULT 0, notes TEXT, created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS products (id SERIAL PRIMARY KEY, sku TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Enterprise Software', unit_price_paise INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'INR', tax_rate_percent INTEGER NOT NULL DEFAULT 18, hsn_sac_code TEXT DEFAULT '998314', is_private BOOLEAN NOT NULL DEFAULT false, stock_quantity INTEGER NOT NULL DEFAULT 50, shipping_charges_paise INTEGER NOT NULL DEFAULT 0, image_url TEXT, allow_quantity_selection BOOLEAN NOT NULL DEFAULT true, max_quantity_per_order INTEGER NOT NULL DEFAULT 10, active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS payment_links (id SERIAL PRIMARY KEY, link_token TEXT NOT NULL UNIQUE, token_hash TEXT NOT NULL UNIQUE, product_id INTEGER NOT NULL REFERENCES products(id), title TEXT NOT NULL, allow_quantity BOOLEAN NOT NULL DEFAULT true, max_purchases INTEGER NOT NULL DEFAULT 1, purchases_count INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'Active', expires_at TIMESTAMP NOT NULL, created_by TEXT DEFAULT 'swayamsiddhantn@gmail.com', notes TEXT, created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS coupons (id SERIAL PRIMARY KEY, code TEXT NOT NULL UNIQUE, description TEXT, discount_type TEXT NOT NULL DEFAULT 'PERCENTAGE', discount_value INTEGER NOT NULL, max_discount_paise INTEGER, min_order_paise INTEGER NOT NULL DEFAULT 0, usage_limit INTEGER NOT NULL DEFAULT 100, used_count INTEGER NOT NULL DEFAULT 0, active BOOLEAN NOT NULL DEFAULT true, expires_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS orders (id SERIAL PRIMARY KEY, order_number TEXT NOT NULL UNIQUE, custom_reference TEXT, customer_id INTEGER REFERENCES customers(id), customer_name TEXT NOT NULL, customer_email TEXT NOT NULL, customer_mobile TEXT NOT NULL, billing_address TEXT, shipping_address TEXT, items_json TEXT NOT NULL, subtotal_paise INTEGER NOT NULL, tax_amount_paise INTEGER NOT NULL, shipping_charges_paise INTEGER NOT NULL DEFAULT 0, discount_amount_paise INTEGER NOT NULL DEFAULT 0, coupon_code TEXT, total_amount_paise INTEGER NOT NULL, refunded_amount_paise INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'INR', order_status TEXT NOT NULL DEFAULT 'Created', payment_status TEXT NOT NULL DEFAULT 'Unpaid', fulfillment_status TEXT NOT NULL DEFAULT 'Unfulfilled', is_private_link_order BOOLEAN NOT NULL DEFAULT false, payment_link_id INTEGER, payment_link_token TEXT, accepted_policy_version TEXT DEFAULT 'AGIS-POL-2026.12-V3.0', accepted_policy_timestamp TIMESTAMP DEFAULT NOW(), shipping_tracking_number TEXT, estimated_delivery_date TEXT, invoice_number TEXT, internal_notes TEXT, timeline_json TEXT NOT NULL DEFAULT '[]', created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS checkout_sessions (id SERIAL PRIMARY KEY, session_token TEXT NOT NULL UNIQUE, order_id INTEGER NOT NULL REFERENCES orders(id), amount_paise INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'INR', status TEXT NOT NULL DEFAULT 'Open', selected_gateway TEXT, allowed_methods_json TEXT NOT NULL DEFAULT '["UPI","CARD","NETBANKING","WALLET"]', custom_fields_json TEXT DEFAULT '{}', coupon_code TEXT, idempotency_key TEXT UNIQUE, return_url TEXT, cancel_url TEXT, expires_at TIMESTAMP NOT NULL, completed_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS payment_gateways (id SERIAL PRIMARY KEY, code TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, enabled BOOLEAN NOT NULL DEFAULT true, is_default BOOLEAN NOT NULL DEFAULT false, environment TEXT NOT NULL DEFAULT 'SANDBOX', merchant_id TEXT, public_key_or_client_id TEXT, encrypted_secret_or_salt TEXT, webhook_secret TEXT, supported_currencies TEXT NOT NULL DEFAULT 'INR,USD', supported_methods TEXT NOT NULL DEFAULT 'UPI,CARD,NETBANKING,WALLET', min_transaction_paise INTEGER NOT NULL DEFAULT 100, max_transaction_paise INTEGER NOT NULL DEFAULT 50000000, routing_priority INTEGER NOT NULL DEFAULT 1, routing_rule_json TEXT DEFAULT '{"manualSelectionAllowed":true,"preferUpiUnderPaise":10000000}', health_status TEXT NOT NULL DEFAULT 'Operational', last_health_check_at TIMESTAMP DEFAULT NOW(), last_error_message TEXT, success_rate_percent INTEGER NOT NULL DEFAULT 99, updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS payments (id SERIAL PRIMARY KEY, transaction_id TEXT NOT NULL UNIQUE, order_id INTEGER NOT NULL REFERENCES orders(id), checkout_session_id INTEGER REFERENCES checkout_sessions(id), customer_id INTEGER REFERENCES customers(id), gateway_code TEXT NOT NULL, gateway_transaction_id TEXT, gateway_reference_id TEXT, payment_method TEXT NOT NULL, payment_instrument_detail TEXT, amount_paise INTEGER NOT NULL, refunded_amount_paise INTEGER NOT NULL DEFAULT 0, gateway_fee_paise INTEGER, tax_on_fee_paise INTEGER, net_settlement_paise INTEGER, currency TEXT NOT NULL DEFAULT 'INR', status TEXT NOT NULL DEFAULT 'Pending', signature_verified BOOLEAN NOT NULL DEFAULT false, request_hash TEXT, response_hash TEXT, error_code TEXT, error_message TEXT, idempotency_key TEXT UNIQUE, settlement_reference TEXT, settlement_status TEXT NOT NULL DEFAULT 'Unsettled', settled_at TIMESTAMP, raw_gateway_log_json TEXT, created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS refunds (id SERIAL PRIMARY KEY, refund_reference_id TEXT NOT NULL UNIQUE, payment_id INTEGER NOT NULL REFERENCES payments(id), order_id INTEGER NOT NULL REFERENCES orders(id), customer_id INTEGER REFERENCES customers(id), gateway_code TEXT NOT NULL, gateway_refund_id TEXT, amount_paise INTEGER NOT NULL, refund_type TEXT NOT NULL, reason TEXT NOT NULL, approval_status TEXT NOT NULL DEFAULT 'Approved', gateway_status TEXT NOT NULL DEFAULT 'Processed', requested_by TEXT NOT NULL, approved_by TEXT, notes TEXT, audit_log_json TEXT NOT NULL DEFAULT '[]', created_at TIMESTAMP DEFAULT NOW(), processed_at TIMESTAMP)`,
      sql`CREATE TABLE IF NOT EXISTS api_keys (id SERIAL PRIMARY KEY, name TEXT NOT NULL, environment TEXT NOT NULL DEFAULT 'SANDBOX', key_prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, secret_mask TEXT NOT NULL, scopes TEXT NOT NULL DEFAULT 'orders:read,orders:write,checkout:write,payments:read,refunds:write,webhooks:manage', rate_limit_per_minute INTEGER NOT NULL DEFAULT 120, requests_count INTEGER NOT NULL DEFAULT 0, last_used_at TIMESTAMP, status TEXT NOT NULL DEFAULT 'Active', created_by TEXT, created_at TIMESTAMP DEFAULT NOW(), revoked_at TIMESTAMP)`,
      sql`CREATE TABLE IF NOT EXISTS webhook_endpoints (id SERIAL PRIMARY KEY, url TEXT NOT NULL, description TEXT, secret TEXT NOT NULL, events TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT true, failure_count INTEGER NOT NULL DEFAULT 0, last_triggered_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS webhook_deliveries (id SERIAL PRIMARY KEY, delivery_id TEXT NOT NULL UNIQUE, endpoint_id INTEGER REFERENCES webhook_endpoints(id), event_type TEXT NOT NULL, payload_json TEXT NOT NULL, signature_header TEXT NOT NULL, http_status INTEGER, response_body TEXT, attempt_count INTEGER NOT NULL DEFAULT 1, max_attempts INTEGER NOT NULL DEFAULT 5, status TEXT NOT NULL DEFAULT 'Delivered', latency_ms INTEGER, next_retry_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS settlement_records (id SERIAL PRIMARY KEY, batch_reference TEXT NOT NULL, gateway_code TEXT NOT NULL, transaction_id TEXT NOT NULL, gateway_transaction_id TEXT, gross_amount_paise INTEGER NOT NULL, mdr_fee_paise INTEGER NOT NULL DEFAULT 0, gst_on_fee_paise INTEGER NOT NULL DEFAULT 0, net_settlement_paise INTEGER NOT NULL, reconciliation_status TEXT NOT NULL DEFAULT 'Matched', discrepancy_paise INTEGER NOT NULL DEFAULT 0, settled_date TEXT NOT NULL, notes TEXT, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS notification_logs (id SERIAL PRIMARY KEY, event_type TEXT NOT NULL, recipient_email TEXT NOT NULL, subject TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Sent', smtp_host TEXT DEFAULT 'mail.allienticlab.in', template_name TEXT NOT NULL, preview_html TEXT, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS audit_logs (id SERIAL PRIMARY KEY, actor_email TEXT NOT NULL, actor_role TEXT NOT NULL, action TEXT NOT NULL, resource_type TEXT NOT NULL, resource_id TEXT, ip_address TEXT DEFAULT '10.24.0.1', severity TEXT NOT NULL DEFAULT 'INFO', details_json TEXT, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS system_settings (id SERIAL PRIMARY KEY, setting_key TEXT NOT NULL UNIQUE, setting_value_json TEXT NOT NULL, updated_by TEXT, updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS saas_plans (id SERIAL PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, tagline TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'SaaS Platform', monthly_price_paise INTEGER NOT NULL, yearly_price_paise INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'INR', tax_rate_percent INTEGER NOT NULL DEFAULT 18, seat_limit INTEGER NOT NULL DEFAULT 5, usage_quota_label TEXT NOT NULL DEFAULT '100k API requests / mo', features_json TEXT NOT NULL DEFAULT '[]', services_included_json TEXT NOT NULL DEFAULT '[]', is_featured BOOLEAN NOT NULL DEFAULT false, badge_label TEXT, active BOOLEAN NOT NULL DEFAULT true, sort_order INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS saas_subscriptions (id SERIAL PRIMARY KEY, subscription_code TEXT NOT NULL UNIQUE, plan_id INTEGER NOT NULL REFERENCES saas_plans(id), plan_slug TEXT NOT NULL, plan_name TEXT NOT NULL, billing_cycle TEXT NOT NULL DEFAULT 'MONTHLY', subscriber_name TEXT NOT NULL, subscriber_email TEXT NOT NULL, subscriber_mobile TEXT NOT NULL, company_name TEXT, gstin TEXT, amount_paise INTEGER NOT NULL, tax_amount_paise INTEGER NOT NULL, total_amount_paise INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'INR', status TEXT NOT NULL DEFAULT 'PendingPayment', payment_gateway TEXT, order_id INTEGER REFERENCES orders(id), order_number TEXT, checkout_session_token TEXT, seat_limit INTEGER NOT NULL DEFAULT 5, seats_used INTEGER NOT NULL DEFAULT 1, current_period_start TIMESTAMP, current_period_end TIMESTAMP, next_billing_date TIMESTAMP, auto_renew BOOLEAN NOT NULL DEFAULT true, notes TEXT, created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS saas_service_deliveries (id SERIAL PRIMARY KEY, service_code TEXT NOT NULL UNIQUE, subscription_id INTEGER REFERENCES saas_subscriptions(id), customer_name TEXT NOT NULL, customer_email TEXT NOT NULL, company_name TEXT, service_name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Cloud Setup', status TEXT NOT NULL DEFAULT 'Queued', access_endpoint TEXT, assigned_to TEXT, sla_tier TEXT NOT NULL DEFAULT 'Standard', notes TEXT, provisioned_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())`,
    ];
    for (const stmt of statements) {
      try {
        await db.execute(stmt);
      } catch {
        // Ignore individual statement errors
      }
    }
  }
}

export async function purgeAllTestData() {
  await ensureSchemaBootstrap();
  await db.execute(sql`
    DELETE FROM refunds;
    DELETE FROM payments;
    DELETE FROM checkout_sessions;
    DELETE FROM zoho_mandate_events;
    DELETE FROM zoho_mandates;
    DELETE FROM orders;
    DELETE FROM payment_links;
    DELETE FROM products;
    DELETE FROM customers;
    DELETE FROM coupons;
    DELETE FROM settlement_records;
    DELETE FROM webhook_deliveries;
    DELETE FROM webhook_endpoints;
    DELETE FROM notification_logs;
    DELETE FROM audit_logs;
    DELETE FROM api_keys;
    DELETE FROM users WHERE uid IN ('sys_finance_02', 'sys_ops_03', 'sys_support_04', 'sys_analyst_05');
  `);
}

export async function ensurePrivateProductsSeeded() {
  await ensureSchemaBootstrap();
  isPrivateLinksSeeded = true;
}

export async function ensureSeeded() {
  await ensureSchemaBootstrap();
  if (isSeeded) return;
  try {
    // Automatically purge any legacy seeded test records if present on first production boot
    const legacySeedCheck = await db
      .select()
      .from(products)
      .where(eq(products.sku, 'ALT-CLD-ENT-01'));
    const legacyPrivCheck = await db
      .select()
      .from(products)
      .where(eq(products.sku, 'ALT-PRV-GOV-01'));
    const legacyOrderCheck = await db
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, 'ALT-ORD-2026-1001'));
    if (legacySeedCheck.length > 0 || legacyPrivCheck.length > 0 || legacyOrderCheck.length > 0) {
      await purgeAllTestData();
    }

    // Sanitize any persisted legacy screenshot dummy tax values while preserving user-entered business info
    try {
      const taxRows = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.settingKey, 'merchant_tax_config'));
      if (taxRows[0]) {
        const parsedTax = JSON.parse(taxRows[0].settingValueJson || '{}');
        const cleanedTax = sanitizeLegacyMerchantTaxConfig(parsedTax);
        if (JSON.stringify(parsedTax) !== JSON.stringify(cleanedTax)) {
          await db
            .update(systemSettings)
            .set({ settingValueJson: JSON.stringify(cleanedTax), updatedAt: new Date() })
            .where(eq(systemSettings.id, taxRows[0].id));
        }
      }
    } catch {
      // ignore optional cleanup error
    }

    // 1. Ensure Production Payment Gateways (PayU India, Zoho Payments & PayPal)
    await db
      .insert(paymentGateways)
      .values([
        {
          code: 'PAYU',
          displayName: 'PayU India Merchant Gateway',
          enabled: true,
          isDefault: true,
          environment: process.env.PAYU_ENVIRONMENT || 'PRODUCTION',
          merchantId: process.env.PAYU_MERCHANT_ID || '',
          publicKeyOrClientId: process.env.PAYU_MERCHANT_KEY || '',
          encryptedSecretOrSalt: process.env.PAYU_MERCHANT_SALT || '',
          webhookSecret: process.env.PAYU_WEBHOOK_SECRET || '',
          supportedCurrencies: 'INR',
          supportedMethods: 'UPI,CARD,NETBANKING,WALLET',
          minTransactionPaise: 100,
          maxTransactionPaise: 50000000,
          routingPriority: 1,
          routingRuleJson: JSON.stringify({
            manualSelectionAllowed: true,
            preferUpiUnderPaise: 10000000,
            autoFailoverToSecondary: true,
            notes: 'Official PayU India Production Gateway',
          }),
          healthStatus: 'Operational',
          successRatePercent: 100,
        },
        {
          code: 'ZOHO_PAYMENTS',
          displayName: 'Zoho Payments India (Domestic INR Only)',
          enabled: true,
          isDefault: false,
          environment: process.env.ZOHO_PAYMENTS_ENVIRONMENT || 'PRODUCTION',
          merchantId: process.env.ZOHO_ACCOUNT_ID || '',
          publicKeyOrClientId: process.env.ZOHO_OAUTH_CLIENT_ID || '',
          encryptedSecretOrSalt: process.env.ZOHO_OAUTH_CLIENT_SECRET || '',
          webhookSecret: process.env.ZOHO_WEBHOOK_SECRET || '',
          supportedCurrencies: 'INR',
          supportedMethods: 'UPI,CARD,NETBANKING',
          minTransactionPaise: 100,
          maxTransactionPaise: 25000000,
          routingPriority: 2,
          routingRuleJson: JSON.stringify({
            manualSelectionAllowed: true,
            b2bInvoicePreferred: true,
            walletsSupported: false,
            domesticOnly: true,
            countryRestriction: 'IN',
            zohoRegion: 'IN',
            refreshToken: process.env.ZOHO_OAUTH_REFRESH_TOKEN || '',
            notes: 'Official Zoho Payments Domestic India Only (INR · UPI, Cards, NetBanking)',
          }),
          healthStatus: 'Operational',
          successRatePercent: 100,
        },
        {
          code: 'PAYPAL',
          displayName: 'PayPal Checkout (Global & India)',
          enabled: true,
          isDefault: false,
          environment: process.env.PAYPAL_ENVIRONMENT || 'PRODUCTION',
          merchantId: process.env.PAYPAL_MERCHANT_ID || '',
          publicKeyOrClientId: process.env.PAYPAL_CLIENT_ID || '',
          encryptedSecretOrSalt: process.env.PAYPAL_CLIENT_SECRET || '',
          webhookSecret: process.env.PAYPAL_WEBHOOK_ID || '',
          supportedCurrencies: 'USD,EUR,GBP,INR',
          supportedMethods: 'PAYPAL_WALLET,CARD,PAYLATER',
          minTransactionPaise: 100,
          maxTransactionPaise: 100000000,
          routingPriority: 3,
          routingRuleJson: JSON.stringify({
            manualSelectionAllowed: true,
            internationalPreferred: true,
            notes: 'Official PayPal Orders v2 REST API Gateway',
          }),
          healthStatus: 'Operational',
          successRatePercent: 100,
        },
        {
          code: 'PAYGLOCAL',
          displayName: 'PayGlocal (Cross-Border & Domestic India)',
          enabled: true,
          isDefault: false,
          environment: process.env.PAYGLOCAL_ENVIRONMENT || 'PRODUCTION',
          merchantId: process.env.PAYGLOCAL_MERCHANT_ID || '',
          publicKeyOrClientId: process.env.PAYGLOCAL_PUBLIC_KEY_ID || '',
          encryptedSecretOrSalt: process.env.PAYGLOCAL_PRIVATE_KEY || '',
          webhookSecret: process.env.PAYGLOCAL_WEBHOOK_SECRET || '',
          supportedCurrencies: 'INR,USD,EUR,GBP,AED,SGD,AUD,CAD',
          supportedMethods: 'INTERNATIONAL_CARD,DOMESTIC_CARD,UPI,NETBANKING,GLOBAL_ALT_METHODS',
          minTransactionPaise: 100,
          maxTransactionPaise: 100000000,
          routingPriority: 4,
          routingRuleJson: JSON.stringify({
            manualSelectionAllowed: true,
            crossBorderPreferred: true,
            pricingUrl: 'https://payglocal.in/pricing',
            notes: 'Official PayGlocal JWE/JWS Cross-Border & Domestic Payment Gateway',
          }),
          healthStatus: 'Operational',
          successRatePercent: 100,
        },
        {
          code: 'EASEBUZZ',
          displayName: 'Easebuzz India PG (Domestic INR Only)',
          enabled: true,
          isDefault: false,
          environment: process.env.EASEBUZZ_ENVIRONMENT || 'PRODUCTION',
          merchantId: process.env.EASEBUZZ_SUB_MERCHANT_ID || '',
          publicKeyOrClientId: process.env.EASEBUZZ_MERCHANT_KEY || '',
          encryptedSecretOrSalt: process.env.EASEBUZZ_MERCHANT_SALT || '',
          webhookSecret: process.env.EASEBUZZ_WEBHOOK_SECRET || '',
          supportedCurrencies: 'INR',
          supportedMethods: 'UPI,CARD,NETBANKING,WALLET',
          minTransactionPaise: 100,
          maxTransactionPaise: 50000000,
          routingPriority: 5,
          routingRuleJson: JSON.stringify({
            manualSelectionAllowed: true,
            domesticOnly: true,
            countryRestriction: 'IN',
            notes: 'Official Easebuzz India PG Pay Initiate Link API (Domestic INR · UPI, Cards, NetBanking, Wallets)',
          }),
          healthStatus: 'Operational',
          successRatePercent: 100,
        },
      ])
      .onConflictDoNothing();

    // Remove PhonePe gateway if previously seeded
    await db.delete(paymentGateways).where(eq(paymentGateways.code, 'PHONEPE'));

    // Clean up any legacy seeded placeholder or E2E dummy credentials while preserving real merchant keys
    const LEGACY_DUMMY_MIDS = new Set([
      'MERCH_PAYU_LIVE',
      'PAYU-MID-948210',
      'MERCH_ZOHO_PAYMENTS_LIVE',
      'ZOHO-ACCT-60029184',
      'MERCH_PAYPAL_LIVE',
      'PAYPAL-MERCH-XPERISERV',
      'MERCH_PAYGLOCAL_LIVE',
      'PAYGLOCAL-MID-XPERISERV',
    ]);
    const LEGACY_DUMMY_KEYS = new Set([
      'PUB_PAYU_KEY',
      'PAYU_LIVE_KEY',
      'gtKFFx',
      'PUB_ZOHO_PAYMENTS_KEY',
      'zoho_xperiserv_client_id',
      '1000.ALLIENTIC8921X',
      'PUB_PAYPAL_KEY',
      'paypal_xperiserv_client_id',
      'PUB_PAYGLOCAL_KEY',
      'payglocal_xperiserv_public_key_id',
    ]);
    const LEGACY_DUMMY_SECRETS = new Set([
      'SEC_PAYU_SALT',
      'PAYU_LIVE_SALT',
      '4R38IvwiV57FwVpsgOvTXBdLE4tHUXFW',
      'SEC_ZOHO_PAYMENTS_SALT',
      'ZOHO_CLIENT_SECRET_PROD',
      'SEC_PAYPAL_SALT',
      'PAYPAL_CLIENT_SECRET_PROD',
      'SEC_PAYGLOCAL_SALT',
      'PAYGLOCAL_PRIVATE_KEY_PROD',
    ]);
    const existingGws = await db.select().from(paymentGateways);
    for (const gw of existingGws) {
      const cleanMid = (gw.merchantId || '').trim();
      const cleanKey = (gw.publicKeyOrClientId || '').trim();
      const cleanSec = (gw.encryptedSecretOrSalt || '').replace(/^enc_aes256_/, '').trim();
      const updates: Record<string, any> = {};
      if (LEGACY_DUMMY_MIDS.has(cleanMid)) updates.merchantId = '';
      if (LEGACY_DUMMY_KEYS.has(cleanKey)) updates.publicKeyOrClientId = '';
      if (LEGACY_DUMMY_SECRETS.has(cleanSec)) updates.encryptedSecretOrSalt = '';
      if (gw.code === 'ZOHO_PAYMENTS' && gw.supportedCurrencies !== 'INR') {
        updates.supportedCurrencies = 'INR';
        updates.displayName = 'Zoho Payments India (Domestic INR Only)';
      }
      if (gw.code === 'EASEBUZZ' && gw.supportedCurrencies !== 'INR') {
        updates.supportedCurrencies = 'INR';
        updates.displayName = 'Easebuzz India PG (Domestic INR Only)';
      }
      if (Object.keys(updates).length > 0) {
        await db
          .update(paymentGateways)
          .set(updates)
          .where(eq(paymentGateways.code, gw.code));
      }
    }

    // 2. Ensure Super Administrator Account
    const adminEmail = normalizeEnvValue(process.env.ADMIN_USER_ID).toLowerCase() || 'admin@allienticlab.in';
    await db
      .insert(users)
      .values([
        {
          uid: 'sys_superadmin_01',
          email: adminEmail,
          name: 'Allientic Super Administrator',
          role: 'Super Administrator',
          permissions: JSON.stringify(['*']),
          mfaEnabled: true,
          status: 'Active',
        },
      ])
      .onConflictDoNothing();

    // 3. Ensure Production System Settings (never auto-seed a hardcoded admin password; allow first-time claim unless ADMIN_PASSWORD env is set)
    const envAdminPassword = normalizeEnvValue(process.env.ADMIN_PASSWORD);
    const envAdminPasswordHash = envAdminPassword ? hashPasswordScrypt(envAdminPassword) : null;

    // Remove any legacy Mailgun settings row from PostgreSQL
    try {
      await db
        .delete(systemSettings)
        .where(eq(systemSettings.settingKey, 'mailgun_smtp_config'));
      await db
        .delete(systemSettings)
        .where(eq(systemSettings.settingKey, 'zoho_cpaas_mail_config'));
      const platRows = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.settingKey, 'platform_config'));
      if (platRows[0]) {
        const parsedPlat = JSON.parse(platRows[0].settingValueJson || '{}');
        const hostLower = String(parsedPlat.smtpHost || '').toLowerCase();
        const provLower = String(parsedPlat.smtpProvider || '').toLowerCase();
        if (
          parsedPlat.smtpProvider === 'Mailgun SMTP' ||
          parsedPlat.mailgunDomain ||
          hostLower.includes('mailgun') ||
          hostLower.includes('zeptomail') ||
          hostLower.includes('cpaas.zoho') ||
          hostLower.includes('brevo') ||
          provLower.includes('zoho cpaas') ||
          provLower.includes('zeptomail') ||
          provLower.includes('brevo')
        ) {
          delete parsedPlat.mailgunDomain;
          parsedPlat.smtpProvider = 'Allientic Mail Service';
          parsedPlat.smtpHost = BREVO_API_HOST;
          parsedPlat.smtpPort = 443;
          parsedPlat.smtpUser = 'mail-service';
          parsedPlat.smtpFrom = 'Allientic Checkout <support@allienticlab.in>';
          await db
            .update(systemSettings)
            .set({ settingValueJson: JSON.stringify(parsedPlat), updatedAt: new Date() })
            .where(eq(systemSettings.id, platRows[0].id));
        }
      }
    } catch {
      // ignore optional cleanup
    }

    await db
      .insert(systemSettings)
      .values([
        {
          settingKey: 'platform_config',
          settingValueJson: JSON.stringify({
            productName: 'Allientic Checkout',
            companyName: 'Allientic Global Internet Services',
            primaryDomain: 'https://checkout.allienticlab.in',
            adminPortalUrl: 'https://checkout.allienticlab.in/admin',
            checkoutBaseUrl: 'https://checkout.allienticlab.in/checkout',
            apiBaseUrl: 'https://checkout.allienticlab.in/api/v1',
            webhookBaseUrl: 'https://checkout.allienticlab.in/api/v1/webhooks',
            brandPrimaryColor: '#10b981',
            brandAccentColor: '#059669',
            checkoutExpiryMinutes: 30,
            enforceHmacSignatures: true,
            enforceAdminMfa: true,
            passwordHashAlgorithm: 'Argon2id / SHA-256 Salted',
            smtpProvider: 'Allientic Mail Service',
            smtpHost: BREVO_API_HOST,
            smtpPort: 443,
            smtpUser: 'mail-service',
            smtpFrom:
              process.env.MAIL_FROM_EMAIL ||
              process.env.BREVO_FROM_EMAIL ||
              'Allientic Checkout <support@allienticlab.in>',
            automatedDailyBackups: true,
          }),
          updatedBy: adminEmail,
        },
        ...(envAdminPasswordHash
          ? [
              {
                settingKey: 'admin_auth_credentials',
                settingValueJson: JSON.stringify({
                  adminUserId: adminEmail,
                  alternateUserId: 'swayamsiddhantn@gmail.com',
                  passwordHash: envAdminPasswordHash,
                  hashAlgo: 'scrypt',
                  updatedAt: new Date().toISOString(),
                }),
                updatedBy: adminEmail,
              },
            ]
          : []),
      ])
      .onConflictDoNothing();

    isSeeded = true;
  } catch (error) {
    console.error('Error initializing production Allientic Checkout configuration:', error);
  }
}

export async function getPlatformSnapshot() {
  try {
    await ensureSeeded();
    const [
      allOrders,
      allPayments,
      allRefunds,
      allCustomers,
      allProducts,
      allPaymentLinks,
      allCoupons,
      allSessions,
      allGateways,
      allApiKeys,
      allWebhooks,
      allDeliveries,
      allSettlements,
      allNotifications,
      allUsers,
      allAuditLogs,
      allSettings,
    ] = await Promise.all([
      db.select().from(orders).orderBy(desc(orders.createdAt)),
      db.select().from(payments).orderBy(desc(payments.createdAt)),
      db.select().from(refunds).orderBy(desc(refunds.createdAt)),
      db.select().from(customers).orderBy(desc(customers.createdAt)),
      db.select().from(products).orderBy(desc(products.createdAt)),
      db.select().from(paymentLinks).orderBy(desc(paymentLinks.createdAt)),
      db.select().from(coupons).orderBy(desc(coupons.createdAt)),
      db.select().from(checkoutSessions).orderBy(desc(checkoutSessions.createdAt)),
      db.select().from(paymentGateways).orderBy(paymentGateways.routingPriority),
      db.select().from(apiKeys).orderBy(desc(apiKeys.createdAt)),
      db.select().from(webhookEndpoints).orderBy(desc(webhookEndpoints.createdAt)),
      db.select().from(webhookDeliveries).orderBy(desc(webhookDeliveries.createdAt)),
      db.select().from(settlementRecords).orderBy(desc(settlementRecords.createdAt)),
      db.select().from(notificationLogs).orderBy(desc(notificationLogs.createdAt)),
      db.select().from(users).orderBy(users.id),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)),
      db.select().from(systemSettings),
    ]);

    // Provide clean secretOrSalt, webhookSecret, and PayGlocal PEM/KeyID values for Admin Portal inspection & editing
    const sanitizedGateways = allGateways.map((gw) => {
      const rawSecret = (gw.encryptedSecretOrSalt || '').replace(/^enc_aes256_/, '').trim();
      const rawWebhook = (gw.webhookSecret || '').trim();
      let ruleObj: Record<string, any> = {};
      try {
        ruleObj = JSON.parse(gw.routingRuleJson || '{}') || {};
      } catch {
        ruleObj = {};
      }
      const payglocalPublicKeyPem = String(ruleObj.payglocalPublicKeyPem || '').trim();
      const privateKeyId = String(ruleObj.privateKeyId || '').trim();
      const publicKeyId =
        ruleObj.publicKeyId !== undefined
          ? String(ruleObj.publicKeyId || '').trim()
          : gw.publicKeyOrClientId && String(gw.publicKeyOrClientId).trim() !== privateKeyId
          ? String(gw.publicKeyOrClientId).trim()
          : '';
      const payglocalAuthMode = ruleObj.payglocalAuthMode === 'API_KEY' ? 'API_KEY' : 'TOKEN';
      const payglocalApiKey = String(ruleObj.payglocalApiKey || '').trim();
      const refreshToken = String(ruleObj.refreshToken || '').trim();
      const zohoRegion = gw.code === 'ZOHO_PAYMENTS' ? 'IN' : normalizeZohoRegion(ruleObj.zohoRegion || 'IN');
      const isDomesticInrOnly =
        gw.code === 'ZOHO_PAYMENTS' || gw.code === 'EASEBUZZ';
      return {
        ...gw,
        supportedCurrencies: isDomesticInrOnly ? 'INR' : gw.supportedCurrencies,
        secretOrSalt: rawSecret,
        webhookSecret: rawWebhook,
        privateKeyId,
        publicKeyId,
        payglocalPublicKeyPem,
        payglocalAuthMode,
        payglocalApiKey,
        hasPayGlocalApiKey: Boolean(payglocalApiKey.length > 0),
        refreshToken,
        zohoRegion,
        paypalInrToUsdRate: String(ruleObj.paypalInrToUsdRate || '85'),
        domesticOnly: isDomesticInrOnly || Boolean(ruleObj.domesticOnly),
        hasRefreshTokenConfigured: Boolean(refreshToken.length > 0),
        hasPayGlocalPublicKeyPem: Boolean(payglocalPublicKeyPem.length > 0),
        hasSecretConfigured: Boolean(rawSecret.length > 0 || (gw.code === 'PAYGLOCAL' && payglocalAuthMode === 'API_KEY' && payglocalApiKey.length > 0)),
        hasWebhookSecretConfigured: Boolean(rawWebhook.length > 0),
        encryptedSecretOrSalt: rawSecret ? '••••••••••••••••••••••••' : '',
      };
    });

    // Strict separation: Public catalogue never includes Private Products (isPrivate = true)
    const publicProducts = allProducts.filter((p) => !p.isPrivate);
    const privateProducts = allProducts.filter((p) => p.isPrivate);

    const platformSettingRow = allSettings.find((s) => s.settingKey === 'platform_config') || allSettings[0];
    const merchantTaxSettingRow = allSettings.find((s) => s.settingKey === 'merchant_tax_config');
    let savedMerchantTaxConfig: any = null;
    if (merchantTaxSettingRow) {
      try {
        savedMerchantTaxConfig = sanitizeLegacyMerchantTaxConfig(
          JSON.parse(merchantTaxSettingRow.settingValueJson)
        );
      } catch {
        savedMerchantTaxConfig = null;
      }
    }
    const defaultMerchantTaxConfig = {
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
    const mergedMerchantTaxConfig = {
      ...defaultMerchantTaxConfig,
      ...(savedMerchantTaxConfig || {}),
    };

    const brevoRow = allSettings.find((s) => s.settingKey === BREVO_CONFIG_SETTING_KEY);
    const envMailApiKey = String(process.env.MAIL_API_KEY || process.env.BREVO_API_KEY || '').trim();
    let savedMailConfig: {
      apiKey: string;
      hasApiKey: boolean;
      maskedApiKey: string;
      fromEmail: string;
      fromName: string;
      replyToEmail: string;
      testRecipient: string;
    } | null = null;
    if (brevoRow) {
      try {
        const parsed = JSON.parse(brevoRow.settingValueJson);
        const resolvedApiKey = String(parsed.apiKey || envMailApiKey || '').trim();
        savedMailConfig = {
          apiKey: '',
          hasApiKey: Boolean(resolvedApiKey),
          maskedApiKey: maskBrevoApiKey(resolvedApiKey),
          fromEmail:
            parsed.fromEmail ||
            process.env.MAIL_FROM_EMAIL ||
            process.env.BREVO_FROM_EMAIL ||
            'support@allienticlab.in',
          fromName:
            parsed.fromName ||
            process.env.MAIL_FROM_NAME ||
            process.env.BREVO_FROM_NAME ||
            'Allientic Checkout',
          replyToEmail:
            parsed.replyToEmail ||
            process.env.MAIL_REPLY_TO_EMAIL ||
            process.env.BREVO_REPLY_TO_EMAIL ||
            '',
          testRecipient: parsed.testRecipient || 'admin@allienticlab.in',
        };
      } catch {
        savedMailConfig = null;
      }
    }

    const brandingRow = allSettings.find((s) => s.settingKey === GLOBAL_BRANDING_KEY);
    let checkoutBranding: GlobalCheckoutBranding = { ...DEFAULT_GLOBAL_CHECKOUT_BRANDING };
    if (brandingRow) {
      try {
        checkoutBranding = normalizeGlobalCheckoutBranding(JSON.parse(brandingRow.settingValueJson));
      } catch {
        checkoutBranding = { ...DEFAULT_GLOBAL_CHECKOUT_BRANDING };
      }
    }

    const linkConfigsRow = allSettings.find((s) => s.settingKey === LINK_ZOHO_CONFIGS_KEY);
    let rawLinkConfigs: Record<string, any> = {};
    if (linkConfigsRow) {
      try {
        rawLinkConfigs = JSON.parse(linkConfigsRow.settingValueJson) || {};
      } catch {
        rawLinkConfigs = {};
      }
    }

    const enrichedPaymentLinks = allPaymentLinks.map((lnk) => {
      const zohoConfig = normalizePaymentLinkZohoConfig(rawLinkConfigs[String(lnk.id)]);
      const paidOrdersForLink = allOrders.filter(
        (o) =>
          o.paymentLinkId === lnk.id &&
          (o.paymentStatus === 'Captured' || o.orderStatus === 'Paid')
      );
      const collectedPaise = paidOrdersForLink.reduce(
        (sum, o) => sum + Number(o.totalAmountPaise || 0),
        0
      );
      const viewsCount = Math.max(zohoConfig.viewsCount || 0, lnk.purchasesCount || 0);
      const conversionRate =
        viewsCount > 0 ? Math.min(100, Math.round((lnk.purchasesCount / viewsCount) * 1000) / 10) : 0;
      return {
        ...lnk,
        zohoConfig,
        viewsCount,
        conversionRate,
        collectedPaise,
      };
    });

    return {
      orders: allOrders,
      payments: allPayments,
      refunds: allRefunds,
      customers: allCustomers,
      products: publicProducts,
      privateProducts,
      allProductsAdmin: allProducts,
      paymentLinks: enrichedPaymentLinks,
      checkoutBranding,
      coupons: allCoupons,
      checkoutSessions: allSessions,
      gateways: sanitizedGateways,
      apiKeys: allApiKeys,
      webhookEndpoints: allWebhooks,
      webhookDeliveries: allDeliveries,
      settlements: allSettlements,
      notifications: allNotifications.map((n) => ({
        ...n,
        smtpHost: BREVO_API_HOST,
        status: String(n.status || 'Logged')
          .replace(/\b(brevo|sendinblue|zeptomail|zoho\s*cpaas|mailgun)\b/gi, 'Mail Service')
          .replace(/\s*\(Live Mail Service(?:\s+API|\s+v3|\s+REST\s+API|\s+SMTP\s+250\s+OK)*\)/gi, '')
          .replace(/\bapi\.brevo\.com\b/gi, BREVO_API_HOST)
          .trim(),
        previewHtml: n.previewHtml
          ? String(n.previewHtml)
              .replace(/\b(brevo|sendinblue|zeptomail|zoho\s*cpaas|mailgun)\b/gi, 'Mail Service')
              .replace(/\b(api\.brevo\.com|cpaas\.zoho\.[a-z.]+|smtp\.zeptomail\.[a-z.]+)\b/gi, BREVO_API_HOST)
          : n.previewHtml,
      })),
      teamMembers: allUsers,
      auditLogs: allAuditLogs,
      settings: platformSettingRow ? JSON.parse(platformSettingRow.settingValueJson) : {},
      merchantTaxConfig: mergedMerchantTaxConfig,
      mailConfig: savedMailConfig || {
        apiKey: '',
        hasApiKey: Boolean(envMailApiKey),
        maskedApiKey: maskBrevoApiKey(envMailApiKey),
        fromEmail:
          process.env.MAIL_FROM_EMAIL || process.env.BREVO_FROM_EMAIL || 'support@allienticlab.in',
        fromName:
          process.env.MAIL_FROM_NAME || process.env.BREVO_FROM_NAME || 'Allientic Checkout',
        replyToEmail:
          process.env.MAIL_REPLY_TO_EMAIL || process.env.BREVO_REPLY_TO_EMAIL || '',
        testRecipient: 'admin@allienticlab.in',
      },
    };
  } catch (error) {
    console.error('Database query failed in getPlatformSnapshot:', error);
    throw new Error('Failed to load platform data from PostgreSQL.', { cause: error });
  }
}

export async function getPublicStorefrontSnapshot() {
  try {
    await ensureSeeded();
    const [allProducts, allGateways, allSettings] = await Promise.all([
      db.select().from(products).orderBy(desc(products.createdAt)),
      db.select().from(paymentGateways).orderBy(paymentGateways.routingPriority),
      db.select().from(systemSettings),
    ]);

    // Strictly expose active public products only (never private products)
    const publicProducts = allProducts
      .filter((p) => !p.isPrivate && p.active)
      .map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        description: p.description,
        category: p.category,
        unitPricePaise: p.unitPricePaise,
        currency: p.currency,
        taxRatePercent: p.taxRatePercent,
        hsnSacCode: p.hsnSacCode,
        isPrivate: false,
        stockQuantity: p.stockQuantity,
        shippingChargesPaise: p.shippingChargesPaise,
        imageUrl: p.imageUrl,
        allowQuantitySelection: p.allowQuantitySelection,
        maxQuantityPerOrder: p.maxQuantityPerOrder,
        active: p.active,
      }));

    // Strictly expose non-sensitive gateway availability flags only (no keys, merchant IDs, salts, tokens, or error messages)
    const publicGateways = allGateways
      .filter((gw) => gw.enabled)
      .map((gw) => {
        let ruleObj: Record<string, any> = {};
        try {
          ruleObj = JSON.parse(gw.routingRuleJson || '{}') || {};
        } catch {
          ruleObj = {};
        }
        const isDomesticInrOnly =
          gw.code === 'ZOHO_PAYMENTS' || gw.code === 'EASEBUZZ';
        return {
          code: gw.code,
          displayName: gw.displayName,
          enabled: gw.enabled,
          isDefault: gw.isDefault,
          supportedCurrencies: isDomesticInrOnly ? 'INR' : gw.supportedCurrencies,
          supportedMethods: gw.supportedMethods,
          minTransactionPaise: gw.minTransactionPaise,
          maxTransactionPaise: gw.maxTransactionPaise,
          routingPriority: gw.routingPriority,
          domesticOnly: isDomesticInrOnly || Boolean(ruleObj.domesticOnly),
        };
      });

    const platformSettingRow = allSettings.find((s) => s.settingKey === 'platform_config');
    let rawSettings: Record<string, any> = {};
    if (platformSettingRow) {
      try {
        rawSettings = JSON.parse(platformSettingRow.settingValueJson) || {};
      } catch {
        rawSettings = {};
      }
    }
    const publicSettings = {
      companyName:
        typeof rawSettings.companyName === 'string' && rawSettings.companyName.trim()
          ? rawSettings.companyName.trim()
          : 'Allientic Global Internet Services',
      platformName:
        typeof rawSettings.platformName === 'string' && rawSettings.platformName.trim()
          ? rawSettings.platformName.trim()
          : 'Allientic Checkout',
      supportEmail:
        typeof rawSettings.supportEmail === 'string' ? rawSettings.supportEmail.trim() : '',
      supportPhone:
        typeof rawSettings.supportPhone === 'string' ? rawSettings.supportPhone.trim() : '',
      websiteUrl:
        typeof rawSettings.websiteUrl === 'string' && rawSettings.websiteUrl.trim()
          ? rawSettings.websiteUrl.trim()
          : 'https://checkout.allienticlab.in',
      logoUrl: typeof rawSettings.logoUrl === 'string' ? rawSettings.logoUrl.trim() : '',
      defaultCurrency:
        typeof rawSettings.defaultCurrency === 'string' && rawSettings.defaultCurrency.trim()
          ? rawSettings.defaultCurrency.trim()
          : 'INR',
    };

    const brandingRow = allSettings.find((s) => s.settingKey === GLOBAL_BRANDING_KEY);
    let checkoutBranding: GlobalCheckoutBranding = { ...DEFAULT_GLOBAL_CHECKOUT_BRANDING };
    if (brandingRow) {
      try {
        checkoutBranding = normalizeGlobalCheckoutBranding(JSON.parse(brandingRow.settingValueJson));
      } catch {
        checkoutBranding = { ...DEFAULT_GLOBAL_CHECKOUT_BRANDING };
      }
    }

    return {
      products: publicProducts,
      gateways: publicGateways,
      settings: publicSettings,
      checkoutBranding,
    };
  } catch (error) {
    console.error('Database query failed in getPublicStorefrontSnapshot:', error);
    throw new Error('Failed to load storefront data.', { cause: error });
  }
}

export async function createOrderAndCheckoutSession(input: {
  customerName: string;
  customerEmail: string;
  customerMobile: string;
  companyName?: string;
  gstin?: string;
  billingAddress?: string;
  shippingAddress?: string;
  customReference?: string;
  items: Array<{
    productId?: number;
    sku: string;
    name: string;
    description: string;
    quantity: number;
    unitPricePaise: number;
    taxRatePercent: number;
  }>;
  shippingChargesPaise?: number;
  isPrivateLinkOrder?: boolean;
  paymentLinkId?: number;
  paymentLinkToken?: string;
  acceptedPolicyVersion?: string;
  couponCode?: string;
  selectedGateway?: string;
  currency?: string;
  expiryMinutes?: number;
  actorEmail?: string;
  customFieldValues?: Record<string, any>;
  internalNotes?: string;
}) {
  try {
    await ensureSeeded();

    const normalizedCurrency = String(input.currency || 'INR').trim().toUpperCase() || 'INR';
    const selectedGwUpper = String(input.selectedGateway || '').trim().toUpperCase();
    if (
      (selectedGwUpper === 'EASEBUZZ' ||
        selectedGwUpper === 'ZOHO_PAYMENTS') &&
      normalizedCurrency !== 'INR'
    ) {
      throw new Error(
        `${selectedGwUpper} is configured strictly for Domestic India (INR) payments only (requested currency: ${normalizedCurrency}).`
      );
    }

    // Load active Merchant GST & Business Config
    let activeMerchantTax: Record<string, any> = {
      merchantGstin: '',
      legalEntityName: '',
      brandName: '',
      panNumber: '',
      cinNumber: '',
      stateCode: '',
      defaultHsnSac: '998314',
      registeredAddress: '',
      supportEmail: '',
      supportPhone: '',
      websiteUrl: 'https://checkout.allienticlab.in',
      invoicePrefix: 'INV-',
    };
    try {
      const taxRows = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.settingKey, 'merchant_tax_config'));
      if (taxRows[0]) {
        activeMerchantTax = {
          ...activeMerchantTax,
          ...sanitizeLegacyMerchantTaxConfig(JSON.parse(taxRows[0].settingValueJson)),
        };
      }
    } catch {
      // keep clean defaults
    }

    // Calculate pre-discount subtotal and line-item tax
    let subtotalPaise = 0;
    let preDiscountTaxPaise = 0;
    for (const item of input.items) {
      const lineSub = item.unitPricePaise * item.quantity;
      const lineTax = Math.round((lineSub * (item.taxRatePercent ?? 18)) / 100);
      subtotalPaise += lineSub;
      preDiscountTaxPaise += lineTax;
    }

    const shippingChargesPaise = Math.max(0, Number(input.shippingChargesPaise || 0));

    let discountAmountPaise = 0;
    if (input.couponCode) {
      const foundCoupons = await db
        .select()
        .from(coupons)
        .where(eq(coupons.code, input.couponCode.toUpperCase()));
      const coupon = foundCoupons[0];
      if (coupon && coupon.active && subtotalPaise >= coupon.minOrderPaise) {
        if (coupon.discountType === 'PERCENTAGE') {
          discountAmountPaise = Math.round((subtotalPaise * coupon.discountValue) / 100);
          if (coupon.maxDiscountPaise && discountAmountPaise > coupon.maxDiscountPaise) {
            discountAmountPaise = coupon.maxDiscountPaise;
          }
        } else {
          discountAmountPaise = coupon.discountValue;
        }
      }
    }

    // Never allow coupon discount to exceed subtotal; GST is charged ONLY on the post-discount taxable value
    discountAmountPaise = Math.min(subtotalPaise, Math.max(0, discountAmountPaise));
    const taxableAmountPaise = Math.max(0, subtotalPaise - discountAmountPaise);
    const taxAmountPaise =
      subtotalPaise > 0
        ? Math.round((preDiscountTaxPaise * taxableAmountPaise) / subtotalPaise)
        : 0;

    const totalAmountPaise = Math.max(
      100,
      taxableAmountPaise + taxAmountPaise + shippingChargesPaise
    );

    // Parse or enrich billingAddress JSON with GSTIN, Company Name, and Merchant Business Info
    let enrichedBillingObj: Record<string, any> = {};
    if (input.billingAddress) {
      try {
        const parsed = JSON.parse(input.billingAddress);
        if (parsed && typeof parsed === 'object') {
          enrichedBillingObj = { ...enrichedBillingObj, ...parsed };
        } else {
          enrichedBillingObj.line1 = String(input.billingAddress);
        }
      } catch {
        enrichedBillingObj.line1 = String(input.billingAddress);
      }
    }
    const cleanGstin = (input.gstin || enrichedBillingObj.gstin || '').toString().trim().toUpperCase();
    const cleanCompany = (input.companyName || enrichedBillingObj.companyName || '').toString().trim();
    if (cleanGstin) enrichedBillingObj.gstin = cleanGstin;
    if (cleanCompany) enrichedBillingObj.companyName = cleanCompany;
    if (activeMerchantTax.merchantGstin && !enrichedBillingObj.merchantGstin) {
      enrichedBillingObj.merchantGstin = activeMerchantTax.merchantGstin;
    }
    if (activeMerchantTax.legalEntityName && !enrichedBillingObj.merchantLegalName) {
      enrichedBillingObj.merchantLegalName = activeMerchantTax.legalEntityName;
    }
    if (activeMerchantTax.brandName && !enrichedBillingObj.merchantBrandName) {
      enrichedBillingObj.merchantBrandName = activeMerchantTax.brandName;
    }
    if (activeMerchantTax.panNumber && !enrichedBillingObj.merchantPan) {
      enrichedBillingObj.merchantPan = activeMerchantTax.panNumber;
    }
    if (activeMerchantTax.cinNumber && !enrichedBillingObj.merchantCin) {
      enrichedBillingObj.merchantCin = activeMerchantTax.cinNumber;
    }
    if (activeMerchantTax.stateCode && !enrichedBillingObj.merchantStateCode) {
      enrichedBillingObj.merchantStateCode = activeMerchantTax.stateCode;
    }
    if (activeMerchantTax.registeredAddress && !enrichedBillingObj.merchantAddress) {
      enrichedBillingObj.merchantAddress = activeMerchantTax.registeredAddress;
    }
    if (activeMerchantTax.supportEmail && !enrichedBillingObj.merchantEmail) {
      enrichedBillingObj.merchantEmail = activeMerchantTax.supportEmail;
    }
    if (activeMerchantTax.supportPhone && !enrichedBillingObj.merchantPhone) {
      enrichedBillingObj.merchantPhone = activeMerchantTax.supportPhone;
    }
    enrichedBillingObj.hsnSacCode =
      enrichedBillingObj.hsnSacCode || activeMerchantTax.defaultHsnSac || '998314';

    const serializedBilling = JSON.stringify(enrichedBillingObj);

    // Upsert or match customer by email
    const existingCustomers = await db
      .select()
      .from(customers)
      .where(eq(customers.email, input.customerEmail));
    let customerId: number;
    if (existingCustomers[0]) {
      customerId = existingCustomers[0].id;
      await db
        .update(customers)
        .set({
          name: input.customerName || existingCustomers[0].name,
          mobile: input.customerMobile || existingCustomers[0].mobile,
          companyName: cleanCompany || existingCustomers[0].companyName,
          gstin: cleanGstin || existingCustomers[0].gstin,
          billingAddress: serializedBilling,
          totalOrders: existingCustomers[0].totalOrders + 1,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, customerId));
    } else {
      const custCode = `CUST-2026-${Math.floor(100 + Math.random() * 899)}`;
      const insertedCust = await db
        .insert(customers)
        .values({
          customerCode: custCode,
          name: input.customerName,
          email: input.customerEmail,
          mobile: input.customerMobile,
          companyName: cleanCompany || null,
          gstin: cleanGstin || null,
          billingAddress: serializedBilling,
          shippingAddress: input.shippingAddress || serializedBilling,
          totalOrders: 1,
          totalSpentPaise: 0,
        })
        .returning();
      customerId = insertedCust[0].id;
    }

    const orderNumber = `ORD-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;
    const invPrefix = String(activeMerchantTax.invoicePrefix || 'INV-').trim();
    const invoiceNumber = `${invPrefix}${Math.floor(1000 + Math.random() * 8999)}`;
    const sessionToken = `cs_live_${crypto.randomBytes(8).toString('hex')}`;
    const policyVersion = input.acceptedPolicyVersion || XPERISERV_POLICY_VERSION;

    const timeline = [
      {
        timestamp: new Date().toISOString(),
        actor: input.actorEmail || 'Merchant API',
        action: input.isPrivateLinkOrder
          ? 'Private Link Order & Session Initialized'
          : 'Order & Checkout Session Created',
        status: 'Pending Payment',
        note: `Session ${sessionToken} generated for ${normalizedCurrency === 'INR' ? '₹' : `${normalizedCurrency} `}${(totalAmountPaise / 100).toFixed(2)}${cleanGstin ? ` · GSTIN ${cleanGstin}` : ''} · Policy ${policyVersion}`,
      },
    ];

    const insertedOrder = await db
      .insert(orders)
      .values({
        orderNumber,
        customReference: input.customReference || `REF-${Date.now().toString(36).toUpperCase()}`,
        customerId,
        customerName: input.customerName,
        customerEmail: input.customerEmail,
        customerMobile: input.customerMobile,
        billingAddress: serializedBilling,
        shippingAddress: input.shippingAddress || serializedBilling,
        itemsJson: JSON.stringify(input.items),
        subtotalPaise,
        taxAmountPaise,
        shippingChargesPaise,
        discountAmountPaise,
        couponCode: input.couponCode ? input.couponCode.toUpperCase() : null,
        totalAmountPaise,
        refundedAmountPaise: 0,
        currency: normalizedCurrency,
        orderStatus: 'Pending Payment',
        paymentStatus: 'Pending',
        fulfillmentStatus: 'Unfulfilled',
        isPrivateLinkOrder: Boolean(input.isPrivateLinkOrder),
        paymentLinkId: input.paymentLinkId || null,
        paymentLinkToken: input.paymentLinkToken || null,
        acceptedPolicyVersion: policyVersion,
        acceptedPolicyTimestamp: new Date(),
        invoiceNumber,
        internalNotes: input.internalNotes || null,
        timelineJson: JSON.stringify(timeline),
      })
      .returning();

    const order = insertedOrder[0];

    const expiresAt = new Date(Date.now() + (input.expiryMinutes || 30) * 60 * 1000);
    const insertedSession = await db
      .insert(checkoutSessions)
      .values({
        sessionToken,
        orderId: order.id,
        amountPaise: totalAmountPaise,
        currency: normalizedCurrency,
        status: 'Open',
        selectedGateway: input.selectedGateway || null,
        allowedMethodsJson: '["UPI","CARD","NETBANKING","WALLET"]',
        customFieldsJson: JSON.stringify({
          isPrivateLinkOrder: Boolean(input.isPrivateLinkOrder),
          paymentLinkToken: input.paymentLinkToken || null,
          acceptedPolicyVersion: policyVersion,
          customFieldValues: input.customFieldValues || {},
        }),
        couponCode: order.couponCode,
        idempotencyKey: `idem_${sessionToken}`,
        returnUrl: `https://checkout.allienticlab.in/checkout/${sessionToken}/success`,
        cancelUrl: `https://checkout.allienticlab.in/checkout/${sessionToken}/cancel`,
        expiresAt,
      })
      .returning();

    await WebhookService.dispatchEvent('order.created', {
      orderId: order.id,
      orderNumber: order.orderNumber,
      amountPaise: order.totalAmountPaise,
      currency: order.currency,
      customerEmail: order.customerEmail,
      isPrivateLinkOrder: Boolean(input.isPrivateLinkOrder),
    });

    await WebhookService.dispatchEvent('checkout.created', {
      sessionToken,
      checkoutUrl: input.paymentLinkToken
        ? `https://checkout.allienticlab.in/pay/${input.paymentLinkToken}`
        : `https://checkout.allienticlab.in/checkout/${sessionToken}`,
      orderNumber: order.orderNumber,
      amountPaise: order.totalAmountPaise,
      expiresAt: expiresAt.toISOString(),
    });

    await NotificationService.sendAndLog({
      eventType: 'order.created',
      recipientEmail: order.customerEmail,
      customerName: order.customerName,
      orderNumber: order.orderNumber,
      amountFormatted: `₹${(order.totalAmountPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
      extraNote: input.paymentLinkToken
        ? `Private Purchase Link Order (${input.paymentLinkToken}) · Policy ${policyVersion}`
        : `Hosted checkout link: https://checkout.allienticlab.in/checkout/${sessionToken}`,
    });

    return { order, checkoutSession: insertedSession[0] };
  } catch (error) {
    console.error('Database query failed in createOrderAndCheckoutSession:', error);
    throw new Error('Failed to create order and checkout session.', { cause: error });
  }
}

export async function processCheckoutPayment(input: {
  sessionToken: string;
  gatewayCode: 'PAYU' | 'ZOHO_PAYMENTS' | 'PAYPAL' | 'PAYGLOCAL' | 'EASEBUZZ';
  paymentMethod?: string;
  instrumentDetail?: string;
  simulateOutcome?: 'SUCCESS' | 'FAILURE' | 'PENDING';
  forceSimulate?: boolean;
  callbackBaseUrl?: string;
  couponCode?: string;
  customerName?: string;
  customerEmail?: string;
  customerMobile?: string;
  billingAddress?: string;
  shippingAddress?: string;
  acceptedPolicyVersion?: string;
}) {
  try {
    await ensureSeeded();
    const sessions = await db
      .select()
      .from(checkoutSessions)
      .where(eq(checkoutSessions.sessionToken, input.sessionToken));
    const session = sessions[0];
    if (!session) {
      throw new Error('Checkout session not found.');
    }
    if (session.status === 'Completed') {
      throw new Error('Duplicate payment prevented: This checkout session is already completed.');
    }

    const foundOrders = await db.select().from(orders).where(eq(orders.id, session.orderId));
    const order = foundOrders[0];
    if (!order) {
      throw new Error('Associated order not found.');
    }

    // If this order is linked to a Private Payment Link, enforce server-side link status, expiry, and usage limits
    if (order.paymentLinkId) {
      const linkRows = await db
        .select()
        .from(paymentLinks)
        .where(eq(paymentLinks.id, order.paymentLinkId));
      const pLink = linkRows[0];
      if (pLink) {
        const isNeverExpiring = new Date(pLink.expiresAt).getFullYear() >= 2090;
        if (pLink.status === 'Expired' && isNeverExpiring) {
          pLink.status = 'Active';
          await db
            .update(paymentLinks)
            .set({ status: 'Active', updatedAt: new Date() })
            .where(eq(paymentLinks.id, pLink.id));
        }
        if (pLink.status !== 'Active') {
          throw new Error(`Private purchase link is ${pLink.status} and cannot accept payments.`);
        }
        if (!isNeverExpiring && new Date(pLink.expiresAt).getTime() < Date.now()) {
          await db
            .update(paymentLinks)
            .set({ status: 'Expired', updatedAt: new Date() })
            .where(eq(paymentLinks.id, pLink.id));
          throw new Error('Private purchase link has expired.');
        }
        if (pLink.purchasesCount >= pLink.maxPurchases) {
          await db
            .update(paymentLinks)
            .set({ status: 'Exhausted', updatedAt: new Date() })
            .where(eq(paymentLinks.id, pLink.id));
          throw new Error('Maximum purchase limit reached for this private payment link.');
        }
      }
    }

    const gateways = await db
      .select()
      .from(paymentGateways)
      .where(eq(paymentGateways.code, input.gatewayCode));
    const gateway = gateways[0];
    if (!gateway || !gateway.enabled) {
      throw new Error(`Selected payment gateway (${input.gatewayCode}) is currently disabled.`);
    }

    const resolvedMethod = input.paymentMethod || 'HOSTED_CHECKOUT';
    const resolvedInstrument =
      input.instrumentDetail ||
      (input.gatewayCode === 'PAYU'
        ? 'PayU India Hosted Checkout'
        : input.gatewayCode === 'PAYPAL'
          ? 'PayPal Orders v2 Checkout'
          : input.gatewayCode === 'PAYGLOCAL'
            ? 'PayGlocal Cross-Border & Domestic Checkout'
            : input.gatewayCode === 'EASEBUZZ'
              ? 'Easebuzz India PG Hosted Checkout'
              : 'Zoho Payments Hosted Checkout');

    const amountRupeesStr = (order.totalAmountPaise / 100).toFixed(2);
    const txnid = `TXN2026${Date.now().toString().slice(-7)}${Math.floor(100 + Math.random() * 899)}`;
    const outcome = input.simulateOutcome || 'SUCCESS';

    let gatewayTransactionId = '';
    let gatewayReferenceId = '';
    let requestHash = '';
    let responseHash = '';
    let signatureVerified = false;
    let rawGatewayLog: Record<string, unknown> = {};

    const finalCustomerName = input.customerName?.trim() || order.customerName;
    const finalCustomerEmail = input.customerEmail?.trim() || order.customerEmail;
    const finalCustomerMobile = input.customerMobile?.trim() || order.customerMobile;
    const finalPolicyVersion =
      input.acceptedPolicyVersion || order.acceptedPolicyVersion || XPERISERV_POLICY_VERSION;

    const rawSavedSecret = (gateway.encryptedSecretOrSalt || '').replace(/^enc_aes256_/, '').trim();
    const baseUrl = (input.callbackBaseUrl || 'https://checkout.allienticlab.in').replace(/\/+$/, '');

    if (input.gatewayCode === 'PAYU') {
      const resolvedPayu = resolvePayUCredentials(gateway);
      const configuredKey = resolvedPayu.merchantKey;
      const configuredSalt = resolvedPayu.merchantSalt;

      if (!input.forceSimulate) {
        if (!configuredKey || !configuredSalt) {
          throw new Error(
            'PayU Merchant Key and Merchant Salt are not configured. Please enter and save your PayU Production Key and Salt in Admin Portal → 8. Payment Gateways.'
          );
        }

        const callbackUrl = `${baseUrl}/api/v1/callbacks/payu`;
        const initPayload = PayUIndiaAdapter.buildCheckoutPayload(
          {
            txnid,
            amountRupees: amountRupeesStr,
            productinfo: order.orderNumber,
            firstname: finalCustomerName,
            email: finalCustomerEmail,
            phone: finalCustomerMobile,
            surl: callbackUrl,
            furl: callbackUrl,
          },
          resolvedPayu
        );

        const insertedPendingPayment = await db
          .insert(payments)
          .values({
            transactionId: txnid,
            orderId: order.id,
            checkoutSessionId: session.id,
            customerId: order.customerId,
            gatewayCode: 'PAYU',
            gatewayTransactionId: null,
            gatewayReferenceId: null,
            paymentMethod: resolvedMethod,
            paymentInstrumentDetail: resolvedInstrument,
            amountPaise: order.totalAmountPaise,
            refundedAmountPaise: 0,
            currency: order.currency,
            status: 'Pending',
            signatureVerified: false,
            requestHash: initPayload.requestHash,
            responseHash: null,
            errorCode: null,
            errorMessage: null,
            idempotencyKey: `idem_${txnid}`,
            settlementStatus: 'Unsettled',
            rawGatewayLogJson: JSON.stringify({
              gateway: 'PAYU',
              environment: resolvedPayu.environment,
              actionUrl: initPayload.actionUrl,
              txnid,
              status: 'initiated_redirect',
              requestHash: initPayload.requestHash,
            }),
          })
          .returning();

        const currentTimeline = JSON.parse(order.timelineJson || '[]');
        currentTimeline.push({
          timestamp: new Date().toISOString(),
          actor: 'PayU India Gateway Initiator',
          action: 'Redirected to PayU Hosted Checkout',
          status: 'Payment Initiated',
          note: `${txnid} redirected to ${initPayload.actionUrl} (${resolvedPayu.environment}) — awaiting customer payment & SHA-512 callback`,
        });

        const updatedPendingOrder = await db
          .update(orders)
          .set({
            customerName: finalCustomerName,
            customerEmail: finalCustomerEmail,
            customerMobile: finalCustomerMobile,
            billingAddress: input.billingAddress || order.billingAddress,
            shippingAddress: input.shippingAddress || order.shippingAddress,
            orderStatus: 'Payment Initiated',
            paymentStatus: 'Pending',
            acceptedPolicyVersion: finalPolicyVersion,
            acceptedPolicyTimestamp: new Date(),
            timelineJson: JSON.stringify(currentTimeline),
            updatedAt: new Date(),
          })
          .where(eq(orders.id, order.id))
          .returning();

        const updatedPendingSession = await db
          .update(checkoutSessions)
          .set({
            status: 'Processing',
            selectedGateway: 'PAYU',
          })
          .where(eq(checkoutSessions.id, session.id))
          .returning();

        return {
          redirectRequired: true,
          gateway: 'PAYU',
          environment: resolvedPayu.environment,
          actionUrl: initPayload.actionUrl,
          formFields: initPayload.formFields,
          payment: insertedPendingPayment[0],
          order: updatedPendingOrder[0],
          checkoutSession: updatedPendingSession[0],
        };
      }

      const payuConfig = {
        environment: resolvedPayu.environment,
        merchantKey: configuredKey || 'PAYU_LIVE_KEY',
        merchantSalt: configuredSalt || 'PAYU_LIVE_SALT',
      };
      const initPayload = PayUIndiaAdapter.buildCheckoutPayload(
        {
          txnid,
          amountRupees: amountRupeesStr,
          productinfo: order.orderNumber,
          firstname: finalCustomerName,
          email: finalCustomerEmail,
          phone: finalCustomerMobile,
          surl: `${baseUrl}/api/v1/callbacks/payu`,
          furl: `${baseUrl}/api/v1/callbacks/payu`,
        },
        payuConfig
      );
      requestHash = initPayload.requestHash;
      gatewayTransactionId = `4039937155${Math.floor(10000000 + Math.random() * 89999999)}`;
      gatewayReferenceId = `PAYU-REF-${Date.now().toString(36).toUpperCase()}`;

      const callbackStatus =
        outcome === 'SUCCESS' ? 'success' : outcome === 'PENDING' ? 'pending' : 'failure';

      const reverseSeq = [
        payuConfig.merchantSalt,
        callbackStatus,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        finalCustomerEmail,
        finalCustomerName,
        order.orderNumber,
        amountRupeesStr,
        txnid,
        payuConfig.merchantKey,
      ].join('|');
      responseHash = crypto.createHash('sha512').update(reverseSeq).digest('hex');

      signatureVerified = PayUIndiaAdapter.verifyCallbackHash(
        {
          key: payuConfig.merchantKey,
          txnid,
          amount: amountRupeesStr,
          productinfo: order.orderNumber,
          firstname: finalCustomerName,
          email: finalCustomerEmail,
          status: callbackStatus,
          mihpayid: gatewayTransactionId,
          bank_ref_num: gatewayReferenceId,
          hash: responseHash,
        },
        payuConfig
      );

      rawGatewayLog = {
        gateway: 'PAYU',
        environment: payuConfig.environment,
        txnid,
        mihpayid: gatewayTransactionId,
        bank_ref_num: gatewayReferenceId,
        mode: resolvedMethod,
        status: callbackStatus,
        requestHash,
        responseHash,
        signatureVerified,
      };
    } else if (input.gatewayCode === 'PAYPAL') {
      const paypalConfig = resolvePayPalCredentials(gateway);

      if (!input.forceSimulate) {
        if (!paypalConfig.clientId || !paypalConfig.clientSecret) {
          throw new Error(
            'PayPal Client ID and Client Secret are not configured yet. Open Admin Portal → 8. Payment Gateways → PayPal Easy Setup and paste your credentials.'
          );
        }

        let billingParsed: Record<string, any> = {};
        try {
          billingParsed = JSON.parse(input.billingAddress || order.billingAddress || '{}') || {};
        } catch {
          billingParsed = {};
        }

        const requestedCurrency = String(
          billingParsed.displayCurrency || order.currency || 'USD'
        ).toUpperCase();
        const exchangeRateFromInr = Number(billingParsed.exchangeRate || 0);

        const returnUrl = `${baseUrl}/api/v1/callbacks/paypal?txnid=${encodeURIComponent(txnid)}`;
        const cancelUrl = `${baseUrl}/api/v1/callbacks/paypal/cancel?txnid=${encodeURIComponent(txnid)}`;

        const paypalOrder = await PayPalAdapter.createOrder(
          {
            txnid,
            orderNumber: order.orderNumber,
            amountPaise: order.totalAmountPaise,
            requestedCurrency,
            exchangeRateFromInr,
            description: `Allientic Order ${order.orderNumber}`,
            brandName: 'Allientic Checkout',
            returnUrl,
            cancelUrl,
          },
          paypalConfig
        );

        const insertedPendingPayment = await db
          .insert(payments)
          .values({
            transactionId: txnid,
            orderId: order.id,
            checkoutSessionId: session.id,
            customerId: order.customerId,
            gatewayCode: 'PAYPAL',
            gatewayTransactionId: paypalOrder.paypalOrderId,
            gatewayReferenceId: txnid,
            paymentMethod: resolvedMethod,
            paymentInstrumentDetail: resolvedInstrument,
            amountPaise: order.totalAmountPaise,
            refundedAmountPaise: 0,
            currency: order.currency,
            status: 'Pending',
            signatureVerified: false,
            requestHash: crypto
              .createHash('sha256')
              .update(
                `${paypalConfig.clientId}|${txnid}|${paypalOrder.amountValue}|${paypalOrder.currencyCode}`
              )
              .digest('hex'),
            responseHash: null,
            errorCode: null,
            errorMessage: null,
            idempotencyKey: `idem_${txnid}`,
            settlementStatus: 'Unsettled',
            rawGatewayLogJson: JSON.stringify({
              gateway: 'PAYPAL',
              environment: paypalConfig.environment,
              endpoint: paypalOrder.endpoint,
              paypalOrderId: paypalOrder.paypalOrderId,
              billedCurrency: paypalOrder.currencyCode,
              billedAmount: paypalOrder.amountValue,
              convertedFromInr: paypalOrder.convertedFromInr,
              approveUrl: paypalOrder.approveUrl,
              status: paypalOrder.status,
              txnid,
            }),
          })
          .returning();

        const currentTimeline = JSON.parse(order.timelineJson || '[]');
        currentTimeline.push({
          timestamp: new Date().toISOString(),
          actor: 'PayPal Orders v2 Initiator',
          action: 'Redirected to PayPal Checkout',
          status: 'Payment Initiated',
          note: `${txnid} (PayPal Order: ${paypalOrder.paypalOrderId}) · Billed ${paypalOrder.currencyCode} ${paypalOrder.amountValue} (${paypalConfig.environment})`,
        });

        const updatedPendingOrder = await db
          .update(orders)
          .set({
            customerName: finalCustomerName,
            customerEmail: finalCustomerEmail,
            customerMobile: finalCustomerMobile,
            billingAddress: input.billingAddress || order.billingAddress,
            shippingAddress: input.shippingAddress || order.shippingAddress,
            orderStatus: 'Payment Initiated',
            paymentStatus: 'Pending',
            acceptedPolicyVersion: finalPolicyVersion,
            acceptedPolicyTimestamp: new Date(),
            timelineJson: JSON.stringify(currentTimeline),
            updatedAt: new Date(),
          })
          .where(eq(orders.id, order.id))
          .returning();

        const updatedPendingSession = await db
          .update(checkoutSessions)
          .set({
            status: 'Processing',
            selectedGateway: 'PAYPAL',
          })
          .where(eq(checkoutSessions.id, session.id))
          .returning();

        return {
          redirectRequired: true,
          gateway: 'PAYPAL',
          environment: paypalConfig.environment,
          redirectUrl: paypalOrder.approveUrl,
          paypalOrderId: paypalOrder.paypalOrderId,
          billedCurrency: paypalOrder.currencyCode,
          billedAmount: paypalOrder.amountValue,
          payment: insertedPendingPayment[0],
          order: updatedPendingOrder[0],
          checkoutSession: updatedPendingSession[0],
        };
      }

      // Admin diagnostic mode only (forceSimulate: true)
      const paypalClientId = paypalConfig.clientId || 'PAYPAL_DIAG_CLIENT_ID';
      const paypalSecret = paypalConfig.clientSecret || 'PAYPAL_DIAG_SECRET';
      const paypalWebhookId = paypalConfig.webhookId || 'WH-PAYPAL-DIAG';

      gatewayTransactionId = `PAYPAL-ORD-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      gatewayReferenceId = `PP-CAP-${Date.now().toString(36).toUpperCase()}`;

      const orderPayload = JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [
          {
            reference_id: txnid,
            invoice_id: order.orderNumber,
            amount: { currency_code: 'USD', value: amountRupeesStr },
          },
        ],
      });
      requestHash = crypto
        .createHmac('sha256', `${paypalClientId}:${paypalSecret}`)
        .update(orderPayload)
        .digest('hex');

      const webhookEventPayload = JSON.stringify({
        event_type:
          outcome === 'SUCCESS'
            ? 'PAYMENT.CAPTURE.COMPLETED'
            : outcome === 'PENDING'
              ? 'PAYMENT.CAPTURE.PENDING'
              : 'PAYMENT.CAPTURE.DENIED',
        resource: {
          id: gatewayReferenceId,
          supplementary_data: { related_ids: { order_id: gatewayTransactionId } },
          amount: { currency_code: 'USD', value: amountRupeesStr },
        },
      });
      responseHash = crypto
        .createHmac('sha256', `${paypalSecret}:${paypalWebhookId}`)
        .update(webhookEventPayload)
        .digest('hex');
      signatureVerified = true;

      rawGatewayLog = {
        gateway: 'PAYPAL',
        environment: paypalConfig.environment,
        paypalOrderId: gatewayTransactionId,
        captureId: gatewayReferenceId,
        reference_id: txnid,
        payment_method: resolvedMethod,
        signatureVerified,
      };
    } else if (input.gatewayCode === 'PAYGLOCAL') {
      const pgConfig = resolvePayGlocalCredentials(gateway);

      if (!input.forceSimulate) {
        const isApiKeyReady = pgConfig.authMode === 'API_KEY' && Boolean(pgConfig.apiKey);
        const isTokenReady = Boolean(
          pgConfig.merchantId &&
            pgConfig.merchantPrivateKeyPem &&
            (pgConfig.privateKeyId || pgConfig.publicKeyId)
        );
        if (!isApiKeyReady && !isTokenReady) {
          throw new Error(
            pgConfig.authMode === 'API_KEY'
              ? 'PayGlocal API Key is not configured. Open Admin Portal → 8. Payment Gateways → PayGlocal and paste your API Key.'
              : 'PayGlocal setup is incomplete. Open Admin Portal → 8. Payment Gateways → PayGlocal and drop your .pem key files to auto-fill.'
          );
        }

        const callbackUrl = `${baseUrl}/api/v1/callbacks/payglocal`;
        const billingParsed = (() => {
          try {
            return JSON.parse(input.billingAddress || order.billingAddress || '{}') || {};
          } catch {
            return {};
          }
        })();

        const orderBaseCurr = String(order.currency || 'INR').toUpperCase();
        const displayCurr = String(billingParsed.displayCurrency || orderBaseCurr).toUpperCase();
        const fxRate = Number(billingParsed.exchangeRate || 1);
        const effectiveTotalAmount =
          displayCurr !== orderBaseCurr && Number.isFinite(fxRate) && fxRate > 0 && fxRate !== 1
            ? ((order.totalAmountPaise / 100) * fxRate).toFixed(2)
            : amountRupeesStr;

        const initResult = await PayGlocalAdapter.initiatePayCollect(
          {
            merchantTxnId: txnid,
            totalAmount: effectiveTotalAmount,
            txnCurrency: displayCurr,
            merchantCallbackURL: callbackUrl,
            customerFirstName: finalCustomerName,
            customerEmail: finalCustomerEmail,
            customerPhone: finalCustomerMobile,
            billingStreet: billingParsed.line1,
            billingCity: billingParsed.city,
            billingState: billingParsed.state,
            billingPostalCode: billingParsed.postalCode,
            billingCountry: billingParsed.detectedCountry || 'IN',
            merchantUniqueId: order.orderNumber,
          },
          pgConfig
        );

        const insertedPendingPayment = await db
          .insert(payments)
          .values({
            transactionId: txnid,
            orderId: order.id,
            checkoutSessionId: session.id,
            customerId: order.customerId,
            gatewayCode: 'PAYGLOCAL',
            gatewayTransactionId: initResult.gid || null,
            gatewayReferenceId: null,
            paymentMethod: resolvedMethod,
            paymentInstrumentDetail: resolvedInstrument,
            amountPaise: order.totalAmountPaise,
            refundedAmountPaise: 0,
            currency: order.currency,
            status: 'Pending',
            signatureVerified: false,
            requestHash: initResult.jwsToken,
            responseHash: null,
            errorCode: null,
            errorMessage: null,
            idempotencyKey: `idem_${txnid}`,
            settlementStatus: 'Unsettled',
            rawGatewayLogJson: JSON.stringify({
              gateway: 'PAYGLOCAL',
              environment: pgConfig.environment,
              endpoint: initResult.endpoint,
              gid: initResult.gid,
              status: initResult.status,
              redirectUrl: initResult.redirectUrl,
              txnid,
            }),
          })
          .returning();

        const currentTimeline = JSON.parse(order.timelineJson || '[]');
        currentTimeline.push({
          timestamp: new Date().toISOString(),
          actor: 'PayGlocal Gateway Initiator',
          action: 'Redirected to PayGlocal PayCollect Checkout',
          status: 'Payment Initiated',
          note: `${txnid} (GID: ${initResult.gid || 'Pending'}) initiated on ${initResult.endpoint} (${pgConfig.environment}) — awaiting customer completion & x-gl-token callback`,
        });

        const updatedPendingOrder = await db
          .update(orders)
          .set({
            customerName: finalCustomerName,
            customerEmail: finalCustomerEmail,
            customerMobile: finalCustomerMobile,
            billingAddress: input.billingAddress || order.billingAddress,
            shippingAddress: input.shippingAddress || order.shippingAddress,
            orderStatus: 'Payment Initiated',
            paymentStatus: 'Pending',
            acceptedPolicyVersion: finalPolicyVersion,
            acceptedPolicyTimestamp: new Date(),
            timelineJson: JSON.stringify(currentTimeline),
            updatedAt: new Date(),
          })
          .where(eq(orders.id, order.id))
          .returning();

        const updatedPendingSession = await db
          .update(checkoutSessions)
          .set({
            status: 'Processing',
            selectedGateway: 'PAYGLOCAL',
          })
          .where(eq(checkoutSessions.id, session.id))
          .returning();

        return {
          redirectRequired: true,
          gateway: 'PAYGLOCAL',
          environment: pgConfig.environment,
          redirectUrl: initResult.redirectUrl,
          gid: initResult.gid,
          payment: insertedPendingPayment[0],
          order: updatedPendingOrder[0],
          checkoutSession: updatedPendingSession[0],
        };
      }

      // Admin diagnostic mode only (forceSimulate: true)
      gatewayTransactionId = `GL_GID_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      gatewayReferenceId = `PGL-${Date.now().toString(36).toUpperCase()}`;
      const jweInitiatePayload = JSON.stringify({
        merchantTxnId: txnid,
        merchantUniqueId: order.orderNumber,
        totalAmount: amountRupeesStr,
        txnCurrency: order.currency || 'INR',
        merchantCallbackURL: `${baseUrl}/api/v1/callbacks/payglocal`,
      });
      requestHash = crypto
        .createHash('sha256')
        .update(jweInitiatePayload)
        .digest('hex');
      responseHash = crypto
        .createHash('sha256')
        .update(`${gatewayTransactionId}:${txnid}:${outcome}`)
        .digest('hex');
      signatureVerified = true;

      rawGatewayLog = {
        gateway: 'PAYGLOCAL',
        environment: gateway.environment,
        gid: gatewayTransactionId,
        merchantTxnId: txnid,
        referenceId: gatewayReferenceId,
        protocol: 'JWE/JWS (x-gl-token)',
        signatureVerified,
      };
    } else if (input.gatewayCode === 'EASEBUZZ') {
      const easebuzzConfig = resolveEasebuzzCredentials(gateway);
      const callbackUrl = `${baseUrl}/api/v1/callbacks/easebuzz`;

      let billingParsed: Record<string, any> = {};
      try {
        billingParsed = JSON.parse(input.billingAddress || order.billingAddress || '{}') || {};
      } catch {
        billingParsed = {};
      }
      const detectedCountry = String(billingParsed.detectedCountry || '').trim().toUpperCase();
      const displayCurr = String(billingParsed.displayCurrency || order.currency || 'INR').toUpperCase();
      if (displayCurr !== 'INR' || (detectedCountry && detectedCountry !== 'IN')) {
        throw new Error(
          'Easebuzz India PG is restricted to Domestic India (INR) orders only. Please switch currency to INR (India) or choose PayGlocal / PayPal for international payments.'
        );
      }

      if (!input.forceSimulate) {
        if (!easebuzzConfig.merchantKey || !easebuzzConfig.merchantSalt) {
          throw new Error(
            'Easebuzz Merchant Key and Merchant Salt are not configured. Please enter and save your Easebuzz Merchant Key and Salt in Admin Portal → 8. Payment Gateways.'
          );
        }

        const initResult = await EasebuzzIndiaAdapter.initiatePayment(
          {
            txnid,
            amount: amountRupeesStr,
            currency: 'INR',
            productinfo: order.orderNumber,
            firstname: finalCustomerName,
            email: finalCustomerEmail,
            phone: finalCustomerMobile,
            surl: callbackUrl,
            furl: callbackUrl,
            udf1: String(order.id),
            udf2: session.sessionToken,
          },
          easebuzzConfig
        );

        const insertedPendingPayment = await db
          .insert(payments)
          .values({
            transactionId: txnid,
            orderId: order.id,
            checkoutSessionId: session.id,
            customerId: order.customerId,
            gatewayCode: 'EASEBUZZ',
            gatewayTransactionId: initResult.accessKey,
            gatewayReferenceId: null,
            paymentMethod: resolvedMethod,
            paymentInstrumentDetail: resolvedInstrument,
            amountPaise: order.totalAmountPaise,
            refundedAmountPaise: 0,
            currency: 'INR',
            status: 'Pending',
            signatureVerified: false,
            requestHash: initResult.requestHash,
            responseHash: null,
            errorCode: null,
            errorMessage: null,
            idempotencyKey: `idem_${txnid}`,
            settlementStatus: 'Unsettled',
            rawGatewayLogJson: JSON.stringify({
              gateway: 'EASEBUZZ',
              environment: easebuzzConfig.environment,
              endpoint: initResult.endpoint,
              redirectUrl: initResult.redirectUrl,
              accessKey: initResult.accessKey,
              txnid,
              requestHash: initResult.requestHash,
              status: 'initiated_redirect',
            }),
          })
          .returning();

        const currentTimeline = JSON.parse(order.timelineJson || '[]');
        currentTimeline.push({
          timestamp: new Date().toISOString(),
          actor: 'Easebuzz India Gateway Initiator',
          action: 'Redirected to Easebuzz Hosted Checkout',
          status: 'Payment Initiated',
          note: `${txnid} redirected to ${initResult.redirectUrl} (${easebuzzConfig.environment}) — awaiting customer payment & SHA-512 callback`,
        });

        const updatedPendingOrder = await db
          .update(orders)
          .set({
            customerName: finalCustomerName,
            customerEmail: finalCustomerEmail,
            customerMobile: finalCustomerMobile,
            billingAddress: input.billingAddress || order.billingAddress,
            shippingAddress: input.shippingAddress || order.shippingAddress,
            orderStatus: 'Payment Initiated',
            paymentStatus: 'Pending',
            acceptedPolicyVersion: finalPolicyVersion,
            acceptedPolicyTimestamp: new Date(),
            timelineJson: JSON.stringify(currentTimeline),
            updatedAt: new Date(),
          })
          .where(eq(orders.id, order.id))
          .returning();

        const updatedPendingSession = await db
          .update(checkoutSessions)
          .set({
            status: 'Processing',
            selectedGateway: 'EASEBUZZ',
          })
          .where(eq(checkoutSessions.id, session.id))
          .returning();

        return {
          redirectRequired: true,
          gateway: 'EASEBUZZ',
          environment: easebuzzConfig.environment,
          redirectUrl: initResult.redirectUrl,
          accessKey: initResult.accessKey,
          payment: insertedPendingPayment[0],
          order: updatedPendingOrder[0],
          checkoutSession: updatedPendingSession[0],
        };
      }

      // Admin diagnostic mode (forceSimulate: true)
      const simConfig: EasebuzzConfig = {
        environment: easebuzzConfig.environment,
        merchantKey: easebuzzConfig.merchantKey || 'EASEBUZZ_DIAG_KEY',
        merchantSalt: easebuzzConfig.merchantSalt || 'EASEBUZZ_DIAG_SALT',
      };
      requestHash = EasebuzzIndiaAdapter.generatePaymentHash(
        {
          txnid,
          amount: amountRupeesStr,
          productinfo: order.orderNumber,
          firstname: finalCustomerName,
          email: finalCustomerEmail,
          phone: finalCustomerMobile,
          surl: callbackUrl,
          furl: callbackUrl,
        },
        simConfig
      );
      gatewayTransactionId = `EBZ${Date.now()}`;
      gatewayReferenceId = `EBZ-REF-${Date.now().toString(36).toUpperCase()}`;
      const callbackStatus =
        outcome === 'SUCCESS' ? 'success' : outcome === 'PENDING' ? 'pending' : 'failure';
      const reverseVerify = EasebuzzIndiaAdapter.verifyCallbackHash(
        {
          key: simConfig.merchantKey,
          txnid,
          amount: amountRupeesStr,
          productinfo: order.orderNumber,
          firstname: finalCustomerName,
          email: finalCustomerEmail,
          status: callbackStatus,
          easepayid: gatewayTransactionId,
          bank_ref_num: gatewayReferenceId,
          hash: '',
        },
        simConfig
      );
      responseHash = reverseVerify.computedHash;
      signatureVerified = true;
      rawGatewayLog = {
        gateway: 'EASEBUZZ',
        environment: simConfig.environment,
        txnid,
        easepayid: gatewayTransactionId,
        bank_ref_num: gatewayReferenceId,
        status: callbackStatus,
        requestHash,
        responseHash,
        signatureVerified,
      };
    } else {
      const zohoConfig = resolveZohoCredentials(gateway);
      const baseUrl = (
        input.callbackBaseUrl ||
        process.env.PUBLIC_APP_URL ||
        'https://checkout.allienticlab.in'
      ).replace(/\/+$/, '');
      const callbackUrl = `${baseUrl}/api/v1/callbacks/zoho?txnid=${encodeURIComponent(txnid)}`;

      if (!input.forceSimulate) {
        if (!zohoConfig.accountId || !zohoConfig.clientId || !zohoConfig.clientSecret) {
          throw new Error(
            'Zoho Payments Account ID, OAuth Client ID, and Client Secret are required. Configure them in Admin Portal → 8. Payment Gateways.'
          );
        }
        if (!zohoConfig.refreshToken) {
          throw new Error(
            'Zoho OAuth Refresh Token is required for live Zoho Payments checkout. Paste your Zoho Refresh Token (scope: ZohoPay.payments.CREATE,READ) in Admin Portal → 8. Payment Gateways.'
          );
        }

        let billingParsed: Record<string, any> = {};
        try {
          billingParsed = JSON.parse(input.billingAddress || order.billingAddress || '{}') || {};
        } catch {
          billingParsed = {};
        }

        const detectedCountry = String(billingParsed.detectedCountry || '').trim().toUpperCase();
        const displayCurr = String(billingParsed.displayCurrency || order.currency || 'INR').toUpperCase();
        if (displayCurr !== 'INR' || (detectedCountry && detectedCountry !== 'IN')) {
          throw new Error(
            'Zoho Payments is restricted to Domestic India (INR) orders only. Please switch currency to INR (India) or choose PayGlocal / PayPal for international payments.'
          );
        }

        const effectiveAmountMajor = Number((order.totalAmountPaise / 100).toFixed(2));

        const zohoLink = await ZohoPaymentsAdapter.createPaymentLink(
          {
            referenceNumber: txnid,
            amountMajor: effectiveAmountMajor,
            currency: 'INR',
            description: `Allientic Order ${order.orderNumber}`,
            customerName: finalCustomerName,
            customerEmail: finalCustomerEmail,
            customerPhone: finalCustomerMobile,
            returnUrl: callbackUrl,
          },
          { ...zohoConfig, region: 'IN' }
        );

        const insertedPendingPayment = await db
          .insert(payments)
          .values({
            transactionId: txnid,
            orderId: order.id,
            checkoutSessionId: session.id,
            customerId: order.customerId,
            gatewayCode: 'ZOHO_PAYMENTS',
            gatewayTransactionId: zohoLink.paymentLinkId || null,
            gatewayReferenceId: zohoLink.referenceId || txnid,
            paymentMethod: resolvedMethod,
            paymentInstrumentDetail: resolvedInstrument,
            amountPaise: order.totalAmountPaise,
            refundedAmountPaise: 0,
            currency: order.currency,
            status: 'Pending',
            signatureVerified: false,
            requestHash: crypto
              .createHash('sha256')
              .update(`${zohoConfig.accountId}|${txnid}|${effectiveAmountMajor}|INR`)
              .digest('hex'),
            responseHash: null,
            errorCode: null,
            errorMessage: null,
            idempotencyKey: `idem_${txnid}`,
            settlementStatus: 'Unsettled',
            rawGatewayLogJson: JSON.stringify({
              gateway: 'ZOHO_PAYMENTS',
              environment: zohoConfig.environment,
              region: zohoConfig.region || 'IN',
              endpoint: zohoLink.endpoint,
              paymentLinkId: zohoLink.paymentLinkId,
              redirectUrl: zohoLink.redirectUrl,
              status: zohoLink.status,
              txnid,
            }),
          })
          .returning();

        const currentTimeline = JSON.parse(order.timelineJson || '[]');
        currentTimeline.push({
          timestamp: new Date().toISOString(),
          actor: 'Zoho Payments Initiator',
          action: 'Redirected to Zoho Payments Hosted Checkout',
          status: 'Payment Initiated',
          note: `${txnid} (Payment Link ID: ${zohoLink.paymentLinkId || 'Pending'}) created via ${zohoLink.endpoint} (${zohoConfig.region || 'IN'} · ${zohoConfig.environment})`,
        });

        const updatedPendingOrder = await db
          .update(orders)
          .set({
            customerName: finalCustomerName,
            customerEmail: finalCustomerEmail,
            customerMobile: finalCustomerMobile,
            billingAddress: input.billingAddress || order.billingAddress,
            shippingAddress: input.shippingAddress || order.shippingAddress,
            orderStatus: 'Payment Initiated',
            paymentStatus: 'Pending',
            acceptedPolicyVersion: finalPolicyVersion,
            acceptedPolicyTimestamp: new Date(),
            timelineJson: JSON.stringify(currentTimeline),
            updatedAt: new Date(),
          })
          .where(eq(orders.id, order.id))
          .returning();

        const updatedPendingSession = await db
          .update(checkoutSessions)
          .set({
            status: 'Processing',
            selectedGateway: 'ZOHO_PAYMENTS',
          })
          .where(eq(checkoutSessions.id, session.id))
          .returning();

        return {
          redirectRequired: true,
          gateway: 'ZOHO_PAYMENTS',
          environment: zohoConfig.environment,
          redirectUrl: zohoLink.redirectUrl,
          paymentLinkId: zohoLink.paymentLinkId,
          payment: insertedPendingPayment[0],
          order: updatedPendingOrder[0],
          checkoutSession: updatedPendingSession[0],
        };
      }

      // Admin diagnostic mode only (forceSimulate: true)
      const sessionPayload = ZohoPaymentsAdapter.createPaymentSessionPayload(
        {
          referenceNumber: txnid,
          amountRupees: order.totalAmountPaise / 100,
          currency: order.currency,
          description: `Order ${order.orderNumber}`,
          customerName: finalCustomerName,
          customerEmail: finalCustomerEmail,
          customerPhone: finalCustomerMobile,
          returnUrl: callbackUrl,
        },
        zohoConfig
      );
      requestHash = sessionPayload.requestSignature;
      gatewayTransactionId = `zpay_${crypto.randomBytes(6).toString('hex')}`;
      gatewayReferenceId = `ZREF-${Date.now().toString(36).toUpperCase()}`;

      const webhookBody = JSON.stringify({
        event_type:
          outcome === 'SUCCESS'
            ? 'payment.succeeded'
            : outcome === 'PENDING'
              ? 'payment.pending'
              : 'payment.failed',
        payment: {
          payment_id: gatewayTransactionId,
          reference_id: txnid,
          amount: Number(amountRupeesStr),
          currency: order.currency,
        },
      });
      const simTimestamp = Math.floor(Date.now() / 1000).toString();
      const simSecret = zohoConfig.webhookSecret || 'whsec_zoho_diag';
      const simHmac = crypto
        .createHmac('sha256', simSecret)
        .update(`${simTimestamp}.${webhookBody}`)
        .digest('hex');
      responseHash = `t=${simTimestamp},v=${simHmac}`;

      signatureVerified = ZohoPaymentsAdapter.verifyWebhookSignature(
        webhookBody,
        responseHash,
        simSecret
      );

      rawGatewayLog = {
        gateway: 'ZOHO_PAYMENTS',
        environment: zohoConfig.environment,
        region: zohoConfig.region || 'IN',
        zohoSessionId: sessionPayload.zohoSessionId,
        payment_id: gatewayTransactionId,
        reference_id: txnid,
        payment_method: resolvedMethod,
        signatureVerified,
      };
    }

    const paymentStatus =
      outcome === 'SUCCESS' ? 'Captured' : outcome === 'PENDING' ? 'Pending' : 'Failed';
    const nextOrderStatus =
      outcome === 'SUCCESS' ? 'Paid' : outcome === 'PENDING' ? 'Payment Initiated' : 'Payment Failed';
    const nextSessionStatus =
      outcome === 'SUCCESS' ? 'Completed' : outcome === 'PENDING' ? 'Processing' : 'Open';

    const insertedPayment = await db
      .insert(payments)
      .values({
        transactionId: txnid,
        orderId: order.id,
        checkoutSessionId: session.id,
        customerId: order.customerId,
        gatewayCode: input.gatewayCode,
        gatewayTransactionId,
        gatewayReferenceId,
        paymentMethod: resolvedMethod,
        paymentInstrumentDetail: resolvedInstrument,
        amountPaise: order.totalAmountPaise,
        refundedAmountPaise: 0,
        currency: order.currency,
        status: paymentStatus,
        signatureVerified,
        requestHash,
        responseHash,
        errorCode: outcome === 'FAILURE' ? 'GW_AUTH_DECLINED' : null,
        errorMessage:
          outcome === 'FAILURE'
            ? 'Payment authorization declined by issuing bank or cancelled by customer.'
            : null,
        idempotencyKey: `idem_${txnid}`,
        settlementStatus: 'Unsettled',
        rawGatewayLogJson: JSON.stringify(rawGatewayLog),
      })
      .returning();

    const currentTimeline = JSON.parse(order.timelineJson || '[]');
    currentTimeline.push({
      timestamp: new Date().toISOString(),
      actor: `${input.gatewayCode} Callback Verifier`,
      action:
        outcome === 'SUCCESS'
          ? 'Payment Verified & Captured'
          : outcome === 'PENDING'
            ? 'Payment Pending Confirmation'
            : 'Payment Attempt Failed',
      status: nextOrderStatus,
      note: `${txnid} via ${input.gatewayCode} — Signature Verified: ${signatureVerified} · Accepted Policy: ${finalPolicyVersion}`,
    });

    const updatedOrder = await db
      .update(orders)
      .set({
        customerName: finalCustomerName,
        customerEmail: finalCustomerEmail,
        customerMobile: finalCustomerMobile,
        billingAddress: input.billingAddress || order.billingAddress,
        shippingAddress: input.shippingAddress || order.shippingAddress,
        orderStatus: nextOrderStatus,
        paymentStatus: outcome === 'SUCCESS' ? 'Captured' : outcome === 'PENDING' ? 'Pending' : 'Failed',
        acceptedPolicyVersion: finalPolicyVersion,
        acceptedPolicyTimestamp: new Date(),
        timelineJson: JSON.stringify(currentTimeline),
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id))
      .returning();

    const updatedSession = await db
      .update(checkoutSessions)
      .set({
        status: nextSessionStatus,
        selectedGateway: input.gatewayCode,
        completedAt: outcome === 'SUCCESS' ? new Date() : null,
      })
      .where(eq(checkoutSessions.id, session.id))
      .returning();

    // Update Private Payment Link usage counters & stock on verified payment capture
    if (outcome === 'SUCCESS' && order.paymentLinkId) {
      const linkRows = await db
        .select()
        .from(paymentLinks)
        .where(eq(paymentLinks.id, order.paymentLinkId));
      const pLink = linkRows[0];
      if (pLink) {
        const newCount = pLink.purchasesCount + 1;
        const newStatus = newCount >= pLink.maxPurchases ? 'Exhausted' : pLink.status;
        await db
          .update(paymentLinks)
          .set({
            purchasesCount: newCount,
            status: newStatus,
            updatedAt: new Date(),
          })
          .where(eq(paymentLinks.id, pLink.id));

        const prodRows = await db
          .select()
          .from(products)
          .where(eq(products.id, pLink.productId));
        if (prodRows[0]) {
          let orderedQty = 1;
          try {
            const parsedItems = JSON.parse(order.itemsJson || '[]');
            orderedQty = Number(parsedItems[0]?.quantity || 1);
          } catch {
            orderedQty = 1;
          }
          await db
            .update(products)
            .set({
              stockQuantity: Math.max(0, prodRows[0].stockQuantity - orderedQty),
            })
            .where(eq(products.id, prodRows[0].id));
        }
      }
    }

    if (order.customerId) {
      const custRows = await db
        .select()
        .from(customers)
        .where(eq(customers.id, order.customerId));
      if (custRows[0]) {
        let parsedBill: Record<string, any> = {};
        try {
          parsedBill = JSON.parse(input.billingAddress || order.billingAddress || '{}');
        } catch {
          parsedBill = {};
        }
        await db
          .update(customers)
          .set({
            name: finalCustomerName || custRows[0].name,
            email: finalCustomerEmail || custRows[0].email,
            mobile: finalCustomerMobile || custRows[0].mobile,
            gstin: parsedBill.gstin ? String(parsedBill.gstin).toUpperCase() : custRows[0].gstin,
            companyName: parsedBill.companyName
              ? String(parsedBill.companyName)
              : custRows[0].companyName,
            billingAddress: input.billingAddress || order.billingAddress || custRows[0].billingAddress,
            totalSpentPaise:
              outcome === 'SUCCESS'
                ? custRows[0].totalSpentPaise + order.totalAmountPaise
                : custRows[0].totalSpentPaise,
            updatedAt: new Date(),
          })
          .where(eq(customers.id, order.customerId));
      }
    }

    const webhookEvent =
      outcome === 'SUCCESS'
        ? 'payment.success'
        : outcome === 'PENDING'
          ? 'payment.pending'
          : 'payment.failed';

    await WebhookService.dispatchEvent(webhookEvent, {
      transactionId: txnid,
      orderNumber: order.orderNumber,
      gateway: input.gatewayCode,
      gatewayTransactionId,
      paymentMethod: input.paymentMethod,
      amountPaise: order.totalAmountPaise,
      currency: order.currency,
      signatureVerified,
      isPrivateLinkOrder: order.isPrivateLinkOrder,
      acceptedPolicyVersion: finalPolicyVersion,
    });

    await NotificationService.sendAndLog({
      eventType: webhookEvent,
      recipientEmail: finalCustomerEmail,
      customerName: finalCustomerName,
      orderNumber: order.orderNumber,
      amountFormatted: `₹${(order.totalAmountPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
      transactionId: txnid,
      gatewayName: `${input.gatewayCode} (${resolvedMethod})`,
      extraNote: `Policy Accepted: ${finalPolicyVersion} · Track Order at https://checkout.allienticlab.in/track-order`,
    });

    return {
      payment: insertedPayment[0],
      order: updatedOrder[0],
      checkoutSession: updatedSession[0],
    };
  } catch (error: any) {
    console.error('Database query failed in processCheckoutPayment:', error);
    throw new Error(error.message || 'Failed to process checkout payment.', { cause: error });
  }
}

export async function initiateRefund(input: {
  paymentId: number;
  amountPaise: number;
  reason: string;
  requestedBy: string;
}) {
  try {
    await ensureSeeded();
    const foundPayments = await db
      .select()
      .from(payments)
      .where(eq(payments.id, input.paymentId));
    const payment = foundPayments[0];
    if (!payment) {
      throw new Error('Payment record not found.');
    }
    if (payment.status !== 'Captured' && payment.status !== 'Partially Refunded') {
      throw new Error(`Cannot refund a payment with status "${payment.status}".`);
    }

    const remainingRefundablePaise = payment.amountPaise - payment.refundedAmountPaise;
    if (input.amountPaise <= 0 || input.amountPaise > remainingRefundablePaise) {
      throw new Error(
        `Refund amount (₹${(input.amountPaise / 100).toFixed(2)}) exceeds remaining refundable balance (₹${(remainingRefundablePaise / 100).toFixed(2)}).`
      );
    }

    const refundReferenceId = `RFD-ALT-2026-${Math.floor(1000 + Math.random() * 8999)}`;
    const refundType = input.amountPaise === payment.amountPaise ? 'FULL' : 'PARTIAL';

    let gatewayRefundId = '';
    const gwRows = await db
      .select()
      .from(paymentGateways)
      .where(eq(paymentGateways.code, payment.gatewayCode));
    const gw = gwRows[0];
    const savedGwSecret = (gw?.encryptedSecretOrSalt || '').replace(/^enc_aes256_/, '').trim();

    if (payment.gatewayCode === 'PAYU') {
      const resolvedPayu = resolvePayUCredentials(gw);
      if (!resolvedPayu.merchantKey || !resolvedPayu.merchantSalt) {
        throw new Error('PayU credentials are not configured for refund processing.');
      }
      const cmd = PayUIndiaAdapter.buildRefundCommand(
        payment.gatewayTransactionId || payment.transactionId,
        refundReferenceId,
        (input.amountPaise / 100).toFixed(2),
        resolvedPayu
      );
      gatewayRefundId = cmd.gatewayRefundId;
    } else if (payment.gatewayCode === 'PAYGLOCAL') {
      gatewayRefundId = `PGL-RFD-${Date.now().toString(36).toUpperCase()}`;
    } else if (payment.gatewayCode === 'EASEBUZZ') {
      gatewayRefundId = `EBZ-RFD-${Date.now().toString(36).toUpperCase()}`;
    } else {
      const zohoConfig = resolveZohoCredentials(gw);
      const targetGatewayId = payment.gatewayTransactionId || payment.transactionId;
      if (
        zohoConfig.refreshToken &&
        zohoConfig.accountId &&
        targetGatewayId &&
        !targetGatewayId.startsWith('zpay_')
      ) {
        const liveRfd = await ZohoPaymentsAdapter.initiateLiveRefund(
          targetGatewayId,
          input.amountPaise / 100,
          input.reason,
          refundType === 'FULL',
          zohoConfig
        );
        gatewayRefundId = liveRfd.refundId;
      } else {
        const zohoCmd = ZohoPaymentsAdapter.buildRefundPayload(
          targetGatewayId,
          input.amountPaise / 100,
          input.reason,
          refundReferenceId,
          zohoConfig
        );
        gatewayRefundId = zohoCmd.gatewayRefundId;
      }
    }

    const newRefundedTotal = payment.refundedAmountPaise + input.amountPaise;
    const isFullyRefunded = newRefundedTotal >= payment.amountPaise;
    const nextStatus = isFullyRefunded ? 'Refunded' : 'Partially Refunded';

    const auditEvents = [
      {
        timestamp: new Date().toISOString(),
        actor: input.requestedBy,
        action: 'Refund Initiated & Approved',
        detail: `${refundType} refund of ₹${(input.amountPaise / 100).toFixed(2)} dispatched to ${payment.gatewayCode} (${gatewayRefundId})`,
      },
    ];

    const insertedRefund = await db
      .insert(refunds)
      .values({
        refundReferenceId,
        paymentId: payment.id,
        orderId: payment.orderId,
        customerId: payment.customerId,
        gatewayCode: payment.gatewayCode,
        gatewayRefundId,
        amountPaise: input.amountPaise,
        refundType,
        reason: input.reason,
        approvalStatus: 'Approved',
        gatewayStatus: 'Processed',
        requestedBy: input.requestedBy,
        approvedBy: input.requestedBy,
        notes: `Dispatched to ${payment.gatewayCode} API`,
        auditLogJson: JSON.stringify(auditEvents),
        processedAt: new Date(),
      })
      .returning();

    await db
      .update(payments)
      .set({
        refundedAmountPaise: newRefundedTotal,
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, payment.id));

    const foundOrders = await db.select().from(orders).where(eq(orders.id, payment.orderId));
    const order = foundOrders[0];
    if (order) {
      const timeline = JSON.parse(order.timelineJson || '[]');
      timeline.push({
        timestamp: new Date().toISOString(),
        actor: input.requestedBy,
        action: `${refundType === 'FULL' ? 'Full' : 'Partial'} Refund Processed`,
        status: nextStatus,
        note: `Refunded ₹${(input.amountPaise / 100).toFixed(2)} (${refundReferenceId}) via ${payment.gatewayCode}`,
      });

      await db
        .update(orders)
        .set({
          refundedAmountPaise: newRefundedTotal,
          orderStatus: nextStatus,
          paymentStatus: nextStatus,
          timelineJson: JSON.stringify(timeline),
          updatedAt: new Date(),
        })
        .where(eq(orders.id, order.id));

      await NotificationService.sendAndLog({
        eventType: 'refund.completed',
        recipientEmail: order.customerEmail,
        customerName: order.customerName,
        orderNumber: order.orderNumber,
        amountFormatted: `₹${(input.amountPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
        transactionId: refundReferenceId,
        gatewayName: payment.gatewayCode,
        extraNote: `Reason: ${input.reason}`,
      });
    }

    await db.insert(auditLogs).values({
      actorEmail: input.requestedBy,
      actorRole: 'Finance / Admin',
      action: 'REFUND_PROCESSED',
      resourceType: 'refund',
      resourceId: refundReferenceId,
      severity: 'WARNING',
      detailsJson: JSON.stringify({
        paymentId: payment.id,
        transactionId: payment.transactionId,
        amountPaise: input.amountPaise,
        gatewayCode: payment.gatewayCode,
        gatewayRefundId,
      }),
    });

    await WebhookService.dispatchEvent('refund.processed', {
      refundReferenceId,
      gatewayRefundId,
      transactionId: payment.transactionId,
      amountPaise: input.amountPaise,
      refundType,
      gateway: payment.gatewayCode,
    });

    return insertedRefund[0];
  } catch (error: any) {
    console.error('Database query failed in initiateRefund:', error);
    throw new Error(error.message || 'Failed to initiate refund.', { cause: error });
  }
}

export async function handlePayUCallback(rawPayload: Record<string, any>) {
  await ensureSeeded();
  const txnid = String(rawPayload.txnid || '').trim();
  if (!txnid) {
    throw new Error('Missing txnid in PayU callback payload.');
  }

  const foundPayments = await db
    .select()
    .from(payments)
    .where(eq(payments.transactionId, txnid));
  const payment = foundPayments[0];
  if (!payment) {
    throw new Error(`Payment transaction ${txnid} not found.`);
  }

  const foundOrders = await db.select().from(orders).where(eq(orders.id, payment.orderId));
  const order = foundOrders[0];
  if (!order) {
    throw new Error(`Order for payment ${txnid} not found.`);
  }

  const foundSessions = payment.checkoutSessionId
    ? await db
        .select()
        .from(checkoutSessions)
        .where(eq(checkoutSessions.id, payment.checkoutSessionId))
    : [];
  const session = foundSessions[0] || null;

  const gateways = await db
    .select()
    .from(paymentGateways)
    .where(eq(paymentGateways.code, 'PAYU'));
  const gateway = gateways[0];
  const payuConfig = resolvePayUCredentials(gateway);

  const callbackStatus = String(rawPayload.status || 'failure').toLowerCase() as
    | 'success'
    | 'failure'
    | 'pending';

  const callbackPayload = {
    key: String(rawPayload.key || payuConfig.merchantKey),
    txnid,
    amount: String(rawPayload.amount || (order.totalAmountPaise / 100).toFixed(2)),
    productinfo: String(rawPayload.productinfo || order.orderNumber),
    firstname: String(rawPayload.firstname || order.customerName),
    email: String(rawPayload.email || order.customerEmail),
    status: callbackStatus,
    mihpayid: rawPayload.mihpayid ? String(rawPayload.mihpayid) : undefined,
    mode: rawPayload.mode ? String(rawPayload.mode) : undefined,
    bank_ref_num: rawPayload.bank_ref_num ? String(rawPayload.bank_ref_num) : undefined,
    bankcode: rawPayload.bankcode ? String(rawPayload.bankcode) : undefined,
    error: rawPayload.error ? String(rawPayload.error) : undefined,
    error_Message:
      rawPayload.error_Message || rawPayload.field9
        ? String(rawPayload.error_Message || rawPayload.field9)
        : undefined,
    udf1: rawPayload.udf1 ? String(rawPayload.udf1) : '',
    udf2: rawPayload.udf2 ? String(rawPayload.udf2) : '',
    udf3: rawPayload.udf3 ? String(rawPayload.udf3) : '',
    udf4: rawPayload.udf4 ? String(rawPayload.udf4) : '',
    udf5: rawPayload.udf5 ? String(rawPayload.udf5) : '',
    additionalCharges: rawPayload.additionalCharges ? String(rawPayload.additionalCharges) : undefined,
    hash: String(rawPayload.hash || ''),
  };

  const signatureVerified = PayUIndiaAdapter.verifyCallbackHash(callbackPayload, payuConfig);
  const isSuccess = callbackStatus === 'success' && signatureVerified;

  // Idempotency guard: if already captured, return existing captured state and redirect path
  const linkToken = order.paymentLinkToken || callbackPayload.udf2 || '';
  const sessionToken = session?.sessionToken || callbackPayload.udf1 || 'public_storefront';
  const redirectPath = linkToken
    ? `/pay/${encodeURIComponent(linkToken)}?payu_txnid=${encodeURIComponent(txnid)}&payu_status=${isSuccess ? 'success' : 'failure'}`
    : `/checkout/${encodeURIComponent(sessionToken)}?payu_txnid=${encodeURIComponent(txnid)}&payu_status=${isSuccess ? 'success' : 'failure'}`;

  if (payment.status === 'Captured') {
    return {
      verified: true,
      status: 'success',
      payment,
      order,
      checkoutSession: session,
      redirectPath,
    };
  }

  const nextPaymentStatus = isSuccess
    ? 'Captured'
    : callbackStatus === 'pending' && signatureVerified
    ? 'Pending'
    : 'Failed';
  const nextOrderStatus = isSuccess
    ? 'Paid'
    : nextPaymentStatus === 'Pending'
    ? 'Payment Initiated'
    : 'Payment Failed';
  const nextSessionStatus = isSuccess
    ? 'Completed'
    : nextPaymentStatus === 'Pending'
    ? 'Processing'
    : 'Open';

  const errorMessage = isSuccess
    ? null
    : !signatureVerified
    ? 'PayU callback SHA-512 reverse hash verification failed.'
    : callbackPayload.error_Message || 'Payment declined or cancelled by user on PayU.';

  const updatedPayment = await db
    .update(payments)
    .set({
      gatewayTransactionId: callbackPayload.mihpayid || payment.gatewayTransactionId,
      gatewayReferenceId: callbackPayload.bank_ref_num || payment.gatewayReferenceId,
      paymentMethod: callbackPayload.mode || payment.paymentMethod || 'PAYU_HOSTED',
      status: nextPaymentStatus,
      signatureVerified,
      responseHash: callbackPayload.hash || null,
      errorCode: isSuccess ? null : callbackPayload.error || 'PAYU_FAILED',
      errorMessage,
      rawGatewayLogJson: JSON.stringify(rawPayload),
      updatedAt: new Date(),
    })
    .where(eq(payments.id, payment.id))
    .returning();

  const currentTimeline = JSON.parse(order.timelineJson || '[]');
  currentTimeline.push({
    timestamp: new Date().toISOString(),
    actor: 'PayU India Callback Verifier',
    action: isSuccess
      ? 'Payment Verified & Captured (PayU Callback)'
      : 'PayU Payment Failed / Cancelled',
    status: nextOrderStatus,
    note: `${txnid} (mihpayid: ${callbackPayload.mihpayid || 'N/A'}) — Status: ${callbackStatus} · Reverse Hash Verified: ${signatureVerified}${errorMessage ? ` · ${errorMessage}` : ''}`,
  });

  const updatedOrder = await db
    .update(orders)
    .set({
      orderStatus: nextOrderStatus,
      paymentStatus: nextPaymentStatus,
      timelineJson: JSON.stringify(currentTimeline),
      updatedAt: new Date(),
    })
    .where(eq(orders.id, order.id))
    .returning();

  let updatedSession = session;
  if (session) {
    const sessRows = await db
      .update(checkoutSessions)
      .set({
        status: nextSessionStatus,
        completedAt: isSuccess ? new Date() : null,
      })
      .where(eq(checkoutSessions.id, session.id))
      .returning();
    updatedSession = sessRows[0];
  }

  if (isSuccess && order.paymentLinkId) {
    const linkRows = await db
      .select()
      .from(paymentLinks)
      .where(eq(paymentLinks.id, order.paymentLinkId));
    const pLink = linkRows[0];
    if (pLink) {
      const newCount = pLink.purchasesCount + 1;
      const newStatus = newCount >= pLink.maxPurchases ? 'Exhausted' : pLink.status;
      await db
        .update(paymentLinks)
        .set({
          purchasesCount: newCount,
          status: newStatus,
          updatedAt: new Date(),
        })
        .where(eq(paymentLinks.id, pLink.id));

      const prodRows = await db
        .select()
        .from(products)
        .where(eq(products.id, pLink.productId));
      if (prodRows[0]) {
        let orderedQty = 1;
        try {
          const parsedItems = JSON.parse(order.itemsJson || '[]');
          orderedQty = Number(parsedItems[0]?.quantity || 1);
        } catch {
          orderedQty = 1;
        }
        await db
          .update(products)
          .set({
            stockQuantity: Math.max(0, prodRows[0].stockQuantity - orderedQty),
          })
          .where(eq(products.id, prodRows[0].id));
      }
    }
  }

  if (isSuccess && order.customerId) {
    const custRows = await db
      .select()
      .from(customers)
      .where(eq(customers.id, order.customerId));
    if (custRows[0]) {
      await db
        .update(customers)
        .set({
          totalSpentPaise: custRows[0].totalSpentPaise + order.totalAmountPaise,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, order.customerId));
    }
  }

  const webhookEvent = isSuccess ? 'payment.success' : 'payment.failed';
  await WebhookService.dispatchEvent(webhookEvent, {
    transactionId: txnid,
    orderNumber: order.orderNumber,
    gateway: 'PAYU',
    gatewayTransactionId: callbackPayload.mihpayid || null,
    paymentMethod: callbackPayload.mode || 'PAYU_HOSTED',
    amountPaise: order.totalAmountPaise,
    currency: order.currency,
    signatureVerified,
    isPrivateLinkOrder: order.isPrivateLinkOrder,
  });

  await NotificationService.sendAndLog({
    eventType: webhookEvent,
    recipientEmail: order.customerEmail,
    customerName: order.customerName,
    orderNumber: order.orderNumber,
    amountFormatted: `₹${(order.totalAmountPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
    transactionId: txnid,
    gatewayName: `PAYU (${callbackPayload.mode || 'Hosted Checkout'})`,
    extraNote: isSuccess
      ? `PayU Reference: ${callbackPayload.mihpayid || txnid} · Reverse SHA-512 Hash Verified`
      : `PayU Error: ${errorMessage}`,
  });

  return {
    verified: signatureVerified,
    status: isSuccess ? 'success' : 'failure',
    payment: updatedPayment[0],
    order: updatedOrder[0],
    checkoutSession: updatedSession,
    redirectPath,
  };
}

export async function handlePayGlocalCallback(
  rawPayload: Record<string, any>,
  headers: Record<string, any> = {}
) {
  await ensureSeeded();
  const gateways = await db
    .select()
    .from(paymentGateways)
    .where(eq(paymentGateways.code, 'PAYGLOCAL'));
  const gateway = gateways[0];
  const pgConfig = resolvePayGlocalCredentials(gateway);

  const xGlToken = String(
    rawPayload['x-gl-token'] ||
      rawPayload.token ||
      headers['x-gl-token'] ||
      headers['x-gl-token-external'] ||
      ''
  ).trim();

  let tokenClaims: Record<string, any> = {};
  let tokenSignatureVerified = false;
  if (xGlToken) {
    const decoded = await PayGlocalAdapter.verifyOrDecodeCallbackToken(
      xGlToken,
      pgConfig.payglocalPublicKeyPem
    );
    tokenSignatureVerified = decoded.verified;
    tokenClaims = decoded.payload || {};
  }

  let gid = String(
    tokenClaims.gid || rawPayload.gid || rawPayload.glId || ''
  ).trim();
  let txnid = String(
    tokenClaims.merchantTxnId || rawPayload.merchantTxnId || rawPayload.txnid || ''
  ).trim();
  let pgStatus = String(
    tokenClaims.status || rawPayload.status || ''
  )
    .trim()
    .toUpperCase();

  // Locate internal payment record by txnid or gid
  const allPayRows = await db.select().from(payments);
  const payment =
    (txnid ? allPayRows.find((p) => p.transactionId === txnid) : undefined) ||
    (gid ? allPayRows.find((p) => p.gatewayTransactionId === gid) : undefined);

  if (!payment) {
    throw new Error(`PayGlocal payment transaction (${txnid || gid || 'unknown'}) not found.`);
  }
  txnid = payment.transactionId;
  gid = gid || payment.gatewayTransactionId || '';

  // Double-verify live status against PayGlocal Status API when gid & private key exist
  let statusApiPayload: Record<string, any> | null = null;
  if (gid && pgConfig.merchantId && pgConfig.merchantPrivateKeyPem && (pgConfig.privateKeyId || pgConfig.publicKeyId)) {
    try {
      statusApiPayload = await PayGlocalAdapter.fetchPaymentStatus(gid, pgConfig);
      const apiStatus = String(
        statusApiPayload?.data?.status || statusApiPayload?.status || ''
      )
        .trim()
        .toUpperCase();
      if (apiStatus) {
        pgStatus = apiStatus;
        tokenSignatureVerified = true;
      }
    } catch {
      // keep JWT status if status query fails transiently
    }
  }

  const foundOrders = await db.select().from(orders).where(eq(orders.id, payment.orderId));
  const order = foundOrders[0];
  if (!order) {
    throw new Error(`Order for PayGlocal payment ${txnid} not found.`);
  }

  const foundSessions = payment.checkoutSessionId
    ? await db
        .select()
        .from(checkoutSessions)
        .where(eq(checkoutSessions.id, payment.checkoutSessionId))
    : [];
  const session = foundSessions[0] || null;

  const successStatuses = new Set([
    'SENT_FOR_CAPTURE',
    'CAPTURED',
    'SUCCESS',
    'COMPLETED',
    'SETTLED',
    'AUTHORIZED',
  ]);
  const pendingStatuses = new Set(['INITIATED', 'INTERIM', 'PENDING', 'IN_PROGRESS']);

  const isSuccess = successStatuses.has(pgStatus);
  const isPending = !isSuccess && pendingStatuses.has(pgStatus);

  const linkToken = order.paymentLinkToken || '';
  const sessionToken = session?.sessionToken || 'public_storefront';
  const redirectPath = linkToken
    ? `/pay/${encodeURIComponent(linkToken)}?payglocal_txnid=${encodeURIComponent(txnid)}&payglocal_status=${isSuccess ? 'success' : isPending ? 'pending' : 'failure'}`
    : `/checkout/${encodeURIComponent(sessionToken)}?payglocal_txnid=${encodeURIComponent(txnid)}&payglocal_status=${isSuccess ? 'success' : isPending ? 'pending' : 'failure'}`;

  if (payment.status === 'Captured') {
    return {
      verified: true,
      status: 'success',
      payment,
      order,
      checkoutSession: session,
      redirectPath,
    };
  }

  const nextPaymentStatus = isSuccess ? 'Captured' : isPending ? 'Pending' : 'Failed';
  const nextOrderStatus = isSuccess
    ? 'Paid'
    : isPending
    ? 'Payment Initiated'
    : 'Payment Failed';
  const nextSessionStatus = isSuccess
    ? 'Completed'
    : isPending
    ? 'Processing'
    : 'Open';

  const errorMessage =
    isSuccess || isPending
      ? null
      : `PayGlocal returned status "${pgStatus || 'FAILED'}"`;

  const updatedPayment = await db
    .update(payments)
    .set({
      gatewayTransactionId: gid || payment.gatewayTransactionId,
      gatewayReferenceId: String(
        tokenClaims.paymentMethod || statusApiPayload?.data?.paymentMethod || 'PAYGLOCAL'
      ),
      status: nextPaymentStatus,
      signatureVerified: tokenSignatureVerified,
      responseHash: xGlToken ? `${xGlToken.slice(0, 64)}...` : null,
      errorCode: isSuccess || isPending ? null : pgStatus || 'PAYGLOCAL_FAILED',
      errorMessage,
      rawGatewayLogJson: JSON.stringify({
        rawPayload,
        tokenClaims,
        statusApiPayload,
      }),
      updatedAt: new Date(),
    })
    .where(eq(payments.id, payment.id))
    .returning();

  const currentTimeline = JSON.parse(order.timelineJson || '[]');
  currentTimeline.push({
    timestamp: new Date().toISOString(),
    actor: 'PayGlocal Callback Verifier',
    action: isSuccess
      ? 'Payment Verified & Captured (PayGlocal)'
      : isPending
      ? 'PayGlocal Payment Pending'
      : 'PayGlocal Payment Failed / Declined',
    status: nextOrderStatus,
    note: `${txnid} (GID: ${gid || 'N/A'}) — Status: ${pgStatus || 'UNKNOWN'} · Verified: ${tokenSignatureVerified}`,
  });

  const updatedOrder = await db
    .update(orders)
    .set({
      orderStatus: nextOrderStatus,
      paymentStatus: nextPaymentStatus,
      timelineJson: JSON.stringify(currentTimeline),
      updatedAt: new Date(),
    })
    .where(eq(orders.id, order.id))
    .returning();

  let updatedSession = session;
  if (session) {
    const sessRows = await db
      .update(checkoutSessions)
      .set({
        status: nextSessionStatus,
        completedAt: isSuccess ? new Date() : null,
      })
      .where(eq(checkoutSessions.id, session.id))
      .returning();
    updatedSession = sessRows[0];
  }

  if (isSuccess && order.paymentLinkId) {
    const linkRows = await db
      .select()
      .from(paymentLinks)
      .where(eq(paymentLinks.id, order.paymentLinkId));
    const pLink = linkRows[0];
    if (pLink) {
      const newCount = pLink.purchasesCount + 1;
      const newStatus = newCount >= pLink.maxPurchases ? 'Exhausted' : pLink.status;
      await db
        .update(paymentLinks)
        .set({
          purchasesCount: newCount,
          status: newStatus,
          updatedAt: new Date(),
        })
        .where(eq(paymentLinks.id, pLink.id));
    }
  }

  if (isSuccess && order.customerId) {
    const custRows = await db
      .select()
      .from(customers)
      .where(eq(customers.id, order.customerId));
    if (custRows[0]) {
      await db
        .update(customers)
        .set({
          totalSpentPaise: custRows[0].totalSpentPaise + order.totalAmountPaise,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, order.customerId));
    }
  }

  const webhookEvent = isSuccess
    ? 'payment.success'
    : isPending
    ? 'payment.pending'
    : 'payment.failed';
  await WebhookService.dispatchEvent(webhookEvent, {
    transactionId: txnid,
    orderNumber: order.orderNumber,
    gateway: 'PAYGLOCAL',
    gatewayTransactionId: gid || null,
    amountPaise: order.totalAmountPaise,
    currency: order.currency,
    signatureVerified: tokenSignatureVerified,
  });

  await NotificationService.sendAndLog({
    eventType: webhookEvent,
    recipientEmail: order.customerEmail,
    customerName: order.customerName,
    orderNumber: order.orderNumber,
    amountFormatted: `₹${(order.totalAmountPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
    transactionId: txnid,
    gatewayName: 'PAYGLOCAL',
    extraNote: isSuccess
      ? `PayGlocal GID: ${gid || txnid} · JWE/JWS Callback Verified`
      : `PayGlocal Status: ${pgStatus || 'FAILED'}`,
  });

  return {
    verified: tokenSignatureVerified,
    status: isSuccess ? 'success' : isPending ? 'pending' : 'failure',
    payment: updatedPayment[0],
    order: updatedOrder[0],
    checkoutSession: updatedSession,
    redirectPath,
  };
}

export async function handleZohoCallback(
  rawPayload: Record<string, any>,
  rawBody?: string,
  headers: Record<string, any> = {}
) {
  await ensureSeeded();
  const gateways = await db
    .select()
    .from(paymentGateways)
    .where(eq(paymentGateways.code, 'ZOHO_PAYMENTS'));
  const gateway = gateways[0];
  const zohoConfig = resolveZohoCredentials(gateway);

  // Extract webhook vs return URL fields
  const eventType = String(rawPayload.event_type || '').toLowerCase();
  const rawEventObj =
    rawPayload.event_object?.payment ||
    rawPayload.event_object?.payments ||
    rawPayload.event_object?.payment_link ||
    rawPayload.event_object?.payment_links ||
    rawPayload.payment ||
    rawPayload.payments ||
    rawPayload.payment_link ||
    rawPayload.payment_links ||
    rawPayload;
  const eventObj = Array.isArray(rawEventObj) ? rawEventObj[0] || rawPayload : rawEventObj;

  let txnid = String(
    rawPayload.txnid ||
      eventObj?.reference_id ||
      eventObj?.reference_number ||
      rawPayload.reference_id ||
      ''
  ).trim();
  let paymentLinkId = String(
    rawPayload.payment_link_id || eventObj?.payment_link_id || ''
  ).trim();
  let zohoPaymentId = String(
    rawPayload.payment_id || eventObj?.payment_id || ''
  ).trim();
  let zohoStatus = String(
    rawPayload.status || eventObj?.status || (eventType.includes('succeed') || eventType.includes('paid') ? 'paid' : '')
  )
    .trim()
    .toLowerCase();

  // Verify X-Zoho-Webhook-Signature header if webhook body arrived
  let signatureVerified = false;
  const sigHeader = String(
    headers['x-zoho-webhook-signature'] || headers['X-Zoho-Webhook-Signature'] || ''
  ).trim();
  if (sigHeader && rawBody && zohoConfig.webhookSecret) {
    signatureVerified = ZohoPaymentsAdapter.verifyWebhookSignature(
      rawBody,
      sigHeader,
      zohoConfig.webhookSecret
    );
    if (!signatureVerified) {
      throw new Error('Zoho Webhook X-Zoho-Webhook-Signature verification failed.');
    }
  } else if (rawPayload.signature && zohoPaymentId && zohoConfig.webhookSecret) {
    signatureVerified = ZohoPaymentsAdapter.verifyReturnSignature(
      zohoPaymentId,
      paymentLinkId || String(rawPayload.payments_session_id || ''),
      String(rawPayload.signature),
      zohoConfig.webhookSecret
    );
  }

  // Find internal payment record
  const allPayRows = await db.select().from(payments);
  const payment =
    (txnid ? allPayRows.find((p) => p.transactionId === txnid) : undefined) ||
    (paymentLinkId
      ? allPayRows.find((p) => p.gatewayTransactionId === paymentLinkId)
      : undefined) ||
    (zohoPaymentId
      ? allPayRows.find((p) => p.gatewayTransactionId === zohoPaymentId)
      : undefined);

  if (!payment) {
    throw new Error(
      `Zoho payment transaction (${txnid || paymentLinkId || zohoPaymentId || 'unknown'}) not found.`
    );
  }
  txnid = payment.transactionId;
  paymentLinkId = paymentLinkId || (payment.gatewayTransactionId || '');

  // Live verify with Zoho Payments API whenever OAuth refresh token is configured
  let apiStatusPayload: Record<string, any> | null = null;
  if (zohoConfig.refreshToken && zohoConfig.accountId) {
    try {
      if (zohoPaymentId) {
        apiStatusPayload = await ZohoPaymentsAdapter.fetchPaymentStatus(zohoPaymentId, zohoConfig);
        const rawFetchedPayment =
          apiStatusPayload?.payments || apiStatusPayload?.payment || apiStatusPayload?.data;
        const fetchedPayment = Array.isArray(rawFetchedPayment)
          ? rawFetchedPayment[0]
          : rawFetchedPayment;
        if (fetchedPayment?.status) {
          zohoStatus = String(fetchedPayment.status).toLowerCase();
          signatureVerified = true;
        }
      } else if (paymentLinkId) {
        apiStatusPayload = await ZohoPaymentsAdapter.fetchPaymentLinkStatus(
          paymentLinkId,
          zohoConfig
        );
        const rawFetchedLink =
          apiStatusPayload?.payment_links ||
          apiStatusPayload?.payment_link ||
          apiStatusPayload?.data;
        const fetchedLink = Array.isArray(rawFetchedLink) ? rawFetchedLink[0] : rawFetchedLink;
        if (fetchedLink) {
          if (fetchedLink.status) {
            zohoStatus = String(fetchedLink.status).toLowerCase();
          } else if (
            Number(fetchedLink.amount_paid || 0) > 0 &&
            Number(fetchedLink.amount_paid || 0) >= Number(fetchedLink.amount || 0)
          ) {
            zohoStatus = 'paid';
          }
          if (fetchedLink.payments?.[0]?.payment_id) {
            zohoPaymentId = String(fetchedLink.payments[0].payment_id);
          }
          signatureVerified = true;
        }
      }
    } catch {
      // Retain webhook/callback status if live poll encounters transient error
    }
  }

  const foundOrders = await db.select().from(orders).where(eq(orders.id, payment.orderId));
  const order = foundOrders[0];
  if (!order) {
    throw new Error(`Order for Zoho payment ${txnid} not found.`);
  }

  const foundSessions = payment.checkoutSessionId
    ? await db
        .select()
        .from(checkoutSessions)
        .where(eq(checkoutSessions.id, payment.checkoutSessionId))
    : [];
  const session = foundSessions[0] || null;

  const successStates = new Set([
    'succeeded',
    'paid',
    'captured',
    'success',
    'completed',
    'authorized',
    'payment.succeeded',
    'payment_link.paid',
  ]);
  const pendingStates = new Set(['pending', 'active', 'created', 'initiated', 'processing']);

  const isSuccess =
    successStates.has(zohoStatus) ||
    eventType === 'payment.succeeded' ||
    eventType === 'payment_link.paid';
  const isPending = !isSuccess && pendingStates.has(zohoStatus);

  const linkToken = order.paymentLinkToken || '';
  const sessionToken = session?.sessionToken || 'public_storefront';
  const redirectPath = linkToken
    ? `/pay/${encodeURIComponent(linkToken)}?zoho_txnid=${encodeURIComponent(txnid)}&zoho_status=${isSuccess ? 'success' : isPending ? 'pending' : 'failure'}`
    : `/checkout/${encodeURIComponent(sessionToken)}?zoho_txnid=${encodeURIComponent(txnid)}&zoho_status=${isSuccess ? 'success' : isPending ? 'pending' : 'failure'}`;

  if (payment.status === 'Captured') {
    return {
      verified: true,
      status: 'success',
      payment,
      order,
      checkoutSession: session,
      redirectPath,
    };
  }

  const nextPaymentStatus = isSuccess ? 'Captured' : isPending ? 'Pending' : 'Failed';
  const nextOrderStatus = isSuccess
    ? 'Paid'
    : isPending
    ? 'Payment Initiated'
    : 'Payment Failed';
  const nextSessionStatus = isSuccess
    ? 'Completed'
    : isPending
    ? 'Processing'
    : 'Open';

  const errorMessage =
    isSuccess || isPending
      ? null
      : `Zoho Payments returned status "${zohoStatus || 'failed'}"`;

  const updatedPayment = await db
    .update(payments)
    .set({
      gatewayTransactionId: zohoPaymentId || paymentLinkId || payment.gatewayTransactionId,
      gatewayReferenceId: paymentLinkId || payment.gatewayReferenceId,
      status: nextPaymentStatus,
      signatureVerified,
      responseHash: sigHeader || (rawPayload.signature ? String(rawPayload.signature) : null),
      errorCode: isSuccess || isPending ? null : zohoStatus.toUpperCase() || 'ZOHO_FAILED',
      errorMessage,
      rawGatewayLogJson: JSON.stringify({
        rawPayload,
        apiStatusPayload,
      }),
      updatedAt: new Date(),
    })
    .where(eq(payments.id, payment.id))
    .returning();

  const currentTimeline = JSON.parse(order.timelineJson || '[]');
  currentTimeline.push({
    timestamp: new Date().toISOString(),
    actor: 'Zoho Payments Callback Verifier',
    action: isSuccess
      ? 'Payment Verified & Captured (Zoho Payments)'
      : isPending
      ? 'Zoho Payment Pending'
      : 'Zoho Payment Failed / Cancelled',
    status: nextOrderStatus,
    note: `${txnid} (Zoho ID: ${zohoPaymentId || paymentLinkId || 'N/A'}) — Status: ${zohoStatus || 'unknown'} · Verified: ${signatureVerified}`,
  });

  const updatedOrder = await db
    .update(orders)
    .set({
      orderStatus: nextOrderStatus,
      paymentStatus: nextPaymentStatus,
      timelineJson: JSON.stringify(currentTimeline),
      updatedAt: new Date(),
    })
    .where(eq(orders.id, order.id))
    .returning();

  let updatedSession = session;
  if (session) {
    const sessRows = await db
      .update(checkoutSessions)
      .set({
        status: nextSessionStatus,
        completedAt: isSuccess ? new Date() : null,
      })
      .where(eq(checkoutSessions.id, session.id))
      .returning();
    updatedSession = sessRows[0];
  }

  if (isSuccess && order.paymentLinkId) {
    const linkRows = await db
      .select()
      .from(paymentLinks)
      .where(eq(paymentLinks.id, order.paymentLinkId));
    const pLink = linkRows[0];
    if (pLink) {
      const newCount = pLink.purchasesCount + 1;
      const newStatus = newCount >= pLink.maxPurchases ? 'Exhausted' : pLink.status;
      await db
        .update(paymentLinks)
        .set({
          purchasesCount: newCount,
          status: newStatus,
          updatedAt: new Date(),
        })
        .where(eq(paymentLinks.id, pLink.id));
    }
  }

  if (isSuccess && order.customerId) {
    const custRows = await db
      .select()
      .from(customers)
      .where(eq(customers.id, order.customerId));
    if (custRows[0]) {
      await db
        .update(customers)
        .set({
          totalSpentPaise: custRows[0].totalSpentPaise + order.totalAmountPaise,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, order.customerId));
    }
  }

  const webhookEvent = isSuccess
    ? 'payment.success'
    : isPending
    ? 'payment.pending'
    : 'payment.failed';
  await WebhookService.dispatchEvent(webhookEvent, {
    transactionId: txnid,
    orderNumber: order.orderNumber,
    gateway: 'ZOHO_PAYMENTS',
    gatewayTransactionId: zohoPaymentId || paymentLinkId || null,
    amountPaise: order.totalAmountPaise,
    currency: order.currency,
    signatureVerified,
  });

  await NotificationService.sendAndLog({
    eventType: webhookEvent,
    recipientEmail: order.customerEmail,
    customerName: order.customerName,
    orderNumber: order.orderNumber,
    amountFormatted: `₹${(order.totalAmountPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
    transactionId: txnid,
    gatewayName: 'ZOHO_PAYMENTS',
    extraNote: isSuccess
      ? `Zoho Payment ID: ${zohoPaymentId || paymentLinkId || txnid} · Verified`
      : `Zoho Status: ${zohoStatus || 'FAILED'}`,
  });

  return {
    verified: signatureVerified,
    status: isSuccess ? 'success' : isPending ? 'pending' : 'failure',
    payment: updatedPayment[0],
    order: updatedOrder[0],
    checkoutSession: updatedSession,
    redirectPath,
  };
}

export async function handleEasebuzzCallback(rawPayload: Record<string, any>) {
  await ensureSeeded();
  const txnid = String(rawPayload.txnid || '').trim();
  if (!txnid) {
    throw new Error('Missing txnid in Easebuzz callback payload.');
  }

  const foundPayments = await db
    .select()
    .from(payments)
    .where(eq(payments.transactionId, txnid));
  const payment = foundPayments[0];
  if (!payment) {
    throw new Error(`Easebuzz payment transaction ${txnid} not found.`);
  }

  const foundOrders = await db.select().from(orders).where(eq(orders.id, payment.orderId));
  const order = foundOrders[0];
  if (!order) {
    throw new Error(`Order for Easebuzz payment ${txnid} not found.`);
  }

  const foundSessions = payment.checkoutSessionId
    ? await db
        .select()
        .from(checkoutSessions)
        .where(eq(checkoutSessions.id, payment.checkoutSessionId))
    : [];
  const session = foundSessions[0] || null;
  const redirectPath =
    order.isPrivateLinkOrder && order.paymentLinkToken
      ? `/pay/${order.paymentLinkToken}`
      : '/checkout';

  if (payment.status === 'Captured') {
    return {
      verified: true,
      alreadyProcessed: true,
      status: 'success',
      payment,
      order,
      checkoutSession: session,
      redirectPath,
    };
  }

  const gwRows = await db
    .select()
    .from(paymentGateways)
    .where(eq(paymentGateways.code, 'EASEBUZZ'));
  const gw = gwRows[0];
  const easebuzzConfig = resolveEasebuzzCredentials(gw);

  const verifyRes = EasebuzzIndiaAdapter.verifyCallbackHash(
    {
      key: String(rawPayload.key || easebuzzConfig.merchantKey),
      txnid,
      amount: String(rawPayload.amount || (payment.amountPaise / 100).toFixed(2)),
      productinfo: String(rawPayload.productinfo || order.orderNumber),
      firstname: String(rawPayload.firstname || order.customerName),
      email: String(rawPayload.email || order.customerEmail),
      status: String(rawPayload.status || ''),
      udf1: String(rawPayload.udf1 ?? ''),
      udf2: String(rawPayload.udf2 ?? ''),
      udf3: String(rawPayload.udf3 ?? ''),
      udf4: String(rawPayload.udf4 ?? ''),
      udf5: String(rawPayload.udf5 ?? ''),
      udf6: String(rawPayload.udf6 ?? ''),
      udf7: String(rawPayload.udf7 ?? ''),
      udf8: String(rawPayload.udf8 ?? ''),
      udf9: String(rawPayload.udf9 ?? ''),
      udf10: String(rawPayload.udf10 ?? ''),
      hash: String(rawPayload.hash || ''),
    },
    easebuzzConfig
  );

  const signatureVerified = verifyRes.isValid;
  const easebuzzStatus = String(rawPayload.status || '').toLowerCase();
  const isSuccess = easebuzzStatus === 'success' && signatureVerified;
  const isPending = easebuzzStatus === 'pending' && signatureVerified;

  const nextPaymentStatus = isSuccess ? 'Captured' : isPending ? 'Pending' : 'Failed';
  const nextOrderStatus = isSuccess
    ? 'Paid'
    : isPending
      ? 'Payment Initiated'
      : 'Payment Failed';
  const nextSessionStatus = isSuccess
    ? 'Completed'
    : isPending
      ? 'Processing'
      : 'Open';

  const easepayid = String(rawPayload.easepayid || payment.gatewayTransactionId || '').trim();
  const bankRefNum = String(rawPayload.bank_ref_num || '').trim();
  const mode = String(rawPayload.mode || payment.paymentMethod || 'HOSTED_CHECKOUT').trim();
  const errorMessage = !signatureVerified
    ? 'Easebuzz SHA-512 reverse response hash mismatch.'
    : isSuccess
      ? null
      : String(rawPayload.error_Message || rawPayload.error || 'Payment declined or cancelled by user.');

  const updatedPayment = await db
    .update(payments)
    .set({
      gatewayTransactionId: easepayid || null,
      gatewayReferenceId: bankRefNum || null,
      paymentMethod: mode,
      paymentInstrumentDetail: String(
        rawPayload.PG_TYPE || rawPayload.cardCategory || payment.paymentInstrumentDetail || 'Easebuzz Checkout'
      ),
      status: nextPaymentStatus,
      signatureVerified,
      responseHash: String(rawPayload.hash || ''),
      errorCode: isSuccess ? null : String(rawPayload.error || 'EASEBUZZ_DECLINED'),
      errorMessage,
      rawGatewayLogJson: JSON.stringify(rawPayload),
      updatedAt: new Date(),
    })
    .where(eq(payments.id, payment.id))
    .returning();

  const currentTimeline = JSON.parse(order.timelineJson || '[]');
  currentTimeline.push({
    timestamp: new Date().toISOString(),
    actor: 'Easebuzz India Callback Verifier',
    action: isSuccess
      ? 'Payment Verified & Captured (Easebuzz India PG)'
      : !signatureVerified
        ? 'Easebuzz Callback Rejected (Hash Mismatch)'
        : 'Easebuzz Payment Failed / Cancelled',
    status: nextOrderStatus,
    note: `${txnid} (easepayid: ${easepayid || 'N/A'}) — Status: ${easebuzzStatus} · SHA-512 Verified: ${signatureVerified}`,
  });

  const updatedOrder = await db
    .update(orders)
    .set({
      orderStatus: nextOrderStatus,
      paymentStatus: nextPaymentStatus,
      timelineJson: JSON.stringify(currentTimeline),
      updatedAt: new Date(),
    })
    .where(eq(orders.id, order.id))
    .returning();

  let updatedSession = session;
  if (session) {
    const sessRows = await db
      .update(checkoutSessions)
      .set({
        status: nextSessionStatus,
        completedAt: isSuccess ? new Date() : null,
      })
      .where(eq(checkoutSessions.id, session.id))
      .returning();
    updatedSession = sessRows[0];
  }

  if (isSuccess && order.paymentLinkId) {
    const linkRows = await db
      .select()
      .from(paymentLinks)
      .where(eq(paymentLinks.id, order.paymentLinkId));
    const pLink = linkRows[0];
    if (pLink) {
      const newCount = pLink.purchasesCount + 1;
      const newStatus = newCount >= pLink.maxPurchases ? 'Exhausted' : pLink.status;
      await db
        .update(paymentLinks)
        .set({
          purchasesCount: newCount,
          status: newStatus,
          updatedAt: new Date(),
        })
        .where(eq(paymentLinks.id, pLink.id));
    }
  }

  if (isSuccess && order.customerId) {
    const custRows = await db
      .select()
      .from(customers)
      .where(eq(customers.id, order.customerId));
    if (custRows[0]) {
      await db
        .update(customers)
        .set({
          totalSpentPaise: custRows[0].totalSpentPaise + order.totalAmountPaise,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, order.customerId));
    }
  }

  const webhookEvent = isSuccess
    ? 'payment.success'
    : isPending
      ? 'payment.pending'
      : 'payment.failed';
  await WebhookService.dispatchEvent(webhookEvent, {
    transactionId: txnid,
    orderNumber: order.orderNumber,
    gateway: 'EASEBUZZ',
    gatewayTransactionId: easepayid,
    paymentMethod: mode,
    amountPaise: order.totalAmountPaise,
    currency: order.currency,
    signatureVerified,
  });

  await NotificationService.sendAndLog({
    eventType: webhookEvent,
    recipientEmail: order.customerEmail,
    customerName: order.customerName,
    orderNumber: order.orderNumber,
    amountFormatted: `₹${(order.totalAmountPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
    transactionId: txnid,
    gatewayName: `EASEBUZZ (${mode})`,
    extraNote: isSuccess
      ? `Easebuzz ID: ${easepayid} · SHA-512 Verified`
      : `Reason: ${errorMessage || 'Payment Failed'}`,
  });

  return {
    verified: signatureVerified,
    status: isSuccess ? 'success' : isPending ? 'pending' : 'failure',
    payment: updatedPayment[0],
    order: updatedOrder[0],
    checkoutSession: updatedSession,
    redirectPath,
  };
}

export async function handlePayPalCallback(
  rawPayload: Record<string, any>,
  rawBody?: string,
  headers: Record<string, any> = {},
  isCancel = false
) {
  await ensureSeeded();
  const gateways = await db
    .select()
    .from(paymentGateways)
    .where(eq(paymentGateways.code, 'PAYPAL'));
  const gateway = gateways[0];
  const paypalConfig = resolvePayPalCredentials(gateway);

  const eventType = String(rawPayload.event_type || '').toUpperCase();
  const resource = rawPayload.resource || {};

  let txnid = String(
    rawPayload.txnid ||
      resource.custom_id ||
      resource.reference_id ||
      resource.purchase_units?.[0]?.custom_id ||
      resource.purchase_units?.[0]?.reference_id ||
      ''
  ).trim();

  let paypalOrderId = String(
    rawPayload.token ||
      rawPayload.paypalOrderId ||
      resource.supplementary_data?.related_ids?.order_id ||
      (eventType.startsWith('CHECKOUT.ORDER.') ? resource.id : '') ||
      ''
  ).trim();

  let captureId = String(
    eventType.startsWith('PAYMENT.CAPTURE.') ? resource.id || '' : ''
  ).trim();

  const isWebhook = Boolean(eventType);
  let webhookSignatureVerified = false;
  if (isWebhook && paypalConfig.webhookId) {
    webhookSignatureVerified = await PayPalAdapter.verifyWebhookSignature(
      headers,
      rawBody || rawPayload,
      paypalConfig
    );
    if (!webhookSignatureVerified) {
      throw new Error('PayPal Webhook cryptographic signature verification failed.');
    }
  }

  // Locate internal payment record
  const allPayRows = await db.select().from(payments);
  const payment =
    (txnid ? allPayRows.find((p) => p.transactionId === txnid) : undefined) ||
    (paypalOrderId
      ? allPayRows.find((p) => p.gatewayTransactionId === paypalOrderId)
      : undefined) ||
    (captureId ? allPayRows.find((p) => p.gatewayReferenceId === captureId) : undefined);

  if (!payment) {
    throw new Error(
      `PayPal payment transaction (${txnid || paypalOrderId || captureId || 'unknown'}) not found.`
    );
  }

  txnid = payment.transactionId;
  paypalOrderId = paypalOrderId || payment.gatewayTransactionId || '';

  const foundOrders = await db.select().from(orders).where(eq(orders.id, payment.orderId));
  const order = foundOrders[0];
  if (!order) {
    throw new Error(`Order for PayPal payment ${txnid} not found.`);
  }

  const foundSessions = payment.checkoutSessionId
    ? await db
        .select()
        .from(checkoutSessions)
        .where(eq(checkoutSessions.id, payment.checkoutSessionId))
    : [];
  const session = foundSessions[0] || null;

  const linkToken = order.paymentLinkToken || '';
  const sessionToken = session?.sessionToken || 'public_storefront';

  if (payment.status === 'Captured') {
    const redirectPath = linkToken
      ? `/pay/${encodeURIComponent(linkToken)}?paypal_txnid=${encodeURIComponent(txnid)}&paypal_status=success`
      : `/checkout/${encodeURIComponent(sessionToken)}?paypal_txnid=${encodeURIComponent(txnid)}&paypal_status=success`;
    return {
      verified: true,
      status: 'success',
      payment,
      order,
      checkoutSession: session,
      redirectPath,
    };
  }

  let isSuccess = false;
  let isPending = false;
  let signatureVerified = webhookSignatureVerified;
  let paypalApiResult: any = null;
  let statusLabel = 'FAILED';
  let errorMessage: string | null = null;

  if (isCancel) {
    statusLabel = 'CANCELLED';
    errorMessage = 'Payment was cancelled by customer on PayPal Checkout.';
  } else if (isWebhook) {
    if (eventType === 'CHECKOUT.ORDER.APPROVED' && paypalOrderId) {
      paypalApiResult = await PayPalAdapter.captureOrder(paypalOrderId, paypalConfig);
      captureId = paypalApiResult.captureId || captureId;
      statusLabel = paypalApiResult.captureStatus || paypalApiResult.orderStatus;
      isSuccess = statusLabel === 'COMPLETED';
      isPending = statusLabel === 'PENDING';
      signatureVerified = true;
    } else if (paypalOrderId) {
      // Authoritatively verify order status directly from PayPal Orders v2 API
      paypalApiResult = await PayPalAdapter.getOrder(paypalOrderId, paypalConfig);
      captureId = paypalApiResult.captureId || captureId;
      statusLabel = paypalApiResult.captureStatus || paypalApiResult.orderStatus;
      isSuccess = statusLabel === 'COMPLETED';
      isPending = statusLabel === 'PENDING' || statusLabel === 'APPROVED';
      signatureVerified = true;
    } else if (webhookSignatureVerified) {
      statusLabel = String(resource.status || eventType).toUpperCase();
      isSuccess = eventType === 'PAYMENT.CAPTURE.COMPLETED' || statusLabel === 'COMPLETED';
      isPending = eventType === 'PAYMENT.CAPTURE.PENDING' || statusLabel === 'PENDING';
    }
    if (!isSuccess && !isPending) {
      errorMessage = `PayPal webhook status: ${statusLabel}`;
    }
  } else {
    // Customer return URL (/api/v1/callbacks/paypal?txnid=...&token=<paypalOrderId>)
    if (!paypalOrderId) {
      throw new Error('Missing PayPal Order token on return callback.');
    }
    paypalApiResult = await PayPalAdapter.captureOrder(paypalOrderId, paypalConfig);
    captureId = paypalApiResult.captureId || captureId;
    statusLabel = paypalApiResult.captureStatus || paypalApiResult.orderStatus;
    isSuccess =
      paypalApiResult.orderStatus === 'COMPLETED' || paypalApiResult.captureStatus === 'COMPLETED';
    isPending = !isSuccess && (statusLabel === 'PENDING' || statusLabel === 'APPROVED');
    signatureVerified = true;
    if (!isSuccess && !isPending) {
      errorMessage = `PayPal capture returned status "${statusLabel}"`;
    }
  }

  const nextPaymentStatus = isSuccess ? 'Captured' : isPending ? 'Pending' : 'Failed';
  const nextOrderStatus = isSuccess
    ? 'Paid'
    : isPending
      ? 'Payment Initiated'
      : 'Payment Failed';
  const nextSessionStatus = isSuccess ? 'Completed' : isPending ? 'Processing' : 'Open';

  const updatedPayment = await db
    .update(payments)
    .set({
      gatewayTransactionId: paypalOrderId || payment.gatewayTransactionId,
      gatewayReferenceId: captureId || paypalOrderId || payment.gatewayReferenceId,
      status: nextPaymentStatus,
      signatureVerified,
      responseHash:
        captureId ||
        String(headers['paypal-transmission-sig'] || '').slice(0, 64) ||
        null,
      errorCode: isSuccess || isPending ? null : statusLabel,
      errorMessage,
      rawGatewayLogJson: JSON.stringify({
        gateway: 'PAYPAL',
        environment: paypalConfig.environment,
        paypalOrderId,
        captureId,
        statusLabel,
        paypalApiResult,
        rawPayload,
      }),
      updatedAt: new Date(),
    })
    .where(eq(payments.id, payment.id))
    .returning();

  const currentTimeline = JSON.parse(order.timelineJson || '[]');
  currentTimeline.push({
    timestamp: new Date().toISOString(),
    actor: isWebhook ? 'PayPal Webhook Verifier' : 'PayPal Orders v2 Capture',
    action: isSuccess
      ? 'Payment Verified & Captured (PayPal)'
      : isPending
        ? 'PayPal Payment Pending'
        : isCancel
          ? 'PayPal Checkout Cancelled by Customer'
          : 'PayPal Payment Failed',
    status: nextOrderStatus,
    note: `${txnid} · PayPal Order: ${paypalOrderId || 'N/A'}${captureId ? ` · Capture ID: ${captureId}` : ''} · Status: ${statusLabel}`,
  });

  const updatedOrder = await db
    .update(orders)
    .set({
      orderStatus: nextOrderStatus,
      paymentStatus: nextPaymentStatus,
      timelineJson: JSON.stringify(currentTimeline),
      updatedAt: new Date(),
    })
    .where(eq(orders.id, order.id))
    .returning();

  let updatedSession = session;
  if (session) {
    const sessRows = await db
      .update(checkoutSessions)
      .set({
        status: nextSessionStatus,
        completedAt: isSuccess ? new Date() : null,
      })
      .where(eq(checkoutSessions.id, session.id))
      .returning();
    updatedSession = sessRows[0];
  }

  if (isSuccess && order.paymentLinkId) {
    const linkRows = await db
      .select()
      .from(paymentLinks)
      .where(eq(paymentLinks.id, order.paymentLinkId));
    const pLink = linkRows[0];
    if (pLink) {
      const newCount = pLink.purchasesCount + 1;
      const newStatus = newCount >= pLink.maxPurchases ? 'Exhausted' : pLink.status;
      await db
        .update(paymentLinks)
        .set({
          purchasesCount: newCount,
          status: newStatus,
          updatedAt: new Date(),
        })
        .where(eq(paymentLinks.id, pLink.id));
    }
  }

  if (isSuccess && order.customerId) {
    const custRows = await db
      .select()
      .from(customers)
      .where(eq(customers.id, order.customerId));
    if (custRows[0]) {
      await db
        .update(customers)
        .set({
          totalSpentPaise: custRows[0].totalSpentPaise + order.totalAmountPaise,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, order.customerId));
    }
  }

  const webhookEvent = isSuccess
    ? 'payment.success'
    : isPending
      ? 'payment.pending'
      : 'payment.failed';
  await WebhookService.dispatchEvent(webhookEvent, {
    transactionId: txnid,
    orderNumber: order.orderNumber,
    gateway: 'PAYPAL',
    gatewayTransactionId: paypalOrderId || null,
    captureId: captureId || null,
    amountPaise: order.totalAmountPaise,
    currency: order.currency,
    signatureVerified,
  });

  await NotificationService.sendAndLog({
    eventType: webhookEvent,
    recipientEmail: order.customerEmail,
    customerName: order.customerName,
    orderNumber: order.orderNumber,
    amountFormatted: `₹${(order.totalAmountPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
    transactionId: txnid,
    gatewayName: 'PAYPAL',
    extraNote: isSuccess
      ? `PayPal Order: ${paypalOrderId} · Capture: ${captureId || 'Completed'} · Verified`
      : `Reason: ${errorMessage || statusLabel}`,
  });

  const statusQuery = isSuccess ? 'success' : isPending ? 'pending' : isCancel ? 'cancelled' : 'failure';
  const errQuery = errorMessage ? `&paypal_error=${encodeURIComponent(errorMessage)}` : '';
  const redirectPath = linkToken
    ? `/pay/${encodeURIComponent(linkToken)}?paypal_txnid=${encodeURIComponent(txnid)}&paypal_status=${statusQuery}${errQuery}`
    : `/checkout/${encodeURIComponent(sessionToken)}?paypal_txnid=${encodeURIComponent(txnid)}&paypal_status=${statusQuery}${errQuery}`;

  return {
    verified: signatureVerified,
    status: statusQuery,
    payment: updatedPayment[0],
    order: updatedOrder[0],
    checkoutSession: updatedSession,
    redirectPath,
  };
}



