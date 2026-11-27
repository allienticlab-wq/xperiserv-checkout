import React, { useEffect, useState } from 'react';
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
  const [awaitingApproval, setAwaitingApproval] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [exchangingCode, setExchangingCode] = useState(false);
  const [editingConnected, setEditingConnected] = useState(false);

  // Strictly Domestic India Only (zoho.in · INR)
  const regionCode = 'IN';
  const apiConsoleUrl = 'https://api-console.zoho.in/add?client_type=ORG';
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://checkout.xperiserv.in';
  const redirectUri = `${origin}/api/v1/oauth/zoho/callback`;
  const paymentCallbackUrl = `${origin}/api/v1/callbacks/zoho`;
  const webhookUrl = `${origin}/api/v1/webhooks/zoho`;

  const accountId = (draft.merchantId || '').trim();
  const clientId = (draft.publicKeyOrClientId || '').trim();
  const clientSecret = (draft.secretOrSalt || '').trim();

  const isWidgetKeyMistake = clientId.startsWith('1003.');
  const step1Done = accountId.length >= 5;
  const step2Done =
    clientId.length >= 8 &&
    !isWidgetKeyMistake &&
    (clientSecret.length >= 8 || Boolean(gw.hasSecretConfigured));
  const isConnected = Boolean(
    gw.hasRefreshTokenConfigured && (gw.healthStatus === 'Healthy' || verifyResult?.verified)
  );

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

  const handlePrepareConnect = async () => {
    if (!step1Done) {
      showToast('Step 1: Please enter your Zoho Account ID first.');
      return;
    }
    if (isWidgetKeyMistake) {
      showToast('Client ID starting with 1003. is a Widget key. Use a 1000. Client ID from Zoho API Console India.');
      return;
    }
    if (!step2Done) {
      showToast('Step 2: Please paste both Client ID and Client Secret first.');
      return;
    }

    setPreparingConnect(true);
    try {
      await fetch('/api/v1/gateways/ZOHO_PAYMENTS', {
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

      const res = await fetch('/api/v1/gateways/ZOHO_PAYMENTS/oauth-url', {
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
      setAwaitingApproval(true);
      showToast('Ready! Click "Approve in Zoho" below to finish connecting.');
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
      const res = await fetch('/api/v1/gateways/ZOHO_PAYMENTS/exchange-code', {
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
      className={`bg-slate-900 border rounded-xl p-6 space-y-5 flex flex-col justify-between transition-colors ${
        gw.enabled ? 'border-slate-800' : 'border-slate-800/60 opacity-85'
      }`}
    >
      <div className="space-y-4">
        {/* Card Header */}
        <div className="flex items-start justify-between border-b border-slate-800 pb-4 gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-white">Zoho Payments India</h3>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-emerald-400">
                DOMESTIC INR ONLY
              </span>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                  isConnected
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                }`}
              >
                {isConnected ? 'Connected ✓' : 'Easy 3-Step Setup'}
              </span>
              {gw.isDefault && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-500/40 text-emerald-300">
                  DEFAULT
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {isConnected
                ? `Account ${accountId || gw.merchantId} · India (zoho.in · INR Only) · ${
                    draft.environment === 'SANDBOX' ? 'Test Mode' : 'Live Mode'
                  }`
                : 'Domestic India payments only (INR · UPI, Cards, NetBanking)'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 px-2.5 py-1.5 rounded-lg">
              <span
                className={`text-[11px] font-mono font-bold ${
                  gw.enabled ? 'text-emerald-400' : 'text-slate-500'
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
                  gw.enabled ? 'bg-emerald-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    gw.enabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {!gw.isDefault && (
              <button
                type="button"
                onClick={onSetDefault}
                className="text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
              >
                Set Default
              </button>
            )}
          </div>
        </div>

        {/* CONNECTED VIEW */}
        {isConnected && !editingConnected ? (
          <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-4 space-y-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-sm font-semibold text-emerald-200">
                  Zoho Payments India is Connected (Domestic INR Only)
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Automatically shown to customers paying in <strong className="text-white">INR (India)</strong>. International orders automatically route to PayGlocal / PayPal.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={verifying}
                onClick={onVerify}
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
                <span>{verifying ? 'Testing...' : 'Test Connection'}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingConnected(true)}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium"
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
                  ? 'bg-slate-950/80 border-emerald-500/30'
                  : 'bg-slate-950 border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold ${
                      step1Done
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-200 border border-slate-700'
                    }`}
                  >
                    {step1Done ? '✓' : '1'}
                  </span>
                  <span className="font-semibold text-white">Enter Zoho India Account ID</span>
                </div>
                {editingConnected ? (
                  <button
                    type="button"
                    onClick={() => setEditingConnected(false)}
                    className="text-[11px] text-slate-400 hover:text-white"
                  >
                    Cancel Edit
                  </button>
                ) : (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                    zoho.in · INR Only
                  </span>
                )}
              </div>

              <div>
                <label className="text-[11px] text-slate-400 block mb-1">
                  Zoho Payments Account ID *
                </label>
                <input
                  type="text"
                  value={draft.merchantId}
                  onChange={(e) =>
                    onChangeDraft({
                      merchantId: e.target.value,
                      zohoRegion: regionCode,
                      supportedCurrencies: 'INR',
                    })
                  }
                  placeholder="e.g. 60029481920"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <p className="text-[11px] text-slate-400">
                Find this in <strong className="text-slate-200">Zoho Payments India → Settings → Account Details</strong>. Only shown for domestic Indian (INR) payments.
              </p>
            </div>

            {/* STEP 2 */}
            <div
              className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                step2Done
                  ? 'bg-slate-950/80 border-emerald-500/30'
                  : 'bg-slate-950 border-slate-800'
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold ${
                    step2Done
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 text-slate-200 border border-slate-700'
                  }`}
                >
                  {step2Done ? '✓' : '2'}
                </span>
                <span className="font-semibold text-white">Create Zoho India App &amp; Paste 2 Keys</span>
              </div>

              <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-3 space-y-2.5">
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Click <strong className="text-white">Open Zoho India Console</strong> → choose{' '}
                  <strong className="text-emerald-300">Server-based Applications</strong> → paste the Redirect URL below → click Create:
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={apiConsoleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 font-semibold text-[11px] transition-colors"
                  >
                    <span>Open Zoho India Console</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => copyText('redirect', redirectUri, 'Redirect URL')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium text-[11px] transition-colors"
                  >
                    {copiedKey === 'redirect' ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span className="text-emerald-300">Redirect URL Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-slate-400" />
                        <span>Copy Redirect URL</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="text-[10px] font-mono text-slate-400 truncate bg-slate-950 px-2.5 py-1.5 rounded border border-slate-800">
                  {redirectUri}
                </div>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label className="text-[11px] text-slate-300 font-medium block mb-1">
                    Client ID (starts with <span className="font-mono text-emerald-300">1000.</span>) *
                  </label>
                  <input
                    type="text"
                    value={draft.publicKeyOrClientId}
                    onChange={(e) => onChangeDraft({ publicKeyOrClientId: e.target.value })}
                    placeholder="1000.XXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
                    className={`w-full bg-slate-900 border rounded-lg px-3 py-2 font-mono text-slate-100 focus:outline-none ${
                      isWidgetKeyMistake
                        ? 'border-rose-500 focus:border-rose-400'
                        : 'border-slate-700 focus:border-emerald-500'
                    }`}
                  />
                  {isWidgetKeyMistake && (
                    <div className="mt-1.5 flex items-start gap-1.5 text-[11px] text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded p-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        Keys starting with <span className="font-mono font-bold">1003.</span> are Widget API Keys from Developer Space. Please paste the <span className="font-mono font-bold">1000.</span> Client ID from <strong>Zoho API Console (api-console.zoho.in)</strong> instead.
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] text-slate-300 font-medium">
                      Client Secret *
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowSecret((prev) => !prev)}
                      className="text-[11px] font-mono text-emerald-400 hover:underline"
                    >
                      {showSecret ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  <input
                    type={showSecret ? 'text' : 'password'}
                    value={draft.secretOrSalt}
                    onChange={(e) => onChangeDraft({ secretOrSalt: e.target.value })}
                    placeholder={
                      gw.hasSecretConfigured
                        ? '•••••••••••••••• (Saved — paste to replace)'
                        : 'Paste Client Secret from Zoho API Console'
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            </div>

            {/* STEP 3 */}
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-3.5 space-y-3">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  3
                </span>
                <span className="font-semibold text-white">One-Click Connect to Zoho India</span>
              </div>

              <p className="text-[11px] text-slate-300 leading-relaxed">
                No manual tokens needed. Click below to save your keys and approve Zoho Payments India in one click:
              </p>

              {!authorizeUrl ? (
                <button
                  type="button"
                  disabled={preparingConnect || !step1Done || !step2Done}
                  onClick={handlePrepareConnect}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {preparingConnect
                      ? 'Preparing Zoho Sign-In...'
                      : !step1Done
                      ? 'Complete Step 1 (Account ID) First'
                      : !step2Done
                      ? 'Complete Step 2 (Client ID & Secret) First'
                      : 'Save Keys & Connect Zoho India →'}
                  </span>
                </button>
              ) : (
                <div className="space-y-2.5 bg-slate-950 border border-emerald-500/40 rounded-lg p-3">
                  <div className="text-[11px] text-emerald-300 font-medium flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Keys saved! Now click below and press "Accept" in Zoho India:</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={authorizeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setAwaitingApproval(true)}
                      className="flex-1 py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs text-center inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <span>Approve in Zoho (Opens New Tab)</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onVerify()}
                      disabled={verifying}
                      className="py-2.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium"
                    >
                      {verifying ? 'Checking...' : 'I Approved — Check Now'}
                    </button>
                  </div>
                  {awaitingApproval && (
                    <div className="text-[10px] text-slate-400">
                      Waiting for Zoho approval… Once you click Accept in the Zoho tab, this card will automatically turn green.
                    </div>
                  )}
                </div>
              )}

              {/* Optional Paste Redirect URL / Code */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowManualCode((prev) => !prev)}
                  className="text-[11px] text-slate-400 hover:text-emerald-300 underline"
                >
                  {showManualCode
                    ? 'Hide manual code paste'
                    : 'Having trouble with redirect? Paste the Zoho redirect URL or code instead'}
                </button>
                {showManualCode && (
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="text"
                      value={manualInput}
                      onChange={(e) => setManualInput(e.target.value)}
                      placeholder="Paste full redirect URL or 1000.xxxx code"
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={exchangingCode}
                      onClick={handleExchangeCode}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-semibold"
                    >
                      {exchangingCode ? 'Connecting...' : 'Connect'}
                    </button>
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
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
            }`}
          >
            <div className="font-semibold flex items-center justify-between">
              <span>
                {verifyResult.verified ? 'Zoho Payments India Verified ✓' : 'Zoho Connection Notice'}
              </span>
              <span className="text-[10px] font-mono opacity-75">
                {new Date(verifyResult.checkedAt).toLocaleTimeString()}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed">{verifyResult.message}</p>
          </div>
        )}

        {/* Collapsible Advanced Settings (Hidden by Default) */}
        <div className="border-t border-slate-800/80 pt-3">
          <button
            type="button"
            onClick={() => setShowAdvanced((prev) => !prev)}
            className="w-full flex items-center justify-between text-[11px] font-medium text-slate-400 hover:text-slate-200"
          >
            <span>Advanced Settings (Sandbox Mode, Webhooks, Manual Token)</span>
            {showAdvanced ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {showAdvanced && (
            <div className="mt-3 space-y-3 text-xs bg-slate-950 border border-slate-800 rounded-lg p-3.5">
              <div>
                <label className="text-slate-400 block mb-1">Environment Mode</label>
                <select
                  value={draft.environment || 'PRODUCTION'}
                  onChange={(e) => onChangeDraft({ environment: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-100"
                >
                  <option value="PRODUCTION">PRODUCTION (Live India Payments)</option>
                  <option value="SANDBOX">SANDBOX (Test / UAT)</option>
                </select>
              </div>

              <div>
                <label className="text-slate-400 block mb-1">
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
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-100"
                />
              </div>

              <div>
                <label className="text-slate-400 block mb-1">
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
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-100"
                />
              </div>

              <div className="space-y-1.5 text-[11px] bg-slate-900/80 border border-slate-800 rounded p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 shrink-0">Payment Callback URL:</span>
                  <button
                    type="button"
                    onClick={() => copyText('cb', paymentCallbackUrl, 'Payment Callback URL')}
                    className="font-mono text-emerald-400 hover:underline truncate"
                  >
                    {paymentCallbackUrl} (Copy)
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 shrink-0">Webhook URL:</span>
                  <button
                    type="button"
                    onClick={() => copyText('wh', webhookUrl, 'Webhook URL')}
                    className="font-mono text-emerald-400 hover:underline truncate"
                  >
                    {webhookUrl} (Copy)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-500 block mb-1">Currency Restriction</label>
                  <div className="w-full bg-slate-900/70 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-emerald-300">
                    INR (India Domestic Only)
                  </div>
                </div>
                <div>
                  <label className="text-slate-500 block mb-1">Methods</label>
                  <input
                    type="text"
                    value={draft.supportedMethods}
                    onChange={(e) => onChangeDraft({ supportedMethods: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-slate-200"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Save & Test Bar */}
      <div className="pt-3 border-t border-slate-800 flex items-center gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onSave}
          className="flex-1 py-2.5 px-3 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white border border-slate-700 text-xs font-semibold rounded-lg transition-colors"
        >
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
        <button
          type="button"
          disabled={verifying}
          onClick={onVerify}
          className="py-2.5 px-3.5 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-50 text-emerald-300 border border-emerald-500/40 text-xs font-semibold rounded-lg transition-colors"
        >
          {verifying ? 'Testing...' : 'Test Connection'}
        </button>
      </div>
    </div>
  );
};
