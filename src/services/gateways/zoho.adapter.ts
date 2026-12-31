import crypto from 'crypto';

export type ZohoDataCenter = 'IN' | 'COM' | 'EU' | 'AU' | 'AE' | 'SG';

export interface ZohoPaymentsConfig {
  environment: 'SANDBOX' | 'PRODUCTION';
  region?: ZohoDataCenter;
  accountId: string;
  clientId: string;
  clientSecret: string;
  refreshToken?: string;
  webhookSecret?: string;
}

export interface ZohoPaymentLinkInput {
  referenceNumber: string;
  amountMajor: number;
  currency: string;
  description: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  returnUrl: string;
}

export interface ZohoCreatePaymentLinkResult {
  paymentLinkId: string;
  redirectUrl: string;
  referenceId: string;
  status: string;
  endpoint: string;
  rawResponse: Record<string, any>;
}

export type ZohoMandateFrequency =
  | 'as_presented'
  | 'weekly'
  | 'fortnightly'
  | 'monthly'
  | 'bi_monthly'
  | 'half_yearly'
  | 'yearly';

export type ZohoMandateDebitRule = 'on' | 'before' | 'after';

export const ZOHO_AUTOPAY_FREQUENCIES: Array<{
  value: ZohoMandateFrequency;
  label: string;
}> = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'fortnightly', label: 'Fortnightly (Every 2 weeks)' },
  { value: 'bi_monthly', label: 'Bi-Monthly (Every 2 months)' },
  { value: 'half_yearly', label: 'Half-Yearly (Every 6 months)' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'as_presented', label: 'As Presented (On-demand)' },
];

export interface ZohoCustomerInput {
  name: string;
  email: string;
  phone: string;
  phoneCountryCode?: string;
}

export interface ZohoMandateEnrollmentInput {
  customerId: string;
  amountMajor: number;
  maxAmountMajor?: number;
  currency?: string;
  frequency: ZohoMandateFrequency;
  startDate: string; // YYYY-MM-DD or DD-MM-YYYY
  endDate: string; // YYYY-MM-DD or DD-MM-YYYY
  debitDay?: number;
  debitRule?: ZohoMandateDebitRule;
  description: string;
  referenceNumber: string;
  returnUrl: string;
}

export interface ZohoMandateNotifyInput {
  mandateId: string;
  amountMajor: number;
  executionDate: string; // YYYY-MM-DD or DD-MM-YYYY
}

export interface ZohoMandateExecuteInput {
  customerId: string;
  mandateId: string;
  paymentsSessionId: string;
  invoiceNumber: string;
  amountMajor: number;
  mandateNotificationId?: string;
  receiptEmail?: string;
  phone?: string;
  phoneCountryCode?: string;
  description?: string;
}

export const ZOHO_PAYMENTS_SCOPES =
  'ZohoPay.payments.CREATE,ZohoPay.payments.READ,ZohoPay.refunds.CREATE,ZohoPay.refunds.READ,ZohoPay.customers.CREATE,ZohoPay.customers.READ,ZohoPay.paymentmethods.READ,ZohoPay.paymentmethods.UPDATE';

export const ZOHO_PAYMENTS_SANDBOX_SCOPES =
  'ZohoPaySandbox.payments.CREATE,ZohoPaySandbox.payments.READ,ZohoPaySandbox.refunds.CREATE,ZohoPaySandbox.refunds.READ,ZohoPaySandbox.customers.CREATE,ZohoPaySandbox.customers.READ,ZohoPaySandbox.paymentmethods.READ,ZohoPaySandbox.paymentmethods.UPDATE';

export const ALL_ZOHO_DCS: ZohoDataCenter[] = ['IN', 'COM', 'EU', 'AU', 'AE', 'SG'];

/**
 * Formats YYYY-MM-DD, ISO timestamp, or Date into Zoho Payments' DD-MM-YYYY mandate date format.
 */
export function formatZohoMandateDate(input: string | Date): string {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d{2}-\d{2}-\d{4}$/.test(trimmed)) return trimmed;
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
    }
  }
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    throw new Error('Invalid date provided for Zoho AutoPay mandate.');
  }
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

/**
 * Evaluates NPCI permitted UPI AutoPay execution windows in IST (UTC+05:30):
 * - Permitted: before 10:00 AM, 1:00 PM – 5:00 PM, and after 9:30 PM IST
 * - Restricted peak hours: 10:00 AM – 1:00 PM and 5:00 PM – 9:30 PM IST
 */
export function checkNpciExecutionWindow(now: Date = new Date()): {
  permitted: boolean;
  istTime: string;
  windowLabel: string;
  nextPermittedWindow: string;
} {
  const istMs = now.getTime() + 330 * 60 * 1000;
  const istDate = new Date(istMs);
  const hours = istDate.getUTCHours();
  const minutes = istDate.getUTCMinutes();
  const totalMinutes = hours * 60 + minutes;
  const istTime = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')} IST`;

  const isMorningPeak = totalMinutes >= 10 * 60 && totalMinutes < 13 * 60;
  const isEveningPeak = totalMinutes >= 17 * 60 && totalMinutes < 21 * 60 + 30;
  const permitted = !isMorningPeak && !isEveningPeak;

  let windowLabel = 'Off-peak window (10:00–13:00 and 17:00–21:30 restricted)';
  let nextPermittedWindow = 'Now';
  if (isMorningPeak) {
    windowLabel = 'Morning peak hours (10:00 AM – 1:00 PM IST restricted by NPCI)';
    nextPermittedWindow = '1:00 PM IST today';
  } else if (isEveningPeak) {
    windowLabel = 'Evening peak hours (5:00 PM – 9:30 PM IST restricted by NPCI)';
    nextPermittedWindow = '9:30 PM IST today';
  } else if (totalMinutes < 10 * 60) {
    windowLabel = 'Morning AutoPay window (before 10:00 AM IST)';
  } else if (totalMinutes >= 13 * 60 && totalMinutes < 17 * 60) {
    windowLabel = 'Afternoon AutoPay window (1:00 PM – 5:00 PM IST)';
  } else {
    windowLabel = 'Night AutoPay window (after 9:30 PM IST)';
  }

  return { permitted, istTime, windowLabel, nextPermittedWindow };
}

const ZOHO_DC_DOMAINS: Record<
  ZohoDataCenter,
  { prodApi: string; sandboxApi: string; oauth: string; apiConsole: string }
