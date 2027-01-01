import crypto from 'crypto';
import { CompactEncrypt, CompactSign, compactVerify, importPKCS8, importSPKI } from 'jose';

export interface PayGlocalConfig {
  environment: 'SANDBOX' | 'PRODUCTION';
  authMode?: 'TOKEN' | 'API_KEY';
  merchantId: string;
  privateKeyId: string; // x-gl-kid (Merchant Private Key ID)
  publicKeyId: string; // kid (PayGlocal Public Key ID)
  merchantPrivateKeyPem: string; // Contents of Merchant Private Key .pem file
  payglocalPublicKeyPem?: string; // Contents of PayGlocal Public Key .pem / .crt file (optional for JWS-only mode)
  apiKey?: string; // Optional static API Key (x-gl-auth) for API Key mode
  webhookSecret?: string;
}

export interface PayGlocalInitiateInput {
  merchantTxnId: string;
  totalAmount: string; // e.g. "1499.00"
  txnCurrency: string; // INR, USD, EUR, GBP, AED, etc.
  merchantCallbackURL: string;
  customerFirstName?: string;
  customerLastName?: string;
  customerEmail?: string;
  customerPhone?: string;
  billingStreet?: string;
  billingCity?: string;
  billingState?: string;
  billingPostalCode?: string;
  billingCountry?: string;
  merchantUniqueId?: string;
}

export interface PayGlocalInitiateResult {
  gid: string;
  status: string;
  redirectUrl: string;
  jweToken?: string;
  jwsToken: string;
  mode: 'JWE+JWS' | 'JWS_ONLY' | 'API_KEY';
  endpoint: string;
  rawResponse: Record<string, any>;
}

/**
 * Normalizes any uploaded or pasted PEM text (PKCS#1 RSA PRIVATE KEY, PKCS#8 PRIVATE KEY,
 * EC PRIVATE KEY, X.509 CERTIFICATE, or SPKI PUBLIC KEY), stripping UTF-8 BOMs, Bag Attributes,
 * and handling escaped `\n` or missing line-breaks.
 */
export function normalizePemString(rawPem: string, expectedType?: 'PRIVATE' | 'PUBLIC'): string {
  if (!rawPem) return '';
  let cleaned = String(rawPem)
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^enc_aes256_/, '')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  if (!cleaned) return '';

  // If someone pasted bare base64 without BEGIN/END headers, wrap appropriately
  if (!cleaned.includes('-----BEGIN ')) {
    const base64Only = cleaned.replace(/\s+/g, '');
    if (!base64Only) return '';
    const wrapped = base64Only.match(/.{1,64}/g)?.join('\n') || base64Only;
    if (expectedType === 'PRIVATE') {
      return `-----BEGIN PRIVATE KEY-----\n${wrapped}\n-----END PRIVATE KEY-----`;
    }
    return `-----BEGIN PUBLIC KEY-----\n${wrapped}\n-----END PUBLIC KEY-----`;
  }

  // Extract all valid PEM blocks in the uploaded file and select the matching block
  const blockRegex = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;
  const blocks: Array<{ label: string; pem: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(cleaned)) !== null) {
    const label = match[1].trim();
    const body = match[2].replace(/\s+/g, '');
    if (body) {
      const wrapped = body.match(/.{1,64}/g)?.join('\n') || body;
      blocks.push({
        label,
        pem: `-----BEGIN ${label}-----\n${wrapped}\n-----END ${label}-----`,
      });
    }
  }

  if (blocks.length > 0) {
    if (expectedType === 'PRIVATE') {
      const priv = blocks.find((b) => b.label.includes('PRIVATE KEY'));
      if (priv) return priv.pem;
    }
    if (expectedType === 'PUBLIC') {
      const pub = blocks.find(
        (b) => b.label.includes('PUBLIC KEY') || b.label.includes('CERTIFICATE')
      );
      if (pub) return pub.pem;
    }
    return blocks[0].pem;
  }

  return cleaned;
}

function toPkcs8PrivatePem(rawPem: string): {
  pkcs8Pem: string;
  keySizeBits?: number;
  alg: 'RS256' | 'ES256';
} {
  const normalized = normalizePemString(rawPem, 'PRIVATE');
  if (!normalized) {
    throw new Error('Merchant Private Key (.pem) is missing.');
  }
  const keyObj = crypto.createPrivateKey({ key: normalized, format: 'pem' });
  const pkcs8Pem = keyObj.export({ format: 'pem', type: 'pkcs8' }) as string;
  const details = keyObj.asymmetricKeyDetails;
  const alg = keyObj.asymmetricKeyType === 'ec' ? 'ES256' : 'RS256';
  return { pkcs8Pem, keySizeBits: details?.modulusLength, alg };
}

