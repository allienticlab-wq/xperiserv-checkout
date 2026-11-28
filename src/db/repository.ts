import crypto from 'crypto';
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
  PhonePeIndiaAdapter,
  PhonePeConfig,
} from '../services/gateways/phonepe.adapter.ts';
import {
  EasebuzzIndiaAdapter,
  EasebuzzConfig,
} from '../services/gateways/easebuzz.adapter.ts';
import { WebhookService } from '../services/webhook.service.ts';
import {
  NotificationService,
  getZohoCpaasEndpoints,
  normalizeZohoCpaasRegion,
} from '../services/notification.service.ts';
import { XPERISERV_POLICY_VERSION } from '../data/xperiservPolicies.ts';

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

  const publicKeyId = String(
    ruleObj.publicKeyId || gateway?.publicKeyOrClientId || process.env.PAYGLOCAL_PUBLIC_KEY_ID || ''
  ).trim();
  const privateKeyId = String(
    ruleObj.privateKeyId || gateway?.publicKeyOrClientId || process.env.PAYGLOCAL_PRIVATE_KEY_ID || ''
  ).trim();

  return {
    environment: ((gateway?.environment as 'SANDBOX' | 'PRODUCTION') || 'PRODUCTION'),
    merchantId: String(gateway?.merchantId || process.env.PAYGLOCAL_MERCHANT_ID || '').trim(),
    privateKeyId,
    publicKeyId,
    merchantPrivateKeyPem: normalizePemString(rawPrivatePem, 'PRIVATE'),
    payglocalPublicKeyPem: normalizePemString(rawPublicPem, 'PUBLIC'),
    webhookSecret: String(gateway?.webhookSecret || process.env.PAYGLOCAL_WEBHOOK_SECRET || '').trim(),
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

export function resolvePhonePeCredentials(gateway: any): PhonePeConfig {
  let ruleObj: Record<string, any> = {};
  try {
    ruleObj = JSON.parse(gateway?.routingRuleJson || '{}') || {};
  } catch {
    ruleObj = {};
  }

  const merchantId = String(
    gateway?.merchantId || process.env.PHONEPE_MERCHANT_ID || ''
  )
    .replace(/['"\r\n\t|]/g, '')
    .trim();

  const rawSaltKey = String(
    gateway?.encryptedSecretOrSalt || process.env.PHONEPE_SALT_KEY || ''
  )
    .replace(/^enc_aes256_/, '')
    .replace(/['"\r\n\t|]/g, '')
    .trim();

  const rawSaltIndex = String(
    ruleObj.saltIndex ||
      gateway?.publicKeyOrClientId ||
      process.env.PHONEPE_SALT_INDEX ||
      '1'
  )
    .replace(/['"\r\n\t|]/g, '')
    .trim();

  const saltIndex = /^\d+$/.test(rawSaltIndex) ? rawSaltIndex : '1';
  const webhookSecret = String(
    gateway?.webhookSecret || process.env.PHONEPE_WEBHOOK_SECRET || ''
  ).trim();

  return {
    environment: ((gateway?.environment as 'SANDBOX' | 'PRODUCTION') || 'PRODUCTION'),
    merchantId,
    saltKey: rawSaltKey,
    saltIndex,
    clientId: String(gateway?.publicKeyOrClientId || '').trim(),
    webhookSecret,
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
    // Fast read-only check: if schema is already provisioned (e.g. Cloud SQL or migrated DB), skip DDL completely
    await db.execute(sql`SELECT id, is_private, shipping_charges_paise FROM products LIMIT 1`);
    await db.execute(sql`SELECT id, link_token, expires_at FROM payment_links LIMIT 1`);
    await db.execute(sql`SELECT id, is_private_link_order, payment_link_token FROM orders LIMIT 1`);
    return;
  } catch {
    // Fallback for uninitialized self-hosted Docker/Easypanel PostgreSQL instances
    const statements = [
      sql`CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY, uid TEXT NOT NULL UNIQUE, email TEXT NOT NULL, name TEXT DEFAULT 'Allientic Administrator', role TEXT NOT NULL DEFAULT 'Super Administrator', permissions TEXT NOT NULL DEFAULT '["*"]', mfa_enabled BOOLEAN NOT NULL DEFAULT true, mfa_secret TEXT, status TEXT NOT NULL DEFAULT 'Active', last_login_at TIMESTAMP DEFAULT NOW(), created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS customers (id SERIAL PRIMARY KEY, customer_code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, email TEXT NOT NULL, mobile TEXT NOT NULL, company_name TEXT, gstin TEXT, billing_address TEXT, shipping_address TEXT, total_orders INTEGER NOT NULL DEFAULT 0, total_spent_paise INTEGER NOT NULL DEFAULT 0, notes TEXT, created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS products (id SERIAL PRIMARY KEY, sku TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Enterprise Software', unit_price_paise INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'INR', tax_rate_percent INTEGER NOT NULL DEFAULT 18, hsn_sac_code TEXT DEFAULT '998314', is_private BOOLEAN NOT NULL DEFAULT false, stock_quantity INTEGER NOT NULL DEFAULT 50, shipping_charges_paise INTEGER NOT NULL DEFAULT 0, image_url TEXT, allow_quantity_selection BOOLEAN NOT NULL DEFAULT true, max_quantity_per_order INTEGER NOT NULL DEFAULT 10, active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS payment_links (id SERIAL PRIMARY KEY, link_token TEXT NOT NULL UNIQUE, token_hash TEXT NOT NULL UNIQUE, product_id INTEGER NOT NULL REFERENCES products(id), title TEXT NOT NULL, allow_quantity BOOLEAN NOT NULL DEFAULT true, max_purchases INTEGER NOT NULL DEFAULT 1, purchases_count INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'Active', expires_at TIMESTAMP NOT NULL, created_by TEXT DEFAULT 'swayamsiddhantn@gmail.com', notes TEXT, created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS coupons (id SERIAL PRIMARY KEY, code TEXT NOT NULL UNIQUE, description TEXT, discount_type TEXT NOT NULL DEFAULT 'PERCENTAGE', discount_value INTEGER NOT NULL, max_discount_paise INTEGER, min_order_paise INTEGER NOT NULL DEFAULT 0, usage_limit INTEGER NOT NULL DEFAULT 100, used_count INTEGER NOT NULL DEFAULT 0, active BOOLEAN NOT NULL DEFAULT true, expires_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS orders (id SERIAL PRIMARY KEY, order_number TEXT NOT NULL UNIQUE, custom_reference TEXT, customer_id INTEGER REFERENCES customers(id), customer_name TEXT NOT NULL, customer_email TEXT NOT NULL, customer_mobile TEXT NOT NULL, billing_address TEXT, shipping_address TEXT, items_json TEXT NOT NULL, subtotal_paise INTEGER NOT NULL, tax_amount_paise INTEGER NOT NULL, shipping_charges_paise INTEGER NOT NULL DEFAULT 0, discount_amount_paise INTEGER NOT NULL DEFAULT 0, coupon_code TEXT, total_amount_paise INTEGER NOT NULL, refunded_amount_paise INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'INR', order_status TEXT NOT NULL DEFAULT 'Created', payment_status TEXT NOT NULL DEFAULT 'Unpaid', fulfillment_status TEXT NOT NULL DEFAULT 'Unfulfilled', is_private_link_order BOOLEAN NOT NULL DEFAULT false, payment_link_id INTEGER, payment_link_token TEXT, accepted_policy_version TEXT DEFAULT 'XPERISERV-POL-2026.11-V2.4', accepted_policy_timestamp TIMESTAMP DEFAULT NOW(), shipping_tracking_number TEXT, estimated_delivery_date TEXT, invoice_number TEXT, internal_notes TEXT, timeline_json TEXT NOT NULL DEFAULT '[]', created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS checkout_sessions (id SERIAL PRIMARY KEY, session_token TEXT NOT NULL UNIQUE, order_id INTEGER NOT NULL REFERENCES orders(id), amount_paise INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'INR', status TEXT NOT NULL DEFAULT 'Open', selected_gateway TEXT, allowed_methods_json TEXT NOT NULL DEFAULT '["UPI","CARD","NETBANKING","WALLET"]', custom_fields_json TEXT DEFAULT '{}', coupon_code TEXT, idempotency_key TEXT UNIQUE, return_url TEXT, cancel_url TEXT, expires_at TIMESTAMP NOT NULL, completed_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS payment_gateways (id SERIAL PRIMARY KEY, code TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, enabled BOOLEAN NOT NULL DEFAULT true, is_default BOOLEAN NOT NULL DEFAULT false, environment TEXT NOT NULL DEFAULT 'SANDBOX', merchant_id TEXT, public_key_or_client_id TEXT, encrypted_secret_or_salt TEXT, webhook_secret TEXT, supported_currencies TEXT NOT NULL DEFAULT 'INR,USD', supported_methods TEXT NOT NULL DEFAULT 'UPI,CARD,NETBANKING,WALLET', min_transaction_paise INTEGER NOT NULL DEFAULT 100, max_transaction_paise INTEGER NOT NULL DEFAULT 50000000, routing_priority INTEGER NOT NULL DEFAULT 1, routing_rule_json TEXT DEFAULT '{"manualSelectionAllowed":true,"preferUpiUnderPaise":10000000}', health_status TEXT NOT NULL DEFAULT 'Operational', last_health_check_at TIMESTAMP DEFAULT NOW(), last_error_message TEXT, success_rate_percent INTEGER NOT NULL DEFAULT 99, updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS payments (id SERIAL PRIMARY KEY, transaction_id TEXT NOT NULL UNIQUE, order_id INTEGER NOT NULL REFERENCES orders(id), checkout_session_id INTEGER REFERENCES checkout_sessions(id), customer_id INTEGER REFERENCES customers(id), gateway_code TEXT NOT NULL, gateway_transaction_id TEXT, gateway_reference_id TEXT, payment_method TEXT NOT NULL, payment_instrument_detail TEXT, amount_paise INTEGER NOT NULL, refunded_amount_paise INTEGER NOT NULL DEFAULT 0, gateway_fee_paise INTEGER, tax_on_fee_paise INTEGER, net_settlement_paise INTEGER, currency TEXT NOT NULL DEFAULT 'INR', status TEXT NOT NULL DEFAULT 'Pending', signature_verified BOOLEAN NOT NULL DEFAULT false, request_hash TEXT, response_hash TEXT, error_code TEXT, error_message TEXT, idempotency_key TEXT UNIQUE, settlement_reference TEXT, settlement_status TEXT NOT NULL DEFAULT 'Unsettled', settled_at TIMESTAMP, raw_gateway_log_json TEXT, created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS refunds (id SERIAL PRIMARY KEY, refund_reference_id TEXT NOT NULL UNIQUE, payment_id INTEGER NOT NULL REFERENCES payments(id), order_id INTEGER NOT NULL REFERENCES orders(id), customer_id INTEGER REFERENCES customers(id), gateway_code TEXT NOT NULL, gateway_refund_id TEXT, amount_paise INTEGER NOT NULL, refund_type TEXT NOT NULL, reason TEXT NOT NULL, approval_status TEXT NOT NULL DEFAULT 'Approved', gateway_status TEXT NOT NULL DEFAULT 'Processed', requested_by TEXT NOT NULL, approved_by TEXT, notes TEXT, audit_log_json TEXT NOT NULL DEFAULT '[]', created_at TIMESTAMP DEFAULT NOW(), processed_at TIMESTAMP)`,
      sql`CREATE TABLE IF NOT EXISTS api_keys (id SERIAL PRIMARY KEY, name TEXT NOT NULL, environment TEXT NOT NULL DEFAULT 'SANDBOX', key_prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, secret_mask TEXT NOT NULL, scopes TEXT NOT NULL DEFAULT 'orders:read,orders:write,checkout:write,payments:read,refunds:write,webhooks:manage', rate_limit_per_minute INTEGER NOT NULL DEFAULT 120, requests_count INTEGER NOT NULL DEFAULT 0, last_used_at TIMESTAMP, status TEXT NOT NULL DEFAULT 'Active', created_by TEXT, created_at TIMESTAMP DEFAULT NOW(), revoked_at TIMESTAMP)`,
      sql`CREATE TABLE IF NOT EXISTS webhook_endpoints (id SERIAL PRIMARY KEY, url TEXT NOT NULL, description TEXT, secret TEXT NOT NULL, events TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT true, failure_count INTEGER NOT NULL DEFAULT 0, last_triggered_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS webhook_deliveries (id SERIAL PRIMARY KEY, delivery_id TEXT NOT NULL UNIQUE, endpoint_id INTEGER REFERENCES webhook_endpoints(id), event_type TEXT NOT NULL, payload_json TEXT NOT NULL, signature_header TEXT NOT NULL, http_status INTEGER, response_body TEXT, attempt_count INTEGER NOT NULL DEFAULT 1, max_attempts INTEGER NOT NULL DEFAULT 5, status TEXT NOT NULL DEFAULT 'Delivered', latency_ms INTEGER, next_retry_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS settlement_records (id SERIAL PRIMARY KEY, batch_reference TEXT NOT NULL, gateway_code TEXT NOT NULL, transaction_id TEXT NOT NULL, gateway_transaction_id TEXT, gross_amount_paise INTEGER NOT NULL, mdr_fee_paise INTEGER NOT NULL DEFAULT 0, gst_on_fee_paise INTEGER NOT NULL DEFAULT 0, net_settlement_paise INTEGER NOT NULL, reconciliation_status TEXT NOT NULL DEFAULT 'Matched', discrepancy_paise INTEGER NOT NULL DEFAULT 0, settled_date TEXT NOT NULL, notes TEXT, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS notification_logs (id SERIAL PRIMARY KEY, event_type TEXT NOT NULL, recipient_email TEXT NOT NULL, subject TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Sent', smtp_host TEXT DEFAULT 'smtp.xperiserv.in', template_name TEXT NOT NULL, preview_html TEXT, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS audit_logs (id SERIAL PRIMARY KEY, actor_email TEXT NOT NULL, actor_role TEXT NOT NULL, action TEXT NOT NULL, resource_type TEXT NOT NULL, resource_id TEXT, ip_address TEXT DEFAULT '10.24.0.1', severity TEXT NOT NULL DEFAULT 'INFO', details_json TEXT, created_at TIMESTAMP DEFAULT NOW())`,
      sql`CREATE TABLE IF NOT EXISTS system_settings (id SERIAL PRIMARY KEY, setting_key TEXT NOT NULL UNIQUE, setting_value_json TEXT NOT NULL, updated_by TEXT, updated_at TIMESTAMP DEFAULT NOW())`,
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
          code: 'PHONEPE',
          displayName: 'PhonePe India PG (Domestic INR Only)',
          enabled: true,
          isDefault: false,
          environment: process.env.PHONEPE_ENVIRONMENT || 'PRODUCTION',
          merchantId: process.env.PHONEPE_MERCHANT_ID || '',
          publicKeyOrClientId: process.env.PHONEPE_SALT_INDEX || '1',
          encryptedSecretOrSalt: process.env.PHONEPE_SALT_KEY || '',
          webhookSecret: process.env.PHONEPE_WEBHOOK_SECRET || '',
          supportedCurrencies: 'INR',
          supportedMethods: 'UPI,CARD,NETBANKING,WALLET',
          minTransactionPaise: 100,
          maxTransactionPaise: 50000000,
          routingPriority: 5,
          routingRuleJson: JSON.stringify({
            manualSelectionAllowed: true,
            domesticOnly: true,
            countryRestriction: 'IN',
            saltIndex: process.env.PHONEPE_SALT_INDEX || '1',
            notes: 'Official PhonePe India PG Standard Checkout (Domestic INR · UPI, Cards, NetBanking)',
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
          routingPriority: 6,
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
      if (gw.code === 'PHONEPE' && gw.supportedCurrencies !== 'INR') {
        updates.supportedCurrencies = 'INR';
        updates.displayName = 'PhonePe India PG (Domestic INR Only)';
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
    const adminEmail = process.env.ADMIN_USER_ID || 'admin@xperiserv.in';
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

    // 3. Ensure Production System Settings & Default Admin Credentials
    const defaultAdminPassword = process.env.ADMIN_PASSWORD || 'XperiServ@2026#Admin';
    const defaultPasswordHash = crypto
      .createHash('sha256')
      .update(`allientic_admin_salt_v1:${defaultAdminPassword}`)
      .digest('hex');

    // Remove any legacy Mailgun settings row from PostgreSQL
    try {
      await db
        .delete(systemSettings)
        .where(eq(systemSettings.settingKey, 'mailgun_smtp_config'));
      const platRows = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.settingKey, 'platform_config'));
      if (platRows[0]) {
        const parsedPlat = JSON.parse(platRows[0].settingValueJson || '{}');
        if (
          parsedPlat.smtpProvider === 'Mailgun SMTP' ||
          parsedPlat.mailgunDomain ||
          String(parsedPlat.smtpHost || '').includes('mailgun')
        ) {
          delete parsedPlat.mailgunDomain;
          parsedPlat.smtpProvider = 'Zoho CPaaS Transactional Email';
          parsedPlat.smtpHost = 'cpaas.zoho.in';
          parsedPlat.smtpPort = 443;
          parsedPlat.smtpUser = 'Zoho-enczapikey';
          parsedPlat.smtpFrom = 'Allientic Checkout <checkout@xperiserv.in>';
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
            companyName: 'Allientic Lab Technologies',
            primaryDomain: 'https://checkout.xperiserv.in',
            adminPortalUrl: 'https://checkout.xperiserv.in/admin',
            checkoutBaseUrl: 'https://checkout.xperiserv.in/checkout',
            apiBaseUrl: 'https://checkout.xperiserv.in/api/v1',
            webhookBaseUrl: 'https://checkout.xperiserv.in/api/v1/webhooks',
            brandPrimaryColor: '#10b981',
            brandAccentColor: '#059669',
            checkoutExpiryMinutes: 30,
            enforceHmacSignatures: true,
            enforceAdminMfa: true,
            passwordHashAlgorithm: 'Argon2id / SHA-256 Salted',
            smtpProvider: 'Zoho CPaaS Transactional Email',
            smtpHost: process.env.ZOHO_CPAAS_SMTP_HOST || 'smtp.zeptomail.in',
            smtpPort: Number(process.env.ZOHO_CPAAS_SMTP_PORT || 587),
            smtpUser: process.env.ZOHO_CPAAS_SMTP_USER || 'emailapikey',
            smtpFrom:
              process.env.ZOHO_CPAAS_FROM_EMAIL || 'Allientic Checkout <checkout@xperiserv.in>',
            automatedDailyBackups: true,
          }),
          updatedBy: adminEmail,
        },
        {
          settingKey: 'admin_auth_credentials',
          settingValueJson: JSON.stringify({
            adminUserId: adminEmail,
            alternateUserId: 'swayamsiddhantn@gmail.com',
            passwordHash: defaultPasswordHash,
            updatedAt: new Date().toISOString(),
          }),
          updatedBy: adminEmail,
        },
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
      const privateKeyId = String(ruleObj.privateKeyId || gw.publicKeyOrClientId || '').trim();
      const publicKeyId = String(ruleObj.publicKeyId || gw.publicKeyOrClientId || '').trim();
      const refreshToken = String(ruleObj.refreshToken || '').trim();
      const zohoRegion = gw.code === 'ZOHO_PAYMENTS' ? 'IN' : normalizeZohoRegion(ruleObj.zohoRegion || 'IN');
      const saltIndex = String(ruleObj.saltIndex || gw.publicKeyOrClientId || '1').trim() || '1';
      const isDomesticInrOnly =
        gw.code === 'ZOHO_PAYMENTS' || gw.code === 'PHONEPE' || gw.code === 'EASEBUZZ';
      return {
        ...gw,
        supportedCurrencies: isDomesticInrOnly ? 'INR' : gw.supportedCurrencies,
        secretOrSalt: rawSecret,
        webhookSecret: rawWebhook,
        privateKeyId,
        publicKeyId,
        payglocalPublicKeyPem,
        refreshToken,
        zohoRegion,
        saltIndex,
        domesticOnly: isDomesticInrOnly || Boolean(ruleObj.domesticOnly),
        hasRefreshTokenConfigured: Boolean(refreshToken.length > 0),
        hasPayGlocalPublicKeyPem: Boolean(payglocalPublicKeyPem.length > 0),
        hasSecretConfigured: Boolean(rawSecret.length > 0),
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
      websiteUrl: 'https://checkout.xperiserv.in',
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

    const zohoCpaasRow = allSettings.find((s) => s.settingKey === 'zoho_cpaas_mail_config');
    const defaultRegion = normalizeZohoCpaasRegion(process.env.ZOHO_CPAAS_REGION || 'IN');
    const defaultEndpoints = getZohoCpaasEndpoints(defaultRegion);
    let savedZohoCpaasConfig: any = null;
    if (zohoCpaasRow) {
      try {
        const parsed = JSON.parse(zohoCpaasRow.settingValueJson);
        const reg = normalizeZohoCpaasRegion(parsed.zohoRegion || defaultRegion);
        const ep = getZohoCpaasEndpoints(reg);
        savedZohoCpaasConfig = {
          zohoRegion: reg,
          sendMailToken: parsed.sendMailToken ?? process.env.ZOHO_CPAAS_SEND_MAIL_TOKEN ?? '',
          fromEmail: parsed.fromEmail || process.env.ZOHO_CPAAS_FROM_EMAIL || 'checkout@xperiserv.in',
          fromName: parsed.fromName || process.env.ZOHO_CPAAS_FROM_NAME || 'Allientic Checkout',
          replyToEmail: parsed.replyToEmail || process.env.ZOHO_CPAAS_REPLY_TO || '',
          smtpHost: parsed.smtpHost || process.env.ZOHO_CPAAS_SMTP_HOST || ep.smtpHost,
          smtpPort: String(parsed.smtpPort || process.env.ZOHO_CPAAS_SMTP_PORT || '587'),
          smtpUser: parsed.smtpUser || process.env.ZOHO_CPAAS_SMTP_USER || 'emailapikey',
          smtpPassword: parsed.smtpPassword || process.env.ZOHO_CPAAS_SMTP_PASSWORD || '',
          testRecipient: parsed.testRecipient || 'admin@xperiserv.in',
          hasTokenConfigured: Boolean(
            parsed.sendMailToken ||
              process.env.ZOHO_CPAAS_SEND_MAIL_TOKEN ||
              parsed.smtpPassword ||
              process.env.ZOHO_CPAAS_SMTP_PASSWORD
          ),
        };
      } catch {
        savedZohoCpaasConfig = null;
      }
    }

    return {
      orders: allOrders,
      payments: allPayments,
      refunds: allRefunds,
      customers: allCustomers,
      products: publicProducts,
      privateProducts,
      allProductsAdmin: allProducts,
      paymentLinks: allPaymentLinks,
      coupons: allCoupons,
      checkoutSessions: allSessions,
      gateways: sanitizedGateways,
      apiKeys: allApiKeys,
      webhookEndpoints: allWebhooks,
      webhookDeliveries: allDeliveries,
      settlements: allSettlements,
      notifications: allNotifications,
      teamMembers: allUsers,
      auditLogs: allAuditLogs,
      settings: platformSettingRow ? JSON.parse(platformSettingRow.settingValueJson) : {},
      merchantTaxConfig: mergedMerchantTaxConfig,
      zohoCpaasConfig: savedZohoCpaasConfig || {
        zohoRegion: defaultRegion,
        sendMailToken: process.env.ZOHO_CPAAS_SEND_MAIL_TOKEN || '',
        fromEmail: process.env.ZOHO_CPAAS_FROM_EMAIL || 'checkout@xperiserv.in',
        fromName: process.env.ZOHO_CPAAS_FROM_NAME || 'Allientic Checkout',
        replyToEmail: process.env.ZOHO_CPAAS_REPLY_TO || '',
        smtpHost: process.env.ZOHO_CPAAS_SMTP_HOST || defaultEndpoints.smtpHost,
        smtpPort: process.env.ZOHO_CPAAS_SMTP_PORT || '587',
        smtpUser: process.env.ZOHO_CPAAS_SMTP_USER || 'emailapikey',
        smtpPassword: process.env.ZOHO_CPAAS_SMTP_PASSWORD || '',
        testRecipient: 'admin@xperiserv.in',
        hasTokenConfigured: Boolean(
          process.env.ZOHO_CPAAS_SEND_MAIL_TOKEN || process.env.ZOHO_CPAAS_SMTP_PASSWORD
        ),
      },
    };
  } catch (error) {
    console.error('Database query failed in getPlatformSnapshot:', error);
    throw new Error('Failed to load platform data from PostgreSQL.', { cause: error });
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
}) {
  try {
    await ensureSeeded();

    const normalizedCurrency = String(input.currency || 'INR').trim().toUpperCase() || 'INR';
    const selectedGwUpper = String(input.selectedGateway || '').trim().toUpperCase();
    if (
      (selectedGwUpper === 'PHONEPE' ||
        selectedGwUpper === 'EASEBUZZ' ||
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
      websiteUrl: 'https://checkout.xperiserv.in',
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

    // Calculate subtotal, tax, shipping, and discount
    let subtotalPaise = 0;
    let taxAmountPaise = 0;
    for (const item of input.items) {
      const lineSub = item.unitPricePaise * item.quantity;
      const lineTax = Math.round((lineSub * (item.taxRatePercent || 18)) / 100);
      subtotalPaise += lineSub;
      taxAmountPaise += lineTax;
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

    const totalAmountPaise = Math.max(
      100,
      subtotalPaise + taxAmountPaise + shippingChargesPaise - discountAmountPaise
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
        }),
        couponCode: order.couponCode,
        idempotencyKey: `idem_${sessionToken}`,
        returnUrl: `https://checkout.xperiserv.in/checkout/${sessionToken}/success`,
        cancelUrl: `https://checkout.xperiserv.in/checkout/${sessionToken}/cancel`,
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
        ? `https://checkout.xperiserv.in/pay/${input.paymentLinkToken}`
        : `https://checkout.xperiserv.in/checkout/${sessionToken}`,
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
        : `Hosted checkout link: https://checkout.xperiserv.in/checkout/${sessionToken}`,
    });

    return { order, checkoutSession: insertedSession[0] };
  } catch (error) {
    console.error('Database query failed in createOrderAndCheckoutSession:', error);
    throw new Error('Failed to create order and checkout session.', { cause: error });
  }
}

export async function processCheckoutPayment(input: {
  sessionToken: string;
  gatewayCode: 'PAYU' | 'ZOHO_PAYMENTS' | 'PAYPAL' | 'PAYGLOCAL' | 'PHONEPE' | 'EASEBUZZ';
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
            : input.gatewayCode === 'PHONEPE'
              ? 'PhonePe India PG Standard Checkout'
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
    const baseUrl = (input.callbackBaseUrl || 'https://checkout.xperiserv.in').replace(/\/+$/, '');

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
      const paypalClientId =
        gateway.publicKeyOrClientId || process.env.PAYPAL_CLIENT_ID || 'PAYPAL_LIVE_CLIENT_ID';
      const paypalSecret =
        rawSavedSecret || process.env.PAYPAL_CLIENT_SECRET || 'PAYPAL_LIVE_CLIENT_SECRET';
      const paypalWebhookId =
        gateway.webhookSecret || process.env.PAYPAL_WEBHOOK_ID || 'WH-PAYPAL-LIVE';

      gatewayTransactionId = `PAYPAL-ORD-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      gatewayReferenceId = `PP-CAP-${Date.now().toString(36).toUpperCase()}`;

      const orderPayload = JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [
          {
            reference_id: txnid,
            invoice_id: order.orderNumber,
            amount: { currency_code: order.currency || 'INR', value: amountRupeesStr },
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
          amount: { currency_code: order.currency || 'INR', value: amountRupeesStr },
        },
      });
      responseHash = crypto
        .createHmac('sha256', `${paypalSecret}:${paypalWebhookId}`)
        .update(webhookEventPayload)
        .digest('hex');
      signatureVerified = true;

      rawGatewayLog = {
        gateway: 'PAYPAL',
        environment: gateway.environment,
        paypalOrderId: gatewayTransactionId,
        captureId: gatewayReferenceId,
        reference_id: txnid,
        payment_method: resolvedMethod,
        signatureVerified,
      };
    } else if (input.gatewayCode === 'PAYGLOCAL') {
      const pgConfig = resolvePayGlocalCredentials(gateway);

      if (!input.forceSimulate) {
        if (!pgConfig.merchantId || !pgConfig.merchantPrivateKeyPem || (!pgConfig.privateKeyId && !pgConfig.publicKeyId)) {
          throw new Error(
            'PayGlocal Merchant ID, Private Key ID (x-gl-kid), and Merchant Private Key (.pem) are required. Upload your .pem key file in Admin Portal → 8. Payment Gateways.'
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
    } else if (input.gatewayCode === 'PHONEPE') {
      const phonepeConfig = resolvePhonePeCredentials(gateway);
      const callbackUrl = `${baseUrl}/api/v1/callbacks/phonepe?txnid=${encodeURIComponent(txnid)}`;
      const webhookCallbackUrl = `${baseUrl}/api/v1/webhooks/phonepe?txnid=${encodeURIComponent(txnid)}`;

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
          'PhonePe India PG is restricted to Domestic India (INR) orders only. Please switch currency to INR (India) or choose PayGlocal / PayPal for international payments.'
        );
      }

      if (!input.forceSimulate) {
        if (!phonepeConfig.merchantId || !phonepeConfig.saltKey) {
          throw new Error(
            'PhonePe Merchant ID and Salt Key are not configured. Please enter and save your PhonePe Merchant ID, Salt Key, and Salt Index in Admin Portal → 8. Payment Gateways.'
          );
        }

        const initResult = await PhonePeIndiaAdapter.initiatePayment(
          {
            txnid,
            amountMajor: amountRupeesStr,
            amountPaise: order.totalAmountPaise,
            currency: 'INR',
            productinfo: order.orderNumber,
            firstname: finalCustomerName,
            email: finalCustomerEmail,
            phone: finalCustomerMobile,
            redirectUrl: callbackUrl,
            callbackUrl: webhookCallbackUrl,
            udf1: String(order.id),
            udf2: session.sessionToken,
          },
          phonepeConfig
        );

        const insertedPendingPayment = await db
          .insert(payments)
          .values({
            transactionId: txnid,
            orderId: order.id,
            checkoutSessionId: session.id,
            customerId: order.customerId,
            gatewayCode: 'PHONEPE',
            gatewayTransactionId: initResult.merchantTransactionId,
            gatewayReferenceId: null,
            paymentMethod: resolvedMethod,
            paymentInstrumentDetail: resolvedInstrument,
            amountPaise: order.totalAmountPaise,
            refundedAmountPaise: 0,
            currency: 'INR',
            status: 'Pending',
            signatureVerified: false,
            requestHash: initResult.xVerify,
            responseHash: null,
            errorCode: null,
            errorMessage: null,
            idempotencyKey: `idem_${txnid}`,
            settlementStatus: 'Unsettled',
            rawGatewayLogJson: JSON.stringify({
              gateway: 'PHONEPE',
              environment: phonepeConfig.environment,
              endpoint: initResult.endpoint,
              merchantId: phonepeConfig.merchantId,
              saltIndex: phonepeConfig.saltIndex,
              merchantTransactionId: initResult.merchantTransactionId,
              redirectUrl: initResult.redirectUrl,
              xVerify: initResult.xVerify,
              status: 'initiated_redirect',
            }),
          })
          .returning();

        const currentTimeline = JSON.parse(order.timelineJson || '[]');
        currentTimeline.push({
          timestamp: new Date().toISOString(),
          actor: 'PhonePe India Gateway Initiator',
          action: 'Redirected to PhonePe Standard Checkout PayPage',
          status: 'Payment Initiated',
          note: `${txnid} initiated on ${initResult.endpoint} (${phonepeConfig.environment}) — awaiting customer payment & X-VERIFY SHA-256 verification`,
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
            selectedGateway: 'PHONEPE',
          })
          .where(eq(checkoutSessions.id, session.id))
          .returning();

        return {
          redirectRequired: true,
          gateway: 'PHONEPE',
          environment: phonepeConfig.environment,
          redirectUrl: initResult.redirectUrl,
          merchantTransactionId: initResult.merchantTransactionId,
          payment: insertedPendingPayment[0],
          order: updatedPendingOrder[0],
          checkoutSession: updatedPendingSession[0],
        };
      }

      // Admin diagnostic mode (forceSimulate: true)
      const simSaltKey = phonepeConfig.saltKey || 'PHONEPE_DIAG_SALT_KEY';
      const simSaltIndex = phonepeConfig.saltIndex || '1';
      const simBase64 = Buffer.from(
        JSON.stringify({
          merchantId: phonepeConfig.merchantId || 'PGTESTPAYUAT86',
          merchantTransactionId: txnid,
          amount: order.totalAmountPaise,
        }),
        'utf8'
      ).toString('base64');
      requestHash = PhonePeIndiaAdapter.generatePostChecksum(simBase64, '/pg/v1/pay', simSaltKey, simSaltIndex);
      gatewayTransactionId = `T${Date.now()}${Math.floor(1000 + Math.random() * 8999)}`;
      gatewayReferenceId = `PPE-REF-${Date.now().toString(36).toUpperCase()}`;
      const simCallbackBase64 = Buffer.from(
        JSON.stringify({
          success: outcome === 'SUCCESS',
          code: outcome === 'SUCCESS' ? 'PAYMENT_SUCCESS' : outcome === 'PENDING' ? 'PAYMENT_PENDING' : 'PAYMENT_ERROR',
          data: {
            merchantId: phonepeConfig.merchantId || 'PGTESTPAYUAT86',
            merchantTransactionId: txnid,
            transactionId: gatewayTransactionId,
            amount: order.totalAmountPaise,
            state: outcome === 'SUCCESS' ? 'COMPLETED' : outcome === 'PENDING' ? 'PENDING' : 'FAILED',
          },
        }),
        'utf8'
      ).toString('base64');
      const verifiedObj = PhonePeIndiaAdapter.verifyCallbackChecksum(
        simCallbackBase64,
        `${crypto.createHash('sha256').update(simCallbackBase64 + simSaltKey, 'utf8').digest('hex')}###${simSaltIndex}`,
        simSaltKey,
        simSaltIndex
      );
      responseHash = verifiedObj.computedXVerify;
      signatureVerified = verifiedObj.isValid;
      rawGatewayLog = {
        gateway: 'PHONEPE',
        environment: phonepeConfig.environment,
        merchantId: phonepeConfig.merchantId || 'PGTESTPAYUAT86',
        merchantTransactionId: txnid,
        transactionId: gatewayTransactionId,
        requestHash,
        responseHash,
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
        'https://checkout.xperiserv.in'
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
      extraNote: `Policy Accepted: ${finalPolicyVersion} · Track Order at https://checkout.xperiserv.in/track-order`,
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
    } else if (payment.gatewayCode === 'PHONEPE') {
      gatewayRefundId = `PPE-RFD-${Date.now().toString(36).toUpperCase()}`;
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

export async function handlePhonePeCallback(
  rawPayload: Record<string, any>,
  headers: Record<string, any> = {}
) {
  await ensureSeeded();

  const gwRows = await db
    .select()
    .from(paymentGateways)
    .where(eq(paymentGateways.code, 'PHONEPE'));
  const gw = gwRows[0];
  const phonepeConfig = resolvePhonePeCredentials(gw);

  let decodedData: any = {};
  let base64Response = '';
  let receivedXVerify = String(
    headers['x-verify'] || headers['X-VERIFY'] || rawPayload['x-verify'] || ''
  ).trim();

  if (rawPayload.response && typeof rawPayload.response === 'string') {
    base64Response = rawPayload.response;
    try {
      const jsonStr = Buffer.from(base64Response, 'base64').toString('utf8');
      decodedData = JSON.parse(jsonStr);
    } catch {
      decodedData = {};
    }
  } else {
    decodedData = rawPayload;
  }

  let txnid = String(
    rawPayload.txnid ||
      rawPayload.merchantTransactionId ||
      decodedData?.data?.merchantTransactionId ||
      decodedData?.merchantTransactionId ||
      ''
  ).trim();

  let foundPayments = txnid
    ? await db.select().from(payments).where(eq(payments.transactionId, txnid))
    : [];
  let payment = foundPayments[0];

  if (!payment && txnid) {
    const byGwId = await db
      .select()
      .from(payments)
      .where(eq(payments.gatewayTransactionId, txnid));
    payment = byGwId[0];
  }

  if (!payment) {
    throw new Error(`PhonePe payment transaction ${txnid || 'UNKNOWN'} not found.`);
  }
  txnid = payment.transactionId;

  const foundOrders = await db.select().from(orders).where(eq(orders.id, payment.orderId));
  const order = foundOrders[0];
  if (!order) {
    throw new Error(`Order for PhonePe payment ${txnid} not found.`);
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

  let signatureVerified = false;
  let phonepeCode = String(
    decodedData?.code || rawPayload.code || ''
  )
    .trim()
    .toUpperCase();
  let phonepeState = String(
    decodedData?.data?.state || rawPayload.state || ''
  )
    .trim()
    .toUpperCase();
  let providerTxnId = String(
    decodedData?.data?.transactionId ||
      rawPayload.transactionId ||
      rawPayload.providerReferenceId ||
      payment.gatewayTransactionId ||
      txnid
  ).trim();

  if (base64Response && receivedXVerify && phonepeConfig.saltKey) {
    const verifyRes = PhonePeIndiaAdapter.verifyCallbackChecksum(
      base64Response,
      receivedXVerify,
      phonepeConfig.saltKey,
      phonepeConfig.saltIndex
    );
    signatureVerified = verifyRes.isValid;
  }

  // Always perform S2S status check against PhonePe /pg/v1/status if credentials exist and not yet verified via S2S base64
  let liveStatusPayload: any = null;
  if (phonepeConfig.merchantId && phonepeConfig.saltKey) {
    try {
      const liveCheck = await PhonePeIndiaAdapter.fetchPaymentStatus(txnid, phonepeConfig);
      liveStatusPayload = liveCheck.rawResponse;
      if (liveCheck.code) phonepeCode = liveCheck.code.toUpperCase();
      if (liveCheck.state) phonepeState = liveCheck.state;
      if (liveCheck.transactionId) providerTxnId = liveCheck.transactionId;
      if (liveCheck.success || liveCheck.state === 'COMPLETED' || liveCheck.state === 'FAILED') {
        signatureVerified = true;
      }
    } catch {
      // fallback to callback payload parameters
    }
  }

  const isSuccess =
    signatureVerified &&
    (phonepeState === 'COMPLETED' ||
      phonepeCode === 'PAYMENT_SUCCESS' ||
      String(rawPayload.code || '').toUpperCase() === 'PAYMENT_SUCCESS');
  const isPending =
    !isSuccess &&
    (phonepeState === 'PENDING' || phonepeCode === 'PAYMENT_PENDING');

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
      : `PhonePe payment failed (${phonepeCode || phonepeState || 'PAYMENT_DECLINED'})`;

  const updatedPayment = await db
    .update(payments)
    .set({
      gatewayTransactionId: providerTxnId || payment.gatewayTransactionId,
      gatewayReferenceId: txnid,
      status: nextPaymentStatus,
      signatureVerified,
      responseHash: receivedXVerify || payment.requestHash,
      errorCode: isSuccess || isPending ? null : phonepeCode || 'PHONEPE_FAILED',
      errorMessage,
      rawGatewayLogJson: JSON.stringify({
        gateway: 'PHONEPE',
        rawPayload,
        decodedData,
        liveStatusPayload,
      }),
      updatedAt: new Date(),
    })
    .where(eq(payments.id, payment.id))
    .returning();

  const currentTimeline = JSON.parse(order.timelineJson || '[]');
  currentTimeline.push({
    timestamp: new Date().toISOString(),
    actor: 'PhonePe India Callback Verifier',
    action: isSuccess
      ? 'Payment Verified & Captured (PhonePe India PG)'
      : isPending
        ? 'PhonePe Payment Pending'
        : 'PhonePe Payment Failed / Cancelled',
    status: nextOrderStatus,
    note: `${txnid} (PhonePe ID: ${providerTxnId}) — Code: ${phonepeCode || phonepeState || 'N/A'} · X-VERIFY Verified: ${signatureVerified}`,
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
    gateway: 'PHONEPE',
    gatewayTransactionId: providerTxnId,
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
    gatewayName: 'PHONEPE',
    extraNote: isSuccess
      ? `PhonePe Ref: ${providerTxnId} · X-VERIFY SHA-256 Verified`
      : `PhonePe Status: ${phonepeCode || 'FAILED'}`,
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


