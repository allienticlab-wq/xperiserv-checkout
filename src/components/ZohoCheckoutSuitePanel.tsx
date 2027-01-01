import React, { useEffect, useState } from 'react';
import { adminFetch } from '../lib/adminAuthClient.ts';
import {
  Tag,
  Palette,
  Plus,
  Trash2,
  CheckCircle2,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import {
  ACCENT_STYLES,
  DEFAULT_GLOBAL_CHECKOUT_BRANDING,
  GlobalCheckoutBranding,
  ZohoAccentColor,
} from '../types/zohoCheckout.ts';

interface ZohoCheckoutSuitePanelProps {
  couponsList: any[];
  checkoutBranding?: GlobalCheckoutBranding;
  onRefresh: () => Promise<void> | void;
  showToast: (msg: string) => void;
}

export const ZohoCheckoutSuitePanel: React.FC<ZohoCheckoutSuitePanelProps> = ({
  couponsList,
  checkoutBranding,
  onRefresh,
  showToast,
}) => {
  const [subTab, setSubTab] = useState<'COUPONS' | 'BRANDING'>('COUPONS');

  // Coupons form state
  const [couponForm, setCouponForm] = useState({
    code: '',
    description: '',
    discountType: 'PERCENTAGE' as 'PERCENTAGE' | 'FLAT',
    discountValue: '10',
    maxDiscountRupees: '',
    minOrderRupees: '0',
    usageLimit: '100',
    expiresAt: '',
  });
  const [creatingCoupon, setCreatingCoupon] = useState(false);

  // Branding state
  const [branding, setBranding] = useState<GlobalCheckoutBranding>({
    ...DEFAULT_GLOBAL_CHECKOUT_BRANDING,
    ...(checkoutBranding || {}),
  });
  const [savingBranding, setSavingBranding] = useState(false);

  useEffect(() => {
    if (checkoutBranding) {
      setBranding({ ...DEFAULT_GLOBAL_CHECKOUT_BRANDING, ...checkoutBranding });
    }
  }, [checkoutBranding]);

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingCoupon(true);
    try {
      const valueNum = Number(couponForm.discountValue || 0);
      const payload = {
        code: couponForm.code.trim().toUpperCase(),
        description: couponForm.description.trim(),
        discountType: couponForm.discountType,
        discountValue:
          couponForm.discountType === 'FLAT'
            ? Math.round(valueNum * 100)
            : Math.round(valueNum),
        maxDiscountPaise: couponForm.maxDiscountRupees.trim()
          ? Math.round(Number(couponForm.maxDiscountRupees) * 100)
          : null,
        minOrderPaise: Math.round(Number(couponForm.minOrderRupees || 0) * 100),
        usageLimit: Math.max(1, Math.round(Number(couponForm.usageLimit || 100))),
        expiresAt: couponForm.expiresAt || null,
      };
      const res = await adminFetch('/api/v1/coupons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Failed to create coupon');
        return;
      }
      setCouponForm({
        code: '',
        description: '',
        discountType: 'PERCENTAGE',
        discountValue: '10',
        maxDiscountRupees: '',
        minOrderRupees: '0',
        usageLimit: '100',
        expiresAt: '',
      });
      await onRefresh();
      showToast(`Created coupon ${data.coupon.code}`);
    } finally {
      setCreatingCoupon(false);
    }
  };

  const handleToggleCoupon = async (coupon: any) => {
    const res = await adminFetch(`/api/v1/coupons/${coupon.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !coupon.active }),
    });
    if (res.ok) {
      await onRefresh();
      showToast(`Coupon ${coupon.code} ${!coupon.active ? 'activated' : 'paused'}`);
    }
  };

  const handleDeleteCoupon = async (coupon: any) => {
    const res = await adminFetch(`/api/v1/coupons/${coupon.id}`, { method: 'DELETE' });
    if (res.ok) {
      await onRefresh();
      showToast(`Deleted coupon ${coupon.code}`);
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBranding(true);
    try {
      const res = await adminFetch('/api/v1/checkout-branding', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(branding),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Failed to save checkout branding');
        return;
      }
      await onRefresh();
      showToast('Saved global Checkout Page branding & theme settings');
    } finally {
      setSavingBranding(false);
    }
  };

  const activeAccent = ACCENT_STYLES[branding.accentColor] || ACCENT_STYLES.emerald;
  const isLightPreview = branding.themeMode === 'LIGHT';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-600" />
            Checkout Page Builder, Coupons &amp; Branding
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Create promo coupons, customize hosted checkout themes &amp; logos, and set default thank-you messages &amp; post-payment redirect URLs
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-1">
          <button
            type="button"
            onClick={() => setSubTab('COUPONS')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              subTab === 'COUPONS'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            Coupons &amp; Discounts ({couponsList.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('BRANDING')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              subTab === 'BRANDING'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            Branding, Themes &amp; Thank-You
          </button>
        </div>
      </div>

      {subTab === 'COUPONS' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Coupons Table */}
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                Active &amp; Scheduled Promo Codes
              </h3>
              <span className="text-[11px] font-mono text-emerald-600">
                Works on Storefront &amp; Custom Links (/pay/slug)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/90 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Discount</th>
                    <th className="px-4 py-3">Min Order</th>
                    <th className="px-4 py-3">Usage</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  {couponsList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                        No promo coupons created yet. Create one on the right to offer percentage or flat discounts at checkout.
                      </td>
                    </tr>
                  ) : (
                    couponsList.map((c: any) => (
                      <tr key={c.id} className="hover:bg-slate-800/30">
                        <td className="px-4 py-3">
                          <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400">{c.code}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{c.description}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-900 dark:text-slate-100">
                          {c.discountType === 'PERCENTAGE'
                            ? `${c.discountValue}% OFF`
                            : `₹${((c.discountValue || 0) / 100).toLocaleString('en-IN')} FLAT`}
                          {c.maxDiscountPaise ? (
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              Cap: ₹{(c.maxDiscountPaise / 100).toLocaleString('en-IN')}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                          {c.minOrderPaise > 0
                            ? `₹${(c.minOrderPaise / 100).toLocaleString('en-IN')}`
                            : 'No Min'}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                          {c.usedCount} / {c.usageLimit}
                          {c.expiresAt && (
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              Exp: {new Date(c.expiresAt).toLocaleDateString()}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                              c.active
                                ? 'bg-emerald-100/80 text-emerald-700'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {c.active ? 'ACTIVE' : 'PAUSED'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleCoupon(c)}
                              className="px-2 py-1 text-[10px] rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200"
                            >
                              {c.active ? 'Pause' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCoupon(c)}
                              className="p-1.5 rounded bg-rose-50 dark:bg-rose-950/35 hover:bg-rose-100 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800/70"
                              title="Delete coupon"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Create Coupon Form */}
          <form
            onSubmit={handleCreateCoupon}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-3.5 text-xs h-fit"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-emerald-600" />
              Create Promo Coupon
            </h3>
            <div>
              <label className="text-slate-500 dark:text-slate-400 block mb-1">Coupon Code *</label>
              <input
                type="text"
                required
                value={couponForm.code}
                onChange={(e) =>
                  setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })
                }
                placeholder="e.g. LAUNCH20"
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono uppercase"
              />
            </div>
            <div>
              <label className="text-slate-500 dark:text-slate-400 block mb-1">Description</label>
              <input
                type="text"
                value={couponForm.description}
                onChange={(e) => setCouponForm({ ...couponForm, description: e.target.value })}
                placeholder="20% Launch Offer"
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Discount Type</label>
                <select
                  value={couponForm.discountType}
                  onChange={(e) =>
                    setCouponForm({ ...couponForm, discountType: e.target.value as any })
                  }
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                >
                  <option value="PERCENTAGE">Percentage (%)</option>
                  <option value="FLAT">Flat Amount (₹)</option>
                </select>
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">
                  {couponForm.discountType === 'PERCENTAGE' ? 'Percent (%)' : 'Flat Off (₹)'}
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={couponForm.discountType === 'PERCENTAGE' ? 100 : 1000000}
                  value={couponForm.discountValue}
                  onChange={(e) => setCouponForm({ ...couponForm, discountValue: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Min Order (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={couponForm.minOrderRupees}
                  onChange={(e) => setCouponForm({ ...couponForm, minOrderRupees: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Max Cap (₹, opt)</label>
                <input
                  type="number"
                  min={0}
                  value={couponForm.maxDiscountRupees}
                  onChange={(e) =>
                    setCouponForm({ ...couponForm, maxDiscountRupees: e.target.value })
                  }
                  placeholder="Unlimited"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Redemption Limit</label>
                <input
                  type="number"
                  min={1}
                  value={couponForm.usageLimit}
                  onChange={(e) => setCouponForm({ ...couponForm, usageLimit: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Expiry Date (opt)</label>
                <input
                  type="date"
                  value={couponForm.expiresAt}
                  onChange={(e) => setCouponForm({ ...couponForm, expiresAt: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={creatingCoupon}
              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg disabled:opacity-50"
            >
              {creatingCoupon ? 'Creating...' : 'Create Promo Coupon'}
            </button>
          </form>
        </div>
      ) : (
        /* Global Checkout Branding & Theme Customizer */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveBranding}
            className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-6 space-y-5 text-xs"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Global Hosted Checkout Theme &amp; Branding</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Checkout Theme Mode</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['DARK', 'LIGHT'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setBranding({ ...branding, themeMode: mode })}
                      className={`py-2 px-3 rounded-lg border font-semibold ${
                        branding.themeMode === mode
                          ? 'bg-emerald-600 border-emerald-500 text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      {mode === 'DARK' ? 'Dark Slate' : 'Clean Light'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Brand Accent Color</label>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(ACCENT_STYLES) as ZohoAccentColor[]).map((colorKey) => (
                    <button
                      key={colorKey}
                      type="button"
                      onClick={() => setBranding({ ...branding, accentColor: colorKey })}
                      className={`w-8 h-8 rounded-lg border-2 flex items-center justify-center transition-transform ${
                        branding.accentColor === colorKey
                          ? 'border-white scale-110'
                          : 'border-transparent opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: ACCENT_STYLES[colorKey].hex }}
                      title={ACCENT_STYLES[colorKey].label}
                    >
                      {branding.accentColor === colorKey && (
                        <CheckCircle2 className="w-4 h-4 text-slate-900 dark:text-slate-100" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Brand Logo URL (HTTPS)</label>
                <input
                  type="url"
                  value={branding.logoUrl}
                  onChange={(e) => setBranding({ ...branding, logoUrl: e.target.value })}
                  placeholder="https://yourdomain.com/logo.png"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Default Pay Button Label</label>
                <input
                  type="text"
                  value={branding.defaultButtonLabel}
                  onChange={(e) =>
                    setBranding({ ...branding, defaultButtonLabel: e.target.value })
                  }
                  placeholder="Pay Securely"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="text-slate-500 dark:text-slate-400 block mb-1">Checkout Header Tagline</label>
              <input
                type="text"
                value={branding.headerTagline}
                onChange={(e) => setBranding({ ...branding, headerTagline: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="border-t border-slate-200 dark:border-slate-700 pt-4 space-y-3">
              <div className="font-semibold text-slate-900 dark:text-slate-100">Default Thank-You Page &amp; Auto-Redirect</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-500 dark:text-slate-400 block mb-1">Thank-You Headline</label>
                  <input
                    type="text"
                    value={branding.defaultThankYouTitle}
                    onChange={(e) =>
                      setBranding({ ...branding, defaultThankYouTitle: e.target.value })
                    }
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-slate-500 dark:text-slate-400 block mb-1">
                    Default Redirect URL (Optional https://...)
                  </label>
                  <input
                    type="url"
                    value={branding.defaultRedirectUrl}
                    onChange={(e) =>
                      setBranding({ ...branding, defaultRedirectUrl: e.target.value })
                    }
                    placeholder="https://yourwebsite.com/order-success"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Thank-You Message</label>
                <textarea
                  rows={2}
                  value={branding.defaultThankYouMessage}
                  onChange={(e) =>
                    setBranding({ ...branding, defaultThankYouMessage: e.target.value })
                  }
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5">
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={branding.showCouponBox}
                  onChange={(e) => setBranding({ ...branding, showCouponBox: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600"
                />
                Show Coupon Code Box by default
              </label>
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={branding.showSecurityBadges}
                  onChange={(e) =>
                    setBranding({ ...branding, showSecurityBadges: e.target.checked })
                  }
                  className="rounded border-slate-300 dark:border-slate-600"
                />
                Show SSL &amp; PCI-DSS Trust Badges
              </label>
            </div>

            <button
              type="submit"
              disabled={savingBranding}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg disabled:opacity-50"
            >
              {savingBranding ? 'Saving...' : 'Save Checkout Branding'}
            </button>
          </form>

          {/* Live Mini Preview */}
          <div className="lg:col-span-5 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Live Checkout Page Preview
            </div>
            <div
              className={`rounded-2xl border p-6 space-y-4 shadow-xl transition-colors ${
                isLightPreview
                  ? 'bg-white border-slate-200 text-slate-900'
                  : 'bg-slate-50 border-slate-200 text-slate-900'
              }`}
            >
              <div className="flex items-center gap-3 pb-3 border-b border-slate-500/20">
                {branding.logoUrl ? (
                  <img
                    src={branding.logoUrl}
                    alt="Brand Logo"
                    referrerPolicy="no-referrer"
                    className="h-8 w-auto max-w-[120px] object-contain rounded"
                  />
                ) : (
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-900 dark:text-slate-100 font-bold text-sm"
                    style={{ backgroundColor: activeAccent.hex }}
                  >
                    A
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">Allientic Checkout</div>
                  <div className="text-[10px] opacity-70 truncate">{branding.headerTagline}</div>
                </div>
              </div>

              <div
                className={`rounded-xl p-4 space-y-2 text-xs ${
                  isLightPreview ? 'bg-slate-50 border border-slate-200' : 'bg-white border border-slate-200'
                }`}
              >
                <div className="flex justify-between font-semibold">
                  <span>Pro SaaS Subscription (Monthly)</span>
                  <span className="font-mono">₹2,499.00</span>
                </div>
                {branding.showCouponBox && (
                  <div className="flex gap-2 pt-2">
                    <div
                      className={`flex-1 rounded px-2.5 py-1.5 text-[11px] opacity-60 border ${
                        isLightPreview ? 'bg-white border-slate-300' : 'bg-slate-50 border-slate-300'
                      }`}
                    >
                      Promo code (e.g. LAUNCH20)
                    </div>
                    <div className="px-2.5 py-1.5 rounded text-[11px] font-semibold border border-slate-500/30">
                      Apply
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="w-full py-2.5 rounded-xl text-xs font-bold text-slate-900 dark:text-slate-100 shadow-md"
                style={{ backgroundColor: activeAccent.hex }}
              >
                {branding.defaultButtonLabel || 'Pay Securely'} · ₹2,499.00
              </button>

              {branding.defaultRedirectUrl && (
                <div className="text-[10px] opacity-70 flex items-center gap-1 font-mono truncate">
                  <ExternalLink className="w-3 h-3 shrink-0" />
                  Redirects to: {branding.defaultRedirectUrl}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
