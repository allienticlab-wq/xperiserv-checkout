import React, { useCallback, useEffect, useState } from 'react';
import {
  Layers,
  Users,
  CreditCard,
  Wrench,
  Plus,
  Search,
  RefreshCw,
  CheckCircle2,
  PauseCircle,
  XCircle,
  Clock,
  ExternalLink,
  Trash2,
  Pencil,
  ShieldCheck,
  X,
  CalendarPlus,
  Download,
  Mail,
  MessageSquare,
  Building2,
  Ban,
  PlayCircle,
} from 'lucide-react';
import { adminFetch } from '../lib/adminAuthClient.ts';
import { KpiGrowthBadge, computePeriodGrowth } from './KpiGrowthBadge.tsx';
import { LaunchReadinessPanel } from './LaunchReadinessPanel.tsx';

type SaasAdminTab = 'plans' | 'subscriptions' | 'merchants' | 'services' | 'users' | 'quotes' | 'readiness';

interface SuperadminSaasPanelProps {
  initialTab?: SaasAdminTab;
  showToast: (msg: string) => void;
  onRefreshParent?: () => Promise<void> | void;
}

const formatINR = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format((paise || 0) / 100);

const ROLES = [
  'Super Administrator',
  'Administrator',
  'Finance Manager',
  'Operations Manager',
  'Support Agent',
  'Read-only Analyst',
];

const SERVICE_CATEGORIES = [
  'Cloud Setup',
  'API Access',
  'Onboarding',
  'Managed Ops',
  'Support SLA',
  'Custom Dev',
];

const SERVICE_STATUSES = ['Queued', 'Provisioning', 'Active', 'Paused', 'Completed'];

