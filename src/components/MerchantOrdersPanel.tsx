import React, { useEffect, useState } from 'react';
import {
  ShoppingBag,
  Truck,
  Search,
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
  X,
  FileText,
  Download,
  RotateCcw,
} from 'lucide-react';
import {
  SubscriptionGateBanner,
  WorkspaceEntitlements,
  formatMinorMoney,
} from './MerchantInsightsPanels.tsx';
import { MerchantInvoiceModal } from './MerchantInvoiceModal.tsx';

interface OrderItem {
  id: number;
  orderNumber: string;
  trackingCode: string;
  customerName: string;
  customerEmail: string;
  customerMobile: string | null;
  shippingCity: string | null;
  items: Array<{ name: string; quantity: number; unitPriceMinor: number }>;
  totalMinor: number;
  currency: string;
  gatewayCode: string;
  paymentStatus: string;
  orderStatus: string;
  courierName: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  notes: string | null;
  timeline: Array<{ status: string; message: string; timestamp: string }>;
  createdAt: string;
}

const STATUS_OPTIONS = ['Pending', 'Processing', 'Dispatched', 'Delivered', 'Cancelled'];

export function MerchantOrdersPanel({
  token,
  entitlements,
  trackingFocus = false,
  onUpgrade,
}: {
  token: string;
  entitlements: WorkspaceEntitlements | null;
  trackingFocus?: boolean;
  onUpgrade: () => void;
}) {
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [refundRequests, setRefundRequests] = useState<any[]>([]);
  const [updatingRefundId, setUpdatingRefundId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [selected, setSelected] = useState<OrderItem | null>(null);
  const [invoiceOrderId, setInvoiceOrderId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const [editForm, setEditForm] = useState({
    orderStatus: 'Processing',
    courierName: '',
    trackingNumber: '',
    trackingUrl: '',
    notes: '',
    timelineMessage: '',
  });

  const loadOrders = async (search = query) => {
    setLoading(true);
    setError('');
    try {
      const [res, rRes] = await Promise.all([
        fetch(
          `/api/v1/account/merchant/orders${search ? `?q=${encodeURIComponent(search)}` : ''}`,
          { headers: { Authorization: `Bearer ${token}` } }
        ),
        fetch('/api/v1/account/merchant/refund-requests', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load orders');
      setOrders(json.orders || []);
      if (rRes.ok) {
        const rJson = await rRes.json();
        setRefundRequests(rJson.requests || []);
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await fetch('/api/v1/account/merchant/export/orders.csv', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(e.message || 'Could not export orders CSV');
    }
  };

  const handleRefundAction = async (reqId: number, status: 'Approved' | 'Rejected' | 'Refunded') => {
    setUpdatingRefundId(reqId);
    setError('');
    try {
      const res = await fetch(`/api/v1/account/merchant/refund-requests/${reqId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update refund request');
      setNotice(`Refund request updated to ${status}.`);
      await loadOrders();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setUpdatingRefundId(null);
    }
  };

  useEffect(() => {
    loadOrders('');
  }, [token]);

  const featureAllowed = trackingFocus
    ? Boolean(entitlements?.features.order_tracking)
    : Boolean(entitlements?.features.orders);

  if (entitlements && !featureAllowed) {
    return (
      <SubscriptionGateBanner
        featureName={trackingFocus ? 'Customer Order Tracking' : 'Order Management'}
        reason={entitlements.reason}
        planName={entitlements.subscription?.planName}
        onUpgrade={onUpgrade}
      />
    );
  }

  const openEditor = (ord: OrderItem) => {
    setSelected(ord);
    setEditForm({
      orderStatus: ord.orderStatus,
      courierName: ord.courierName || '',
      trackingNumber: ord.trackingNumber || '',
      trackingUrl: ord.trackingUrl || '',
      notes: ord.notes || '',
      timelineMessage: '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/v1/account/merchant/orders/${selected.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(editForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not update order');
      setSelected(null);
      setNotice(`Order ${selected.orderNumber} updated.`);
      await loadOrders();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const copyTrackingLink = async (trackingCode: string) => {
    const url = `${window.location.origin}/track/${trackingCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(trackingCode);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            {trackingFocus ? (
              <Truck className="h-5 w-5 text-blue-600" />
            ) : (
              <ShoppingBag className="h-5 w-5 text-blue-600" />
            )}
            {trackingFocus ? 'Order Tracking & Dispatch' : 'Orders'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {trackingFocus
              ? 'Assign courier & tracking numbers and share privacy-safe customer tracking links.'
              : 'Orders generated exclusively from your private checkout links and sessions.'}
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadOrders(query);
          }}
          className="flex items-center gap-2"
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search order, customer, AWB"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Search
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            title="Export orders to CSV"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              loadOrders('');
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300"
            title="Refresh orders"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-700">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading orders…</div>
        ) : orders.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <ShoppingBag className="mx-auto h-7 w-7 text-slate-400" />
            <div className="text-sm font-semibold text-slate-900 dark:text-white">No orders found</div>
            <p className="text-xs text-slate-500">
              Completed private checkouts automatically create orders with unique tracking codes.
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500 uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 font-semibold">Order / Tracking</th>
                <th className="px-4 py-3 font-semibold">Customer</th>
                <th className="px-4 py-3 font-semibold">Items</th>
                <th className="px-4 py-3 font-semibold">Total</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Courier</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {orders.map((ord) => (
                <tr key={ord.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-mono text-[11px]">
                    <div className="font-semibold text-slate-900 dark:text-white">{ord.orderNumber}</div>
                    <div className="text-slate-400">{ord.trackingCode}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 dark:text-white">{ord.customerName}</div>
                    <div className="text-[11px] text-slate-400">{ord.customerEmail}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300 max-w-[180px] truncate">
                    {ord.items.map((it) => `${it.name} (x${it.quantity})`).join(', ') || 'Order'}
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">
                    <div>{formatMinorMoney(ord.totalMinor, ord.currency)}</div>
                    <div className={`text-[10px] font-sans ${ord.paymentStatus === 'Paid' ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {ord.paymentStatus}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        ord.orderStatus === 'Delivered'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                          : ord.orderStatus === 'Cancelled'
                            ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'
                            : 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400'
                      }`}
                    >
                      {ord.orderStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300 text-[11px]">
                    {ord.courierName ? (
                      <div>
                        <div className="font-medium">{ord.courierName}</div>
                        <div className="font-mono text-slate-400">{ord.trackingNumber || '—'}</div>
                      </div>
                    ) : (
                      <span className="text-slate-400">Unassigned</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyTrackingLink(ord.trackingCode)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                        title="Copy customer tracking URL"
                      >
                        {copiedCode === ord.trackingCode ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <a
                        href={`/track/${ord.trackingCode}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                        title="Open public tracking page"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => setInvoiceOrderId(ord.id)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                        title="View / Print GST Invoice"
                      >
                        <FileText className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditor(ord)}
                        className="rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                      >
                        Manage
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Manage {selected.orderNumber}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Public tracking code: <span className="font-mono">{selected.trackingCode}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3.5 text-xs">
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Order Status</span>
                <select
                  value={editForm.orderStatus}
                  onChange={(e) => setEditForm({ ...editForm, orderStatus: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                >
                  {STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Courier Name</span>
                  <input
                    value={editForm.courierName}
                    onChange={(e) => setEditForm({ ...editForm, courierName: e.target.value })}
                    placeholder="e.g. Delhivery, BlueDart"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Tracking / AWB Number</span>
                  <input
                    value={editForm.trackingNumber}
                    onChange={(e) => setEditForm({ ...editForm, trackingNumber: e.target.value })}
                    placeholder="e.g. 1234567890"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Courier Tracking URL</span>
                <input
                  value={editForm.trackingUrl}
                  onChange={(e) => setEditForm({ ...editForm, trackingUrl: e.target.value })}
                  placeholder="https://courier.example.com/track/..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Customer Update Note (optional)
                </span>
                <input
                  value={editForm.timelineMessage}
                  onChange={(e) => setEditForm({ ...editForm, timelineMessage: e.target.value })}
                  placeholder="Shown on public tracking timeline"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Internal Merchant Notes (private)
                </span>
                <textarea
                  rows={2}
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </label>

              <div className="space-y-2 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3">
                <div className="font-semibold text-slate-700 dark:text-slate-200">Order History</div>
                {selected.timeline.length === 0 ? (
                  <p className="text-[11px] text-slate-400">No history entries yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {[...selected.timeline].reverse().map((ev, idx) => (
                      <div key={idx} className="text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="font-semibold text-slate-900 dark:text-white">{ev.status}</span> —{' '}
                        {ev.message}{' '}
                        <span className="text-slate-400">
                          ({new Date(ev.timestamp).toLocaleString()})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-blue-600 px-5 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {saving ? 'Updating…' : 'Save Update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Refund & Return Requests Queue */}
      {!trackingFocus && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3">
            <div className="flex items-center gap-2">
              <RotateCcw className="h-4 w-4 text-blue-600" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Refund &amp; Return Requests ({refundRequests.length})
              </h3>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Submitted by buyers from the public tracking page
            </span>
          </div>

          {refundRequests.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No refund or return requests submitted yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Request / Order</th>
                    <th className="px-4 py-2.5 font-semibold">Type &amp; Reason</th>
                    <th className="px-4 py-2.5 font-semibold">Amount</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {refundRequests.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono text-[11px]">
                        <div className="font-semibold text-slate-900 dark:text-white">{r.requestCode}</div>
                        <div className="text-slate-400">{r.orderNumber} · {r.customerName}</div>
                      </td>
                      <td className="px-4 py-3 max-w-xs">
                        <div className="font-semibold text-slate-900 dark:text-white">{r.requestType} — {r.reason}</div>
                        {r.buyerNote && <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{r.buyerNote}</div>}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">
                        {formatMinorMoney(r.requestedAmountMinor, r.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            r.status === 'Refunded' || r.status === 'Approved'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                              : r.status === 'Rejected'
                                ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {r.status === 'Pending' && (
                            <>
                              <button
                                type="button"
                                disabled={updatingRefundId === r.id}
                                onClick={() => handleRefundAction(r.id, 'Approved')}
                                className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={updatingRefundId === r.id}
                                onClick={() => handleRefundAction(r.id, 'Rejected')}
                                className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                              >
                                Reject
                              </button>
                            </>
                          )}
                          {(r.status === 'Pending' || r.status === 'Approved') && (
                            <button
                              type="button"
                              disabled={updatingRefundId === r.id}
                              onClick={() => handleRefundAction(r.id, 'Refunded')}
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              Mark Refunded
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {invoiceOrderId !== null && (
        <MerchantInvoiceModal
          token={token}
          orderId={invoiceOrderId}
          onClose={() => setInvoiceOrderId(null)}
        />
      )}
    </div>
  );
}
