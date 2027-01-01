import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Repeat,
  Plus,
  RefreshCw,
  Bell,
  Play,
  ExternalLink,
  Copy,
  Check,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Trash2,
  Pause,
  PauseCircle,
  XCircle,
  AlertTriangle,
  History,
  X,
} from 'lucide-react';
import { adminFetch } from '../lib/adminAuthClient.ts';

interface MandateEvent {
  id: number;
  eventType: string;
  amountPaise: number | null;
  externalId: string | null;
  status: string;
  message: string;
  actorEmail: string | null;
  createdAt: string;
}

interface ZohoMandate {
  id: number;
  mandateRef: string;
  zohoMandateId: string | null;
  zohoCustomerId: string | null;
  zohoSessionId: string | null;
  customerName: string;
  customerEmail: string;
  customerMobile: string;
  description: string;
  currency: string;
  authAmountPaise: number;
  maxAmountPaise: number;
  totalCollectedPaise: number;
  executionCount: number;
  frequency: string;
  debitDay: number | null;
  debitRule: string | null;
  startDate: string;
  endDate: string;
  status: string;
  enrollmentUrl: string | null;
  lastNotificationId: string | null;
  lastNotificationStatus: string | null;
  lastNotifiedAt: string | null;
  lastExecutedAt: string | null;
  lastExecutionDate: string | null;
  environment: string;
  notes: string | null;
  createdAt: string;
  events: MandateEvent[];
}

interface AutoPayResponse {
  mandates: ZohoMandate[];
  kpis: {
    totalMandates: number;
    activeMandates: number;
    pendingAuthorization: number;
    authorizedCapPaise: number;
    totalCollectedPaise: number;
  };
  npciWindow: {
    permitted: boolean;
    istTime: string;
    windowLabel: string;
    nextPermittedWindow: string;
  };
  zohoReadiness: {
    enabled: boolean;
    environment: string;
    region: string;
    hasAccountId: boolean;
    hasClientCredentials: boolean;
    hasRefreshToken: boolean;
    hasWebhookSecret: boolean;
    readyForLiveCalls: boolean;
  };
  frequencies: Array<{ value: string; label: string }>;
}

const formatINR = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format((paise || 0) / 100);

const getDefaultDates = () => {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  const end = new Date(start);
  end.setFullYear(end.getFullYear() + 3);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
    debitDay: start.getDate(),
  };
};

const getTomorrowIso = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
};

interface MandateStatusBadgeProps {
  mandate: ZohoMandate;
  transitionFrom?: string;
  npciWindow?: AutoPayResponse['npciWindow'];
  tooltipPlacement?: 'top' | 'bottom';
}

