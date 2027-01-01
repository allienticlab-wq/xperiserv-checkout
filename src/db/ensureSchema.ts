import { sql } from 'drizzle-orm';
import { db } from './index.ts';

let compatRan = false;
let compatInFlight: Promise<void> | null = null;

/**
 * Idempotent, additive-only schema compatibility sync for Easypanel / self-hosted
 * PostgreSQL databases that may have been initialized by an earlier release.
 * Never drops tables, deletes rows, or alters existing data.
 */
export async function ensureEasypanelSchemaCompat(): Promise<void> {
  if (compatRan) return;
  if (compatInFlight) return compatInFlight;

  compatInFlight = (async () => {
    try {
      // Fast connectivity probe so we never burn 20 x 15s waiting on an unreachable DB
      await db.execute(sql`SELECT 1`);
    } catch (err: any) {
      console.warn('[schema-compat] database not ready yet:', err?.message || err);
      return;
    }

    const statements = [
      // Ensure newer columns on saas_plans exist
      sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS monthly_price_usd_cents INTEGER NOT NULL DEFAULT 3900`,
      sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS yearly_price_usd_cents INTEGER NOT NULL DEFAULT 39000`,
      sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_byo_keys BOOLEAN NOT NULL DEFAULT true`,
      sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_custom_domain BOOLEAN NOT NULL DEFAULT false`,
      sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_custom_checkout BOOLEAN NOT NULL DEFAULT true`,
      sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_products BOOLEAN NOT NULL DEFAULT true`,
      sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS max_products INTEGER NOT NULL DEFAULT 25`,
      sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_orders BOOLEAN NOT NULL DEFAULT true`,
      sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_order_tracking BOOLEAN NOT NULL DEFAULT true`,
      sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_analytics BOOLEAN NOT NULL DEFAULT true`,
      sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS max_payment_gateways INTEGER NOT NULL DEFAULT 2`,

      // Ensure newer columns on merchant_workspaces exist
      sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS checkout_subdomain TEXT`,
      sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS merchant_gstin TEXT`,
      sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS merchant_legal_name TEXT`,
      sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS merchant_billing_address TEXT`,
      sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS invoice_prefix TEXT NOT NULL DEFAULT 'INV'`,
      sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS default_tax_rate_percent INTEGER NOT NULL DEFAULT 18`,
      sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN NOT NULL DEFAULT false`,
      sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS suspended_reason TEXT`,

      // Ensure merchant_coupons table exists
      sql`CREATE TABLE IF NOT EXISTS merchant_coupons (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES merchant_workspaces(id),
        code TEXT NOT NULL,
        description TEXT,
        discount_type TEXT NOT NULL DEFAULT 'PERCENT',
        discount_value INTEGER NOT NULL DEFAULT 10,
        min_order_minor INTEGER NOT NULL DEFAULT 0,
        max_discount_minor INTEGER,
        usage_limit INTEGER,
        used_count INTEGER NOT NULL DEFAULT 0,
        expires_at TIMESTAMP,
        active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )`,

      // Ensure merchant_refund_requests table exists
      sql`CREATE TABLE IF NOT EXISTS merchant_refund_requests (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES merchant_workspaces(id),
        order_id INTEGER NOT NULL REFERENCES merchant_orders(id),
        request_code TEXT NOT NULL UNIQUE,
        request_type TEXT NOT NULL DEFAULT 'REFUND',
        reason TEXT NOT NULL,
        buyer_email TEXT NOT NULL,
        buyer_note TEXT,
        requested_amount_minor INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'Pending',
        merchant_note TEXT,
        resolved_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )`,
    ];

    for (const stmt of statements) {
      try {
        await db.execute(stmt);
      } catch (err: any) {
        console.warn('[schema-compat] skipped statement:', err?.message || err);
      }
    }
    compatRan = true;
    console.log('[schema-compat] additive schema check completed');
  })().finally(() => {
    compatInFlight = null;
  });

  return compatInFlight;
}
