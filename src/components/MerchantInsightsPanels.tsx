import React, { useEffect, useState } from 'react';
import {
  Lock,
  ArrowUpRight,
  Users,
  Receipt,
  BarChart3,
  RefreshCw,
  TrendingUp,
  ShoppingBag,
  CheckCircle2,
  Clock,
  Download,
} from 'lucide-react';

export interface WorkspaceEntitlements {
  workspaceId: number;
  hasActiveSubscription: boolean;
  reason: 'ACTIVE' | 'NO_SUBSCRIPTION' | 'EXPIRED';
  subscription: {
    id: number;
    subscriptionCode: string;
    planId: number;
    planSlug: string;
    planName: string;
    status: string;
    billingCycle: string;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    nextBillingDate: string | null;
    daysRemaining: number | null;
  } | null;
  features: {
    custom_checkout: boolean;
    products: boolean;
    orders: boolean;
    order_tracking: boolean;
    analytics: boolean;
    custom_domain: boolean;
    byo_keys: boolean;
  };
  limits: {
    maxProducts: number;
    maxPaymentGateways: number;
    seatLimit: number;
  };
  usage: {
    productsCount: number;
    activeProductsCount: number;
    ordersCount: number;
    customersCount: number;
    pagesCount: number;
    sessionsCount: number;
  };
}

export function formatMinorMoney(minor: number, currency = 'INR') {
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: currency || 'INR',
      maximumFractionDigits: 2,
    }).format((minor || 0) / 100);
  } catch {
    return `${currency} ${((minor || 0) / 100).toFixed(2)}`;
  }
}

