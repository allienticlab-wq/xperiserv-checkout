import React, { useState } from 'react';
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
  Eye,
  EyeOff,
  ClipboardPaste,
  ExternalLink,
  Globe,
} from 'lucide-react';

export interface PayPalGatewayDraft {
  environment: string;
  merchantId: string;
  publicKeyOrClientId: string;
  secretOrSalt: string;
  webhookSecret: string;
  paypalInrToUsdRate?: string;
  supportedCurrencies: string;
  supportedMethods: string;
  [key: string]: string | undefined;
}

interface PayPalEasySetupCardProps {
  gw: any;
  draft: PayPalGatewayDraft;
  verifyResult?: {
    verified: boolean;
    message: string;
    signaturePreview: string;
    checkedAt: string;
  };
  saving: boolean;
  verifying: boolean;
  onChangeDraft: (patch: Partial<PayPalGatewayDraft>) => void;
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

function parseSmartPayPalPaste(raw: string): {
  patch: Partial<PayPalGatewayDraft>;
  detected: string[];
} {
  const text = raw.trim();
  const patch: Partial<PayPalGatewayDraft> = {};
  const detected: string[] = [];
  if (!text) return { patch, detected };

  const applyKV = (kRaw: string, vRaw: string) => {
    const k = kRaw.toLowerCase().replace(/[^a-z0-9]/g, '');
    const v = String(vRaw || '')
      .trim()
      .replace(/^['"`]|['"`]$/g, '')
      .trim();
    if (!v) return;

    if (k === 'clientid' || k === 'paypalclientid' || k === 'publickeyorclientid') {
      patch.publicKeyOrClientId = v;
      if (!detected.includes('Client ID')) detected.push('Client ID');
    } else if (
      k === 'secret' ||
      k === 'clientsecret' ||
      k === 'paypalclientsecret' ||
      k === 'paypalsecret' ||
      k === 'secretkey'
    ) {
      patch.secretOrSalt = v;
      if (!detected.includes('Client Secret')) detected.push('Client Secret');
    } else if (k === 'webhookid' || k === 'paypalwebhookid' || k === 'webhooksecret') {
      patch.webhookSecret = v;
      if (!detected.includes('Webhook ID')) detected.push('Webhook ID');
    } else if (k === 'merchantid' || k === 'paypalmerchantid' || k === 'payerid') {
      patch.merchantId = v;
      if (!detected.includes('Merchant ID')) detected.push('Merchant ID');
    } else if (k === 'env' || k === 'environment' || k === 'paypalenv' || k === 'paypalenvironment' || k === 'mode') {
      patch.environment = /sandbox|test|dev/i.test(v) ? 'SANDBOX' : 'PRODUCTION';
      if (!detected.includes('Environment')) detected.push('Environment');
    }
  };

  // 1. Try JSON object
  if (text.startsWith('{')) {
    try {
      const obj = JSON.parse(text);
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === 'string' || typeof v === 'number') {
            applyKV(k, String(v));
          }
        }
      }
    } catch {
      // Fall through to line parser
    }
  }

  // 2. Parse KEY=VALUE or Label: Value lines
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const kv = line.match(/^(?:export\s+)?([A-Za-z0-9_.\- ]+?)\s*[:=]\s*(.+)$/);
    if (kv) {
      applyKV(kv[1], kv[2]);
      continue;
    }
    // PayPal Developer Dashboard copy-paste format:
    // "Client ID" on one line, actual key on the next line
    if (/^client\s*id$/i.test(line) && lines[i + 1]) {
      applyKV('clientId', lines[i + 1]);
      i++;
    } else if (/^(?:client\s*)?secret(?:\s*key\s*\d*)?$/i.test(line) && lines[i + 1]) {
      applyKV('clientSecret', lines[i + 1]);
      i++;
    } else if (/^webhook\s*id$/i.test(line) && lines[i + 1]) {
      applyKV('webhookId', lines[i + 1]);
      i++;
    }
  }

  // 3. Detect environment hint in text
  if (!patch.environment) {
    if (/api-m\.sandbox\.paypal\.com|sandbox/i.test(text)) {
      patch.environment = 'SANDBOX';
      detected.push('Sandbox Mode');
    } else if (/api-m\.paypal\.com|\blive\b/i.test(text)) {
      patch.environment = 'PRODUCTION';
      detected.push('Live Mode');
    }
  }

  // 4. Fallback: two bare PayPal credential strings (PayPal Client IDs & Secrets are ~80-char base64url strings starting with A/E)
  if (!patch.publicKeyOrClientId && !patch.secretOrSalt) {
    const tokens = lines.filter((l) => /^[A-Za-z0-9_-]{35,120}$/.test(l));
    if (tokens.length >= 2) {
      patch.publicKeyOrClientId = tokens[0];
      patch.secretOrSalt = tokens[1];
      detected.push('Client ID', 'Client Secret');
    } else if (tokens.length === 1) {
      patch.publicKeyOrClientId = tokens[0];
      detected.push('Client ID');
    }
  }

  return { patch, detected };
}

