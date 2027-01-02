import React, { useCallback, useEffect, useState } from 'react';
import { runThemeViewTransition } from '../lib/themeTransition.ts';
import {
  Mail,
  ShieldCheck,
  RefreshCw,
  LogOut,
  FileText,
  ArrowUpRight,
  PauseCircle,
  PlayCircle,
  XCircle,
  CheckCircle2,
  Clock,
  Wrench,
  CreditCard,
  Layers,
  X,
  ArrowRight,
  AlertCircle,
  KeyRound,
  QrCode,
  Users,
  Moon,
  Sun,
  Lock,
  UserPlus,
  LayoutDashboard,
  Package,
  Link2,
  ShoppingBag,
  Truck,
  Receipt,
  BarChart3,
  Settings,
  Tag,
  ShoppingCart,
} from 'lucide-react';
import { InvoicePreviewModal } from './AdminModals.tsx';
import { MerchantConnectPanel } from './MerchantConnectPanel.tsx';
import { MerchantPaymentPagesPanel } from './MerchantPaymentPagesPanel.tsx';
import { MerchantTeamWebhooksPanel } from './MerchantTeamWebhooksPanel.tsx';
import { MerchantProductsPanel } from './MerchantProductsPanel.tsx';
import { MerchantOrdersPanel } from './MerchantOrdersPanel.tsx';
import { MerchantCouponsPanel } from './MerchantCouponsPanel.tsx';
import { MerchantAbandonedCheckoutsPanel } from './MerchantAbandonedCheckoutsPanel.tsx';
import {
  MerchantAnalyticsPanel,
  MerchantCustomersPanel,
  MerchantTransactionsPanel,
  SubscriptionGateBanner,
  WorkspaceEntitlements,
} from './MerchantInsightsPanels.tsx';
import { COMPANY_LEGAL_NAME } from '../data/xperiservPolicies.ts';

interface CustomerAccountPortalProps {
  formatINR: (paise: number) => string;
  onNavigate: (path: string) => void;
  onSwitchSession: (sessionToken: string) => void;
}

const SERVICE_STAGES = ['Queued', 'Provisioning', 'Active', 'Completed'];

function getServiceProgressIndex(status: string): number {
  if (status === 'Paused') return 1;
  const idx = SERVICE_STAGES.indexOf(status);
  return idx >= 0 ? idx : 0;
}