const MandateStatusBadge: React.FC<MandateStatusBadgeProps> = ({
  mandate,
  transitionFrom,
  npciWindow,
  tooltipPlacement = 'top',
}) => {
  const { status } = mandate;
  const isActive = status === 'Active';
  const isPaused = status === 'Paused';
  const isTerminal = status === 'Cancelled' || status === 'Failed' || status === 'Expired';
  const isTransitioning = Boolean(transitionFrom && transitionFrom !== status);

  const badgeClasses = isActive
    ? 'text-emerald-700 bg-emerald-50 border-emerald-300/80 hover:bg-emerald-100 hover:border-emerald-400 animate-status-active-halo'
    : isPaused
    ? 'text-amber-800 bg-amber-50 border-amber-300/80 hover:bg-amber-100 hover:border-amber-400/60'
    : isTerminal
    ? 'text-rose-700 bg-rose-50 border-rose-200 hover:bg-rose-100/80'
    : 'text-sky-700 bg-sky-50 border-sky-200 hover:bg-sky-100/80';

  const freqLabel = mandate.frequency.replace(/_/g, ' ');
  const scheduleDetail =
    mandate.frequency !== 'as_presented' && mandate.debitDay
      ? `${freqLabel} · ${mandate.debitRule || 'on'} day ${mandate.debitDay}`
      : freqLabel;

  const tooltipContent = isActive
    ? {
        title: 'Active Mandate',
        subtitle: 'Authorized for recurring UPI debits',
        accent: 'text-emerald-700',
        dot: 'bg-emerald-400',
        rows: [
          { label: 'Schedule', value: scheduleDetail },
          { label: 'Max per debit', value: formatINR(mandate.maxAmountPaise) },
          { label: 'Valid through', value: mandate.endDate },
          {
            label: 'Debits run',
            value: `${mandate.executionCount} (${formatINR(mandate.totalCollectedPaise)})`,
          },
          {
            label: 'NPCI window',
            value: npciWindow?.permitted ? 'Open now' : `Next: ${npciWindow?.nextPermittedWindow || 'Off-peak'}`,
          },
        ],
        hint: mandate.lastNotificationId
          ? `Last pre-debit notice: ${mandate.lastNotificationStatus || 'sent'}`
          : 'Send a 24h pre-debit notice before executing.',
      }
    : isPaused
    ? {
        title: 'Paused Mandate',
        subtitle: 'Recurring debits are temporarily held',
        accent: 'text-amber-800',
        dot: 'bg-amber-400',
        rows: [
          { label: 'Schedule', value: scheduleDetail },
          { label: 'Max per debit', value: formatINR(mandate.maxAmountPaise) },
          { label: 'Consent valid', value: mandate.endDate },
          {
            label: 'Prior debits',
            value: `${mandate.executionCount} (${formatINR(mandate.totalCollectedPaise)})`,
          },
        ],
        hint: 'No debits can execute while paused. Click Resume to reactivate.',
      }
    : isTerminal
    ? {
        title: `${status} Mandate`,
        subtitle: 'This mandate can no longer be debited',
        accent: 'text-rose-700',
        dot: 'bg-rose-400',
        rows: [
          { label: 'Collected', value: formatINR(mandate.totalCollectedPaise) },
          { label: 'Validity', value: `${mandate.startDate} → ${mandate.endDate}` },
        ],
        hint: 'Enroll a new mandate if recurring billing is needed again.',
      }
    : {
        title: 'Awaiting Authorization',
        subtitle: 'Waiting for customer UPI PIN approval',
        accent: 'text-sky-700',
        dot: 'bg-sky-400',
        rows: [
          { label: 'Auth amount', value: formatINR(mandate.authAmountPaise) },
          { label: 'Max per debit', value: formatINR(mandate.maxAmountPaise) },
        ],
        hint: 'Share the authorization link or sync once approved in UPI app.',
      };

  const tooltipPositionClass =
    tooltipPlacement === 'bottom'
      ? 'top-full mt-2.5 mandate-tooltip-bottom'
      : 'bottom-full mb-2.5';

  const caretClass =
    tooltipPlacement === 'bottom'
      ? '-top-1 border-t border-l'
      : '-bottom-1 border-b border-r';

  return (
    <span className="relative inline-flex items-center group/badge">
      <button
        key={`${mandate.id}-${status}`}
        type="button"
        aria-label={`${status} mandate status details`}
        className={`relative overflow-hidden inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-md border transition-all duration-300 ease-out animate-status-pop cursor-help focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 ${badgeClasses}`}
      >
        {isTransitioning && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-emerald-200/70 to-transparent animate-status-shimmer"
          />
        )}
        {isActive ? (
          <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0 transition-transform duration-300 group-hover/badge:scale-110" />
        ) : isPaused ? (
          <PauseCircle className="w-3 h-3 text-amber-600 shrink-0 animate-status-paused-dot transition-transform duration-300 group-hover/badge:scale-110" />
        ) : isTerminal ? (
          <XCircle className="w-3 h-3 text-rose-600 shrink-0" />
        ) : (
          <Clock className="w-3 h-3 text-sky-600 shrink-0" />
        )}
        <span className="relative">{status}</span>
      </button>

      {/* Accessible Hover / Focus Tooltip */}
      <span
        role="tooltip"
        className={`mandate-tooltip absolute left-1/2 z-40 w-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl shadow-slate-900/10 p-3.5 text-left ${tooltipPositionClass}`}
      >
        <span
          aria-hidden="true"
          className={`absolute left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 ${caretClass}`}
        />
        <span className="flex items-center gap-2 mb-1">
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${tooltipContent.dot}`} />
          <span className={`text-[11px] font-semibold ${tooltipContent.accent}`}>
            {tooltipContent.title}
          </span>
        </span>
        <span className="block text-[10px] text-slate-500 dark:text-slate-400 mb-2 leading-snug">
          {tooltipContent.subtitle}
        </span>
        {isTransitioning && (
          <span className="block text-[10px] font-mono text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200/80 rounded px-1.5 py-0.5 mb-2">
            Changed: {transitionFrom} → {status}
          </span>
        )}
        <span className="block space-y-1 border-t border-slate-200 dark:border-slate-700 pt-2">
          {tooltipContent.rows.map((row) => (
            <span
              key={row.label}
              className="flex items-center justify-between gap-2 text-[10px]"
            >
              <span className="text-slate-500 dark:text-slate-400">{row.label}</span>
              <span className="font-mono text-slate-800 dark:text-slate-200 text-right capitalize">{row.value}</span>
            </span>
          ))}
        </span>
        <span className="block text-[10px] text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-700 mt-2 pt-1.5 leading-snug">
          {tooltipContent.hint}
        </span>
      </span>
    </span>
  );
};

interface ZohoAutoPayPanelProps {
  onOpenGateways: () => void;
  showToast: (msg: string) => void;
}

export const ZohoAutoPayPanel: React.FC<ZohoAutoPayPanelProps> = ({
  onOpenGateways,
  showToast,
}) => {
  const [data, setData] = useState<AutoPayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [notifyTarget, setNotifyTarget] = useState<ZohoMandate | null>(null);
  const [notifyAmount, setNotifyAmount] = useState('');
  const [notifyDate, setNotifyDate] = useState(getTomorrowIso());

  const [executeTarget, setExecuteTarget] = useState<ZohoMandate | null>(null);
  const [executeAmount, setExecuteAmount] = useState('');
  const [executeInvoice, setExecuteInvoice] = useState('');
  const [useLastNotif, setUseLastNotif] = useState(true);

  const [eventsTarget, setEventsTarget] = useState<ZohoMandate | null>(null);
  const [recentTransitions, setRecentTransitions] = useState<Record<number, string>>({});
  const prevStatusesRef = useRef<Record<number, string>>({});
  const transitionTimersRef = useRef<Record<number, number>>({});

  const defaults = getDefaultDates();
  const [form, setForm] = useState({
    customerName: '',
    customerEmail: '',
    customerMobile: '',
    description: 'Monthly Subscription AutoPay',
    maxAmountMajor: '999',
    authAmountMajor: '1',
    frequency: 'monthly',
    debitDay: String(defaults.debitDay),
    debitRule: 'on',
    startDate: defaults.startDate,
    endDate: defaults.endDate,
    notes: '',
  });

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/v1/webhooks/zoho`
      : 'https://checkout.allienticlab.in/api/v1/webhooks/zoho';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch('/api/v1/zoho/autopay/mandates');
      const json: AutoPayResponse = await res.json();
      if (!res.ok) throw new Error((json as any).error || 'Failed to load AutoPay mandates');

      const nextStatuses: Record<number, string> = {};
      const detectedChanges: Record<number, string> = {};
      for (const m of json.mandates || []) {
        nextStatuses[m.id] = m.status;
        const prevStatus = prevStatusesRef.current[m.id];
        if (prevStatus && prevStatus !== m.status) {
          detectedChanges[m.id] = prevStatus;
        }
      }
      prevStatusesRef.current = nextStatuses;

      if (Object.keys(detectedChanges).length > 0) {
        setRecentTransitions((prev) => ({ ...prev, ...detectedChanges }));
        for (const idStr of Object.keys(detectedChanges)) {
          const id = Number(idStr);
          if (transitionTimersRef.current[id]) {
            window.clearTimeout(transitionTimersRef.current[id]);
          }
          transitionTimersRef.current[id] = window.setTimeout(() => {
            setRecentTransitions((prev) => {
              const copy = { ...prev };
              delete copy[id];
              return copy;
            });
          }, 2600);
        }
      }

      setData(json);
    } catch (err: any) {
      setError(err.message || 'Unable to load Zoho AutoPay mandates');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      Object.values(transitionTimersRef.current).forEach((t) => window.clearTimeout(t));
    };
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const copyText = (key: string, value: string, label: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    showToast(`Copied ${label}`);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleCreateMandate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await adminFetch('/api/v1/zoho/autopay/mandates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          maxAmountMajor: Number(form.maxAmountMajor),
          authAmountMajor: form.authAmountMajor ? Number(form.authAmountMajor) : undefined,
          debitDay: form.frequency !== 'as_presented' ? Number(form.debitDay) : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to create AutoPay mandate');
      showToast('Zoho UPI AutoPay enrollment session created!');
      setShowCreateModal(false);
      await loadData();
    } catch (err: any) {
      showToast(err.message || 'Mandate creation failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSync = async (mandate: ZohoMandate) => {
    setBusyId(mandate.id);
    try {
      const res = await adminFetch(`/api/v1/zoho/autopay/mandates/${mandate.id}/sync`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Sync failed');
      showToast(`Synced ${mandate.mandateRef}: ${json.mandate?.status}`);
      await loadData();
    } catch (err: any) {
      showToast(err.message || 'Unable to sync mandate');
    } finally {
      setBusyId(null);
    }
  };

  const handleSendNotify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifyTarget) return;
    setBusyId(notifyTarget.id);
    try {
      const res = await adminFetch(`/api/v1/zoho/autopay/mandates/${notifyTarget.id}/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountMajor: Number(notifyAmount),
          executionDate: notifyDate,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Pre-debit notice failed');
      showToast(`24h pre-debit notification sent for ${notifyTarget.mandateRef}`);
      setNotifyTarget(null);
      await loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to send notification');
    } finally {
      setBusyId(null);
    }
  };

  const handleExecuteDebit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!executeTarget) return;
    setBusyId(executeTarget.id);
    try {
      const res = await adminFetch(`/api/v1/zoho/autopay/mandates/${executeTarget.id}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountMajor: Number(executeAmount),
          invoiceNumber: executeInvoice.trim() || undefined,
          useLastNotificationId: useLastNotif,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Execution failed');
      showToast(`AutoPay debit initiated (${json.execution?.status || 'queued'})`);
      setExecuteTarget(null);
      await loadData();
    } catch (err: any) {
      showToast(err.message || 'Debit execution failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (mandate: ZohoMandate, status: string) => {
    setBusyId(mandate.id);
    try {
      const res = await adminFetch(`/api/v1/zoho/autopay/mandates/${mandate.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Update failed');
      showToast(`Mandate marked ${status}`);
      await loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to update mandate');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (mandate: ZohoMandate) => {
    setBusyId(mandate.id);
    try {
      const res = await adminFetch(`/api/v1/zoho/autopay/mandates/${mandate.id}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Delete failed');
      showToast(`Removed mandate ${mandate.mandateRef}`);
      await loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete mandate');
    } finally {
      setBusyId(null);
    }
  };

  const readiness = data?.zohoReadiness;
  const npci = data?.npciWindow;

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100 tracking-tight flex items-center gap-2.5">
            <Repeat className="w-6 h-6 text-emerald-600" />
            <span>Zoho Payments UPI AutoPay</span>
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Enroll recurring UPI mandates, send NPCI 24-hour pre-debit notices, and collect automated INR debits via Zoho Payments India.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadData}
            className="px-3.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-slate-300 text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Enroll AutoPay Mandate
          </button>
        </div>
      </div>

      {/* Zoho OAuth readiness & scope reminder */}
      {readiness && !readiness.readyForLiveCalls && (
        <div className="bg-amber-50/80 border border-amber-300/80 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-100 space-y-0.5">
              <div className="font-semibold">Connect Zoho Payments India OAuth to activate AutoPay</div>
              <p className="text-amber-200/80">
                Complete Zoho Account ID, Client ID, Client Secret, and authorize with the updated mandate scopes (customers &amp; payment methods).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenGateways}
            className="px-3.5 py-2 rounded-lg bg-amber-100/80 hover:bg-amber-100 dark:hover:bg-amber-950/60 border border-amber-400/40 text-amber-900 text-xs font-semibold"
          >
            Open Payment Gateways →
          </button>
        </div>
      )}

      {/* Live NPCI Execution Window Banner */}
      {npci && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
                npci.permitted
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                  : 'bg-amber-50 border-amber-200 text-amber-600'
              }`}
            >
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <span>
                  NPCI AutoPay Execution Window:{' '}
                  {npci.permitted ? 'Permitted Now' : 'Peak Hours (Deferred)'}
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{npci.istTime}</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {npci.windowLabel}
                {!npci.permitted ? ` · Next permitted window: ${npci.nextPermittedWindow}` : ''}
              </p>
            </div>
          </div>
          {readiness?.readyForLiveCalls && (
            <button
              type="button"
              onClick={onOpenGateways}
              className="text-[11px] text-emerald-600 hover:text-emerald-700 font-medium"
            >
              Re-authorize Zoho scopes if upgrading →
            </button>
          )}
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Mandates</div>
          <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {data?.kpis.totalMandates ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {data?.kpis.pendingAuthorization ?? 0} awaiting UPI approval
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">Active AutoPay Mandates</div>
          <div className="font-display text-2xl font-semibold tabular-nums text-emerald-600">
            {data?.kpis.activeMandates ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Ready for recurring debits</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">Active Authorized Cap</div>
          <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatINR(data?.kpis.authorizedCapPaise ?? 0)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Max per cycle across active mandates</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">Collected via AutoPay</div>
          <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatINR(data?.kpis.totalCollectedPaise ?? 0)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Completed recurring debits</div>
        </div>
      </div>

      {/* Mandates List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">Enrolled Mandates</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              UPI AutoPay mandates enrolled through Zoho Payments India (INR).
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
            <span>Webhook:</span>
            <button
              type="button"
              onClick={() => copyText('wh-ap', webhookUrl, 'Zoho AutoPay Webhook URL')}
              className="text-emerald-600 hover:underline flex items-center gap-1"
            >
              <span>{webhookUrl}</span>
              {copiedKey === 'wh-ap' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            </button>
          </div>
        </div>

        {error && (
          <div className="p-4 text-xs text-rose-700 dark:text-rose-400 bg-rose-50/80 border-b border-rose-500/20">
            {error}
          </div>
        )}

        {!loading && (!data?.mandates || data.mandates.length === 0) ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-slate-100/80 border border-slate-200 dark:border-slate-700 mx-auto flex items-center justify-center text-slate-500 dark:text-slate-400">
              <Repeat className="w-5 h-5" />
            </div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">No UPI AutoPay mandates enrolled yet</div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Enroll your first customer to generate a Zoho Payments UPI AutoPay authorization link. Future-dated mandates require only ₹1 authorization; same-day mandates require ₹6.
            </p>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              Enroll First Mandate
            </button>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {(data?.mandates || []).map((m, idx) => (
              <div
                key={m.id}
                className={`p-5 transition-colors duration-300 space-y-3 ${
                  recentTransitions[m.id]
                    ? m.status === 'Active'
                      ? 'bg-emerald-500/[0.05]'
                      : m.status === 'Paused'
                      ? 'bg-amber-500/[0.05]'
                      : 'bg-slate-50'
                    : 'hover:bg-white/[0.02]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {m.mandateRef}
                      </span>
                      <MandateStatusBadge
                        mandate={m}
                        transitionFrom={recentTransitions[m.id]}
                        npciWindow={npci}
                        tooltipPlacement={idx === 0 ? 'bottom' : 'top'}
                      />
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase">
                        {m.frequency.replace('_', ' ')}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {m.environment}
                      </span>
                    </div>
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {m.customerName}{' '}
                      <span className="text-xs text-slate-500 dark:text-slate-400 font-normal">
                        ({m.customerEmail} · {m.customerMobile})
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{m.description}</div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-0.5">
                      <span>Valid: {m.startDate} → {m.endDate}</span>
                      {m.zohoMandateId && <span>Mandate ID: {m.zohoMandateId}</span>}
                      {m.zohoCustomerId && <span>Customer ID: {m.zohoCustomerId}</span>}
                      {m.lastNotificationId && (
                        <span className="text-sky-700 dark:text-sky-400">
                          Last Notice: {m.lastNotificationStatus || 'sent'} ({m.lastExecutionDate || 'scheduled'})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-right space-y-1 shrink-0">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Authorized Cap</div>
                    <div className="font-display text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatINR(m.maxAmountPaise)}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      Collected: {formatINR(m.totalCollectedPaise)} ({m.executionCount} debits)
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {m.enrollmentUrl && m.status === 'PendingAuthorization' && (
                    <>
                      <a
                        href={m.enrollmentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400 text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Authorization Link
                      </a>
                      <button
                        type="button"
                        onClick={() => copyText(`url-${m.id}`, m.enrollmentUrl!, 'Authorization Link')}
                        className="px-3 py-1.5 rounded-lg bg-slate-100/80 hover:bg-slate-200/70 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs inline-flex items-center gap-1.5"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy Link
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={busyId === m.id || !m.zohoMandateId}
                    onClick={() => handleSync(m)}
                    className="px-3 py-1.5 rounded-lg bg-slate-100/80 hover:bg-slate-200/70 disabled:opacity-40 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busyId === m.id ? 'animate-spin' : ''}`} />
                    Sync Status
                  </button>
                  <button
                    type="button"
                    disabled={busyId === m.id || m.status !== 'Active'}
                    onClick={() => {
                      setNotifyTarget(m);
                      setNotifyAmount(String((m.maxAmountPaise / 100).toFixed(2)));
                      setNotifyDate(getTomorrowIso());
                    }}
                    className="px-3 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/35 hover:bg-sky-500/20 disabled:opacity-40 border border-sky-200 dark:border-sky-800/70 text-sky-700 dark:text-sky-400 text-xs inline-flex items-center gap-1.5"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    Send Pre-Debit Notice
                  </button>
                  <button
                    type="button"
                    disabled={busyId === m.id || m.status !== 'Active'}
                    onClick={() => {
                      setExecuteTarget(m);
                      setExecuteAmount(String((m.maxAmountPaise / 100).toFixed(2)));
                      setExecuteInvoice(`INV-AP-${m.id}-${Date.now().toString(36).toUpperCase().slice(-5)}`);
                      setUseLastNotif(Boolean(m.lastNotificationId));
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 hover:bg-emerald-500/25 disabled:opacity-40 border border-emerald-300/80 text-emerald-700 dark:text-emerald-400 text-xs inline-flex items-center gap-1.5 font-medium"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Execute Debit
                  </button>
                  <button
                    type="button"
                    onClick={() => setEventsTarget(m)}
                    className="px-3 py-1.5 rounded-lg bg-slate-100/80 hover:bg-slate-200/70 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs inline-flex items-center gap-1.5"
                  >
                    <History className="w-3.5 h-3.5" />
                    Events ({m.events?.length || 0})
                  </button>
                  {m.status === 'Active' && (
                    <button
                      type="button"
                      disabled={busyId === m.id}
                      onClick={() => handleStatusChange(m, 'Paused')}
                      className="px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/35 hover:bg-amber-100 dark:hover:bg-amber-950/60 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 text-xs inline-flex items-center gap-1.5"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </button>
                  )}
                  {m.status === 'Paused' && (
                    <button
                      type="button"
                      disabled={busyId === m.id}
                      onClick={() => handleStatusChange(m, 'Active')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 hover:bg-emerald-100 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400 text-xs inline-flex items-center gap-1.5"
                    >
                      Resume
                    </button>
                  )}
                  {m.status !== 'Cancelled' && (
                    <button
                      type="button"
                      disabled={busyId === m.id}
                      onClick={() => handleStatusChange(m, 'Cancelled')}
                      className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/35 hover:bg-rose-100 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-400 text-xs inline-flex items-center gap-1.5"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === m.id}
                    onClick={() => handleDelete(m)}
                    className="ml-auto px-2.5 py-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-rose-700 hover:bg-rose-500/10 text-xs inline-flex items-center gap-1"
                    title="Delete mandate record"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Zoho AutoPay Webhook & Compliance Guide */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
        <div className="space-y-2">
          <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Required Zoho Webhook Events</span>
          </div>
          <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
            Subscribe your Zoho Payments India webhook URL to these events so mandate activation and debit updates sync automatically:
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
            {[
              'mandate_activated',
              'mandate_paused',
              'mandate_revoked',
              'mandate_failed',
              'mandate_notification_sent',
              'payment_succeeded',
              'payment_failed',
            ].map((ev) => (
              <span
                key={ev}
                className="px-2 py-0.5 rounded bg-[#F5F7F9] border border-slate-200 dark:border-slate-700"
              >
                {ev}
              </span>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <div className="font-semibold text-slate-900 dark:text-slate-100">Required Zoho OAuth Scopes</div>
          <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
            If Zoho Payments was connected before AutoPay was enabled, re-authorize once from Payment Gateways to grant:
          </p>
          <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300 bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 break-all">
            ZohoPay.payments.CREATE, ZohoPay.payments.READ, ZohoPay.customers.CREATE, ZohoPay.customers.READ, ZohoPay.paymentmethods.READ, ZohoPay.paymentmethods.UPDATE
          </div>
        </div>
      </div>

      {/* Create Mandate Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateMandate}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-300/80 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Enroll UPI AutoPay Mandate
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Customer Name</label>
                <input
                  required
                  value={form.customerName}
                  onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                  placeholder="Rohan Sharma"
                  className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Customer Email</label>
                <input
                  required
                  type="email"
                  value={form.customerEmail}
                  onChange={(e) => setForm({ ...form, customerEmail: e.target.value })}
                  placeholder="customer@example.com"
                  className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Mobile (India)</label>
                <input
                  required
                  value={form.customerMobile}
                  onChange={(e) => setForm({ ...form, customerMobile: e.target.value })}
                  placeholder="9876543210"
                  className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Mandate Description</label>
                <input
                  required
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Max Debit Cap (INR ₹)</label>
                <input
                  required
                  type="number"
                  min="1"
                  max="100000"
                  step="0.01"
                  value={form.maxAmountMajor}
                  onChange={(e) => setForm({ ...form, maxAmountMajor: e.target.value })}
                  className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Auth Amount (₹1 future / ₹6 today)</label>
                <input
                  required
                  type="number"
                  min="1"
                  step="0.01"
                  value={form.authAmountMajor}
                  onChange={(e) => setForm({ ...form, authAmountMajor: e.target.value })}
                  className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Frequency</label>
                <select
                  value={form.frequency}
                  onChange={(e) => setForm({ ...form, frequency: e.target.value })}
                  className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                >
                  {(data?.frequencies || [{ value: 'monthly', label: 'Monthly' }]).map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
              {form.frequency !== 'as_presented' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-slate-500 dark:text-slate-400 block mb-1">Debit Day</label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={form.debitDay}
                      onChange={(e) => setForm({ ...form, debitDay: e.target.value })}
                      className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="text-slate-500 dark:text-slate-400 block mb-1">Rule</label>
                    <select
                      value={form.debitRule}
                      onChange={(e) => setForm({ ...form, debitRule: e.target.value })}
                      className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-2 text-slate-900 dark:text-slate-100"
                    >
                      <option value="on">On</option>
                      <option value="before">Before</option>
                      <option value="after">After</option>
                    </select>
                  </div>
                </div>
              )}
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Start Date</label>
                <input
                  required
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">End Date</label>
                <input
                  required
                  type="date"
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Notes (Optional)</label>
                <input
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Plan name or internal reference"
                  className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {submitting ? 'Creating Session...' : 'Create Enrollment Link'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Send Pre-Debit Notification Modal */}
      {notifyTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSendNotify}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-300/80 rounded-2xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Send 24h Pre-Debit Notice
              </h3>
              <button
                type="button"
                onClick={() => setNotifyTarget(null)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              Mandate <strong className="text-slate-900 dark:text-slate-100 font-mono">{notifyTarget.mandateRef}</strong> · NPCI requires notifying customers at least 24 hours before executing a UPI AutoPay debit.
            </p>
            <div>
              <label className="text-slate-500 dark:text-slate-400 block mb-1">Debit Amount (INR ₹)</label>
              <input
                required
                type="number"
                step="0.01"
                min="1"
                max={notifyTarget.maxAmountPaise / 100}
                value={notifyAmount}
                onChange={(e) => setNotifyAmount(e.target.value)}
                className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="text-slate-500 dark:text-slate-400 block mb-1">Scheduled Execution Date</label>
              <input
                required
                type="date"
                value={notifyDate}
                onChange={(e) => setNotifyDate(e.target.value)}
                className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNotifyTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === notifyTarget.id}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-semibold"
              >
                {busyId === notifyTarget.id ? 'Sending...' : 'Send Notice'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Execute Mandate Debit Modal */}
      {executeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleExecuteDebit}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-300/80 rounded-2xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Execute UPI AutoPay Debit
              </h3>
              <button
                type="button"
                onClick={() => setExecuteTarget(null)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {npci && !npci.permitted && (
              <div className="bg-amber-50/85 border border-amber-300/80 rounded-lg p-2.5 text-amber-900 text-[11px]">
                Currently inside restricted NPCI peak window ({npci.istTime}). Zoho will queue the debit for {npci.nextPermittedWindow}.
              </div>
            )}
            <div>
              <label className="text-slate-500 dark:text-slate-400 block mb-1">Amount (INR ₹)</label>
              <input
                required
                type="number"
                step="0.01"
                min="1"
                max={executeTarget.maxAmountPaise / 100}
                value={executeAmount}
                onChange={(e) => setExecuteAmount(e.target.value)}
                className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="text-slate-500 dark:text-slate-400 block mb-1">Invoice Number</label>
              <input
                required
                value={executeInvoice}
                onChange={(e) => setExecuteInvoice(e.target.value)}
                className="w-full bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            {executeTarget.lastNotificationId && (
              <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useLastNotif}
                  onChange={(e) => setUseLastNotif(e.target.checked)}
                />
                <span>
                  Attach last pre-debit notification ID ({executeTarget.lastNotificationId})
                </span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setExecuteTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === executeTarget.id}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold"
              >
                {busyId === executeTarget.id ? 'Executing...' : 'Execute Debit'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mandate Event Log Modal */}
      {eventsTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-300/80 rounded-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Mandate Event Log
                </h3>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{eventsTarget.mandateRef}</p>
              </div>
              <button
                type="button"
                onClick={() => setEventsTarget(null)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(!eventsTarget.events || eventsTarget.events.length === 0) ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">No events recorded yet.</p>
            ) : (
              <div className="space-y-2.5">
                {eventsTarget.events.map((ev) => (
                  <div
                    key={ev.id}
                    className="p-3 rounded-xl bg-[#F5F7F9] border border-slate-200 dark:border-slate-700 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-emerald-700 dark:text-emerald-400 font-medium">{ev.eventType}</span>
                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        {new Date(ev.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300">{ev.message}</p>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 flex items-center gap-3">
                      <span>Status: {ev.status}</span>
                      {ev.externalId && <span>Ref: {ev.externalId}</span>}
                      {ev.amountPaise ? <span>{formatINR(ev.amountPaise)}</span> : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
