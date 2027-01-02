import React, { useEffect, useRef, useState } from 'react';
import { adminFetch } from '../lib/adminAuthClient.ts';
import {
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';

export interface ZohoGatewayDraft {
  environment: string;
  merchantId: string;
  publicKeyOrClientId: string;
  secretOrSalt: string;
  webhookSecret: string;
  refreshToken: string;
  zohoRegion: string;
  supportedCurrencies: string;
  supportedMethods: string;
  [key: string]: string;
}

interface ZohoEasySetupCardProps {
  gw: any;
  draft: ZohoGatewayDraft;
  verifyResult?: {
    verified: boolean;
    message: string;
    signaturePreview: string;
    checkedAt: string;
  };
  saving: boolean;
  verifying: boolean;
  onChangeDraft: (patch: Partial<ZohoGatewayDraft>) => void;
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

export const ZohoEasySetupCard: React.FC<ZohoEasySetupCardProps> = ({
  gw,
  draft,
  verifyResult,
  saving,
  verifying,
  onChangeDraft,
  onToggleEnabled,
  onSetDefault,
  onSave,
  onVerify,
  onRefreshData,
  onVerificationUpdate,
  showToast,
}) => {
  const [showSecret, setShowSecret] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showManualCode, setShowManualCode] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [preparingConnect, setPreparingConnect] = useState(false);
  const [authorizeUrl, setAuthorizeUrl] = useState<string | null>(null);
  const [standardAuthorizeUrl, setStandardAuthorizeUrl] = useState<string | null>(null);
  const [awaitingApproval, setAwaitingApproval] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [exchangingCode, setExchangingCode] = useState(false);
  const [editingConnected, setEditingConnected] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);

  // Strictly Domestic India Only (zoho.in · INR)
  const regionCode = 'IN';
  const apiConsoleUrl = 'https://api-console.zoho.in/add?client_type=ORG';
  const clientAppName = 'Allientic Checkout';
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://checkout.allienticlab.in';
  const redirectUri = `${origin}/api/v1/oauth/zoho/callback`;
  const paymentCallbackUrl = `${origin}/api/v1/callbacks/zoho`;
  const webhookUrl = `${origin}/api/v1/webhooks/zoho`;

  const accountId = (draft.merchantId || '').trim();
  const clientId = (draft.publicKeyOrClientId || '').trim();
  const clientSecret = (draft.secretOrSalt || '').trim();
  const environment = draft.environment === 'SANDBOX' ? 'SANDBOX' : 'PRODUCTION';

  const isWidgetKeyMistake = clientId.startsWith('1003.');
  const isSwappedMistake = clientSecret.startsWith('1000.') && !clientId.startsWith('1000.');
  const step1Done = accountId.length >= 5;
  const step2Done =
    clientId.length >= 8 &&
    !isWidgetKeyMistake &&
    !isSwappedMistake &&
    (clientSecret.length >= 8 || Boolean(gw.hasSecretConfigured));
  const isConnected = Boolean(
    gw.hasRefreshTokenConfigured && (gw.healthStatus === 'Healthy' || verifyResult?.verified)
  );

  // Clear stale authorize URLs whenever key inputs or environment change
  const updateZohoDraft = (patch: Partial<ZohoGatewayDraft>) => {
    setInlineError(null);
    if (
      patch.merchantId !== undefined ||
      patch.publicKeyOrClientId !== undefined ||
      patch.secretOrSalt !== undefined ||
      patch.environment !== undefined
    ) {
      setAuthorizeUrl(null);
      setStandardAuthorizeUrl(null);
      setAwaitingApproval(false);
    }
    onChangeDraft(patch);
  };

  // Auto-refresh when returning from the Zoho approval tab
  useEffect(() => {
    if (!awaitingApproval) return;
    const handleFocus = () => {
      onRefreshData();
    };
    window.addEventListener('focus', handleFocus);
    const interval = window.setInterval(() => {
      onRefreshData();
    }, 5000);
    return () => {
      window.removeEventListener('focus', handleFocus);
      window.clearInterval(interval);
    };
  }, [awaitingApproval, onRefreshData]);

  useEffect(() => {
    if (isConnected && awaitingApproval) {
      setAwaitingApproval(false);
      setAuthorizeUrl(null);
      setStandardAuthorizeUrl(null);
      setEditingConnected(false);
      showToast('Zoho Payments India connected and ready!');
    }
  }, [isConnected, awaitingApproval, showToast]);

  const copyText = (key: string, value: string, label: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    showToast(`Copied ${label}`);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleUploadClientJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const container = parsed.web || parsed.installed || parsed.client || parsed;
      const extractedId = String(container?.client_id || parsed?.client_id || '').trim();
      const extractedSecret = String(container?.client_secret || parsed?.client_secret || '').trim();
      if (!extractedId || !extractedSecret) {
        const msg =
          'Could not find client_id and client_secret in that JSON file. Download the Client JSON from Zoho API Console → Client Secret tab.';
        setInlineError(msg);
        showToast(msg);
        return;
      }
      updateZohoDraft({
        publicKeyOrClientId: extractedId,
        secretOrSalt: extractedSecret,
        zohoRegion: 'IN',
        supportedCurrencies: 'INR',
      });
      showToast('Auto-filled Client ID and Client Secret from Zoho JSON!');
    } catch {
      const msg = 'Invalid JSON file. Please upload the .json file downloaded from Zoho API Console.';
      setInlineError(msg);
      showToast(msg);
    }
  };

  const handlePrepareConnect = async () => {
    setInlineError(null);
    if (!step1Done) {
      const msg =
        'Step 1 required: Enter your Zoho Payments Account ID (from Zoho Payments India → Settings → Account Details).';
      setInlineError(msg);
      showToast(msg);
      return;
    }
    if (isWidgetKeyMistake) {
      const msg =
        'Client ID starting with "1003." is a Widget Key. Use a "1000." OAuth Client ID from api-console.zoho.in instead.';
      setInlineError(msg);
      showToast(msg);
      return;
    }
    if (isSwappedMistake) {
      const msg =
        'Your Client ID and Client Secret look swapped (Client Secret starts with "1000."). Swap them and try again.';
      setInlineError(msg);
      showToast(msg);
      return;
    }
    if (!step2Done) {
      const msg =
        'Step 2 required: Paste your Client ID (1000.xxxx) and Client Secret, or upload your Zoho Client JSON file.';
      setInlineError(msg);
      showToast(msg);
      return;
    }

    setPreparingConnect(true);
    try {
      await adminFetch('/api/v1/gateways/ZOHO_PAYMENTS', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          environment: draft.environment || 'PRODUCTION',
          merchantId: accountId,
          publicKeyOrClientId: clientId,
          secretOrSalt: clientSecret,
          webhookSecret: (draft.webhookSecret || '').trim(),
          zohoRegion: 'IN',
          supportedCurrencies: 'INR',
          supportedMethods: draft.supportedMethods || 'UPI,CARD,NETBANKING',
        }),
      });

      const res = await adminFetch('/api/v1/gateways/ZOHO_PAYMENTS/oauth-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          environment: draft.environment || 'PRODUCTION',
          zohoRegion: 'IN',
          accountId,
          clientId,
          clientSecret,
          redirectUri,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onVerificationUpdate({
          verified: false,
          message: data.error || 'Could not start Zoho connection',
          signaturePreview: '',
          checkedAt: new Date().toISOString(),
        });
        showToast(data.error || 'Could not start Zoho connection');
        return;
      }

      setAuthorizeUrl(data.authorizeUrl);
      setStandardAuthorizeUrl(data.standardAuthorizeUrl || null);
      setAwaitingApproval(true);
      showToast('Ready! Click "Approve in Zoho India" below to finish connecting.');
    } catch {
      showToast('Could not connect to server. Please try again.');
    } finally {
      setPreparingConnect(false);
    }
  };

  const handleExchangeCode = async () => {
    const raw = manualInput.trim();
    if (!raw) {
      showToast('Paste the Zoho code or redirected URL first.');
      return;
    }

    setExchangingCode(true);
    try {
      const res = await adminFetch('/api/v1/gateways/ZOHO_PAYMENTS/exchange-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grantCode: raw,
          redirectUri,
          accountId,
          clientId,
          clientSecret,
          zohoRegion: 'IN',
          environment: draft.environment || 'PRODUCTION',
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setManualInput('');
        setShowManualCode(false);
        setAuthorizeUrl(null);
        setStandardAuthorizeUrl(null);
        setAwaitingApproval(false);
        setEditingConnected(false);
        if (data.gateway) {
          onChangeDraft({
            refreshToken: data.gateway.refreshToken || '',
            zohoRegion: 'IN',
            supportedCurrencies: 'INR',
          });
        }
        onVerificationUpdate({
          verified: Boolean(data.verified),
          message: data.message,
          signaturePreview: data.signaturePreview || '',
          checkedAt: data.checkedAt || new Date().toISOString(),
        });
        await onRefreshData();
        showToast('Zoho Payments India connected successfully!');
      } else {
        onVerificationUpdate({
          verified: false,
          message: data.error || 'Could not connect using that code',
          signaturePreview: '',
          checkedAt: new Date().toISOString(),
        });
        showToast(data.error || 'Could not connect using that code');
      }
    } catch {
      showToast('Connection check failed. Please try again.');
    } finally {
      setExchangingCode(false);
    }
  };

  return (
    <div
      className={`bg-slate-50 dark:bg-slate-800/70 border rounded-xl p-6 space-y-5 flex flex-col justify-between transition-colors ${
        gw.enabled ? 'border-slate-200' : 'border-slate-200/75 opacity-85'
      }`}
    >
      <div className="space-y-4">
        {/* Card Header */}
        <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-700 pb-4 gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Zoho Payments India</h3>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-emerald-600">
                DOMESTIC INR ONLY
              </span>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                  isConnected
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                    : 'bg-amber-50 border-amber-300 text-amber-800'
                }`}
              >
                {isConnected ? (
                  <span className="inline-flex items-center gap-1">
                    Connected <Check className="w-3 h-3" />
                  </span>
                ) : (
                  'Easy 3-Step Setup'
                )}
              </span>
              {gw.isDefault && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-300 text-emerald-700 dark:text-emerald-400">
                  DEFAULT
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isConnected
                ? `Account ${accountId || gw.merchantId} · India (zoho.in · INR Only) · ${
                    draft.environment === 'SANDBOX' ? 'Test Mode' : 'Live Mode'
                  }`
                : 'Domestic India payments only (INR · UPI, Cards, NetBanking)'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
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
                className="text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600"
              >
                Set Default
              </button>
            )}
          </div>
        </div>

        {/* CONNECTED VIEW */}
        {isConnected && !editingConnected ? (
          <div className="bg-emerald-50/80 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-4 space-y-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                  Zoho Payments India is Connected (Domestic INR Only)
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  Automatically shown to customers paying in <strong className="text-slate-900 dark:text-slate-100">INR (India)</strong>. International orders automatically route to PayGlocal / PayPal.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={verifying}
                onClick={onVerify}
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
                <span>{verifying ? 'Testing...' : 'Test Connection'}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingConnected(true)}
                className="px-3.5 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600 text-xs font-medium"
              >
                Change Keys / Reconnect
              </button>
            </div>
          </div>
        ) : (
          /* SIMPLE 3-STEP GUIDED WIZARD */
          <div className="space-y-3.5 text-xs">
            {/* STEP 1 */}
            <div
              className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                step1Done
                  ? 'bg-slate-50/90 border-emerald-200'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold ${
                      step1Done
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-800 border border-slate-300'
                    }`}
                  >
                    {step1Done ? <Check className="w-3 h-3" /> : '1'}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">Enter Zoho India Account ID</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="inline-flex rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5 text-[10px] font-semibold">
                    <button
                      type="button"
                      onClick={() => updateZohoDraft({ environment: 'PRODUCTION' })}
                      className={`px-2 py-0.5 rounded-md transition-colors ${
                        environment === 'PRODUCTION'
                          ? 'bg-emerald-100/80 text-emerald-700 border border-emerald-300'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      Live
                    </button>
                    <button
                      type="button"
                      onClick={() => updateZohoDraft({ environment: 'SANDBOX' })}
                      className={`px-2 py-0.5 rounded-md transition-colors ${
                        environment === 'SANDBOX'
                          ? 'bg-amber-100/80 text-amber-800 border border-amber-300'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      Sandbox
                    </button>
                  </div>
                  {editingConnected && (
                    <button
                      type="button"
                      onClick={() => setEditingConnected(false)}
                      className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 ml-1"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">
                  Zoho Payments Account ID ({environment === 'SANDBOX' ? 'Sandbox' : 'Live'}) *
                </label>
                <input
                  type="text"
                  value={draft.merchantId}
                  onChange={(e) =>
                    updateZohoDraft({
                      merchantId: e.target.value,
                      zohoRegion: regionCode,
                      supportedCurrencies: 'INR',
                    })
                  }
                  placeholder="e.g. 60029481920"
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Open <strong className="text-slate-800 dark:text-slate-200">Zoho Payments India → Settings → Account Details</strong> and copy your numeric <strong className="text-slate-800 dark:text-slate-200">Account ID</strong>.
              </p>
            </div>

            {/* STEP 2 */}
            <div
              className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                step2Done
                  ? 'bg-slate-50/90 border-emerald-200'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold ${
                      step2Done
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-800 border border-slate-300'
                    }`}
                  >
                    {step2Done ? <Check className="w-3 h-3" /> : '2'}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">Create Zoho India App &amp; Paste Keys</span>
                </div>

                <input
                  ref={jsonFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleUploadClientJson}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => jsonFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-emerald-700 dark:text-emerald-400 font-medium text-[11px] transition-colors"
                >
                  <Upload className="w-3 h-3" />
                  <span>Upload Zoho JSON</span>
                </button>
              </div>

              <div className="bg-white/95 border border-slate-200 dark:border-slate-700 rounded-lg p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                    Open Zoho Console → choose{' '}
                    <strong className="text-emerald-700 dark:text-emerald-400">Server-based Applications</strong> → paste these 3 exact values:
                  </p>
                  <a
                    href={apiConsoleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-300 text-emerald-700 dark:text-emerald-400 font-semibold text-[11px] transition-colors shrink-0"
                  >
                    <span>Open Zoho India Console</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                {/* Exact 3 Fields Zoho Server-based Applications Form Asks For */}
                <div className="space-y-1.5 pt-0.5">
                  {[
                    { key: 'name', label: 'Client Name', value: clientAppName },
                    { key: 'homepage', label: 'Homepage URL', value: origin },
                    { key: 'redirect', label: 'Authorized Redirect URI', value: redirectUri },
                  ].map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">{item.label}</div>
                        <div className="text-[11px] font-mono text-slate-800 dark:text-slate-200 truncate">
                          {item.value}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyText(item.key, item.value, item.label)}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-[10px] font-medium text-slate-800 dark:text-slate-200"
                      >
                        {copiedKey === item.key ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span className="text-emerald-700 dark:text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>

                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  After clicking <strong>Create</strong> in Zoho, copy <strong>Client ID</strong> &amp; <strong>Client Secret</strong> below (or click <em>Download Client JSON</em> in Zoho and upload it above).
                </p>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label className="text-[11px] text-slate-700 dark:text-slate-300 font-medium block mb-1">
                    Client ID (starts with <span className="font-mono text-emerald-700 dark:text-emerald-400">1000.</span>) *
                  </label>
                  <input
                    type="text"
                    value={draft.publicKeyOrClientId}
                    onChange={(e) => updateZohoDraft({ publicKeyOrClientId: e.target.value })}
                    placeholder="1000.XXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
                    className={`w-full bg-slate-50 dark:bg-slate-800/70 border rounded-lg px-3 py-2 font-mono text-slate-800 dark:text-slate-200 focus:outline-none ${
                      isWidgetKeyMistake
                        ? 'border-rose-500 focus:border-rose-400'
                        : 'border-slate-300 focus:border-emerald-500'
                    }`}
                  />
                  {isWidgetKeyMistake && (
                    <div className="mt-1.5 flex items-start gap-1.5 text-[11px] text-rose-700 dark:text-rose-400 bg-rose-50/90 border border-rose-200 dark:border-rose-800/70 rounded p-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        Keys starting with <span className="font-mono font-bold">1003.</span> are Widget API Keys from Developer Space. Please paste the <span className="font-mono font-bold">1000.</span> Client ID from <strong>Zoho API Console (api-console.zoho.in)</strong> instead.
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] text-slate-700 dark:text-slate-300 font-medium">
                      Client Secret *
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowSecret((prev) => !prev)}
                      className="text-[11px] font-mono text-emerald-600 hover:underline"
                    >
                      {showSecret ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  <input
                    type={showSecret ? 'text' : 'password'}
                    value={draft.secretOrSalt}
                    onChange={(e) => updateZohoDraft({ secretOrSalt: e.target.value })}
                    placeholder={
                      gw.hasSecretConfigured
                        ? '•••••••••••••••• (Saved — paste to replace)'
                        : 'Paste Client Secret from Zoho API Console'
                    }
                    className={`w-full bg-slate-50 dark:bg-slate-800/70 border rounded-lg px-3 py-2 font-mono text-slate-800 dark:text-slate-200 focus:outline-none ${
                      isSwappedMistake
                        ? 'border-rose-500 focus:border-rose-400'
                        : 'border-slate-300 focus:border-emerald-500'
                    }`}
                  />
                  {isSwappedMistake && (
                    <div className="mt-1.5 flex items-start gap-1.5 text-[11px] text-rose-700 dark:text-rose-400 bg-rose-50/90 border border-rose-200 dark:border-rose-800/70 rounded p-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        Your Client Secret starts with <span className="font-mono font-bold">1000.</span> — your Client ID and Client Secret appear swapped!
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* STEP 3 */}
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/35 p-3.5 space-y-3">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold bg-emerald-100/80 text-emerald-700 dark:text-emerald-400 border border-emerald-300">
                  3
                </span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">One-Click Connect to Zoho India</span>
              </div>

              <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                Click below to save your keys and open Zoho India&apos;s approval screen ({environment === 'SANDBOX' ? 'Sandbox' : 'Live'}):
              </p>

              {inlineError && (
                <div className="flex items-start gap-2 text-[11px] text-amber-900 bg-amber-50 dark:bg-amber-950/35 border border-amber-300 rounded-lg p-2.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                  <span>{inlineError}</span>
                </div>
              )}

              {!authorizeUrl ? (
                <button
                  type="button"
                  disabled={preparingConnect}
                  onClick={handlePrepareConnect}
                  className={`w-full py-2.5 px-4 rounded-lg font-semibold text-xs transition-colors flex items-center justify-center gap-2 ${
                    step1Done && step2Done
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {preparingConnect
                      ? 'Preparing Zoho India Sign-In...'
                      : !step1Done
                      ? 'Enter Step 1 (Account ID) to Connect'
                      : !step2Done
                      ? 'Enter Step 2 (Client ID & Secret) to Connect'
                      : 'Save Keys & Connect Zoho India →'}
                  </span>
                </button>
              ) : (
                <div className="space-y-2.5 bg-slate-50 dark:bg-slate-800/70 border border-emerald-300 rounded-lg p-3">
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Keys saved! Click below and press &quot;Accept&quot; in Zoho India:</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={authorizeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setAwaitingApproval(true)}
                      className="flex-1 py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs text-center inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <span>Approve in Zoho India (Opens New Tab)</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onVerify()}
                      disabled={verifying}
                      className="py-2.5 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600 text-xs font-medium"
                    >
                      {verifying ? 'Checking...' : 'I Approved — Check Now'}
                    </button>
                  </div>
                  {standardAuthorizeUrl && (
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2 pt-0.5">
                      <span>Did Zoho show an error on the ORG page?</span>
                      <a
                        href={standardAuthorizeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setAwaitingApproval(true)}
                        className="text-emerald-600 hover:underline font-medium shrink-0"
                      >
                        Try Standard Zoho Auth Link →
                      </a>
                    </div>
                  )}
                  {awaitingApproval && (
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      Waiting for Zoho approval… Once you click Accept in the Zoho tab, this card will automatically turn green.
                    </div>
                  )}
                </div>
              )}

              {/* Optional Paste Redirect URL / Self-Client Code */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowManualCode((prev) => !prev)}
                  className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-emerald-700 underline"
                >
                  {showManualCode
                    ? 'Hide manual code paste'
                    : 'Using Self Client or having redirect trouble? Paste Zoho URL or Grant Code'}
                </button>
                {showManualCode && (
                  <div className="mt-2 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={manualInput}
                        onChange={(e) => setManualInput(e.target.value)}
                        placeholder="Paste redirected URL (?code=1000...) or Self-Client Grant Code"
                        className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        disabled={exchangingCode}
                        onClick={handleExchangeCode}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-semibold"
                      >
                        {exchangingCode ? 'Connecting...' : 'Connect'}
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      Works with both Server-based redirect URLs and Zoho Self-Client generated codes (scopes:{' '}
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        {environment === 'SANDBOX'
                          ? 'ZohoPaySandbox.payments.CREATE,ZohoPaySandbox.payments.READ,ZohoPaySandbox.refunds.CREATE,ZohoPaySandbox.refunds.READ'
                          : 'ZohoPay.payments.CREATE,ZohoPay.payments.READ,ZohoPay.refunds.CREATE,ZohoPay.refunds.READ'}
                      </span>
                      ).
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Verification / Error Feedback Banner */}
        {verifyResult && (
          <div
            className={`rounded-lg p-3 border text-xs space-y-1 ${
              verifyResult.verified
                ? 'bg-emerald-50/90 border-emerald-300 text-emerald-800'
                : 'bg-rose-50/90 border-rose-300 text-rose-800'
            }`}
          >
            <div className="font-semibold flex items-center justify-between">
              <span>
                {verifyResult.verified ? (
                  <span className="inline-flex items-center gap-1">
                    Zoho Payments India Verified <Check className="w-3.5 h-3.5" />
                  </span>
                ) : (
                  'Zoho Connection Notice'
                )}
              </span>
              <span className="text-[10px] font-mono opacity-75">
                {new Date(verifyResult.checkedAt).toLocaleTimeString()}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed">{verifyResult.message}</p>
          </div>
        )}

        {/* Collapsible Advanced Settings (Hidden by Default) */}
        <div className="border-t border-slate-200/90 pt-3">
          <button
            type="button"
            onClick={() => setShowAdvanced((prev) => !prev)}
            className="w-full flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <span>Advanced Settings (Sandbox Mode, Webhooks, Manual Token)</span>
            {showAdvanced ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {showAdvanced && (
            <div className="mt-3 space-y-3 text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg p-3.5">
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Environment Mode</label>
                <select
                  value={draft.environment || 'PRODUCTION'}
                  onChange={(e) => updateZohoDraft({ environment: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                >
                  <option value="PRODUCTION">PRODUCTION (Live India Payments)</option>
                  <option value="SANDBOX">SANDBOX (Test / UAT)</option>
                </select>
              </div>

              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">
                  Manual Refresh Token (Auto-filled by Step 3)
                </label>
                <input
                  type={showSecret ? 'text' : 'password'}
                  value={draft.refreshToken || ''}
                  onChange={(e) => onChangeDraft({ refreshToken: e.target.value })}
                  placeholder={
                    gw.hasRefreshTokenConfigured
                      ? '1000.•••••••• (Saved)'
                      : 'Auto-saved after clicking Connect in Step 3'
                  }
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">
                  Webhook Signing Secret (Optional)
                </label>
                <input
                  type={showSecret ? 'text' : 'password'}
                  value={draft.webhookSecret || ''}
                  onChange={(e) => onChangeDraft({ webhookSecret: e.target.value })}
                  placeholder={
                    gw.hasWebhookSecretConfigured
                      ? '•••••••••••• (Saved)'
                      : 'Optional webhook secret from Zoho Developer Space'
                  }
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1.5 text-[11px] bg-white/90 border border-slate-200 dark:border-slate-700 rounded p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">Payment Callback URL:</span>
                  <button
                    type="button"
                    onClick={() => copyText('cb', paymentCallbackUrl, 'Payment Callback URL')}
                    className="font-mono text-emerald-600 hover:underline truncate"
                  >
                    {paymentCallbackUrl} (Copy)
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">Webhook URL:</span>
                  <button
                    type="button"
                    onClick={() => copyText('wh', webhookUrl, 'Webhook URL')}
                    className="font-mono text-emerald-600 hover:underline truncate"
                  >
                    {webhookUrl} (Copy)
                  </button>
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/90">
                  Supports one-time payments &amp; <strong className="text-emerald-700 dark:text-emerald-400">UPI AutoPay</strong> events (<span className="font-mono">mandate_activated</span>, <span className="font-mono">mandate_paused</span>, <span className="font-mono">mandate_revoked</span>, <span className="font-mono">mandate_notification_sent</span>).
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-500 dark:text-slate-400 block mb-1">Currency Restriction</label>
                  <div className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-emerald-700 dark:text-emerald-400">
                    INR (India Domestic Only)
                  </div>
                </div>
                <div>
                  <label className="text-slate-500 dark:text-slate-400 block mb-1">Methods</label>
                  <input
                    type="text"
                    value={draft.supportedMethods}
                    onChange={(e) => onChangeDraft({ supportedMethods: e.target.value })}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-800 dark:text-slate-200"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Save & Test Bar */}
      <div className="pt-3 border-t border-slate-200 dark:border-slate-700 flex items-center gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onSave}
          className="flex-1 py-2.5 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 text-xs font-semibold rounded-lg transition-colors"
        >
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
        <button
          type="button"
          disabled={verifying}
          onClick={onVerify}
          className="py-2.5 px-3.5 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-50 text-emerald-700 dark:text-emerald-400 border border-emerald-300 text-xs font-semibold rounded-lg transition-colors"
        >
          {verifying ? 'Testing...' : 'Test Connection'}
        </button>
      </div>
    </div>
  );
};
