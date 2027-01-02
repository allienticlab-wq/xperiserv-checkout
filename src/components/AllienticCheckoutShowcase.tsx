import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Globe,
  Lock,
  QrCode,
  Code2,
  Eye,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  CheckCircle2,
  CreditCard,
} from 'lucide-react';

type PaymentMode = 'ONE_TIME' | 'RECURRING' | 'CUSTOM_AMOUNT';
type PreviewTab = 'PREVIEW' | 'SHARE' | 'EMBED';
type AccentKey = 'emerald' | 'cobalt' | 'slate' | 'indigo';

const ACCENTS: Record<AccentKey, { label: string; hex: string; softBg: string; border: string; text: string }> = {
  emerald: {
    label: 'Emerald',
    hex: '#059669',
    softBg: 'rgba(37, 99, 235, 0.08)',
    border: 'rgba(5, 150, 105, 0.28)',
    text: '#047857',
  },
  cobalt: {
    label: 'Cobalt',
    hex: '#2563EB',
    softBg: 'rgba(37, 99, 235, 0.08)',
    border: 'rgba(37, 99, 235, 0.28)',
    text: '#1D4ED8',
  },
  slate: {
    label: 'Slate',
    hex: '#0F172A',
    softBg: 'rgba(15, 23, 42, 0.06)',
    border: 'rgba(15, 23, 42, 0.22)',
    text: '#0F172A',
  },
  indigo: {
    label: 'Indigo',
    hex: '#4F46E5',
    softBg: 'rgba(79, 70, 229, 0.08)',
    border: 'rgba(79, 70, 229, 0.28)',
    text: '#4338CA',
  },
};

interface AllienticCheckoutShowcaseProps {
  defaultCurrency?: 'INR' | 'USD';
  onOpenPortal?: () => void;
}