export const SuperadminSaasPanel: React.FC<SuperadminSaasPanelProps> = ({
  initialTab = 'subscriptions',
  showToast,
  onRefreshParent,
}) => {
  const [tab, setTab] = useState<SaasAdminTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [subStatusFilter, setSubStatusFilter] = useState('ALL');
  const [svcStatusFilter, setSvcStatusFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Modals
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<any>(null);
  const [planForm, setPlanForm] = useState({
    name: '',
    tagline: '',
    description: '',
    monthlyPriceRupees: '4999',
    yearlyPriceRupees: '49990',
    monthlyPriceUsd: '59',
    yearlyPriceUsd: '590',
    allowCustomDomain: false,
    allowCustomCheckout: true,
    allowProducts: true,
    maxProducts: '25',
    allowOrders: true,
    allowOrderTracking: true,
    allowAnalytics: true,
    seatLimit: '10',
    usageQuotaLabel: '5,000 orders / mo',
    taxRatePercent: '18',
    badgeLabel: '',
    isFeatured: false,
    active: true,
    featuresText: '',
    servicesText: '',
  });

  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [serviceForm, setServiceForm] = useState({
    customerName: '',
    customerEmail: '',
    companyName: '',
    subscriptionId: '',
    serviceName: '',
    category: 'Cloud Setup',
    status: 'Provisioning',
    slaTier: 'Priority',
    assignedTo: 'Operations Team',
    accessEndpoint: '',
    notes: '',
  });

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [userForm, setUserForm] = useState({
    name: '',
    email: '',
    role: 'Operations Manager',
    mfaEnabled: true,
  });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const [quotesList, setQuotesList] = useState<any[]>([]);
  const [merchantsList, setMerchantsList] = useState<any[]>([]);
  const [exportingCsv, setExportingCsv] = useState<string | null>(null);
  const [sendingReminders, setSendingReminders] = useState(false);
  const [suspendTarget, setSuspendTarget] = useState<any | null>(null);
  const [suspendReason, setSuspendReason] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, qRes, mRes] = await Promise.all([
        adminFetch('/api/v1/superadmin/saas/overview'),
        adminFetch('/api/v1/superadmin/saas/quotes'),
        adminFetch('/api/v1/superadmin/saas/merchants'),
      ]);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load SaaS console data');
      setData(json);
      if (qRes.ok) {
        const qJson = await qRes.json();
        setQuotesList(Array.isArray(qJson.quotes) ? qJson.quotes : []);
      }
      if (mRes.ok) {
        const mJson = await mRes.json();
        setMerchantsList(Array.isArray(mJson.merchants) ? mJson.merchants : []);
      }
    } catch (err: any) {
      setError(err.message || 'Unable to fetch SaaS overview');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleDownloadCsv = async (endpoint: string, filename: string, key: string) => {
    setExportingCsv(key);
    try {
      const res = await adminFetch(endpoint);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || 'Export failed');
      }
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`Exported ${filename}`);
    } catch (err: any) {
      showToast(err.message || 'Failed to export CSV');
    } finally {
      setExportingCsv(null);
    }
  };

  const handleSendSubReminder = async (sub: any) => {
    setBusyId(`remind-${sub.id}`);
    try {
      const res = await adminFetch(`/api/v1/superadmin/saas/subscriptions/${sub.id}/send-reminder`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to send reminder');
      showToast(`${json.type === 'overdue' ? 'Overdue alert' : 'Renewal reminder'} queued for ${json.recipient}`);
    } catch (err: any) {
      showToast(err.message || 'Could not send reminder');
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkReminders = async () => {
    setSendingReminders(true);
    try {
      const res = await adminFetch('/api/v1/superadmin/saas/send-expiry-reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ withinDays: 7 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Expiry reminder failed');
      showToast(
        `Expiry reminders: ${json.sent || 0} sent, ${json.failed || 0} failed, ${json.skipped || 0} not due (7d window).`
      );
    } catch (err: any) {
      showToast(err.message || 'Could not send expiry reminders');
    } finally {
      setSendingReminders(false);
    }
  };

  const handleUpdateQuoteStatus = async (quoteId: string, status: string) => {
    setBusyId(`quote-${quoteId}`);
    try {
      const res = await adminFetch(`/api/v1/superadmin/saas/quotes/${quoteId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not update quote');
      setQuotesList((prev) => prev.map((q) => (q.id === quoteId ? json.quote : q)));
      showToast(`Quote marked as ${status}`);
    } catch (err: any) {
      showToast(err.message || 'Failed to update quote');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleMerchantSuspension = async (
    merchant: any,
    isSuspended: boolean,
    reason?: string
  ) => {
    setBusyId(`merchant-${merchant.id}`);
    try {
      const res = await adminFetch(`/api/v1/superadmin/saas/merchants/${merchant.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isSuspended,
          suspendedReason: isSuspended
            ? (reason || '').trim() || 'Suspended by platform administrator.'
            : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update merchant workspace');
      setMerchantsList((prev) =>
        prev.map((m) =>
          m.id === merchant.id
            ? {
                ...m,
                isSuspended: Boolean(json.workspace?.isSuspended),
                suspendedReason: json.workspace?.suspendedReason || '',
              }
            : m
        )
      );
      setSuspendTarget(null);
      setSuspendReason('');
      showToast(
        isSuspended
          ? `Suspended workspace "${merchant.brandName || merchant.businessName}"`
          : `Reactivated workspace "${merchant.brandName || merchant.businessName}"`
      );
    } catch (err: any) {
      showToast(err.message || 'Could not update workspace status');
    } finally {
      setBusyId(null);
    }
  };

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const openCreatePlan = () => {
    setEditingPlan(null);
    setPlanForm({
      name: '',
      tagline: '',
      description: '',
      monthlyPriceRupees: '4999',
      yearlyPriceRupees: '49990',
      monthlyPriceUsd: '59',
      yearlyPriceUsd: '590',
      allowCustomDomain: false,
      allowCustomCheckout: true,
      allowProducts: true,
      maxProducts: '25',
      allowOrders: true,
      allowOrderTracking: true,
      allowAnalytics: true,
      seatLimit: '10',
      usageQuotaLabel: '5,000 orders / mo',
      taxRatePercent: '18',
      badgeLabel: '',
      isFeatured: false,
      active: true,
      featuresText: 'Multi-gateway checkout\nGST invoicing\nEmail OTP verification',
      servicesText: 'Workspace Provisioning\nOnboarding Support',
    });
    setPlanModalOpen(true);
  };

  const openEditPlan = (plan: any) => {
    setEditingPlan(plan);
    setPlanForm({
      name: plan.name || '',
      tagline: plan.tagline || '',
      description: plan.description || '',
      monthlyPriceRupees: String((plan.monthlyPricePaise || 0) / 100),
      yearlyPriceRupees: String((plan.yearlyPricePaise || 0) / 100),
      monthlyPriceUsd: String((plan.monthlyPriceUsdCents || 3900) / 100),
      yearlyPriceUsd: String((plan.yearlyPriceUsdCents || 39000) / 100),
      allowCustomDomain: Boolean(plan.allowCustomDomain),
      allowCustomCheckout: plan.allowCustomCheckout !== undefined ? Boolean(plan.allowCustomCheckout) : true,
      allowProducts: plan.allowProducts !== undefined ? Boolean(plan.allowProducts) : true,
      maxProducts: String(plan.maxProducts ?? 25),
      allowOrders: plan.allowOrders !== undefined ? Boolean(plan.allowOrders) : true,
      allowOrderTracking: plan.allowOrderTracking !== undefined ? Boolean(plan.allowOrderTracking) : true,
      allowAnalytics: plan.allowAnalytics !== undefined ? Boolean(plan.allowAnalytics) : true,
      seatLimit: String(plan.seatLimit || 5),
      usageQuotaLabel: plan.usageQuotaLabel || '',
      taxRatePercent: String(plan.taxRatePercent ?? 18),
      badgeLabel: plan.badgeLabel || '',
      isFeatured: Boolean(plan.isFeatured),
      active: Boolean(plan.active),
      featuresText: Array.isArray(plan.features) ? plan.features.join('\n') : '',
      servicesText: Array.isArray(plan.servicesIncluded)
        ? plan.servicesIncluded.map((s: any) => (typeof s === 'string' ? s : s.name)).join('\n')
        : '',
    });
    setPlanModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('save-plan');
    try {
      const url = editingPlan
        ? `/api/v1/superadmin/saas/plans/${editingPlan.id}`
        : '/api/v1/superadmin/saas/plans';
      const res = await adminFetch(url, {
        method: editingPlan ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(planForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save plan');
      setPlanModalOpen(false);
      showToast(editingPlan ? `Updated plan "${planForm.name}"` : `Created plan "${planForm.name}"`);
      await loadOverview();
    } catch (err: any) {
      showToast(err.message || 'Could not save plan');
    } finally {
      setBusyId(null);
    }
  };

  const handleTogglePlan = async (plan: any) => {
    setBusyId(`plan-${plan.id}`);
    try {
      const res = await adminFetch(`/api/v1/superadmin/saas/plans/${plan.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !plan.active }),
      });
      if (!res.ok) throw new Error('Failed to update plan status');
      showToast(`${plan.name} is now ${!plan.active ? 'published' : 'hidden'}`);
      await loadOverview();
    } catch (err: any) {
      showToast(err.message || 'Failed to update plan');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePlan = async (plan: any) => {
    setBusyId(`del-plan-${plan.id}`);
    try {
      const res = await adminFetch(`/api/v1/superadmin/saas/plans/${plan.id}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to delete plan');
      showToast(
        json.archived
          ? `"${plan.name}" archived because active subscriptions exist`
          : `Deleted plan "${plan.name}"`
      );
      await loadOverview();
    } catch (err: any) {
      showToast(err.message || 'Could not delete plan');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateSubscription = async (sub: any, payload: Record<string, any>, label: string) => {
    setBusyId(`sub-${sub.id}`);
    try {
      const res = await adminFetch(`/api/v1/superadmin/saas/subscriptions/${sub.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update subscription');
      showToast(`${sub.subscriptionCode}: ${label}`);
      await loadOverview();
      if (onRefreshParent) await onRefreshParent();
    } catch (err: any) {
      showToast(err.message || 'Could not update subscription');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('save-svc');
    try {
      const res = await adminFetch('/api/v1/superadmin/saas/services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(serviceForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to create service');
      setServiceModalOpen(false);
      setServiceForm({
        customerName: '',
        customerEmail: '',
        companyName: '',
        subscriptionId: '',
        serviceName: '',
        category: 'Cloud Setup',
        status: 'Provisioning',
        slaTier: 'Priority',
        assignedTo: 'Operations Team',
        accessEndpoint: '',
        notes: '',
      });
      showToast(`Provisioned service "${json.service.serviceName}"`);
      await loadOverview();
    } catch (err: any) {
      showToast(err.message || 'Could not create service');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateService = async (svc: any, payload: Record<string, any>) => {
    setBusyId(`svc-${svc.id}`);
    try {
      const res = await adminFetch(`/api/v1/superadmin/saas/services/${svc.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Failed to update service');
      showToast(`Updated ${svc.serviceCode}`);
      await loadOverview();
    } catch (err: any) {
      showToast(err.message || 'Could not update service');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteService = async (svc: any) => {
    setBusyId(`del-svc-${svc.id}`);
    try {
      const res = await adminFetch(`/api/v1/superadmin/saas/services/${svc.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to delete service');
      showToast(`Removed ${svc.serviceCode}`);
      await loadOverview();
    } catch (err: any) {
      showToast(err.message || 'Could not delete service');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('save-user');
    try {
      const res = await adminFetch('/api/v1/superadmin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to add user');
      setUserModalOpen(false);
      setUserForm({ name: '', email: '', role: 'Operations Manager', mfaEnabled: true });
      showToast(`Added user ${json.user.email}`);
      await loadOverview();
      if (onRefreshParent) await onRefreshParent();
    } catch (err: any) {
      showToast(err.message || 'Could not add user');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateUser = async (user: any, payload: Record<string, any>, msg: string) => {
    setBusyId(`usr-${user.id}`);
    try {
      const res = await adminFetch(`/api/v1/superadmin/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update user');
      showToast(msg);
      await loadOverview();
      if (onRefreshParent) await onRefreshParent();
    } catch (err: any) {
      showToast(err.message || 'Could not update user');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUser = async (user: any) => {
    setBusyId(`del-usr-${user.id}`);
    try {
      const res = await adminFetch(`/api/v1/superadmin/users/${user.id}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to remove user');
      showToast(`Removed ${user.email}`);
      await loadOverview();
      if (onRefreshParent) await onRefreshParent();
    } catch (err: any) {
      showToast(err.message || 'Could not remove user');
    } finally {
      setBusyId(null);
    }
  };

  const kpis = data?.kpis || {};
  const plans: any[] = data?.plans || [];
  const subscriptions: any[] = data?.subscriptions || [];
  const services: any[] = data?.services || [];
  const usersList: any[] = data?.users || [];
  const q = search.trim().toLowerCase();

  const filteredSubs = subscriptions.filter((s) => {
    if (subStatusFilter !== 'ALL' && s.status !== subStatusFilter) return false;
    if (!q) return true;
    return [s.subscriptionCode, s.subscriberName, s.subscriberEmail, s.companyName, s.planName, s.orderNumber]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  const filteredServices = services.filter((sv) => {
    if (svcStatusFilter !== 'ALL' && sv.status !== svcStatusFilter) return false;
    if (!q) return true;
    return [sv.serviceCode, sv.serviceName, sv.customerName, sv.customerEmail, sv.companyName, sv.assignedTo]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  const filteredUsers = usersList.filter((u) => {
    if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
    if (!q) return true;
    return [u.name, u.email, u.role, u.status]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  const filteredMerchants = merchantsList.filter((m) => {
    if (!q) return true;
    return [
      m.businessName,
      m.brandName,
      m.ownerEmail,
      m.checkoutHost,
      m.customDomain,
      m.activePlanName,
      m.workspaceCode,
    ]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  const statusTone = (status: string) => {
    if (status === 'Active' || status === 'Completed') {
      return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/70';
    }
    if (status === 'Paused' || status === 'Provisioning' || status === 'PastDue') {
      return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70';
    }
    if (status === 'Cancelled' || status === 'Suspended' || status === 'Expired') {
      return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/70';
    }
    return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/70';
  };

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-700 pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100 tracking-tight">
            Superadmin SaaS Console
          </h1>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
            Manage pricing plans, recurring payment collection, provisioned services, and platform users
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadOverview}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            Refresh
          </button>
          <button
            type="button"
            disabled={exportingCsv === 'subs'}
            onClick={() =>
              handleDownloadCsv(
                '/api/v1/superadmin/saas/export/subscriptions.csv',
                `allientic-subscriptions-${new Date().toISOString().slice(0, 10)}.csv`,
                'subs'
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            <Download className="w-3.5 h-3.5" />
            {exportingCsv === 'subs' ? 'Exporting...' : 'Subscriptions CSV'}
          </button>
          <button
            type="button"
            disabled={exportingCsv === 'gst'}
            onClick={() =>
              handleDownloadCsv(
                '/api/v1/superadmin/saas/export/gst-ledger.csv',
                `allientic-gst-ledger-${new Date().toISOString().slice(0, 10)}.csv`,
                'gst'
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            <Download className="w-3.5 h-3.5" />
            {exportingCsv === 'gst' ? 'Exporting...' : 'GST Ledger CSV'}
          </button>
          {(tab === 'subscriptions' || tab === 'merchants') && (
            <button
              type="button"
              disabled={sendingReminders}
              onClick={handleBulkReminders}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white disabled:opacity-60"
            >
              <Mail className="w-3.5 h-3.5" />
              {sendingReminders ? 'Sending...' : 'Send Expiry Reminders'}
            </button>
          )}
          {tab === 'plans' && (
            <button
              type="button"
              onClick={openCreatePlan}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              New Plan
            </button>
          )}
          {tab === 'services' && (
            <button
              type="button"
              onClick={() => setServiceModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Service
            </button>
          )}
          {tab === 'users' && (
            <button
              type="button"
              onClick={() => setUserModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              Add User
            </button>
          )}
        </div>
      </div>

      {/* Executive KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {(() => {
          const g = kpis.growth || {};
          const days = g.windowDays || 30;
          const label = `vs prior ${days}d`;
          const mrrGrowth = computePeriodGrowth(
            g.currentMrrAddedPaise || 0,
            g.previousMrrAddedPaise || 0
          );
          const collectedGrowth = computePeriodGrowth(
            g.currentCollectedPaise || 0,
            g.previousCollectedPaise || 0
          );
          const servicesGrowth = computePeriodGrowth(
            g.currentActiveServices || 0,
            g.previousActiveServices || 0
          );
          const usersGrowth = computePeriodGrowth(
            g.currentNewUsers || 0,
            g.previousNewUsers || 0
          );

          return (
            <>
              <div className="surface-card rounded-2xl p-5 space-y-2.5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Monthly Recurring Revenue</div>
                <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatINR(kpis.mrrPaise || 0)}
                </div>
                <KpiGrowthBadge
                  growth={mrrGrowth}
                  comparisonLabel={label}
                  tooltip={`New MRR added: ${formatINR(g.currentMrrAddedPaise || 0)} (last ${days}d) vs ${formatINR(g.previousMrrAddedPaise || 0)} (prior ${days}d)`}
                />
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  ARR <span className="font-mono text-blue-700 dark:text-blue-400">{formatINR(kpis.arrPaise || 0)}</span>
                </div>
              </div>
              <div className="surface-card rounded-2xl p-5 space-y-2.5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Subscriptions &amp; Collection</div>
                <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {kpis.activeSubscriptions || 0} Active
                </div>
                <KpiGrowthBadge
                  growth={collectedGrowth}
                  comparisonLabel={label}
                  tooltip={`Collected: ${formatINR(g.currentCollectedPaise || 0)} (last ${days}d) vs ${formatINR(g.previousCollectedPaise || 0)} (prior ${days}d)`}
                />
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {kpis.pendingSubscriptions || 0} pending · {formatINR(kpis.collectedRevenuePaise || 0)} collected
                </div>
              </div>
              <div className="surface-card rounded-2xl p-5 space-y-2.5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Services Provided</div>
                <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {kpis.activeServices || 0} Active
                </div>
                <KpiGrowthBadge
                  growth={servicesGrowth}
                  comparisonLabel={label}
                  tooltip={`Activated: ${g.currentActiveServices || 0} (last ${days}d) vs ${g.previousActiveServices || 0} (prior ${days}d)`}
                />
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {kpis.pendingServices || 0} in queue · {kpis.totalServices || 0} total
                </div>
              </div>
              <div className="surface-card rounded-2xl p-5 space-y-2.5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Platform Users</div>
                <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {kpis.activeUsers || 0} Active
                </div>
                <KpiGrowthBadge
                  growth={usersGrowth}
                  comparisonLabel={label}
                  tooltip={`New accounts: ${g.currentNewUsers || 0} (last ${days}d) vs ${g.previousNewUsers || 0} (prior ${days}d)`}
                />
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {kpis.suspendedUsers || 0} suspended · {kpis.totalUsers || 0} total accounts
                </div>
              </div>
            </>
          );
        })()}
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-700 overflow-x-auto">
        {(
          [
            { id: 'subscriptions', label: 'Subscriptions & Billing', icon: CreditCard, count: subscriptions.length },
            { id: 'merchants', label: 'Merchants', icon: Building2, count: merchantsList.length },
            { id: 'plans', label: 'Pricing Plans', icon: Layers, count: plans.length },
            { id: 'services', label: 'Services Provided', icon: Wrench, count: services.length },
            { id: 'users', label: 'User Management', icon: Users, count: usersList.length },
            { id: 'quotes', label: 'Enterprise Quotes', icon: MessageSquare, count: quotesList.length },
            { id: 'readiness', label: 'Launch Readiness', icon: ShieldCheck },
          ] as Array<{ id: SaasAdminTab; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }>
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setSearch('');
              }}
              className={`inline-flex items-center gap-2 px-4 py-3 text-[13px] border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-blue-600 text-slate-900 dark:text-slate-100 font-semibold'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 font-medium'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'}`} />
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{item.count}</span>
              )}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300 rounded-xl p-4 text-[13px]">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="surface-card rounded-2xl p-12 text-center text-sm text-slate-500 dark:text-slate-400">
          Loading Superadmin console...
        </div>
      ) : (
        <>
          {/* TAB 1: PRICING PLANS */}
          {tab === 'plans' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {plans.map((plan) => (
                <div key={plan.id} className="surface-card rounded-2xl p-6 flex flex-col justify-between gap-5">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">{plan.name}</h3>
                          {plan.isFeatured && (
                            <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">Featured</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{plan.tagline}</p>
                      </div>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${
                          plan.active
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-slate-100 text-slate-500 border-slate-200'
                        }`}
                      >
                        {plan.active ? 'Published' : 'Hidden'}
                      </span>
                    </div>

                    <div className="py-3 border-y border-slate-100 dark:border-slate-800 flex items-baseline justify-between gap-2">
                      <div>
                        <span className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatINR(plan.monthlyPricePaise)}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400"> / mo</span>
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatINR(plan.yearlyPricePaise)} / yr
                      </div>
                    </div>

                    <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between">
                      <span>{plan.seatLimit} seats</span>
                      <span>{plan.usageQuotaLabel}</span>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Included Services</div>
                      {(plan.servicesIncluded || []).map((svc: any, idx: number) => (
                        <div key={idx} className="text-xs text-slate-700 dark:text-slate-300 truncate">
                          · {typeof svc === 'string' ? svc : svc.name}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => openEditPlan(plan)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `plan-${plan.id}`}
                      onClick={() => handleTogglePlan(plan)}
                      className="px-3 py-2 rounded-lg text-xs font-medium bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      {plan.active ? 'Hide' : 'Publish'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `del-plan-${plan.id}`}
                      onClick={() => handleDeletePlan(plan)}
                      aria-label={`Delete ${plan.name}`}
                      className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-slate-200 dark:border-slate-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'plans' && (
            <div className="rounded-2xl border border-blue-200 dark:border-blue-800/70 bg-blue-50/50 dark:bg-blue-950/25 p-6 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Wildcard DNS Setup for Auto-Generated Subdomains
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Every subscriber automatically receives a checkout subdomain like <span className="font-mono text-slate-900 dark:text-slate-100">brand.checkout.allienticlab.in</span>. Add these DNS records in your DNS provider (Cloudflare, Hostinger, GoDaddy, Namecheap, or Route 53) pointing to your Easypanel / VPS server:
                </p>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Type</th>
                      <th className="px-4 py-2.5 font-semibold">Host / Name</th>
                      <th className="px-4 py-2.5 font-semibold">Value / Target</th>
                      <th className="px-4 py-2.5 font-semibold">TTL / Proxy</th>
                      <th className="px-4 py-2.5 font-semibold">Purpose</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
                    <tr>
                      <td className="px-4 py-2.5 font-semibold text-blue-700 dark:text-blue-400">A</td>
                      <td className="px-4 py-2.5 text-slate-900 dark:text-slate-100">checkout</td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">&lt;YOUR_SERVER_PUBLIC_IP&gt;</td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 font-sans">Auto / DNS Only (for SSL)</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400 font-sans">Main SaaS dashboard &amp; API</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-semibold text-blue-700 dark:text-blue-400">A</td>
                      <td className="px-4 py-2.5 text-slate-900 dark:text-slate-100">*.checkout</td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">&lt;YOUR_SERVER_PUBLIC_IP&gt;</td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 font-sans">Auto / DNS Only (or CF Wildcard SSL)</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400 font-sans">Auto-generated merchant subdomains</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-semibold text-blue-700 dark:text-blue-400">CNAME</td>
                      <td className="px-4 py-2.5 text-slate-900 dark:text-slate-100">*.checkout</td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">checkout.allienticlab.in</td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 font-sans">Alternative to wildcard A</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400 font-sans">Use instead of A record if preferred</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                In <strong>Easypanel / Traefik</strong>, add both <code className="font-mono">checkout.allienticlab.in</code> and <code className="font-mono">*.checkout.allienticlab.in</code> as domains on your app service. For wildcard SSL via Let&apos;s Encrypt, enable Cloudflare DNS-01 challenge in your reverse proxy (or use Cloudflare&apos;s Free Proxied SSL on both records).
              </p>
            </div>
          )}

          {/* TAB 2: SUBSCRIPTIONS & PAYMENT COLLECTION */}
          {tab === 'subscriptions' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search subscriber, company, order..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg pl-9 pr-3 py-2 text-[13px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <select
                  value={subStatusFilter}
                  onChange={(e) => setSubStatusFilter(e.target.value)}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-700 dark:text-slate-300"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="Active">Active</option>
                  <option value="PendingPayment">Pending Payment</option>
                  <option value="PastDue">Past Due</option>
                  <option value="Paused">Paused</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>

              <div className="surface-card rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-4">Subscriber</th>
                        <th className="py-3 px-4">Plan &amp; Cycle</th>
                        <th className="py-3 px-4 text-right">Amount</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Renewal / Order</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredSubs.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-12 text-center text-slate-500 dark:text-slate-400 text-sm">
                            No subscriptions yet. When customers subscribe from the Pricing page, they appear here automatically.
                          </td>
                        </tr>
                      ) : (
                        filteredSubs.map((sub) => (
                          <tr key={sub.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors">
                            <td className="py-3.5 px-4">
                              <div className="font-medium text-slate-900 dark:text-slate-100">{sub.subscriberName}</div>
                              <div className="text-xs font-mono text-slate-500 dark:text-slate-400">{sub.subscriberEmail}</div>
                              {sub.companyName && (
                                <div className="text-xs text-slate-400">{sub.companyName}</div>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="font-medium text-slate-900 dark:text-slate-100">{sub.planName}</div>
                              <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                                {sub.billingCycle} · {sub.subscriptionCode}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                              {formatINR(sub.totalAmountPaise)}
                            </td>
                            <td className="py-3.5 px-4">
                              <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-md border ${statusTone(sub.status)}`}>
                                {sub.status === 'Active' ? (
                                  <CheckCircle2 className="w-3 h-3" />
                                ) : sub.status === 'Paused' ? (
                                  <PauseCircle className="w-3 h-3" />
                                ) : sub.status === 'Cancelled' ? (
                                  <XCircle className="w-3 h-3" />
                                ) : (
                                  <Clock className="w-3 h-3" />
                                )}
                                {sub.status}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400">
                              <div className="font-mono">{sub.orderNumber || '—'}</div>
                              {sub.nextBillingDate && (
                                <div>Next: {new Date(sub.nextBillingDate).toLocaleDateString('en-IN')}</div>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="flex items-center justify-end gap-1.5">
                                {sub.status !== 'Active' && (
                                  <button
                                    type="button"
                                    disabled={busyId === `sub-${sub.id}`}
                                    onClick={() =>
                                      handleUpdateSubscription(
                                        sub,
                                        { status: 'Active' },
                                        'Activated & provisioned services'
                                      )
                                    }
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
                                  >
                                    Mark Paid
                                  </button>
                                )}
                                {sub.status === 'Active' && (
                                  <button
                                    type="button"
                                    disabled={busyId === `sub-${sub.id}`}
                                    onClick={() =>
                                      handleUpdateSubscription(sub, { status: 'Paused' }, 'Subscription paused')
                                    }
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60"
                                  >
                                    Pause
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title="Extend by 30 days"
                                  disabled={busyId === `sub-${sub.id}`}
                                  onClick={() =>
                                    handleUpdateSubscription(sub, { action: 'EXTEND_30_DAYS' }, 'Extended by 30 days')
                                  }
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700"
                                >
                                  <CalendarPlus className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Send renewal or overdue reminder email"
                                  disabled={busyId === `remind-${sub.id}`}
                                  onClick={() => handleSendSubReminder(sub)}
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 hover:text-sky-700 hover:border-sky-200"
                                >
                                  <Mail className="w-3.5 h-3.5" />
                                </button>
                                {sub.status !== 'Cancelled' && (
                                  <button
                                    type="button"
                                    disabled={busyId === `sub-${sub.id}`}
                                    onClick={() =>
                                      handleUpdateSubscription(sub, { status: 'Cancelled' }, 'Subscription cancelled')
                                    }
                                    className="px-2 py-1.5 rounded-lg text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                  >
                                    Cancel
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB: MERCHANTS DIRECTORY & USAGE MONITOR */}
          {tab === 'merchants' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search brand, owner email, subdomain..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg pl-9 pr-3 py-2 text-[13px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Showing <span className="font-semibold text-slate-900 dark:text-slate-100">{filteredMerchants.length}</span> of {merchantsList.length} merchant workspace(s)
                </div>
              </div>

              <div className="surface-card rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px]">
                        <th className="py-3 px-4">Merchant &amp; Owner</th>
                        <th className="py-3 px-4">Subdomain / Domain</th>
                        <th className="py-3 px-4">Plan &amp; Status</th>
                        <th className="py-3 px-4 text-right">Products</th>
                        <th className="py-3 px-4 text-right">Pages</th>
                        <th className="py-3 px-4 text-right">Orders</th>
                        <th className="py-3 px-4 text-right">Customers</th>
                        <th className="py-3 px-4 text-right">Paid Volume</th>
                        <th className="py-3 px-4">Workspace</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredMerchants.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="py-12 text-center text-slate-500 dark:text-slate-400 text-sm">
                            No merchant workspaces found yet. When businesses sign up at /account, their isolated workspaces and subdomains appear here.
                          </td>
                        </tr>
                      ) : (
                        filteredMerchants.map((m) => (
                          <tr
                            key={m.id}
                            className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors ${
                              m.isSuspended ? 'bg-rose-50/30 dark:bg-rose-950/15' : ''
                            }`}
                          >
                            <td className="py-3.5 px-4">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {m.brandName || m.businessName}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{m.ownerEmail}</div>
                              {m.merchantGstin && (
                                <div className="font-mono text-[10px] text-blue-700 dark:text-blue-400 mt-0.5">
                                  GSTIN: {m.merchantGstin}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              {m.checkoutHost ? (
                                <a
                                  href={m.checkoutUrl || `https://${m.checkoutHost}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-mono text-[11px] text-blue-700 dark:text-blue-400 hover:underline"
                                >
                                  <span>{m.checkoutHost}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                              {m.customDomain && (
                                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                                  {m.customDomain} · {m.domainStatus}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {m.activePlanName || 'No Active Plan'}
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span
                                  className={`inline-flex px-2 py-0.5 rounded text-[10px] font-semibold border ${statusTone(
                                    m.subscriptionStatus || 'None'
                                  )}`}
                                >
                                  {m.subscriptionStatus || 'None'}
                                </span>
                                {m.currentPeriodEnd && (
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    til {new Date(m.currentPeriodEnd).toLocaleDateString('en-IN')}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                              {m.activeProductsCount ?? 0}/{m.productsCount ?? 0}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                              {m.pagesCount ?? 0}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                              {m.ordersCount ?? 0}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                              {m.customersCount ?? 0}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                              {formatINR(m.grossRevenueMinor || 0)}
                            </td>
                            <td className="py-3.5 px-4">
                              {m.isSuspended ? (
                                <div>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800">
                                    <Ban className="w-2.5 h-2.5" />
                                    Suspended
                                  </span>
                                  {m.suspendedReason && (
                                    <div
                                      className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5 max-w-[160px] truncate"
                                      title={m.suspendedReason}
                                    >
                                      {m.suspendedReason}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                                  <CheckCircle2 className="w-2.5 h-2.5" />
                                  Active
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              {m.isSuspended ? (
                                <button
                                  type="button"
                                  disabled={busyId === `merchant-${m.id}`}
                                  onClick={() => handleToggleMerchantSuspension(m, false)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-60 whitespace-nowrap"
                                >
                                  <PlayCircle className="w-3 h-3" />
                                  Reactivate
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyId === `merchant-${m.id}`}
                                  onClick={() => {
                                    setSuspendTarget(m);
                                    setSuspendReason('');
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70 disabled:opacity-60 whitespace-nowrap"
                                >
                                  <Ban className="w-3 h-3" />
                                  Suspend
                                </button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: ENTERPRISE QUOTE REQUESTS */}
          {tab === 'quotes' && (
            <div className="surface-card rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Custom Enterprise Quote Requests
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Submitted directly from the public pricing page form under Allientic Global Internet Services.
                  </p>
                </div>
              </div>
              {quotesList.length === 0 ? (
                <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  No enterprise quote requests received yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-4">Reference &amp; Company</th>
                        <th className="py-3 px-4">Contact</th>
                        <th className="py-3 px-4">Scale</th>
                        <th className="py-3 px-4">Requirements</th>
                        <th className="py-3 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {quotesList.map((q) => (
                        <tr key={q.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 align-top">
                          <td className="py-3.5 px-4">
                            <div className="font-mono text-[11px] text-blue-700 dark:text-blue-400 font-semibold">
                              {q.referenceCode}
                            </div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{q.companyName}</div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              {new Date(q.createdAt).toLocaleDateString('en-IN')}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-medium text-slate-900 dark:text-slate-100">{q.name}</div>
                            <div className="text-slate-500 dark:text-slate-400 font-mono text-[11px]">{q.email}</div>
                            {q.phone && <div className="text-slate-400 text-[11px]">{q.phone}</div>}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-mono text-slate-800 dark:text-slate-200">{q.expectedSeats} seats</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{q.monthlyVolume}</div>
                          </td>
                          <td className="py-3.5 px-4 max-w-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                            {q.requirements}
                          </td>
                          <td className="py-3.5 px-4">
                            <select
                              disabled={busyId === `quote-${q.id}`}
                              value={q.status}
                              onChange={(e) => handleUpdateQuoteStatus(q.id, e.target.value)}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
                            >
                              <option value="New">New</option>
                              <option value="Contacted">Contacted</option>
                              <option value="Quoted">Quoted</option>
                              <option value="Closed">Closed</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: SERVICES PROVIDED */}
          {tab === 'services' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search service, customer, assignee..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg pl-9 pr-3 py-2 text-[13px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <select
                  value={svcStatusFilter}
                  onChange={(e) => setSvcStatusFilter(e.target.value)}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-700 dark:text-slate-300"
                >
                  <option value="ALL">All Service Statuses</option>
                  {SERVICE_STATUSES.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>

              <div className="surface-card rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-4">Service</th>
                        <th className="py-3 px-4">Customer</th>
                        <th className="py-3 px-4">Category / SLA</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Owner / Endpoint</th>
                        <th className="py-3 px-4 text-right">Manage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredServices.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-12 text-center text-slate-500 dark:text-slate-400 text-sm">
                            No service deliveries recorded yet. Activating a subscription automatically provisions its included services here, or click Add Service.
                          </td>
                        </tr>
                      ) : (
                        filteredServices.map((svc) => (
                          <tr key={svc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors">
                            <td className="py-3.5 px-4">
                              <div className="font-medium text-slate-900 dark:text-slate-100">{svc.serviceName}</div>
                              <div className="text-xs font-mono text-slate-400">{svc.serviceCode}</div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="font-medium text-slate-800 dark:text-slate-200">{svc.customerName}</div>
                              <div className="text-xs font-mono text-slate-500 dark:text-slate-400">{svc.customerEmail}</div>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                              <div>{svc.category}</div>
                              <div className="text-slate-400">{svc.slaTier}</div>
                            </td>
                            <td className="py-3.5 px-4">
                              <select
                                value={svc.status}
                                disabled={busyId === `svc-${svc.id}`}
                                onChange={(e) => handleUpdateService(svc, { status: e.target.value })}
                                className={`text-xs font-medium px-2.5 py-1 rounded-md border ${statusTone(svc.status)} focus:outline-none`}
                              >
                                {SERVICE_STATUSES.map((st) => (
                                  <option key={st} value={st} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">{st}</option>
                                ))}
                              </select>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                              <div>{svc.assignedTo || 'Unassigned'}</div>
                              {svc.accessEndpoint && (
                                <a
                                  href={svc.accessEndpoint}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-mono mt-0.5"
                                >
                                  Open <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <button
                                type="button"
                                disabled={busyId === `del-svc-${svc.id}`}
                                onClick={() => handleDeleteService(svc)}
                                aria-label={`Delete ${svc.serviceCode}`}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: USER MANAGEMENT */}
          {tab === 'users' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search user name or email..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg pl-9 pr-3 py-2 text-[13px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-700 dark:text-slate-300"
                >
                  <option value="ALL">All Roles</option>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>

              <div className="surface-card rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-4">User</th>
                        <th className="py-3 px-4">Role</th>
                        <th className="py-3 px-4">MFA</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors">
                          <td className="py-3.5 px-4">
                            <div className="font-medium text-slate-900 dark:text-slate-100">{u.name || 'Unnamed User'}</div>
                            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">{u.email}</div>
                          </td>
                          <td className="py-3.5 px-4">
                            <select
                              value={u.role}
                              disabled={busyId === `usr-${u.id}`}
                              onChange={(e) =>
                                handleUpdateUser(u, { role: e.target.value }, `Updated ${u.email} role to ${e.target.value}`)
                              }
                              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-800 dark:text-slate-200"
                            >
                              {ROLES.map((r) => (
                                <option key={r} value={r}>{r}</option>
                              ))}
                            </select>
                          </td>
                          <td className="py-3.5 px-4">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateUser(
                                  u,
                                  { mfaEnabled: !u.mfaEnabled },
                                  `${u.email} MFA ${!u.mfaEnabled ? 'enabled' : 'disabled'}`
                                )
                              }
                              className={`inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md border ${
                                u.mfaEnabled
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : 'bg-slate-100 text-slate-500 border-slate-200'
                              }`}
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              {u.mfaEnabled ? 'Required' : 'Off'}
                            </button>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className={`inline-flex text-[11px] font-medium px-2.5 py-0.5 rounded-md border ${statusTone(u.status)}`}>
                              {u.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                disabled={busyId === `usr-${u.id}`}
                                onClick={() =>
                                  handleUpdateUser(
                                    u,
                                    { status: u.status === 'Active' ? 'Suspended' : 'Active' },
                                    `${u.email} marked ${u.status === 'Active' ? 'Suspended' : 'Active'}`
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                {u.status === 'Active' ? 'Suspend' : 'Activate'}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === `del-usr-${u.id}`}
                                onClick={() => handleDeleteUser(u)}
                                aria-label={`Delete ${u.email}`}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'readiness' && <LaunchReadinessPanel />}
        </>
      )}

      {/* Create / Edit Plan Modal */}
      {planModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSavePlan} className="surface-modal rounded-2xl max-w-2xl w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-4">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                {editingPlan ? `Edit Plan: ${editingPlan.name}` : 'Create SaaS Pricing Plan'}
              </h3>
              <button type="button" aria-label="Close plan modal" onClick={() => setPlanModalOpen(false)} className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Plan Name *</label>
                <input
                  required
                  value={planForm.name}
                  onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Badge Label (optional)</label>
                <input
                  value={planForm.badgeLabel}
                  onChange={(e) => setPlanForm({ ...planForm, badgeLabel: e.target.value })}
                  placeholder="Most Popular"
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tagline</label>
                <input
                  value={planForm.tagline}
                  onChange={(e) => setPlanForm({ ...planForm, tagline: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={planForm.description}
                  onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Monthly Price (₹ INR) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={planForm.monthlyPriceRupees}
                  onChange={(e) => setPlanForm({ ...planForm, monthlyPriceRupees: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Yearly Price (₹ INR) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={planForm.yearlyPriceRupees}
                  onChange={(e) => setPlanForm({ ...planForm, yearlyPriceRupees: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Monthly Price ($ USD) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={planForm.monthlyPriceUsd}
                  onChange={(e) => setPlanForm({ ...planForm, monthlyPriceUsd: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Yearly Price ($ USD) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={planForm.yearlyPriceUsd}
                  onChange={(e) => setPlanForm({ ...planForm, yearlyPriceUsd: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <label className="sm:col-span-2 flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 rounded-lg px-3 py-2">
                <input
                  type="checkbox"
                  checked={planForm.allowCustomDomain}
                  onChange={(e) => setPlanForm({ ...planForm, allowCustomDomain: e.target.checked })}
                />
                Allow White-Label Custom Domain Checkout on this plan
              </label>
              <div className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Subscription Feature Entitlements
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={planForm.allowCustomCheckout}
                      onChange={(e) => setPlanForm({ ...planForm, allowCustomCheckout: e.target.checked })}
                    />
                    Custom Private Checkout &amp; Links
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={planForm.allowProducts}
                      onChange={(e) => setPlanForm({ ...planForm, allowProducts: e.target.checked })}
                    />
                    Product Management
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={planForm.allowOrders}
                      onChange={(e) => setPlanForm({ ...planForm, allowOrders: e.target.checked })}
                    />
                    Order Management
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={planForm.allowOrderTracking}
                      onChange={(e) => setPlanForm({ ...planForm, allowOrderTracking: e.target.checked })}
                    />
                    Customer Order Tracking
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={planForm.allowAnalytics}
                      onChange={(e) => setPlanForm({ ...planForm, allowAnalytics: e.target.checked })}
                    />
                    Workspace Analytics
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="text-slate-600 dark:text-slate-400">Max Products (-1 = unlimited)</span>
                    <input
                      type="number"
                      min={-1}
                      value={planForm.maxProducts}
                      onChange={(e) => setPlanForm({ ...planForm, maxProducts: e.target.value })}
                      className="w-20 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 font-mono text-slate-900 dark:text-slate-100"
                    />
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Seat Limit</label>
                <input
                  type="number"
                  min={1}
                  value={planForm.seatLimit}
                  onChange={(e) => setPlanForm({ ...planForm, seatLimit: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Usage Quota Label</label>
                <input
                  value={planForm.usageQuotaLabel}
                  onChange={(e) => setPlanForm({ ...planForm, usageQuotaLabel: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Features (one per line)</label>
                <textarea
                  rows={3}
                  value={planForm.featuresText}
                  onChange={(e) => setPlanForm({ ...planForm, featuresText: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Managed Services Included (one per line)</label>
                <textarea
                  rows={2}
                  value={planForm.servicesText}
                  onChange={(e) => setPlanForm({ ...planForm, servicesText: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={planForm.isFeatured}
                  onChange={(e) => setPlanForm({ ...planForm, isFeatured: e.target.checked })}
                />
                Highlight as Featured Plan
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={planForm.active}
                  onChange={(e) => setPlanForm({ ...planForm, active: e.target.checked })}
                />
                Published on public Pricing page
              </label>
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-700">
              <button type="button" onClick={() => setPlanModalOpen(false)} className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">
                Cancel
              </button>
              <button type="submit" disabled={busyId === 'save-plan'} className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60">
                {busyId === 'save-plan' ? 'Saving...' : 'Save Plan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Service Modal */}
      {serviceModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreateService} className="surface-modal rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3.5">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">Add Service Delivery</h3>
              <button type="button" aria-label="Close service modal" onClick={() => setServiceModalOpen(false)} className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-[13px]">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Service Name *</label>
                <input required value={serviceForm.serviceName} onChange={(e) => setServiceForm({ ...serviceForm, serviceName: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Customer Name</label>
                <input value={serviceForm.customerName} onChange={(e) => setServiceForm({ ...serviceForm, customerName: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Customer Email *</label>
                <input type="email" required value={serviceForm.customerEmail} onChange={(e) => setServiceForm({ ...serviceForm, customerEmail: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Category</label>
                <select value={serviceForm.category} onChange={(e) => setServiceForm({ ...serviceForm, category: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100">
                  {SERVICE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">SLA Tier</label>
                <input value={serviceForm.slaTier} onChange={(e) => setServiceForm({ ...serviceForm, slaTier: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Assigned Owner</label>
                <input value={serviceForm.assignedTo} onChange={(e) => setServiceForm({ ...serviceForm, assignedTo: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Initial Status</label>
                <select value={serviceForm.status} onChange={(e) => setServiceForm({ ...serviceForm, status: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100">
                  {SERVICE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Workspace / Access URL (optional)</label>
                <input type="url" placeholder="https://..." value={serviceForm.accessEndpoint} onChange={(e) => setServiceForm({ ...serviceForm, accessEndpoint: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100" />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-700">
              <button type="button" onClick={() => setServiceModalOpen(false)} className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">Cancel</button>
              <button type="submit" disabled={busyId === 'save-svc'} className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60">
                {busyId === 'save-svc' ? 'Adding...' : 'Add Service'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add User Modal */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreateUser} className="surface-modal rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3.5">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">Add Platform User</h3>
              <button type="button" aria-label="Close user modal" onClick={() => setUserModalOpen(false)} className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3.5 text-[13px]">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Full Name *</label>
                <input required value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Email Address *</label>
                <input type="email" required value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Role</label>
                <select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100">
                  {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input type="checkbox" checked={userForm.mfaEnabled} onChange={(e) => setUserForm({ ...userForm, mfaEnabled: e.target.checked })} />
                Require MFA / OTP verification
              </label>
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-700">
              <button type="button" onClick={() => setUserModalOpen(false)} className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">Cancel</button>
              <button type="submit" disabled={busyId === 'save-user'} className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60">
                {busyId === 'save-user' ? 'Adding...' : 'Create User'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Suspend Merchant Workspace Confirmation Modal */}
      {suspendTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="surface-modal rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                <Ban className="w-4 h-4" />
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Suspend Merchant Workspace
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close suspend modal"
                onClick={() => setSuspendTarget(null)}
                className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Suspending <strong className="text-slate-900 dark:text-white">{suspendTarget.brandName || suspendTarget.businessName}</strong> ({suspendTarget.ownerEmail}) will immediately pause their public checkout pages, coupon validation, and paid workspace tools until reactivated.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Suspension Reason (optional, shown on audit log)
              </label>
              <textarea
                rows={3}
                maxLength={300}
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="e.g. Policy review, chargeback investigation, or billing hold"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === `merchant-${suspendTarget.id}`}
                onClick={() =>
                  handleToggleMerchantSuspension(suspendTarget, true, suspendReason)
                }
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60"
              >
                {busyId === `merchant-${suspendTarget.id}` ? 'Suspending...' : 'Confirm Suspend'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