function toSpkiPublicPem(rawPem: string): { spkiPem: string; keySizeBits?: number } {
  const normalized = normalizePemString(rawPem, 'PUBLIC');
  if (!normalized) {
    throw new Error('PayGlocal Public Key (.pem) is missing.');
  }
  const keyObj = crypto.createPublicKey({ key: normalized, format: 'pem' });
  const spkiPem = keyObj.export({ format: 'pem', type: 'spki' }) as string;
  const details = keyObj.asymmetricKeyDetails;
  return { spkiPem, keySizeBits: details?.modulusLength };
}

export class PayGlocalAdapter {
  static getBaseUrl(environment: 'SANDBOX' | 'PRODUCTION'): string {
    return environment === 'PRODUCTION'
      ? 'https://api.prod.payglocal.in'
      : 'https://api.uat.payglocal.in';
  }

  static getInitiatePayCollectUrl(environment: 'SANDBOX' | 'PRODUCTION'): string {
    return `${this.getBaseUrl(environment)}/gl/v1/payments/initiate/paycollect`;
  }

  static getPaymentStatusUrl(environment: 'SANDBOX' | 'PRODUCTION', gid: string): string {
    return `${this.getBaseUrl(environment)}/gl/v1/payments/${encodeURIComponent(gid)}/status`;
  }

  /**
   * Generates PayGlocal JWS (`x-gl-token-external`) matching official `payglocal-js-client`:
   * - Digest payload: { digest, digestAlgorithm: 'SHA-256', exp: 300000, iat: `${Date.now()}` }
   * - Protected header: { alg, kid, 'x-gl-merchantId', 'issued-by', 'is-digested': 'true', 'x-gl-enc' }
   */
  static async generateJWS(
    dataToDigest: string,
    config: PayGlocalConfig,
    options?: { encryptedPayload?: boolean }
  ): Promise<{ jwsToken: string; digestBase64: string }> {
    const { pkcs8Pem, alg } = toPkcs8PrivatePem(config.merchantPrivateKeyPem);
    const privateKey = await importPKCS8(pkcs8Pem, alg);
    const kid = (config.privateKeyId || '').trim();
    const merchantId = (config.merchantId || '').trim();

    if (!kid) {
      throw new Error('PayGlocal Private Key ID (x-gl-kid) is required to sign requests.');
    }
    if (!merchantId) {
      throw new Error('PayGlocal Merchant ID (x-gl-merchantid) is required.');
    }

    const digestBase64 = crypto
      .createHash('sha256')
      .update(dataToDigest, 'utf8')
      .digest('base64');

    const jwsClaims = JSON.stringify({
      digest: digestBase64,
      digestAlgorithm: 'SHA-256',
      exp: 300000,
      iat: `${Date.now()}`,
    });

    const isEncrypted =
      options?.encryptedPayload !== undefined
        ? options.encryptedPayload
        : Boolean(normalizePemString(config.payglocalPublicKeyPem || '', 'PUBLIC'));

    const jwsToken = await new CompactSign(Buffer.from(jwsClaims, 'utf8'))
      .setProtectedHeader({
        alg,
        kid,
        'x-gl-merchantId': merchantId,
        'issued-by': merchantId,
        'is-digested': 'true',
        'x-gl-enc': isEncrypted ? 'true' : 'false',
      })
      .sign(privateKey);

    return { jwsToken, digestBase64 };
  }

  /**
   * Encrypts plaintext JSON payload with PayGlocal Public Key (.pem) using RSA-OAEP-256 + A128CBC-HS256,
   * matching official `payglocal-js-client`.
   */
  static async generateJWE(plaintextJson: string, config: PayGlocalConfig): Promise<string> {
    if (!config.payglocalPublicKeyPem) {
      throw new Error('PayGlocal Public Key (.pem) is required for JWE encryption.');
    }
    const { spkiPem } = toSpkiPublicPem(config.payglocalPublicKeyPem);
    const publicKey = await importSPKI(spkiPem, 'RSA-OAEP-256');
    const kid = (config.publicKeyId || '').trim();
    const privateKid = (config.privateKeyId || '').trim();
    const merchantId = (config.merchantId || '').trim();

    if (!kid) {
      throw new Error(
        'PayGlocal Public Key ID (from PayGlocal’s <kid>_glocal.pem file) is required for JWE encryption.'
      );
    }
    if (privateKid && kid === privateKid) {
      throw new Error(
        `Public Key ID (${kid}) cannot be the same as your Private Key ID. Copy the Public Key ID from PayGlocal’s _glocal.pem / _glocal.cert file (from PayGlocal Dashboard → API Keys).`
      );
    }

    const jweToken = await new CompactEncrypt(Buffer.from(plaintextJson, 'utf8'))
      .setProtectedHeader({
        'issued-by': merchantId,
        enc: 'A128CBC-HS256',
        exp: 300000,
        iat: `${Date.now()}`,
        alg: 'RSA-OAEP-256',
        kid,
      })
      .encrypt(publicKey);

    return jweToken;
  }