function safeHref(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export const CustomerAccountPortal: React.FC<CustomerAccountPortalProps> = ({
  formatINR,
  onNavigate,
  onSwitchSession,
}) => {
  // Auth token kept strictly in memory; persisted across refresh via HttpOnly DB-backed cookie
  const [customerToken, setCustomerToken] = useState<string | null>(null);
  const [restoringSession, setRestoringSession] = useState<boolean>(true);
  const [authMode, setAuthMode] = useState<'signup' | 'password' | 'otp'>('signup');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [companyInput, setCompanyInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [entitlements, setEntitlements] = useState<WorkspaceEntitlements | null>(null);
  const [activeTab, setActiveTab] = useState<
    | 'dashboard'
    | 'products'
    | 'pages'
    | 'payment_links'
    | 'coupons'
    | 'abandoned'
    | 'orders'
    | 'tracking'
    | 'customers'
    | 'transactions'
    | 'analytics'
    | 'subscriptions'
    | 'connect'
    | 'team'
    | 'services'
    | 'billing'
  >('dashboard');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('allientic_portal_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const toggleDarkMode = (event?: React.MouseEvent<HTMLElement>) => {
    runThemeViewTransition(event, () => {
      setDarkMode((prev) => {
        const next = !prev;
        try {
          window.localStorage.setItem('allientic_portal_theme', next ? 'dark' : 'light');
        } catch {
          // ignore storage errors
        }
        return next;
      });
    });
  };

  // Action modals (zero window.confirm)
  const [actionModal, setActionModal] = useState<{
    sub: any;
    action: 'UPGRADE' | 'DOWNGRADE' | 'PAUSE' | 'RESUME' | 'CANCEL';
  } | null>(null);
  const [targetPlanId, setTargetPlanId] = useState<number | ''>('');
  const [targetCycle, setTargetCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [actionReason, setActionReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const [invoiceOrder, setInvoiceOrder] = useState<any>(null);

  const buildAuthHeaders = useCallback((token?: string | null, extra?: Record<string, string>) => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'fetch',
      ...(extra || {}),
    };
    if (token && token !== 'cookie_session') {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }, []);

  const loadEntitlements = useCallback(async (token: string) => {
    try {
      const res = await fetch('/api/v1/account/merchant/entitlements', {
        credentials: 'same-origin',
        headers: buildAuthHeaders(token),
      });
      if (res.ok) {
        const data = await res.json();
        setEntitlements(data.entitlements || null);
      }
    } catch {
      // non-blocking
    }
  }, [buildAuthHeaders]);

  const loadOverview = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const [res] = await Promise.all([
        fetch('/api/v1/account/overview', {
          credentials: 'same-origin',
          headers: buildAuthHeaders(token),
        }),
        loadEntitlements(token),
      ]);
      if (res.status === 401) {
        setCustomerToken(null);
        setOverview(null);
        setEntitlements(null);
        setOtpSent(false);
        setAuthError('Your session expired. Please verify your email again.');
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load account details');
      setOverview(data);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Unable to load account details' });
    } finally {
      setLoading(false);
    }
  }, [buildAuthHeaders, loadEntitlements]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/account/auth/session', {
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'fetch' },
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json();
        return data?.authenticated ? data : null;
      })
      .then((data) => {
        if (cancelled || !data) return;
        setCustomerToken('cookie_session');
        if (data.email) setEmailInput(String(data.email));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRestoringSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (customerToken) {
      loadOverview(customerToken);
    }
  }, [customerToken, loadOverview]);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    setAuthMessage(null);
    try {
      const res = await fetch('/api/v1/account/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Could not send sign-in code.');
      } else {
        setOtpSent(true);
        setAuthMessage(data.message || 'Verification code sent to your email.');
      }
    } catch {
      setAuthError('Network error sending verification code.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/v1/account/auth/verify-otp', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
        body: JSON.stringify({ email: emailInput.trim(), otp: otpInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Invalid verification code.');
      } else {
        setCustomerToken(data.sessionToken);
        setOtpInput('');
        setAuthMessage(null);
      }
    } catch {
      setAuthError('Network error verifying code.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleMerchantSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    setAuthMessage(null);
    try {
      const res = await fetch('/api/v1/account/auth/signup', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
        body: JSON.stringify({
          name: nameInput.trim(),
          companyName: companyInput.trim() || undefined,
          email: emailInput.trim(),
          password: passwordInput,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Could not create account.');
      } else {
        setCustomerToken(data.sessionToken);
        setPasswordInput('');
        setFeedback({
          type: data.welcomeEmail?.sent ? 'ok' : 'err',
          text:
            data.welcomeEmail?.sent
              ? `Account created! A welcome email was sent to ${data.email} via ${data.welcomeEmail.via === 'BREVO_API' ? 'Brevo API' : data.welcomeEmail.via || 'Brevo API'}.`
              : data.welcomeEmail?.message ||
                'Account created! Configure Brevo email settings in /admin to deliver welcome emails.',
        });
      }
    } catch {
      setAuthError('Network error creating account.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleMerchantPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    setAuthMessage(null);
    try {
      const res = await fetch('/api/v1/account/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
        body: JSON.stringify({
          email: emailInput.trim(),
          password: passwordInput,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Invalid email or password.');
      } else {
        setCustomerToken(data.sessionToken);
        setPasswordInput('');
        setAuthMessage(null);
      }
    } catch {
      setAuthError('Network error signing in.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await fetch('/api/v1/account/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildAuthHeaders(customerToken),
      });
    } catch {
      // ignore network error
    }
    setCustomerToken(null);
    setOverview(null);
    setOtpSent(false);
    setOtpInput('');
    setFeedback(null);
  };

  const handleSubmitAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionModal || !customerToken) return;
    setActionBusy(true);
    setFeedback(null);
    const isPlanChange = actionModal.action === 'UPGRADE' || actionModal.action === 'DOWNGRADE';
    const selectedPlan = isPlanChange
      ? availablePlans.find((p) => Number(p.id) === Number(targetPlanId))
      : null;
    const selectedBasePaise = selectedPlan
      ? targetCycle === 'YEARLY'
        ? Number(selectedPlan.yearlyPricePaise || 0)
        : Number(selectedPlan.monthlyPricePaise || 0)
      : 0;
    const effectiveAction = isPlanChange
      ? selectedBasePaise > Number(actionModal.sub.amountPaise || 0)
        ? 'UPGRADE'
        : 'DOWNGRADE'
      : actionModal.action;

    try {
      const res = await fetch(`/api/v1/account/subscriptions/${actionModal.sub.id}/action`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildAuthHeaders(customerToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: effectiveAction,
          targetPlanId: isPlanChange ? Number(targetPlanId) : undefined,
          billingCycle: targetCycle,
          reason: actionReason.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Could not update subscription.' });
      } else if (effectiveAction === 'UPGRADE' && data.checkoutSession?.sessionToken) {
        setActionModal(null);
        onSwitchSession(data.checkoutSession.sessionToken);
        onNavigate(`/checkout/${data.checkoutSession.sessionToken}`);
      } else {
        setFeedback({ type: 'ok', text: data.message || 'Subscription updated.' });
        setActionModal(null);
        setActionReason('');
        await loadOverview(customerToken);
      }
    } catch {
      setFeedback({ type: 'err', text: 'Network error submitting request.' });
    } finally {
      setActionBusy(false);
    }
  };

  if (restoringSession && !customerToken) {
    return (
      <div className="max-w-lg mx-auto py-16 flex flex-col items-center gap-3 text-slate-600">
        <div className="w-7 h-7 rounded-full border-2 border-slate-300 border-t-blue-600 animate-spin" />
        <p className="text-xs font-medium">Restoring your merchant session…</p>
      </div>
    );
  }

  // Unauthenticated: Clean Light Futuristic Email OTP Sign-In
  if (!customerToken) {
    return (
      <div className="max-w-lg mx-auto py-8 lg:py-14 space-y-6 animate-fade-up">
        <div className="relative rounded-3xl overflow-hidden border border-slate-200/90 bg-white shadow-[0_24px_56px_-28px_rgba(15,23,42,0.18)] p-8 md:p-10 space-y-6">
          <div className="space-y-2 text-center">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 mx-auto">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <p className="text-xs font-semibold text-emerald-700 tracking-wide">
              {COMPANY_LEGAL_NAME}
            </p>
            <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
              {authMode === 'signup' ? 'Create Merchant Admin Account' : 'Merchant Admin Sign In'}
            </h1>
            <p className="text-[13px] text-slate-500 leading-relaxed">
              {authMode === 'signup'
                ? 'Sign up to get instant merchant login access and receive a welcome email.'
                : authMode === 'password'
                ? 'Sign in with your email and password to manage payment pages, API keys, and billing.'
                : 'Sign in with a one-time email code to manage active SaaS plans, track service delivery, and download GST invoices.'}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/80 text-xs font-medium">
            {[
              { id: 'signup' as const, label: 'Sign Up' },
              { id: 'password' as const, label: 'Password' },
              { id: 'otp' as const, label: 'Email OTP' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setAuthMode(m.id);
                  setAuthError(null);
                  setAuthMessage(null);
                  setOtpSent(false);
                }}
                className={`py-2 rounded-lg transition-colors ${
                  authMode === m.id
                    ? 'bg-white text-slate-900 shadow-sm font-semibold'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {authError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {authMessage && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authMessage}</span>
            </div>
          )}

          {authMode === 'signup' ? (
            <form onSubmit={handleMerchantSignup} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  autoComplete="name"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Priya Nair"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 focus:border-blue-600 focus:bg-white transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Company / Business Name (optional)
                </label>
                <input
                  type="text"
                  autoComplete="organization"
                  value={companyInput}
                  onChange={(e) => setCompanyInput(e.target.value)}
                  placeholder="Kaveri Digital Pvt Ltd"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 focus:border-blue-600 focus:bg-white transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Work Email *</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 focus:border-blue-600 focus:bg-white transition-colors"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Create Password (min 8 characters) *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Create a strong password"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 focus:border-blue-600 focus:bg-white transition-colors"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-[0_8px_18px_-8px_rgba(37,99,235,0.55)]"
              >
                <UserPlus className="w-4 h-4" />
                <span>{authBusy ? 'Creating account...' : 'Create Account & Send Welcome Email'}</span>
              </button>
            </form>
          ) : authMode === 'password' ? (
            <form onSubmit={handleMerchantPasswordLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Email Address</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 focus:border-blue-600 focus:bg-white transition-colors"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 focus:border-blue-600 focus:bg-white transition-colors"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-[0_8px_18px_-8px_rgba(37,99,235,0.55)]"
              >
                <span>{authBusy ? 'Signing in...' : 'Sign In'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : !otpSent ? (
            <form onSubmit={handleSendOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Billing / Subscription Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 focus:border-blue-600 focus:bg-white transition-colors"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-[0_8px_18px_-8px_rgba(37,99,235,0.55)]"
              >
                <span>{authBusy ? 'Sending code...' : 'Send Sign-In Code'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    6-Digit Verification Code
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtpInput('');
                      setAuthError(null);
                    }}
                    className="text-xs font-medium text-blue-600 hover:underline"
                  >
                    Change email
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50/70 font-mono text-center text-xl tracking-[0.3em] text-slate-900 focus:border-blue-600 focus:bg-white"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy || otpInput.length !== 6}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
              >
                {authBusy ? 'Verifying...' : 'Verify & Open Portal'}
              </button>
              <button
                type="button"
                disabled={authBusy}
                onClick={handleSendOtp}
                className="w-full py-2 text-xs font-medium text-slate-500 hover:text-blue-600 transition-colors"
              >
                Resend verification code
              </button>
            </form>
          )}

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
              className="hover:text-emerald-700 transition-colors"
            >
              ← View Pricing Plans
            </a>
            <a
              href="/track-order"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/track-order');
              }}
              className="hover:text-emerald-700 transition-colors"
            >
              Track Single Order
            </a>
          </div>
        </div>
      </div>
    );
  }

  const subscriptions: any[] = overview?.subscriptions || [];
  const services: any[] = overview?.services || [];
  const myOrders: any[] = overview?.orders || [];
  const myPayments: any[] = overview?.payments || [];
  const availablePlans: any[] = overview?.availablePlans || [];
  const activeSubsCount = subscriptions.filter((s) => s.status === 'Active').length;
  const activeServicesCount = services.filter(
    (s) => s.status === 'Active' || s.status === 'Completed'
  ).length;

  return (
    <div
      className={`space-y-8 animate-fade-up rounded-3xl transition-colors ${
        darkMode ? 'dark bg-slate-950 text-slate-100 p-6 md:p-8 border border-slate-800' : ''
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-blue-600 dark:text-blue-400 tracking-wide">
            Allientic Checkout · {COMPANY_LEGAL_NAME}
          </p>
          <h1 className="font-display text-2xl md:text-3xl font-semibold text-slate-900 dark:text-slate-100 tracking-tight">
            Merchant Console &amp; Account
          </h1>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Signed in as {overview?.email || emailInput}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label="Toggle dark mode"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
            <span>{darkMode ? 'Light' : 'Dark'}</span>
          </button>
          <button
            type="button"
            onClick={() => customerToken && loadOverview(customerToken)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:text-rose-700 hover:border-rose-200"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Compact KPI Row (with loading skeleton) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {loading && !overview ? (
          [0, 1, 2, 3].map((idx) => (
            <div key={idx} className="surface-card rounded-2xl p-5 space-y-2.5 animate-pulse">
              <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-7 w-16 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ))
        ) : (
          <>
            <div className="surface-card rounded-2xl p-5 space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Active Plans
              </div>
              <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {activeSubsCount}
              </div>
            </div>
            <div className="surface-card rounded-2xl p-5 space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total Subscriptions
              </div>
              <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {subscriptions.length}
              </div>
            </div>
            <div className="surface-card rounded-2xl p-5 space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Services Live
              </div>
              <div className="font-display text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                {activeServicesCount} / {services.length}
              </div>
            </div>
            <div className="surface-card rounded-2xl p-5 space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Invoices &amp; Orders
              </div>
              <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {myOrders.length}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Subscription Alert Banner when inactive or expired */}
      {entitlements && !entitlements.hasActiveSubscription && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 px-5 py-3.5 text-xs">
          <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              {entitlements.reason === 'EXPIRED'
                ? 'Your subscription has expired. Paid workspace features are restricted until renewed.'
                : 'No active subscription yet. Choose a plan to enable Products, Private Checkout, Orders, Tracking, and Analytics.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-700"
          >
            <span>{entitlements.reason === 'EXPIRED' ? 'Renew Plan' : 'Choose Plan'}</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Dedicated 11-Section Subscriber SaaS Workspace Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6 items-start">
        <aside className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 lg:sticky lg:top-20">
          <div className="px-3 pb-2.5 pt-1 border-b border-slate-100 dark:border-slate-800 mb-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Current Plan
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                {entitlements?.subscription?.planName || 'No Active Plan'}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  entitlements?.hasActiveSubscription
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {entitlements?.hasActiveSubscription ? 'Active' : 'Locked'}
              </span>
            </div>
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {[
              { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, locked: false },
              { id: 'products', label: 'Products', icon: Package, locked: Boolean(entitlements && !entitlements.features.products) },
              { id: 'pages', label: 'Create Checkout', icon: QrCode, locked: Boolean(entitlements && !entitlements.features.custom_checkout) },
              { id: 'payment_links', label: 'Payment Links', icon: Link2, locked: Boolean(entitlements && !entitlements.features.custom_checkout) },
              { id: 'coupons', label: 'Coupons', icon: Tag, locked: Boolean(entitlements && !entitlements.features.custom_checkout) },
              { id: 'abandoned', label: 'Abandoned Checkouts', icon: ShoppingCart, locked: Boolean(entitlements && !entitlements.features.custom_checkout) },
              { id: 'orders', label: 'Orders', icon: ShoppingBag, locked: Boolean(entitlements && !entitlements.features.orders) },
              { id: 'tracking', label: 'Order Tracking', icon: Truck, locked: Boolean(entitlements && !entitlements.features.order_tracking) },
              { id: 'customers', label: 'Customers', icon: Users, locked: Boolean(entitlements && !entitlements.hasActiveSubscription) },
              { id: 'transactions', label: 'Transactions', icon: Receipt, locked: false },
              { id: 'analytics', label: 'Analytics', icon: BarChart3, locked: Boolean(entitlements && !entitlements.features.analytics) },
              { id: 'subscriptions', label: 'Subscription & Billing', icon: CreditCard, locked: false },
              { id: 'connect', label: 'Settings', icon: Settings, locked: false },
            ].map((item) => {
              const Icon = item.icon;
              const active =
                activeTab === item.id ||
                (item.id === 'subscriptions' && (activeTab === 'billing' || activeTab === 'services')) ||
                (item.id === 'connect' && activeTab === 'team');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id as any)}
                  className={`flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium whitespace-nowrap transition-colors text-left ${
                    active
                      ? 'bg-blue-600 text-white font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.locked && (
                    <Lock className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-blue-100' : 'text-slate-400'}`} />
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="min-w-0 space-y-6">
          {/* Sub-tabs for Subscription & Billing and Settings */}
          {(activeTab === 'subscriptions' || activeTab === 'services' || activeTab === 'billing') && (
            <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
              {[
                { id: 'subscriptions', label: `Subscriptions (${subscriptions.length})`, icon: Layers },
                { id: 'services', label: `Service Delivery (${services.length})`, icon: Wrench },
                { id: 'billing', label: `Invoices & Payments (${myOrders.length})`, icon: CreditCard },
              ].map((subTab) => {
                const Icon = subTab.icon;
                const active = activeTab === subTab.id;
                return (
                  <button
                    key={subTab.id}
                    type="button"
                    onClick={() => setActiveTab(subTab.id as any)}
                    className={`px-3.5 py-2.5 text-xs font-medium whitespace-nowrap flex items-center gap-1.5 border-b-2 transition-colors ${
                      active
                        ? 'border-blue-600 text-slate-900 dark:text-white font-semibold'
                        : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{subTab.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {(activeTab === 'connect' || activeTab === 'team') && (
            <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
              {[
                { id: 'connect', label: 'API Keys, Gateways & Domain', icon: KeyRound },
                { id: 'team', label: 'Team & Webhooks', icon: Users },
              ].map((subTab) => {
                const Icon = subTab.icon;
                const active = activeTab === subTab.id;
                return (
                  <button
                    key={subTab.id}
                    type="button"
                    onClick={() => setActiveTab(subTab.id as any)}
                    className={`px-3.5 py-2.5 text-xs font-medium whitespace-nowrap flex items-center gap-1.5 border-b-2 transition-colors ${
                      active
                        ? 'border-blue-600 text-slate-900 dark:text-white font-semibold'
                        : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{subTab.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* TAB: Dashboard Overview */}
          {activeTab === 'dashboard' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: 'My Products', value: entitlements?.usage.productsCount ?? 0, tab: 'products' },
                  { label: 'Payment Links', value: entitlements?.usage.pagesCount ?? 0, tab: 'payment_links' },
                  { label: 'Orders', value: entitlements?.usage.ordersCount ?? 0, tab: 'orders' },
                  { label: 'Customers', value: entitlements?.usage.customersCount ?? 0, tab: 'customers' },
                ].map((card) => (
                  <button
                    key={card.label}
                    type="button"
                    onClick={() => setActiveTab(card.tab as any)}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 text-left hover:border-blue-400 transition-colors"
                  >
                    <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                      {card.label}
                    </div>
                    <div className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {card.value}
                    </div>
                  </button>
                ))}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Quick Actions</h3>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    {[
                      { label: 'Add Product', tab: 'products', icon: Package },
                      { label: 'Create Checkout', tab: 'pages', icon: QrCode },
                      { label: 'Manage Orders', tab: 'orders', icon: ShoppingBag },
                      { label: 'Track Dispatch', tab: 'tracking', icon: Truck },
                    ].map((qa) => {
                      const Icon = qa.icon;
                      return (
                        <button
                          key={qa.label}
                          type="button"
                          onClick={() => setActiveTab(qa.tab as any)}
                          className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Icon className="h-4 w-4 text-blue-600" />
                          <span>{qa.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2.5">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Workspace Isolation</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    All products, private checkout links, customers, orders, and tracking pages created here belong exclusively to your account. Nothing is ever listed on a shared public store.
                  </p>
                  {entitlements?.subscription?.currentPeriodEnd && (
                    <div className="pt-1 text-xs font-medium text-slate-700 dark:text-slate-200">
                      Current period ends:{' '}
                      <span className="font-mono">
                        {new Date(entitlements.subscription.currentPeriodEnd).toLocaleDateString()}
                      </span>
                      {entitlements.subscription.daysRemaining !== null && (
                        <span className="ml-2 text-emerald-600">
                          ({entitlements.subscription.daysRemaining} days remaining)
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB: Subscriber Product Management */}
          {activeTab === 'products' && customerToken && (
            <MerchantProductsPanel
              token={customerToken}
              entitlements={entitlements}
              onUpgrade={() => onNavigate('/')}
              onEntitlementsChanged={() => customerToken && loadEntitlements(customerToken)}
            />
          )}

          {/* TAB: Create Checkout / Payment Links */}
          {(activeTab === 'pages' || activeTab === 'payment_links') && customerToken && (
            entitlements && !entitlements.features.custom_checkout ? (
              <SubscriptionGateBanner
                featureName="Custom Private Checkout & Payment Links"
                reason={entitlements.reason}
                planName={entitlements.subscription?.planName}
                onUpgrade={() => onNavigate('/')}
              />
            ) : (
              <MerchantPaymentPagesPanel customerToken={customerToken} />
            )
          )}

          {/* TAB: Discount Coupons */}
          {activeTab === 'coupons' && customerToken && (
            <MerchantCouponsPanel
              token={customerToken}
              entitlements={entitlements}
              onUpgrade={() => onNavigate('/')}
            />
          )}

          {/* TAB: Abandoned Checkouts */}
          {activeTab === 'abandoned' && customerToken && (
            entitlements && !entitlements.features.custom_checkout ? (
              <SubscriptionGateBanner
                featureName="Abandoned Checkout Recovery"
                reason={entitlements.reason}
                planName={entitlements.subscription?.planName}
                onUpgrade={() => onNavigate('/')}
              />
            ) : (
              <MerchantAbandonedCheckoutsPanel customerToken={customerToken} />
            )
          )}

          {/* TAB: Orders & Order Tracking */}
          {(activeTab === 'orders' || activeTab === 'tracking') && customerToken && (
            <MerchantOrdersPanel
              token={customerToken}
              entitlements={entitlements}
              trackingFocus={activeTab === 'tracking'}
              onUpgrade={() => onNavigate('/')}
            />
          )}

          {/* TAB: Customers */}
          {activeTab === 'customers' && customerToken && (
            <MerchantCustomersPanel
              token={customerToken}
              entitlements={entitlements}
              onUpgrade={() => onNavigate('/')}
            />
          )}

          {/* TAB: Transactions */}
          {activeTab === 'transactions' && customerToken && (
            <MerchantTransactionsPanel token={customerToken} />
          )}

          {/* TAB: Analytics */}
          {activeTab === 'analytics' && customerToken && (
            <MerchantAnalyticsPanel
              token={customerToken}
              entitlements={entitlements}
              onUpgrade={() => onNavigate('/')}
            />
          )}

          {/* TAB: Merchant BYO API Keys, Integration & White-Label Domain */}
          {activeTab === 'connect' && customerToken && (
            <MerchantConnectPanel customerToken={customerToken} onNavigate={onNavigate} />
          )}

          {/* TAB: Team Roles & Signed Webhook Logs */}
          {activeTab === 'team' && customerToken && (
            <MerchantTeamWebhooksPanel customerToken={customerToken} />
          )}

      {/* TAB 1: Subscriptions */}
      {activeTab === 'subscriptions' && (
        <div className="space-y-4">
          {subscriptions.length === 0 ? (
            <div className="surface-card rounded-2xl p-12 text-center space-y-3">
              <Layers className="w-7 h-7 text-slate-500 dark:text-slate-400 mx-auto" />
              <div className="text-base font-semibold text-slate-900 dark:text-slate-100">No subscriptions yet</div>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Explore our active SaaS plans on the pricing page to start a subscription with automated GST billing and tracked service delivery.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
              >
                <span>View Pricing Plans</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {subscriptions.map((sub) => {
                const statusColor =
                  sub.status === 'Active'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
                    : sub.status === 'Paused'
                    ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60'
                    : sub.status === 'Cancelled'
                    ? 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                    : 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60';
                return (
                  <div
                    key={sub.id}
                    className="surface-card rounded-2xl p-6 flex flex-col justify-between gap-5"
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {sub.subscriptionCode}
                          </div>
                          <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                            {sub.planName}
                          </h3>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${statusColor}`}
                        >
                          {sub.status}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3.5 border border-slate-200/70 dark:border-slate-700/70">
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Billing</div>
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                            {formatINR(sub.totalAmountPaise)} / {sub.billingCycle.toLowerCase()}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Seats Used</div>
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                            {sub.seatsUsed} / {sub.seatLimit} seats
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Next Renewal</div>
                          <div className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                            {sub.nextBillingDate
                              ? new Date(sub.nextBillingDate).toLocaleDateString('en-IN')
                              : 'Pending activation'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Auto-Renew</div>
                          <div className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                            {sub.autoRenew ? 'Enabled' : 'Disabled'}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setActionModal({ sub, action: 'UPGRADE' });
                          setTargetPlanId(availablePlans.find((p) => Number(p.id) !== Number(sub.planId))?.id || availablePlans[0]?.id || '');
                          setTargetCycle(sub.billingCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY');
                          setActionReason('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span>Upgrade / Change Plan</span>
                      </button>

                      {availablePlans.some((p) => {
                        const cyclePrice =
                          sub.billingCycle === 'YEARLY'
                            ? Number(p.yearlyPricePaise || 0)
                            : Number(p.monthlyPricePaise || 0);
                        return Number(p.id) !== Number(sub.planId) && cyclePrice <= Number(sub.amountPaise || 0);
                      }) && (
                        <button
                          type="button"
                          onClick={() => {
                            const lowerPlan = availablePlans.find((p) => {
                              const cyclePrice =
                                sub.billingCycle === 'YEARLY'
                                  ? Number(p.yearlyPricePaise || 0)
                                  : Number(p.monthlyPricePaise || 0);
                              return Number(p.id) !== Number(sub.planId) && cyclePrice <= Number(sub.amountPaise || 0);
                            });
                            setActionModal({ sub, action: 'DOWNGRADE' });
                            setTargetPlanId(lowerPlan?.id || availablePlans[0]?.id || '');
                            setTargetCycle(sub.billingCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY');
                            setActionReason('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                        >
                          <ArrowRight className="w-3.5 h-3.5 rotate-90" />
                          <span>Downgrade</span>
                        </button>
                      )}

                      {sub.status === 'Active' && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionModal({ sub, action: 'PAUSE' });
                            setActionReason('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-amber-50 dark:hover:bg-amber-950/40 hover:border-amber-200 dark:hover:border-amber-800 text-slate-700 dark:text-slate-200"
                        >
                          <PauseCircle className="w-3.5 h-3.5" />
                          <span>Pause</span>
                        </button>
                      )}

                      {sub.status === 'Paused' && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionModal({ sub, action: 'RESUME' });
                            setActionReason('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                        >
                          <PlayCircle className="w-3.5 h-3.5" />
                          <span>Resume</span>
                        </button>
                      )}

                      {sub.status !== 'Cancelled' && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionModal({ sub, action: 'CANCEL' });
                            setActionReason('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:border-rose-200 dark:hover:border-rose-800 text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 ml-auto"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Cancel</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Live Service Delivery Status Tracker */}
      {activeTab === 'services' && (
        <div className="space-y-4">
          {services.length === 0 ? (
            <div className="surface-card rounded-2xl p-12 text-center space-y-2">
              <Wrench className="w-7 h-7 text-slate-500 dark:text-slate-400 mx-auto" />
              <div className="text-base font-semibold text-slate-900 dark:text-slate-100">
                No provisioned services yet
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Once your subscription payment is confirmed, each included service is tracked live here from setup through launch.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {services.map((svc) => {
                const progressIdx = getServiceProgressIndex(svc.status);
                const endpoint = safeHref(svc.accessEndpoint);
                return (
                  <div key={svc.id} className="surface-card rounded-2xl p-6 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                          <span>{svc.serviceCode}</span>
                          <span>·</span>
                          <span>{svc.category}</span>
                          <span>·</span>
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{svc.slaTier} SLA</span>
                        </div>
                        <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                          {svc.serviceName}
                        </h3>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                            svc.status === 'Active' || svc.status === 'Completed'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
                              : svc.status === 'Paused'
                              ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60'
                              : 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60'
                          }`}
                        >
                          {svc.status}
                        </span>
                        {endpoint && (
                          <a
                            href={endpoint}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                          >
                            <span>Open</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Progress Stepper */}
                    <div className="grid grid-cols-4 gap-2 pt-1">
                      {SERVICE_STAGES.map((stage, idx) => {
                        const done = idx <= progressIdx && svc.status !== 'Paused';
                        const isPausedHere = svc.status === 'Paused' && idx === 1;
                        return (
                          <div key={stage} className="space-y-1.5">
                            <div
                              className={`h-1.5 rounded-full transition-colors ${
                                isPausedHere
                                  ? 'bg-amber-400'
                                  : done
                                  ? 'bg-emerald-500'
                                  : 'bg-slate-200 dark:bg-slate-700'
                              }`}
                            />
                            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1">
                              {done ? (
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : (
                                <Clock className="w-3 h-3 text-slate-500 dark:text-slate-400 shrink-0" />
                              )}
                              <span>{stage}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {svc.notes && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-3">
                        {svc.notes}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Billing History & One-Click GST Invoice Download */}
      {activeTab === 'billing' && (
        <div className="surface-card rounded-2xl overflow-hidden">
          {myOrders.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
              No invoices or orders found for {overview?.email}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Order / Invoice</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">GST Invoice</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {myOrders.map((ord) => {
                    const pmt = myPayments.find((p) => p.orderId === ord.id);
                    return (
                      <tr key={ord.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                        <td className="py-3.5 px-4">
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {ord.orderNumber}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {ord.invoiceNumber || `INV-${ord.orderNumber}`}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 font-mono">
                          {new Date(ord.createdAt).toLocaleDateString('en-IN')}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatINR(ord.totalAmountPaise)}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              ord.paymentStatus === 'Paid' || ord.paymentStatus === 'Captured'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                            }`}
                          >
                            {ord.paymentStatus}
                          </span>
                          {pmt?.gatewayCode && (
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                              {pmt.gatewayCode}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setInvoiceOrder(ord)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 border border-slate-200 dark:border-slate-700 hover:border-blue-200 dark:hover:border-blue-800 text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-300 font-medium transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>View / Download</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
        </div>
      </div>

      {/* Self-Serve Action Modal */}
      {actionModal && (() => {
        const isPlanChange = actionModal.action === 'UPGRADE' || actionModal.action === 'DOWNGRADE';
        const selectedPlan = isPlanChange
          ? availablePlans.find((p) => Number(p.id) === Number(targetPlanId))
          : null;
        const currentBasePaise = Number(actionModal.sub.amountPaise || 0);
        const selectedBasePaise = selectedPlan
          ? targetCycle === 'YEARLY'
            ? Number(selectedPlan.yearlyPricePaise || 0)
            : Number(selectedPlan.monthlyPricePaise || 0)
          : 0;
        const isUpgradeTarget = isPlanChange && selectedBasePaise > currentBasePaise;
        const isSameCurrent =
          isPlanChange &&
          selectedPlan &&
          Number(selectedPlan.id) === Number(actionModal.sub.planId) &&
          targetCycle === actionModal.sub.billingCycle;

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-4">
            <form
              onSubmit={handleSubmitAction}
              className="surface-modal rounded-2xl max-w-md w-full p-6 space-y-4 animate-fade-up"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {isPlanChange
                      ? isUpgradeTarget
                        ? 'Upgrade Subscription Plan'
                        : 'Downgrade / Switch Plan'
                      : actionModal.action === 'PAUSE'
                      ? 'Pause Subscription'
                      : actionModal.action === 'RESUME'
                      ? 'Resume Subscription'
                      : 'Cancel Subscription'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                    {actionModal.sub.subscriptionCode} · {actionModal.sub.planName}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close modal"
                  onClick={() => setActionModal(null)}
                  className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isPlanChange ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Select Target Plan
                    </label>
                    <select
                      required
                      value={targetPlanId}
                      onChange={(e) => setTargetPlanId(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                    >
                      {availablePlans.map((p) => {
                        const price =
                          targetCycle === 'YEARLY' ? p.yearlyPricePaise : p.monthlyPricePaise;
                        const labelSuffix =
                          Number(p.id) === Number(actionModal.sub.planId) &&
                          targetCycle === actionModal.sub.billingCycle
                            ? ' (Current)'
                            : Number(price) > currentBasePaise
                            ? ' · Upgrade'
                            : ' · Downgrade';
                        return (
                          <option key={p.id} value={p.id}>
                            {p.name} — {formatINR(price)}
                            {targetCycle === 'YEARLY' ? '/yr' : '/mo'}
                            {labelSuffix}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(['MONTHLY', 'YEARLY'] as const).map((cycle) => (
                      <button
                        key={cycle}
                        type="button"
                        onClick={() => setTargetCycle(cycle)}
                        className={`py-2 rounded-lg text-xs font-semibold border transition-colors ${
                          targetCycle === cycle
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {cycle === 'MONTHLY' ? 'Monthly Billing' : 'Yearly (Save 17%)'}
                      </button>
                    ))}
                  </div>
                  {selectedPlan && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-1.5 text-xs">
                      <div className="flex justify-between text-slate-600 dark:text-slate-300">
                        <span>Current base price</span>
                        <span className="font-mono text-slate-900 dark:text-slate-100">
                          {formatINR(currentBasePaise)}/{actionModal.sub.billingCycle === 'YEARLY' ? 'yr' : 'mo'}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600 dark:text-slate-300">
                        <span>New base price</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {formatINR(selectedBasePaise)}/{targetCycle === 'YEARLY' ? 'yr' : 'mo'}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200 dark:border-slate-700">
                        <span>Team seat limit</span>
                        <span className="font-mono text-slate-900 dark:text-slate-100">
                          {actionModal.sub.seatLimit || '—'} → {selectedPlan.seatLimit || '—'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1 leading-relaxed">
                        {isSameCurrent
                          ? 'You are already on this plan and billing cycle.'
                          : isUpgradeTarget
                          ? 'Upgrades redirect you to secure checkout to pay for the new plan.'
                          : 'Downgrades switch immediately with no extra checkout required. Updated seat and feature limits take effect right away.'}
                      </p>
                    </div>
                  )}
                  {!isUpgradeTarget && !isSameCurrent && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Reason (optional)
                      </label>
                      <textarea
                        rows={2}
                        value={actionReason}
                        onChange={(e) => setActionReason(e.target.value)}
                        placeholder="Share any context for our support team..."
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {actionModal.action === 'PAUSE'
                      ? 'Pausing disables auto-renewal immediately. You can resume anytime from this portal.'
                      : actionModal.action === 'RESUME'
                      ? 'Resuming reactivates your subscription and turns auto-renewal back on.'
                      : 'Cancelling stops future renewals immediately. Paid GST invoices remain accessible anytime.'}
                  </p>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 pt-1">
                    Reason (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={actionReason}
                    onChange={(e) => setActionReason(e.target.value)}
                    placeholder="Share any context for our support team..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActionModal(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Keep Current
                </button>
                <button
                  type="submit"
                  disabled={actionBusy || Boolean(isSameCurrent)}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold text-white disabled:opacity-60 ${
                    actionModal.action === 'CANCEL'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {actionBusy
                    ? 'Processing...'
                    : isPlanChange
                    ? isUpgradeTarget
                      ? 'Continue to Checkout'
                      : 'Confirm Plan Switch'
                    : `Confirm ${actionModal.action.charAt(0) + actionModal.action.slice(1).toLowerCase()}`}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {invoiceOrder && (
        <InvoicePreviewModal
          order={invoiceOrder}
          merchantTaxConfig={overview?.merchantTaxConfig}
          onClose={() => setInvoiceOrder(null)}
        />
      )}
    </div>
  );
};