export const PayPalEasySetupCard: React.FC<PayPalEasySetupCardProps> = ({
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
  const [showSecret, setShowSecret] = useState(false);
  const [showSmartPaste, setShowSmartPaste] = useState(false);
  const [smartPasteText, setSmartPasteText] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [busySaveVerify, setBusySaveVerify] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://checkout.allienticlab.in';
  const webhookUrl = `${origin}/api/v1/webhooks/paypal`;
  const returnUrl = `${origin}/api/v1/callbacks/paypal`;

  const clientId = (draft.publicKeyOrClientId || '').trim();
  const clientSecret = (draft.secretOrSalt || '').trim();
  const isPlaceholder =
    !clientId ||
    clientId.includes('xperiserv') ||
    clientId === 'PAYPAL_LIVE_CLIENT_ID' ||
    !clientSecret ||
    clientSecret === 'PAYPAL_CLIENT_SECRET_PROD';

  const isLive = (draft.environment || 'PRODUCTION').toUpperCase() !== 'SANDBOX';
  const isConfigured = !isPlaceholder && clientId.length >= 16 && clientSecret.length >= 16;

  const copyText = (val: string, key: string, label: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedField(key);
    showToast(`Copied ${label}`);
    setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleApplySmartPaste = () => {
    const { patch, detected } = parseSmartPayPalPaste(smartPasteText);
    if (detected.length === 0) {
      showToast('Could not detect PayPal keys. Paste Client ID and Secret (one per line or .env format).');
      return;
    }
    onChangeDraft(patch);
    setSmartPasteText('');
    setShowSmartPaste(false);
    showToast(`Auto-filled: ${detected.join(', ')} — click "Save & Test Connection" next!`);
  };

  const handleSaveAndVerify = async () => {
    if (!clientId || !clientSecret) {
      showToast('Please paste both your PayPal Client ID and Client Secret first.');
      return;
    }
    setBusySaveVerify(true);
    try {
      const saveRes = await adminFetch('/api/v1/gateways/PAYPAL', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          environment: isLive ? 'PRODUCTION' : 'SANDBOX',
          merchantId: (draft.merchantId || '').trim(),
          publicKeyOrClientId: clientId,
          secretOrSalt: clientSecret,
          webhookSecret: (draft.webhookSecret || '').trim(),
          paypalInrToUsdRate: (draft.paypalInrToUsdRate || '85').trim(),
          supportedCurrencies: draft.supportedCurrencies || 'USD,EUR,GBP,AUD,CAD,SGD,INR',
          supportedMethods: draft.supportedMethods || 'PAYPAL_WALLET,CARD,PAYLATER',
        }),
      });
      const saveData = await saveRes.json();
      if (!saveRes.ok) {
        showToast(saveData.error || 'Failed to save PayPal credentials');
        return;
      }

      const verifyRes = await adminFetch('/api/v1/gateways/PAYPAL/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const verifyData = await verifyRes.json();

      if (verifyData?.detectedEnvironment && verifyData.environmentAutoSwitched) {
        onChangeDraft({ environment: verifyData.detectedEnvironment });
      }

      onVerificationUpdate({
        verified: Boolean(verifyData.verified),
        message: verifyData.message || (verifyData.verified ? 'PayPal connected!' : 'Verification failed'),
        signaturePreview: verifyData.signaturePreview || '',
        checkedAt: verifyData.checkedAt || new Date().toISOString(),
      });

      await onRefreshData();
      showToast(
        verifyData.verified
          ? verifyData.environmentAutoSwitched
            ? `PayPal connected! Auto-switched to ${verifyData.detectedEnvironment} mode.`
            : 'PayPal OAuth2 verified & ready for checkout!'
          : verifyData.message || 'PayPal credentials rejected — check Client ID & Secret.'
      );
    } catch (err: any) {
      showToast(err.message || 'PayPal save & verify failed');
    } finally {
      setBusySaveVerify(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-blue-500/35 rounded-xl p-6 space-y-5 flex flex-col justify-between">
      <div className="space-y-4">
        {/* Card Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                <Globe className="w-4 h-4 text-blue-600" />
                PayPal Checkout (Global &amp; Cards)
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-100/80 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800/70">
                ORDERS V2 LIVE
              </span>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                  isLive
                    ? 'bg-emerald-100/80 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-100/80 text-amber-800 border border-amber-200'
                }`}
              >
                {isLive ? 'LIVE' : 'SANDBOX'}
              </span>
              {gw.isDefault && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-100/80 text-emerald-700 dark:text-emerald-400">
                  DEFAULT
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              2-field setup · Supports PayPal Wallet, Global Debit/Credit Cards &amp; automatic INR → USD billing conversion
            </p>
          </div>

          <div className="flex items-center gap-2">
            {!gw.isDefault && (
              <button
                type="button"
                onClick={onSetDefault}
                className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600"
              >
                Set Default
              </button>
            )}
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(gw.enabled)}
              onClick={onToggleEnabled}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                gw.enabled ? 'bg-emerald-500' : 'bg-slate-200'
              }`}
              title={gw.enabled ? 'Disable PayPal' : 'Enable PayPal'}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white dark:bg-slate-900 shadow transition ${
                  gw.enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Status Banner */}
        <div
          className={`rounded-lg p-3 border text-xs flex items-start gap-2.5 ${
            verifyResult
              ? verifyResult.verified
                ? 'bg-emerald-50/85 border-emerald-300 text-emerald-800'
                : 'bg-rose-50 border-rose-300 text-rose-800'
              : isConfigured
                ? 'bg-blue-50/80 border-blue-500/35 text-blue-900'
                : 'bg-amber-50/80 border-amber-300/80 text-amber-900'
          }`}
        >
          {verifyResult?.verified ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : verifyResult && !verifyResult.verified ? (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          ) : isConfigured ? (
            <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          ) : (
            <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="font-semibold">
              {verifyResult
                ? verifyResult.verified
                  ? 'PayPal Connected & Ready for Customer Checkout'
                  : 'PayPal Credentials Need Attention'
                : isConfigured
                  ? 'PayPal Credentials Saved — Click "Save & Test Connection" to confirm'
                  : 'Quick 2-Step Setup — Paste your PayPal Client ID & Secret below'}
            </div>
            <p className="text-[11px] opacity-90 break-words">
              {verifyResult
                ? verifyResult.message
                : isConfigured
                  ? `API Target: ${isLive ? 'https://api-m.paypal.com (Live)' : 'https://api-m.sandbox.paypal.com (Sandbox)'}`
                  : 'Only Client ID and Client Secret are required. Webhook ID and Merchant ID are completely optional.'}
            </p>
          </div>
        </div>

        {/* Mode Toggle + Smart Paste Trigger + Guide Trigger */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-0.5">
            <button
              type="button"
              onClick={() => onChangeDraft({ environment: 'PRODUCTION' })}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                isLive
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Live (Production)
            </button>
            <button
              type="button"
              onClick={() => onChangeDraft({ environment: 'SANDBOX' })}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                !isLive
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Sandbox (Test)
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSmartPaste((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-500/25 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800/70"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              Smart Paste Keys
            </button>
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600"
            >
              How to get keys?
              {showGuide ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>
        </div>

        {/* 30-Second Visual Guide */}
        {showGuide && (
          <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg p-3.5 text-[11px] text-slate-700 dark:text-slate-300 space-y-2">
            <div className="font-semibold text-slate-900 dark:text-slate-100">Get PayPal API keys in 30 seconds:</div>
            <ol className="list-decimal list-inside space-y-1 text-slate-700 dark:text-slate-300">
              <li>
                Open{' '}
                <a
                  href={
                    isLive
                      ? 'https://developer.paypal.com/dashboard/applications/live'
                      : 'https://developer.paypal.com/dashboard/applications/sandbox'
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:underline inline-flex items-center gap-1 font-medium"
                >
                  PayPal Developer Dashboard ({isLive ? 'Live' : 'Sandbox'})
                  <ExternalLink className="w-3 h-3" />
                </a>
                .
              </li>
              <li>
                Click your App (or click <strong className="text-slate-900 dark:text-slate-100">Create App</strong> → choose Merchant).
              </li>
              <li>
                Copy <strong className="text-slate-900 dark:text-slate-100">Client ID</strong> and <strong className="text-slate-900 dark:text-slate-100">Secret Key</strong>, paste below, and click <strong className="text-emerald-700 dark:text-emerald-400">Save &amp; Test Connection</strong>.
              </li>
            </ol>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200 dark:border-slate-700">
              Tip: Even if you pick Live by mistake with Sandbox keys (or vice versa), our verifier automatically detects and switches to the right PayPal environment!
            </div>
          </div>
        )}

        {/* Smart Paste Drawer */}
        {showSmartPaste && (
          <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-500/35 rounded-lg p-3 space-y-2">
            <div className="text-[11px] font-semibold text-blue-900">
              Paste your PayPal Client ID &amp; Secret (any format: copied from PayPal Dashboard, .env, or JSON)
            </div>
            <textarea
              rows={3}
              value={smartPasteText}
              onChange={(e) => setSmartPasteText(e.target.value)}
              placeholder={`PAYPAL_CLIENT_ID=A...\nPAYPAL_CLIENT_SECRET=E...`}
              className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSmartPasteText('');
                  setShowSmartPaste(false);
                }}
                className="text-[11px] px-3 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplySmartPaste}
                className="text-[11px] font-semibold px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white"
              >
                Auto-Fill Fields
              </button>
            </div>
          </div>
        )}

        {/* Required 2 Fields */}
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              1. PayPal Client ID <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              value={draft.publicKeyOrClientId || ''}
              onChange={(e) => onChangeDraft({ publicKeyOrClientId: e.target.value })}
              placeholder="Paste PayPal REST API Client ID (e.g. Aaf7...)"
              className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              2. PayPal Client Secret <span className="text-rose-600">*</span>
            </label>
            <div className="relative">
              <input
                type={showSecret ? 'text' : 'password'}
                value={draft.secretOrSalt || ''}
                onChange={(e) => onChangeDraft({ secretOrSalt: e.target.value })}
                placeholder="Paste PayPal REST API Secret Key (e.g. E...)"
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-lg pl-3 pr-10 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowSecret((s) => !s)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                title={showSecret ? 'Hide Secret' : 'Show Secret'}
              >
                {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        {/* INR Auto-Conversion Notice */}
        <div className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/90 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
          <strong className="text-slate-800 dark:text-slate-200">Automatic Currency Handling:</strong> Customers paying in USD, EUR, GBP, AUD, CAD, SGD, or JPY are billed in their currency. If a customer checks out in <strong className="text-slate-900 dark:text-slate-100">INR</strong>, PayPal automatically converts to <strong className="text-emerald-700 dark:text-emerald-400">USD</strong> (at ₹{draft.paypalInrToUsdRate || '85'} = $1) so checkout never fails with PayPal&apos;s INR restriction.
        </div>

        {/* Optional Advanced Settings Accordion */}
        <div className="border-t border-slate-200 dark:border-slate-700 pt-3">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="w-full flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <span>Optional Settings (Webhook URL, INR → USD Rate, Merchant ID)</span>
            {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {showAdvanced && (
            <div className="mt-3 space-y-3 bg-slate-50/90 border border-slate-200 dark:border-slate-700 rounded-lg p-3.5">
              {/* Webhook URL to paste in PayPal Dashboard */}
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  PayPal Webhook URL (Optional — paste in PayPal Developer Dashboard → Webhooks)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={webhookUrl}
                    className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-[11px] font-mono text-slate-700 dark:text-slate-300"
                  />
                  <button
                    type="button"
                    onClick={() => copyText(webhookUrl, 'webhook', 'PayPal Webhook URL')}
                    className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600"
                  >
                    {copiedField === 'webhook' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                  Recommended events: <span className="font-mono text-slate-500 dark:text-slate-400">CHECKOUT.ORDER.APPROVED</span>, <span className="font-mono text-slate-500 dark:text-slate-400">PAYMENT.CAPTURE.COMPLETED</span>, <span className="font-mono text-slate-500 dark:text-slate-400">PAYMENT.CAPTURE.DENIED</span>
                </p>
              </div>

              {/* Return URL info */}
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Return Callback URL (Handled Automatically)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={returnUrl}
                    className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400"
                  />
                  <button
                    type="button"
                    onClick={() => copyText(returnUrl, 'return', 'PayPal Return URL')}
                    className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600"
                  >
                    {copiedField === 'return' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    PayPal Webhook ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={draft.webhookSecret || ''}
                    onChange={(e) => onChangeDraft({ webhookSecret: e.target.value })}
                    placeholder="e.g. 5B82..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    INR per 1 USD Fallback Rate
                  </label>
                  <input
                    type="number"
                    min="10"
                    max="200"
                    step="0.5"
                    value={draft.paypalInrToUsdRate || '85'}
                    onChange={(e) => onChangeDraft({ paypalInrToUsdRate: e.target.value })}
                    placeholder="85"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    PayPal Merchant ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={draft.merchantId || ''}
                    onChange={(e) => onChangeDraft({ merchantId: e.target.value })}
                    placeholder="Optional"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Primary Action Buttons */}
      <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-700">
        <button
          type="button"
          disabled={busySaveVerify || saving || verifying}
          onClick={handleSaveAndVerify}
          className="flex-1 inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold px-4 py-2.5 rounded-lg transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busySaveVerify || verifying ? 'animate-spin' : ''}`} />
          {busySaveVerify || verifying ? 'Connecting to PayPal...' : 'Save & Test PayPal Connection'}
        </button>

        <button
          type="button"
          disabled={saving || busySaveVerify}
          onClick={onSave}
          className="px-3.5 py-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold border border-slate-300 dark:border-slate-600 disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Only'}
        </button>
      </div>
    </div>
  );
};