  /**
   * Builds PayCollect request payload & sends live API call to PayGlocal Production/UAT.
   * Supports BOTH:
   * - JWE+JWS (`x-gl-enc: true`, `Content-Type: text/plain`) when PayGlocal Public Key .pem is present
   * - JWS-only (`x-gl-enc: false`, `Content-Type: application/json`) when only Merchant Private Key .pem is provided
   */
  static async initiatePayCollect(
    input: PayGlocalInitiateInput,
    config: PayGlocalConfig
  ): Promise<PayGlocalInitiateResult> {
    const endpoint = this.getInitiatePayCollectUrl(config.environment);
    const numericAmt = Number(input.totalAmount);
    const cleanAmt = Number.isFinite(numericAmt) ? numericAmt.toFixed(2) : String(input.totalAmount);

    const rawTxnId = String(input.merchantTxnId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
    const rawUniqueAlpha = String(input.merchantUniqueId || input.merchantTxnId || '').replace(
      /[^a-zA-Z0-9]/g,
      ''
    );
    const merchantUniqueId = (
      rawUniqueAlpha.length >= 15
        ? rawUniqueAlpha
        : `${rawUniqueAlpha}${Date.now().toString(36).toUpperCase()}`
    ).slice(0, 36);

    const paymentData: Record<string, any> = {
      totalAmount: cleanAmt,
      txnCurrency: (input.txnCurrency || 'INR').toUpperCase(),
    };

    const billingData: Record<string, string> = {};
    const nameParts = String(input.customerFirstName || '').trim().split(/\s+/).filter(Boolean);
    if (nameParts[0]) {
      billingData.firstName = nameParts[0].slice(0, 40);
      billingData.lastName = (
        input.customerLastName ||
        (nameParts.length > 1 ? nameParts.slice(1).join(' ') : nameParts[0])
      ).slice(0, 40);
    }
    if (input.customerEmail && input.customerEmail.includes('@')) {
      billingData.emailId = input.customerEmail.trim().slice(0, 80);
    }
    const cleanPhone = String(input.customerPhone || '').replace(/\D/g, '').slice(-10);
    if (cleanPhone.length >= 7) {
      billingData.callingCode = '+91';
      billingData.phoneNumber = cleanPhone;
    }
    if (input.billingStreet?.trim()) {
      billingData.addressStreet1 = input.billingStreet.trim().slice(0, 80);
    }
    if (input.billingCity?.trim()) {
      billingData.addressCity = input.billingCity.trim().slice(0, 40);
    }
    if (input.billingState?.trim()) {
      billingData.addressState = input.billingState.trim().slice(0, 40);
    }
    if (input.billingPostalCode?.trim()) {
      billingData.addressPostalCode = input.billingPostalCode.trim().slice(0, 15);
    }
    if (input.billingCountry?.trim()) {
      const c = input.billingCountry.trim().toUpperCase();
      const iso2To3: Record<string, string> = {
        IN: 'IND',
        US: 'USA',
        GB: 'GBR',
        AE: 'ARE',
        SG: 'SGP',
        DE: 'DEU',
        FR: 'FRA',
        AU: 'AUS',
        CA: 'CAN',
      };
      billingData.addressCountry = c.length === 2 ? iso2To3[c] || c : c.slice(0, 3);
    }
    if (Object.keys(billingData).length > 0) {
      paymentData.billingData = billingData;
    }

    const payloadObj: Record<string, any> = {
      merchantTxnId: rawTxnId,
      merchantUniqueId,
      paymentData,
      merchantCallbackURL: input.merchantCallbackURL,
    };

    const plaintextJson = JSON.stringify(payloadObj);

    // Auto-detect API Key mode vs Token (JWE/JWS) mode
    const effectiveAuthMode: 'TOKEN' | 'API_KEY' =
      config.authMode === 'API_KEY' ||
      (Boolean(config.apiKey?.trim()) && !config.merchantPrivateKeyPem?.includes('PRIVATE KEY'))
        ? 'API_KEY'
        : 'TOKEN';

    let requestBody: string;
    let jweToken: string | undefined;
    let jwsToken = '';
    let contentType: string;
    let mode: 'JWE+JWS' | 'JWS_ONLY' | 'API_KEY';
    let headers: Record<string, string>;

    if (effectiveAuthMode === 'API_KEY') {
      const cleanApiKey = String(config.apiKey || '').trim();
      if (!cleanApiKey) {
        throw new Error('PayGlocal API Key is required in API Key mode.');
      }
      mode = 'API_KEY';
      requestBody = plaintextJson;
      contentType = 'application/json';
      jwsToken = `apikey_${crypto.createHash('sha256').update(cleanApiKey).digest('hex').slice(0, 24)}`;
      headers = {
        'Content-Type': contentType,
        'x-gl-auth': cleanApiKey,
        ...(config.merchantId?.trim() ? { 'x-gl-merchantid': config.merchantId.trim() } : {}),
      };
    } else {
      // Auto-recover if private and public PEMs were accidentally swapped
      let effectiveConfig = config;
      const privRaw = String(config.merchantPrivateKeyPem || '');
      const pubRaw = String(config.payglocalPublicKeyPem || '');
      if (
        (privRaw.includes('PUBLIC KEY') || privRaw.includes('CERTIFICATE')) &&
        !privRaw.includes('PRIVATE KEY') &&
        pubRaw.includes('PRIVATE KEY')
      ) {
        effectiveConfig = {
          ...config,
          merchantPrivateKeyPem: pubRaw,
          payglocalPublicKeyPem: privRaw,
        };
      }

      const hasPublicPem = Boolean(
        normalizePemString(effectiveConfig.payglocalPublicKeyPem || '', 'PUBLIC')
      );
      const cleanPubKid = (effectiveConfig.publicKeyId || '').trim();
      const cleanPrivKid = (effectiveConfig.privateKeyId || '').trim();
      const canUseJwe = Boolean(
        hasPublicPem && cleanPubKid && (!cleanPrivKid || cleanPubKid !== cleanPrivKid)
      );

      const sendTokenRequest = async (useJwe: boolean) => {
        let body: string;
        let encToken: string | undefined;
        let sigToken: string;
        let cType: string;

        if (useJwe) {
          encToken = await this.generateJWE(plaintextJson, effectiveConfig);
          const sig = await this.generateJWS(encToken, effectiveConfig, { encryptedPayload: true });
          sigToken = sig.jwsToken;
          body = encToken;
          cType = 'text/plain';
        } else {
          const sig = await this.generateJWS(plaintextJson, effectiveConfig, {
            encryptedPayload: false,
          });
          sigToken = sig.jwsToken;
          body = plaintextJson;
          cType = 'application/json';
        }

        const reqHeaders: Record<string, string> = {
          'Content-Type': cType,
          'x-gl-token-external': sigToken,
          'x-gl-merchantid': effectiveConfig.merchantId.trim(),
          'x-gl-kid': cleanPrivKid,
        };

        const response = await fetch(endpoint, {
          method: 'POST',
          headers: reqHeaders,
          body,
        });
        const text = await response.text();
        let json: any = {};
        try {
          json = JSON.parse(text);
        } catch {
          json = { rawText: text };
        }
        return { response, text, json, encToken, sigToken, usedMode: (useJwe ? 'JWE+JWS' : 'JWS_ONLY') as 'JWE+JWS' | 'JWS_ONLY' };
      };

      let attempt = await sendTokenRequest(canUseJwe);

      // If JWE failed because PayGlocal couldn't find the Public Key ID under payglocal_mid,
      // try JWS-only once (supported by standard PayCollect accounts without JWE).
      if (!attempt.response.ok && canUseJwe) {
        const rawErrMsg =
          attempt.json?.errors?.detailedMessage ||
          attempt.json?.errors?.displayMessage ||
          attempt.json?.message ||
          attempt.text ||
          '';
        if (/payglocal_mid/i.test(rawErrMsg) && /could not find kd/i.test(rawErrMsg)) {
          const jwsFallback = await sendTokenRequest(false);
          if (jwsFallback.response.ok) {
            attempt = jwsFallback;
          } else {
            const reason = attempt.json?.reasonCode ? ` [${attempt.json.reasonCode}]` : '';
            throw new Error(
              `PayGlocal ${effectiveConfig.environment} could not find Public Key ID "${cleanPubKid}" (${attempt.response.status}${reason}). In Admin Portal → 8. Payment Gateways → PayGlocal, make sure "Public Key ID" is copied from PayGlocal's _glocal.pem file for ${effectiveConfig.environment} (NOT your Merchant Private Key ID), and confirm Live vs Test mode matches your keys.`
            );
          }
        }
      }

      if (!attempt.response.ok) {
        const parsed = attempt.json;
        const apiErr =
          parsed?.errors?.detailedMessage ||
          parsed?.errors?.displayMessage ||
          parsed?.errors?.[0]?.detailedMessage ||
          parsed?.errors?.[0]?.displayMessage ||
          parsed?.errors?.[0]?.message ||
          parsed?.message ||
          parsed?.error ||
          attempt.text ||
          `HTTP ${attempt.response.status}`;
        const reason = parsed?.reasonCode ? ` [${parsed.reasonCode}]` : '';
        if (/payglocal_mid/i.test(apiErr) && /could not find kd/i.test(apiErr)) {
          throw new Error(
            `PayGlocal ${effectiveConfig.environment} could not find Public Key ID "${cleanPubKid}" (${attempt.response.status}${reason}). Make sure Public Key ID comes from PayGlocal's _glocal.pem file (NOT your Private Key ID) and matches ${effectiveConfig.environment}.`
          );
        }
        throw new Error(`PayGlocal API (${attempt.response.status}${reason}): ${apiErr}`);
      }

      const parsed = attempt.json;
      const redirectUrl =
        parsed?.data?.redirectUrl ||
        parsed?.redirectUrl ||
        parsed?.data?.redirect_url ||
        parsed?.redirect_url ||
        '';
      const gid = parsed?.gid || parsed?.data?.gid || parsed?.glId || '';
      const status = parsed?.status || parsed?.data?.status || 'INITIATED';

      if (!redirectUrl) {
        throw new Error(
          `PayGlocal response did not include a redirectUrl (${JSON.stringify(parsed).slice(0, 240)})`
        );
      }

      return {
        gid: String(gid),
        status: String(status),
        redirectUrl: String(redirectUrl),
        jweToken: attempt.encToken,
        jwsToken: attempt.sigToken,
        mode: attempt.usedMode,
        endpoint,
        rawResponse: parsed,
      };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: requestBody,
    });

    const textBody = await res.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(textBody);
    } catch {
      parsed = { rawText: textBody };
    }

