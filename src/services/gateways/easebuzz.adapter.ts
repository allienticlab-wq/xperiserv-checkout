import crypto from 'crypto';

/**
 * EASEBUZZ INDIA PAYMENT GATEWAY ADAPTER (DOMESTIC INDIA - INR ONLY)
 * Implements official Easebuzz Pay Initiate Link API (/payment/initiateLink),
 * Transaction Retrieval API (/transaction/v1/retrieve), and Refund API (/transaction/v1/refund).
 *
 * Forward SHA-512 Hash Sequence (10 UDFs):
 *   key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5|udf6|udf7|udf8|udf9|udf10|salt
 *
 * Reverse Callback SHA-512 Hash Sequence (10 UDFs):
 *   salt|status|udf10|udf9|udf8|udf7|udf6|udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key
 */

export interface EasebuzzPaymentRequest {
  txnid: string;
  amount: string; // Strictly 2 decimal places e.g. "4999.00" (INR)
  currency?: string; // Must be "INR"
  productinfo: string;
  firstname: string;
  email: string;
  phone: string;
  surl: string;
  furl: string;
  udf1?: string;
  udf2?: string;
  udf3?: string;
  udf4?: string;
  udf5?: string;
  udf6?: string;
  udf7?: string;
  udf8?: string;
  udf9?: string;
  udf10?: string;
  subMerchantId?: string;
}

export interface EasebuzzConfig {
  merchantKey: string;
  merchantSalt: string;
  subMerchantId?: string;
  environment: 'SANDBOX' | 'PRODUCTION';
}

export class EasebuzzIndiaAdapter {
  /**
   * Returns official Easebuzz endpoints for SANDBOX (testpay) and PRODUCTION (pay)
   */
  static getEndpoints(environment: 'SANDBOX' | 'PRODUCTION') {
    const isProd = environment === 'PRODUCTION';
    const payBaseUrl = isProd ? 'https://pay.easebuzz.in' : 'https://testpay.easebuzz.in';
    const dashboardBaseUrl = isProd ? 'https://dashboard.easebuzz.in' : 'https://testdashboard.easebuzz.in';
    return {
      payBaseUrl,
      initiateLinkUrl: `${payBaseUrl}/payment/initiateLink`,
      checkoutRedirectBase: `${payBaseUrl}/pay`,
      retrieveUrl: `${dashboardBaseUrl}/transaction/v1/retrieve`,
      refundUrl: `${dashboardBaseUrl}/transaction/v1/refund`,
    };
  }

