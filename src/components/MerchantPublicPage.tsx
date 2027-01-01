import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  Minus,
  Plus,
  CreditCard,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';

interface MerchantPublicPageProps {
  slug: string;
}

function formatMoney(minor: number, currency: string) {
  const val = (minor || 0) / 100;
  return currency === 'USD'
    ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(val)
    : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(val);
}

export const MerchantPublicPage: React.FC<MerchantPublicPageProps> = ({ slug }) => {
  const [loading, setLoading] = useState(true);
  const [pageData, setPageData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<any | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [customAmount, setCustomAmount] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountMinor: number; label: string } | null>(null);
  const [couponMsg, setCouponMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [fieldValues, setFieldValues] = useState<Record<string, any>>({});

  useEffect(() => {
    setLoading(true);
    setError(null);
    fetch(`/api/v1/merchant-page/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || 'Payment page not found.');
        return d;
      })
      .then((d) => {
        setPageData(d);
        if (d?.page?.pricingMode === 'CUSTOMER_AMOUNT') {
          setCustomAmount(String(Math.max(10, Math.round((d.page.minAmountMinor || 50000) / 100))));
        }
      })
      .catch((err) => setError(err.message || 'Could not load payment page.'))
      .finally(() => setLoading(false));
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F7F9] flex items-center justify-center p-6 text-sm text-slate-500">
        Loading payment page...
      </div>
    );
  }

  if (error && !pageData) {
    return (
      <div className="min-h-screen bg-[#F5F7F9] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
          <h1 className="font-display text-lg font-semibold text-slate-900">Unavailable</h1>
          <p className="text-xs text-slate-500">{error}</p>
        </div>
      </div>
    );
  }

  const page = pageData.page;
  const merchant = pageData.merchant;
  const accent = page.accentColor || '#2563EB';
  const subtotalMinor =
    page.pricingMode === 'CUSTOMER_AMOUNT'
      ? Math.max(0, Math.round(Number(customAmount || 0) * 100))
      : page.amountMinor * (page.allowQuantity && page.pricingMode === 'ONE_TIME' ? quantity : 1);
  const discountMinor = appliedCoupon ? Math.min(appliedCoupon.discountMinor, Math.max(0, subtotalMinor - 100)) : 0;
  const totalPayMinor = Math.max(0, subtotalMinor - discountMinor);

  const handleApplyCoupon = async () => {
    const code = couponCode.trim().toUpperCase();
    if (!code) return;
    setValidatingCoupon(true);
    setCouponMsg(null);
    try {
      const res = await fetch(`/api/v1/merchant-page/${encodeURIComponent(slug)}/validate-coupon`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          couponCode: code,
          quantity,
          customAmount: page.pricingMode === 'CUSTOMER_AMOUNT' ? Number(customAmount) : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.valid) {
        setAppliedCoupon(null);
        setCouponMsg({ ok: false, text: json.error || 'Coupon is not valid for this order.' });
      } else {
        setAppliedCoupon({
          code: json.code,
          discountMinor: Number(json.discountMinor || 0),
          label: json.label || json.code,
        });
        setCouponMsg({ ok: true, text: `${json.label} applied!` });
      }
    } catch {
      setCouponMsg({ ok: false, text: 'Could not validate coupon right now.' });
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/merchant-page/${encodeURIComponent(slug)}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          customerEmail,
          customerMobile,
          quantity,
          customAmount: page.pricingMode === 'CUSTOMER_AMOUNT' ? Number(customAmount) : undefined,
          couponCode: couponCode.trim() || undefined,
          customFieldValues: fieldValues,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not process payment');
      setReceipt(data.receipt);
    } catch (err: any) {
      setError(err.message || 'Payment failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7F9] flex flex-col items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-[0_20px_50px_-32px_rgba(15,23,42,0.22)]">
        {receipt ? (
          <div className="p-8 sm:p-12 text-center space-y-5">
            <div
              className="w-14 h-14 rounded-full mx-auto flex items-center justify-center"
              style={{ backgroundColor: `${accent}14`, color: accent }}
            >
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-semibold text-slate-900">
                Payment confirmed
              </h1>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                {receipt.thankYouMessage}
              </p>
            </div>
            <div className="max-w-sm mx-auto rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Reference</span>
                <span className="font-mono font-semibold text-slate-900">{receipt.paymentRef}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Order</span>
                <span className="font-mono text-slate-800">{receipt.orderNumber || receipt.orderReference}</span>
              </div>
              {receipt.trackingCode && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Tracking Code</span>
                  <span className="font-mono font-semibold text-blue-700">{receipt.trackingCode}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-slate-200">
                <span className="font-semibold text-slate-700">Paid</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatMoney(receipt.amountMinor, receipt.currency)}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {receipt.trackingPath && (
                <a
                  href={receipt.trackingPath}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  <span>Track Your Order</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              {receipt.redirectUrl && (
                <a
                  href={receipt.redirectUrl}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-white text-xs font-semibold"
                  style={{ backgroundColor: accent }}
                >
                  <span>Continue</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Summary Side */}
            <div className="md:col-span-5 bg-slate-50 border-b md:border-b-0 md:border-r border-slate-200 p-6 sm:p-8 space-y-6">
              <div className="flex items-center gap-3">
                {merchant.brandLogoUrl ? (
                  <img
                    src={merchant.brandLogoUrl}
                    alt={merchant.brandName}
                    referrerPolicy="no-referrer"
                    className="h-9 w-9 object-contain rounded-lg border border-slate-200 bg-white"
                  />
                ) : (
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center font-display font-bold text-white"
                    style={{ backgroundColor: accent }}
                  >
                    {(merchant.brandName[0] || 'M').toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="font-display text-sm font-semibold text-slate-900 truncate">
                    {merchant.brandName}
                  </div>
                  {merchant.customDomain && (
                    <div className="text-[11px] font-mono text-slate-500 truncate">
                      {merchant.customDomain}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
                  {page.pricingMode === 'RECURRING'
                    ? `${page.billingInterval === 'YEARLY' ? 'Yearly' : 'Monthly'} Subscription`
                    : page.pricingMode === 'CUSTOMER_AMOUNT'
                      ? 'Flexible Payment'
                      : 'One-Time Payment'}
                </div>
                <h1 className="font-display text-xl font-semibold text-slate-900 leading-snug">
                  {page.title}
                </h1>
                {page.description && (
                  <p className="text-xs text-slate-600 leading-relaxed">{page.description}</p>
                )}
              </div>

              <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2 text-xs">
                {discountMinor > 0 && (
                  <>
                    <div className="flex justify-between text-slate-500">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">{formatMoney(subtotalMinor, page.currency)}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700 font-medium">
                      <span>Coupon ({appliedCoupon?.code})</span>
                      <span className="font-mono tabular-nums">-{formatMoney(discountMinor, page.currency)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between font-semibold text-slate-900">
                  <span>{discountMinor > 0 ? 'Total Payable' : 'Amount'}</span>
                  <span className="font-mono text-base tabular-nums">
                    {formatMoney(totalPayMinor, page.currency)}
                    {page.pricingMode === 'RECURRING'
                      ? page.billingInterval === 'YEARLY'
                        ? ' / yr'
                        : ' / mo'
                      : ''}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 pt-1">
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>
                    Processed via {page.gatewayCode === 'ZOHO_PAYMENTS' ? 'Zoho Payments' : 'PayU India'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
                <span>
                  {merchant.whiteLabelActive
                    ? `Verified checkout for ${merchant.brandName}`
                    : 'Secured by Allientic Checkout · Support: support@allienticlab.in'}
                </span>
              </div>
            </div>

            {/* Form Side */}
            <form onSubmit={handleSubmit} className="md:col-span-7 p-6 sm:p-8 space-y-4 text-xs">
              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-700">
                  {error}
                </div>
              )}

              {page.pricingMode === 'CUSTOMER_AMOUNT' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Enter Amount ({page.currency})
                  </label>
                  <input
                    type="number"
                    required
                    min={page.minAmountMinor ? page.minAmountMinor / 100 : 1}
                    max={page.maxAmountMinor ? page.maxAmountMinor / 100 : undefined}
                    value={customAmount}
                    onChange={(e) => setCustomAmount(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-sm font-semibold text-slate-900 focus:bg-white focus:outline-none"
                  />
                </div>
              )}

              {page.pricingMode === 'ONE_TIME' && page.allowQuantity && (
                <div className="flex items-center justify-between py-2 border-b border-slate-100">
                  <span className="font-semibold text-slate-700">Quantity</span>
                  <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      className="p-1.5 text-slate-600 hover:text-slate-900"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-3 font-mono font-semibold tabular-nums">{quantity}</span>
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.min(50, q + 1))}
                      className="p-1.5 text-slate-600 hover:text-slate-900"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Email Address</label>
                  <input
                    type="email"
                    required
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Phone (optional)</label>
                <input
                  type="text"
                  value={customerMobile}
                  onChange={(e) => setCustomerMobile(e.target.value)}
                  placeholder="+91 98XXXXXXXX"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:bg-white focus:outline-none"
                />
              </div>

              {(page.customFields || []).map((f: any) => (
                <div key={f.id}>
                  {f.type === 'checkbox' ? (
                    <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                      <input
                        type="checkbox"
                        checked={Boolean(fieldValues[f.id])}
                        onChange={(e) =>
                          setFieldValues({ ...fieldValues, [f.id]: e.target.checked })
                        }
                        className="w-4 h-4 accent-blue-600"
                      />
                      <span>
                        {f.label}
                        {f.required ? ' *' : ''}
                      </span>
                    </label>
                  ) : (
                    <>
                      <label className="block font-medium text-slate-700 mb-1">
                        {f.label}
                        {f.required ? ' *' : ''}
                      </label>
                      <input
                        type={f.type}
                        required={f.required}
                        value={fieldValues[f.id] || ''}
                        onChange={(e) =>
                          setFieldValues({ ...fieldValues, [f.id]: e.target.value })
                        }
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:bg-white focus:outline-none"
                      />
                    </>
                  )}
                </div>
              ))}

              {page.hasCoupon && (
                <div className="space-y-1.5">
                  <label className="block font-medium text-slate-700">Coupon Code (optional)</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={couponCode}
                      onChange={(e) => {
                        setCouponCode(e.target.value.toUpperCase());
                        if (appliedCoupon) setAppliedCoupon(null);
                        if (couponMsg) setCouponMsg(null);
                      }}
                      placeholder="Enter promo code"
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-slate-900 focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={validatingCoupon || !couponCode.trim()}
                      onClick={handleApplyCoupon}
                      className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {validatingCoupon ? 'Checking…' : 'Apply'}
                    </button>
                  </div>
                  {couponMsg && (
                    <div className={`text-[11px] font-medium ${couponMsg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {couponMsg.text}
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full py-3.5 rounded-xl text-white text-sm font-semibold transition-opacity hover:opacity-95 disabled:opacity-60"
                style={{ backgroundColor: accent }}
              >
                {busy ? 'Processing...' : `Pay ${formatMoney(totalPayMinor, page.currency)}`}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
