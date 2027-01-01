import React, { useEffect, useState } from 'react';
import { adminFetch } from '../lib/adminAuthClient.ts';
import {
  X,
  Sliders,
  Plus,
  Trash2,
  Sparkles,
  Repeat,
  IndianRupee,
  Palette,
  CheckCircle2,
} from 'lucide-react';
import {
  ACCENT_STYLES,
  DEFAULT_LINK_ZOHO_CONFIG,
  PaymentLinkZohoConfig,
  ZohoAccentColor,
  ZohoCustomFieldDef,
  normalizePaymentLinkZohoConfig,
} from '../types/zohoCheckout.ts';

interface LinkPageCustomizerModalProps {
  open: boolean;
  onClose: () => void;
  link: any | null;
  productName: string;
  onSaved: () => Promise<void> | void;
  showToast: (msg: string) => void;
}

export const LinkPageCustomizerModal: React.FC<LinkPageCustomizerModalProps> = ({
  open,
  onClose,
  link,
  productName,
  onSaved,
  showToast,
}) => {
  const [cfg, setCfg] = useState<PaymentLinkZohoConfig>({ ...DEFAULT_LINK_ZOHO_CONFIG });
  const [suggestedInput, setSuggestedInput] = useState<string>('500, 1000, 2500, 5000');
  const [saving, setSaving] = useState<boolean>(false);

  // New custom field draft
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<ZohoCustomFieldDef['type']>('text');
  const [newFieldRequired, setNewFieldRequired] = useState(false);
  const [newFieldPlaceholder, setNewFieldPlaceholder] = useState('');
  const [newFieldOptions, setNewFieldOptions] = useState('');

  useEffect(() => {
    if (!open || !link) return;
    const normalized = normalizePaymentLinkZohoConfig(link.zohoConfig);
    setCfg(normalized);
    setSuggestedInput((normalized.suggestedAmountsRupees || [500, 1000, 2500]).join(', '));
  }, [open, link]);

  if (!open || !link) return null;

  const handleAddCustomField = () => {
    const label = newFieldLabel.trim();
    if (!label) {
      showToast('Enter a label for the custom field first.');
      return;
    }
    const field: ZohoCustomFieldDef = {
      id: `cf_${Date.now().toString(36)}`,
      label,
      type: newFieldType,
      required: newFieldRequired,
      placeholder: newFieldPlaceholder.trim(),
      options:
        newFieldType === 'select'
          ? newFieldOptions
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
    };
    setCfg((prev) => ({ ...prev, customFields: [...prev.customFields, field] }));
    setNewFieldLabel('');
    setNewFieldPlaceholder('');
    setNewFieldOptions('');
    setNewFieldRequired(false);
  };

  const handleRemoveField = (id: string) => {
    setCfg((prev) => ({
      ...prev,
      customFields: prev.customFields.filter((f) => f.id !== id),
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const parsedSuggested = suggestedInput
        .split(',')
        .map((s) => Math.round(Number(s.trim())))
        .filter((n) => Number.isFinite(n) && n >= 1);

      const nextPayload: PaymentLinkZohoConfig = {
        ...cfg,
        suggestedAmountsRupees: parsedSuggested.length > 0 ? parsedSuggested : [500, 1000, 2500],
      };

      const res = await adminFetch(`/api/v1/payment-links/${link.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zohoConfig: nextPayload }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Failed to save payment page settings');
        return;
      }
      await onSaved();
      showToast(`Saved checkout page customization for /pay/${link.linkToken}`);
      onClose();
    } catch (err: any) {
      showToast(err.message || 'Could not save customization');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-700 shrink-0">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-600" />
              Customize Payment Page — /pay/{link.linkToken}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {productName} · Configure pricing mode, custom checkout fields, theme, thank-you message &amp; redirect URL
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 space-y-6 overflow-y-auto text-xs">
          {/* 1. Pricing & Billing Mode */}
          <div className="space-y-3">
            <h4 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <IndianRupee className="w-3.5 h-3.5 text-emerald-600" />
              1. Payment Type (Fixed Price, Customer-Entered Amount / Donations, or Recurring Plan)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                {
                  id: 'FIXED',
                  title: 'Fixed Product Price',
                  desc: 'Standard one-time checkout using product unit price',
                },
                {
                  id: 'CUSTOMER_AMOUNT',
                  title: 'Customer-Entered / Donations',
                  desc: 'Customer chooses amount with quick-pick tiers & min/max',
                },
                {
                  id: 'RECURRING',
                  title: 'Recurring / Subscription',
                  desc: 'Weekly, monthly, quarterly, or yearly plan + setup fee',
                },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setCfg((prev) => ({ ...prev, pricingMode: m.id as any }))}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    cfg.pricingMode === m.id
                      ? 'bg-emerald-50/90 border-emerald-500 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div className="font-bold text-slate-900 dark:text-slate-100">{m.title}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{m.desc}</div>
                </button>
              ))}
            </div>

            {cfg.pricingMode === 'CUSTOMER_AMOUNT' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
                <div>
                  <label className="text-slate-500 dark:text-slate-400 block mb-1">Minimum Amount (₹)</label>
                  <input
                    type="number"
                    min={1}
                    value={Math.round((cfg.minAmountPaise || 100) / 100)}
                    onChange={(e) =>
                      setCfg((prev) => ({
                        ...prev,
                        minAmountPaise: Math.max(100, Math.round(Number(e.target.value || 1) * 100)),
                      }))
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-500 dark:text-slate-400 block mb-1">Maximum Amount (₹)</label>
                  <input
                    type="number"
                    min={1}
                    value={Math.round((cfg.maxAmountPaise || 50000000) / 100)}
                    onChange={(e) =>
                      setCfg((prev) => ({
                        ...prev,
                        maxAmountPaise: Math.max(100, Math.round(Number(e.target.value || 500000) * 100)),
                      }))
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-500 dark:text-slate-400 block mb-1">Quick-Pick Chips (₹, comma-sep)</label>
                  <input
                    type="text"
                    value={suggestedInput}
                    onChange={(e) => setSuggestedInput(e.target.value)}
                    placeholder="500, 1000, 2500, 5000"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>
            )}

            {cfg.pricingMode === 'RECURRING' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
                <div>
                  <label className="text-slate-500 dark:text-slate-400 block mb-1 flex items-center gap-1">
                    <Repeat className="w-3 h-3 text-emerald-600" />
                    Billing Frequency
                  </label>
                  <select
                    value={cfg.billingFrequency}
                    onChange={(e) =>
                      setCfg((prev) => ({ ...prev, billingFrequency: e.target.value as any }))
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  >
                    <option value="WEEKLY">Weekly</option>
                    <option value="MONTHLY">Monthly</option>
                    <option value="QUARTERLY">Quarterly (Every 3 Months)</option>
                    <option value="YEARLY">Yearly (Annual)</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-500 dark:text-slate-400 block mb-1">Billing Cycles (0 = Auto-Renew)</label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={cfg.billingCycles}
                    onChange={(e) =>
                      setCfg((prev) => ({
                        ...prev,
                        billingCycles: Math.max(0, Math.round(Number(e.target.value || 0))),
                      }))
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-500 dark:text-slate-400 block mb-1">One-Time Setup Fee (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={Math.round((cfg.setupFeePaise || 0) / 100)}
                    onChange={(e) =>
                      setCfg((prev) => ({
                        ...prev,
                        setupFeePaise: Math.max(0, Math.round(Number(e.target.value || 0) * 100)),
                      }))
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 2. Custom Checkout Fields Builder */}
          <div className="space-y-3 border-t border-slate-200 dark:border-slate-700 pt-5">
            <h4 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
              2. Custom Checkout Form Fields (Collect extra customer info before payment)
            </h4>

            {cfg.customFields.length > 0 && (
              <div className="space-y-2">
                {cfg.customFields.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{f.label}</span>
                      <span className="ml-2 text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {f.type}
                      </span>
                      {f.required && (
                        <span className="ml-1.5 text-[10px] font-mono text-rose-600">REQUIRED</span>
                      )}
                      {f.type === 'select' && f.options && f.options.length > 0 && (
                        <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                          Options: {f.options.join(', ')}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveField(f.id)}
                      className="p-1 text-rose-600 hover:text-slate-900 dark:hover:text-slate-100 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <input
                  type="text"
                  value={newFieldLabel}
                  onChange={(e) => setNewFieldLabel(e.target.value)}
                  placeholder="Field label (e.g. Website Domain)"
                  className="sm:col-span-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
                <select
                  value={newFieldType}
                  onChange={(e) => setNewFieldType(e.target.value as any)}
                  className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                >
                  <option value="text">Text Input</option>
                  <option value="email">Email</option>
                  <option value="number">Number</option>
                  <option value="select">Dropdown Select</option>
                  <option value="checkbox">Checkbox</option>
                  <option value="date">Date</option>
                </select>
                <label className="flex items-center gap-2 px-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newFieldRequired}
                    onChange={(e) => setNewFieldRequired(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600"
                  />
                  Required
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={newFieldPlaceholder}
                  onChange={(e) => setNewFieldPlaceholder(e.target.value)}
                  placeholder="Placeholder hint (optional)"
                  className="sm:col-span-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleAddCustomField}
                  className="inline-flex items-center justify-center gap-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-emerald-700 dark:text-emerald-400 font-semibold rounded-lg px-3 py-2 border border-slate-300 dark:border-slate-600"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Field
                </button>
              </div>
              {newFieldType === 'select' && (
                <input
                  type="text"
                  value={newFieldOptions}
                  onChange={(e) => setNewFieldOptions(e.target.value)}
                  placeholder="Dropdown options separated by commas (e.g. Starter, Growth, Enterprise)"
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              )}
            </div>
          </div>

          {/* 3. Theme, Accent, Button Label & Options */}
          <div className="space-y-3 border-t border-slate-200 dark:border-slate-700 pt-5">
            <h4 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-emerald-600" />
              3. Page Appearance &amp; Checkout Options
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Checkout Theme Override</label>
                <select
                  value={cfg.themeMode || ''}
                  onChange={(e) =>
                    setCfg((prev) => ({
                      ...prev,
                      themeMode: e.target.value ? (e.target.value as any) : undefined,
                    }))
                  }
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                >
                  <option value="">Use Global Theme</option>
                  <option value="DARK">Dark Slate Mode</option>
                  <option value="LIGHT">Clean Light Mode</option>
                </select>
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Accent Color Override</label>
                <select
                  value={cfg.accentColor || ''}
                  onChange={(e) =>
                    setCfg((prev) => ({
                      ...prev,
                      accentColor: e.target.value ? (e.target.value as ZohoAccentColor) : undefined,
                    }))
                  }
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                >
                  <option value="">Use Global Accent</option>
                  {Object.entries(ACCENT_STYLES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Custom Pay Button Label</label>
                <input
                  type="text"
                  value={cfg.buttonLabel || ''}
                  onChange={(e) => setCfg((prev) => ({ ...prev, buttonLabel: e.target.value }))}
                  placeholder="e.g. Subscribe Now / Donate"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5 pt-1">
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.allowCoupons}
                  onChange={(e) => setCfg((prev) => ({ ...prev, allowCoupons: e.target.checked }))}
                  className="rounded border-slate-300 dark:border-slate-600"
                />
                Allow Coupon Codes on this link
              </label>
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.collectGstin}
                  onChange={(e) => setCfg((prev) => ({ ...prev, collectGstin: e.target.checked }))}
                  className="rounded border-slate-300 dark:border-slate-600"
                />
                Show Company &amp; GSTIN fields
              </label>
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.collectShippingAddress}
                  onChange={(e) =>
                    setCfg((prev) => ({ ...prev, collectShippingAddress: e.target.checked }))
                  }
                  className="rounded border-slate-300 dark:border-slate-600"
                />
                Collect Shipping Address
              </label>
            </div>
          </div>

          {/* 4. Thank-You Message & Post-Payment Redirect URL */}
          <div className="space-y-3 border-t border-slate-200 dark:border-slate-700 pt-5">
            <h4 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              4. Thank-You Message &amp; Post-Payment Redirect URL
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Custom Thank-You Headline</label>
                <input
                  type="text"
                  value={cfg.thankYouTitle || ''}
                  onChange={(e) => setCfg((prev) => ({ ...prev, thankYouTitle: e.target.value }))}
                  placeholder="Welcome aboard! Payment confirmed."
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">
                  Auto-Redirect URL After Payment (Optional https://...)
                </label>
                <input
                  type="url"
                  value={cfg.redirectUrl || ''}
                  onChange={(e) => setCfg((prev) => ({ ...prev, redirectUrl: e.target.value }))}
                  placeholder="https://yourwebsite.com/thank-you"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-3">
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Custom Thank-You Message</label>
                <textarea
                  rows={2}
                  value={cfg.thankYouMessage || ''}
                  onChange={(e) => setCfg((prev) => ({ ...prev, thankYouMessage: e.target.value }))}
                  placeholder="Show instructions, onboarding steps, or download notes after successful payment..."
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1">Redirect Delay (sec)</label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={cfg.redirectDelaySeconds ?? 5}
                  onChange={(e) =>
                    setCfg((prev) => ({
                      ...prev,
                      redirectDelaySeconds: Math.max(0, Math.min(30, Number(e.target.value || 5))),
                    }))
                  }
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Payment Page Settings'}
          </button>
        </div>
      </div>
    </div>
  );
};
