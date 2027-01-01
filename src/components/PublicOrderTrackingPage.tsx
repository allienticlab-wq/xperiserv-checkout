import React, { useEffect, useState } from 'react';
import {
  Package,
  Truck,
  CheckCircle2,
  Clock,
  XCircle,
  Search,
  ExternalLink,
  MapPin,
  ArrowLeft,
  ShieldCheck,
} from 'lucide-react';

interface TrackingTimelineItem {
  status: string;
  message: string;
  timestamp: string;
}

interface PublicTrackingData {
  orderType?: 'MERCHANT_ORDER' | 'PLAN_ORDER';
  orderNumber: string;
  trackingCode: string;
  businessName: string;
  brandAccentColor: string;
  brandLogoUrl: string | null;
  recipientFirstName: string;
  destinationCity: string | null;
  paymentStatus: string;
  orderStatus: string;
  courierName: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  items: Array<{ name: string; quantity: number; unitPriceMinor: number }>;
  subtotalMinor?: number;
  taxMinor?: number;
  totalMinor: number;
  currency: string;
  invoiceNumber?: string | null;
  hasGstInvoice?: boolean;
  gstApplied?: boolean;
  timeline: TrackingTimelineItem[];
  createdAt: string | null;
  updatedAt: string | null;
}

const STEPS = [
  { key: 'Pending', label: 'Order Placed', icon: Clock },
  { key: 'Processing', label: 'Processing', icon: Package },
  { key: 'Dispatched', label: 'Dispatched', icon: Truck },
  { key: 'Delivered', label: 'Delivered', icon: CheckCircle2 },
];