export const AllienticCheckoutShowcase: React.FC<AllienticCheckoutShowcaseProps> = ({
  defaultCurrency = 'INR',
  onOpenPortal,
}) => {
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('ONE_TIME');
  const [currency, setCurrency] = useState<'INR' | 'USD'>(defaultCurrency);
  const [accentKey, setAccentKey] = useState<AccentKey>('cobalt');
  const [businessName, setBusinessName] = useState('Northwind Studio');
  const [whiteLabel, setWhiteLabel] = useState(true);
  const [showCoupon, setShowCoupon] = useState(true);
  const [showCustomField, setShowCustomField] = useState(true);
  const [selectedGateway, setSelectedGateway] = useState<'PAYU' | 'ZOHO_PAYMENTS'>('PAYU');
  const [activeTab, setActiveTab] = useState<PreviewTab>('PREVIEW');

  // Interactive preview values
  const [quantity, setQuantity] = useState(1);
  const [customAmount, setCustomAmount] = useState(currency === 'USD' ? '45' : '1500');
  const [couponCode, setCouponCode] = useState('SAVE10');
  const [couponApplied, setCouponApplied] = useState(false);
  const [customNote, setCustomNote] = useState('');
  const [previewPaid, setPreviewPaid] = useState(false);

  // Share / Embed state
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setCurrency(defaultCurrency);
    setCustomAmount(defaultCurrency === 'USD' ? '45' : '1500');
  }, [defaultCurrency]);

  const accent = ACCENTS[accentKey];

  const pageSlug = useMemo(() => {
    const clean = businessName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24);
    const modeSlug =
      paymentMode === 'RECURRING'
        ? 'pro-monthly'
        : paymentMode === 'CUSTOM_AMOUNT'
          ? 'contribute'
          : 'design-kit';
    return `${clean || 'merchant'}/${modeSlug}`;
  }, [businessName, paymentMode]);

  const hostDomain = whiteLabel ? 'pay.yourbrand.com' : 'checkout.allienticlab.in';
  const shareUrl = `https://${hostDomain}/p/${pageSlug}`;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [shareUrl]);

  const baseUnit =
    currency === 'USD'
      ? paymentMode === 'RECURRING'
        ? 49
        : 79
      : paymentMode === 'RECURRING'
        ? 2999
        : 4999;

  const subtotal = useMemo(() => {
    if (paymentMode === 'CUSTOM_AMOUNT') {
      const parsed = Number(customAmount);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
    return baseUnit * (paymentMode === 'ONE_TIME' ? quantity : 1);
  }, [paymentMode, customAmount, baseUnit, quantity]);

  const discount = showCoupon && couponApplied ? Math.round(subtotal * 0.1 * 100) / 100 : 0;
  const taxable = Math.max(0, subtotal - discount);
  const tax = currency === 'INR' ? Math.round(taxable * 0.18 * 100) / 100 : 0;
  const total = Math.round((taxable + tax) * 100) / 100;

  const formatMoney = (val: number) =>
    currency === 'USD'
      ? new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: 'USD',
          maximumFractionDigits: val % 1 === 0 ? 0 : 2,
        }).format(val)
      : new Intl.NumberFormat('en-IN', {
          style: 'currency',
          currency: 'INR',
          maximumFractionDigits: val % 1 === 0 ? 0 : 2,
        }).format(val);

  const embedSnippet = `<iframe\n  src="${shareUrl}?embed=1"\n  width="100%"\n  height="640"\n  style="border:1px solid #e2e8f0;border-radius:16px;"\n  title="${businessName} Checkout"\n></iframe>`;

  const buttonSnippet = `<a href="${shareUrl}"\n  style="display:inline-block;padding:12px 24px;border-radius:10px;background:${accent.hex};color:#fff;font-weight:600;text-decoration:none;">\n  Pay ${formatMoney(total)} Now\n</a>`;

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const suggestedAmounts = currency === 'USD' ? ['25', '45', '100'] : ['500', '1500', '3000'];

  const itemTitle =
    paymentMode === 'RECURRING'
      ? 'Pro Workspace Subscription'
      : paymentMode === 'CUSTOM_AMOUNT'
        ? 'Client Retainer / Donation'
        : 'Brand Systems Toolkit';

  const itemSubtitle =
    paymentMode === 'RECURRING'
      ? 'Billed monthly · Automated retries & GST invoice included'
      : paymentMode === 'CUSTOM_AMOUNT'
        ? 'Enter any amount you wish to pay securely'
        : 'One-time purchase · Instant digital delivery & receipt';

  return (
    <section id="live-builder" className="pt-14 border-t border-slate-200 space-y-8 scroll-mt-20">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <h2 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900">
            Try the interactive payment page builder
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Configure one-time payments, recurring plans, or customer-entered amounts, apply your brand color, and share via link, QR code, or embed snippet — no coding required.
          </p>
        </div>
        <div
          role="tablist"
          aria-label="Builder view mode"
          className="inline-flex items-center p-1 rounded-xl bg-white border border-slate-200 self-start lg:self-auto"
        >
          {(
            [
              { id: 'PREVIEW', label: 'Page Preview', icon: Eye },
              { id: 'SHARE', label: 'Link & QR', icon: QrCode },
              { id: 'EMBED', label: 'Embed Code', icon: Code2 },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Configuration Controls */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">Payment Mode</label>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100">
              {(
                [
                  { id: 'ONE_TIME', label: 'One-Time' },
                  { id: 'RECURRING', label: 'Recurring' },
                  { id: 'CUSTOM_AMOUNT', label: 'Custom' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setPaymentMode(m.id);
                    setPreviewPaid(false);
                  }}
                  className={`py-2 px-2 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    paymentMode === m.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">Business Name</label>
            <input
              type="text"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value.slice(0, 36))}
              placeholder="Your Business Name"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">Currency</label>
              <div className="inline-flex w-full p-1 rounded-lg bg-slate-100">
                {(['INR', 'USD'] as const).map((curr) => (
                  <button
                    key={curr}
                    type="button"
                    onClick={() => {
                      setCurrency(curr);
                      setCustomAmount(curr === 'USD' ? '45' : '1500');
                      setPreviewPaid(false);
                    }}
                    className={`flex-1 py-1.5 rounded-md text-xs font-mono font-semibold transition-colors ${
                      currency === curr
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {curr}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">Brand Accent</label>
              <div className="flex items-center gap-2 h-[38px]">
                {(Object.keys(ACCENTS) as AccentKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-label={ACCENTS[key].label}
                    onClick={() => setAccentKey(key)}
                    className={`w-7 h-7 rounded-full transition-transform ${
                      accentKey === key ? 'ring-2 ring-offset-2 ring-slate-900 scale-105' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: ACCENTS[key].hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2.5 text-xs">
            <label className="flex items-center justify-between gap-3 cursor-pointer py-1">
              <span className="text-slate-700 font-medium">Custom white-label domain</span>
              <input
                type="checkbox"
                checked={whiteLabel}
                onChange={(e) => setWhiteLabel(e.target.checked)}
                className="w-4 h-4 rounded accent-blue-600"
              />
            </label>
            <label className="flex items-center justify-between gap-3 cursor-pointer py-1">
              <span className="text-slate-700 font-medium">Show coupon code field</span>
              <input
                type="checkbox"
                checked={showCoupon}
                onChange={(e) => setShowCoupon(e.target.checked)}
                className="w-4 h-4 rounded accent-blue-600"
              />
            </label>
            <label className="flex items-center justify-between gap-3 cursor-pointer py-1">
              <span className="text-slate-700 font-medium">Collect custom field</span>
              <input
                type="checkbox"
                checked={showCustomField}
                onChange={(e) => setShowCustomField(e.target.checked)}
                className="w-4 h-4 rounded accent-blue-600"
              />
            </label>
          </div>

          {onOpenPortal && (
            <button
              type="button"
              onClick={onOpenPortal}
              className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
            >
              Build Your Live Page in /account
            </button>
          )}
        </div>

        {/* Right Live Browser Frame */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-[0_20px_50px_-34px_rgba(15,23,42,0.22)]">
          {/* Mock Browser Address Bar */}
          <div className="flex items-center justify-between gap-4 px-4 py-3 border-b border-slate-200 bg-slate-50">
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
              <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
              <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
            </div>
            <div className="flex-1 max-w-md mx-auto flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-mono text-slate-600 truncate">
              <Lock className="w-3 h-3 text-blue-600 shrink-0" />
              <span className="truncate">{shareUrl}</span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 hidden sm:block shrink-0">
              {whiteLabel ? 'White-label' : 'Hosted'}
            </div>
          </div>

          {/* Tab: Live Hosted Payment Page Preview */}
          {activeTab === 'PREVIEW' && (
            <div className="p-6 md:p-8 bg-[#F8FAFC]">
              {previewPaid ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center max-w-md mx-auto space-y-4">
                  <div
                    className="w-12 h-12 rounded-full mx-auto flex items-center justify-center"
                    style={{ backgroundColor: accent.softBg, color: accent.hex }}
                  >
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-display text-lg font-semibold text-slate-900">
                      Preview payment recorded
                    </h3>
                    <p className="text-xs text-slate-500">
                      Simulated receipt for {businessName || 'Your Business'} via{' '}
                      {selectedGateway === 'PAYU' ? 'PayU India' : 'Zoho Payments'}.
                    </p>
                  </div>
                  <div className="py-3 border-y border-slate-100 flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-500">Amount</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatMoney(total)}
                      {paymentMode === 'RECURRING' ? ' / mo' : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewPaid(false)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reset preview</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                  {/* Hosted Summary Column */}
                  <div className="md:col-span-5 space-y-5">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center font-display font-bold text-white shrink-0"
                        style={{ backgroundColor: accent.hex }}
                      >
                        {(businessName.trim()[0] || 'A').toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="font-display text-sm font-semibold text-slate-900 truncate">
                          {businessName || 'Your Business'}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          {hostDomain}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-200">
                      <div className="text-[11px] font-mono font-medium text-slate-500 uppercase tracking-wide">
                        {paymentMode === 'RECURRING'
                          ? 'Recurring Plan'
                          : paymentMode === 'CUSTOM_AMOUNT'
                            ? 'Flexible Payment'
                            : 'One-Time Order'}
                      </div>
                      <h3 className="font-display text-lg font-semibold text-slate-900 leading-snug">
                        {itemTitle}
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">{itemSubtitle}</p>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between text-slate-600">
                        <span>Subtotal</span>
                        <span className="font-mono tabular-nums">{formatMoney(subtotal)}</span>
                      </div>
                      {showCoupon && couponApplied && discount > 0 && (
                        <div className="flex items-center justify-between text-blue-700">
                          <span>Coupon (SAVE10)</span>
                          <span className="font-mono tabular-nums">-{formatMoney(discount)}</span>
                        </div>
                      )}
                      {currency === 'INR' && (
                        <div className="flex items-center justify-between text-slate-600">
                          <span>GST (18%)</span>
                          <span className="font-mono tabular-nums">{formatMoney(tax)}</span>
                        </div>
                      )}
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between font-semibold text-slate-900">
                        <span>Total due</span>
                        <span className="font-mono text-sm tabular-nums">
                          {formatMoney(total)}
                          {paymentMode === 'RECURRING' ? ' / mo' : ''}
                        </span>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: accent.hex }} />
                      <span>
                        {whiteLabel
                          ? `Verified checkout on ${hostDomain}`
                          : 'Secured by Allientic Checkout'}
                      </span>
                    </div>
                  </div>

                  {/* Hosted Form Column */}
                  <div className="md:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                    {paymentMode === 'ONE_TIME' && (
                      <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                        <span className="text-xs font-semibold text-slate-700">Quantity</span>
                        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
                          <button
                            type="button"
                            aria-label="Decrease quantity"
                            onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                            className="p-1.5 text-slate-600 hover:text-slate-900"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-3 text-xs font-mono font-semibold tabular-nums">
                            {quantity}
                          </span>
                          <button
                            type="button"
                            aria-label="Increase quantity"
                            onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                            className="p-1.5 text-slate-600 hover:text-slate-900"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {paymentMode === 'CUSTOM_AMOUNT' && (
                      <div className="space-y-2 pb-3 border-b border-slate-100">
                        <label className="block text-xs font-semibold text-slate-700">
                          Enter Amount ({currency})
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={customAmount}
                          onChange={(e) => setCustomAmount(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm font-semibold text-slate-900 focus:bg-white focus:outline-none"
                        />
                        <div className="flex items-center gap-2">
                          {suggestedAmounts.map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => setCustomAmount(amt)}
                              className="px-2.5 py-1 rounded-md text-[11px] font-mono border border-slate-200 text-slate-700 hover:bg-slate-50"
                            >
                              {formatMoney(Number(amt))}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-slate-600 font-medium mb-1">Full Name</label>
                        <input
                          type="text"
                          defaultValue="Rohan Kulkarni"
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:bg-white focus-visible:ring-2 focus-visible:ring-blue-600/25"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 font-medium mb-1">Email</label>
                        <input
                          type="email"
                          defaultValue="rohan@kaveristudio.in"
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:bg-white focus-visible:ring-2 focus-visible:ring-blue-600/25"
                        />
                      </div>
                    </div>

                    {showCustomField && (
                      <div className="text-xs">
                        <label className="block text-slate-600 font-medium mb-1">
                          Company / Order Note
                        </label>
                        <input
                          type="text"
                          value={customNote}
                          onChange={(e) => setCustomNote(e.target.value)}
                          placeholder="e.g. Q1 Retainer Invoice #204"
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:bg-white focus:outline-none"
                        />
                      </div>
                    )}

                    {showCoupon && (
                      <div className="flex items-center gap-2 text-xs">
                        <input
                          type="text"
                          value={couponCode}
                          onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                          placeholder="Coupon (try SAVE10)"
                          className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-slate-900 focus:bg-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setCouponApplied(couponCode.trim().toUpperCase() === 'SAVE10')}
                          className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-800 whitespace-nowrap"
                        >
                          {couponApplied ? 'Applied' : 'Apply'}
                        </button>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-600">
                        Payment Gateway
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        {(
                          [
                            { id: 'PAYU', name: 'PayU India', sub: 'UPI · Cards · NetBanking' },
                            { id: 'ZOHO_PAYMENTS', name: 'Zoho Payments', sub: 'UPI AutoPay · Cards' },
                          ] as const
                        ).map((gw) => (
                          <button
                            key={gw.id}
                            type="button"
                            onClick={() => setSelectedGateway(gw.id)}
                            className="p-2.5 rounded-xl border text-left transition-colors"
                            style={{
                              borderColor: selectedGateway === gw.id ? accent.hex : '#E2E8F0',
                              backgroundColor: selectedGateway === gw.id ? accent.softBg : '#FFFFFF',
                            }}
                          >
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                              <CreditCard className="w-3.5 h-3.5 shrink-0" />
                              <span>{gw.name}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">{gw.sub}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setPreviewPaid(true)}
                      className="w-full py-3 rounded-xl text-white text-xs font-semibold transition-opacity hover:opacity-95"
                      style={{ backgroundColor: accent.hex }}
                    >
                      Pay {formatMoney(total)}
                      {paymentMode === 'RECURRING' ? ' / month' : ''} (Interactive Preview)
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tab: Direct Share Link & Real Scannable QR Code */}
          {activeTab === 'SHARE' && (
            <div className="p-6 md:p-10 bg-[#F8FAFC] grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
              <div className="md:col-span-5 flex flex-col items-center">
                <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`QR code for ${businessName}`}
                      className="w-44 h-44 object-contain"
                    />
                  ) : (
                    <div className="w-44 h-44 flex items-center justify-center bg-slate-50 text-xs text-slate-400">
                      Generating QR...
                    </div>
                  )}
                </div>
                <span className="text-[11px] font-mono text-slate-500 mt-3">
                  Scan to open sample link
                </span>
              </div>

              <div className="md:col-span-7 space-y-5">
                <div className="space-y-1.5">
                  <h3 className="font-display text-lg font-semibold text-slate-900">
                    Share one link across every channel
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Send your payment page by email, WhatsApp, SMS, invoice PDF, or print the QR code on packaging and store counters.
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Hosted Payment Link
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 flex items-center gap-2 px-3 py-2.5 rounded-lg bg-white border border-slate-200 text-xs font-mono text-slate-800 truncate">
                      <Globe className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="truncate">{shareUrl}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('url', shareUrl)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      {copiedKey === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'url' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-200">
                  <div>
                    <div className="font-semibold text-slate-900">WhatsApp &amp; Email</div>
                    <div className="text-slate-500 mt-0.5">Direct link preview</div>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-900">Print QR Code</div>
                    <div className="text-slate-500 mt-0.5">Instant mobile scan</div>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-900">Custom Domain</div>
                    <div className="text-slate-500 mt-0.5">Branded trust URL</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tab: Website Embed Code */}
          {activeTab === 'EMBED' && (
            <div className="p-6 md:p-8 bg-[#F8FAFC] space-y-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">
                    Embed full payment page (iframe)
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText('iframe', embedSnippet)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700"
                  >
                    {copiedKey === 'iframe' ? <Check className="w-3.5 h-3.5 text-blue-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'iframe' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-blue-200 font-mono text-[12px] leading-relaxed overflow-x-auto">
                  <code>{embedSnippet}</code>
                </pre>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">
                    Pay button snippet
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText('btn', buttonSnippet)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700"
                  >
                    {copiedKey === 'btn' ? <Check className="w-3.5 h-3.5 text-blue-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'btn' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-200 font-mono text-[12px] leading-relaxed overflow-x-auto">
                  <code>{buttonSnippet}</code>
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
