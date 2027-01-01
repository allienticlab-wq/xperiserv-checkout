import { sql, type SQL } from 'drizzle-orm';
import { db } from './index.ts';

let compatRan = false;
let compatInFlight: Promise<void> | null = null;

interface TableDef {
  tableName: string;
  stmt: SQL;
}

interface ColumnDef {
  tableName: string;
  columnName: string;
  stmt: SQL;
}

/**
 * Idempotent, additive-only schema bootstrap & compatibility sync for Easypanel /
 * self-hosted PostgreSQL databases. Inspects information_schema first so read-only /
 * non-DDL runtime roles (such as AI Studio Cloud SQL app users) never execute
 * unnecessary CREATE/ALTER statements or trigger permission errors when the schema
 * is already synced. Never drops tables, truncates rows, or deletes existing data.
 */
export async function ensureEasypanelSchemaCompat(): Promise<void> {
  if (compatRan) return;
  if (compatInFlight) return compatInFlight;

  compatInFlight = (async () => {
    const existingTables = new Set<string>();
    const existingColumns = new Set<string>();

    try {
      const tableRes: any = await db.execute(
        sql`SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()`
      );
      const tableRows: any[] = Array.isArray(tableRes) ? tableRes : tableRes?.rows ?? [];
      for (const row of tableRows) {
        if (row?.table_name) existingTables.add(String(row.table_name));
      }

      const colRes: any = await db.execute(
        sql`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema()`
      );
      const colRows: any[] = Array.isArray(colRes) ? colRes : colRes?.rows ?? [];
      for (const row of colRows) {
        if (row?.table_name && row?.column_name) {
          existingColumns.add(`${row.table_name}.${row.column_name}`);
        }
      }
    } catch (err: any) {
      console.warn('[schema-compat] database not ready yet:', err?.cause?.message || err?.message || err);
      return;
    }

    const tableDefs: TableDef[] = [
      // 1. Core platform tables (exact match to src/db/schema.ts, dependency order)
      {
        tableName: 'users',
        stmt: sql`CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          uid TEXT NOT NULL UNIQUE,
          email TEXT NOT NULL,
          name TEXT DEFAULT 'Allientic Administrator',
          role TEXT NOT NULL DEFAULT 'Super Administrator',
          permissions TEXT NOT NULL DEFAULT '["*"]',
          mfa_enabled BOOLEAN NOT NULL DEFAULT true,
          mfa_secret TEXT,
          status TEXT NOT NULL DEFAULT 'Active',
          last_login_at TIMESTAMP DEFAULT NOW(),
          created_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'customers',
        stmt: sql`CREATE TABLE IF NOT EXISTS customers (
          id SERIAL PRIMARY KEY,
          customer_code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          mobile TEXT NOT NULL,
          company_name TEXT,
          gstin TEXT,
          billing_address TEXT,
          shipping_address TEXT,
          total_orders INTEGER NOT NULL DEFAULT 0,
          total_spent_paise INTEGER NOT NULL DEFAULT 0,
          notes TEXT,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'products',
        stmt: sql`CREATE TABLE IF NOT EXISTS products (
          id SERIAL PRIMARY KEY,
          sku TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'Enterprise Software',
          unit_price_paise INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'INR',
          tax_rate_percent INTEGER NOT NULL DEFAULT 18,
          hsn_sac_code TEXT DEFAULT '998314',
          is_private BOOLEAN NOT NULL DEFAULT false,
          stock_quantity INTEGER NOT NULL DEFAULT 50,
          shipping_charges_paise INTEGER NOT NULL DEFAULT 0,
          image_url TEXT,
          allow_quantity_selection BOOLEAN NOT NULL DEFAULT true,
          max_quantity_per_order INTEGER NOT NULL DEFAULT 10,
          active BOOLEAN NOT NULL DEFAULT true,
          created_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'payment_links',
        stmt: sql`CREATE TABLE IF NOT EXISTS payment_links (
          id SERIAL PRIMARY KEY,
          link_token TEXT NOT NULL UNIQUE,
          token_hash TEXT NOT NULL UNIQUE,
          product_id INTEGER NOT NULL REFERENCES products(id),
          title TEXT NOT NULL,
          allow_quantity BOOLEAN NOT NULL DEFAULT true,
          max_purchases INTEGER NOT NULL DEFAULT 1,
          purchases_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'Active',
          expires_at TIMESTAMP NOT NULL,
          created_by TEXT DEFAULT 'swayamsiddhantn@gmail.com',
          notes TEXT,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'coupons',
        stmt: sql`CREATE TABLE IF NOT EXISTS coupons (
          id SERIAL PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          description TEXT,
          discount_type TEXT NOT NULL DEFAULT 'PERCENTAGE',
          discount_value INTEGER NOT NULL,
          max_discount_paise INTEGER,
          min_order_paise INTEGER NOT NULL DEFAULT 0,
          usage_limit INTEGER NOT NULL DEFAULT 100,
          used_count INTEGER NOT NULL DEFAULT 0,
          active BOOLEAN NOT NULL DEFAULT true,
          expires_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'orders',
        stmt: sql`CREATE TABLE IF NOT EXISTS orders (
          id SERIAL PRIMARY KEY,
          order_number TEXT NOT NULL UNIQUE,
          custom_reference TEXT,
          customer_id INTEGER REFERENCES customers(id),
          customer_name TEXT NOT NULL,
          customer_email TEXT NOT NULL,
          customer_mobile TEXT NOT NULL,
          billing_address TEXT,
          shipping_address TEXT,
          items_json TEXT NOT NULL,
          subtotal_paise INTEGER NOT NULL,
          tax_amount_paise INTEGER NOT NULL,
          shipping_charges_paise INTEGER NOT NULL DEFAULT 0,
          discount_amount_paise INTEGER NOT NULL DEFAULT 0,
          coupon_code TEXT,
          total_amount_paise INTEGER NOT NULL,
          refunded_amount_paise INTEGER NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'INR',
          order_status TEXT NOT NULL DEFAULT 'Created',
          payment_status TEXT NOT NULL DEFAULT 'Unpaid',
          fulfillment_status TEXT NOT NULL DEFAULT 'Unfulfilled',
          is_private_link_order BOOLEAN NOT NULL DEFAULT false,
          payment_link_id INTEGER,
          payment_link_token TEXT,
          accepted_policy_version TEXT DEFAULT 'XPERISERV-POL-2026.11-V2.4',
          accepted_policy_timestamp TIMESTAMP DEFAULT NOW(),
          shipping_tracking_number TEXT,
          estimated_delivery_date TEXT,
          invoice_number TEXT,
          internal_notes TEXT,
          timeline_json TEXT NOT NULL DEFAULT '[]',
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'checkout_sessions',
        stmt: sql`CREATE TABLE IF NOT EXISTS checkout_sessions (
          id SERIAL PRIMARY KEY,
          session_token TEXT NOT NULL UNIQUE,
          order_id INTEGER NOT NULL REFERENCES orders(id),
          amount_paise INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'INR',
          status TEXT NOT NULL DEFAULT 'Open',
          selected_gateway TEXT,
          allowed_methods_json TEXT NOT NULL DEFAULT '["UPI","CARD","NETBANKING","WALLET"]',
          custom_fields_json TEXT DEFAULT '{}',
          coupon_code TEXT,
          idempotency_key TEXT UNIQUE,
          return_url TEXT,
          cancel_url TEXT,
          expires_at TIMESTAMP NOT NULL,
          completed_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'payment_gateways',
        stmt: sql`CREATE TABLE IF NOT EXISTS payment_gateways (
          id SERIAL PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL,
          enabled BOOLEAN NOT NULL DEFAULT true,
          is_default BOOLEAN NOT NULL DEFAULT false,
          environment TEXT NOT NULL DEFAULT 'SANDBOX',
          merchant_id TEXT,
          public_key_or_client_id TEXT,
          encrypted_secret_or_salt TEXT,
          webhook_secret TEXT,
          supported_currencies TEXT NOT NULL DEFAULT 'INR,USD',
          supported_methods TEXT NOT NULL DEFAULT 'UPI,CARD,NETBANKING,WALLET',
          min_transaction_paise INTEGER NOT NULL DEFAULT 100,
          max_transaction_paise INTEGER NOT NULL DEFAULT 50000000,
          routing_priority INTEGER NOT NULL DEFAULT 1,
          routing_rule_json TEXT DEFAULT '{"manualSelectionAllowed":true,"preferUpiUnderPaise":10000000}',
          health_status TEXT NOT NULL DEFAULT 'Operational',
          last_health_check_at TIMESTAMP DEFAULT NOW(),
          last_error_message TEXT,
          success_rate_percent INTEGER NOT NULL DEFAULT 99,
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'payments',
        stmt: sql`CREATE TABLE IF NOT EXISTS payments (
          id SERIAL PRIMARY KEY,
          transaction_id TEXT NOT NULL UNIQUE,
          order_id INTEGER NOT NULL REFERENCES orders(id),
          checkout_session_id INTEGER REFERENCES checkout_sessions(id),
          customer_id INTEGER REFERENCES customers(id),
          gateway_code TEXT NOT NULL,
          gateway_transaction_id TEXT,
          gateway_reference_id TEXT,
          payment_method TEXT NOT NULL,
          payment_instrument_detail TEXT,
          amount_paise INTEGER NOT NULL,
          refunded_amount_paise INTEGER NOT NULL DEFAULT 0,
          gateway_fee_paise INTEGER,
          tax_on_fee_paise INTEGER,
          net_settlement_paise INTEGER,
          currency TEXT NOT NULL DEFAULT 'INR',
          status TEXT NOT NULL DEFAULT 'Pending',
          signature_verified BOOLEAN NOT NULL DEFAULT false,
          request_hash TEXT,
          response_hash TEXT,
          error_code TEXT,
          error_message TEXT,
          idempotency_key TEXT UNIQUE,
          settlement_reference TEXT,
          settlement_status TEXT NOT NULL DEFAULT 'Unsettled',
          settled_at TIMESTAMP,
          raw_gateway_log_json TEXT,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'refunds',
        stmt: sql`CREATE TABLE IF NOT EXISTS refunds (
          id SERIAL PRIMARY KEY,
          refund_reference_id TEXT NOT NULL UNIQUE,
          payment_id INTEGER NOT NULL REFERENCES payments(id),
          order_id INTEGER NOT NULL REFERENCES orders(id),
          customer_id INTEGER REFERENCES customers(id),
          gateway_code TEXT NOT NULL,
          gateway_refund_id TEXT,
          amount_paise INTEGER NOT NULL,
          refund_type TEXT NOT NULL,
          reason TEXT NOT NULL,
          approval_status TEXT NOT NULL DEFAULT 'Approved',
          gateway_status TEXT NOT NULL DEFAULT 'Processed',
          requested_by TEXT NOT NULL,
          approved_by TEXT,
          notes TEXT,
          audit_log_json TEXT NOT NULL DEFAULT '[]',
          created_at TIMESTAMP DEFAULT NOW(),
          processed_at TIMESTAMP
        )`,
      },
      {
        tableName: 'api_keys',
        stmt: sql`CREATE TABLE IF NOT EXISTS api_keys (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          environment TEXT NOT NULL DEFAULT 'SANDBOX',
          key_prefix TEXT NOT NULL,
          key_hash TEXT NOT NULL UNIQUE,
          secret_mask TEXT NOT NULL,
          scopes TEXT NOT NULL DEFAULT 'orders:read,orders:write,checkout:write,payments:read,refunds:write,webhooks:manage',
          rate_limit_per_minute INTEGER NOT NULL DEFAULT 120,
          requests_count INTEGER NOT NULL DEFAULT 0,
          last_used_at TIMESTAMP,
          status TEXT NOT NULL DEFAULT 'Active',
          created_by TEXT,
          created_at TIMESTAMP DEFAULT NOW(),
          revoked_at TIMESTAMP
        )`,
      },
      {
        tableName: 'webhook_endpoints',
        stmt: sql`CREATE TABLE IF NOT EXISTS webhook_endpoints (
          id SERIAL PRIMARY KEY,
          url TEXT NOT NULL,
          description TEXT,
          secret TEXT NOT NULL,
          events TEXT NOT NULL,
          active BOOLEAN NOT NULL DEFAULT true,
          failure_count INTEGER NOT NULL DEFAULT 0,
          last_triggered_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'webhook_deliveries',
        stmt: sql`CREATE TABLE IF NOT EXISTS webhook_deliveries (
          id SERIAL PRIMARY KEY,
          delivery_id TEXT NOT NULL UNIQUE,
          endpoint_id INTEGER REFERENCES webhook_endpoints(id),
          event_type TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          signature_header TEXT NOT NULL,
          http_status INTEGER,
          response_body TEXT,
          attempt_count INTEGER NOT NULL DEFAULT 1,
          max_attempts INTEGER NOT NULL DEFAULT 5,
          status TEXT NOT NULL DEFAULT 'Delivered',
          latency_ms INTEGER,
          next_retry_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'settlement_records',
        stmt: sql`CREATE TABLE IF NOT EXISTS settlement_records (
          id SERIAL PRIMARY KEY,
          batch_reference TEXT NOT NULL,
          gateway_code TEXT NOT NULL,
          transaction_id TEXT NOT NULL,
          gateway_transaction_id TEXT,
          gross_amount_paise INTEGER NOT NULL,
          mdr_fee_paise INTEGER NOT NULL DEFAULT 0,
          gst_on_fee_paise INTEGER NOT NULL DEFAULT 0,
          net_settlement_paise INTEGER NOT NULL,
          reconciliation_status TEXT NOT NULL DEFAULT 'Matched',
          discrepancy_paise INTEGER NOT NULL DEFAULT 0,
          settled_date TEXT NOT NULL,
          notes TEXT,
          created_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'notification_logs',
        stmt: sql`CREATE TABLE IF NOT EXISTS notification_logs (
          id SERIAL PRIMARY KEY,
          event_type TEXT NOT NULL,
          recipient_email TEXT NOT NULL,
          subject TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'Sent',
          smtp_host TEXT DEFAULT 'smtp.xperiserv.in',
          template_name TEXT NOT NULL,
          preview_html TEXT,
          created_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'audit_logs',
        stmt: sql`CREATE TABLE IF NOT EXISTS audit_logs (
          id SERIAL PRIMARY KEY,
          actor_email TEXT NOT NULL,
          actor_role TEXT NOT NULL,
          action TEXT NOT NULL,
          resource_type TEXT NOT NULL,
          resource_id TEXT,
          ip_address TEXT DEFAULT '10.24.0.1',
          severity TEXT NOT NULL DEFAULT 'INFO',
          details_json TEXT,
          created_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'system_settings',
        stmt: sql`CREATE TABLE IF NOT EXISTS system_settings (
          id SERIAL PRIMARY KEY,
          setting_key TEXT NOT NULL UNIQUE,
          setting_value_json TEXT NOT NULL,
          updated_by TEXT,
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'zoho_mandates',
        stmt: sql`CREATE TABLE IF NOT EXISTS zoho_mandates (
          id SERIAL PRIMARY KEY,
          mandate_ref TEXT NOT NULL UNIQUE,
          zoho_mandate_id TEXT,
          zoho_customer_id TEXT,
          zoho_session_id TEXT,
          order_id INTEGER REFERENCES orders(id),
          customer_name TEXT NOT NULL,
          customer_email TEXT NOT NULL,
          customer_mobile TEXT NOT NULL,
          description TEXT NOT NULL,
          currency TEXT NOT NULL DEFAULT 'INR',
          auth_amount_paise INTEGER NOT NULL DEFAULT 100,
          max_amount_paise INTEGER NOT NULL,
          total_collected_paise INTEGER NOT NULL DEFAULT 0,
          execution_count INTEGER NOT NULL DEFAULT 0,
          frequency TEXT NOT NULL DEFAULT 'monthly',
          debit_day INTEGER,
          debit_rule TEXT DEFAULT 'on',
          start_date TEXT NOT NULL,
          end_date TEXT NOT NULL,
          payment_method TEXT NOT NULL DEFAULT 'upi',
          status TEXT NOT NULL DEFAULT 'PendingAuthorization',
          enrollment_url TEXT,
          last_notification_id TEXT,
          last_notification_status TEXT,
          last_notified_at TIMESTAMP,
          last_executed_at TIMESTAMP,
          last_execution_date TEXT,
          environment TEXT NOT NULL DEFAULT 'PRODUCTION',
          raw_response_json TEXT,
          notes TEXT,
          created_by TEXT,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'zoho_mandate_events',
        stmt: sql`CREATE TABLE IF NOT EXISTS zoho_mandate_events (
          id SERIAL PRIMARY KEY,
          mandate_id INTEGER NOT NULL REFERENCES zoho_mandates(id),
          event_type TEXT NOT NULL,
          amount_paise INTEGER,
          external_id TEXT,
          status TEXT NOT NULL,
          message TEXT NOT NULL,
          payload_json TEXT,
          actor_email TEXT,
          created_at TIMESTAMP DEFAULT NOW()
        )`,
      },

      // 2. SaaS subscription tables
      {
        tableName: 'saas_plans',
        stmt: sql`CREATE TABLE IF NOT EXISTS saas_plans (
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
      },
      {
        tableName: 'saas_subscriptions',
        stmt: sql`CREATE TABLE IF NOT EXISTS saas_subscriptions (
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
      },
      {
        tableName: 'saas_service_deliveries',
        stmt: sql`CREATE TABLE IF NOT EXISTS saas_service_deliveries (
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
      },

      // 3. Multi-tenant merchant tables (parents before children)
      {
        tableName: 'merchant_workspaces',
        stmt: sql`CREATE TABLE IF NOT EXISTS merchant_workspaces (
          id SERIAL PRIMARY KEY,
          workspace_code TEXT NOT NULL UNIQUE,
          owner_email TEXT NOT NULL UNIQUE,
          business_name TEXT NOT NULL DEFAULT 'My Business',
          api_key_prefix TEXT,
          api_key_hash TEXT UNIQUE,
          api_key_mask TEXT,
          checkout_subdomain TEXT UNIQUE,
          custom_domain TEXT UNIQUE,
          domain_verification_token TEXT,
          domain_status TEXT NOT NULL DEFAULT 'NotConfigured',
          domain_verified_at TIMESTAMP,
          brand_name TEXT,
          brand_accent_color TEXT NOT NULL DEFAULT '#2563EB',
          brand_logo_url TEXT,
          merchant_gstin TEXT,
          merchant_legal_name TEXT,
          merchant_billing_address TEXT,
          invoice_prefix TEXT NOT NULL DEFAULT 'INV',
          default_tax_rate_percent INTEGER NOT NULL DEFAULT 18,
          webhook_url TEXT,
          webhook_secret_encrypted TEXT,
          webhook_secret_mask TEXT,
          white_label_override BOOLEAN NOT NULL DEFAULT false,
          is_suspended BOOLEAN NOT NULL DEFAULT false,
          suspended_reason TEXT,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'merchant_gateway_configs',
        stmt: sql`CREATE TABLE IF NOT EXISTS merchant_gateway_configs (
          id SERIAL PRIMARY KEY,
          workspace_id INTEGER NOT NULL REFERENCES merchant_workspaces(id),
          gateway_code TEXT NOT NULL,
          environment TEXT NOT NULL DEFAULT 'SANDBOX',
          enabled BOOLEAN NOT NULL DEFAULT false,
          public_key_or_client_id TEXT,
          account_or_org_id TEXT,
          encrypted_secret TEXT,
          secret_mask TEXT,
          encrypted_refresh_token TEXT,
          refresh_token_mask TEXT,
          region TEXT NOT NULL DEFAULT 'IN',
          last_updated_by TEXT,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'merchant_checkout_sessions',
        stmt: sql`CREATE TABLE IF NOT EXISTS merchant_checkout_sessions (
          id SERIAL PRIMARY KEY,
          session_token TEXT NOT NULL UNIQUE,
          workspace_id INTEGER NOT NULL REFERENCES merchant_workspaces(id),
          order_reference TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT 'Order Payment',
          amount_minor INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'INR',
          customer_name TEXT NOT NULL,
          customer_email TEXT NOT NULL,
          customer_mobile TEXT,
          gateway_code TEXT NOT NULL DEFAULT 'PAYU',
          return_url TEXT,
          status TEXT NOT NULL DEFAULT 'Open',
          external_payment_ref TEXT,
          metadata_json TEXT DEFAULT '{}',
          created_at TIMESTAMP DEFAULT NOW(),
          completed_at TIMESTAMP
        )`,
      },
      {
        tableName: 'merchant_payment_pages',
        stmt: sql`CREATE TABLE IF NOT EXISTS merchant_payment_pages (
          id SERIAL PRIMARY KEY,
          workspace_id INTEGER NOT NULL REFERENCES merchant_workspaces(id),
          slug TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          pricing_mode TEXT NOT NULL DEFAULT 'ONE_TIME',
          billing_interval TEXT,
          currency TEXT NOT NULL DEFAULT 'INR',
          amount_minor INTEGER NOT NULL DEFAULT 0,
          min_amount_minor INTEGER,
          max_amount_minor INTEGER,
          allow_quantity BOOLEAN NOT NULL DEFAULT true,
          gateway_code TEXT NOT NULL DEFAULT 'PAYU',
          coupon_code TEXT,
          coupon_discount_percent INTEGER DEFAULT 0,
          custom_fields_json TEXT NOT NULL DEFAULT '[]',
          redirect_url TEXT,
          thank_you_message TEXT,
          accent_color TEXT NOT NULL DEFAULT '#2563EB',
          active BOOLEAN NOT NULL DEFAULT true,
          views_count INTEGER NOT NULL DEFAULT 0,
          paid_count INTEGER NOT NULL DEFAULT 0,
          total_collected_minor INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'merchant_team_members',
        stmt: sql`CREATE TABLE IF NOT EXISTS merchant_team_members (
          id SERIAL PRIMARY KEY,
          workspace_id INTEGER NOT NULL REFERENCES merchant_workspaces(id),
          member_email TEXT NOT NULL,
          member_name TEXT NOT NULL DEFAULT '',
          role TEXT NOT NULL DEFAULT 'Viewer',
          status TEXT NOT NULL DEFAULT 'Active',
          invited_by TEXT,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'merchant_webhook_logs',
        stmt: sql`CREATE TABLE IF NOT EXISTS merchant_webhook_logs (
          id SERIAL PRIMARY KEY,
          workspace_id INTEGER NOT NULL REFERENCES merchant_workspaces(id),
          event_type TEXT NOT NULL,
          target_url TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          signature_header TEXT,
          http_status INTEGER,
          status TEXT NOT NULL DEFAULT 'Skipped',
          response_snippet TEXT,
          created_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'merchant_auth_accounts',
        stmt: sql`CREATE TABLE IF NOT EXISTS merchant_auth_accounts (
          id SERIAL PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          company_name TEXT,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'Merchant Admin',
          status TEXT NOT NULL DEFAULT 'Active',
          welcome_email_sent BOOLEAN NOT NULL DEFAULT false,
          last_login_at TIMESTAMP DEFAULT NOW(),
          created_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'merchant_products',
        stmt: sql`CREATE TABLE IF NOT EXISTS merchant_products (
          id SERIAL PRIMARY KEY,
          workspace_id INTEGER NOT NULL REFERENCES merchant_workspaces(id),
          sku TEXT NOT NULL,
          name TEXT NOT NULL,
          slug TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          category TEXT NOT NULL DEFAULT 'General',
          image_url TEXT,
          currency TEXT NOT NULL DEFAULT 'INR',
          price_minor INTEGER NOT NULL DEFAULT 0,
          compare_at_price_minor INTEGER,
          discount_percent INTEGER NOT NULL DEFAULT 0,
          variants_json TEXT NOT NULL DEFAULT '[]',
          stock_quantity INTEGER NOT NULL DEFAULT 0,
          track_inventory BOOLEAN NOT NULL DEFAULT true,
          active BOOLEAN NOT NULL DEFAULT true,
          checkout_slug TEXT,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'merchant_customers',
        stmt: sql`CREATE TABLE IF NOT EXISTS merchant_customers (
          id SERIAL PRIMARY KEY,
          workspace_id INTEGER NOT NULL REFERENCES merchant_workspaces(id),
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          mobile TEXT,
          company_name TEXT,
          city TEXT,
          state TEXT,
          address TEXT,
          orders_count INTEGER NOT NULL DEFAULT 0,
          total_spent_minor INTEGER NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'INR',
          last_order_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'merchant_orders',
        stmt: sql`CREATE TABLE IF NOT EXISTS merchant_orders (
          id SERIAL PRIMARY KEY,
          workspace_id INTEGER NOT NULL REFERENCES merchant_workspaces(id),
          customer_id INTEGER REFERENCES merchant_customers(id),
          product_id INTEGER REFERENCES merchant_products(id),
          checkout_session_id INTEGER REFERENCES merchant_checkout_sessions(id),
          payment_page_id INTEGER REFERENCES merchant_payment_pages(id),
          order_number TEXT NOT NULL UNIQUE,
          tracking_code TEXT NOT NULL UNIQUE,
          customer_name TEXT NOT NULL,
          customer_email TEXT NOT NULL,
          customer_mobile TEXT,
          shipping_address TEXT,
          shipping_city TEXT,
          items_json TEXT NOT NULL DEFAULT '[]',
          subtotal_minor INTEGER NOT NULL DEFAULT 0,
          discount_minor INTEGER NOT NULL DEFAULT 0,
          total_minor INTEGER NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'INR',
          gateway_code TEXT NOT NULL DEFAULT 'PAYU',
          payment_status TEXT NOT NULL DEFAULT 'Pending',
          order_status TEXT NOT NULL DEFAULT 'Pending',
          courier_name TEXT,
          tracking_number TEXT,
          tracking_url TEXT,
          notes TEXT,
          timeline_json TEXT NOT NULL DEFAULT '[]',
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )`,
      },
      {
        tableName: 'merchant_coupons',
        stmt: sql`CREATE TABLE IF NOT EXISTS merchant_coupons (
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
      },
      {
        tableName: 'merchant_refund_requests',
        stmt: sql`CREATE TABLE IF NOT EXISTS merchant_refund_requests (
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
      },
    ];

    const columnDefs: ColumnDef[] = [
      // Additive column upgrades for older existing databases
      {
        tableName: 'saas_plans',
        columnName: 'monthly_price_usd_cents',
        stmt: sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS monthly_price_usd_cents INTEGER NOT NULL DEFAULT 3900`,
      },
      {
        tableName: 'saas_plans',
        columnName: 'yearly_price_usd_cents',
        stmt: sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS yearly_price_usd_cents INTEGER NOT NULL DEFAULT 39000`,
      },
      {
        tableName: 'saas_plans',
        columnName: 'allow_byo_keys',
        stmt: sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_byo_keys BOOLEAN NOT NULL DEFAULT true`,
      },
      {
        tableName: 'saas_plans',
        columnName: 'allow_custom_domain',
        stmt: sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_custom_domain BOOLEAN NOT NULL DEFAULT false`,
      },
      {
        tableName: 'saas_plans',
        columnName: 'allow_custom_checkout',
        stmt: sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_custom_checkout BOOLEAN NOT NULL DEFAULT true`,
      },
      {
        tableName: 'saas_plans',
        columnName: 'allow_products',
        stmt: sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_products BOOLEAN NOT NULL DEFAULT true`,
      },
      {
        tableName: 'saas_plans',
        columnName: 'max_products',
        stmt: sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS max_products INTEGER NOT NULL DEFAULT 25`,
      },
      {
        tableName: 'saas_plans',
        columnName: 'allow_orders',
        stmt: sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_orders BOOLEAN NOT NULL DEFAULT true`,
      },
      {
        tableName: 'saas_plans',
        columnName: 'allow_order_tracking',
        stmt: sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_order_tracking BOOLEAN NOT NULL DEFAULT true`,
      },
      {
        tableName: 'saas_plans',
        columnName: 'allow_analytics',
        stmt: sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS allow_analytics BOOLEAN NOT NULL DEFAULT true`,
      },
      {
        tableName: 'saas_plans',
        columnName: 'max_payment_gateways',
        stmt: sql`ALTER TABLE IF EXISTS saas_plans ADD COLUMN IF NOT EXISTS max_payment_gateways INTEGER NOT NULL DEFAULT 2`,
      },
      {
        tableName: 'merchant_workspaces',
        columnName: 'checkout_subdomain',
        stmt: sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS checkout_subdomain TEXT`,
      },
      {
        tableName: 'merchant_workspaces',
        columnName: 'merchant_gstin',
        stmt: sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS merchant_gstin TEXT`,
      },
      {
        tableName: 'merchant_workspaces',
        columnName: 'merchant_legal_name',
        stmt: sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS merchant_legal_name TEXT`,
      },
      {
        tableName: 'merchant_workspaces',
        columnName: 'merchant_billing_address',
        stmt: sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS merchant_billing_address TEXT`,
      },
      {
        tableName: 'merchant_workspaces',
        columnName: 'invoice_prefix',
        stmt: sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS invoice_prefix TEXT NOT NULL DEFAULT 'INV'`,
      },
      {
        tableName: 'merchant_workspaces',
        columnName: 'default_tax_rate_percent',
        stmt: sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS default_tax_rate_percent INTEGER NOT NULL DEFAULT 18`,
      },
      {
        tableName: 'merchant_workspaces',
        columnName: 'is_suspended',
        stmt: sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN NOT NULL DEFAULT false`,
      },
      {
        tableName: 'merchant_workspaces',
        columnName: 'suspended_reason',
        stmt: sql`ALTER TABLE IF EXISTS merchant_workspaces ADD COLUMN IF NOT EXISTS suspended_reason TEXT`,
      },
    ];

    const missingTables = tableDefs.filter((t) => !existingTables.has(t.tableName));
    const missingColumns = columnDefs.filter(
      (c) => existingTables.has(c.tableName) && !existingColumns.has(`${c.tableName}.${c.columnName}`)
    );

    if (missingTables.length === 0 && missingColumns.length === 0) {
      compatRan = true;
      console.log('[schema-compat] schema up to date');
      return;
    }

    let created = 0;
    let altered = 0;
    let skipped = 0;
    let permissionDenied = false;

    for (const def of missingTables) {
      try {
        await db.execute(def.stmt);
        existingTables.add(def.tableName);
        created++;
      } catch (err: any) {
        const code = err?.cause?.code || err?.code;
        if (code === '42501') {
          permissionDenied = true;
          break;
        }
        skipped++;
        const reason = err?.cause?.message || err?.message || String(err);
        console.warn(`[schema-compat] skipped table ${def.tableName}:`, String(reason).slice(0, 240));
      }
    }

    if (!permissionDenied) {
      for (const def of missingColumns) {
        try {
          await db.execute(def.stmt);
          altered++;
        } catch (err: any) {
          const code = err?.cause?.code || err?.code;
          if (code === '42501') {
            permissionDenied = true;
            break;
          }
          skipped++;
          const reason = err?.cause?.message || err?.message || String(err);
          console.warn(
            `[schema-compat] skipped column ${def.tableName}.${def.columnName}:`,
            String(reason).slice(0, 240)
          );
        }
      }
    }

    if (permissionDenied) {
      compatRan = true;
      console.log('[schema-compat] DDL skipped (database user does not have CREATE privilege on schema)');
      return;
    }

    compatRan = skipped === 0;
    console.log(
      `[schema-compat] additive schema check completed (created=${created}, altered=${altered}, skipped=${skipped})`
    );
  })().finally(() => {
    compatInFlight = null;
  });

  return compatInFlight;
}
