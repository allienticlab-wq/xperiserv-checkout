export type ZohoPricingMode = 'FIXED' | 'CUSTOMER_AMOUNT' | 'RECURRING';
export type ZohoBillingFrequency = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
export type ZohoAccentColor = 'emerald' | 'blue' | 'indigo' | 'violet' | 'rose' | 'amber';
export type ZohoThemeMode = 'DARK' | 'LIGHT';

export interface ZohoCustomFieldDef {
  id: string;
  label: string;
  type: 'text' | 'email' | 'number' | 'select' | 'checkbox' | 'date';
  required: boolean;
  placeholder?: string;
  options?: string[];
}

export interface PaymentLinkZohoConfig {
  pricingMode: ZohoPricingMode;
  minAmountPaise: number;
  maxAmountPaise: number;
  suggestedAmountsRupees: number[];
  billingFrequency: ZohoBillingFrequency;
  billingCycles: number; // 0 = auto-renew until cancelled
  setupFeePaise: number;
  allowCoupons: boolean;
  collectShippingAddress: boolean;
  collectGstin: boolean;
  customFields: ZohoCustomFieldDef[];
  themeMode?: ZohoThemeMode;
  accentColor?: ZohoAccentColor;
  buttonLabel?: string;
  thankYouTitle?: string;
  thankYouMessage?: string;
  redirectUrl?: string;
  redirectDelaySeconds?: number;
  viewsCount: number;
}

export interface GlobalCheckoutBranding {
  logoUrl: string;
  themeMode: ZohoThemeMode;
  accentColor: ZohoAccentColor;
  headerTagline: string;
  defaultButtonLabel: string;
  defaultThankYouTitle: string;
  defaultThankYouMessage: string;
  defaultRedirectUrl: string;
  redirectDelaySeconds: number;
  showSecurityBadges: boolean;
  showCouponBox: boolean;
}

export const DEFAULT_LINK_ZOHO_CONFIG: PaymentLinkZohoConfig = {
  pricingMode: 'FIXED',
  minAmountPaise: 100,
  maxAmountPaise: 50000000,
  suggestedAmountsRupees: [500, 1000, 2500, 5000],
  billingFrequency: 'MONTHLY',
  billingCycles: 0,
  setupFeePaise: 0,
  allowCoupons: true,
  collectShippingAddress: false,
  collectGstin: true,
  customFields: [],
  viewsCount: 0,
};

export const DEFAULT_GLOBAL_CHECKOUT_BRANDING: GlobalCheckoutBranding = {
  logoUrl: '',
  themeMode: 'DARK',
  accentColor: 'emerald',
  headerTagline: 'Verified Hosted Checkout · Instant GST Invoice & Multi-Gateway Protection',
  defaultButtonLabel: 'Pay Securely',
  defaultThankYouTitle: 'Payment Verified & Order Confirmed',
  defaultThankYouMessage: 'Thank you for your purchase! Your official GST invoice and receipt have been emailed.',
  defaultRedirectUrl: '',
  redirectDelaySeconds: 5,
  showSecurityBadges: true,
  showCouponBox: true,
};

