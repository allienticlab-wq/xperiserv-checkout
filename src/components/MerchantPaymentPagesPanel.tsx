import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Plus,
  QrCode,
  Code2,
  Copy,
  Check,
  ExternalLink,
  Trash2,
  Download,
  Power,
  X,
  FilePlus2,
} from 'lucide-react';

interface CustomFieldDraft {
  id: string;
  label: string;
  type: 'text' | 'email' | 'number' | 'checkbox';
  required: boolean;
}

interface MerchantPaymentPage {
  id: number;
  slug: string;
  title: string;
  description: string;
  pricingMode: 'ONE_TIME' | 'RECURRING' | 'CUSTOMER_AMOUNT';
  billingInterval?: 'MONTHLY' | 'YEARLY' | null;
  currency: 'INR' | 'USD';
  amountMinor: number;
  minAmountMinor?: number | null;
  maxAmountMinor?: number | null;
  allowQuantity: boolean;
  gatewayCode: 'PAYU' | 'ZOHO_PAYMENTS';
  couponCode?: string;
  couponDiscountPercent?: number;
  customFields: CustomFieldDraft[];
  redirectUrl?: string;
  thankYouMessage?: string;
  accentColor: string;
  active: boolean;
  viewsCount: number;
  paidCount: number;
  totalCollectedMinor: number;
}

interface MerchantPaymentPagesPanelProps {
  customerToken: string;
}

function formatAmount(minor: number, currency: string) {
  const val = (minor || 0) / 100;
  return currency === 'USD'
    ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(val)
    : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(val);
}