> = {
  IN: {
    prodApi: 'https://payments.zoho.in/api/v1',
    sandboxApi: 'https://payments-sandbox.zoho.in/api/v1',
    oauth: 'https://accounts.zoho.in',
    apiConsole: 'https://api-console.zoho.in/add?client_type=ORG',
  },
  COM: {
    prodApi: 'https://payments.zoho.com/api/v1',
    sandboxApi: 'https://payments-sandbox.zoho.com/api/v1',
    oauth: 'https://accounts.zoho.com',
    apiConsole: 'https://api-console.zoho.com/add?client_type=ORG',
  },
  EU: {
    prodApi: 'https://payments.zoho.eu/api/v1',
    sandboxApi: 'https://payments-sandbox.zoho.eu/api/v1',
    oauth: 'https://accounts.zoho.eu',
    apiConsole: 'https://api-console.zoho.eu/add?client_type=ORG',
  },
  AU: {
    prodApi: 'https://payments.zoho.com.au/api/v1',
    sandboxApi: 'https://payments-sandbox.zoho.com.au/api/v1',
    oauth: 'https://accounts.zoho.com.au',
    apiConsole: 'https://api-console.zoho.com.au/add?client_type=ORG',
  },
  AE: {
    prodApi: 'https://payments.zoho.ae/api/v1',
    sandboxApi: 'https://payments-sandbox.zoho.ae/api/v1',
    oauth: 'https://accounts.zoho.ae',
    apiConsole: 'https://api-console.zoho.ae/add?client_type=ORG',
  },
  SG: {
    prodApi: 'https://payments.zoho.sg/api/v1',
    sandboxApi: 'https://payments-sandbox.zoho.sg/api/v1',
    oauth: 'https://accounts.zoho.sg',
    apiConsole: 'https://api-console.zoho.sg/add?client_type=ORG',
  },
};

// In-memory short-lived OAuth access token cache
const accessTokenCache = new Map<
  string,
  { token: string; oauthRegion: ZohoDataCenter; expiresAt: number }
>();

export function normalizeZohoRegion(raw?: string): ZohoDataCenter {
  const lower = String(raw || 'IN').trim().toLowerCase();
  if (lower === 'com' || lower === 'us' || lower.includes('.zoho.com')) {
    if (lower.includes('.com.au')) return 'AU';
    return 'COM';
  }
  if (lower === 'eu' || lower.includes('.zoho.eu')) return 'EU';
  if (lower === 'au' || lower.includes('.zoho.com.au')) return 'AU';
  if (lower === 'ae' || lower.includes('.zoho.ae')) return 'AE';
  if (lower === 'sg' || lower.includes('.zoho.sg')) return 'SG';
  return 'IN';
}

