import React, { useRef, useState } from 'react';
import { adminFetch } from '../lib/adminAuthClient.ts';
import {
  CheckCircle2,
  Copy,
  Check,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  FileKey2,
  KeyRound,
  ClipboardPaste,
} from 'lucide-react';

export interface PayGlocalGatewayDraft {
  environment: string;
  merchantId: string;
  publicKeyOrClientId: string;
  secretOrSalt: string;
  webhookSecret: string;
  privateKeyId: string;
  publicKeyId: string;
  payglocalPublicKeyPem: string;
  payglocalAuthMode: string;
  payglocalApiKey: string;
  supportedCurrencies: string;
  supportedMethods: string;
  [key: string]: string;
}

interface PayGlocalEasySetupCardProps {
  gw: any;
  draft: PayGlocalGatewayDraft;
  verifyResult?: {
    verified: boolean;
    message: string;
    signaturePreview: string;
    checkedAt: string;
  };
  saving: boolean;
  verifying: boolean;
  onChangeDraft: (patch: Partial<PayGlocalGatewayDraft>) => void;
  onToggleEnabled: () => void;
  onSetDefault: () => void;
  onSave: () => Promise<void> | void;
  onVerify: () => Promise<void> | void;
  onRefreshData: () => Promise<void> | void;
  onVerificationUpdate: (res: {
    verified: boolean;
    message: string;
    signaturePreview: string;
    checkedAt: string;
  }) => void;
  showToast: (msg: string) => void;
}

interface ParsedPayGlocalResult {
  patch: Partial<PayGlocalGatewayDraft>;
  detected: string[];
  autoFilledFields: string[];
}

/**
 * Parses PayGlocal official PEM filenames:
 * - Merchant Private Key: "<privateKeyId>_<merchantId>.pem" (e.g. "kId-1234_paygmerchant.pem")
 * - PayGlocal Public Key: "<publicKeyId>_glocal.pem" or "<publicKeyId>_glocal.cert"
 */
