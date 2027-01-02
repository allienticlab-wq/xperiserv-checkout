import React, { useCallback, useEffect, useState } from 'react';
import {
  KeyRound,
  Globe,
  ShieldCheck,
  Copy,
  Check,
  RefreshCw,
  ExternalLink,
  Plus,
  Lock,
  AlertCircle,
  CheckCircle2,
  CreditCard,
} from 'lucide-react';

interface MerchantConnectPanelProps {
  customerToken: string;
  onNavigate: (path: string) => void;
}

function formatMoney(amountMinor: number, currency: string): string {
  const val = (amountMinor || 0) / 100;
  return new Intl.NumberFormat(currency === 'USD' ? 'en-US' : 'en-IN', {
    style: 'currency',
    currency: currency === 'USD' ? 'USD' : 'INR',
    maximumFractionDigits: 2,
  }).format(val);
}

export const MerchantConnectPanel: React.FC<MerchantConnectPanelProps> = ({
  customerToken,
  onNavigate,
}) => {
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<any>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // PayU form
  const [payuForm, setPayuForm] = useState({
    environment: 'SANDBOX',
    enabled: false,
    publicKeyOrClientId: '',
    secret: '',
  });
  const [payuBusy, setPayuBusy] = useState(false);

  // Zoho Payments form
  const [zohoForm, setZohoForm] = useState({
    environment: 'SANDBOX',
    enabled: false,
    region: 'IN',
    accountOrOrgId: '',
    publicKeyOrClientId: '',
    secret: '',
    refreshToken: '',
  });
  const [zohoBusy, setZohoBusy] = useState(false);

  // One-time revealed API key
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Branding & Domain
  const [brandForm, setBrandForm] = useState({
    businessName: '',
    brandName: '',
    brandAccentColor: '#059669',
    brandLogoUrl: '',
    merchantLegalName: '',
    merchantGstin: '',
    merchantBillingAddress: '',
    invoicePrefix: 'INV',
    defaultTaxRatePercent: 18,
    webhookUrl: '',
  });
  const [brandBusy, setBrandBusy] = useState(false);
  const [domainInput, setDomainInput] = useState('');
  const [domainBusy, setDomainBusy] = useState(false);
  const [verifyingDns, setVerifyingDns] = useState(false);

  // Quick Hosted Payment Session Form
  const [sessionForm, setSessionForm] = useState({
    amount: '1499',
    currency: 'INR',
    gatewayCode: 'PAYU',
    orderReference: '',
    description: 'Platform Checkout Payment',
    customerName: '',
    customerEmail: '',
    returnUrl: '',
  });
  const [sessionBusy, setSessionBusy] = useState(false);
  const [lastCreatedUrl, setLastCreatedUrl] = useState<string | null>(null);

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/account/merchant/state', {
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load integration workspace');
      setState(data);

      const payu = (data.gateways || []).find((g: any) => g.gatewayCode === 'PAYU');
      if (payu) {
        setPayuForm({
          environment: payu.environment || 'SANDBOX',
          enabled: Boolean(payu.enabled),
          publicKeyOrClientId: payu.publicKeyOrClientId || '',
          secret: '',
        });
      }
      const zoho = (data.gateways || []).find((g: any) => g.gatewayCode === 'ZOHO_PAYMENTS');
      if (zoho) {
        setZohoForm({
          environment: zoho.environment || 'SANDBOX',
          enabled: Boolean(zoho.enabled),
          region: zoho.region || 'IN',
          accountOrOrgId: zoho.accountOrOrgId || '',
          publicKeyOrClientId: zoho.publicKeyOrClientId || '',
          secret: '',
          refreshToken: '',
        });
      }
      if (data.workspace) {
        setBrandForm({
          businessName: data.workspace.businessName || '',
          brandName: data.workspace.brandName || '',
          brandAccentColor: data.workspace.brandAccentColor || '#059669',
          brandLogoUrl: data.workspace.brandLogoUrl || '',
          merchantLegalName: data.workspace.merchantLegalName || '',
          merchantGstin: data.workspace.merchantGstin || '',
          merchantBillingAddress: data.workspace.merchantBillingAddress || '',
          invoicePrefix: data.workspace.invoicePrefix || 'INV',
          defaultTaxRatePercent: Number(data.workspace.defaultTaxRatePercent ?? 18),
          webhookUrl: data.workspace.webhookUrl || '',
        });
        setDomainInput(data.workspace.customDomain || '');
      }
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Could not load merchant settings' });
    } finally {
      setLoading(false);
    }
  }, [customerToken]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const handleSaveGateway = async (code: 'PAYU' | 'ZOHO_PAYMENTS', e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (code === 'PAYU') setPayuBusy(true);
    else setZohoBusy(true);
    try {
      const payload = code === 'PAYU' ? payuForm : zohoForm;
      const res = await fetch(`/api/v1/account/merchant/gateways/${code}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save credentials');
      setNotice({ type: 'ok', text: data.message || 'Credentials saved securely.' });
      await loadState();
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Failed to save gateway credentials' });
    } finally {
      if (code === 'PAYU') setPayuBusy(false);
      else setZohoBusy(false);
    }
  };

  const handleRotateApiKey = async () => {
    setRotatingKey(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/account/merchant/api-key/rotate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate API key');
      setRevealedKey(data.apiKey);
      setNotice({ type: 'ok', text: data.message || 'API key generated.' });
      await loadState();
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Could not generate API key' });
    } finally {
      setRotatingKey(false);
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setBrandBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/account/merchant/branding', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify(brandForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save branding');
      setNotice({ type: 'ok', text: data.message || 'Branding updated.' });
      await loadState();
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Failed to save branding' });
    } finally {
      setBrandBusy(false);
    }
  };

  const handleSaveDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    setDomainBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/account/merchant/domain', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({ customDomain: domainInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save domain');
      setNotice({ type: 'ok', text: data.message || 'Custom domain saved.' });
      await loadState();
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Failed to save custom domain' });
    } finally {
      setDomainBusy(false);
    }
  };

  const handleVerifyDns = async () => {
    setVerifyingDns(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/account/merchant/domain/verify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'DNS check failed');
      setNotice({ type: data.verified ? 'ok' : 'err', text: data.message });
      await loadState();
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Could not verify DNS' });
    } finally {
      setVerifyingDns(false);
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setSessionBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/account/merchant/sessions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          ...sessionForm,
          amount: Number(sessionForm.amount || 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create payment session');
      setLastCreatedUrl(data.checkoutPath);
      setNotice({ type: 'ok', text: 'Hosted checkout session created.' });
      setSessionForm((prev) => ({ ...prev, orderReference: '', customerName: '', customerEmail: '' }));
      await loadState();
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Failed to create session' });
    } finally {
      setSessionBusy(false);
    }
  };

  if (loading && !state) {
    return (
      <div className="surface-card rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
        Loading your checkout integration workspace...
      </div>
    );
  }

  const ws = state?.workspace;
  const payuMeta = (state?.gateways || []).find((g: any) => g.gatewayCode === 'PAYU');
  const zohoMeta = (state?.gateways || []).find((g: any) => g.gatewayCode === 'ZOHO_PAYMENTS');
  const sessions: any[] = state?.sessions || [];

  const apiSnippet = `curl -X POST ${window.location.origin}/api/v1/merchant/checkout/sessions \\
  -H "Authorization: Bearer ${revealedKey || 'ak_live_YOUR_KEY'}" \\
  -H "Content-Type: application/json" \\
  -d '{"amount": 1999, "currency": "INR", "gatewayCode": "PAYU", "customerName": "Amit", "customerEmail": "amit@buyer.com"}'`;

  return (
    <div className="space-y-8">
      {notice && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'border-blue-200 bg-blue-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-blue-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            )}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="font-semibold hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 1. Own Payment Gateway API Keys (PayU & Zoho Payments) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Your payment gateway keys
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Credentials are encrypted server-side and never shown in plain text after saving.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-blue-600" />
            Encrypted Vault
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* PayU India Card */}
          <form
            onSubmit={(e) => handleSaveGateway('PAYU', e)}
            className="surface-card rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">PayU India</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {payuMeta?.enabled ? 'Connected & active' : 'Not enabled yet'}
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={payuForm.enabled}
                  onChange={(e) => setPayuForm({ ...payuForm, enabled: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-emerald-500"
                />
                Enabled
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Environment</label>
                <select
                  value={payuForm.environment}
                  onChange={(e) => setPayuForm({ ...payuForm, environment: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-slate-900 dark:text-slate-100"
                >
                  <option value="SANDBOX">Sandbox</option>
                  <option value="PRODUCTION">Production (Live)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Merchant Key</label>
                <input
                  type="text"
                  value={payuForm.publicKeyOrClientId}
                  onChange={(e) =>
                    setPayuForm({ ...payuForm, publicKeyOrClientId: e.target.value })
                  }
                  placeholder="gtKFFx"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">
                Merchant Salt {payuMeta?.hasSecret ? `(Saved: ${payuMeta.secretMask})` : ''}
              </label>
              <input
                type="password"
                value={payuForm.secret}
                onChange={(e) => setPayuForm({ ...payuForm, secret: e.target.value })}
                placeholder={payuMeta?.hasSecret ? 'Leave blank to keep saved salt' : 'Enter PayU salt'}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={payuBusy}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
            >
              {payuBusy ? 'Saving...' : 'Save PayU Credentials'}
            </button>
          </form>

          {/* Zoho Payments Card */}
          <form
            onSubmit={(e) => handleSaveGateway('ZOHO_PAYMENTS', e)}
            className="surface-card rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Zoho Payments
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {zohoMeta?.enabled ? 'Connected & active' : 'Not enabled yet'}
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={zohoForm.enabled}
                  onChange={(e) => setZohoForm({ ...zohoForm, enabled: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-emerald-500"
                />
                Enabled
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Environment</label>
                <select
                  value={zohoForm.environment}
                  onChange={(e) => setZohoForm({ ...zohoForm, environment: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-slate-900 dark:text-slate-100"
                >
                  <option value="SANDBOX">Sandbox</option>
                  <option value="PRODUCTION">Live</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Region</label>
                <select
                  value={zohoForm.region}
                  onChange={(e) => setZohoForm({ ...zohoForm, region: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-slate-900 dark:text-slate-100"
                >
                  <option value="IN">IN</option>
                  <option value="US">US</option>
                  <option value="EU">EU</option>
                  <option value="AU">AU</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Account ID</label>
                <input
                  type="text"
                  value={zohoForm.accountOrOrgId}
                  onChange={(e) => setZohoForm({ ...zohoForm, accountOrOrgId: e.target.value })}
                  placeholder="600123456"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">OAuth Client ID</label>
                <input
                  type="text"
                  value={zohoForm.publicKeyOrClientId}
                  onChange={(e) =>
                    setZohoForm({ ...zohoForm, publicKeyOrClientId: e.target.value })
                  }
                  placeholder="1000.XXXX"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">
                  Client Secret {zohoMeta?.hasSecret ? `(${zohoMeta.secretMask})` : ''}
                </label>
                <input
                  type="password"
                  value={zohoForm.secret}
                  onChange={(e) => setZohoForm({ ...zohoForm, secret: e.target.value })}
                  placeholder={zohoMeta?.hasSecret ? 'Keep saved secret' : 'Enter client secret'}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">
                OAuth Refresh Token {zohoMeta?.hasRefreshToken ? `(${zohoMeta.refreshTokenMask})` : '(optional)'}
              </label>
              <input
                type="password"
                value={zohoForm.refreshToken}
                onChange={(e) => setZohoForm({ ...zohoForm, refreshToken: e.target.value })}
                placeholder={zohoMeta?.hasRefreshToken ? 'Keep saved token' : '1000.refresh...'}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={zohoBusy}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
            >
              {zohoBusy ? 'Saving...' : 'Save Zoho Credentials'}
            </button>
          </form>
        </div>
      </section>

      {/* 2. Platform Integration API Key */}
      <section className="surface-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-600" />
              Platform integration API key
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Use this key from your server to create hosted INR / USD checkout sessions for your buyers.
            </p>
          </div>
          <button
            type="button"
            disabled={rotatingKey}
            onClick={handleRotateApiKey}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${rotatingKey ? 'animate-spin' : ''}`} />
            <span>{ws?.hasApiKey ? 'Rotate API Key' : 'Generate API Key'}</span>
          </button>
        </div>

        {revealedKey && (
          <div className="rounded-xl border border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-950/40 p-4 space-y-2">
            <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
              Copy your new API key now — it is hashed and won’t be shown again
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800/70 font-mono text-xs text-slate-900 dark:text-slate-100 break-all">
                {revealedKey}
              </code>
              <button
                type="button"
                onClick={() => copyText('apikey', revealedKey)}
                className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
              >
                {copiedId === 'apikey' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'apikey' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        )}

        {ws?.hasApiKey && !revealedKey && (
          <div className="text-xs font-mono text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5">
            Active key: <span className="font-semibold text-slate-900 dark:text-slate-100">{ws.apiKeyMask}</span>
          </div>
        )}

        <div className="rounded-xl overflow-hidden bg-slate-950 text-slate-100 border border-slate-200 dark:border-slate-700">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 text-[11px] font-mono text-slate-400">
            <span>Quick integration example</span>
            <button
              type="button"
              onClick={() => copyText('snippet', apiSnippet)}
              className="text-slate-200 hover:text-blue-300 inline-flex items-center gap-1"
            >
              {copiedId === 'snippet' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copiedId === 'snippet' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="p-4 text-[11px] font-mono overflow-x-auto text-blue-200/95 leading-relaxed">
            <code>{apiSnippet}</code>
          </pre>
        </div>
      </section>

      {/* 3. Auto-Generated Checkout Subdomain & White-Label Custom Domain */}
      {ws?.checkoutHost && (
        <section className="surface-card rounded-2xl p-6 space-y-4 border border-blue-200/80 dark:border-blue-800/70 bg-blue-50/40 dark:bg-blue-950/25">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                <Globe className="w-3.5 h-3.5" />
                Auto-Generated Checkout Subdomain
              </div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {ws.checkoutHost}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
                Every workspace automatically receives a dedicated subdomain under <span className="font-mono text-slate-800 dark:text-slate-200">{ws.platformCheckoutDomain || 'checkout.allienticlab.in'}</span>. Share private checkout pages (<span className="font-mono">/p/:slug</span>), hosted sessions (<span className="font-mono">/merchant-pay/:token</span>), and order tracking (<span className="font-mono">/track/:code</span>) on this subdomain.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => copyText('subdomain', ws.checkoutUrl)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {copiedId === 'subdomain' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'subdomain' ? 'Copied' : 'Copy URL'}</span>
              </button>
              <a
                href={ws.checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white"
              >
                <span>Open</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
          <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <span>
              Example product checkout: <code className="font-mono text-slate-900 dark:text-slate-100">{ws.checkoutUrl}/p/your-product</code>
            </span>
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Auto-provisioned · SSL via wildcard DNS</span>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="surface-card rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-600" />
              White-label custom domain
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Optional: serve checkout pages directly on your own domain (e.g. pay.yourbrand.com).
            </p>
          </div>

          {!ws?.whiteLabelEligible ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-3 text-xs text-slate-600 dark:text-slate-400">
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-blue-600" />
                Included on Growth &amp; Enterprise plans
              </div>
              <p>{ws?.whiteLabelReason}</p>
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold"
              >
                Compare Plans
              </button>
            </div>
          ) : (
            <form onSubmit={handleSaveDomain} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Custom Hostname</label>
                <input
                  type="text"
                  value={domainInput}
                  onChange={(e) => setDomainInput(e.target.value)}
                  placeholder="pay.yourbrand.com"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2.5 font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              {ws.customDomain && (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Verification Status</span>
                    <span
                      className={`font-semibold ${
                        ws.domainStatus === 'Verified' ? 'text-blue-700' : 'text-amber-700'
                      }`}
                    >
                      {ws.domainStatus}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                    <div>
                      Add TXT record at <span className="font-mono text-slate-800 dark:text-slate-200">_allientic-verify.{ws.customDomain}</span>:
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-slate-900 dark:text-slate-100 break-all">
                        {ws.domainVerificationToken}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyText('dns', ws.domainVerificationToken)}
                        className="px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 shrink-0"
                      >
                        {copiedId === 'dns' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={domainBusy}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-semibold"
                >
                  {domainBusy ? 'Saving...' : 'Save Domain'}
                </button>
                {ws.customDomain && (
                  <button
                    type="button"
                    disabled={verifyingDns}
                    onClick={handleVerifyDns}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold"
                  >
                    {verifyingDns ? 'Checking DNS...' : 'Verify DNS'}
                  </button>
                )}
              </div>
            </form>
          )}
        </div>

        {/* Brand Customization */}
        <form onSubmit={handleSaveBranding} className="surface-card rounded-2xl p-6 space-y-4 text-xs">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Checkout brand &amp; webhooks
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Customize how buyers see your hosted payment page.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Display Brand Name</label>
              <input
                type="text"
                value={brandForm.brandName}
                onChange={(e) => setBrandForm({ ...brandForm, brandName: e.target.value })}
                placeholder="Kaveri Studio"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25"
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Accent Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={brandForm.brandAccentColor}
                  onChange={(e) =>
                    setBrandForm({ ...brandForm, brandAccentColor: e.target.value })
                  }
                  className="h-9 w-11 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                />
                <input
                  type="text"
                  value={brandForm.brandAccentColor}
                  onChange={(e) =>
                    setBrandForm({ ...brandForm, brandAccentColor: e.target.value })
                  }
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Logo URL (https://)</label>
            <input
              type="url"
              value={brandForm.brandLogoUrl}
              onChange={(e) => setBrandForm({ ...brandForm, brandLogoUrl: e.target.value })}
              placeholder="https://yourbrand.com/logo.png"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Webhook URL (optional)</label>
            <input
              type="url"
              value={brandForm.webhookUrl}
              onChange={(e) => setBrandForm({ ...brandForm, webhookUrl: e.target.value })}
              placeholder="https://yourbrand.com/api/payment-webhook"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="border-t border-slate-200 dark:border-slate-700 pt-4 space-y-3">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Seller GST Invoice Details
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Shown on GST Tax Invoices issued to your buyers from the Orders tab.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Legal Entity Name</label>
                <input
                  type="text"
                  value={brandForm.merchantLegalName}
                  onChange={(e) =>
                    setBrandForm({ ...brandForm, merchantLegalName: e.target.value })
                  }
                  placeholder="Kaveri Commerce Pvt. Ltd."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Seller GSTIN (15 chars)</label>
                <input
                  type="text"
                  maxLength={15}
                  value={brandForm.merchantGstin}
                  onChange={(e) =>
                    setBrandForm({ ...brandForm, merchantGstin: e.target.value.toUpperCase() })
                  }
                  placeholder="27ABCDE1234F1Z5"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 font-mono uppercase text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Seller Billing Address</label>
              <textarea
                rows={2}
                value={brandForm.merchantBillingAddress}
                onChange={(e) =>
                  setBrandForm({ ...brandForm, merchantBillingAddress: e.target.value })
                }
                placeholder="Street, City, State, PIN"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Invoice Prefix</label>
                <input
                  type="text"
                  maxLength={12}
                  value={brandForm.invoicePrefix}
                  onChange={(e) =>
                    setBrandForm({ ...brandForm, invoicePrefix: e.target.value.toUpperCase() })
                  }
                  placeholder="INV"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 font-mono uppercase text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Default GST Rate (%)</label>
                <select
                  value={brandForm.defaultTaxRatePercent}
                  onChange={(e) =>
                    setBrandForm({ ...brandForm, defaultTaxRatePercent: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                >
                  <option value={0}>0% (Exempt)</option>
                  <option value={5}>5%</option>
                  <option value={12}>12%</option>
                  <option value={18}>18%</option>
                  <option value={28}>28%</option>
                </select>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={brandBusy}
            className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-semibold"
          >
            {brandBusy ? 'Saving...' : 'Save Branding & GST Settings'}
          </button>
        </form>
      </div>

      {/* 4. Create Quick Hosted Payment Session (INR / USD) */}
      <form onSubmit={handleCreateSession} className="surface-card rounded-2xl p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-blue-600" />
            Create hosted payment link
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Generate a live buyer checkout page in INR or USD using your saved brand and gateways.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div>
            <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Amount</label>
            <input
              type="number"
              min={1}
              step="0.01"
              required
              value={sessionForm.amount}
              onChange={(e) => setSessionForm({ ...sessionForm, amount: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Currency</label>
            <select
              value={sessionForm.currency}
              onChange={(e) => setSessionForm({ ...sessionForm, currency: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
            >
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Gateway</label>
            <select
              value={sessionForm.gatewayCode}
              onChange={(e) => setSessionForm({ ...sessionForm, gatewayCode: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-slate-900 dark:text-slate-100"
            >
              <option value="PAYU">PayU India</option>
              <option value="ZOHO_PAYMENTS">Zoho Payments</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Customer Name</label>
            <input
              type="text"
              required
              value={sessionForm.customerName}
              onChange={(e) => setSessionForm({ ...sessionForm, customerName: e.target.value })}
              placeholder="Buyer name"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 font-medium mb-1">Customer Email</label>
            <input
              type="email"
              required
              value={sessionForm.customerEmail}
              onChange={(e) => setSessionForm({ ...sessionForm, customerEmail: e.target.value })}
              placeholder="buyer@email.com"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={sessionBusy}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{sessionBusy ? 'Creating...' : 'Create Checkout Link'}</span>
          </button>

          {lastCreatedUrl && (
            <button
              type="button"
              onClick={() => onNavigate(lastCreatedUrl)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-xs font-semibold"
            >
              <span>Open New Checkout Page</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </form>

      {/* 5. Recent Merchant Checkout Sessions */}
      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Recent checkout sessions ({sessions.length})
          </h2>
          <button
            type="button"
            onClick={loadState}
            className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 inline-flex items-center gap-1"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {sessions.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No sessions created yet. Use the form above or your API key to generate a buyer payment page.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Order Ref</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Gateway</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/45">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {s.orderReference}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                      <div>{s.customerName}</div>
                      <div className="text-[11px] text-slate-400">{s.customerEmail}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {formatMoney(s.amountMinor, s.currency)}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">{s.gatewayCode}</td>
                    <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-200">{s.status}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/merchant-pay/${s.sessionToken}`)}
                        className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-medium"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
