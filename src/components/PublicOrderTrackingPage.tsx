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
  FileText,
  Printer,
  RotateCcw,
  X,
  AlertCircle,
} from 'lucide-react';

interface TrackingTimelineItem {
  status: string;
  message: string;
  timestamp: string;
}

interface RefundRequestInfo {
  requestCode: string;
  requestType: 'REFUND' | 'RETURN' | string;
  status: string;
  reason: string;
  resolutionNote: string | null;
  createdAt: string | null;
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
  refundRequest?: RefundRequestInfo | null;
  timeline: TrackingTimelineItem[];
  createdAt: string | null;
  updatedAt: string | null;
}

interface PublicInvoiceData {
  invoiceNumber: string;
  issuedAt: string;
  isTaxInvoice: boolean;
  currency: string;
  orderNumber: string;
  trackingCode: string;
  paymentStatus: string;
  orderStatus: string;
  gatewayCode: string;
  seller: {
    legalName: string;
    brandName: string;
    gstin: string | null;
    address: string | null;
    email: string | null;
    logoUrl: string | null;
    accentColor: string;
  };
  buyer: {
    name: string;
    email: string | null;
    mobile: string | null;
    address: string | null;
    city: string | null;
  };
  items: Array<{
    name: string;
    quantity: number;
    unitPriceMinor: number;
    lineTotalMinor: number;
  }>;
  summary: {
    subtotalMinor: number;
    discountMinor: number;
    taxRatePercent: number;
    taxableMinor: number;
    cgstMinor: number;
    sgstMinor: number;
    taxTotalMinor: number;
    grandTotalMinor: number;
  };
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