export const MerchantPaymentPagesPanel: React.FC<MerchantPaymentPagesPanelProps> = ({
  customerToken,
}) => {
  const [pages, setPages] = useState<MerchantPaymentPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Share / QR / Embed modal
  const [sharePage, setSharePage] = useState<MerchantPaymentPage | null>(null);
  const [qrUrl, setQrUrl] = useState('');
  const [shareTab, setShareTab] = useState<'LINK' | 'QR' | 'EMBED'>('LINK');

  // Form state
  const [form, setForm] = useState({
    title: '',
    slug: '',
    description: '',
    pricingMode: 'ONE_TIME' as 'ONE_TIME' | 'RECURRING' | 'CUSTOMER_AMOUNT',
    billingInterval: 'MONTHLY' as 'MONTHLY' | 'YEARLY',
    currency: 'INR' as 'INR' | 'USD',
    amount: '1499',
    minAmount: '100',
    maxAmount: '50000',
    allowQuantity: true,
    gatewayCode: 'PAYU' as 'PAYU' | 'ZOHO_PAYMENTS',
    couponCode: '',
    couponDiscountPercent: '10',
    accentColor: '#2563EB',
    redirectUrl: '',
    thankYouMessage: '',
  });
  const [customFields, setCustomFields] = useState<CustomFieldDraft[]>([]);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<CustomFieldDraft['type']>('text');
  const [newFieldRequired, setNewFieldRequired] = useState(false);

  const loadPages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/account/merchant/pages', {
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load payment pages');
      setPages(Array.isArray(data.pages) ? data.pages : []);
    } catch (err: any) {
      setError(err.message || 'Unable to load payment pages');
    } finally {
      setLoading(false);
    }
  }, [customerToken]);

  useEffect(() => {
    loadPages();
  }, [loadPages]);

  useEffect(() => {
    if (!sharePage) {
      setQrUrl('');
      return;
    }
    const url = `${window.location.origin}/p/${sharePage.slug}`;
    QRCode.toDataURL(url, {
      width: 320,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [sharePage]);

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(key);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  const handleAddField = () => {
    const label = newFieldLabel.trim();
    if (!label || customFields.length >= 8) return;
    setCustomFields((prev) => [
      ...prev,
      {
        id: `fld_${Date.now().toString(36)}`,
        label,
        type: newFieldType,
        required: newFieldRequired,
      },
    ]);
    setNewFieldLabel('');
    setNewFieldRequired(false);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/account/merchant/pages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          ...form,
          amount: Number(form.amount),
          minAmount: Number(form.minAmount),
          maxAmount: Number(form.maxAmount),
          couponDiscountPercent: Number(form.couponDiscountPercent),
          customFields,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create payment page');
      setCreating(false);
      setForm({
        title: '',
        slug: '',
        description: '',
        pricingMode: 'ONE_TIME',
        billingInterval: 'MONTHLY',
        currency: 'INR',
        amount: '1499',
        minAmount: '100',
        maxAmount: '50000',
        allowQuantity: true,
        gatewayCode: 'PAYU',
        couponCode: '',
        couponDiscountPercent: '10',
        accentColor: '#2563EB',
        redirectUrl: '',
        thankYouMessage: '',
      });
      setCustomFields([]);
      await loadPages();
      if (data.page) {
        setSharePage(data.page);
        setShareTab('LINK');
      }
    } catch (err: any) {
      setError(err.message || 'Could not create payment page');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (page: MerchantPaymentPage) => {
    try {
      const res = await fetch(`/api/v1/account/merchant/pages/${page.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({ active: !page.active }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Update failed');
      }
      await loadPages();
    } catch (err: any) {
      setError(err.message || 'Failed to update status');
    }
  };

  const handleDelete = async (page: MerchantPaymentPage) => {
    try {
      const res = await fetch(`/api/v1/account/merchant/pages/${page.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Delete failed');
      }
      await loadPages();
    } catch (err: any) {
      setError(err.message || 'Failed to delete page');
    }
  };

  const getPublicUrl = (slug: string) => `${window.location.origin}/p/${slug}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Reusable Payment Pages
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Create hosted links for one-time, recurring, or custom-amount payments with QR codes, coupons, custom fields, and embed snippets.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
        >
          {creating ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          <span>{creating ? 'Close Builder' : 'New Payment Page'}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-900 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Create Form */}
      {creating && (
        <form
          onSubmit={handleCreate}
          className="surface-card dark:bg-slate-900 dark:border-slate-800 rounded-2xl p-6 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Page Title</label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Monthly Design Retainer"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-600/25"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Custom URL Slug (optional)</label>
              <input
                type="text"
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                placeholder="monthly-retainer"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-600/25"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Description</label>
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="What the buyer is paying for..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-600/25"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Payment Mode</label>
              <select
                value={form.pricingMode}
                onChange={(e) => setForm({ ...form, pricingMode: e.target.value as any })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-slate-100 focus-visible:ring-2 focus-visible:ring-blue-600/25"
              >
                <option value="ONE_TIME">One-Time Fixed Price</option>
                <option value="RECURRING">Recurring Subscription</option>
                <option value="CUSTOMER_AMOUNT">Customer-Entered Amount</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Currency</label>
                <select
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value as 'INR' | 'USD' })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-slate-900 dark:text-slate-100 focus-visible:ring-2 focus-visible:ring-blue-600/25"
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Gateway</label>
                <select
                  value={form.gatewayCode}
                  onChange={(e) => setForm({ ...form, gatewayCode: e.target.value as any })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-slate-100 focus-visible:ring-2 focus-visible:ring-blue-600/25"
                >
                  <option value="PAYU">PayU India</option>
                  <option value="ZOHO_PAYMENTS">Zoho Payments</option>
                </select>
              </div>
            </div>

            {form.pricingMode === 'CUSTOMER_AMOUNT' ? (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Min Amount</label>
                  <input
                    type="number"
                    min={1}
                    value={form.minAmount}
                    onChange={(e) => setForm({ ...form, minAmount: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Max Amount</label>
                  <input
                    type="number"
                    min={1}
                    value={form.maxAmount}
                    onChange={(e) => setForm({ ...form, maxAmount: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Amount ({form.currency})</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                {form.pricingMode === 'RECURRING' ? (
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Billing Cycle</label>
                    <select
                      value={form.billingInterval}
                      onChange={(e) => setForm({ ...form, billingInterval: e.target.value as any })}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-slate-100"
                    >
                      <option value="MONTHLY">Monthly</option>
                      <option value="YEARLY">Yearly</option>
                    </select>
                  </div>
                ) : (
                  <label className="flex items-center gap-2 pt-6 cursor-pointer text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={form.allowQuantity}
                      onChange={(e) => setForm({ ...form, allowQuantity: e.target.checked })}
                      className="w-4 h-4 accent-blue-600"
                    />
                    <span>Allow quantity</span>
                  </label>
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Coupon Code (optional)</label>
                <input
                  type="text"
                  value={form.couponCode}
                  onChange={(e) => setForm({ ...form, couponCode: e.target.value.toUpperCase() })}
                  placeholder="SAVE15"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">% Off</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={form.couponDiscountPercent}
                  onChange={(e) => setForm({ ...form, couponDiscountPercent: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Brand Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={form.accentColor}
                  onChange={(e) => setForm({ ...form, accentColor: e.target.value })}
                  className="h-9 w-12 rounded border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer"
                />
                <input
                  type="text"
                  value={form.accentColor}
                  onChange={(e) => setForm({ ...form, accentColor: e.target.value })}
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Redirect URL after payment</label>
              <input
                type="url"
                value={form.redirectUrl}
                onChange={(e) => setForm({ ...form, redirectUrl: e.target.value })}
                placeholder="https://yoursite.com/thank-you"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Custom Checkout Fields Builder */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3 text-xs">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              Custom Checkout Fields ({customFields.length}/8)
            </div>
            {customFields.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {customFields.map((f) => (
                  <div
                    key={f.id}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
                  >
                    <span>{f.label}</span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {f.type}{f.required ? ' *' : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCustomFields((prev) => prev.filter((x) => x.id !== f.id))}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newFieldLabel}
                onChange={(e) => setNewFieldLabel(e.target.value)}
                placeholder="Field label (e.g. GSTIN, Invoice No)"
                className="flex-1 min-w-[180px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-slate-100"
              />
              <select
                value={newFieldType}
                onChange={(e) => setNewFieldType(e.target.value as any)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-slate-100"
              >
                <option value="text">Text</option>
                <option value="email">Email</option>
                <option value="number">Number</option>
                <option value="checkbox">Checkbox</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer px-2">
                <input
                  type="checkbox"
                  checked={newFieldRequired}
                  onChange={(e) => setNewFieldRequired(e.target.checked)}
                  className="accent-blue-600"
                />
                <span>Required</span>
              </label>
              <button
                type="button"
                onClick={handleAddField}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50"
              >
                Add Field
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold"
            >
              {busy ? 'Creating...' : 'Create Reusable Page'}
            </button>
          </div>
        </form>
      )}

      {/* Pages List */}
      {loading ? (
        <div className="surface-card dark:bg-slate-900 dark:border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-500">
          Loading payment pages...
        </div>
      ) : pages.length === 0 ? (
        <div className="surface-card dark:bg-slate-900 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <FilePlus2 className="w-7 h-7 text-slate-400 mx-auto" />
          <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            No reusable payment pages yet
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            Create your first hosted page for one-time orders, recurring plans, or donations and get a shareable link, downloadable QR code, and embed code.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pages.map((p) => {
            const url = getPublicUrl(p.slug);
            return (
              <div
                key={p.id}
                className="surface-card dark:bg-slate-900 dark:border-slate-800 rounded-2xl p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: p.accentColor || '#2563EB' }}
                      />
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {p.title}
                      </h3>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      /p/{p.slug}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold ${
                      p.active
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {p.active ? 'Active' : 'Paused'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 py-3 border-y border-slate-100 dark:border-slate-800 text-xs">
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase">Price</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {p.pricingMode === 'CUSTOMER_AMOUNT'
                        ? 'Flexible'
                        : `${formatAmount(p.amountMinor, p.currency)}${p.pricingMode === 'RECURRING' ? (p.billingInterval === 'YEARLY' ? '/yr' : '/mo') : ''}`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase">Paid</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {p.paidCount} / {p.viewsCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase">Collected</div>
                    <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatAmount(p.totalCollectedMinor, p.currency)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {p.couponCode && (
                    <span className="font-mono px-2 py-0.5 rounded bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                      {p.couponCode} (-{p.couponDiscountPercent}%)
                    </span>
                  )}
                  <span className="font-mono text-slate-500 dark:text-slate-400">
                    {p.gatewayCode === 'ZOHO_PAYMENTS' ? 'Zoho Payments' : 'PayU India'}
                  </span>
                  {p.customFields.length > 0 && (
                    <span className="text-slate-500 dark:text-slate-400">
                      · {p.customFields.length} custom field{p.customFields.length > 1 ? 's' : ''}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSharePage(p);
                      setShareTab('QR');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-[11px] font-semibold hover:bg-blue-100"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>QR &amp; Embed</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(`link-${p.id}`, url)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    {copiedId === `link-${p.id}` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === `link-${p.id}` ? 'Copied' : 'Copy Link'}</span>
                  </button>
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </a>
                  <button
                    type="button"
                    title={p.active ? 'Pause page' : 'Activate page'}
                    onClick={() => handleToggleActive(p)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-blue-600 ml-auto"
                  >
                    <Power className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete page"
                    onClick={() => handleDelete(p)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Share / QR Download / Embed Snippet Modal */}
      {sharePage && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="surface-modal dark:bg-slate-900 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Share “{sharePage.title}”
                </h3>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  /p/{sharePage.slug}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSharePage(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs">
              {(['LINK', 'QR', 'EMBED'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setShareTab(t)}
                  className={`flex-1 py-2 rounded-lg font-medium transition-colors ${
                    shareTab === t
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {t === 'LINK' ? 'Direct Link' : t === 'QR' ? 'QR Code PNG' : 'Embed Code'}
                </button>
              ))}
            </div>

            {shareTab === 'LINK' && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={getPublicUrl(sharePage.slug)}
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-800 dark:text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => copyText('modal-link', getPublicUrl(sharePage.slug))}
                    className="px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {copiedId === 'modal-link' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === 'modal-link' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            )}

            {shareTab === 'QR' && (
              <div className="flex flex-col items-center gap-4">
                <div className="p-4 rounded-2xl bg-white border border-slate-200">
                  {qrUrl ? (
                    <img src={qrUrl} alt={sharePage.title} className="w-48 h-48 object-contain" />
                  ) : (
                    <div className="w-48 h-48 flex items-center justify-center text-xs text-slate-400">
                      Generating...
                    </div>
                  )}
                </div>
                {qrUrl && (
                  <a
                    href={qrUrl}
                    download={`allientic-qr-${sharePage.slug}.png`}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download QR Code (PNG)</span>
                  </a>
                )}
              </div>
            )}

            {shareTab === 'EMBED' && (() => {
              const url = getPublicUrl(sharePage.slug);
              const iframeCode = `<iframe src="${url}" width="100%" height="680" style="border:1px solid #e2e8f0;border-radius:16px;" title="${sharePage.title}"></iframe>`;
              return (
                <div className="space-y-3">
                  <pre className="p-4 rounded-xl bg-slate-950 text-blue-200 font-mono text-[11px] overflow-x-auto leading-relaxed">
                    <code>{iframeCode}</code>
                  </pre>
                  <button
                    type="button"
                    onClick={() => copyText('modal-embed', iframeCode)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold"
                  >
                    {copiedId === 'modal-embed' ? <Check className="w-3.5 h-3.5" /> : <Code2 className="w-3.5 h-3.5" />}
                    <span>{copiedId === 'modal-embed' ? 'Copied Embed Snippet' : 'Copy Embed Snippet'}</span>
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