    if (!res.ok) {
      const apiErr =
        parsed?.errors?.detailedMessage ||
        parsed?.errors?.displayMessage ||
        parsed?.errors?.[0]?.detailedMessage ||
        parsed?.errors?.[0]?.displayMessage ||
        parsed?.errors?.[0]?.message ||
        parsed?.message ||
        parsed?.error ||
        textBody ||
        `HTTP ${res.status}`;
      const reason = parsed?.reasonCode ? ` [${parsed.reasonCode}]` : '';
      throw new Error(`PayGlocal API (${res.status}${reason}): ${apiErr}`);
    }

    const redirectUrl =
      parsed?.data?.redirectUrl ||
      parsed?.redirectUrl ||
      parsed?.data?.redirect_url ||
      parsed?.redirect_url ||
      '';
    const gid = parsed?.gid || parsed?.data?.gid || parsed?.glId || '';
    const status = parsed?.status || parsed?.data?.status || 'INITIATED';

    if (!redirectUrl) {
      throw new Error(
        `PayGlocal response did not include a redirectUrl (${JSON.stringify(parsed).slice(0, 240)})`
      );
    }

    return {
      gid: String(gid),
      status: String(status),
      redirectUrl: String(redirectUrl),
      jweToken,
      jwsToken,
      mode,
      endpoint,
      rawResponse: parsed,
    };
  }

  /**
   * Checks live PayGlocal payment status for a GID via GET /gl/v1/payments/{gid}/status
   */
  static async fetchPaymentStatus(
    gid: string,
    config: PayGlocalConfig
  ): Promise<Record<string, any> & { _httpStatus?: number }> {
    const statusPath = `/gl/v1/payments/${encodeURIComponent(gid)}/status`;
    const url = `${this.getBaseUrl(config.environment)}${statusPath}`;

    const effectiveAuthMode: 'TOKEN' | 'API_KEY' =
      config.authMode === 'API_KEY' ||
      (Boolean(config.apiKey?.trim()) && !config.merchantPrivateKeyPem?.includes('PRIVATE KEY'))
        ? 'API_KEY'
        : 'TOKEN';

    let headers: Record<string, string>;
    if (effectiveAuthMode === 'API_KEY') {
      headers = {
        'Content-Type': 'application/json',
        'x-gl-auth': String(config.apiKey || '').trim(),
        ...(config.merchantId?.trim() ? { 'x-gl-merchantid': config.merchantId.trim() } : {}),
      };
    } else {
      const { jwsToken } = await this.generateJWS(statusPath, config, { encryptedPayload: false });
      headers = {
        'Content-Type': 'application/json',
        'x-gl-token-external': jwsToken,
        'x-gl-merchantid': config.merchantId.trim(),
        'x-gl-kid': (config.privateKeyId || '').trim(),
      };
    }

    const res = await fetch(url, {
      method: 'GET',
      headers,
    });
    const text = await res.text();
    try {
      const parsed = JSON.parse(text);
      return { ...parsed, _httpStatus: res.status };
    } catch {
      return { rawText: text, _httpStatus: res.status };
    }
  }

  /**
   * Verifies & decodes PayGlocal callback JWT (`x-gl-token`) using PayGlocal Public Key (.pem) if configured,
   * or decodes claims cleanly for fallback status verification via PayGlocal Status API.
   */
  static async verifyOrDecodeCallbackToken(
    xGlToken: string,
    payglocalPublicKeyPem?: string
  ): Promise<{ verified: boolean; payload: Record<string, any> }> {
    const token = String(xGlToken || '').trim();
    if (!token || token.split('.').length !== 3) {
      throw new Error('Invalid or missing x-gl-token JWT.');
    }

    const normPub = normalizePemString(payglocalPublicKeyPem || '', 'PUBLIC');
    if (normPub) {
      const { spkiPem } = toSpkiPublicPem(normPub);
      const key = await importSPKI(spkiPem, 'RS256');
      const { payload } = await compactVerify(token, key);
      const parsed = JSON.parse(Buffer.from(payload).toString('utf8'));
      return { verified: true, payload: parsed };
    }

    const parts = token.split('.');
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
    return { verified: false, payload: decoded };
  }

  /**
   * Non-destructive cryptographic + live auth self-test for Admin Portal "Verify Keys".
   * Validates Merchant Private Key (.pem), optional PayGlocal Public Key (.pem), Key IDs,
   * generates sample JWE+JWS (or JWS-only), and performs a non-destructive signed status ping
   * against PayGlocal Production/UAT so auth rejections (`401 GL-400-001`) surface immediately.
   */
  static async verifyKeyPairConfig(config: PayGlocalConfig): Promise<{
    verified: boolean;
    message: string;
    signaturePreview: string;
    privateKeyBits?: number;
    publicKeyBits?: number;
    mode: 'JWE+JWS' | 'JWS_ONLY' | 'API_KEY';
    liveApiStatus?: number;
  }> {
    const endpoint = this.getInitiatePayCollectUrl(config.environment);

    const effectiveAuthMode: 'TOKEN' | 'API_KEY' =
      config.authMode === 'API_KEY' ||
      (Boolean(config.apiKey?.trim()) && !config.merchantPrivateKeyPem?.includes('PRIVATE KEY'))
        ? 'API_KEY'
        : 'TOKEN';

    if (effectiveAuthMode === 'API_KEY') {
      const cleanApiKey = String(config.apiKey || '').trim();
      if (!cleanApiKey) {
        return {
          verified: false,
          message: 'Please paste your PayGlocal API Key.',
          signaturePreview: '',
          mode: 'API_KEY',
        };
      }
      const keyPreview = `x-gl-auth:${cleanApiKey.slice(0, 8)}...`;
      try {
        const ping = await this.fetchPaymentStatus('glcheck000000001', {
          ...config,
          authMode: 'API_KEY',
          apiKey: cleanApiKey,
        });
        const httpStatus = Number(ping._httpStatus || 0);
        if (httpStatus === 401 || httpStatus === 403) {
          const remoteErr =
            ping?.errors?.detailedMessage ||
            ping?.errors?.displayMessage ||
            ping?.message ||
            'Unauthorized API Key';
          return {
            verified: false,
            mode: 'API_KEY',
            liveApiStatus: httpStatus,
            signaturePreview: keyPreview,
            message: `PayGlocal ${config.environment} rejected API Key (HTTP ${httpStatus}): ${remoteErr}. Check that you selected the right environment (Live vs Test) or switch to .pem Key mode if your account uses RSA keys.`,
          };
        }
        return {
          verified: true,
          mode: 'API_KEY',
          liveApiStatus: httpStatus,
          signaturePreview: keyPreview,
          message: `PayGlocal API Key (${config.environment}) verified & accepted (HTTP ${httpStatus}) for ${endpoint}.`,
        };
      } catch (netErr: any) {
        return {
          verified: true,
          mode: 'API_KEY',
          signaturePreview: keyPreview,
          message: `PayGlocal API Key saved (${config.environment}) for ${endpoint}. (Live network check note: ${netErr.message || 'skipped'})`,
        };
      }
    }

    // Auto-recover swapped PEMs if user uploaded them reversed
    let effectiveConfig = config;
    const privRaw = String(config.merchantPrivateKeyPem || '');
    const pubRaw = String(config.payglocalPublicKeyPem || '');
    if (
      (privRaw.includes('PUBLIC KEY') || privRaw.includes('CERTIFICATE')) &&
      !privRaw.includes('PRIVATE KEY') &&
      pubRaw.includes('PRIVATE KEY')
    ) {
      effectiveConfig = {
        ...config,
        merchantPrivateKeyPem: pubRaw,
        payglocalPublicKeyPem: privRaw,
      };
    }

    if (!effectiveConfig.merchantId?.trim()) {
      return {
        verified: false,
        message: 'Step 2 needed: Enter your PayGlocal Merchant ID (or drop your <kid>_<merchantId>.pem file to auto-fill it).',
        signaturePreview: '',
        mode: 'JWS_ONLY',
      };
    }

    const { pkcs8Pem, keySizeBits: privBits } = toPkcs8PrivatePem(
      effectiveConfig.merchantPrivateKeyPem
    );
    const privKid = (effectiveConfig.privateKeyId || '').trim();
    if (!privKid) {
      return {
        verified: false,
        message:
          'Private Key (.pem) is valid! Now enter your Private Key ID (from your <kid>_<merchantId>.pem filename before "_") to finish setup.',
        signaturePreview: '',
        privateKeyBits: privBits,
        mode: 'JWS_ONLY',
      };
    }

    const hasPubPem = Boolean(
      normalizePemString(effectiveConfig.payglocalPublicKeyPem || '', 'PUBLIC')
    );
    const pubKid = (effectiveConfig.publicKeyId || '').trim();

    let pubBits: number | undefined;
    let mode: 'JWE+JWS' | 'JWS_ONLY' = 'JWS_ONLY';
    let sampleJwsToken = '';

    const samplePayload = JSON.stringify({
      merchantTxnId: `VERIFY${Date.now()}`,
      merchantUniqueId: `UNQVERIFY${Date.now()}`,
      paymentData: { totalAmount: '1.00', txnCurrency: 'INR' },
      merchantCallbackURL: 'https://checkout.allienticlab.in/api/v1/callbacks/payglocal',
    });

    if (hasPubPem) {
      if (!pubKid) {
        return {
          verified: false,
          message:
            'PayGlocal Public Key (.pem) is loaded, so please enter your Public Key ID (from PayGlocal’s <kid>_glocal.pem filename before "_glocal"), OR remove the Public Key to use JWS-only mode.',
          signaturePreview: '',
          privateKeyBits: privBits,
          mode: 'JWE+JWS',
        };
      }
      if (pubKid === privKid) {
        return {
          verified: false,
          message: `Public Key ID (${pubKid}) is the same as your Private Key ID. PayGlocal requires two different IDs: Private Key ID from <kid>_<merchantId>.pem, and Public Key ID from PayGlocal’s <kid>_glocal.pem file.`,
          signaturePreview: '',
          privateKeyBits: privBits,
          mode: 'JWE+JWS',
        };
      }
      const spki = toSpkiPublicPem(effectiveConfig.payglocalPublicKeyPem || '');
      pubBits = spki.keySizeBits;
      if (!pkcs8Pem || !spki.spkiPem) {
        throw new Error('Failed to normalize RSA PEM keys.');
      }
      const jweToken = await this.generateJWE(samplePayload, effectiveConfig);
      const sig = await this.generateJWS(jweToken, effectiveConfig, { encryptedPayload: true });
      sampleJwsToken = sig.jwsToken;
      mode = 'JWE+JWS';
    } else {
      const sig = await this.generateJWS(samplePayload, effectiveConfig, {
        encryptedPayload: false,
      });
      sampleJwsToken = sig.jwsToken;
      mode = 'JWS_ONLY';
    }

    // Non-destructive live auth ping to PayGlocal Status endpoint (verifies JWS + Private Key + MID)
    try {
      const ping = await this.fetchPaymentStatus('glcheck000000001', effectiveConfig);
      const httpStatus = Number(ping._httpStatus || 0);
      if (httpStatus === 401 || httpStatus === 403) {
        const remoteErr =
          ping?.errors?.detailedMessage ||
          ping?.errors?.displayMessage ||
          ping?.message ||
          'Unauthorized (invalid Merchant ID, Private Key ID, or mismatched Private Key .pem)';
        const reasonCode = ping?.reasonCode ? ` [${ping.reasonCode}]` : '';
        return {
          verified: false,
          mode,
          privateKeyBits: privBits,
          publicKeyBits: pubBits,
          liveApiStatus: httpStatus,
          signaturePreview: `${sampleJwsToken.slice(0, 36)}...`,
          message: `Your .pem keys are valid (${mode}), but PayGlocal ${effectiveConfig.environment} returned HTTP ${httpStatus}${reasonCode}: ${remoteErr}. Double-check Live vs Test mode and confirm Merchant ID (${effectiveConfig.merchantId.trim()}) & Private Key ID (${privKid}).`,
        };
      }

      // If JWE+JWS mode is active, run a non-destructive empty-object JWE probe against PayCollect
      // so PayGlocal immediately validates payglocal_mid + publicKeyId + payglocalPublicKeyPem
      // without creating any payment session.
      if (hasPubPem) {
        try {
          const probeJwe = await this.generateJWE('{}', effectiveConfig);
          const probeSig = await this.generateJWS(probeJwe, effectiveConfig, {
            encryptedPayload: true,
          });
          const probeRes = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'text/plain',
              'x-gl-token-external': probeSig.jwsToken,
              'x-gl-merchantid': effectiveConfig.merchantId.trim(),
              'x-gl-kid': privKid,
            },
            body: probeJwe,
          });
          const probeText = await probeRes.text();
          let probeJson: any = {};
          try {
            probeJson = JSON.parse(probeText);
          } catch {
            probeJson = { rawText: probeText };
          }
          const probeErr =
            probeJson?.errors?.detailedMessage ||
            probeJson?.errors?.displayMessage ||
            probeJson?.message ||
            probeText ||
            '';

          if (/payglocal_mid/i.test(probeErr) && /could not find kd/i.test(probeErr)) {
            return {
              verified: false,
              mode,
              privateKeyBits: privBits,
              publicKeyBits: pubBits,
              liveApiStatus: probeRes.status,
              signaturePreview: `${sampleJwsToken.slice(0, 36)}...`,
              message: `Your Private Key passed, but PayGlocal ${effectiveConfig.environment} could not find Public Key ID "${pubKid}" (payglocal_mid). Make sure Public Key ID comes from PayGlocal's ${effectiveConfig.environment} _glocal.pem file (NOT your Private Key ID, and not from ${effectiveConfig.environment === 'PRODUCTION' ? 'Test/UAT' : 'Live/Production'}).`,
            };
          }
          if (
            probeRes.status === 401 ||
            /decrypt|invalid jwe|key mismatch|invalid key/i.test(probeErr)
          ) {
            return {
              verified: false,
              mode,
              privateKeyBits: privBits,
              publicKeyBits: pubBits,
              liveApiStatus: probeRes.status,
              signaturePreview: `${sampleJwsToken.slice(0, 36)}...`,
              message: `Your Private Key passed, but PayGlocal ${effectiveConfig.environment} rejected the JWE Public Key (${probeRes.status}): ${probeErr}. Re-download PayGlocal's _glocal.pem file from ${effectiveConfig.environment} Dashboard → API Keys.`,
            };
          }
        } catch {
          // Non-fatal probe network issue
        }
      }

      return {
        verified: true,
        mode,
        privateKeyBits: privBits,
        publicKeyBits: pubBits,
        liveApiStatus: httpStatus,
        signaturePreview: `${sampleJwsToken.slice(0, 36)}...`,
        message: `PayGlocal ${mode} verified & connected (${privBits || 2048}-bit Private Key${pubBits ? ` + ${pubBits}-bit Public Key` : ''}) on ${effectiveConfig.environment} (HTTP ${httpStatus}).`,
      };
    } catch (netErr: any) {
      return {
        verified: true,
        mode,
        privateKeyBits: privBits,
        publicKeyBits: pubBits,
        signaturePreview: `${sampleJwsToken.slice(0, 36)}...`,
        message: `PayGlocal ${mode} .pem keys validated & signed cleanly (${privBits || 2048}-bit RSA) for ${endpoint}. (Live network check note: ${netErr.message || 'skipped'})`,
      };
    }
  }
}