  // Invoice Modal
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoiceError, setInvoiceError] = useState('');
  const [invoiceData, setInvoiceData] = useState<PublicInvoiceData | null>(null);

  // Refund / Return Modal
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundType, setRefundType] = useState<'REFUND' | 'RETURN'>('REFUND');
  const [refundEmail, setRefundEmail] = useState('');
  const [refundReason, setRefundReason] = useState('Item arrived damaged or defective');
  const [refundNote, setRefundNote] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundError, setRefundError] = useState('');
  const [refundSuccess, setRefundSuccess] = useState('');

  const fetchTracking = async (code: string) => {
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) return;
    setLoading(true);
    setError('');
    setData(null);
    setRefundSuccess('');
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

  const openInvoice = async () => {
    const code = data?.trackingCode || activeCode;
    if (!code) return;
    setInvoiceOpen(true);
    setInvoiceLoading(true);
    setInvoiceError('');
    setInvoiceData(null);
    try {
      const res = await fetch(`/api/v1/track/${encodeURIComponent(code)}/invoice`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to load invoice for this order.');
      setInvoiceData(json.invoice);
    } catch (err: any) {
      setInvoiceError(err.message || 'Unable to fetch invoice.');
    } finally {
      setInvoiceLoading(false);
    }
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = data?.trackingCode || activeCode;
    if (!code) return;
    setRefundBusy(true);
    setRefundError('');
    try {
      const res = await fetch(`/api/v1/track/${encodeURIComponent(code)}/request-refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buyerEmail: refundEmail.trim(),
          requestType: refundType,
          reason: refundReason.trim(),
          buyerNote: refundNote.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not submit request.');
      setRefundOpen(false);
      setRefundEmail('');
      setRefundNote('');
      setRefundSuccess(
        `Request ${json.request?.requestCode || ''} submitted. The seller will review it shortly.`
      );
      await fetchTracking(code);
    } catch (err: any) {
      setRefundError(err.message || 'Failed to submit refund/return request.');
    } finally {
      setRefundBusy(false);
    }
  };

  const accent = data?.brandAccentColor || '#2563EB';
  const cancelled = data?.orderStatus === 'Cancelled';
  const currentStep = data ? getStepIndex(data.orderStatus) : 0;
  const canRequestRefund =
    data?.orderType === 'MERCHANT_ORDER' &&
    data.paymentStatus !== 'Refunded' &&
    !cancelled &&
    (!data.refundRequest || data.refundRequest.status === 'Rejected');

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            {data?.brandLogoUrl ? (
              <img
                src={data.brandLogoUrl}
                alt={data.businessName}
                className="h-9 w-9 rounded-lg object-contain border border-slate-200 bg-white p-0.5"
              />
            ) : (
              <div
                className="flex h-9 w-9 items-center justify-center rounded-lg text-white font-bold text-sm"
                style={{ backgroundColor: accent }}
              >
                {(data?.businessName || 'A').charAt(0).toUpperCase()}
              </div>
            )}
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

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 print:hidden">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Track your order</h1>
          <p className="mt-1 text-sm text-slate-500">
            Track both <span className="font-medium text-slate-700">store orders</span> (
            <span className="font-mono text-xs">TRK-...</span> /{' '}
            <span className="font-mono text-xs">ORD-M-...</span>) and{' '}
            <span className="font-medium text-slate-700">subscription plan orders</span> (
            <span className="font-mono text-xs">ORD-...</span> /{' '}
            <span className="font-mono text-xs">SUB-...</span> / Invoice No.) in one place.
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

        {refundSuccess && (
          <div className="mt-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{refundSuccess}</span>
          </div>
        )}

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
                    Tracking Code:{' '}
                    <span className="font-mono font-medium text-slate-700">{data.trackingCode}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold border ${
                      data.paymentStatus === 'Paid'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : data.paymentStatus === 'Refunded'
                          ? 'bg-slate-100 text-slate-700 border-slate-300'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}
                  >
                    Payment: {data.paymentStatus}
                  </span>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold border ${
                      cancelled
                        ? 'bg-red-50 text-red-700 border-red-200'
                        : data.orderStatus === 'Delivered'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-blue-50 text-blue-700 border-blue-200'
                    }`}
                  >
                    {data.orderStatus}
                  </span>
                </div>
              </div>

              {cancelled ? (
                <div className="mt-5 flex items-center gap-2 rounded-lg bg-red-50 p-4 text-sm text-red-700">
                  <XCircle className="h-5 w-5 shrink-0" />
                  <span>
                    This order has been cancelled. Contact {data.businessName} for assistance.
                  </span>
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

              {/* Existing Refund/Return Status Banner */}
              {data.refundRequest && (
                <div
                  className={`mt-6 rounded-xl border p-4 text-xs ${
                    data.refundRequest.status === 'Refunded'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : data.refundRequest.status === 'Rejected'
                        ? 'border-rose-200 bg-rose-50 text-rose-900'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
                      {data.refundRequest.requestType === 'RETURN' ? 'Return' : 'Refund'} Request{' '}
                      <span className="font-mono">{data.refundRequest.requestCode}</span>
                    </span>
                    <span className="rounded-md bg-white/80 px-2 py-0.5 font-semibold border border-current/15">
                      {data.refundRequest.status}
                    </span>
                  </div>
                  <div className="mt-1 opacity-90">Reason: {data.refundRequest.reason}</div>
                  {data.refundRequest.resolutionNote && (
                    <div className="mt-1 font-medium">
                      Seller note: {data.refundRequest.resolutionNote}
                    </div>
                  )}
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
                      {data.orderType === 'PLAN_ORDER'
                        ? `Ref: ${data.trackingNumber}`
                        : `AWB: ${data.trackingNumber}`}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  {data.hasGstInvoice && (
                    <button
                      type="button"
                      onClick={openInvoice}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      GST Invoice
                    </button>
                  )}
                  {canRequestRefund && (
                    <button
                      type="button"
                      onClick={() => {
                        setRefundError('');
                        setRefundOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Return / Refund
                    </button>
                  )}
                  {data.trackingUrl && (
                    <a
                      href={data.trackingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      Track Courier
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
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
                        <span className="font-mono">
                          {formatMoney(data.subtotalMinor || 0, data.currency)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>GST {data.gstApplied ? '(B2B GSTIN Attached)' : '(Tax Invoice)'}</span>
                        <span className="font-mono">
                          {formatMoney(data.taxMinor || 0, data.currency)}
                        </span>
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

      {/* Public Privacy-Safe GST Invoice Modal */}
      {invoiceOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs print:static print:bg-white print:p-0">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl print:max-h-none print:max-w-none print:rounded-none print:border-0 print:shadow-none">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 print:hidden">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  {invoiceData?.isTaxInvoice ? 'GST Tax Invoice' : 'Order Receipt'}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {invoiceData && (
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print / Save PDF
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInvoiceOpen(false)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                  aria-label="Close invoice"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="p-8 text-xs text-slate-700">
              {invoiceLoading && (
                <div className="py-12 text-center text-sm text-slate-500">Generating invoice…</div>
              )}
              {invoiceError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{invoiceError}</span>
                </div>
              )}
              {invoiceData && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
                    <div className="space-y-1.5 max-w-sm">
                      {invoiceData.seller.logoUrl && (
                        <img
                          src={invoiceData.seller.logoUrl}
                          alt={invoiceData.seller.brandName}
                          className="h-9 w-auto object-contain mb-2"
                        />
                      )}
                      <div className="text-base font-bold text-slate-900">
                        {invoiceData.seller.legalName}
                      </div>
                      {invoiceData.seller.address && (
                        <div className="text-[11px] text-slate-500 whitespace-pre-line">
                          {invoiceData.seller.address}
                        </div>
                      )}
                      {invoiceData.seller.email && (
                        <div className="text-[11px] text-slate-600">{invoiceData.seller.email}</div>
                      )}
                      {invoiceData.seller.gstin && (
                        <div className="font-mono text-[11px] font-semibold text-slate-900 pt-0.5">
                          GSTIN: {invoiceData.seller.gstin}
                        </div>
                      )}
                    </div>

                    <div className="text-right space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-widest text-blue-700">
                        {invoiceData.isTaxInvoice ? 'Tax Invoice' : 'Invoice / Receipt'}
                      </div>
                      <div className="font-mono text-lg font-bold text-slate-900">
                        {invoiceData.invoiceNumber}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Date: {new Date(invoiceData.issuedAt).toLocaleDateString('en-IN')}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        Order: {invoiceData.orderNumber}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Billed To
                      </div>
                      <div className="text-sm font-semibold text-slate-900">
                        {invoiceData.buyer.name}
                      </div>
                      {invoiceData.buyer.city && (
                        <div className="text-[11px] text-slate-500">{invoiceData.buyer.city}</div>
                      )}
                      {invoiceData.buyer.address && (
                        <div className="text-[11px] font-mono text-slate-600">
                          {invoiceData.buyer.address}
                        </div>
                      )}
                      <div className="text-[10px] text-slate-400">
                        Contact details hidden for buyer privacy
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Reference
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Tracking Code:{' '}
                        <span className="font-mono font-semibold text-slate-900">
                          {invoiceData.trackingCode}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Payment Status:{' '}
                        <span className="font-semibold text-slate-900">
                          {invoiceData.paymentStatus}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Fulfillment:{' '}
                        <span className="font-semibold text-slate-900">
                          {invoiceData.orderStatus}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="overflow-hidden rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Item</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Qty</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Unit Price</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {invoiceData.items.map((item, idx) => (
                          <tr key={idx}>
                            <td className="px-4 py-3 font-medium text-slate-900">{item.name}</td>
                            <td className="px-4 py-3 text-right font-mono">{item.quantity}</td>
                            <td className="px-4 py-3 text-right font-mono">
                              {formatMoney(item.unitPriceMinor, invoiceData.currency)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                              {formatMoney(item.lineTotalMinor, invoiceData.currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex justify-end">
                    <div className="w-full max-w-xs space-y-2 text-xs">
                      {invoiceData.summary.discountMinor > 0 && (
                        <div className="flex justify-between text-slate-500">
                          <span>Discount</span>
                          <span className="font-mono">
                            -{formatMoney(invoiceData.summary.discountMinor, invoiceData.currency)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between text-slate-600">
                        <span>{invoiceData.isTaxInvoice ? 'Taxable Value' : 'Subtotal'}</span>
                        <span className="font-mono">
                          {formatMoney(invoiceData.summary.taxableMinor, invoiceData.currency)}
                        </span>
                      </div>
                      {invoiceData.isTaxInvoice && (
                        <>
                          <div className="flex justify-between text-slate-600">
                            <span>CGST ({invoiceData.summary.taxRatePercent / 2}%)</span>
                            <span className="font-mono">
                              {formatMoney(invoiceData.summary.cgstMinor, invoiceData.currency)}
                            </span>
                          </div>
                          <div className="flex justify-between text-slate-600">
                            <span>SGST ({invoiceData.summary.taxRatePercent / 2}%)</span>
                            <span className="font-mono">
                              {formatMoney(invoiceData.summary.sgstMinor, invoiceData.currency)}
                            </span>
                          </div>
                        </>
                      )}
                      <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                        <span>Grand Total</span>
                        <span className="font-mono">
                          {formatMoney(invoiceData.summary.grandTotalMinor, invoiceData.currency)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-4 text-center text-[10px] text-slate-400">
                    Computer-generated invoice issued by {invoiceData.seller.legalName}. No signature required.
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Refund / Return Request Modal */}
      {refundOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs print:hidden">
          <form
            onSubmit={handleRefundSubmit}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Request Return or Refund</h3>
                <p className="text-xs text-slate-500">Order {data?.orderNumber}</p>
              </div>
              <button
                type="button"
                onClick={() => setRefundOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {refundError && (
              <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{refundError}</span>
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Request Type</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['REFUND', 'RETURN'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setRefundType(t)}
                      className={`rounded-lg border px-3 py-2 font-semibold transition-colors ${
                        refundType === t
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {t === 'REFUND' ? 'Refund' : 'Return Item'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  Checkout Email (for verification) *
                </label>
                <input
                  type="email"
                  required
                  value={refundEmail}
                  onChange={(e) => setRefundEmail(e.target.value)}
                  placeholder="Email used when placing the order"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">Reason *</label>
                <select
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 outline-none focus:border-blue-600"
                >
                  <option value="Item arrived damaged or defective">
                    Item arrived damaged or defective
                  </option>
                  <option value="Wrong item or size received">Wrong item or size received</option>
                  <option value="Order not delivered / delayed">Order not delivered / delayed</option>
                  <option value="Duplicate payment or billing issue">
                    Duplicate payment or billing issue
                  </option>
                  <option value="Changed my mind">Changed my mind</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  Additional Details (optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={800}
                  value={refundNote}
                  onChange={(e) => setRefundNote(e.target.value)}
                  placeholder="Describe the issue briefly for the seller..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRefundOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={refundBusy}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {refundBusy ? 'Submitting…' : 'Submit Request'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
