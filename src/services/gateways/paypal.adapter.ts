import crypto from 'crypto';

export interface PayPalConfig {
  environment: 'SANDBOX' | 'PRODUCTION';
  clientId: string;
  clientSecret: string;
  merchantId?: string;
  webhookId?: string;
  inrToUsdRate?: number;
}

export interface PayPalOrderCreateInput {
  txnid: string;
  orderNumber: string;
  amountPaise: number;
  requestedCurrency?: string;
  exchangeRateFromInr?: number;
  description: string;
  brandName?: string;
  returnUrl: string;
  cancelUrl: string;
}

export interface PayPalOrderCreateResult {
  paypalOrderId: string;
  status: string;
  approveUrl: string;
  currencyCode: string;
  amountValue: string;
  convertedFromInr: boolean;
  endpoint: string;
  raw: Record<string, any>;
}

export interface PayPalCaptureResult {
  paypalOrderId: string;
  orderStatus: string;
  captureId: string;
  captureStatus: string;
  currencyCode: string;
  amountValue: string;
  payerEmail?: string;
  payerName?: string;
  raw: Record<string, any>;
}

const PAYPAL_SUPPORTED_CURRENCIES = new Set([
  'USD',
  'EUR',
  'GBP',
  'AUD',
  'CAD',
  'SGD',
  'JPY',
  'CHF',
  'HKD',
  'NZD',
  'SEK',
  'DKK',
  'NOK',
  'PLN',
  'CZK',
  'HUF',
  'ILS',
  'MXN',
  'BRL',
  'MYR',
  'PHP',
  'THB',
  'TWD',
]);

const PAYPAL_ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'HUF', 'TWD']);

const FALLBACK_RATES_FROM_INR: Record<string, number> = {
  USD: 1 / 85,
  EUR: 1 / 92,
  GBP: 1 / 108,
  AUD: 1 / 55,
  CAD: 1 / 61,
  SGD: 1 / 63,
  JPY: 1.8,
  CHF: 1 / 96,
  HKD: 1 / 10.9,
  NZD: 1 / 50,
};