function cleanZohoValue(val?: string): string {
  return String(val || '')
    .replace(/[\r\n\t]/g, '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim();
}

export class ZohoPaymentsAdapter {
  static getBaseUrl(
    environment: 'SANDBOX' | 'PRODUCTION',
    region: ZohoDataCenter = 'IN'
  ): string {
    const dc = ZOHO_DC_DOMAINS[normalizeZohoRegion(region)] || ZOHO_DC_DOMAINS.IN;
    return environment === 'PRODUCTION' ? dc.prodApi : dc.sandboxApi;
  }

  static getOAuthBaseUrl(region: ZohoDataCenter = 'IN'): string {
    const dc = ZOHO_DC_DOMAINS[normalizeZohoRegion(region)] || ZOHO_DC_DOMAINS.IN;
    return dc.oauth;
  }

  static getApiConsoleUrl(region: ZohoDataCenter = 'IN'): string {
    const dc = ZOHO_DC_DOMAINS[normalizeZohoRegion(region)] || ZOHO_DC_DOMAINS.IN;
    return dc.apiConsole;
  }

  static getSoid(accountId: string, environment: 'SANDBOX' | 'PRODUCTION'): string {
    const cleanAcc = cleanZohoValue(accountId);
    return environment === 'SANDBOX' ? `zohopaysandbox.${cleanAcc}` : `zohopay.${cleanAcc}`;
  }

  static getScopes(environment: 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION'): string {
    return environment === 'SANDBOX' ? ZOHO_PAYMENTS_SANDBOX_SCOPES : ZOHO_PAYMENTS_SCOPES;
  }

  private static validateOAuthInputs(
    clientId: string,
    clientSecret: string,
    region: ZohoDataCenter
  ): void {
    const consoleUrl = this.getApiConsoleUrl(region);

    if (clientId.startsWith('1003.')) {
      throw new Error(
        `Invalid Client ID "${clientId.slice(0, 14)}...": keys starting with "1003." are Zoho Payments Frontend Widget API Keys (from Settings → Developer Space), NOT backend OAuth 2.0 Client IDs. Create an Organization OAuth Client (1000.xxxx) at ${consoleUrl}.`
      );
    }

    if (clientSecret.startsWith('1000.') && !clientId.startsWith('1000.')) {
      throw new Error(
        'Your OAuth Client ID and Client Secret appear to be swapped (your Client Secret starts with "1000.", which is a Zoho OAuth Client ID).'
      );
    }
  }

  private static async postOAuthToken(
    dc: ZohoDataCenter,
    params: Record<string, string>
  ): Promise<{
    ok: boolean;
    status: number;
    oauthUrl: string;
    parsed: any;
    errCode: string;
    errReason: string;
  }> {
    const oauthUrl = `${this.getOAuthBaseUrl(dc)}/oauth/v2/token`;
    const body = new URLSearchParams(params);
    const res = await fetch(oauthUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const text = await res.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { rawText: text };
    }
    const errCode = String(parsed.error || '').trim();
    const errReason = String(
      parsed.error_description || parsed.error || parsed.message || text || `HTTP ${res.status}`
    ).trim();
    return {
      ok: Boolean(res.ok && !parsed.error && parsed.access_token),
      status: res.status,
      oauthUrl,
      parsed,
      errCode,
      errReason,
    };
  }

  /**
   * Builds the Zoho ORG OAuth 2.0 consent URL (`https://accounts.zoho.{dc}/oauth/v2/org/auth`)
   * with the required `soid=zohopay.{accountId}` and `ZohoPay.*` scopes.
   */
  static buildOrgOAuthAuthorizeUrl(
    config: ZohoPaymentsConfig,
    redirectUri: string
  ): {
    authorizeUrl: string;
    standardAuthorizeUrl: string;
    redirectUri: string;
    apiConsoleUrl: string;
    soid: string;
    region: ZohoDataCenter;
    scopes: string;
  } {
    const dc = normalizeZohoRegion(config.region);
    const accountId = cleanZohoValue(config.accountId);
    const clientId = cleanZohoValue(config.clientId);
    const env: 'SANDBOX' | 'PRODUCTION' =
      config.environment === 'SANDBOX' ? 'SANDBOX' : 'PRODUCTION';

    if (!accountId) {
      throw new Error('Enter your Zoho Payments Account ID before starting Zoho OAuth.');
    }
    if (!clientId) {
      throw new Error(
        `Enter your Zoho OAuth Client ID (1000.xxxx) from ${this.getApiConsoleUrl(dc)} before starting Zoho OAuth.`
      );
    }
    if (clientId.startsWith('1003.')) {
      throw new Error(
        `Keys starting with "1003." are Zoho Payments Frontend Widget API Keys. Create an OAuth Client (1000.xxxx) at ${this.getApiConsoleUrl(dc)}.`
      );
    }

    const soid = this.getSoid(accountId, env);
    const scopes = this.getScopes(env);
    const oauthBase = this.getOAuthBaseUrl(dc);
    const qs = new URLSearchParams({
      scope: scopes,
      client_id: clientId,
      soid,
      response_type: 'code',
      redirect_uri: redirectUri,
      access_type: 'offline',
      prompt: 'consent',
      state: `zpay_${dc}_${env}`,
    });

    return {
      authorizeUrl: `${oauthBase}/oauth/v2/org/auth?${qs.toString()}`,
      standardAuthorizeUrl: `${oauthBase}/oauth/v2/auth?${qs.toString()}`,
      redirectUri,
      apiConsoleUrl: this.getApiConsoleUrl(dc),
      soid,
      region: dc,
      scopes,
    };
  }

  /**
   * Exchanges a 1-time Zoho OAuth authorization/grant code (`1000.xxxx`) for a permanent
   * `refresh_token` and short-lived `access_token`, with automatic multi-DC probe on `invalid_client`.
   */
  static async exchangeAuthorizationCode(
    config: ZohoPaymentsConfig,
    grantCode: string,
    redirectUri?: string
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    apiDomain: string;
    oauthRegion: ZohoDataCenter;
    expiresIn: number;
  }> {
    const dc = normalizeZohoRegion(config.region);
    const clientId = cleanZohoValue(config.clientId);
    const clientSecret = cleanZohoValue(config.clientSecret);
    const code = cleanZohoValue(grantCode);
    const accountId = cleanZohoValue(config.accountId);

    if (!clientId || !clientSecret) {
      throw new Error(
        'Zoho OAuth Client ID and Client Secret must be filled in before exchanging a grant code.'
      );
    }
    if (!code) {
      throw new Error('Grant code / authorization code is required.');
    }
    this.validateOAuthInputs(clientId, clientSecret, dc);

    const buildParams = (includeRedirect: boolean): Record<string, string> => {
      const p: Record<string, string> = {
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
      };
      if (includeRedirect && redirectUri) {
        p.redirect_uri = redirectUri;
      }
      if (accountId) {
        p.soid = this.getSoid(accountId, config.environment || 'PRODUCTION');
      }
      return p;
    };

    const primary = await this.postOAuthToken(dc, buildParams(true));
    if (primary.ok) {
      return {
        accessToken: String(primary.parsed.access_token),
        refreshToken: String(primary.parsed.refresh_token || ''),
        apiDomain: String(primary.parsed.api_domain || ''),
        oauthRegion: dc,
        expiresIn: Number(primary.parsed.expires_in || 3600),
      };
    }

    // If user generated a Self-Client grant token in Zoho API Console, Zoho rejects redirect_uri.
    // Retry once without redirect_uri when redirect_uri was sent and error isn't invalid_client.
    if (redirectUri && primary.errCode && primary.errCode !== 'invalid_client') {
      const selfClientTry = await this.postOAuthToken(dc, buildParams(false));
      if (selfClientTry.ok) {
        return {
          accessToken: String(selfClientTry.parsed.access_token),
          refreshToken: String(selfClientTry.parsed.refresh_token || ''),
          apiDomain: String(selfClientTry.parsed.api_domain || ''),
          oauthRegion: dc,
          expiresIn: Number(selfClientTry.parsed.expires_in || 3600),
        };
      }
    }

    if (primary.errCode === 'invalid_client') {
      const otherDcs = ALL_ZOHO_DCS.filter((candidate) => candidate !== dc);
      for (const altDc of otherDcs) {
        const alt = await this.postOAuthToken(altDc, buildParams(true));
        if (alt.ok) {
          return {
            accessToken: String(alt.parsed.access_token),
            refreshToken: String(alt.parsed.refresh_token || ''),
            apiDomain: String(alt.parsed.api_domain || ''),
            oauthRegion: altDc,
            expiresIn: Number(alt.parsed.expires_in || 3600),
          };
        }
        if (alt.errCode && alt.errCode !== 'invalid_client') {
          throw new Error(
            `Data Center mismatch: Your Client ID & Client Secret belong to Zoho "${altDc}" (${this.getOAuthBaseUrl(altDc)}), NOT "${dc}". Zoho ${altDc} returned: ${alt.errReason}. Create your India app at https://api-console.zoho.in.`
          );
        }
      }
    }

    throw new Error(
      `Zoho Code Exchange (${primary.oauthUrl}) failed: ${primary.errReason}. Make sure the Grant Code is unused (expires in ~3 minutes) and the Authorized Redirect URI in Zoho API Console matches exactly.`
    );
  }

  /**
   * Exchanges Zoho OAuth 2.0 Refresh Token (or ORG Client Credentials) for a short-lived `Zoho-oauthtoken`
   * against `accounts.zoho.{dc}/oauth/v2/token`, auto-probing alternate Zoho Data Centers if `invalid_client` occurs.
   */
  static async getAccessTokenWithMeta(config: ZohoPaymentsConfig): Promise<{
    accessToken: string;
    oauthRegion: ZohoDataCenter;
    authMode: 'refresh_token' | 'client_credentials';
  }> {
    const clientId = cleanZohoValue(config.clientId);
    const clientSecret = cleanZohoValue(config.clientSecret);
    const refreshToken = cleanZohoValue(config.refreshToken);
    const accountId = cleanZohoValue(config.accountId);
    const dc = normalizeZohoRegion(config.region);

    if (!clientId || !clientSecret) {
      throw new Error(
        `Zoho OAuth Client ID (1000.xxxx) and Client Secret from ${this.getApiConsoleUrl(dc)} are required. Save them in Admin Portal → 8. Payment Gateways.`
      );
    }

    this.validateOAuthInputs(clientId, clientSecret, dc);

    if (refreshToken && refreshToken.startsWith('1003.')) {
      throw new Error(
        'Your Refresh Token starts with "1003." (a Widget API Key). Paste an OAuth Refresh Token (1000.xxxx) or click "Authorize with Zoho ORG OAuth".'
      );
    }

    const cacheKey = `${dc}:${clientId}:${refreshToken ? refreshToken.slice(-10) : `cc_${accountId}`}`;
    const cached = accessTokenCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        accessToken: cached.token,
        oauthRegion: cached.oauthRegion,
        authMode: refreshToken ? 'refresh_token' : 'client_credentials',
      };
    }

    // 1. If Refresh Token is configured, exchange it first
    if (refreshToken) {
      const params = {
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
      };
      const primary = await this.postOAuthToken(dc, params);
      if (primary.ok) {
        const ttlMs = Math.max(60_000, (Number(primary.parsed.expires_in || 3600) - 120) * 1000);
        accessTokenCache.set(cacheKey, {
          token: String(primary.parsed.access_token),
          oauthRegion: dc,
          expiresAt: Date.now() + ttlMs,
        });
        return {
          accessToken: String(primary.parsed.access_token),
          oauthRegion: dc,
          authMode: 'refresh_token',
        };
      }

      if (primary.errCode === 'invalid_client') {
        const otherDcs = ALL_ZOHO_DCS.filter((candidate) => candidate !== dc);
        for (const altDc of otherDcs) {
          const alt = await this.postOAuthToken(altDc, params);
          if (alt.ok) {
            const ttlMs = Math.max(60_000, (Number(alt.parsed.expires_in || 3600) - 120) * 1000);
            accessTokenCache.set(cacheKey, {
              token: String(alt.parsed.access_token),
              oauthRegion: altDc,
              expiresAt: Date.now() + ttlMs,
            });
            return {
              accessToken: String(alt.parsed.access_token),
              oauthRegion: altDc,
              authMode: 'refresh_token',
            };
          }
          if (alt.errCode && alt.errCode !== 'invalid_client') {
            throw new Error(
              `Zoho Data Center mismatch: Your Client ID & Client Secret matched Zoho "${altDc}" (${this.getOAuthBaseUrl(altDc)}), NOT "${dc}". (${altDc} returned "${alt.errReason}" for your Refresh Token.) Switch Zoho Data Center Region to "${altDc}" and click "Authorize with Zoho ORG OAuth".`
            );
          }
        }

        throw new Error(
          `Zoho OAuth (${primary.oauthUrl}) failed: invalid_client (checked all 6 Zoho DCs: IN, COM, EU, AU, AE, SG). Possible causes: (1) Client ID is not an ORG/Server OAuth Client from ${this.getApiConsoleUrl(dc)} (do NOT use Settings → Developer Space API Key), (2) Client ID & Client Secret are from different apps or have extra/missing characters, or (3) Client was deleted/regenerated in Zoho API Console.`
        );
      }

      // Client ID & Secret were accepted on `dc`, only refresh token / code failed
      throw new Error(
        `Zoho OAuth (${primary.oauthUrl}) rejected your Refresh Token: ${primary.errReason}. Your Client ID & Secret are valid on ${dc} — click "Authorize with Zoho ORG OAuth" or paste a new Grant Code in Admin Portal → 8. Payment Gateways.`
      );
    }

    // 2. No Refresh Token yet — try Zoho ORG client_credentials flow if Account ID is present
    if (accountId) {
      const env: 'SANDBOX' | 'PRODUCTION' =
        config.environment === 'SANDBOX' ? 'SANDBOX' : 'PRODUCTION';
      const ccParams = {
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        soid: this.getSoid(accountId, env),
        scope: this.getScopes(env),
      };
      const ccPrimary = await this.postOAuthToken(dc, ccParams);
      if (ccPrimary.ok) {
        const ttlMs = Math.max(60_000, (Number(ccPrimary.parsed.expires_in || 3600) - 120) * 1000);
        accessTokenCache.set(cacheKey, {
          token: String(ccPrimary.parsed.access_token),
          oauthRegion: dc,
          expiresAt: Date.now() + ttlMs,
        });
        return {
          accessToken: String(ccPrimary.parsed.access_token),
          oauthRegion: dc,
          authMode: 'client_credentials',
        };
      }

      if (ccPrimary.errCode === 'invalid_client') {
        const otherDcs = ALL_ZOHO_DCS.filter((candidate) => candidate !== dc);
        for (const altDc of otherDcs) {
          const alt = await this.postOAuthToken(altDc, ccParams);
          if (alt.ok) {
            return {
              accessToken: String(alt.parsed.access_token),
              oauthRegion: altDc,
              authMode: 'client_credentials',
            };
          }
          if (alt.errCode && alt.errCode !== 'invalid_client') {
            throw new Error(
              `Data Center mismatch: Your Client ID & Secret matched Zoho "${altDc}" (${this.getOAuthBaseUrl(altDc)}), NOT "${dc}". Switch Zoho Data Center Region to "${altDc}" and click "Authorize with Zoho ORG OAuth" to generate a Refresh Token.`
            );
          }
        }
        throw new Error(
          `Zoho OAuth (${ccPrimary.oauthUrl}) failed: invalid_client across all Zoho DCs. Ensure you created an Organization/Server-based Client (client_type=ORG) at ${this.getApiConsoleUrl(dc)} and copied the exact Client ID (1000.xxxx) & Client Secret.`
        );
      }

      throw new Error(
        `Refresh Token is missing (Zoho ${dc} client_credentials returned "${ccPrimary.errReason}"). Click "Authorize with Zoho ORG OAuth" in Admin Portal → 8. Payment Gateways to mint and save your Refresh Token automatically.`
      );
    }

    throw new Error(
      'Zoho OAuth Refresh Token is missing. Click "Authorize with Zoho ORG OAuth" in Admin Portal → 8. Payment Gateways to obtain one automatically.'
    );
  }

  static async getAccessToken(config: ZohoPaymentsConfig): Promise<string> {
    const meta = await this.getAccessTokenWithMeta(config);
    return meta.accessToken;
  }

  /**
   * Creates a live Zoho Payments Hosted Payment Link via `POST /api/v1/paymentlinks?account_id=...`
   */
  static async createPaymentLink(
    input: ZohoPaymentLinkInput,
    config: ZohoPaymentsConfig
  ): Promise<ZohoCreatePaymentLinkResult> {
    const accountId = cleanZohoValue(config.accountId);
    if (!accountId) {
      throw new Error(
        'Zoho Payments Account ID is required. Enter your Zoho Payments Account ID in Admin Portal → 8. Payment Gateways.'
      );
    }

    const reqCurrency = String(input.currency || 'INR').trim().toUpperCase();
    if (reqCurrency !== 'INR') {
      throw new Error(
        `Zoho Payments is restricted to domestic India (INR) payments only. Received "${reqCurrency}". Switch checkout currency to INR or select PayPal / PayGlocal for international currencies.`
      );
    }

    const tokenMeta = await this.getAccessTokenWithMeta(config);
    const effectiveDc = tokenMeta.oauthRegion || normalizeZohoRegion(config.region || 'IN');
    const baseUrl = this.getBaseUrl(config.environment, effectiveDc);
    const endpoint = `${baseUrl}/paymentlinks?account_id=${encodeURIComponent(accountId)}`;

    const cleanPhone = String(input.customerPhone || '').replace(/[^\d+]/g, '').slice(-15);
    const requestBody: Record<string, any> = {
      amount: Number(input.amountMajor.toFixed(2)),
      currency: 'INR',
      description: String(input.description || input.referenceNumber).slice(0, 200),
      reference_id: String(input.referenceNumber).slice(0, 80),
      return_url: input.returnUrl,
      notify_user: false,
    };

    if (input.customerEmail && input.customerEmail.includes('@')) {
      requestBody.email = input.customerEmail.trim();
    }
    if (cleanPhone.length >= 7) {
      requestBody.phone = cleanPhone;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Zoho-oauthtoken ${tokenMeta.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    const text = await res.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { rawText: text };
    }

    if (!res.ok || (parsed.code !== undefined && Number(parsed.code) !== 0)) {
      const apiMsg =
        parsed.message || parsed.error_description || parsed.error || text || `HTTP ${res.status}`;
      throw new Error(
        `Zoho Payments API (${res.status}${parsed.code !== undefined ? ` / code ${parsed.code}` : ''}): ${apiMsg}`
      );
    }

    const rawLink =
      parsed.payment_links ||
      parsed.payment_link ||
      parsed.payments_sessions ||
      parsed.payments_session ||
      parsed.data ||
      parsed;
    const linkObj = Array.isArray(rawLink) ? rawLink[0] || {} : rawLink || {};
    const redirectUrl = String(
      linkObj.url || linkObj.payment_url || linkObj.short_url || parsed.url || ''
    ).trim();
    const paymentLinkId = String(
      linkObj.payment_link_id || linkObj.payments_session_id || linkObj.id || ''
    ).trim();

    if (!redirectUrl) {
      throw new Error(
        `Zoho Payments response did not contain a checkout URL (${JSON.stringify(parsed).slice(0, 240)})`
      );
    }

    return {
      paymentLinkId,
      redirectUrl,
      referenceId: String(linkObj.reference_id || input.referenceNumber),
      status: String(linkObj.status || 'active'),
      endpoint,
      rawResponse: parsed,
    };
  }

  /**
   * Fetches Payment Link details via `GET /api/v1/paymentlinks/{id}?account_id=...`
   */
  static async fetchPaymentLinkStatus(
    paymentLinkId: string,
    config: ZohoPaymentsConfig
  ): Promise<Record<string, any>> {
    const tokenMeta = await this.getAccessTokenWithMeta(config);
    const effectiveDc = tokenMeta.oauthRegion || normalizeZohoRegion(config.region);
    const baseUrl = this.getBaseUrl(config.environment, effectiveDc);
    const url = `${baseUrl}/paymentlinks/${encodeURIComponent(paymentLinkId)}?account_id=${encodeURIComponent(cleanZohoValue(config.accountId))}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Zoho-oauthtoken ${tokenMeta.accessToken}` },
    });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return { rawText: text, httpStatus: res.status };
    }
  }

  /**
   * Fetches Payment details via `GET /api/v1/payments/{payment_id}?account_id=...`
   */
  static async fetchPaymentStatus(
    paymentId: string,
    config: ZohoPaymentsConfig
  ): Promise<Record<string, any>> {
    const tokenMeta = await this.getAccessTokenWithMeta(config);
    const effectiveDc = tokenMeta.oauthRegion || normalizeZohoRegion(config.region);
    const baseUrl = this.getBaseUrl(config.environment, effectiveDc);
    const url = `${baseUrl}/payments/${encodeURIComponent(paymentId)}?account_id=${encodeURIComponent(cleanZohoValue(config.accountId))}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Zoho-oauthtoken ${tokenMeta.accessToken}` },
    });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return { rawText: text, httpStatus: res.status };
    }
  }

  /**
   * Executes a live Zoho Payments refund (`POST /api/v1/payments/{payment_id}/refunds?account_id=...`)
   */
  static async initiateLiveRefund(
    gatewayPaymentId: string,
    amountMajor: number,
    reason: string,
    isFull: boolean,
    config: ZohoPaymentsConfig
  ): Promise<{ refundId: string; status: string; rawResponse: Record<string, any> }> {
    const tokenMeta = await this.getAccessTokenWithMeta(config);
    const effectiveDc = tokenMeta.oauthRegion || normalizeZohoRegion(config.region);
    const baseUrl = this.getBaseUrl(config.environment, effectiveDc);
    const url = `${baseUrl}/payments/${encodeURIComponent(gatewayPaymentId)}/refunds?account_id=${encodeURIComponent(cleanZohoValue(config.accountId))}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Zoho-oauthtoken ${tokenMeta.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Number(amountMajor.toFixed(2)),
        reason: reason || 'Customer requested refund',
        type: isFull ? 'full' : 'partial',
      }),
    });

    const text = await res.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { rawText: text };
    }

    if (!res.ok || (parsed.code !== undefined && Number(parsed.code) !== 0)) {
      throw new Error(
        `Zoho Refund API (${res.status}): ${parsed.message || parsed.error || text || 'Refund failed'}`
      );
    }

    const rawRfd = parsed.refunds || parsed.refund || parsed.data || parsed;
    const rfd = Array.isArray(rawRfd) ? rawRfd[0] || {} : rawRfd || {};
    return {
      refundId: String(rfd.refund_id || rfd.id || `ZPAY-RFD-${Date.now().toString(36).toUpperCase()}`),
      status: String(rfd.status || 'initiated'),
      rawResponse: parsed,
    };
  }

  /**
   * Verifies live OAuth Refresh Token (or ORG Client Credentials) + Zoho Payments Account connectivity.
   */
  static async verifyCredentials(config: ZohoPaymentsConfig): Promise<{
    verified: boolean;
    message: string;
    signaturePreview: string;
    oauthOk: boolean;
    apiOk: boolean;
    endpoint: string;
    oauthRegionUsed?: ZohoDataCenter;
    apiConsoleUrl?: string;
  }> {
    const dc = normalizeZohoRegion(config.region);
    const baseUrl = this.getBaseUrl(config.environment, dc);
    const apiConsoleUrl = this.getApiConsoleUrl(dc);
    const accountId = cleanZohoValue(config.accountId);
    const clientId = cleanZohoValue(config.clientId);
    const clientSecret = cleanZohoValue(config.clientSecret);

    const signaturePreview =
      crypto
        .createHmac('sha256', config.webhookSecret || clientSecret || 'zoho_verify')
        .update(`${accountId || 'ZOHO'}|${dc}|${config.environment}`)
        .digest('hex')
        .slice(0, 32) + '...';

    if (!accountId || !clientId || !clientSecret) {
      return {
        verified: false,
        oauthOk: false,
        apiOk: false,
        endpoint: baseUrl,
        apiConsoleUrl,
        signaturePreview,
        message:
          'Missing Zoho Payments Account ID, OAuth Client ID (1000.xxxx), or Client Secret. Enter all credentials in Admin Portal → 8. Payment Gateways.',
      };
    }

    const tokenMeta = await this.getAccessTokenWithMeta(config);
    const effectiveDc = tokenMeta.oauthRegion || dc;
    const effectiveBaseUrl = this.getBaseUrl(config.environment, effectiveDc);
    const probeUrl = `${effectiveBaseUrl}/paymentlinks?account_id=${encodeURIComponent(accountId)}&per_page=1`;

    const probeRes = await fetch(probeUrl, {
      method: 'GET',
      headers: { Authorization: `Zoho-oauthtoken ${tokenMeta.accessToken}` },
    });

    const text = await probeRes.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { rawText: text };
    }

    if (!probeRes.ok || (parsed.code !== undefined && Number(parsed.code) !== 0)) {
      return {
        verified: false,
        oauthOk: true,
        apiOk: false,
        endpoint: probeUrl,
        oauthRegionUsed: effectiveDc,
        apiConsoleUrl,
        signaturePreview,
        message: `Zoho OAuth token (${effectiveDc}, ${tokenMeta.authMode}) succeeded, but Zoho Payments API rejected Account ID "${accountId}" (${probeRes.status}): ${parsed.message || parsed.error || text.slice(0, 180)}`,
      };
    }

    const dcNotice =
      effectiveDc !== dc
        ? ` (Auto-resolved Zoho DC to "${effectiveDc}" — consider updating Region dropdown from "${dc}" to "${effectiveDc}".)`
        : '';

    return {
      verified: true,
      oauthOk: true,
      apiOk: true,
      endpoint: probeUrl,
      oauthRegionUsed: effectiveDc,
      apiConsoleUrl,
      signaturePreview,
      message: `Live Zoho OAuth 2.0 (${effectiveDc} · ${config.environment} · ${tokenMeta.authMode}) & Zoho Payments API authenticated for Account ${accountId}. Payment Links checkout ready.${dcNotice}`,
    };
  }

  /**
   * Builds deterministic session metadata & signature (used for internal simulation / audit trails).
   */
  static createPaymentSessionPayload(
    input: {
      referenceNumber: string;
      amountRupees: number;
      currency: string;
      description: string;
      customerName: string;
      customerEmail: string;
      customerPhone: string;
      returnUrl: string;
    },
    config: ZohoPaymentsConfig
  ) {
    const dc = normalizeZohoRegion(config.region);
    const baseUrl = this.getBaseUrl(config.environment, dc);
    const sessionToken = `zpay_sess_${crypto.randomBytes(10).toString('hex')}`;
    const signaturePayload = `${config.accountId}|${input.referenceNumber}|${input.amountRupees.toFixed(2)}|${input.currency}`;
    const requestSignature = crypto
      .createHmac('sha256', config.clientSecret || 'zoho_default_secret')
      .update(signaturePayload)
      .digest('hex');

    return {
      gateway: 'ZOHO_PAYMENTS',
      environment: config.environment,
      region: dc,
      endpoint: `${baseUrl}/paymentlinks?account_id=${encodeURIComponent(config.accountId)}`,
      zohoSessionId: sessionToken,
      requestSignature,
      supportedCapabilities: {
        currencies: ['INR'],
        domesticOnly: true,
        countryRestriction: 'IN',
        paymentMethods: ['UPI', 'CARD', 'NETBANKING'],
        walletsSupported: false,
        partialRefundsSupported: true,
      },
      requestBody: {
        amount: Number(input.amountRupees.toFixed(2)),
        currency: 'INR',
        reference_id: input.referenceNumber,
        description: input.description,
        return_url: input.returnUrl,
        email: input.customerEmail,
        phone: input.customerPhone,
      },
    };
  }

  /**
   * Verifies Zoho Payments webhook `X-Zoho-Webhook-Signature` (`t=<ms>,v=<hex>` over `${t}.${rawBody}`)
   * or raw hex HMAC-SHA256 signature.
   */
  static verifyWebhookSignature(
    rawPayload: string,
    providedSignature: string,
    webhookSecret: string
  ): boolean {
    const sigHeader = String(providedSignature || '').trim();
    const secret = String(webhookSecret || '').trim();
    if (!sigHeader || !secret) return false;

    // Official Zoho webhook header format: "t=1700000000000,v=abcdef..."
    if (sigHeader.includes('v=')) {
      const parts = Object.fromEntries(
        sigHeader.split(',').map((kv) => {
          const idx = kv.indexOf('=');
          return idx > 0 ? [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()] : ['', ''];
        })
      );
      if (parts.t && parts.v) {
        const signedPayload = `${parts.t}.${rawPayload}`;
        const computed = crypto
          .createHmac('sha256', secret)
          .update(signedPayload, 'utf8')
          .digest('hex');
        try {
          return crypto.timingSafeEqual(
            Buffer.from(computed.toLowerCase(), 'utf8'),
            Buffer.from(parts.v.toLowerCase(), 'utf8')
          );
        } catch {
          return false;
        }
      }
    }

    const computed = crypto
      .createHmac('sha256', secret)
      .update(rawPayload, 'utf8')
      .digest('hex');

    try {
      return crypto.timingSafeEqual(
        Buffer.from(computed.toLowerCase(), 'utf8'),
        Buffer.from(sigHeader.toLowerCase(), 'utf8')
      );
    } catch {
      return false;
    }
  }

  static verifyReturnSignature(
    paymentId: string,
    sessionOrLinkId: string,
    signature: string,
    signingKey: string
  ): boolean {
    if (!paymentId || !sessionOrLinkId || !signature || !signingKey) return false;
    const computed = crypto
      .createHmac('sha256', signingKey)
      .update(`${paymentId}|${sessionOrLinkId}`, 'utf8')
      .digest('hex');
    try {
      return crypto.timingSafeEqual(
        Buffer.from(computed.toLowerCase(), 'utf8'),
        Buffer.from(signature.trim().toLowerCase(), 'utf8')
      );
    } catch {
      return false;
    }
  }

  static buildRefundPayload(
    gatewayPaymentId: string,
    amountRupees: number,
    reason: string,
    refundReference: string,
    config: ZohoPaymentsConfig
  ) {
    const dc = normalizeZohoRegion(config.region);
    const baseUrl = this.getBaseUrl(config.environment, dc);
    return {
      endpoint: `${baseUrl}/payments/${encodeURIComponent(gatewayPaymentId)}/refunds?account_id=${encodeURIComponent(config.accountId)}`,
      gatewayRefundId: `ZPAY-RFD-${Date.now().toString(36).toUpperCase()}`,
      requestBody: {
        amount: Number(amountRupees.toFixed(2)),
        reason,
        reference_number: refundReference,
      },
    };
  }

  /**
   * Creates a Zoho Payments Customer via `POST /api/v1/customers?account_id=...`
   * Required before enrolling a UPI AutoPay mandate.
   */
  static async createCustomer(
    input: ZohoCustomerInput,
    config: ZohoPaymentsConfig
  ): Promise<{ customerId: string; endpoint: string; rawResponse: Record<string, any> }> {
    const accountId = cleanZohoValue(config.accountId);
    if (!accountId) {
      throw new Error('Zoho Payments Account ID is required to create an AutoPay customer.');
    }
    const tokenMeta = await this.getAccessTokenWithMeta(config);
    const effectiveDc = tokenMeta.oauthRegion || normalizeZohoRegion(config.region || 'IN');
    const baseUrl = this.getBaseUrl(config.environment, effectiveDc);
    const endpoint = `${baseUrl}/customers?account_id=${encodeURIComponent(accountId)}`;

    const cleanPhone = String(input.phone || '').replace(/[^\d]/g, '').slice(-10);
    const body: Record<string, any> = {
      name: String(input.name || 'Customer').trim().slice(0, 120),
      email: String(input.email || '').trim(),
    };
    if (cleanPhone.length >= 10) {
      body.phone = cleanPhone;
      body.phone_country_code = input.phoneCountryCode || 'IN';
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Zoho-oauthtoken ${tokenMeta.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const text = await res.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { rawText: text };
    }

    if (!res.ok || (parsed.code !== undefined && Number(parsed.code) !== 0)) {
      throw new Error(
        `Zoho Create Customer API (${res.status}): ${parsed.message || parsed.error || text || 'Failed to create customer'}. Ensure your Zoho OAuth connection includes ZohoPay.customers.CREATE.`
      );
    }

    const rawCust = parsed.customer || parsed.customers || parsed.data || parsed;
    const cust = Array.isArray(rawCust) ? rawCust[0] || {} : rawCust || {};
    const customerId = String(cust.customer_id || cust.id || '').trim();
    if (!customerId) {
      throw new Error(`Zoho Create Customer response missing customer_id.`);
    }

    return { customerId, endpoint, rawResponse: parsed };
  }

  /**
   * Creates a Zoho Payments UPI AutoPay Mandate Enrollment Session via
   * `POST /api/v1/paymentsessions?account_id=...` (`type: 'mandate_enrollment'`).
   */
  static async createMandateEnrollmentSession(
    input: ZohoMandateEnrollmentInput,
    config: ZohoPaymentsConfig
  ): Promise<{
    paymentSessionId: string;
    mandateId: string;
    redirectUrl: string;
    status: string;
    endpoint: string;
    rawResponse: Record<string, any>;
  }> {
    const accountId = cleanZohoValue(config.accountId);
    if (!accountId) {
      throw new Error('Zoho Payments Account ID is required to enroll a UPI AutoPay mandate.');
    }
    const reqCurrency = String(input.currency || 'INR').trim().toUpperCase();
    if (reqCurrency !== 'INR') {
      throw new Error('Zoho Payments UPI AutoPay supports INR (Domestic India) only.');
    }

    const tokenMeta = await this.getAccessTokenWithMeta(config);
    const effectiveDc = tokenMeta.oauthRegion || normalizeZohoRegion(config.region || 'IN');
    const baseUrl = this.getBaseUrl(config.environment, effectiveDc);
    const endpoint = `${baseUrl}/paymentsessions?account_id=${encodeURIComponent(accountId)}`;

    const startDate = formatZohoMandateDate(input.startDate);
    const endDate = formatZohoMandateDate(input.endDate);

    const requestBody: Record<string, any> = {
      type: 'mandate_enrollment',
      amount: Number(input.amountMajor.toFixed(2)),
      currency: 'INR',
      customer_id: String(input.customerId),
      payment_method: 'upi',
      description: String(input.description || input.referenceNumber).slice(0, 200),
      reference_number: String(input.referenceNumber).slice(0, 80),
      return_url: input.returnUrl,
      mandate: {
        frequency: input.frequency,
        start_date: startDate,
        end_date: endDate,
        max_amount: Number((input.maxAmountMajor ?? input.amountMajor).toFixed(2)),
        ...(input.frequency !== 'as_presented' && input.debitDay
          ? { debit_day: Math.min(31, Math.max(1, Math.round(input.debitDay))) }
          : {}),
        ...(input.frequency !== 'as_presented' && input.debitRule
          ? { debit_rule: input.debitRule }
          : {}),
      },
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Zoho-oauthtoken ${tokenMeta.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    const text = await res.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { rawText: text };
    }

    if (!res.ok || (parsed.code !== undefined && Number(parsed.code) !== 0)) {
      throw new Error(
        `Zoho AutoPay Enrollment API (${res.status}): ${parsed.message || parsed.error_description || parsed.error || text || 'Mandate session creation failed'}`
      );
    }

    const rawSess =
      parsed.payments_session ||
      parsed.payments_sessions ||
      parsed.payment_session ||
      parsed.data ||
      parsed;
    const sess = Array.isArray(rawSess) ? rawSess[0] || {} : rawSess || {};

    const paymentSessionId = String(sess.payments_session_id || sess.payment_session_id || sess.id || '').trim();
    const mandateId = String(sess.mandate_id || sess.mandate?.mandate_id || '').trim();
    const redirectUrl = String(
      sess.payment_url || sess.url || sess.checkout_url || sess.mandate_url || parsed.url || ''
    ).trim();

    return {
      paymentSessionId,
      mandateId,
      redirectUrl,
      status: String(sess.status || 'pending_authorization'),
      endpoint,
      rawResponse: parsed,
    };
  }

  /**
   * Retrieves mandate status & details via `GET /api/v1/mandates/{mandate_id}?account_id=...`
   */
  static async fetchMandate(
    mandateId: string,
    config: ZohoPaymentsConfig
  ): Promise<{ endpoint: string; status: string; rawResponse: Record<string, any> }> {
    const accountId = cleanZohoValue(config.accountId);
    const tokenMeta = await this.getAccessTokenWithMeta(config);
    const effectiveDc = tokenMeta.oauthRegion || normalizeZohoRegion(config.region || 'IN');
    const baseUrl = this.getBaseUrl(config.environment, effectiveDc);
    const endpoint = `${baseUrl}/mandates/${encodeURIComponent(mandateId)}?account_id=${encodeURIComponent(accountId)}`;

    const res = await fetch(endpoint, {
      method: 'GET',
      headers: { Authorization: `Zoho-oauthtoken ${tokenMeta.accessToken}` },
    });
    const text = await res.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { rawText: text, httpStatus: res.status };
    }

    if (!res.ok || (parsed.code !== undefined && Number(parsed.code) !== 0)) {
      throw new Error(
        `Zoho Fetch Mandate API (${res.status}): ${parsed.message || parsed.error || text || 'Unable to retrieve mandate'}`
      );
    }

    const rawMandate = parsed.mandate || parsed.mandates || parsed.data || parsed;
    const mandate = Array.isArray(rawMandate) ? rawMandate[0] || {} : rawMandate || {};
    return {
      endpoint,
      status: String(mandate.status || 'unknown'),
      rawResponse: parsed,
    };
  }

  /**
   * Triggers a pre-debit NPCI notification (24h prior to debit) via `POST /api/v1/mandates/notify?account_id=...`
   */
  static async sendMandateNotification(
    input: ZohoMandateNotifyInput,
    config: ZohoPaymentsConfig
  ): Promise<{
    notificationId: string;
    status: string;
    executionDate: string;
    endpoint: string;
    rawResponse: Record<string, any>;
  }> {
    const accountId = cleanZohoValue(config.accountId);
    const tokenMeta = await this.getAccessTokenWithMeta(config);
    const effectiveDc = tokenMeta.oauthRegion || normalizeZohoRegion(config.region || 'IN');
    const baseUrl = this.getBaseUrl(config.environment, effectiveDc);
    const endpoint = `${baseUrl}/mandates/notify?account_id=${encodeURIComponent(accountId)}`;

    const executionDate = formatZohoMandateDate(input.executionDate);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Zoho-oauthtoken ${tokenMeta.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mandate_id: String(input.mandateId),
        amount: Number(input.amountMajor.toFixed(2)),
        execution_date: executionDate,
      }),
    });

    const text = await res.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { rawText: text };
    }

    if (!res.ok || (parsed.code !== undefined && Number(parsed.code) !== 0)) {
      throw new Error(
        `Zoho Mandate Notify API (${res.status}): ${parsed.message || parsed.error || text || 'Pre-debit notification failed'}`
      );
    }

    const rawNotif =
      parsed.mandate_notification || parsed.notification || parsed.data || parsed;
    const notif = Array.isArray(rawNotif) ? rawNotif[0] || {} : rawNotif || {};
    return {
      notificationId: String(
        notif.mandate_notification_id || notif.notification_id || notif.id || ''
      ).trim(),
      status: String(notif.status || 'sent'),
      executionDate,
      endpoint,
      rawResponse: parsed,
    };
  }

  /**
   * Retrieves mandate pre-debit notification status via `GET /api/v1/mandates/notifications/{id}?account_id=...`
   */
  static async fetchMandateNotification(
    notificationId: string,
    config: ZohoPaymentsConfig
  ): Promise<{ endpoint: string; status: string; rawResponse: Record<string, any> }> {
    const accountId = cleanZohoValue(config.accountId);
    const tokenMeta = await this.getAccessTokenWithMeta(config);
    const effectiveDc = tokenMeta.oauthRegion || normalizeZohoRegion(config.region || 'IN');
    const baseUrl = this.getBaseUrl(config.environment, effectiveDc);
    const endpoint = `${baseUrl}/mandates/notifications/${encodeURIComponent(notificationId)}?account_id=${encodeURIComponent(accountId)}`;

    const res = await fetch(endpoint, {
      method: 'GET',
      headers: { Authorization: `Zoho-oauthtoken ${tokenMeta.accessToken}` },
    });
    const text = await res.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { rawText: text, httpStatus: res.status };
    }
    const rawNotif = parsed.mandate_notification || parsed.notification || parsed.data || parsed;
    const notif = Array.isArray(rawNotif) ? rawNotif[0] || {} : rawNotif || {};
    return {
      endpoint,
      status: String(notif.status || 'unknown'),
      rawResponse: parsed,
    };
  }

  /**
   * Creates a payment session specifically for mandate execution (`type: 'mandate_execution'`).
   */
  static async createMandateExecutionSession(
    input: {
      customerId: string;
      amountMajor: number;
      invoiceNumber: string;
      description: string;
    },
    config: ZohoPaymentsConfig
  ): Promise<{ paymentSessionId: string; endpoint: string; rawResponse: Record<string, any> }> {
    const accountId = cleanZohoValue(config.accountId);
    const tokenMeta = await this.getAccessTokenWithMeta(config);
    const effectiveDc = tokenMeta.oauthRegion || normalizeZohoRegion(config.region || 'IN');
    const baseUrl = this.getBaseUrl(config.environment, effectiveDc);
    const endpoint = `${baseUrl}/paymentsessions?account_id=${encodeURIComponent(accountId)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Zoho-oauthtoken ${tokenMeta.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'mandate_execution',
        amount: String(Number(input.amountMajor.toFixed(2))),
        currency: 'INR',
        customer_id: String(input.customerId),
        invoice_number: String(input.invoiceNumber).slice(0, 50),
        description: String(input.description || 'Recurring UPI AutoPay debit').slice(0, 200),
      }),
    });

    const text = await res.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { rawText: text };
    }

    if (!res.ok || (parsed.code !== undefined && Number(parsed.code) !== 0)) {
      throw new Error(
        `Zoho Execution Session API (${res.status}): ${parsed.message || parsed.error || text || 'Failed to create execution session'}`
      );
    }

    const rawSess =
      parsed.payments_session ||
      parsed.payments_sessions ||
      parsed.payment_session ||
      parsed.data ||
      parsed;
    const sess = Array.isArray(rawSess) ? rawSess[0] || {} : rawSess || {};
    const paymentSessionId = String(sess.payments_session_id || sess.payment_session_id || sess.id || '').trim();
    if (!paymentSessionId) {
      throw new Error('Zoho Execution Session response missing payments_session_id.');
    }

    return { paymentSessionId, endpoint, rawResponse: parsed };
  }

  /**
   * Executes an active UPI AutoPay mandate via `POST /api/v1/mandates/execute?account_id=...`
   */
  static async executeMandate(
    input: ZohoMandateExecuteInput,
    config: ZohoPaymentsConfig
  ): Promise<{
    paymentId: string;
    status: string;
    endpoint: string;
    rawResponse: Record<string, any>;
  }> {
    const accountId = cleanZohoValue(config.accountId);
    const tokenMeta = await this.getAccessTokenWithMeta(config);
    const effectiveDc = tokenMeta.oauthRegion || normalizeZohoRegion(config.region || 'IN');
    const baseUrl = this.getBaseUrl(config.environment, effectiveDc);
    const endpoint = `${baseUrl}/mandates/execute?account_id=${encodeURIComponent(accountId)}`;

    const body: Record<string, any> = {
      customer_id: String(input.customerId),
      mandate_id: String(input.mandateId),
      payments_session_id: String(input.paymentsSessionId),
      invoice_number: String(input.invoiceNumber).slice(0, 50),
      amount: Number(input.amountMajor.toFixed(2)),
    };
    if (input.mandateNotificationId) {
      body.mandate_notification_id = String(input.mandateNotificationId);
    }
    if (input.receiptEmail && input.receiptEmail.includes('@')) {
      body.receipt_email = input.receiptEmail.trim();
    }
    if (input.phone) {
      const cleanPhone = String(input.phone).replace(/[^\d]/g, '').slice(-10);
      if (cleanPhone.length >= 10) {
        body.phone = cleanPhone;
        body.phone_country_code = input.phoneCountryCode || 'IN';
      }
    }
    if (input.description) {
      body.description = String(input.description).slice(0, 200);
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Zoho-oauthtoken ${tokenMeta.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const text = await res.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { rawText: text };
    }

    if (!res.ok || (parsed.code !== undefined && Number(parsed.code) !== 0)) {
      throw new Error(
        `Zoho Execute Mandate API (${res.status}): ${parsed.message || parsed.error || text || 'Mandate execution failed'}`
      );
    }

    const rawPay = parsed.payment || parsed.payments || parsed.mandate_execution || parsed.data || parsed;
    const pay = Array.isArray(rawPay) ? rawPay[0] || {} : rawPay || {};
    return {
      paymentId: String(pay.payment_id || pay.id || '').trim(),
      status: String(pay.status || 'initiated'),
      endpoint,
      rawResponse: parsed,
    };
  }
}