export function sanitizeSafeHttpUrl(raw?: string | null): string {
  const str = String(raw || '').trim();
  if (!str) return '';
  try {
    const parsed = new URL(str);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function normalizePaymentLinkZohoConfig(
  raw?: Partial<PaymentLinkZohoConfig> | null
): PaymentLinkZohoConfig {
  const input = raw || {};
  const pricingMode: ZohoPricingMode =
    input.pricingMode === 'CUSTOMER_AMOUNT' || input.pricingMode === 'RECURRING'
      ? input.pricingMode
      : 'FIXED';
  const billingFrequency: ZohoBillingFrequency =
    input.billingFrequency === 'WEEKLY' ||
    input.billingFrequency === 'QUARTERLY' ||
    input.billingFrequency === 'YEARLY'
      ? input.billingFrequency
      : 'MONTHLY';
  const validAccents: ZohoAccentColor[] = ['emerald', 'blue', 'indigo', 'violet', 'rose', 'amber'];
  const accentColor = validAccents.includes(input.accentColor as ZohoAccentColor)
    ? (input.accentColor as ZohoAccentColor)
    : undefined;
  const themeMode: ZohoThemeMode | undefined =
    input.themeMode === 'LIGHT' || input.themeMode === 'DARK' ? input.themeMode : undefined;

  const customFields: ZohoCustomFieldDef[] = Array.isArray(input.customFields)
    ? input.customFields
        .slice(0, 12)
        .filter((f) => f && String(f.label || '').trim().length > 0)
        .map((f, idx) => ({
          id: String(f.id || `cf_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || `cf_${idx + 1}`,
          label: String(f.label).trim().slice(0, 80),
          type: (['text', 'email', 'number', 'select', 'checkbox', 'date'].includes(f.type)
            ? f.type
            : 'text') as ZohoCustomFieldDef['type'],
          required: Boolean(f.required),
          placeholder: f.placeholder ? String(f.placeholder).trim().slice(0, 120) : '',
          options: Array.isArray(f.options)
            ? f.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 20)
            : [],
        }))
    : [];

  const suggestedAmountsRupees = Array.isArray(input.suggestedAmountsRupees)
    ? input.suggestedAmountsRupees
        .map((n) => Math.round(Number(n)))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= 10000000)
        .slice(0, 8)
    : DEFAULT_LINK_ZOHO_CONFIG.suggestedAmountsRupees;

  const minAmountPaise = Math.max(100, Math.round(Number(input.minAmountPaise ?? 100) || 100));
  const maxAmountPaise = Math.max(
    minAmountPaise,
    Math.min(500000000, Math.round(Number(input.maxAmountPaise ?? 50000000) || 50000000))
  );

  return {
    pricingMode,
    minAmountPaise,
    maxAmountPaise,
    suggestedAmountsRupees: suggestedAmountsRupees.length > 0 ? suggestedAmountsRupees : [500, 1000, 2500],
    billingFrequency,
    billingCycles: Math.max(0, Math.min(120, Math.round(Number(input.billingCycles || 0)))),
    setupFeePaise: Math.max(0, Math.min(50000000, Math.round(Number(input.setupFeePaise || 0)))),
    allowCoupons: input.allowCoupons !== false,
    collectShippingAddress: Boolean(input.collectShippingAddress),
    collectGstin: input.collectGstin !== false,
    customFields,
    themeMode,
    accentColor,
    buttonLabel: input.buttonLabel ? String(input.buttonLabel).trim().slice(0, 48) : '',
    thankYouTitle: input.thankYouTitle ? String(input.thankYouTitle).trim().slice(0, 100) : '',
    thankYouMessage: input.thankYouMessage ? String(input.thankYouMessage).trim().slice(0, 400) : '',
    redirectUrl: sanitizeSafeHttpUrl(input.redirectUrl),
    redirectDelaySeconds: Math.max(0, Math.min(30, Math.round(Number(input.redirectDelaySeconds ?? 5)))),
    viewsCount: Math.max(0, Math.round(Number(input.viewsCount || 0))),
  };
}

export function normalizeGlobalCheckoutBranding(
  raw?: Partial<GlobalCheckoutBranding> | null
): GlobalCheckoutBranding {
  const input = raw || {};
  const validAccents: ZohoAccentColor[] = ['emerald', 'blue', 'indigo', 'violet', 'rose', 'amber'];
  return {
    logoUrl: sanitizeSafeHttpUrl(input.logoUrl),
    themeMode: input.themeMode === 'LIGHT' ? 'LIGHT' : 'DARK',
    accentColor: validAccents.includes(input.accentColor as ZohoAccentColor)
      ? (input.accentColor as ZohoAccentColor)
      : 'emerald',
    headerTagline: String(
      input.headerTagline || DEFAULT_GLOBAL_CHECKOUT_BRANDING.headerTagline
    )
      .trim()
      .slice(0, 160),
    defaultButtonLabel: String(
      input.defaultButtonLabel || DEFAULT_GLOBAL_CHECKOUT_BRANDING.defaultButtonLabel
    )
      .trim()
      .slice(0, 48),
    defaultThankYouTitle: String(
      input.defaultThankYouTitle || DEFAULT_GLOBAL_CHECKOUT_BRANDING.defaultThankYouTitle
    )
      .trim()
      .slice(0, 100),
    defaultThankYouMessage: String(
      input.defaultThankYouMessage || DEFAULT_GLOBAL_CHECKOUT_BRANDING.defaultThankYouMessage
    )
      .trim()
      .slice(0, 400),
    defaultRedirectUrl: sanitizeSafeHttpUrl(input.defaultRedirectUrl),
    redirectDelaySeconds: Math.max(0, Math.min(30, Math.round(Number(input.redirectDelaySeconds ?? 5)))),
    showSecurityBadges: input.showSecurityBadges !== false,
    showCouponBox: input.showCouponBox !== false,
  };
}

export const ACCENT_STYLES: Record<
  ZohoAccentColor,
  {
    bg: string;
    bgHover: string;
    text: string;
    border: string;
    softBg: string;
    hex: string;
    label: string;
  }
> = {
  emerald: {
    bg: 'bg-emerald-600',
    bgHover: 'hover:bg-emerald-500',
    text: 'text-emerald-400',
    border: 'border-emerald-500',
    softBg: 'bg-emerald-500/15',
    hex: '#059669',
    label: 'Emerald',
  },
  blue: {
    bg: 'bg-blue-600',
    bgHover: 'hover:bg-blue-500',
    text: 'text-blue-400',
    border: 'border-blue-500',
    softBg: 'bg-blue-500/15',
    hex: '#2563eb',
    label: 'Ocean Blue',
  },
  indigo: {
    bg: 'bg-indigo-600',
    bgHover: 'hover:bg-indigo-500',
    text: 'text-indigo-400',
    border: 'border-indigo-500',
    softBg: 'bg-indigo-500/15',
    hex: '#4f46e5',
    label: 'Indigo',
  },
  violet: {
    bg: 'bg-violet-600',
    bgHover: 'hover:bg-violet-500',
    text: 'text-violet-400',
    border: 'border-violet-500',
    softBg: 'bg-violet-500/15',
    hex: '#7c3aed',
    label: 'Violet',
  },
  rose: {
    bg: 'bg-rose-600',
    bgHover: 'hover:bg-rose-500',
    text: 'text-rose-400',
    border: 'border-rose-500',
    softBg: 'bg-rose-500/15',
    hex: '#e11d48',
    label: 'Rose',
  },
  amber: {
    bg: 'bg-amber-600',
    bgHover: 'hover:bg-amber-500',
    text: 'text-amber-400',
    border: 'border-amber-500',
    softBg: 'bg-amber-500/15',
    hex: '#d97706',
    label: 'Amber',
  },
};