function extractIdsFromPayGlocalFilename(
  filename: string,
  kind: 'PRIVATE' | 'PUBLIC'
): { merchantId?: string; privateKeyId?: string; publicKeyId?: string } {
  // Strip path, file extension, and browser duplicate suffixes like " (1)"
  const base = filename
    .trim()
    .replace(/^.*[\\/]/, '')
    .replace(/\.(pem|cert|crt|cer|key|p8|txt)$/i, '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .trim();

  const uuidRegex = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

  if (kind === 'PUBLIC') {
    // Handle "<kid>_glocal", "glocal_<kid>", "payglocal_<kid>", or "<uuid>..."
    const uuidMatch = base.match(uuidRegex);
    if (uuidMatch) {
      return { publicKeyId: uuidMatch[0] };
    }
    if (base.includes('_')) {
      const parts = base.split('_').map((p) => p.trim()).filter(Boolean);
      const nonGlocal = parts.find(
        (p) => !/^(?:pay)?glocal$/i.test(p) && !/^public(?:key)?$/i.test(p) && p.length >= 6
      );
      if (nonGlocal) return { publicKeyId: nonGlocal };
    }
    return {};
  }

  // Private key filename: "<privateKeyId>_<merchantId>"
  if (!base.includes('_')) {
    const uuidMatch = base.match(uuidRegex);
    return uuidMatch ? { privateKeyId: uuidMatch[0] } : {};
  }

  const firstUnderscore = base.indexOf('_');
  const left = base.slice(0, firstUnderscore).trim();
  const right = base
    .slice(firstUnderscore + 1)
    .replace(/\s*\(\d+\)\s*$/, '')
    .trim();

  const out: { merchantId?: string; privateKeyId?: string } = {};
  if (left.length >= 4) out.privateKeyId = left;
  if (right.length >= 2 && !/^(?:pay)?glocal$/i.test(right) && !/^private$/i.test(right)) {
    out.merchantId = right;
  }
  return out;
}

/**
 * Smart parser for pasted .env, .properties, JSON, or raw PEM blocks.
 */
function parseSmartConfigText(raw: string): ParsedPayGlocalResult {
  const text = raw.trim();
  const patch: Partial<PayGlocalGatewayDraft> = {};
  const detected: string[] = [];
  const autoFilledFields: string[] = [];

  if (!text) return { patch, detected, autoFilledFields };

  // 1. Extract embedded PEM blocks if present
  const privPemMatch = text.match(
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/
  );
  if (privPemMatch) {
    patch.secretOrSalt = privPemMatch[0].trim();
    patch.payglocalAuthMode = 'TOKEN';
    detected.push('Merchant Private Key (.pem)');
    autoFilledFields.push('secretOrSalt');
  }

  const pubPemMatch = text.match(
    /-----BEGIN (?:PUBLIC KEY|RSA PUBLIC KEY|CERTIFICATE)-----[\s\S]*?-----END (?:PUBLIC KEY|RSA PUBLIC KEY|CERTIFICATE)-----/
  );
  if (pubPemMatch) {
    patch.payglocalPublicKeyPem = pubPemMatch[0].trim();
    patch.payglocalAuthMode = 'TOKEN';
    detected.push('PayGlocal Public Key (.pem)');
    autoFilledFields.push('payglocalPublicKeyPem');
  }

  // 2. Try JSON parsing
  const applyKeyVal = (keyRaw: string, valRaw: string) => {
    const k = keyRaw.toLowerCase().replace(/[^a-z0-9]/g, '');
    const v = String(valRaw || '')
      .trim()
      .replace(/^['"`]|['"`]$/g, '')
      .trim();
    if (!v) return;

    if (
      k === 'merchantid' ||
      k === 'payglocalmerchantid' ||
      k === 'xglmerchantid' ||
      k === 'mid'
    ) {
      patch.merchantId = v;
      autoFilledFields.push('merchantId');
      if (!detected.includes('Merchant ID')) detected.push('Merchant ID');
    } else if (
      k === 'privatekeyid' ||
      k === 'payglocalprivatekeyid' ||
      k === 'privatekid' ||
      k === 'signingkid' ||
      k === 'xglkid'
    ) {
      patch.privateKeyId = v;
      autoFilledFields.push('privateKeyId');
      if (!detected.includes('Private Key ID')) detected.push('Private Key ID');
    } else if (
      k === 'publickeyid' ||
      k === 'payglocalpublickeyid' ||
      k === 'publickid' ||
      k === 'encryptionkid' ||
      k === 'glocalkid'
    ) {
      patch.publicKeyId = v;
      patch.publicKeyOrClientId = v;
      autoFilledFields.push('publicKeyId');
      if (!detected.includes('Public Key ID')) detected.push('Public Key ID');
    } else if (
      k === 'apikey' ||
      k === 'payglocalapikey' ||
      k === 'xglauth' ||
      k === 'glauth'
    ) {
      patch.payglocalApiKey = v;
      patch.payglocalAuthMode = 'API_KEY';
      autoFilledFields.push('payglocalApiKey');
      if (!detected.includes('API Key')) detected.push('API Key');
    } else if (k === 'webhooksecret' || k === 'payglocalwebhooksecret') {
      patch.webhookSecret = v;
      autoFilledFields.push('webhookSecret');
      if (!detected.includes('Webhook Secret')) detected.push('Webhook Secret');
    } else if (
      (k === 'merchantprivatekey' ||
        k === 'privatekey' ||
        k === 'payglocalprivatekey' ||
        k === 'merchantprivatekeypem') &&
      v.includes('BEGIN')
    ) {
      patch.secretOrSalt = v.replace(/\\n/g, '\n');
      patch.payglocalAuthMode = 'TOKEN';
      if (!detected.includes('Merchant Private Key (.pem)')) {
        detected.push('Merchant Private Key (.pem)');
      }
    } else if (
      (k === 'payglocalpublickey' ||
        k === 'publickey' ||
        k === 'payglocalpublickeypem') &&
      v.includes('BEGIN')
    ) {
      patch.payglocalPublicKeyPem = v.replace(/\\n/g, '\n');
      patch.payglocalAuthMode = 'TOKEN';
      if (!detected.includes('PayGlocal Public Key (.pem)')) {
        detected.push('PayGlocal Public Key (.pem)');
      }
    } else if (k === 'environment' || k === 'payglocalenv' || k === 'mode') {
      if (/uat|test|sand/i.test(v)) patch.environment = 'SANDBOX';
      else if (/prod|live/i.test(v)) patch.environment = 'PRODUCTION';
    }
  };

  try {
    const parsedJson = JSON.parse(text);
    if (parsedJson && typeof parsedJson === 'object') {
      const walk = (obj: Record<string, any>) => {
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === 'string' || typeof v === 'number') {
            applyKeyVal(k, String(v));
          } else if (v && typeof v === 'object' && !Array.isArray(v)) {
            walk(v);
          }
        }
      };
      walk(parsedJson);
    }
  } catch {
    // 3. Parse key=value or key: value lines (.env, .properties, copied email snippets)
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//') || trimmed.startsWith('-----')) {
        continue;
      }
      const m = trimmed.match(/^(?:export\s+)?([A-Za-z0-9_.\-\s]{2,40})\s*[:=]\s*(.+)$/);
      if (m) {
        applyKeyVal(m[1], m[2]);
      }
    }
  }

  return { patch, detected, autoFilledFields };
}

