import dns from 'dns';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { notificationLogs, systemSettings } from '../db/schema.ts';

export const PUBLIC_MAIL_HOST_LABEL = 'mail.allienticlab.in';
export const BREVO_API_HOST = PUBLIC_MAIL_HOST_LABEL;
export const BREVO_EMAIL_API_URL = 'https://api.brevo.com/v3/smtp/email';
export const BREVO_ACCOUNT_API_URL = 'https://api.brevo.com/v3/account';
export const BREVO_CONFIG_SETTING_KEY = 'brevo_email_config';

export interface TransactionalEmailInput {
  eventType:
    | 'payment.success'
    | 'payment.failed'
    | 'order.created'
    | 'order.cancelled'
    | 'refund.initiated'
    | 'refund.completed'
    | 'refund.failed'
    | 'payment.pending'
    | 'webhook.failure'
    | 'security.alert'
    | 'email.verification'
    | 'admin.login_otp'
    | 'account.login_otp'
    | 'account.welcome'
    | 'subscription.reminder'
    | 'subscription.overdue'
    | 'enterprise.quote';
  recipientEmail: string;
  customerName: string;
  orderNumber: string;
  amountFormatted: string;
  transactionId?: string;
  gatewayName?: string;
  extraNote?: string;
  precomputedStatus?: string;
}

export interface BrevoEmailConfig {
  apiKey: string;
  fromEmail: string;
  fromName: string;
  replyToEmail?: string;
  testRecipient?: string;
}

export interface DiagnosticStep {
  step: string;
  status: 'PASS' | 'FAIL' | 'SKIP';
  latencyMs: number;
  detail: string;
  serverResponse?: string;
}

export interface BrevoDiagnosticResult {
  overallWorking: boolean;
  apiWorking: boolean;
  testedAt: string;
  summary: string;
  steps: DiagnosticStep[];
  emailDispatched: boolean;
  messageId?: string;
  accountEmail?: string;
}

export function maskBrevoApiKey(raw?: string): string {
  const key = String(raw || '').trim();
  if (!key) return '';
  return '••••••••••••';
}

function sanitizeMailError(raw?: string): string {
  return String(raw || 'Mail delivery request rejected.')
    .replace(/xkeysib-[A-Za-z0-9\-_]+/gi, '[REDACTED]')
    .replace(/https?:\/\/[^\s]*?(brevo|sendinblue|zeptomail|mailgun|cpaas\.zoho)[^\s]*/gi, PUBLIC_MAIL_HOST_LABEL)
    .replace(/\b(brevo|sendinblue|zeptomail|zoho\s*cpaas|mailgun)\b/gi, 'mail service')
    .replace(/\bapi\.brevo\.com\b/gi, PUBLIC_MAIL_HOST_LABEL)
    .trim();
}

function escapeHtml(raw?: string | null): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanEmail(raw?: string): string {
  return String(raw || '').replace(/[\r\n]/g, '').trim();
}

function cleanApiKey(raw?: string): string {
  return String(raw || '').replace(/[\r\n]/g, '').trim();
}