function formatMoney(minor: number, currency: string) {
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

function getStepIndex(status: string) {
  const idx = STEPS.findIndex((s) => s.key.toLowerCase() === String(status || '').toLowerCase());
  return idx >= 0 ? idx : 0;
}

export function PublicOrderTrackingPage({ initialCode }: { initialCode: string }) {
  const [inputCode, setInputCode] = useState(initialCode || '');
  const [activeCode, setActiveCode] = useState(initialCode || '');
  const [data, setData] = useState<PublicTrackingData | null>(null);
  const [loading, setLoading] = useState(Boolean(initialCode));
  const [error, setError] = useState('');

  const fetchTracking = async (code: string) => {
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) return;
    setLoading(true);
    setError('');
    setData(null);
    try {
      const res = await fetch(`/api/v1/track/${encodeURIComponent(trimmed)}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Order tracking code not found.');
      } else {
        setData(json.tracking);
      }
    } catch {
      setError('Unable to reach order tracking service. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeCode) {
      fetchTracking(activeCode);
    }
  }, [activeCode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inputCode.trim().toUpperCase();
    if (!cleaned) return;
    window.history.replaceState({}, '', `/track/${encodeURIComponent(cleaned)}`);
    setActiveCode(cleaned);
  };

  const accent = data?.brandAccentColor || '#2563EB';
  const cancelled = data?.orderStatus === 'Cancelled';
  const currentStep = data ? getStepIndex(data.orderStatus) : 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-lg text-white font-bold text-sm"
              style={{ backgroundColor: accent }}
            >
              {(data?.businessName || 'A').charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900">
                {data?.businessName || 'Order Tracking'}
              </div>
              <div className="text-xs text-slate-500">Secure Order Status Page</div>
            </div>
          </div>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Track your order</h1>
          <p className="mt-1 text-sm text-slate-500">
            Track both <span className="font-medium text-slate-700">store orders</span> (<span className="font-mono text-xs">TRK-...</span> / <span className="font-mono text-xs">ORD-M-...</span>) and <span className="font-medium text-slate-700">subscription plan orders</span> (<span className="font-mono text-xs">ORD-...</span> / <span className="font-mono text-xs">SUB-...</span> / Invoice No.).
          </p>
          <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={inputCode}
                onChange={(e) => setInputCode(e.target.value)}
                placeholder="Enter TRK-..., ORD-..., SUB-..., or Invoice Number"
                className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {loading ? 'Checking…' : 'Track Order'}
            </button>
          </form>
        </div>

        {loading && (
          <div className="mt-6 rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            Fetching latest order status…
          </div>
        )}

        {!loading && error && (
          <div className="mt-6 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
            <XCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <div className="font-semibold">Unable to locate order</div>
              <div className="mt-0.5 text-red-600">{error}</div>
            </div>
          </div>
        )}

        {!loading && data && (
          <div className="mt-6 space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Order Number
                  </div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                    {data.orderNumber}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Tracking Code: <span className="font-mono font-medium text-slate-700">{data.trackingCode}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      data.paymentStatus === 'Paid'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border border-amber-200'
                    }`}
                  >
                    Payment: {data.paymentStatus}
                  </span>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      cancelled
                        ? 'bg-red-50 text-red-700 border border-red-200'
                        : data.orderStatus === 'Delivered'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-blue-50 text-blue-700 border border-blue-200'
                    }`}
                  >
                    {data.orderStatus}
                  </span>
                </div>
              </div>

              {cancelled ? (
                <div className="mt-5 flex items-center gap-2 rounded-lg bg-red-50 p-4 text-sm text-red-700">
                  <XCircle className="h-5 w-5 shrink-0" />
                  <span>This order has been cancelled. Contact {data.businessName} for assistance.</span>
                </div>
              ) : (
                <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {(data.orderType === 'PLAN_ORDER'
                    ? [
                        { key: 'Pending', label: 'Order Created', icon: Clock },
                        { key: 'Processing', label: 'Payment Verified', icon: Package },
                        { key: 'Dispatched', label: 'Provisioning', icon: Truck },
                        { key: 'Delivered', label: 'Plan Active', icon: CheckCircle2 },
                      ]
                    : STEPS
                  ).map((step, idx) => {
                    const Icon = step.icon;
                    const done = idx <= currentStep;
                    return (
                      <div key={step.key} className="flex flex-col items-center text-center">
                        <div
                          className={`flex h-10 w-10 items-center justify-center rounded-full border-2 ${
                            done
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 bg-white text-slate-400'
                          }`}
                        >
                          <Icon className="h-5 w-5" />
                        </div>
                        <div
                          className={`mt-2 text-xs font-semibold ${
                            done ? 'text-slate-900' : 'text-slate-400'
                          }`}
                        >
                          {step.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-6 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-3">
                <div>
                  <div className="text-xs font-medium text-slate-500">Recipient</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {data.recipientFirstName}
                  </div>
                  {data.destinationCity && (
                    <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3.5 w-3.5" />
                      {data.destinationCity}
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-xs font-medium text-slate-500">
                    {data.orderType === 'PLAN_ORDER' ? 'Delivery / Invoice' : 'Courier'}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {data.courierName || 'Not assigned yet'}
                  </div>
                  {data.trackingNumber && (
                    <div className="mt-0.5 font-mono text-xs text-slate-600">
                      {data.orderType === 'PLAN_ORDER' ? `Ref: ${data.trackingNumber}` : `AWB: ${data.trackingNumber}`}
                    </div>
                  )}
                </div>
                <div className="sm:text-right">
                  {data.orderType === 'PLAN_ORDER' && data.hasGstInvoice ? (
                    <a
                      href="/account"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      Get GST Invoice in Account
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ) : data.trackingUrl ? (
                    <a
                      href={data.trackingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      Open Courier Tracking
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ) : (
                    <div className="text-xs text-slate-400">
                      Courier link will appear once dispatched.
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-sm font-bold text-slate-900">Order Summary</h2>
                <div className="mt-4 space-y-3">
                  {data.items.map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between text-sm">
                      <div>
                        <div className="font-medium text-slate-900">{item.name}</div>
                        <div className="text-xs text-slate-500">Qty: {item.quantity}</div>
                      </div>
                      <div className="font-medium text-slate-900">
                        {formatMoney(item.unitPriceMinor * item.quantity, data.currency)}
                      </div>
                    </div>
                  ))}
                  {data.orderType === 'PLAN_ORDER' && (data.taxMinor || 0) > 0 && (
                    <div className="space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
                      <div className="flex justify-between">
                        <span>Taxable Subtotal</span>
                        <span className="font-mono">{formatMoney(data.subtotalMinor || 0, data.currency)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>GST {data.gstApplied ? '(B2B GSTIN Attached)' : '(Tax Invoice)'}</span>
                        <span className="font-mono">{formatMoney(data.taxMinor || 0, data.currency)}</span>
                      </div>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-sm font-bold text-slate-900">
                    <span>Total Paid</span>
                    <span>{formatMoney(data.totalMinor, data.currency)}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-sm font-bold text-slate-900">Shipment Timeline</h2>
                <div className="mt-4 space-y-4">
                  {data.timeline.length === 0 ? (
                    <p className="text-xs text-slate-500">Order updates will appear here.</p>
                  ) : (
                    [...data.timeline].reverse().map((entry, idx) => (
                      <div key={idx} className="flex gap-3">
                        <div className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-blue-600" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900">{entry.status}</div>
                          <div className="text-xs text-slate-600">{entry.message}</div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {new Date(entry.timestamp).toLocaleString()}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2 text-xs text-slate-400">
              <ShieldCheck className="h-4 w-4 text-slate-400" />
              <span>Privacy-protected tracking · Personal contact details are hidden</span>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