export const PayGlocalEasySetupCard: React.FC<PayGlocalEasySetupCardProps> = ({
  gw,
  draft,
  verifyResult,
  saving,
  verifying,
  onChangeDraft,
  onToggleEnabled,
  onSetDefault,
  onSave,
  onRefreshData,
  onVerificationUpdate,
  showToast,
}) => {
  const [setupTab, setSetupTab] = useState<'FILES' | 'PASTE_OR_APIKEY'>(
    draft.payglocalAuthMode === 'API_KEY' ? 'PASTE_OR_APIKEY' : 'FILES'
  );
  const [dragging, setDragging] = useState(false);
  const [editingConnected, setEditingConnected] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pasteBox, setPasteBox] = useState('');
  const [autoFilledBadges, setAutoFilledBadges] = useState<Record<string, boolean>>({});
  const [uploadedFileNames, setUploadedFileNames] = useState<{
    privateFile?: string;
    publicFile?: string;
  }>({});
  const [submitting, setSubmitting] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://checkout.allienticlab.in';
  const callbackUrl = `${origin}/api/v1/callbacks/payglocal`;
  const webhookUrl = `${origin}/api/v1/webhooks/payglocal`;

  const environment = draft.environment === 'SANDBOX' ? 'SANDBOX' : 'PRODUCTION';
  const authMode: 'TOKEN' | 'API_KEY' =
    draft.payglocalAuthMode === 'API_KEY' ? 'API_KEY' : 'TOKEN';

  const hasPrivatePem = Boolean(
    draft.secretOrSalt?.includes('BEGIN') || gw.hasSecretConfigured
  );
  const hasPublicPem = Boolean(
    draft.payglocalPublicKeyPem?.includes('BEGIN') || gw.hasPayGlocalPublicKeyPem
  );
  const hasApiKey = Boolean(
    (draft.payglocalApiKey || '').trim().length >= 8 || gw.hasPayGlocalApiKey
  );
  const merchantId = (draft.merchantId || '').trim();
  const privateKeyId = (draft.privateKeyId || '').trim();
  const publicKeyId = (draft.publicKeyId || '').trim();
  const isDuplicateKeyIdError = Boolean(
    hasPublicPem && privateKeyId && publicKeyId && publicKeyId === privateKeyId
  );

  const isTokenReady = Boolean(
    merchantId &&
      privateKeyId &&
      hasPrivatePem &&
      (!hasPublicPem || (publicKeyId && !isDuplicateKeyIdError))
  );
  const isApiKeyReady = Boolean(authMode === 'API_KEY' && hasApiKey);
  const isReadyToVerify = authMode === 'API_KEY' ? isApiKeyReady : isTokenReady;

  const isConnected = Boolean(
    (gw.healthStatus === 'Healthy' || verifyResult?.verified) &&
      (authMode === 'API_KEY'
        ? gw.hasPayGlocalApiKey || hasApiKey
        : Boolean(gw.merchantId && gw.hasSecretConfigured))
  );

  const copyText = (key: string, value: string, label: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    showToast(`Copied ${label}`);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleFilesSelected = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    setInlineNotice(null);
    const mergedPatch: Partial<PayGlocalGatewayDraft> = {};
    const notes: string[] = [];
    const filledFlags: Record<string, boolean> = { ...autoFilledBadges };
    const nextNames = { ...uploadedFileNames };

    for (const file of fileArray) {
      const content = await file.text();
      const trimmed = content.trim();

      const isPrivatePem =
        /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(trimmed) ||
        /PRIVATE KEY/i.test(trimmed.slice(0, 60));
      const isPublicPem =
        /-----BEGIN (?:PUBLIC KEY|RSA PUBLIC KEY|CERTIFICATE)-----/.test(trimmed);

      if (isPrivatePem) {
        mergedPatch.secretOrSalt = trimmed;
        mergedPatch.payglocalAuthMode = 'TOKEN';
        nextNames.privateFile = file.name;
        notes.push(`Merchant Private Key (${file.name})`);

        const ids = extractIdsFromPayGlocalFilename(file.name, 'PRIVATE');
        if (ids.privateKeyId) {
          mergedPatch.privateKeyId = ids.privateKeyId;
          filledFlags.privateKeyId = true;
        }
        if (ids.merchantId) {
          mergedPatch.merchantId = ids.merchantId;
          filledFlags.merchantId = true;
        }
      } else if (isPublicPem) {
        mergedPatch.payglocalPublicKeyPem = trimmed;
        mergedPatch.payglocalAuthMode = 'TOKEN';
        nextNames.publicFile = file.name;
        notes.push(`PayGlocal Public Key (${file.name})`);

        const ids = extractIdsFromPayGlocalFilename(file.name, 'PUBLIC');
        if (ids.publicKeyId) {
          mergedPatch.publicKeyId = ids.publicKeyId;
          mergedPatch.publicKeyOrClientId = ids.publicKeyId;
          filledFlags.publicKeyId = true;
        }
      } else {
        // Maybe user dropped a .env, .properties, or .json config file
        const parsed = parseSmartConfigText(trimmed);
        if (parsed.detected.length > 0) {
          Object.assign(mergedPatch, parsed.patch);
          parsed.autoFilledFields.forEach((f) => {
            filledFlags[f] = true;
          });
          notes.push(`Config from ${file.name} (${parsed.detected.join(', ')})`);
        } else {
          setInlineNotice({
            type: 'error',
            text: `"${file.name}" wasn't recognized as a PayGlocal .pem key or config file. Download your .pem keys from PayGlocal Dashboard → API Keys.`,
          });
        }
      }
    }

    if (Object.keys(mergedPatch).length > 0) {
      onChangeDraft(mergedPatch);
      setAutoFilledBadges(filledFlags);
      setUploadedFileNames(nextNames);
      const autoCount = ['merchantId', 'privateKeyId', 'publicKeyId'].filter(
        (k) => (mergedPatch as any)[k]
      ).length;
      const summary =
        autoCount > 0
          ? `Loaded ${notes.join(' + ')} and auto-filled ${autoCount} ID${autoCount > 1 ? 's' : ''}!`
          : `Loaded ${notes.join(' + ')}!`;
      setInlineNotice({ type: 'success', text: summary });
      showToast(summary);
    }
  };

  const handleSmartPasteApply = () => {
    const parsed = parseSmartConfigText(pasteBox);
    if (parsed.detected.length === 0) {
      setInlineNotice({
        type: 'error',
        text: 'No PayGlocal keys or IDs detected. Paste lines like MERCHANT_ID=..., PRIVATE_KEY_ID=..., PUBLIC_KEY_ID=..., API_KEY=..., or a JSON/.pem block.',
      });
      return;
    }

    onChangeDraft(parsed.patch);
    const nextFlags = { ...autoFilledBadges };
    parsed.autoFilledFields.forEach((f) => {
      nextFlags[f] = true;
    });
    setAutoFilledBadges(nextFlags);
    if (parsed.patch.payglocalAuthMode === 'TOKEN' && !parsed.patch.payglocalApiKey) {
      setSetupTab('FILES');
    }
    const msg = `Auto-filled: ${parsed.detected.join(', ')}`;
    setInlineNotice({ type: 'success', text: msg });
    showToast(msg);
  };

  const handleSaveAndVerify = async () => {
    setSubmitting(true);
    setInlineNotice(null);
    try {
      const cleanPublicKeyId = (draft.publicKeyId || '').trim();
      const cleanPrivateKeyId = (draft.privateKeyId || '').trim();

      const saveRes = await adminFetch('/api/v1/gateways/PAYGLOCAL', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          environment: draft.environment || 'PRODUCTION',
          merchantId: (draft.merchantId || '').trim(),
          publicKeyOrClientId: cleanPublicKeyId,
          secretOrSalt: (draft.secretOrSalt || '').trim(),
          webhookSecret: (draft.webhookSecret || '').trim(),
          privateKeyId: cleanPrivateKeyId,
          publicKeyId: cleanPublicKeyId,
          payglocalPublicKeyPem: (draft.payglocalPublicKeyPem || '').trim(),
          payglocalAuthMode: authMode,
          payglocalApiKey: (draft.payglocalApiKey || '').trim(),
          supportedCurrencies: draft.supportedCurrencies || 'INR,USD,EUR,GBP,AED,SGD',
          supportedMethods: draft.supportedMethods || 'CARD,UPI,NETBANKING,WALLET',
        }),
      });
      const saveData = await saveRes.json();
      if (!saveRes.ok) {
        setInlineNotice({
          type: 'error',
          text: saveData.error || 'Could not save PayGlocal settings.',
        });
        return;
      }

      const verifyRes = await adminFetch('/api/v1/gateways/PAYGLOCAL/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const verifyData = await verifyRes.json();

      if (verifyRes.ok) {
        onVerificationUpdate({
          verified: Boolean(verifyData.verified),
          message: verifyData.message || 'Verification complete',
          signaturePreview: verifyData.signaturePreview || '',
          checkedAt: new Date().toLocaleTimeString(),
        });
        await onRefreshData();
        if (verifyData.verified) {
          setEditingConnected(false);
          setInlineNotice({
            type: 'success',
            text: verifyData.message || 'PayGlocal verified and ready!',
          });
          showToast('PayGlocal verified and ready!');
        } else {
          setInlineNotice({
            type: 'error',
            text: verifyData.message || 'PayGlocal check failed. Please review your keys.',
          });
        }
      } else {
        setInlineNotice({
          type: 'error',
          text: verifyData.error || 'PayGlocal verification request failed.',
        });
      }
    } catch (err: any) {
      setInlineNotice({
        type: 'error',
        text: err.message || 'Network error while verifying PayGlocal.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const activeModeLabel =
    authMode === 'API_KEY'
      ? 'API Key'
      : hasPublicPem
      ? 'JWE + JWS (.pem)'
      : 'JWS (.pem)';

  return (
    <div
      className={`bg-slate-50 dark:bg-slate-800/70 border rounded-xl p-6 space-y-5 flex flex-col justify-between transition-colors ${
        gw.enabled ? 'border-emerald-300/80' : 'border-slate-200/80 opacity-85'
      }`}
    >
      {/* Card Header */}
      <div className="space-y-4">
        <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-700 pb-4 gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{gw.displayName || 'PayGlocal'}</h3>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-emerald-600">
                PAYGLOCAL
              </span>
              <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800/70 text-sky-700 dark:text-sky-400">
                Global + India
              </span>
              {gw.isDefault && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-300 text-emerald-700 dark:text-emerald-400">
                  DEFAULT
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 flex items-center gap-1.5 flex-wrap">
              {!gw.enabled ? (
                <span className="text-slate-500 dark:text-slate-400 font-medium">Turned OFF</span>
              ) : isConnected ? (
                <span className="text-emerald-600 font-medium inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Connected & Ready
                </span>
              ) : (
                <span className="text-amber-600 font-medium">Quick 2-step setup</span>
              )}
              <span>·</span>
              <span className="font-mono text-slate-700 dark:text-slate-300">
                {environment === 'PRODUCTION' ? 'Live' : 'Test (UAT)'}
              </span>
              <span>·</span>
              <span className="font-mono text-slate-500 dark:text-slate-400">{activeModeLabel}</span>
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 rounded-lg">
              <span
                className={`text-[11px] font-mono font-bold ${
                  gw.enabled ? 'text-emerald-600' : 'text-slate-500'
                }`}
              >
                {gw.enabled ? 'ON' : 'OFF'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(gw.enabled)}
                onClick={onToggleEnabled}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  gw.enabled ? 'bg-emerald-500' : 'bg-slate-200'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white dark:bg-slate-900 shadow ring-0 transition duration-200 ease-in-out ${
                    gw.enabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {!gw.isDefault && (
              <button
                type="button"
                onClick={onSetDefault}
                className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg"
              >
                Set Default
              </button>
            )}
          </div>
        </div>

        {/* COMPACT CONNECTED VIEW */}
        {isConnected && !editingConnected ? (
          <div className="space-y-4">
            <div className="bg-emerald-50/80 border border-emerald-300/80 rounded-xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                      PayGlocal is connected and ready
                    </div>
                    <p className="text-xs text-emerald-300/80 mt-0.5">
                      Merchant{' '}
                      <span className="font-mono text-slate-900 dark:text-slate-100">
                        {merchantId || 'Configured'}
                      </span>{' '}
                      · Mode <span className="font-mono text-slate-900 dark:text-slate-100">{activeModeLabel}</span> ·{' '}
                      {environment === 'PRODUCTION' ? 'Live Production' : 'UAT Sandbox'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={submitting || verifying}
                  onClick={handleSaveAndVerify}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${submitting || verifying ? 'animate-spin' : ''}`}
                  />
                  {submitting || verifying ? 'Testing...' : 'Test Connection'}
                </button>
                <button
                  type="button"
                  onClick={() => copyText('cb', callbackUrl, 'PayGlocal Callback URL')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 text-xs font-medium"
                >
                  {copiedKey === 'cb' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  Copy Callback URL
                </button>
                <button
                  type="button"
                  onClick={() => setEditingConnected(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium"
                >
                  Edit Setup
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* GUIDED 2-STEP SETUP VIEW */
          <div className="space-y-4">
            {/* Environment Switcher + Back to Connected */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-1">
                <button
                  type="button"
                  onClick={() => onChangeDraft({ environment: 'PRODUCTION' })}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    environment === 'PRODUCTION'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Live (Production)
                </button>
                <button
                  type="button"
                  onClick={() => onChangeDraft({ environment: 'SANDBOX' })}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    environment === 'SANDBOX'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Test (UAT)
                </button>
              </div>

              {isConnected && editingConnected && (
                <button
                  type="button"
                  onClick={() => setEditingConnected(false)}
                  className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline"
                >
                  Done editing
                </button>
              )}
            </div>

            {/* Setup Method Switcher */}
            <div className="grid grid-cols-2 gap-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-1">
              <button
                type="button"
                onClick={() => {
                  setSetupTab('FILES');
                  onChangeDraft({ payglocalAuthMode: 'TOKEN' });
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  setupTab === 'FILES'
                    ? 'bg-slate-100 text-emerald-700 border border-emerald-200'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <FileKey2 className="w-3.5 h-3.5" />
                Drop .pem Keys
              </button>
              <button
                type="button"
                onClick={() => setSetupTab('PASTE_OR_APIKEY')}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  setupTab === 'PASTE_OR_APIKEY'
                    ? 'bg-slate-100 text-sky-700 border border-sky-200'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                API Key / Quick Paste
              </button>
            </div>

            {setupTab === 'FILES' ? (
              <div className="space-y-4">
                {/* STEP 1: UNIFIED ZERO-MISTAKE DROPZONE */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-emerald-100/80 text-emerald-700 dark:text-emerald-400 border border-emerald-300 inline-flex items-center justify-center text-[11px] font-bold">
                        1
                      </span>
                      Drop or select your PayGlocal .pem files
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Auto-detects keys & IDs</span>
                  </div>

                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragging(false);
                      if (e.dataTransfer.files?.length) {
                        handleFilesSelected(e.dataTransfer.files);
                      }
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    className={`cursor-pointer rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                      dragging
                        ? 'border-emerald-400 bg-emerald-50/85'
                        : 'border-slate-300 hover:border-emerald-500/60 bg-slate-50/90'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".pem,.cert,.crt,.cer,.key,.p8,.txt,.json,.env"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          handleFilesSelected(e.target.files);
                        }
                        e.target.value = '';
                      }}
                    />
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70 flex items-center justify-center text-emerald-600">
                        <Upload className="w-5 h-5" />
                      </div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Click to choose both <span className="text-emerald-600">.pem</span> files at
                        once, or drag & drop here
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md">
                        From <span className="text-slate-800 dark:text-slate-200">PayGlocal Dashboard → API Keys</span>.
                        We automatically detect Private vs Public key and fill your IDs from the
                        filenames.
                      </p>
                    </div>
                  </div>

                  {/* Instant Key Status Chips */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div
                      className={`rounded-lg border px-3 py-2 flex items-center justify-between text-xs ${
                        hasPrivatePem
                          ? 'bg-emerald-50/75 border-emerald-300/80 text-emerald-800'
                          : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    >
                      <div className="truncate">
                        <div className="font-semibold flex items-center gap-1.5">
                          {hasPrivatePem ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                          )}
                          <span>Merchant Private Key</span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {uploadedFileNames.privateFile
                            ? uploadedFileNames.privateFile
                            : draft.secretOrSalt?.includes('BEGIN')
                            ? `Loaded (${draft.secretOrSalt.trim().length} bytes)`
                            : gw.hasSecretConfigured
                            ? 'Saved securely'
                            : 'Required (.pem)'}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                        hasPublicPem
                          ? 'bg-emerald-50/75 border-emerald-300/80 text-emerald-800'
                          : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    >
                      <div className="truncate">
                        <div className="font-semibold flex items-center gap-1.5">
                          {hasPublicPem ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <span className="w-2 h-2 rounded-full bg-slate-600 shrink-0" />
                          )}
                          <span>PayGlocal Public Key</span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {uploadedFileNames.publicFile
                            ? uploadedFileNames.publicFile
                            : draft.payglocalPublicKeyPem?.includes('BEGIN')
                            ? `Loaded (${draft.payglocalPublicKeyPem.trim().length} bytes)`
                            : gw.hasPayGlocalPublicKeyPem
                            ? 'Saved securely'
                            : 'Optional (for JWE)'}
                        </div>
                      </div>
                      {hasPublicPem && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setUploadedFileNames((p) => ({ ...p, publicFile: undefined }));
                            setAutoFilledBadges((p) => ({ ...p, publicKeyId: false }));
                            onChangeDraft({
                              payglocalPublicKeyPem: '',
                              publicKeyId: '',
                              publicKeyOrClientId: '',
                            });
                            showToast('Cleared PayGlocal Public Key (switched to JWS-only mode)');
                          }}
                          className="text-[10px] text-slate-500 dark:text-slate-400 hover:text-rose-700 underline shrink-0"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* STEP 2: 3 SIMPLE ID FIELDS */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-emerald-100/80 text-emerald-700 dark:text-emerald-400 border border-emerald-300 inline-flex items-center justify-center text-[11px] font-bold">
                        2
                      </span>
                      Confirm your IDs
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Auto-filled if filenames match PayGlocal format
                    </span>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-slate-700 dark:text-slate-300 font-medium">Merchant ID *</label>
                        {autoFilledBadges.merchantId && (
                          <span className="text-[10px] text-emerald-600 font-medium inline-flex items-center gap-1">
                            <Sparkles className="w-3 h-3" /> Auto-filled
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        value={draft.merchantId}
                        onChange={(e) => {
                          setAutoFilledBadges((p) => ({ ...p, merchantId: false }));
                          onChangeDraft({ merchantId: e.target.value, payglocalAuthMode: 'TOKEN' });
                        }}
                        placeholder="e.g. allientic_prod"
                        className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-slate-700 dark:text-slate-300 font-medium">Private Key ID *</label>
                          {autoFilledBadges.privateKeyId && (
                            <span className="text-[10px] text-emerald-600 font-medium inline-flex items-center gap-1">
                              <Sparkles className="w-3 h-3" /> Auto-filled
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={draft.privateKeyId}
                          onChange={(e) => {
                            setAutoFilledBadges((p) => ({ ...p, privateKeyId: false }));
                            onChangeDraft({
                              privateKeyId: e.target.value,
                              payglocalAuthMode: 'TOKEN',
                            });
                          }}
                          placeholder="e.g. 884hiurh-8e0b-..."
                          className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-slate-700 dark:text-slate-300 font-medium">
                            Public Key ID {hasPublicPem ? '*' : '(Optional)'}
                          </label>
                          {autoFilledBadges.publicKeyId && (
                            <span className="text-[10px] text-emerald-600 font-medium inline-flex items-center gap-1">
                              <Sparkles className="w-3 h-3" /> Auto-filled
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={draft.publicKeyId || ''}
                          onChange={(e) => {
                            setAutoFilledBadges((p) => ({ ...p, publicKeyId: false }));
                            onChangeDraft({
                              publicKeyId: e.target.value,
                              publicKeyOrClientId: e.target.value,
                              payglocalAuthMode: 'TOKEN',
                            });
                          }}
                          placeholder="From <kid>_glocal.pem (different from Private Key ID)"
                          className={`w-full bg-slate-50 dark:bg-slate-800/70 border rounded-lg px-3 py-2 font-mono text-slate-800 dark:text-slate-200 focus:outline-none ${
                            isDuplicateKeyIdError
                              ? 'border-rose-500 focus:border-rose-400'
                              : 'border-slate-200 focus:border-emerald-500'
                          }`}
                        />
                      </div>
                    </div>

                    {isDuplicateKeyIdError && (
                      <div className="rounded-lg bg-rose-50/90 border border-rose-300 px-3 py-2 text-[11px] text-rose-800 dark:text-rose-300 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>
                          <strong>Public Key ID cannot match Private Key ID.</strong> Paste the ID
                          from PayGlocal&apos;s <span className="font-mono">_glocal.pem</span> file
                          (or click <strong>Remove</strong> on PayGlocal Public Key above to use
                          JWS-only mode).
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* TAB 2: SIMPLE API KEY MODE + SMART CONFIG PASTE */
              <div className="space-y-4 text-xs">
                {/* Option A: Simple API Key Mode */}
                <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        Simple API Key Mode (No .pem files needed)
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        If PayGlocal gave you an <span className="font-mono text-slate-800 dark:text-slate-200">API Key</span>{' '}
                        instead of PEM files, enter it below.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeDraft({
                          payglocalAuthMode: authMode === 'API_KEY' ? 'TOKEN' : 'API_KEY',
                        })
                      }
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold shrink-0 border ${
                        authMode === 'API_KEY'
                          ? 'bg-sky-600/25 border-sky-500/50 text-sky-700'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {authMode === 'API_KEY' ? (
                        <span className="inline-flex items-center gap-1">
                          Active <Check className="w-3 h-3" />
                        </span>
                      ) : (
                        'Use API Key'
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-medium">
                        Merchant ID (Optional)
                      </label>
                      <input
                        type="text"
                        value={draft.merchantId}
                        onChange={(e) =>
                          onChangeDraft({
                            merchantId: e.target.value,
                            payglocalAuthMode: 'API_KEY',
                          })
                        }
                        placeholder="e.g. allientic_prod"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-slate-700 dark:text-slate-300 font-medium">PayGlocal API Key *</label>
                        <button
                          type="button"
                          onClick={() => setShowApiKey((v) => !v)}
                          className="text-[10px] text-sky-600 hover:underline font-mono"
                        >
                          {showApiKey ? 'Hide' : 'Show'}
                        </button>
                      </div>
                      <input
                        type={showApiKey ? 'text' : 'password'}
                        value={draft.payglocalApiKey || ''}
                        onChange={(e) =>
                          onChangeDraft({
                            payglocalApiKey: e.target.value,
                            payglocalAuthMode: 'API_KEY',
                          })
                        }
                        placeholder="Paste your x-gl-auth API Key"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Option B: Smart Config Paste */}
                <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5">
                      <ClipboardPaste className="w-3.5 h-3.5 text-emerald-600" />
                      Quick Paste (.env / JSON / PayGlocal Email)
                    </span>
                    <button
                      type="button"
                      disabled={!pasteBox.trim()}
                      onClick={handleSmartPasteApply}
                      className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-semibold"
                    >
                      Auto-Fill Fields
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={pasteBox}
                    onChange={(e) => setPasteBox(e.target.value)}
                    placeholder={`Paste any PayGlocal snippet here, e.g.:\nMERCHANT_ID=your_merchant_id\nPRIVATE_KEY_ID=your_private_kid\nPUBLIC_KEY_ID=your_public_kid`}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}

            {/* Inline Status / Feedback */}
            {inlineNotice && (
              <div
                className={`rounded-lg px-3.5 py-2.5 text-xs flex items-start gap-2 border ${
                  inlineNotice.type === 'success'
                    ? 'bg-emerald-50/85 border-emerald-300 text-emerald-800'
                    : inlineNotice.type === 'error'
                    ? 'bg-rose-50 border-rose-300 text-rose-800'
                    : 'bg-slate-50 border-slate-300 text-slate-800'
                }`}
              >
                {inlineNotice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <span className="leading-relaxed">{inlineNotice.text}</span>
              </div>
            )}

            {/* Primary Save & Verify CTA */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={submitting || saving || verifying}
                onClick={handleSaveAndVerify}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition-colors"
              >
                <ShieldCheck className="w-4 h-4" />
                {submitting || verifying
                  ? 'Saving & Checking PayGlocal...'
                  : 'Save & Verify PayGlocal'}
              </button>
              <button
                type="button"
                disabled={submitting || saving || verifying}
                onClick={onSave}
                className="px-3.5 py-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-200 text-xs font-medium"
              >
                {saving ? 'Saving...' : 'Save Only'}
              </button>
            </div>

            {!isReadyToVerify && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {authMode === 'API_KEY'
                  ? 'Tip: Paste your PayGlocal API Key above, then click Save & Verify PayGlocal.'
                  : 'Tip: Drop your Merchant Private Key (.pem) and PayGlocal Public Key (.pem) above — most IDs fill in automatically.'}
              </p>
            )}
          </div>
        )}

        {/* Verification Result Banner */}
        {verifyResult && (
          <div
            className={`rounded-lg border px-3.5 py-2.5 text-xs space-y-1 ${
              verifyResult.verified
                ? 'bg-emerald-50/80 border-emerald-300/80 text-emerald-800'
                : 'bg-amber-50/80 border-amber-300/80 text-amber-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">
                {verifyResult.verified ? (
                  <span className="inline-flex items-center gap-1">
                    Verified <Check className="w-3.5 h-3.5" />
                  </span>
                ) : (
                  'Needs attention'
                )}
              </span>
              <span className="text-[10px] font-mono opacity-75">{verifyResult.checkedAt}</span>
            </div>
            <p className="leading-relaxed opacity-90">{verifyResult.message}</p>
          </div>
        )}
      </div>

      {/* Collapsible Callback URLs & Advanced Settings */}
      <div className="border-t border-slate-200 dark:border-slate-700 pt-3">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
        >
          <span>Callback URLs & Advanced Settings</span>
          {showAdvanced ? (
            <ChevronUp className="w-4 h-4" />
          ) : (
            <ChevronDown className="w-4 h-4" />
          )}
        </button>

        {showAdvanced && (
          <div className="mt-3 space-y-3 text-xs">
            {/* Callback & Webhook URLs */}
            <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400 shrink-0">Callback URL:</span>
                <button
                  type="button"
                  onClick={() => copyText('adv_cb', callbackUrl, 'PayGlocal Callback URL')}
                  className="font-mono text-[11px] text-emerald-600 hover:underline truncate inline-flex items-center gap-1"
                >
                  <span className="truncate">{callbackUrl}</span>
                  {copiedKey === 'adv_cb' ? (
                    <Check className="w-3 h-3 shrink-0" />
                  ) : (
                    <Copy className="w-3 h-3 shrink-0" />
                  )}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400 shrink-0">Webhook URL:</span>
                <button
                  type="button"
                  onClick={() => copyText('adv_wh', webhookUrl, 'PayGlocal Webhook URL')}
                  className="font-mono text-[11px] text-emerald-600 hover:underline truncate inline-flex items-center gap-1"
                >
                  <span className="truncate">{webhookUrl}</span>
                  {copiedKey === 'adv_wh' ? (
                    <Check className="w-3 h-3 shrink-0" />
                  ) : (
                    <Copy className="w-3 h-3 shrink-0" />
                  )}
                </button>
              </div>
            </div>

            {/* Optional Manual PEM Textboxes */}
            <div className="grid grid-cols-1 gap-2.5">
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">
                  Manual Private Key PEM (optional override)
                </label>
                <textarea
                  rows={3}
                  value={draft.secretOrSalt}
                  onChange={(e) =>
                    onChangeDraft({ secretOrSalt: e.target.value, payglocalAuthMode: 'TOKEN' })
                  }
                  placeholder="-----BEGIN PRIVATE KEY-----"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">
                  Manual PayGlocal Public Key PEM (optional override)
                </label>
                <textarea
                  rows={3}
                  value={draft.payglocalPublicKeyPem}
                  onChange={(e) =>
                    onChangeDraft({
                      payglocalPublicKeyPem: e.target.value,
                      payglocalAuthMode: 'TOKEN',
                    })
                  }
                  placeholder="-----BEGIN PUBLIC KEY-----"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {/* Webhook Secret, Currencies, Methods */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Webhook Secret (Optional)</label>
                <input
                  type="password"
                  value={draft.webhookSecret}
                  onChange={(e) => onChangeDraft({ webhookSecret: e.target.value })}
                  placeholder="Optional webhook secret"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Supported Currencies</label>
                <input
                  type="text"
                  value={draft.supportedCurrencies}
                  onChange={(e) => onChangeDraft({ supportedCurrencies: e.target.value })}
                  placeholder="INR,USD,EUR,GBP,AED,SGD"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="text-slate-500 dark:text-slate-400 block mb-1">Supported Payment Methods</label>
              <input
                type="text"
                value={draft.supportedMethods}
                onChange={(e) => onChangeDraft({ supportedMethods: e.target.value })}
                placeholder="CARD,UPI,NETBANKING,WALLET"
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