export function SubscriptionGateBanner({
  featureName,
  reason,
  planName,
  onUpgrade,
}: {
  featureName: string;
  reason?: string;
  planName?: string | null;
  onUpgrade: () => void;
}) {
  const expired = reason === 'EXPIRED';
  return (
    <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-8 text-center space-y-4">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
        <Lock className="h-5 w-5" />
      </div>
      <div className="space-y-1.5 max-w-lg mx-auto">
        <h3 className="text-lg font-bold text-slate-900 dark:text-white">
          {expired ? `Renew your plan to restore ${featureName}` : `Upgrade to enable ${featureName}`}
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {expired
            ? 'Your previous subscription has expired. Renew your plan to regain full access to your private checkout workspace.'
            : planName
              ? `Your current ${planName} plan does not include ${featureName}. Upgrade to an eligible plan to enable it instantly.`
              : `Subscribe to an active Allientic Checkout plan to access ${featureName} in your isolated business workspace.`}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
        <button
          type="button"
          onClick={onUpgrade}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors"
        >
          <span>{expired ? 'Renew Subscription' : 'View Plans & Upgrade'}</span>
          <ArrowUpRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function MerchantCustomersPanel({
  token,
  entitlements,
  onUpgrade,
}: {
  token: string;
  entitlements: WorkspaceEntitlements | null;
  onUpgrade: () => void;
}) {
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/v1/account/merchant/customers', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load customers');
      setCustomers(json.customers || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [token]);

  if (entitlements && !entitlements.hasActiveSubscription) {
    return (
      <SubscriptionGateBanner
        featureName="Customer Directory"
        reason={entitlements.reason}
        onUpgrade={onUpgrade}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="h-5 w-5 text-blue-600" />
            Customers
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Buyers recorded exclusively through your private checkout pages.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await fetch('/api/v1/account/merchant/export/customers.csv', {
                  headers: { Authorization: `Bearer ${token}` },
                });
                if (!res.ok) throw new Error('Export failed');
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`;
                a.click();
                URL.revokeObjectURL(url);
              } catch (err: any) {
                setError(err.message || 'Could not export customers CSV');
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading customers…</div>
        ) : customers.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Users className="mx-auto h-7 w-7 text-slate-400" />
            <div className="text-sm font-semibold text-slate-900 dark:text-white">No customers yet</div>
            <p className="text-xs text-slate-500">
              Customers appear automatically as soon as someone completes your private checkout.
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500 uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 font-semibold">Customer</th>
                <th className="px-4 py-3 font-semibold">Contact</th>
                <th className="px-4 py-3 font-semibold">City</th>
                <th className="px-4 py-3 font-semibold">Orders</th>
                <th className="px-4 py-3 font-semibold">Total Spent</th>
                <th className="px-4 py-3 font-semibold">Last Order</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {customers.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{c.name}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                    <div>{c.email}</div>
                    {c.mobile && <div className="text-[11px] text-slate-400">{c.mobile}</div>}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{c.city || '—'}</td>
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">
                    {c.ordersCount}
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatMinorMoney(c.totalSpentMinor, c.currency)}
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {c.lastOrderAt ? new Date(c.lastOrderAt).toLocaleDateString() : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function MerchantTransactionsPanel({ token }: { token: string }) {
  const [txns, setTxns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/v1/account/merchant/transactions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load transactions');
      setTxns(json.transactions || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [token]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Receipt className="h-5 w-5 text-blue-600" />
            Transactions
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            All payment sessions processed through your workspace checkout links.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading transactions…</div>
        ) : txns.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Receipt className="mx-auto h-7 w-7 text-slate-400" />
            <div className="text-sm font-semibold text-slate-900 dark:text-white">No transactions yet</div>
            <p className="text-xs text-slate-500">
              Create a checkout session or private payment link to begin accepting payments.
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500 uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 font-semibold">Reference</th>
                <th className="px-4 py-3 font-semibold">Description</th>
                <th className="px-4 py-3 font-semibold">Customer</th>
                <th className="px-4 py-3 font-semibold">Gateway</th>
                <th className="px-4 py-3 font-semibold">Amount</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {txns.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-mono text-[11px] font-semibold text-slate-900 dark:text-white">
                    <div>{t.orderReference}</div>
                    {t.externalPaymentRef && (
                      <div className="text-slate-400 font-normal">{t.externalPaymentRef}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-200 max-w-[200px] truncate">
                    {t.description}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                    <div className="font-medium text-slate-900 dark:text-white">{t.customerName}</div>
                    <div className="text-[11px] text-slate-400">{t.customerEmail}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    {t.gatewayCode}
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">
                    {formatMinorMoney(t.amountMinor, t.currency)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        t.status === 'Paid'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                          : t.status === 'Failed'
                            ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                      }`}
                    >
                      {t.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                    {t.createdAt ? new Date(t.createdAt).toLocaleDateString() : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function MerchantAnalyticsPanel({
  token,
  entitlements,
  onUpgrade,
}: {
  token: string;
  entitlements: WorkspaceEntitlements | null;
  onUpgrade: () => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await fetch('/api/v1/account/merchant/analytics', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Failed to load analytics');
        setData(json.analytics);
      } catch (e: any) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [token]);

  if (entitlements && !entitlements.features.analytics) {
    return (
      <SubscriptionGateBanner
        featureName="Workspace Analytics"
        reason={entitlements.reason}
        planName={entitlements.subscription?.planName}
        onUpgrade={onUpgrade}
      />
    );
  }

  if (loading) {
    return <div className="p-10 text-center text-sm text-slate-500">Loading workspace analytics…</div>;
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
        {error || 'No analytics data available.'}
      </div>
    );
  }

  const maxRev = Math.max(1, ...data.dailySeries.map((d: any) => d.revenueMinor || 0));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-blue-600" />
          Analytics
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Real-time performance of your products, checkout links, and orders.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Gross Revenue',
            value: formatMinorMoney(data.grossRevenueMinor, data.currency),
            icon: TrendingUp,
            accent: 'text-emerald-600',
          },
          {
            label: 'Total Orders',
            value: String(data.totalOrders),
            icon: ShoppingBag,
            accent: 'text-blue-600',
          },
          {
            label: 'Checkout Conversion',
            value: `${data.conversionRate}%`,
            icon: CheckCircle2,
            accent: 'text-blue-600',
          },
          {
            label: 'Pending / Processing',
            value: String(data.pendingOrdersCount),
            icon: Clock,
            accent: 'text-amber-600',
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{kpi.label}</span>
                <Icon className={`h-4 w-4 ${kpi.accent}`} />
              </div>
              <div className="mt-2 font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                {kpi.value}
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Last 14 Days Revenue</h3>
          <span className="text-xs text-slate-500">
            Avg. Order: {formatMinorMoney(data.avgOrderMinor, data.currency)}
          </span>
        </div>
        <div className="flex items-end gap-2 h-40">
          {data.dailySeries.map((day: any) => {
            const pct = Math.max(day.revenueMinor > 0 ? 8 : 2, Math.round((day.revenueMinor / maxRev) * 100));
            return (
              <div key={day.date} className="flex-1 flex flex-col items-center gap-1.5 group">
                <div
                  title={`${day.date}: ${formatMinorMoney(day.revenueMinor, data.currency)} (${day.orders} orders)`}
                  className={`w-full rounded-t-md transition-all ${
                    day.revenueMinor > 0
                      ? 'bg-blue-600 group-hover:bg-blue-500'
                      : 'bg-slate-200 dark:bg-slate-800'
                  }`}
                  style={{ height: `${pct}%` }}
                />
                <span className="text-[9px] text-slate-400 font-mono">
                  {day.date.slice(5)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Top Products</h3>
          {data.topProducts.length === 0 ? (
            <p className="text-xs text-slate-500">No paid product orders yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.topProducts.map((p: any) => (
                <div key={p.name} className="flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{p.name}</div>
                    <div className="text-slate-400">{p.units} units sold</div>
                  </div>
                  <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatMinorMoney(p.revenueMinor, data.currency)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Order Fulfillment Status</h3>
          <div className="grid grid-cols-2 gap-3 text-xs">
            {['Pending', 'Processing', 'Dispatched', 'Delivered', 'Cancelled'].map((status) => (
              <div
                key={status}
                className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800 px-3 py-2"
              >
                <span className="text-slate-600 dark:text-slate-300">{status}</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {data.statusBreakdown?.[status] || 0}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