export class NotificationService {
  static async getSavedBrevoConfig(): Promise<BrevoEmailConfig> {
    const envApiKey = cleanApiKey(process.env.MAIL_API_KEY || process.env.BREVO_API_KEY);
    const envFromEmail =
      cleanEmail(process.env.MAIL_FROM_EMAIL || process.env.BREVO_FROM_EMAIL) ||
      'support@allienticlab.in';
    const envFromName = (
      process.env.MAIL_FROM_NAME ||
      process.env.BREVO_FROM_NAME ||
      'Allientic Checkout'
    ).trim();
    const envReplyTo = cleanEmail(
      process.env.MAIL_REPLY_TO_EMAIL || process.env.BREVO_REPLY_TO_EMAIL
    );

    try {
      const rows = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.settingKey, BREVO_CONFIG_SETTING_KEY))
        .limit(1);
      if (rows[0]?.settingValueJson) {
        const parsed = JSON.parse(rows[0].settingValueJson);
        return {
          apiKey: cleanApiKey(parsed.apiKey) || envApiKey,
          fromEmail: cleanEmail(parsed.fromEmail) || envFromEmail,
          fromName: String(parsed.fromName || envFromName).trim(),
          replyToEmail: cleanEmail(parsed.replyToEmail) || envReplyTo,
          testRecipient: cleanEmail(parsed.testRecipient) || 'admin@allienticlab.in',
        };
      }
    } catch {
      // Fallback to env defaults
    }

    return {
      apiKey: envApiKey,
      fromEmail: envFromEmail,
      fromName: envFromName,
      replyToEmail: envReplyTo,
      testRecipient: 'admin@allienticlab.in',
    };
  }

  private static async dispatchViaBrevoApi(params: {
    config: BrevoEmailConfig;
    toEmail: string;
    toName?: string;
    subject: string;
    htmlBody: string;
  }): Promise<{ ok: boolean; status: number; messageId?: string; raw?: string; error?: string }> {
    const apiKey = cleanApiKey(params.config.apiKey);
    if (!apiKey) {
      return {
        ok: false,
        status: 0,
        error: 'Mail service API key is not configured yet. Add it in Admin → Notifications.',
      };
    }

    const senderEmail = cleanEmail(params.config.fromEmail) || 'support@allienticlab.in';
    const senderName = (params.config.fromName || 'Allientic Checkout').trim();
    const toEmail = cleanEmail(params.toEmail);
    const toName = (params.toName || toEmail.split('@')[0] || 'Recipient').trim();

    const payload: Record<string, any> = {
      sender: { email: senderEmail, name: senderName },
      to: [{ email: toEmail, name: toName }],
      subject: String(params.subject || '').replace(/[\r\n]/g, ' ').trim(),
      htmlContent: params.htmlBody,
    };
    const replyTo = cleanEmail(params.config.replyToEmail);
    if (replyTo) {
      payload.replyTo = { email: replyTo };
    }

    const resp = await fetch(BREVO_EMAIL_API_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });

    const bodyText = await resp.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      parsed = { rawText: bodyText };
    }

    if (resp.ok) {
      return {
        ok: true,
        status: resp.status,
        messageId: parsed?.messageId,
        raw: sanitizeMailError(bodyText.slice(0, 180)),
      };
    }

    const errMsg = sanitizeMailError(
      parsed?.message || parsed?.code || bodyText || `HTTP ${resp.status}`
    );
    return {
      ok: false,
      status: resp.status,
      raw: sanitizeMailError(bodyText.slice(0, 180)),
      error: errMsg,
    };
  }

  /**
   * Executes live mail service diagnostics & optional live test dispatch
   * without disclosing the underlying email provider.
   */
  static async runLiveDiagnostics(options: {
    config: BrevoEmailConfig;
    sendTestEmailTo?: string;
    subject?: string;
    htmlBody?: string;
  }): Promise<BrevoDiagnosticResult> {
    const { config, sendTestEmailTo, subject, htmlBody } = options;
    const apiKey = cleanApiKey(config.apiKey);
    const steps: DiagnosticStep[] = [];
    let apiWorking = false;
    let emailDispatched = false;
    let messageId: string | undefined;
    let accountEmail: string | undefined;

    // 1. Outbound Connectivity Check
    const dnsStart = Date.now();
    try {
      await dns.promises.lookup('api.brevo.com');
      steps.push({
        step: `1. Mail Service Connectivity`,
        status: 'PASS',
        latencyMs: Date.now() - dnsStart,
        detail: `Outbound HTTPS endpoint resolved and reachable.`,
      });
    } catch {
      steps.push({
        step: `1. Mail Service Connectivity`,
        status: 'FAIL',
        latencyMs: Date.now() - dnsStart,
        detail: `Failed to resolve outbound mail service endpoint.`,
      });
    }

    // 2. Authentication check or live email dispatch
    const apiStart = Date.now();
    if (!apiKey) {
      steps.push({
        step: `2. Mail Service Authentication`,
        status: 'FAIL',
        latencyMs: 0,
        detail: 'API Key is empty. Paste your mail service API key and try again.',
      });
    } else if (sendTestEmailTo && htmlBody) {
      try {
        const result = await this.dispatchViaBrevoApi({
          config,
          toEmail: sendTestEmailTo,
          subject: subject || '[Allientic Checkout] Live Email Verification',
          htmlBody,
        });
        if (result.ok) {
          apiWorking = true;
          emailDispatched = true;
          messageId = result.messageId;
          steps.push({
            step: `2. Live Test Email Dispatch`,
            status: 'PASS',
            latencyMs: Date.now() - apiStart,
            detail: `HTTP ${result.status} OK — Queued test email to ${sendTestEmailTo}${messageId ? ` (Ref: ${messageId})` : ''}.`,
          });
        } else {
          steps.push({
            step: `2. Live Test Email Dispatch`,
            status: 'FAIL',
            latencyMs: Date.now() - apiStart,
            detail: `HTTP ${result.status} — Delivery rejected: ${sanitizeMailError(result.error)}`,
          });
        }
      } catch (apiErr: any) {
        steps.push({
          step: `2. Live Test Email Dispatch`,
          status: 'FAIL',
          latencyMs: Date.now() - apiStart,
          detail: `Mail delivery error: ${sanitizeMailError(apiErr?.message)}`,
        });
      }
    } else {
      try {
        const resp = await fetch(BREVO_ACCOUNT_API_URL, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'api-key': apiKey,
          },
          signal: AbortSignal.timeout(8000),
        });
        const bodyText = await resp.text();
        let parsed: any = {};
        try {
          parsed = JSON.parse(bodyText);
        } catch {
          parsed = { rawText: bodyText };
        }
        if (resp.ok) {
          apiWorking = true;
          accountEmail = parsed?.email;
          steps.push({
            step: `2. Mail Service Authentication`,
            status: 'PASS',
            latencyMs: Date.now() - apiStart,
            detail: `HTTP ${resp.status} OK — Authenticated sender account${accountEmail ? ` (${accountEmail})` : ''}.`,
          });
        } else {
          const errMsg = sanitizeMailError(parsed?.message || bodyText || `HTTP ${resp.status}`);
          steps.push({
            step: `2. Mail Service Authentication`,
            status: 'FAIL',
            latencyMs: Date.now() - apiStart,
            detail: `HTTP ${resp.status} — Authentication rejected: ${errMsg}`,
          });
        }
      } catch (apiErr: any) {
        steps.push({
          step: `2. Mail Service Authentication`,
          status: 'FAIL',
          latencyMs: Date.now() - apiStart,
          detail: `Mail service error: ${sanitizeMailError(apiErr?.message)}`,
        });
      }
    }

    const overallWorking = apiWorking;
    const summary = overallWorking
      ? `CONNECTED & VERIFIED: Transactional mail service is ready${accountEmail ? ` (${accountEmail})` : ''}.`
      : 'NOT WORKING: Mail service authentication or dispatch failed. Check diagnostic details below.';

    return {
      overallWorking,
      apiWorking,
      testedAt: new Date().toISOString(),
      summary,
      steps,
      emailDispatched,
      messageId,
      accountEmail,
    };
  }

  static buildBrandedHtml(input: TransactionalEmailInput): {
    subject: string;
    html: string;
    templateName: string;
  } {
    const titleMap: Record<
      TransactionalEmailInput['eventType'],
      { subject: string; badge: string; color: string; template: string }
    > = {
      'payment.success': {
        subject: `[Allientic Checkout] Payment Confirmed for Order ${input.orderNumber}`,
        badge: 'Payment Confirmed',
        color: '#10b981',
        template: 'payment_confirmed_v1',
      },
      'payment.failed': {
        subject: `[Allientic Checkout] Payment Failed for Order ${input.orderNumber}`,
        badge: 'Payment Failed',
        color: '#ef4444',
        template: 'payment_failed_v1',
      },
      'order.created': {
        subject: `[Allientic Checkout] Order ${input.orderNumber} Created`,
        badge: 'Order Created',
        color: '#3b82f6',
        template: 'order_created_v1',
      },
      'order.cancelled': {
        subject: `[Allientic Checkout] Order ${input.orderNumber} Cancelled`,
        badge: 'Order Cancelled',
        color: '#64748b',
        template: 'order_cancelled_v1',
      },
      'refund.initiated': {
        subject: `[Allientic Checkout] Refund Initiated for Order ${input.orderNumber}`,
        badge: 'Refund Initiated',
        color: '#f59e0b',
        template: 'refund_initiated_v1',
      },
      'refund.completed': {
        subject: `[Allientic Checkout] Refund Processed for Order ${input.orderNumber}`,
        badge: 'Refund Completed',
        color: '#10b981',
        template: 'refund_completed_v1',
      },
      'refund.failed': {
        subject: `[Allientic Checkout] Refund Alert for Order ${input.orderNumber}`,
        badge: 'Refund Failed',
        color: '#ef4444',
        template: 'refund_failed_v1',
      },
      'payment.pending': {
        subject: `[Allientic Checkout] Payment Pending Verification — ${input.orderNumber}`,
        badge: 'Payment Pending',
        color: '#f59e0b',
        template: 'payment_pending_v1',
      },
      'webhook.failure': {
        subject: `[Allientic Security] Webhook Delivery Alert — ${input.orderNumber}`,
        badge: 'Webhook Failure',
        color: '#ef4444',
        template: 'webhook_failure_v1',
      },
      'security.alert': {
        subject: `[Allientic Security] Administrative Security Event`,
        badge: 'Security Alert',
        color: '#ef4444',
        template: 'security_alert_v1',
      },
      'email.verification': {
        subject: `Your Checkout Email Verification Code`,
        badge: 'Email Verification',
        color: '#10b981',
        template: 'email_verification_otp_v1',
      },
      'admin.login_otp': {
        subject: `Your Admin Sign-In Verification Code`,
        badge: 'Admin Security Verification',
        color: '#10b981',
        template: 'admin_login_otp_v1',
      },
      'account.login_otp': {
        subject: `Your Account Portal Sign-In Code`,
        badge: 'Account Verification',
        color: '#2563eb',
        template: 'account_login_otp_v1',
      },
      'account.welcome': {
        subject: `Welcome to Allientic Checkout — Your Merchant Login Is Ready`,
        badge: 'Welcome',
        color: '#2563eb',
        template: 'merchant_welcome_v1',
      },
      'subscription.reminder': {
        subject: `[Allientic Global] Subscription Renewal Reminder — ${input.orderNumber}`,
        badge: 'Renewal Reminder',
        color: '#0ea5e9',
        template: 'subscription_reminder_v1',
      },
      'subscription.overdue': {
        subject: `[Allientic Global] Payment Overdue Notice — ${input.orderNumber}`,
        badge: 'Payment Overdue',
        color: '#f59e0b',
        template: 'subscription_overdue_v1',
      },
      'enterprise.quote': {
        subject: `[Allientic Global] New Enterprise Quote Request — ${input.orderNumber}`,
        badge: 'Enterprise Inquiry',
        color: '#10b981',
        template: 'enterprise_quote_v1',
      },
    };

    const meta = titleMap[input.eventType];
    const safeName = escapeHtml(input.customerName || 'Customer');
    const safeAmount = escapeHtml(input.amountFormatted);
    const safeOrderNumber = escapeHtml(input.orderNumber);
    const safeTx = input.transactionId ? escapeHtml(input.transactionId) : '';
    const safeGateway = input.gatewayName ? escapeHtml(input.gatewayName) : '';
    const safeExtraNote = input.extraNote ? escapeHtml(input.extraNote) : '';

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Plus Jakarta Sans', sans-serif; background: #090d16; color: #f8fafc; margin: 0; padding: 24px; }
    .card { max-width: 560px; margin: 0 auto; background: #0f172a; border: 1px solid #1e293b; border-radius: 12px; padding: 32px; }
    .brand { font-size: 18px; font-weight: 700; color: #f8fafc; letter-spacing: -0.02em; margin-bottom: 24px; }
    .status { display: inline-block; font-size: 12px; font-weight: 600; color: ${meta.color}; margin-bottom: 12px; }
    .amount { font-family: 'IBM Plex Mono', monospace; font-size: 28px; font-weight: 700; color: #ffffff; margin: 16px 0; }
    .row { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #1e293b; font-size: 13px; color: #cbd5e1; }
    .footer { margin-top: 28px; font-size: 12px; color: #64748b; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">Allientic Global Internet Services</div>
    <div class="status">${meta.badge}</div>
    <p style="font-size: 14px; color: #cbd5e1; margin: 0 0 12px;">Hello ${safeName},</p>
    <div class="amount">${safeAmount}</div>
    <div class="row"><span>Order Reference</span><strong style="color:#f8fafc;">${safeOrderNumber}</strong></div>
    ${safeTx ? `<div class="row"><span>Transaction ID</span><strong style="color:#f8fafc;">${safeTx}</strong></div>` : ''}
    ${safeGateway ? `<div class="row"><span>Payment Gateway</span><strong style="color:#f8fafc;">${safeGateway}</strong></div>` : ''}
    ${safeExtraNote ? `<p style="font-size: 13px; color: #94a3b8; margin-top: 16px;">${safeExtraNote}</p>` : ''}
    <div class="footer">
      Allientic Global Internet Services · Official Transactional Notification<br/>
      All rights reserved · Issued under our unified GSTIN
    </div>
  </div>
</body>
</html>`;

    return { subject: meta.subject, html, templateName: meta.template };
  }

  /**
   * Sends a white-labeled 6-digit verification OTP via the configured mail service.
   */
  static async sendVerificationOtpEmail(input: {
    email: string;
    customerName?: string;
    otp: string;
    expiresInMinutes?: number;
    purpose?: 'checkout' | 'admin_login' | 'account_login';
  }): Promise<{ dispatched: boolean; notConfigured?: boolean; error?: string }> {
    const expiresMin = input.expiresInMinutes ?? 10;
    const isAdminLogin = input.purpose === 'admin_login';
    const isAccountLogin = input.purpose === 'account_login';
    const config = await this.getSavedBrevoConfig();
    const brandName = (config.fromName || 'Allientic Global Internet Services').trim();
    const safeBrand = escapeHtml(brandName);
    const safeName = escapeHtml(
      input.customerName?.trim() || (isAdminLogin ? 'Administrator' : 'Customer')
    );
    const safeOtp = escapeHtml(input.otp);

    const badgeLabel = isAdminLogin
      ? 'Admin Portal Sign-In Verification'
      : isAccountLogin
      ? 'Customer Account Portal Sign-In'
      : 'Checkout Email Verification';
    const introCopy = isAdminLogin
      ? 'Use the 6-digit verification code below to complete your Admin Portal sign-in:'
      : isAccountLogin
      ? 'Use the 6-digit verification code below to sign in to your Allientic Global Internet Services subscription portal:'
      : 'Use the 6-digit verification code below to confirm your email address and continue with your secure checkout:';
    const footerSubtitle = isAdminLogin
      ? 'Admin Portal Security Verification'
      : isAccountLogin
      ? 'Customer Subscription Portal'
      : 'Secure Checkout Verification';
    const logEventType: TransactionalEmailInput['eventType'] = isAdminLogin
      ? 'admin.login_otp'
      : isAccountLogin
      ? 'account.login_otp'
      : 'email.verification';
    const logTemplateName = isAdminLogin
      ? 'admin_login_otp_v1'
      : isAccountLogin
      ? 'account_login_otp_v1'
      : 'email_verification_otp_v1';

    const buildOtpHtml = (displayCode: string) => `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Plus Jakarta Sans', sans-serif; background: #090d16; color: #f8fafc; margin: 0; padding: 24px; }
    .card { max-width: 520px; margin: 0 auto; background: #0f172a; border: 1px solid #1e293b; border-radius: 14px; padding: 32px; }
    .brand { font-size: 18px; font-weight: 700; color: #f8fafc; letter-spacing: -0.02em; margin-bottom: 18px; }
    .badge { display: inline-block; font-size: 11px; font-weight: 600; color: #10b981; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 12px; }
    .otp-box { background: #020617; border: 1px solid #10b981; border-radius: 12px; padding: 20px; text-align: center; margin: 22px 0; }
    .otp-code { font-family: 'IBM Plex Mono', monospace; font-size: 34px; font-weight: 700; letter-spacing: 0.28em; color: #ffffff; margin: 0; }
    .footer { margin-top: 26px; padding-top: 16px; border-top: 1px solid #1e293b; font-size: 12px; color: #64748b; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">${safeBrand}</div>
    <div class="badge">${badgeLabel}</div>
    <p style="font-size: 14px; color: #cbd5e1; margin: 0 0 10px;">Hello ${safeName},</p>
    <p style="font-size: 13px; color: #94a3b8; line-height: 1.6; margin: 0;">
      ${introCopy}
    </p>
    <div class="otp-box">
      <div class="otp-code">${displayCode}</div>
    </div>
    <p style="font-size: 12px; color: #94a3b8; line-height: 1.6; margin: 0;">
      This code expires in <strong style="color:#f8fafc;">${expiresMin} minutes</strong>. Never share this verification code with anyone. If you did not request this code, you can safely ignore this email.
    </p>
    <div class="footer">
      ${safeBrand} · ${footerSubtitle}<br/>
      https://checkout.allienticlab.in
    </div>
  </div>
</body>
</html>`;

    const subject = isAdminLogin
      ? `Your Admin Sign-In Verification Code — ${brandName}`
      : isAccountLogin
      ? `Your Account Portal Sign-In Code — ${brandName}`
      : `Your Checkout Verification Code — ${brandName}`;
    const liveHtml = buildOtpHtml(safeOtp);
    const maskedPreviewHtml = buildOtpHtml('••••••');

    if (!config.apiKey) {
      try {
        await db.insert(notificationLogs).values({
          eventType: logEventType,
          recipientEmail: input.email,
          subject,
          status: 'Failed (Mail Service Not Configured)',
          smtpHost: PUBLIC_MAIL_HOST_LABEL,
          templateName: logTemplateName,
          previewHtml: maskedPreviewHtml,
        });
      } catch {
        // ignore log error
      }
      return {
        dispatched: false,
        notConfigured: true,
        error: isAdminLogin
          ? 'Email delivery is not configured for OTP sign-in. Configure your mail settings in Admin → Notifications.'
          : 'Email verification service is temporarily unavailable. Please contact support.',
      };
    }

    try {
      const result = await this.dispatchViaBrevoApi({
        config,
        toEmail: input.email,
        toName: input.customerName,
        subject,
        htmlBody: liveHtml,
      });

      const deliveryStatus = result.ok
        ? 'Delivered'
        : `Failed (HTTP ${result.status || 'Error'})`;

      try {
        await db.insert(notificationLogs).values({
          eventType: logEventType,
          recipientEmail: input.email,
          subject,
          status: deliveryStatus,
          smtpHost: PUBLIC_MAIL_HOST_LABEL,
          templateName: logTemplateName,
          previewHtml: maskedPreviewHtml,
        });
      } catch {
        // ignore log error
      }

      if (result.ok) {
        return { dispatched: true };
      }
      console.warn(`[mail-otp] Dispatch failed for purpose=${input.purpose || 'checkout'}: ${result.error}`);
      return {
        dispatched: false,
        error: isAdminLogin
          ? 'We could not deliver the sign-in verification email right now. Check your mail credentials and verified sender email.'
          : 'We could not deliver the verification email right now. Please double-check your email address and try again.',
      };
    } catch (err: any) {
      console.warn(`[mail-otp] Exception for purpose=${input.purpose || 'checkout'}:`, err?.message || err);
      return {
        dispatched: false,
        error: isAdminLogin
          ? 'We could not deliver the sign-in verification email right now. Check your mail configuration and try again.'
          : 'We could not deliver the verification email right now. Please try again in a moment.',
      };
    }
  }

  static async sendAndLog(input: TransactionalEmailInput) {
    try {
      const { subject, html, templateName } = this.buildBrandedHtml(input);
      const config = await this.getSavedBrevoConfig();

      let deliveryStatus = input.precomputedStatus || 'Logged (Mail Service Not Configured)';
      if (!input.precomputedStatus && config.apiKey) {
        const result = await this.dispatchViaBrevoApi({
          config,
          toEmail: input.recipientEmail,
          toName: input.customerName,
          subject,
          htmlBody: html,
        });
        deliveryStatus = result.ok
          ? 'Delivered'
          : `Failed (${sanitizeMailError(result.error) || result.status})`;
      }

      const inserted = await db
        .insert(notificationLogs)
        .values({
          eventType: input.eventType,
          recipientEmail: input.recipientEmail,
          subject,
          status: deliveryStatus,
          smtpHost: PUBLIC_MAIL_HOST_LABEL,
          templateName,
          previewHtml: html,
        })
        .returning();
      return inserted[0];
    } catch (error) {
      console.error('Failed to record email notification:', error);
      return null;
    }
  }

  private static async sendBrandedTransactional(params: {
    toEmail: string;
    subject: string;
    htmlBody: string;
    eventType: TransactionalEmailInput['eventType'];
    templateName: string;
  }): Promise<{ dispatched: boolean; via?: 'EMAIL_SERVICE'; error?: string }> {
    const config = await this.getSavedBrevoConfig();
    let dispatched = false;
    let via: 'EMAIL_SERVICE' | undefined;
    let errorMsg: string | undefined;

    if (!config.apiKey) {
      errorMsg = 'Mail service is not configured yet.';
    } else {
      try {
        const result = await this.dispatchViaBrevoApi({
          config,
          toEmail: params.toEmail,
          subject: params.subject,
          htmlBody: params.htmlBody,
        });
        if (result.ok) {
          dispatched = true;
          via = 'EMAIL_SERVICE';
        } else {
          errorMsg = sanitizeMailError(result.error || 'Email delivery failed.');
        }
      } catch (err: any) {
        errorMsg = sanitizeMailError(err?.message || 'Email delivery failed.');
      }
    }

    try {
      await db.insert(notificationLogs).values({
        eventType: params.eventType,
        recipientEmail: params.toEmail,
        subject: params.subject,
        status: dispatched
          ? 'Delivered'
          : `Pending / Failed (${errorMsg || 'Mail Service Not Configured'})`,
        smtpHost: PUBLIC_MAIL_HOST_LABEL,
        templateName: params.templateName,
        previewHtml: params.htmlBody,
      });
    } catch {
      // ignore logging error
    }

    return { dispatched, via, error: errorMsg };
  }

  static async sendWelcomeEmail(input: {
    email: string;
    name: string;
    companyName?: string;
    loginUrl: string;
    accountRole?: string;
  }): Promise<{ dispatched: boolean; via?: 'EMAIL_SERVICE'; error?: string }> {
    const brandName = 'Allientic Checkout';
    const safeName = escapeHtml(input.name || 'Merchant');
    const safeEmail = escapeHtml(input.email);
    const safeCompany = input.companyName ? escapeHtml(input.companyName) : '';
    const safeRole = escapeHtml(input.accountRole || 'Merchant Admin');
    const safeLoginUrl = /^https?:\/\//i.test(input.loginUrl)
      ? escapeHtml(input.loginUrl)
      : 'https://checkout.allienticlab.in/account';

    const subject = `Welcome to ${brandName} — Your Merchant Login Is Ready`;
    const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"/></head>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
    <div style="background:#050912;padding:22px 26px;color:#ffffff;">
      <div style="font-size:18px;font-weight:700;letter-spacing:-0.01em;">Allientic Checkout</div>
      <div style="font-size:12px;color:#93c5fd;margin-top:4px;">By Allientic Global Internet Services</div>
    </div>
    <div style="padding:26px;line-height:1.6;font-size:14px;color:#334155;">
      <h2 style="margin:0 0 12px;font-size:18px;color:#0f172a;">Welcome, ${safeName}!</h2>
      <p style="margin:0 0 14px;">Your <strong>${safeRole}</strong> account${safeCompany ? ` for <strong>${safeCompany}</strong>` : ''} has been created on Allientic Checkout.</p>
      <div style="background:#f1f5f9;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin:18px 0;font-size:13px;">
        <div><strong>Login Email:</strong> ${safeEmail}</div>
        <div style="margin-top:4px;"><strong>Role:</strong> ${safeRole}</div>
        <div style="margin-top:4px;"><strong>Portal URL:</strong> <a href="${safeLoginUrl}" style="color:#2563eb;text-decoration:none;">${safeLoginUrl}</a></div>
      </div>
      <p style="margin:0 0 18px;">Sign in anytime using the email and password you created (or one-time email verification code) to build payment pages, generate QR codes, connect your PayU India or Zoho Payments keys, and manage webhooks.</p>
      <a href="${safeLoginUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:13px;padding:11px 22px;border-radius:8px;">Open Merchant Portal</a>
    </div>
    <div style="padding:14px 26px;border-top:1px solid #e2e8f0;background:#f8fafc;font-size:11px;color:#64748b;">
      For your security, passwords are never sent by email. Need help? Contact support@allienticlab.in<br/>
      https://checkout.allienticlab.in
    </div>
  </div>
</body>
</html>`;

    return this.sendBrandedTransactional({
      toEmail: input.email,
      subject,
      htmlBody: html,
      eventType: 'account.welcome',
      templateName: 'MerchantWelcome',
    });
  }

  static async sendSecurityCredentialChangedEmail(input: {
    email: string;
    adminUserId: string;
    actionLabel: string;
  }) {
    const config = await this.getSavedBrevoConfig();
    if (!config.apiKey) return { dispatched: false };

    const safeUser = escapeHtml(input.adminUserId);
    const safeAction = escapeHtml(input.actionLabel);
    const subject = `[Security Alert] ${input.actionLabel} — Allientic Checkout`;
    const html = `<div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
      <h3 style="margin:0 0 10px;color:#0f172a;">${safeAction}</h3>
      <p style="font-size:13px;color:#334155;">The administrator credentials for <strong>${safeUser}</strong> on <strong>https://checkout.allienticlab.in/admin</strong> were updated on ${new Date().toUTCString()}.</p>
      <p style="font-size:12px;color:#64748b;">Existing orders, payments, plans, and server data were not modified. If you did not perform this change, contact support@allienticlab.in immediately.</p>
    </div>`;

    try {
      const result = await this.dispatchViaBrevoApi({
        config,
        toEmail: input.email,
        subject,
        htmlBody: html,
      });
      return { dispatched: result.ok, via: result.ok ? ('EMAIL_SERVICE' as const) : undefined };
    } catch {
      return { dispatched: false };
    }
  }

  static async sendMerchantOrderConfirmationEmail(input: {
    toEmail: string;
    customerName: string;
    businessName: string;
    orderNumber: string;
    trackingCode: string;
    trackingUrl: string;
    itemName: string;
    quantity: number;
    amountLabel: string;
  }) {
    const safeName = escapeHtml(input.customerName || 'Customer');
    const safeBiz = escapeHtml(input.businessName || 'Merchant Store');
    const safeOrd = escapeHtml(input.orderNumber);
    const safeTrk = escapeHtml(input.trackingCode);
    const safeItem = escapeHtml(input.itemName);
    const safeAmt = escapeHtml(input.amountLabel);
    const safeTrackUrl = /^https?:\/\//i.test(input.trackingUrl)
      ? escapeHtml(input.trackingUrl)
      : `https://checkout.allienticlab.in/track/${encodeURIComponent(input.trackingCode)}`;

    const subject = `Order Confirmed (${input.orderNumber}) — ${input.businessName}`;
    const html = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
        <div style="background:#0f172a;padding:20px 24px;color:#ffffff;">
          <div style="font-size:16px;font-weight:700;">${safeBiz}</div>
          <div style="font-size:12px;color:#93c5fd;margin-top:2px;">Order Confirmation &amp; Tracking</div>
        </div>
        <div style="padding:24px;font-size:14px;line-height:1.6;color:#334155;">
          <p style="margin:0 0 12px;">Hello <strong>${safeName}</strong>, thank you for your order!</p>
          <div style="background:#f1f5f9;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin:16px 0;font-size:13px;">
            <div><strong>Order ID:</strong> ${safeOrd}</div>
            <div style="margin-top:4px;"><strong>Tracking Code:</strong> ${safeTrk}</div>
            <div style="margin-top:4px;"><strong>Item:</strong> ${safeItem} (Qty: ${Number(input.quantity || 1)})</div>
            <div style="margin-top:4px;"><strong>Total Paid:</strong> ${safeAmt}</div>
          </div>
          <a href="${safeTrackUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:13px;padding:11px 20px;border-radius:8px;">Track Your Order</a>
        </div>
        <div style="padding:12px 24px;border-top:1px solid #e2e8f0;background:#f8fafc;font-size:11px;color:#64748b;">
          Track anytime at <a href="${safeTrackUrl}" style="color:#2563eb;">${safeTrackUrl}</a>
        </div>
      </div>
    </body></html>`;

    return this.sendBrandedTransactional({
      toEmail: input.toEmail,
      subject,
      htmlBody: html,
      eventType: 'order.created',
      templateName: 'MerchantOrderConfirmation',
    });
  }

  static async sendMerchantOrderStatusEmail(input: {
    toEmail: string;
    customerName: string;
    businessName: string;
    orderNumber: string;
    trackingCode: string;
    trackingUrl: string;
    orderStatus: string;
    courierName?: string | null;
    trackingNumber?: string | null;
    courierUrl?: string | null;
    message?: string | null;
  }) {
    const safeName = escapeHtml(input.customerName || 'Customer');
    const safeBiz = escapeHtml(input.businessName || 'Merchant Store');
    const safeOrd = escapeHtml(input.orderNumber);
    const safeStatus = escapeHtml(input.orderStatus);
    const safeCourier = input.courierName ? escapeHtml(input.courierName) : '';
    const safeAwb = input.trackingNumber ? escapeHtml(input.trackingNumber) : '';
    const safeMsg = input.message ? escapeHtml(input.message) : '';
    const safeTrackUrl = /^https?:\/\//i.test(input.trackingUrl)
      ? escapeHtml(input.trackingUrl)
      : `https://checkout.allienticlab.in/track/${encodeURIComponent(input.trackingCode)}`;
    const safeCourierUrl = input.courierUrl && /^https?:\/\//i.test(input.courierUrl)
      ? escapeHtml(input.courierUrl)
      : '';

    const subject = `Order ${input.orderStatus}: ${input.orderNumber} — ${input.businessName}`;
    const html = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
        <div style="background:#0f172a;padding:20px 24px;color:#ffffff;">
          <div style="font-size:16px;font-weight:700;">${safeBiz}</div>
          <div style="font-size:12px;color:#93c5fd;margin-top:2px;">Shipment &amp; Order Update</div>
        </div>
        <div style="padding:24px;font-size:14px;line-height:1.6;color:#334155;">
          <p style="margin:0 0 12px;">Hello <strong>${safeName}</strong>, your order <strong>${safeOrd}</strong> is now <strong>${safeStatus}</strong>.</p>
          ${safeMsg ? `<p style="margin:0 0 12px;font-size:13px;color:#475569;">${safeMsg}</p>` : ''}
          ${
            safeCourier || safeAwb
              ? `<div style="background:#f1f5f9;border:1px solid #e2e8f0;border-radius:10px;padding:12px 16px;margin:14px 0;font-size:13px;">
                  ${safeCourier ? `<div><strong>Courier:</strong> ${safeCourier}</div>` : ''}
                  ${safeAwb ? `<div style="margin-top:4px;"><strong>Tracking / AWB:</strong> ${safeAwb}</div>` : ''}
                </div>`
              : ''
          }
          <div style="margin-top:16px;">
            <a href="${safeTrackUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:13px;padding:10px 18px;border-radius:8px;margin-right:8px;">View Tracking Page</a>
            ${safeCourierUrl ? `<a href="${safeCourierUrl}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:600;font-size:13px;padding:10px 18px;border-radius:8px;">Open Courier Site</a>` : ''}
          </div>
        </div>
      </div>
    </body></html>`;

    return this.sendBrandedTransactional({
      toEmail: input.toEmail,
      subject,
      htmlBody: html,
      eventType: 'order.created',
      templateName: 'MerchantOrderStatusUpdate',
    });
  }

  static async sendSubscriptionExpiryReminderEmail(input: {
    toEmail: string;
    subscriberName: string;
    planName: string;
    subscriptionCode: string;
    expiresAt: string | null;
    daysRemaining: number | null;
    expired: boolean;
  }) {
    const safeName = escapeHtml(input.subscriberName || 'Subscriber');
    const safePlan = escapeHtml(input.planName);
    const safeCode = escapeHtml(input.subscriptionCode);
    const expiryLabel = input.expiresAt ? new Date(input.expiresAt).toLocaleDateString() : 'soon';
    const headline = input.expired
      ? `Your ${safePlan} subscription has expired`
      : `Your ${safePlan} subscription renews in ${Math.max(0, input.daysRemaining ?? 0)} day(s)`;
    const subject = input.expired
      ? `Action Required: ${input.planName} Plan Expired — Allientic Checkout`
      : `Renewal Reminder: ${input.planName} Plan Ends ${expiryLabel} — Allientic Checkout`;

    const html = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
        <div style="background:#050912;padding:20px 24px;color:#ffffff;">
          <div style="font-size:16px;font-weight:700;">Allientic Checkout</div>
          <div style="font-size:12px;color:#93c5fd;margin-top:2px;">Subscription Billing Notice</div>
        </div>
        <div style="padding:24px;font-size:14px;line-height:1.6;color:#334155;">
          <h2 style="margin:0 0 10px;font-size:17px;color:#0f172a;">${headline}</h2>
          <p style="margin:0 0 12px;">Hello <strong>${safeName}</strong>,</p>
          <p style="margin:0 0 16px;font-size:13px;">
            ${
              input.expired
                ? `Your subscription (<strong>${safeCode}</strong>) has expired. Renew your plan to restore full access to your products, private checkout links, orders, tracking, and analytics.`
                : `Your subscription (<strong>${safeCode}</strong>) is scheduled to expire on <strong>${expiryLabel}</strong>. Renew ahead of time to avoid any interruption to your checkout pages and customer tracking.`
            }
          </p>
          <a href="https://checkout.allienticlab.in/account" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:13px;padding:11px 20px;border-radius:8px;">Renew Subscription</a>
        </div>
        <div style="padding:12px 24px;border-top:1px solid #e2e8f0;background:#f8fafc;font-size:11px;color:#64748b;">
          Allientic Global Internet Services · support@allienticlab.in
        </div>
      </div>
    </body></html>`;

    return this.sendBrandedTransactional({
      toEmail: input.toEmail,
      subject,
      htmlBody: html,
      eventType: input.expired ? 'subscription.overdue' : 'subscription.reminder',
      templateName: 'SubscriptionExpiryReminder',
    });
  }
}