  /**
   * Sanitizes fields so that exact values hashed match the form-urlencoded POST body sent to Easebuzz
   */
  static sanitizeFields(input: EasebuzzPaymentRequest, config: EasebuzzConfig) {
    const cleanKey = String(config.merchantKey || '').trim();
    const cleanSalt = String(config.merchantSalt || '').trim();
    const cleanTxnid = String(input.txnid || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    const numericAmount = Number(input.amount);
    const formattedAmount = Number.isFinite(numericAmount) && numericAmount > 0 ? numericAmount.toFixed(2) : '1.00';
    // Easebuzz productinfo works best with alphanumeric, spaces, hyphens, underscores
    const cleanProductInfo =
      String(input.productinfo || 'Order Payment')
        .replace(/[|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 95) || 'Order Payment';
    const cleanFirstname =
      String(input.firstname || 'Customer')
        .replace(/[|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60) || 'Customer';
    const cleanEmail = String(input.email || 'customer@example.com').trim();
    const cleanPhone = String(input.phone || '').replace(/[^0-9]/g, '').slice(-10) || '9999999999';

    const udf1 = String(input.udf1 ?? '').replace(/[|]/g, '').trim();
    const udf2 = String(input.udf2 ?? '').replace(/[|]/g, '').trim();
    const udf3 = String(input.udf3 ?? '').replace(/[|]/g, '').trim();
    const udf4 = String(input.udf4 ?? '').replace(/[|]/g, '').trim();
    const udf5 = String(input.udf5 ?? '').replace(/[|]/g, '').trim();
    const udf6 = String(input.udf6 ?? '').replace(/[|]/g, '').trim();
    const udf7 = String(input.udf7 ?? '').replace(/[|]/g, '').trim();
    const udf8 = String(input.udf8 ?? '').replace(/[|]/g, '').trim();
    const udf9 = String(input.udf9 ?? '').replace(/[|]/g, '').trim();
    const udf10 = String(input.udf10 ?? '').replace(/[|]/g, '').trim();

    return {
      cleanKey,
      cleanSalt,
      cleanTxnid,
      formattedAmount,
      cleanProductInfo,
      cleanFirstname,
      cleanEmail,
      cleanPhone,
      udf1,
      udf2,
      udf3,
      udf4,
      udf5,
      udf6,
      udf7,
      udf8,
      udf9,
      udf10,
    };
  }

  /**
   * Generates official Easebuzz SHA-512 forward payment hash:
   * key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5|udf6|udf7|udf8|udf9|udf10|salt
   */
  static generatePaymentHash(input: EasebuzzPaymentRequest, config: EasebuzzConfig): string {
    const s = this.sanitizeFields(input, config);
    const rawHashString = [
      s.cleanKey,
      s.cleanTxnid,
      s.formattedAmount,
      s.cleanProductInfo,
      s.cleanFirstname,
      s.cleanEmail,
      s.udf1,
      s.udf2,
      s.udf3,
      s.udf4,
      s.udf5,
      s.udf6,
      s.udf7,
      s.udf8,
      s.udf9,
      s.udf10,
      s.cleanSalt,
    ].join('|');

    return crypto.createHash('sha512').update(rawHashString, 'utf8').digest('hex').toLowerCase();
  }

  /**
   * Verifies Easebuzz reverse callback response hash:
   * salt|status|udf10|udf9|udf8|udf7|udf6|udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key
   */
  static verifyCallbackHash(
    payload: Record<string, string>,
    config: EasebuzzConfig
  ): { isValid: boolean; computedHash: string } {
    const cleanSalt = String(config.merchantSalt || '').trim();
    const cleanKey = String(payload.key || config.merchantKey || '').trim();
    const status = String(payload.status || '').trim();
    const txnid = String(payload.txnid || '').trim();
    const amount = String(payload.amount || '').trim();
    const productinfo = String(payload.productinfo || '').trim();
    const firstname = String(payload.firstname || '').trim();
    const email = String(payload.email || '').trim();

    const udf1 = String(payload.udf1 ?? '').trim();
    const udf2 = String(payload.udf2 ?? '').trim();
    const udf3 = String(payload.udf3 ?? '').trim();
    const udf4 = String(payload.udf4 ?? '').trim();
    const udf5 = String(payload.udf5 ?? '').trim();
    const udf6 = String(payload.udf6 ?? '').trim();
    const udf7 = String(payload.udf7 ?? '').trim();
    const udf8 = String(payload.udf8 ?? '').trim();
    const udf9 = String(payload.udf9 ?? '').trim();
    const udf10 = String(payload.udf10 ?? '').trim();

    const reverseString = [
      cleanSalt,
      status,
      udf10,
      udf9,
      udf8,
      udf7,
      udf6,
      udf5,
      udf4,
      udf3,
      udf2,
      udf1,
      email,
      firstname,
      productinfo,
      amount,
      txnid,
      cleanKey,
    ].join('|');

    const computedHash = crypto.createHash('sha512').update(reverseString, 'utf8').digest('hex').toLowerCase();
    const receivedHash = String(payload.hash || '').trim().toLowerCase();

    return {
      isValid: Boolean(receivedHash && computedHash === receivedHash),
      computedHash,
    };
  }

  /**
   * Initiates a real Easebuzz Hosted Checkout session via POST /payment/initiateLink
   * and returns the hosted payment URL: https://pay.easebuzz.in/pay/{access_key}
   */
  static async initiatePayment(
    input: EasebuzzPaymentRequest,
    config: EasebuzzConfig
  ): Promise<{
    accessKey: string;
    redirectUrl: string;
    requestHash: string;
    endpoint: string;
    rawResponse: any;
  }> {
    const currency = String(input.currency || 'INR').trim().toUpperCase();
    if (currency !== 'INR') {
      throw new Error(`Easebuzz India PG supports domestic INR payments only (received ${currency}).`);
    }

    const s = this.sanitizeFields(input, config);
    if (!s.cleanKey || !s.cleanSalt) {
      throw new Error('Easebuzz Merchant Key and Merchant Salt are required to initiate payment.');
    }

    const requestHash = this.generatePaymentHash(input, config);
    const endpoints = this.getEndpoints(config.environment);

    const formParams = new URLSearchParams();
    formParams.set('key', s.cleanKey);
    formParams.set('txnid', s.cleanTxnid);
    formParams.set('amount', s.formattedAmount);
    formParams.set('productinfo', s.cleanProductInfo);
    formParams.set('firstname', s.cleanFirstname);
    formParams.set('phone', s.cleanPhone);
    formParams.set('email', s.cleanEmail);
    formParams.set('surl', input.surl);
    formParams.set('furl', input.furl);
    formParams.set('hash', requestHash);
    formParams.set('udf1', s.udf1);
    formParams.set('udf2', s.udf2);
    formParams.set('udf3', s.udf3);
    formParams.set('udf4', s.udf4);
    formParams.set('udf5', s.udf5);
    formParams.set('udf6', s.udf6);
    formParams.set('udf7', s.udf7);
    formParams.set('udf8', s.udf8);
    formParams.set('udf9', s.udf9);
    formParams.set('udf10', s.udf10);

    if (config.subMerchantId && String(config.subMerchantId).trim()) {
      // Only pass sub_merchant_id if merchant explicitly configured an Easebuzz sub-merchant ID
      // Note: Do not set sub_merchant_id equal to merchantKey
      const subId = String(config.subMerchantId).trim();
      if (subId !== s.cleanKey) {
        formParams.set('sub_merchant_id', subId);
      }
    }

    const response = await fetch(endpoints.initiateLinkUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: formParams.toString(),
    });

    const rawText = await response.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error(`Easebuzz initiateLink returned non-JSON response (HTTP ${response.status}): ${rawText.slice(0, 240)}`);
    }

    if (Number(parsed?.status) !== 1 || !parsed?.data) {
      const errDesc = parsed?.error_desc || parsed?.data || parsed?.message || 'Easebuzz initiateLink failed';
      throw new Error(`Easebuzz PG Error: ${errDesc}`);
    }

    const dataStr = String(parsed.data).trim();
    const redirectUrl = dataStr.startsWith('http')
      ? dataStr
      : `${endpoints.checkoutRedirectBase}/${encodeURIComponent(dataStr)}`;

    return {
      accessKey: dataStr,
      redirectUrl,
      requestHash,
      endpoint: endpoints.initiateLinkUrl,
      rawResponse: parsed,
    };
  }

  /**
   * Builds Easebuzz Refund API payload (/transaction/v1/refund)
   * Refund hash: sha512(key|txnid|amount|refund_amount|email|phone|salt)
   */
  static buildRefundPayload(
    txnid: string,
    transactionAmountMajor: string,
    refundAmountMajor: string,
    email: string,
    phone: string,
    config: EasebuzzConfig
  ) {
    const cleanKey = String(config.merchantKey || '').trim();
    const cleanSalt = String(config.merchantSalt || '').trim();
    const cleanTxnid = String(txnid || '').trim();
    const cleanAmt = Number(transactionAmountMajor || 0).toFixed(2);
    const cleanRefundAmt = Number(refundAmountMajor || 0).toFixed(2);
    const cleanEmail = String(email || 'customer@example.com').trim();
    const cleanPhone = String(phone || '9999999999').replace(/[^0-9]/g, '').slice(-10) || '9999999999';

    const rawString = `${cleanKey}|${cleanTxnid}|${cleanAmt}|${cleanRefundAmt}|${cleanEmail}|${cleanPhone}|${cleanSalt}`;
    const hash = crypto.createHash('sha512').update(rawString, 'utf8').digest('hex').toLowerCase();
    const endpoints = this.getEndpoints(config.environment);

    return {
      endpoint: endpoints.refundUrl,
      payload: {
        key: cleanKey,
        txnid: cleanTxnid,
        amount: cleanAmt,
        refund_amount: cleanRefundAmt,
        email: cleanEmail,
        phone: cleanPhone,
        hash,
      },
    };
  }

  /**
   * Verifies Easebuzz Merchant Key & Salt by performing a live SHA-512 hash & initiateLink / retrieve check
   */
  static async verifyCredentials(config: EasebuzzConfig): Promise<{
    verified: boolean;
    status: string;
    message: string;
    details: Record<string, any>;
  }> {
    const cleanKey = String(config.merchantKey || '').trim();
    const cleanSalt = String(config.merchantSalt || '').trim();
    const endpoints = this.getEndpoints(config.environment);

    if (!cleanKey || !cleanSalt) {
      return {
        verified: false,
        status: 'MISSING_CREDENTIALS',
        message: 'Easebuzz Merchant Key and Merchant Salt are required.',
        details: { environment: config.environment },
      };
    }

    // Perform a live initiateLink probe with a 1.00 INR diagnostic payload to confirm Key & Salt match on Easebuzz servers
    const probeTxnId = `EBZPROBE${Date.now()}`;
    try {
      const probeReq: EasebuzzPaymentRequest = {
        txnid: probeTxnId,
        amount: '1.00',
        currency: 'INR',
        productinfo: 'Gateway Diagnostic Verification',
        firstname: 'Verification Probe',
        email: 'verify@induspay.in',
        phone: '9876543210',
        surl: 'https://example.com/api/v1/callbacks/easebuzz',
        furl: 'https://example.com/api/v1/callbacks/easebuzz',
      };
      const result = await this.initiatePayment(probeReq, config);
      return {
        verified: true,
        status: 'READY',
        message: `Easebuzz India PG (${config.environment}) live access key generated & SHA-512 signature verified. Domestic INR payments active.`,
        details: {
          environment: config.environment,
          initiateEndpoint: endpoints.initiateLinkUrl,
          merchantKey: cleanKey,
          domesticOnly: true,
          supportedCurrency: 'INR',
          probeAccessKeyPreview: `${result.accessKey.slice(0, 12)}...`,
        },
      };
    } catch (err: any) {
      const msg = String(err?.message || '');
      // Check if it's an invalid key/salt error vs network error
      const isAuthErr =
        msg.toLowerCase().includes('hash') ||
        msg.toLowerCase().includes('key') ||
        msg.toLowerCase().includes('salt') ||
        msg.toLowerCase().includes('invalid') ||
        msg.toLowerCase().includes('merchant');
      return {
        verified: false,
        status: isAuthErr ? 'AUTH_FAILED' : 'API_ERROR',
        message: msg || 'Easebuzz verification failed.',
        details: {
          environment: config.environment,
          initiateEndpoint: endpoints.initiateLinkUrl,
          merchantKey: cleanKey,
        },
      };
    }
  }
}