function cleanScalar(val?: string | null): string {
  return String(val || '')
    .replace(/[\r\n\t]/g, '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim();
}

export class PayPalAdapter {
  static getBaseUrl(environment: 'SANDBOX' | 'PRODUCTION'): string {
    return environment === 'PRODUCTION'
      ? 'https://api-m.paypal.com'
      : 'https://api-m.sandbox.paypal.com';
  }

  static resolveCurrencyAndAmount(
    amountPaise: number,
    requestedCurrency?: string,
    exchangeRateFromInr?: number,
    inrPerUsdOverride?: number
  ): { currencyCode: string; amountValue: string; convertedFromInr: boolean } {
    const inrRupees = Math.max(0.01, (Number(amountPaise) || 0) / 100);
    const reqCurr = String(requestedCurrency || 'INR').trim().toUpperCase();
    const inrPerUsd =
      inrPerUsdOverride && Number.isFinite(inrPerUsdOverride) && inrPerUsdOverride > 1
        ? inrPerUsdOverride
        : 85;

    let currencyCode = 'USD';
    let convertedMajor = inrRupees / inrPerUsd;
    let convertedFromInr = true;

    if (PAYPAL_SUPPORTED_CURRENCIES.has(reqCurr)) {
      currencyCode = reqCurr;
      const rate =
        exchangeRateFromInr && Number.isFinite(exchangeRateFromInr) && exchangeRateFromInr > 0
          ? exchangeRateFromInr
          : FALLBACK_RATES_FROM_INR[reqCurr] || 1 / inrPerUsd;
      convertedMajor = inrRupees * rate;
      convertedFromInr = reqCurr !== 'INR';
    } else {
      currencyCode = 'USD';
      convertedMajor = inrRupees / inrPerUsd;
      convertedFromInr = true;
    }

    if (PAYPAL_ZERO_DECIMAL_CURRENCIES.has(currencyCode)) {
      const whole = Math.max(1, Math.round(convertedMajor));
      return {
        currencyCode,
        amountValue: String(whole),
        convertedFromInr,
      };
    }

    const rounded = Math.max(0.01, Math.round(convertedMajor * 100) / 100);
    return {
      currencyCode,
      amountValue: rounded.toFixed(2),
      convertedFromInr,
    };
  }

  private static async requestAccessTokenForEnv(
    clientId: string,
    clientSecret: string,
    environment: 'SANDBOX' | 'PRODUCTION'
  ): Promise<{
    ok: boolean;
    status: number;
    baseUrl: string;
    accessToken?: string;
    appId?: string;
    scope?: string;
    expiresIn?: number;
    errorMessage?: string;
  }> {
    const baseUrl = this.getBaseUrl(environment);
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    const res = await fetch(`${baseUrl}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: 'grant_type=client_credentials',
    });

    const data: any = await res.json().catch(() => ({}));
    if (res.ok && data.access_token) {
      return {
        ok: true,
        status: res.status,
        baseUrl,
        accessToken: String(data.access_token),
        appId: data.app_id ? String(data.app_id) : undefined,
        scope: data.scope ? String(data.scope) : undefined,
        expiresIn: Number(data.expires_in || 0),
      };
    }

    return {
      ok: false,
      status: res.status,
      baseUrl,
      errorMessage:
        data.error_description ||
        data.message ||
        data.error ||
        `PayPal OAuth failed with HTTP ${res.status}`,
    };
  }

  static async getAccessToken(config: PayPalConfig): Promise<{
    accessToken: string;
    environment: 'SANDBOX' | 'PRODUCTION';
    baseUrl: string;
    appId?: string;
  }> {
    const clientId = cleanScalar(config.clientId);
    const clientSecret = cleanScalar(config.clientSecret);
    if (!clientId || !clientSecret) {
      throw new Error(
        'PayPal Client ID and Client Secret are required. Open Admin Portal → 8. Payment Gateways → PayPal Easy Setup.'
      );
    }

    const primaryEnv = config.environment === 'SANDBOX' ? 'SANDBOX' : 'PRODUCTION';
    const primary = await this.requestAccessTokenForEnv(clientId, clientSecret, primaryEnv);
    if (primary.ok && primary.accessToken) {
      return {
        accessToken: primary.accessToken,
        environment: primaryEnv,
        baseUrl: primary.baseUrl,
        appId: primary.appId,
      };
    }

    // Helpful hint if user has Sandbox keys while set to Production (or vice versa)
    if (primary.status === 401) {
      const altEnv: 'SANDBOX' | 'PRODUCTION' = primaryEnv === 'PRODUCTION' ? 'SANDBOX' : 'PRODUCTION';
      const alt = await this.requestAccessTokenForEnv(clientId, clientSecret, altEnv);
      if (alt.ok && alt.accessToken) {
        return {
          accessToken: alt.accessToken,
          environment: altEnv,
          baseUrl: alt.baseUrl,
          appId: alt.appId,
        };
      }
    }

    throw new Error(
      `PayPal authentication failed (${primary.baseUrl}): ${primary.errorMessage || 'Invalid Client ID or Client Secret'}`
    );
  }

  static async verifyCredentials(config: PayPalConfig): Promise<{
    verified: boolean;
    detectedEnvironment: 'SANDBOX' | 'PRODUCTION';
    environmentAutoSwitched: boolean;
    apiBaseUrl: string;
    appId?: string;
    signaturePreview: string;
    message: string;
  }> {
    const clientId = cleanScalar(config.clientId);
    const clientSecret = cleanScalar(config.clientSecret);
    const requestedEnv = config.environment === 'SANDBOX' ? 'SANDBOX' : 'PRODUCTION';

    const signaturePreview =
      crypto
        .createHmac('sha256', clientSecret || 'MISSING_SECRET')
        .update(`${clientId || 'PAYPAL'}|ORDERS_V2|${requestedEnv}`)
        .digest('hex')
        .slice(0, 32) + '...';

    if (!clientId || !clientSecret) {
      return {
        verified: false,
        detectedEnvironment: requestedEnv,
        environmentAutoSwitched: false,
        apiBaseUrl: this.getBaseUrl(requestedEnv),
        signaturePreview,
        message: 'Missing PayPal Client ID or Client Secret. Paste both from developer.paypal.com.',
      };
    }

    const isPlaceholder =
      clientId.includes('xperiserv') ||
      clientId === 'PAYPAL_LIVE_CLIENT_ID' ||
      clientSecret === 'PAYPAL_CLIENT_SECRET_PROD' ||
      clientSecret === 'PAYPAL_LIVE_CLIENT_SECRET';

    if (isPlaceholder) {
      return {
        verified: false,
        detectedEnvironment: requestedEnv,
        environmentAutoSwitched: false,
        apiBaseUrl: this.getBaseUrl(requestedEnv),
        signaturePreview,
        message:
          'Placeholder PayPal keys detected. Paste your real Client ID & Client Secret from developer.paypal.com.',
      };
    }

    const primary = await this.requestAccessTokenForEnv(clientId, clientSecret, requestedEnv);
    if (primary.ok) {
      return {
        verified: true,
        detectedEnvironment: requestedEnv,
        environmentAutoSwitched: false,
        apiBaseUrl: primary.baseUrl,
        appId: primary.appId,
        signaturePreview,
        message: `PayPal ${requestedEnv === 'PRODUCTION' ? 'Live' : 'Sandbox'} OAuth2 connected (${primary.baseUrl})! App: ${primary.appId || 'Verified'} · Orders v2 Hosted Checkout ready.`,
      };
    }

    // Auto-detect opposite environment on 401 invalid_client
    if (primary.status === 401) {
      const altEnv: 'SANDBOX' | 'PRODUCTION' = requestedEnv === 'PRODUCTION' ? 'SANDBOX' : 'PRODUCTION';
      const alt = await this.requestAccessTokenForEnv(clientId, clientSecret, altEnv);
      if (alt.ok) {
        return {
          verified: true,
          detectedEnvironment: altEnv,
          environmentAutoSwitched: true,
          apiBaseUrl: alt.baseUrl,
          appId: alt.appId,
          signaturePreview,
          message: `Auto-detected ${altEnv === 'PRODUCTION' ? 'Live (Production)' : 'Sandbox (Test)'} PayPal keys! Environment automatically switched to ${altEnv} and verified (${alt.baseUrl}).`,
        };
      }
    }

    return {
      verified: false,
      detectedEnvironment: requestedEnv,
      environmentAutoSwitched: false,
      apiBaseUrl: primary.baseUrl,
      signaturePreview,
      message: `PayPal API rejected credentials (${primary.status}): ${primary.errorMessage || 'Invalid Client ID or Client Secret'}. Double-check you copied both Client ID and Secret from the same PayPal app.`,
    };
  }

  static async createOrder(
    input: PayPalOrderCreateInput,
    config: PayPalConfig
  ): Promise<PayPalOrderCreateResult> {
    const auth = await this.getAccessToken(config);
    const { currencyCode, amountValue, convertedFromInr } = this.resolveCurrencyAndAmount(
      input.amountPaise,
      input.requestedCurrency,
      input.exchangeRateFromInr,
      config.inrToUsdRate
    );

    const safeDesc = String(input.description || `Order ${input.orderNumber}`).slice(0, 127);
    const safeInvoiceId = `${input.orderNumber}-${input.txnid.slice(-6)}`.slice(0, 127);
    const safeBrand = String(input.brandName || 'Allientic Checkout').slice(0, 127);

    const payload: Record<string, any> = {
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: input.txnid.slice(0, 256),
          custom_id: input.txnid.slice(0, 127),
          invoice_id: safeInvoiceId,
          description: safeDesc,
          amount: {
            currency_code: currencyCode,
            value: amountValue,
          },
        },
      ],
      application_context: {
        brand_name: safeBrand,
        landing_page: 'BILLING',
        shipping_preference: 'NO_SHIPPING',
        user_action: 'PAY_NOW',
        return_url: input.returnUrl,
        cancel_url: input.cancelUrl,
      },
    };

    const endpoint = `${auth.baseUrl}/v2/checkout/orders`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'PayPal-Request-Id': `allientic-${input.txnid}`,
        Prefer: 'return=representation',
      },
      body: JSON.stringify(payload),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = Array.isArray(data.details) && data.details[0]
        ? `${data.details[0].issue || ''} ${data.details[0].description || ''}`.trim()
        : '';
      const errMsg = [data.message || data.name || `HTTP ${res.status}`, detail]
        .filter(Boolean)
        .join(' — ');
      throw new Error(`PayPal Create Order failed: ${errMsg}`);
    }

    const links: Array<{ rel?: string; href?: string }> = Array.isArray(data.links) ? data.links : [];
    const approveLink =
      links.find((l) => l.rel === 'approve')?.href ||
      links.find((l) => l.rel === 'payer-action')?.href ||
      '';

    if (!data.id || !approveLink) {
      throw new Error(
        `PayPal created order (${data.id || 'unknown'}) but did not return a checkout approval URL.`
      );
    }

    return {
      paypalOrderId: String(data.id),
      status: String(data.status || 'CREATED'),
      approveUrl: approveLink,
      currencyCode,
      amountValue,
      convertedFromInr,
      endpoint,
      raw: data,
    };
  }

  static extractCaptureDetails(data: any, fallbackOrderId: string): PayPalCaptureResult {
    const purchaseUnit = Array.isArray(data?.purchase_units) ? data.purchase_units[0] : null;
    const capture = Array.isArray(purchaseUnit?.payments?.captures)
      ? purchaseUnit.payments.captures[0]
      : null;

    const payerGiven = data?.payer?.name?.given_name || '';
    const payerSurname = data?.payer?.name?.surname || '';
    const payerName = [payerGiven, payerSurname].filter(Boolean).join(' ').trim() || undefined;

    return {
      paypalOrderId: String(data?.id || fallbackOrderId),
      orderStatus: String(data?.status || '').toUpperCase(),
      captureId: String(capture?.id || ''),
      captureStatus: String(capture?.status || data?.status || '').toUpperCase(),
      currencyCode: String(
        capture?.amount?.currency_code || purchaseUnit?.amount?.currency_code || 'USD'
      ),
      amountValue: String(capture?.amount?.value || purchaseUnit?.amount?.value || '0.00'),
      payerEmail: data?.payer?.email_address ? String(data.payer.email_address) : undefined,
      payerName,
      raw: data || {},
    };
  }

  static async getOrder(paypalOrderId: string, config: PayPalConfig): Promise<PayPalCaptureResult> {
    const auth = await this.getAccessToken(config);
    const res = await fetch(
      `${auth.baseUrl}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${auth.accessToken}`,
          Accept: 'application/json',
        },
      }
    );
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        `PayPal Order lookup failed (${res.status}): ${data.message || data.name || 'Unknown error'}`
      );
    }
    return this.extractCaptureDetails(data, paypalOrderId);
  }

  static async captureOrder(
    paypalOrderId: string,
    config: PayPalConfig
  ): Promise<PayPalCaptureResult> {
    const auth = await this.getAccessToken(config);
    const res = await fetch(
      `${auth.baseUrl}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'PayPal-Request-Id': `cap-${paypalOrderId}`,
          Prefer: 'return=representation',
        },
        body: '{}',
      }
    );

    const data: any = await res.json().catch(() => ({}));

    if (res.ok) {
      return this.extractCaptureDetails(data, paypalOrderId);
    }

    // Handle idempotent double-capture gracefully (browser refresh or concurrent webhook)
    const issue = Array.isArray(data.details) ? String(data.details[0]?.issue || '') : '';
    if (issue === 'ORDER_ALREADY_CAPTURED' || data.name === 'UNPROCESSABLE_ENTITY') {
      const existing = await this.getOrder(paypalOrderId, config);
      if (existing.orderStatus === 'COMPLETED' || existing.captureStatus === 'COMPLETED') {
        return existing;
      }
    }

    const detail = Array.isArray(data.details) && data.details[0]
      ? `${data.details[0].issue || ''} ${data.details[0].description || ''}`.trim()
      : '';
    throw new Error(
      `PayPal Capture failed (${res.status}): ${[data.message || data.name, detail].filter(Boolean).join(' — ')}`
    );
  }

  static async verifyWebhookSignature(
    headers: Record<string, any>,
    rawBody: string | Record<string, any>,
    config: PayPalConfig
  ): Promise<boolean> {
    const webhookId = cleanScalar(config.webhookId);
    if (!webhookId) return false;

    const getHeader = (name: string) =>
      String(headers[name.toLowerCase()] || headers[name] || '').trim();

    const transmissionId = getHeader('paypal-transmission-id');
    const transmissionTime = getHeader('paypal-transmission-time');
    const certUrl = getHeader('paypal-cert-url');
    const authAlgo = getHeader('paypal-auth-algo');
    const transmissionSig = getHeader('paypal-transmission-sig');

    if (!transmissionId || !transmissionTime || !certUrl || !authAlgo || !transmissionSig) {
      return false;
    }

    let webhookEvent: any = rawBody;
    if (typeof rawBody === 'string') {
      try {
        webhookEvent = JSON.parse(rawBody);
      } catch {
        return false;
      }
    }

    try {
      const auth = await this.getAccessToken(config);
      const res = await fetch(`${auth.baseUrl}/v1/notifications/verify-webhook-signature`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          transmission_id: transmissionId,
          transmission_time: transmissionTime,
          cert_url: certUrl,
          auth_algo: authAlgo,
          transmission_sig: transmissionSig,
          webhook_id: webhookId,
          webhook_event: webhookEvent,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      return res.ok && String(data.verification_status || '').toUpperCase() === 'SUCCESS';
    } catch {
      return false;
    }
  }
}
