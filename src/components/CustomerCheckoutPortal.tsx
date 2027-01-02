import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ShieldCheck,
  Lock,
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  FileText,
  Copy,
  Check,
  Search,
  Package,
  ArrowRight,
  AlertTriangle,
  Truck,
  ExternalLink,
  Globe,
  Repeat,
  Tag,
  Mail,
  Menu,
  X,
  User,
} from 'lucide-react';
import {
  XperiservPolicyFooter,
  XperiservPolicyModal,
} from './XperiservPolicyFooter.tsx';
import { InvoicePreviewModal } from './AdminModals.tsx';
import {
  XPERISERV_POLICIES,
  XPERISERV_POLICY_VERSION,
  XperiservPolicy,
} from '../data/xperiservPolicies.ts';
import {
  ACCENT_STYLES,
  DEFAULT_GLOBAL_CHECKOUT_BRANDING,
  GlobalCheckoutBranding,
  PaymentLinkZohoConfig,
  normalizeGlobalCheckoutBranding,
  normalizePaymentLinkZohoConfig,
  sanitizeSafeHttpUrl,
} from '../types/zohoCheckout.ts';
import { SaasPricingSection, SaasPlan } from './SaasPricingSection.tsx';
import { PoliciesPage } from './PoliciesPage.tsx';
import { CustomerAccountPortal } from './CustomerAccountPortal.tsx';
import { COMPANY_LEGAL_NAME } from '../data/xperiservPolicies.ts';

interface CheckoutItem {
  productId?: number;
  sku: string;
  name: string;
  description: string;
  quantity: number;
  unitPricePaise: number;
  taxRatePercent: number;
}

const PORTAL_MODE_ORDER: Record<string, number> = {
  PRICING: 0,
  PRODUCTS: 1,
  PRIVATE_LINK: 2,
  CHECKOUT: 2,
  TRACK_ORDER: 3,
  ACCOUNT: 4,
  POLICIES: 5,
};

const SLIDE_EASE = [0.22, 1, 0.36, 1] as const;

const portalSlideVariants = {
  enter: (direction: number) => ({
    opacity: 0,
    x: direction >= 0 ? 28 : -28,
  }),
  center: {
    opacity: 1,
    x: 0,
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction >= 0 ? -20 : 20,
  }),
};

const stepSlideVariants = {
  enter: (direction: number) => ({
    opacity: 0,
    x: direction >= 0 ? 34 : -34,
  }),
  center: {
    opacity: 1,
    x: 0,
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction >= 0 ? -26 : 26,
  }),
};

const CHECKOUT_STEPS = [
  { id: 1 as const, label: 'Contact & Email', short: 'Contact' },
  { id: 2 as const, label: 'Payment Method', short: 'Payment' },
  { id: 3 as const, label: 'Review & Pay', short: 'Review' },
];

export type CustomerPortalMode =
  | 'PRICING'
  | 'PRODUCTS'
  | 'CHECKOUT'
  | 'TRACK_ORDER'
  | 'PRIVATE_LINK'
  | 'POLICIES'
  | 'ACCOUNT';

interface CustomerCheckoutPortalProps {
  session: any;
  order: any;
  products: any[];
  paymentLinks?: any[];
  gateways: any[];
  brandSettings: any;
  initialMode?: CustomerPortalMode;
  initialTrackOrderId?: string;
  initialPrivateLinkToken?: string;
  initialPolicySlug?: string;
  onNavigate?: (path: string) => void;
  onPaymentComplete: () => Promise<void>;
  onSwitchSession: (sessionToken: string) => void;
}

export const CustomerCheckoutPortal: React.FC<CustomerCheckoutPortalProps> = ({
  session,
  order,
  products,
  paymentLinks = [],
  gateways,
  brandSettings,
  initialMode = 'PRICING',
  initialTrackOrderId = '',
  initialPrivateLinkToken = '',
  initialPolicySlug = '',
  onNavigate,
  onPaymentComplete,
  onSwitchSession,
}) => {
  const [portalMode, setPortalMode] = useState<CustomerPortalMode>(initialMode);
  const [portalDirection, setPortalDirection] = useState<number>(1);
  const prevPortalModeRef = useRef<CustomerPortalMode>(initialMode);
  const [checkoutStep, setCheckoutStep] = useState<1 | 2 | 3>(1);
  const [checkoutStepDir, setCheckoutStepDir] = useState<number>(1);
  const [activePolicySlug, setActivePolicySlug] = useState<string>(initialPolicySlug);
  const [activatingPlanId, setActivatingPlanId] = useState<number | null>(null);
  const [saasPlanError, setSaasPlanError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  const changePortalMode = (nextMode: CustomerPortalMode) => {
    const prevOrder = PORTAL_MODE_ORDER[prevPortalModeRef.current] ?? 0;
    const nextOrder = PORTAL_MODE_ORDER[nextMode] ?? 0;
    if (nextOrder !== prevOrder) {
      setPortalDirection(nextOrder > prevOrder ? 1 : -1);
    }
    prevPortalModeRef.current = nextMode;
    setPortalMode(nextMode);
  };

  const navigateToPath = (path: string, modeOverride?: CustomerPortalMode, policySlug?: string) => {
    setMobileMenuOpen(false);
    if (onNavigate) {
      onNavigate(path);
    } else if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    if (modeOverride) changePortalMode(modeOverride);
    if (policySlug !== undefined) setActivePolicySlug(policySlug);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateMode = (mode: CustomerPortalMode, customPath?: string) => {
    const defaultPaths: Record<CustomerPortalMode, string> = {
      PRICING: '/',
      PRODUCTS: '/products',
      CHECKOUT: '/checkout',
      PRIVATE_LINK: '/private-link',
      TRACK_ORDER: '/track-order',
      POLICIES: '/policies',
      ACCOUNT: '/account',
    };
    const targetPath = customPath || defaultPaths[mode];
    navigateToPath(targetPath, mode);
  };

  useEffect(() => {
    changePortalMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialPolicySlug !== undefined) {
      setActivePolicySlug(initialPolicySlug);
    }
  }, [initialPolicySlug]);

  // Policy Modal Viewer State
  const [openPolicyModalId, setOpenPolicyModalId] = useState<XperiservPolicy['id'] | 'ALL' | null>(
    null
  );
  const [externalRedirectUrl, setExternalRedirectUrl] = useState<string | null>(null);

  // Mandatory Allientic Global Internet Services Policy Acceptance Checkbox
  const [acceptedTermsAndPrivacy, setAcceptedTermsAndPrivacy] = useState<boolean>(true);

  const enabledGateways = gateways.filter((g) => g.enabled);
  const [selectedCurrency, setSelectedCurrency] = useState<string>('INR');

  // Guest Customer Details (Production clean defaults)
  const [customerName, setCustomerName] = useState<string>(order?.customerName || '');
  const [customerEmail, setCustomerEmail] = useState<string>(order?.customerEmail || '');
  const [customerMobile, setCustomerMobile] = useState<string>(order?.customerMobile || '');
  const [customerGstin, setCustomerGstin] = useState<string>(() => {
    try {
      const parsed = JSON.parse(order?.billingAddress || '{}');
      return parsed.gstin || '';
    } catch {
      return '';
    }
  });
  const [companyName, setCompanyName] = useState<string>(() => {
    try {
      const parsed = JSON.parse(order?.billingAddress || '{}');
      return parsed.companyName || '';
    } catch {
      return '';
    }
  });
  const [billingAddressText, setBillingAddressText] = useState<string>(() => {
    try {
      const parsed = JSON.parse(order?.billingAddress || '{}');
      return [parsed.line1, parsed.city, parsed.state, parsed.postalCode]
        .filter(Boolean)
        .join(', ');
    } catch {
      return order?.billingAddress || '';
    }
  });
  const [shippingAddressText, setShippingAddressText] = useState<string>('');
  const [customerInvoiceOrder, setCustomerInvoiceOrder] = useState<any | null>(null);

  // IP & Location-Based Multi-Currency + Merchant GSTIN State
  const DEFAULT_CURRENCIES: Record<
    string,
    { code: string; symbol: string; name: string; rateFromInr: number; flag: string }
  > = {
    INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee', rateFromInr: 1, flag: '🇮🇳' },
    USD: { code: 'USD', symbol: '$', name: 'US Dollar', rateFromInr: 0.0119, flag: '🇺🇸' },
    EUR: { code: 'EUR', symbol: '€', name: 'Euro', rateFromInr: 0.011, flag: '🇪🇺' },
    GBP: { code: 'GBP', symbol: '£', name: 'British Pound', rateFromInr: 0.0094, flag: '🇬🇧' },
    AED: { code: 'AED', symbol: 'AED ', name: 'UAE Dirham', rateFromInr: 0.0437, flag: '🇦🇪' },
    SGD: { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', rateFromInr: 0.016, flag: '🇸🇬' },
    AUD: { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', rateFromInr: 0.0183, flag: '🇦🇺' },
    CAD: { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', rateFromInr: 0.0166, flag: '🇨🇦' },
  };

  const [geoInfo, setGeoInfo] = useState<{
    ip: string;
    countryCode: string;
    countryName: string;
    city: string;
    region: string;
    isp: string;
    currency: string;
    symbol: string;
    currencies: typeof DEFAULT_CURRENCIES;
    merchantTaxConfig: {
      merchantGstin: string;
      legalEntityName: string;
      stateCode: string;
      defaultHsnSac: string;
      panNumber: string;
    };
  }>({
    ip: '',
    countryCode: 'IN',
    countryName: 'India',
    city: '',
    region: '',
    isp: '',
    currency: 'INR',
    symbol: '₹',
    currencies: DEFAULT_CURRENCIES,
    merchantTaxConfig: {
      merchantGstin: '',
      legalEntityName: '',
      stateCode: '',
      defaultHsnSac: '998314',
      panNumber: '',
    },
  });

  // Zoho Payments and Easebuzz India are strictly Domestic India (IN + INR) only
  const isIndiaDomestic =
    selectedCurrency === 'INR' && (!geoInfo.countryCode || geoInfo.countryCode.toUpperCase() === 'IN');
  const isDomesticOnlyCode = (code: string) =>
    code === 'ZOHO_PAYMENTS' || code === 'EASEBUZZ';
  const checkoutGateways = enabledGateways.filter(
    (g) => !isDomesticOnlyCode(g.code) || isIndiaDomestic
  );
  const domesticHiddenByRegionOrCurrency =
    !isIndiaDomestic && enabledGateways.some((g) => isDomesticOnlyCode(g.code));

  const defaultGw =
    checkoutGateways.find((g) => g.code === session?.selectedGateway) ||
    checkoutGateways.find((g) => g.isDefault) ||
    checkoutGateways[0] ||
    enabledGateways[0];

  // Customer Gateway Choice: PayU India, Zoho Payments (India), Easebuzz (India), PayPal, or PayGlocal
  const [selectedGatewayCode, setSelectedGatewayCode] = useState<
    'PAYU' | 'ZOHO_PAYMENTS' | 'PAYPAL' | 'PAYGLOCAL' | 'EASEBUZZ'
  >(
    (defaultGw?.code as
      | 'PAYU'
      | 'ZOHO_PAYMENTS'
      | 'PAYPAL'
      | 'PAYGLOCAL'
      | 'EASEBUZZ') || 'PAYU'
  );
  const [enableZohoAutoPay, setEnableZohoAutoPay] = useState(false);
  const [zohoAutoPayFrequency, setZohoAutoPayFrequency] = useState<
    'weekly' | 'fortnightly' | 'monthly' | 'bi_monthly' | 'half_yearly' | 'yearly' | 'as_presented'
  >('monthly');

  useEffect(() => {
    if (
      checkoutGateways.length > 0 &&
      !checkoutGateways.some((g) => g.code === selectedGatewayCode)
    ) {
      setSelectedGatewayCode(
        checkoutGateways[0].code as
          | 'PAYU'
          | 'ZOHO_PAYMENTS'
          | 'PAYPAL'
          | 'PAYGLOCAL'
          | 'EASEBUZZ'
      );
    }
  }, [checkoutGateways, selectedGatewayCode]);

  const detectLocationAndCurrency = async (countryOverride?: string) => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      const qs = new URLSearchParams({ tz });
      if (countryOverride) qs.set('country', countryOverride);
      const res = await fetch(`/api/v1/geo-currency?${qs.toString()}`);
      const data = await res.json();
      if (data && data.currency) {
        setGeoInfo((prev) => ({
          ...prev,
          ...data,
          currencies: data.currencies || DEFAULT_CURRENCIES,
          merchantTaxConfig: data.merchantTaxConfig || prev.merchantTaxConfig,
        }));
        setSelectedCurrency(data.currency);
      }
    } catch {
      // Fallback already set
    }
  };

  useEffect(() => {
    detectLocationAndCurrency();
  }, []);

  // Coupon state
  const [couponInput, setCouponInput] = useState<string>(order?.couponCode || '');
  const [couponMessage, setCouponMessage] = useState<string | null>(null);
  const [applyingCoupon, setApplyingCoupon] = useState<boolean>(false);

  // Payment processing & verification state
  const [processing, setProcessing] = useState<boolean>(false);
  const [activatingProductId, setActivatingProductId] = useState<number | null>(null);
  const [simulateOutcome, setSimulateOutcome] = useState<'SUCCESS' | 'FAILURE' | 'PENDING'>(
    'SUCCESS'
  );
  const [paymentResult, setPaymentResult] = useState<any | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState<boolean>(false);
  const [copiedOrderId, setCopiedOrderId] = useState<boolean>(false);

  // Private Purchase Link (/pay/{token}) State — Strictly bound to the exact URL token only (never listed publicly)
  const [privateLinkToken, setPrivateLinkToken] = useState<string>(initialPrivateLinkToken || '');
  const [privateLinkData, setPrivateLinkData] = useState<any | null>(null);
  const [privateLinkLoading, setPrivateLinkLoading] = useState<boolean>(false);
  const [privateQuantity, setPrivateQuantity] = useState<number>(1);
  const [privatePaymentResult, setPrivatePaymentResult] = useState<any | null>(null);

  // Zoho Checkout Parity State: Branding, Customer-Entered Amount, Dynamic Custom Fields, Live Link Coupons & Post-Payment Redirect
  const [globalBranding, setGlobalBranding] = useState<GlobalCheckoutBranding>({
    ...DEFAULT_GLOBAL_CHECKOUT_BRANDING,
  });
  const [customAmountRupeesInput, setCustomAmountRupeesInput] = useState<string>('');
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, any>>({});
  const [linkCouponPreview, setLinkCouponPreview] = useState<{
    code: string;
    discountPaise: number;
    description?: string;
  } | null>(null);
  const [linkCouponError, setLinkCouponError] = useState<string | null>(null);
  const [validatingLinkCoupon, setValidatingLinkCoupon] = useState<boolean>(false);
  const [redirectCountdown, setRedirectCountdown] = useState<number | null>(null);
  const [redirectCancelled, setRedirectCancelled] = useState<boolean>(false);

  // Mandatory Customer Email Verification (6-digit OTP; white-labeled)
  const [emailVerificationToken, setEmailVerificationToken] = useState<string | null>(null);
  const [verifiedEmailAddress, setVerifiedEmailAddress] = useState<string | null>(null);
  const [otpSentToEmail, setOtpSentToEmail] = useState<string | null>(null);
  const [otpCodeInput, setOtpCodeInput] = useState<string>('');
  const [sendingOtp, setSendingOtp] = useState<boolean>(false);
  const [verifyingOtp, setVerifyingOtp] = useState<boolean>(false);
  const [otpCooldown, setOtpCooldown] = useState<number>(0);
  const [otpStatusMessage, setOtpStatusMessage] = useState<string | null>(null);
  const [otpErrorMessage, setOtpErrorMessage] = useState<string | null>(null);

  const normalizedCustomerEmail = customerEmail.trim().toLowerCase();
  const isCurrentEmailVerified = Boolean(
    emailVerificationToken &&
      verifiedEmailAddress &&
      normalizedCustomerEmail &&
      verifiedEmailAddress === normalizedCustomerEmail
  );

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = window.setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [otpCooldown]);

  const handleSendEmailOtp = async () => {
    const emailToVerify = customerEmail.trim().toLowerCase();
    if (!emailToVerify || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailToVerify)) {
      setOtpErrorMessage('Please enter a valid email address first.');
      return;
    }
    setSendingOtp(true);
    setOtpErrorMessage(null);
    setOtpStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/v1/checkout/email-verification/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emailToVerify,
          customerName: customerName.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOtpErrorMessage(data.error || 'Could not send verification code. Please try again.');
        if (data.retryAfterSeconds) {
          setOtpCooldown(Number(data.retryAfterSeconds));
        }
      } else {
        setOtpSentToEmail(emailToVerify);
        setOtpCodeInput('');
        setOtpCooldown(Number(data.cooldownSeconds || 30));
        setOtpStatusMessage(
          data.message || `Verification code sent to ${emailToVerify}. Check your inbox.`
        );
      }
    } catch {
      setOtpErrorMessage('Network error while sending verification code. Please try again.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    const emailToVerify = customerEmail.trim().toLowerCase();
    const code = otpCodeInput.trim();
    if (!/^\d{6}$/.test(code)) {
      setOtpErrorMessage('Please enter the 6-digit verification code from your email.');
      return;
    }
    setVerifyingOtp(true);
    setOtpErrorMessage(null);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/v1/checkout/email-verification/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emailToVerify,
          otp: code,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.verified || !data.emailVerificationToken) {
        setOtpErrorMessage(data.error || 'Verification code is invalid or expired.');
      } else {
        setEmailVerificationToken(data.emailVerificationToken);
        setVerifiedEmailAddress(emailToVerify);
        setOtpSentToEmail(null);
        setOtpCodeInput('');
        setOtpStatusMessage('Email verified successfully.');
        setOtpErrorMessage(null);
      }
    } catch {
      setOtpErrorMessage('Network error while verifying code. Please try again.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  // Public Order Tracking State (/track-order — Direct Order ID lookup, no OTP required)
  const [trackOrderIdInput, setTrackOrderIdInput] = useState<string>(
    initialTrackOrderId || order?.orderNumber || ''
  );
  const [trackContactInput, setTrackContactInput] = useState<string>(order?.customerEmail || '');
  const [trackedData, setTrackedData] = useState<any | null>(null);
  const [trackingLoading, setTrackingLoading] = useState<boolean>(false);
  const [trackingError, setTrackingError] = useState<string | null>(null);

  // Strictly filter out any private products from the public checkout catalogue
  const publicProductsOnly = products.filter((p) => !p.isPrivate && p.active !== false);

  useEffect(() => {
    if (order) {
      setCustomerName(order.customerName || '');
      setCustomerEmail(order.customerEmail || '');
      setCustomerMobile(order.customerMobile || '');
      setCouponInput(order.couponCode || '');
      try {
        const parsed = JSON.parse(order.billingAddress || '{}');
        setCustomerGstin(parsed.gstin || '');
        setCompanyName(parsed.companyName || '');
        if (parsed.line1 || parsed.city) {
          setBillingAddressText(
            [parsed.line1, parsed.city, parsed.state, parsed.postalCode]
              .filter(Boolean)
              .join(', ')
          );
        }
      } catch {
        setCustomerGstin('');
        setCompanyName('');
      }
      setPaymentResult(null);
    }
  }, [order?.id, order?.updatedAt]);

  // Dynamic Policies fetched from server (or fallback to defaults)
  const [livePolicies, setLivePolicies] = useState<XperiservPolicy[]>(XPERISERV_POLICIES);
  const [livePolicyVersion, setLivePolicyVersion] = useState<string>(XPERISERV_POLICY_VERSION);

  useEffect(() => {
    fetch('/api/v1/policies')
      .then((res) => res.json())
      .then((data) => {
        if (data?.policies && Array.isArray(data.policies)) {
          setLivePolicies(data.policies);
          if (data.version) setLivePolicyVersion(data.version);
        }
      })
      .catch(() => {});

    fetch('/api/v1/checkout-branding')
      .then((res) => res.json())
      .then((data) => {
        if (data?.branding) {
          setGlobalBranding(normalizeGlobalCheckoutBranding(data.branding));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (initialPrivateLinkToken) {
      setPrivateLinkToken(initialPrivateLinkToken);
      changePortalMode('PRIVATE_LINK');
    }
  }, [initialPrivateLinkToken]);

  useEffect(() => {
    setCheckoutStep(1);
    setCheckoutStepDir(1);
  }, [session?.sessionToken]);

  const activeCurrencyMeta =
    geoInfo.currencies[selectedCurrency] || DEFAULT_CURRENCIES[selectedCurrency] || DEFAULT_CURRENCIES.INR;

  const formatBaseINR = (paise: number) =>
    `₹${((paise || 0) / 100).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const formatINR = (paise: number, includeInrBase = false) => {
    const inrRupees = (paise || 0) / 100;
    if (selectedCurrency === 'INR' || !activeCurrencyMeta) {
      return formatBaseINR(paise);
    }
    const converted = inrRupees * activeCurrencyMeta.rateFromInr;
    const formattedForeign = `${activeCurrencyMeta.symbol}${converted.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
    return includeInrBase ? `${formattedForeign} (${formatBaseINR(paise)})` : formattedForeign;
  };

  // Fetch Private Purchase Link details from server (/api/v1/pay/:token)
  const fetchPrivateLinkInfo = async (tokenToLoad: string) => {
    if (!tokenToLoad) return;
    const urlParams = new URLSearchParams(window.location.search);
    const hasCallbackTxnid = Boolean(
      urlParams.get('payu_txnid') ||
        urlParams.get('payglocal_txnid') ||
        urlParams.get('zoho_txnid') ||
        urlParams.get('easebuzz_txnid') ||
        urlParams.get('paypal_txnid')
    );
    setPrivateLinkLoading(true);
    if (!hasCallbackTxnid) {
      setErrorMessage(null);
      setPrivatePaymentResult(null);
    }
    try {
      const res = await fetch(`/api/v1/pay/${encodeURIComponent(tokenToLoad)}`);
      const data = await res.json();
      setPrivateLinkData(data);
      setPrivateQuantity(1);
      setLinkCouponPreview(null);
      setLinkCouponError(null);
      const zCfg = normalizePaymentLinkZohoConfig(data?.zohoConfig);
      if (data?.checkoutBranding) {
        setGlobalBranding(normalizeGlobalCheckoutBranding(data.checkoutBranding));
      }
      if (zCfg.pricingMode === 'CUSTOMER_AMOUNT') {
        const defaultAmt =
          zCfg.suggestedAmountsRupees?.[0] ||
          Math.max(1, Math.round((data?.product?.unitPricePaise || 50000) / 100));
        setCustomAmountRupeesInput(String(defaultAmt));
      } else {
        setCustomAmountRupeesInput('');
      }
      const initialFields: Record<string, any> = {};
      for (const f of zCfg.customFields || []) {
        initialFields[f.id] = f.type === 'checkbox' ? false : '';
      }
      setCustomFieldValues(initialFields);
    } catch (err: any) {
      setPrivateLinkData({
        valid: false,
        reason: 'ERROR',
        message: err.message || 'Could not validate private purchase link.',
      });
    } finally {
      setPrivateLinkLoading(false);
    }
  };

  useEffect(() => {
    if (portalMode === 'PRIVATE_LINK' && privateLinkToken) {
      fetchPrivateLinkInfo(privateLinkToken);
    }
  }, [portalMode, privateLinkToken]);

  // Direct Order Tracking by Order ID (No OTP required)
  const handleTrackOrder = async (e?: React.FormEvent, overrideOrderId?: string) => {
    if (e) e.preventDefault();
    const targetId = (overrideOrderId ?? trackOrderIdInput).trim();
    if (!targetId) return;

    setTrackingLoading(true);
    setTrackingError(null);
    try {
      const res = await fetch(`/api/v1/orders/track/${encodeURIComponent(targetId)}`);
      const data = await res.json();
      if (!res.ok) {
        setTrackingError(data.error || 'Order not found');
        setTrackedData(null);
      } else {
        setTrackedData(data);
      }
    } catch (err: any) {
      setTrackingError(err.message || 'Unable to look up Order ID');
    } finally {
      setTrackingLoading(false);
    }
  };

  useEffect(() => {
    if (portalMode === 'TRACK_ORDER' && trackOrderIdInput && !trackedData) {
      handleTrackOrder(undefined, trackOrderIdInput);
    }
  }, [portalMode]);

  // Clicking a Public Admin-created product activates a checkout session for that product
  const handleActivateProductCheckout = async (product: any) => {
    setActivatingProductId(product.id);
    setErrorMessage(null);
    setPaymentResult(null);
    try {
      const res = await fetch('/api/v1/checkout/activate-product', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: product.id,
          sku: product.sku,
          quantity: 1,
          customerName: customerName || 'Customer',
          customerEmail: customerEmail || 'customer@example.com',
          customerMobile: customerMobile || '+91 99999 99999',
          selectedGateway: selectedGatewayCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Could not activate product checkout');
      } else {
        await onPaymentComplete();
        const nextToken = data.checkoutSession.sessionToken;
        onSwitchSession(nextToken);
        navigateMode('CHECKOUT', `/checkout/${nextToken}`);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to activate product checkout');
    } finally {
      setActivatingProductId(null);
    }
  };

  // Start a server-priced SaaS subscription checkout session from a selected pricing plan
  const handleStartPlanCheckout = async ({
    plan,
    billingCycle,
    currency,
  }: {
    plan: SaasPlan;
    billingCycle: 'MONTHLY' | 'YEARLY';
    currency: 'INR' | 'USD';
  }) => {
    setActivatingPlanId(plan.id);
    setSaasPlanError(null);
    setErrorMessage(null);
    setPaymentResult(null);
    try {
      const res = await fetch('/api/v1/saas/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: plan.id,
          billingCycle,
          currency,
          customerName: customerName || 'Subscriber',
          customerEmail: customerEmail || 'subscriber@example.com',
          customerMobile: customerMobile || '+91 99999 99999',
          companyName: companyName || undefined,
          customerGstin: customerGstin || undefined,
          selectedGateway: selectedGatewayCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Could not start plan checkout';
        setSaasPlanError(msg);
        setErrorMessage(msg);
      } else {
        await onPaymentComplete();
        const nextToken = data.checkoutSession.sessionToken;
        onSwitchSession(nextToken);
        navigateMode('CHECKOUT', `/checkout/${nextToken}`);
      }
    } catch (err: any) {
      const msg = err.message || 'Network error starting plan checkout';
      setSaasPlanError(msg);
      setErrorMessage(msg);
    } finally {
      setActivatingPlanId(null);
    }
  };

  const handleApplyCoupon = async () => {
    if (!session || !couponInput.trim()) return;
    setApplyingCoupon(true);
    setCouponMessage(null);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/v1/checkout/sessions/${session.sessionToken}/coupon`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ couponCode: couponInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Coupon could not be applied');
      } else {
        setCouponMessage(
          `Applied ${data.coupon.code}: Saved ${formatINR(data.order.discountAmountPaise)}`
        );
        await onPaymentComplete();
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to validate coupon');
    } finally {
      setApplyingCoupon(false);
    }
  };

  // Helper: Submit Official PayU India Hosted Checkout HTML POST Form (https://secure.payu.in/_payment or https://test.payu.in/_payment)
  const submitPayUHostedForm = (actionUrl: string, formFields: Record<string, string>) => {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = actionUrl;
    // Navigate directly in top-level browser tabs (e.g. checkout.allienticlab.in); use _blank only inside embedded preview iframes where PayU sets X-Frame-Options
    try {
      form.target = window.self === window.top ? '_self' : '_blank';
    } catch {
      form.target = '_blank';
    }
    form.style.display = 'none';

    Object.entries(formFields).forEach(([name, value]) => {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = String(value ?? '');
      form.appendChild(input);
    });

    document.body.appendChild(form);
    form.submit();
  };

  // Detect return from PayU, PayGlocal, Zoho Payments, Easebuzz, or PayPal Hosted Checkout Callback
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const payuTxnid = (params.get('payu_txnid') || '').trim();
    const payuError = (params.get('payu_error') || '').trim();
    const payglocalTxnid = (params.get('payglocal_txnid') || '').trim();
    const payglocalError = (params.get('payglocal_error') || '').trim();
    const zohoTxnid = (params.get('zoho_txnid') || '').trim();
    const zohoError = (params.get('zoho_error') || '').trim();
    const easebuzzTxnid = (params.get('easebuzz_txnid') || '').trim();
    const easebuzzError = (params.get('easebuzz_error') || '').trim();
    const paypalTxnid = (params.get('paypal_txnid') || '').trim();
    const paypalError = (params.get('paypal_error') || '').trim();

    if (payuError) {
      setErrorMessage(payuError);
    } else if (payglocalError) {
      setErrorMessage(payglocalError);
    } else if (zohoError) {
      setErrorMessage(zohoError);
    } else if (easebuzzError) {
      setErrorMessage(easebuzzError);
    } else if (paypalError) {
      setErrorMessage(paypalError);
    }

    const callbackTxnid =
      payuTxnid || payglocalTxnid || zohoTxnid || easebuzzTxnid || paypalTxnid;
    if (!callbackTxnid) return;

    fetch(`/api/v1/payments/by-txnid/${encodeURIComponent(callbackTxnid)}`)
      .then((res) => res.json())
      .then(async (data) => {
        if (!data?.payment) return;
        if (data.payment.status === 'Captured') {
          if (window.location.pathname.startsWith('/pay/')) {
            setPrivatePaymentResult(data);
          } else {
            setPaymentResult(data);
          }
          if (data.order?.orderNumber) {
            setTrackOrderIdInput(data.order.orderNumber);
          }
          await onPaymentComplete();
        } else if (data.payment.status === 'Failed') {
          setErrorMessage(
            data.payment.errorMessage ||
              'Payment was cancelled or declined by gateway. No amount was captured.'
          );
        }
      })
      .catch(() => {});
  }, []);

  // Regular Hosted Session Payment
  const handleExecutePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    if (!acceptedTermsAndPrivacy) {
      setErrorMessage(
        `Please accept the ${COMPANY_LEGAL_NAME} Terms & Conditions and Privacy Policy before completing payment.`
      );
      return;
    }
    if (!isCurrentEmailVerified || !emailVerificationToken) {
      setErrorMessage(
        'Please verify your email address with the 6-digit verification code before completing payment.'
      );
      return;
    }
    setProcessing(true);
    setErrorMessage(null);

    const serializedBillingPayload = JSON.stringify({
      line1: billingAddressText || '',
      gstin: customerGstin.trim().toUpperCase() || undefined,
      companyName: companyName.trim() || undefined,
      merchantGstin: geoInfo.merchantTaxConfig?.merchantGstin || undefined,
      detectedCountry: geoInfo.countryCode || undefined,
      displayCurrency: selectedCurrency,
      exchangeRate: activeCurrencyMeta.rateFromInr,
    });

    try {
      const res = await fetch(`/api/v1/checkout/sessions/${session.sessionToken}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gatewayCode: selectedGatewayCode,
          paymentMethod: 'HOSTED_CHECKOUT',
          instrumentDetail:
            selectedGatewayCode === 'PAYU'
              ? 'PayU India Hosted Checkout'
              : selectedGatewayCode === 'PAYPAL'
              ? 'PayPal Orders v2 Checkout'
              : selectedGatewayCode === 'PAYGLOCAL'
              ? 'PayGlocal Cross-Border & Domestic Checkout'
              : selectedGatewayCode === 'EASEBUZZ'
              ? 'Easebuzz India PG Hosted Checkout'
              : 'Zoho Payments Hosted Checkout',
          customerName,
          customerEmail,
          customerMobile,
          billingAddress: serializedBillingPayload,
          shippingAddress: shippingAddressText || billingAddressText,
          acceptedTermsAndPrivacy,
          acceptedPolicyVersion: XPERISERV_POLICY_VERSION,
          emailVerificationToken,
          ...(selectedGatewayCode === 'ZOHO_PAYMENTS' && selectedCurrency === 'INR' && enableZohoAutoPay
            ? { enableAutoPay: true, autoPayFrequency: zohoAutoPayFrequency }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Payment initiation failed');
        setProcessing(false);
      } else if (data.redirectRequired && data.actionUrl && data.formFields) {
        submitPayUHostedForm(data.actionUrl, data.formFields);
      } else if (data.redirectRequired && data.redirectUrl) {
        setExternalRedirectUrl(data.redirectUrl);
        if (window.self === window.top) {
          window.location.assign(data.redirectUrl);
        } else {
          try {
            window.top?.location.assign(data.redirectUrl);
          } catch {
            // Inside cross-origin iframe: show prominent top-level redirect button
          }
          setProcessing(false);
        }
      } else {
        setPaymentResult(data);
        setTrackOrderIdInput(data.order?.orderNumber || order?.orderNumber || '');
        await onPaymentComplete();
        setProcessing(false);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Network error while communicating with payment gateway');
      setProcessing(false);
    }
  };

  // Dedicated Private Purchase Link (/pay/{token}) Single-Product Checkout Execution
  const handleExecutePrivateLinkPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!privateLinkData?.valid) return;
    if (!acceptedTermsAndPrivacy) {
      setErrorMessage(
        `Please accept the ${COMPANY_LEGAL_NAME} Terms & Conditions and Privacy Policy before completing payment.`
      );
      return;
    }
    if (!isCurrentEmailVerified || !emailVerificationToken) {
      setErrorMessage(
        'Please verify your email address with the 6-digit verification code before completing payment.'
      );
      return;
    }
    setProcessing(true);
    setErrorMessage(null);

    const serializedPrivateBillingPayload = JSON.stringify({
      line1: billingAddressText || '',
      gstin: customerGstin.trim().toUpperCase() || undefined,
      companyName: companyName.trim() || undefined,
      merchantGstin: geoInfo.merchantTaxConfig?.merchantGstin || undefined,
      detectedCountry: geoInfo.countryCode || undefined,
      displayCurrency: selectedCurrency,
      exchangeRate: activeCurrencyMeta.rateFromInr,
    });

    const linkZoho = normalizePaymentLinkZohoConfig(privateLinkData?.zohoConfig);
    const parsedCustomRupees = Number(customAmountRupeesInput);
    if (linkZoho.pricingMode === 'CUSTOMER_AMOUNT') {
      if (!Number.isFinite(parsedCustomRupees) || parsedCustomRupees <= 0) {
        setErrorMessage('Please enter a valid payment amount in INR.');
        setProcessing(false);
        return;
      }
      const enteredPaise = Math.round(parsedCustomRupees * 100);
      if (linkZoho.minAmountPaise && enteredPaise < linkZoho.minAmountPaise) {
        setErrorMessage(`Minimum allowed amount is ${formatBaseINR(linkZoho.minAmountPaise)}.`);
        setProcessing(false);
        return;
      }
      if (linkZoho.maxAmountPaise && enteredPaise > linkZoho.maxAmountPaise) {
        setErrorMessage(`Maximum allowed amount is ${formatBaseINR(linkZoho.maxAmountPaise)}.`);
        setProcessing(false);
        return;
      }
    }

    // Client-side pre-check for required dynamic custom fields (also strictly enforced on server)
    for (const f of linkZoho.customFields || []) {
      const v = customFieldValues[f.id];
      if (f.required) {
        if (f.type === 'checkbox' && !v) {
          setErrorMessage(`Please check the required field: "${f.label}"`);
          setProcessing(false);
          return;
        }
        if (f.type !== 'checkbox' && !String(v ?? '').trim()) {
          setErrorMessage(`Please fill in the required field: "${f.label}"`);
          setProcessing(false);
          return;
        }
      }
    }

    try {
      const res = await fetch(`/api/v1/pay/${encodeURIComponent(privateLinkToken)}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quantity: linkZoho.pricingMode === 'CUSTOMER_AMOUNT' ? 1 : privateQuantity,
          customAmountRupees:
            linkZoho.pricingMode === 'CUSTOMER_AMOUNT' ? parsedCustomRupees : undefined,
          customFieldValues,
          customerName,
          customerEmail,
          customerMobile,
          customerGstin:
            linkZoho.collectGstin !== false ? customerGstin.trim().toUpperCase() || undefined : undefined,
          companyName:
            linkZoho.collectGstin !== false ? companyName.trim() || undefined : undefined,
          billingAddress: serializedPrivateBillingPayload,
          shippingAddress: shippingAddressText || billingAddressText,
          couponCode:
            linkZoho.allowCoupons !== false
              ? linkCouponPreview?.code || couponInput.trim() || undefined
              : undefined,
          gatewayCode: selectedGatewayCode,
          acceptedTermsAndPrivacy: true,
          acceptedPolicyVersion: XPERISERV_POLICY_VERSION,
          emailVerificationToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Private purchase link payment initiation failed');
        setProcessing(false);
      } else if (data.redirectRequired && data.actionUrl && data.formFields) {
        submitPayUHostedForm(data.actionUrl, data.formFields);
      } else if (data.redirectRequired && data.redirectUrl) {
        setExternalRedirectUrl(data.redirectUrl);
        if (window.self === window.top) {
          window.location.assign(data.redirectUrl);
        } else {
          try {
            window.top?.location.assign(data.redirectUrl);
          } catch {
            // Inside cross-origin iframe: show prominent top-level redirect button
          }
          setProcessing(false);
        }
      } else {
        setPrivatePaymentResult(data);
        setTrackOrderIdInput(data.order?.orderNumber || '');
        await onPaymentComplete();
        setProcessing(false);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to complete private link transaction');
      setProcessing(false);
    }
  };

  const items: CheckoutItem[] = (() => {
    try {
      return JSON.parse(order?.itemsJson || '[]');
    } catch {
      return [];
    }
  })();

  const isAlreadyPaid = session?.status === 'Completed' || order?.paymentStatus === 'Captured';

  // Effective Zoho Checkout Branding & Link Configuration
  const linkZohoCfg: PaymentLinkZohoConfig = normalizePaymentLinkZohoConfig(
    privateLinkData?.zohoConfig
  );
  const activeBranding: GlobalCheckoutBranding = normalizeGlobalCheckoutBranding(
    privateLinkData?.checkoutBranding || globalBranding
  );
  const effectiveThemeMode =
    portalMode === 'PRIVATE_LINK' && linkZohoCfg.themeMode
      ? linkZohoCfg.themeMode
      : activeBranding.themeMode || 'DARK';
  const effectiveAccentColor =
    portalMode === 'PRIVATE_LINK' && linkZohoCfg.accentColor
      ? linkZohoCfg.accentColor
      : activeBranding.accentColor || 'emerald';
  const accentStyle = ACCENT_STYLES[effectiveAccentColor] || ACCENT_STYLES.emerald;
  const isLightTheme = effectiveThemeMode === 'LIGHT';

  const effectiveThankYouTitle =
    (portalMode === 'PRIVATE_LINK' && linkZohoCfg.thankYouTitle) ||
    activeBranding.defaultThankYouTitle ||
    'Payment Verified & Order Confirmed';
  const effectiveThankYouMessage =
    (portalMode === 'PRIVATE_LINK' && linkZohoCfg.thankYouMessage) ||
    activeBranding.defaultThankYouMessage ||
    '';
  const effectiveRedirectUrl = sanitizeSafeHttpUrl(
    (portalMode === 'PRIVATE_LINK' && linkZohoCfg.redirectUrl) ||
      activeBranding.defaultRedirectUrl ||
      ''
  );
  const effectiveRedirectDelay = Math.max(
    1,
    Number(
      (portalMode === 'PRIVATE_LINK' && linkZohoCfg.redirectDelaySeconds) ||
        activeBranding.redirectDelaySeconds ||
        5
    )
  );
  const effectiveBrandLogo = sanitizeSafeHttpUrl(activeBranding.logoUrl || '');
  const effectiveHeaderTagline = activeBranding.headerTagline || 'checkout.allienticlab.in';

  // Post-payment auto-redirect countdown timer (only when safe http/https URL is configured)
  useEffect(() => {
    const activeSuccess = Boolean(privatePaymentResult || paymentResult);
    if (!activeSuccess || !effectiveRedirectUrl || redirectCancelled) {
      setRedirectCountdown(null);
      return;
    }
    setRedirectCountdown(effectiveRedirectDelay);
  }, [privatePaymentResult, paymentResult, effectiveRedirectUrl, effectiveRedirectDelay, redirectCancelled]);

  useEffect(() => {
    if (redirectCountdown === null || redirectCancelled || !effectiveRedirectUrl) return;
    if (redirectCountdown <= 0) {
      window.location.assign(effectiveRedirectUrl);
      return;
    }
    const timer = window.setTimeout(() => {
      setRedirectCountdown((prev) => (prev === null ? null : prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [redirectCountdown, redirectCancelled, effectiveRedirectUrl]);

  // Live Coupon Validation for /pay/:slug links
  const handleValidateLinkCoupon = async (subtotalPaise: number) => {
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      setLinkCouponPreview(null);
      setLinkCouponError(null);
      return;
    }
    setValidatingLinkCoupon(true);
    setLinkCouponError(null);
    try {
      const res = await fetch('/api/v1/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, subtotalPaise }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setLinkCouponPreview(null);
        setLinkCouponError(data.error || 'Invalid or expired coupon code');
      } else {
        setLinkCouponPreview({
          code: data.code || data.coupon?.code || code,
          discountPaise: data.discountPaise || 0,
          description: data.description || data.coupon?.description || '',
        });
        setLinkCouponError(null);
      }
    } catch {
      setLinkCouponPreview(null);
      setLinkCouponError('Unable to validate coupon right now');
    } finally {
      setValidatingLinkCoupon(false);
    }
  };

  const goToCheckoutStep = (nextStep: 1 | 2 | 3) => {
    if (nextStep === checkoutStep) return;
    if (nextStep > 1 && checkoutStep === 1) {
      if (!customerName.trim()) {
        setErrorMessage('Please enter your full name before continuing.');
        return;
      }
      if (!customerEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())) {
        setErrorMessage('Please enter a valid email address before continuing.');
        return;
      }
      if (!customerMobile.trim()) {
        setErrorMessage('Please enter your mobile number before continuing.');
        return;
      }
      if (!isCurrentEmailVerified) {
        setErrorMessage('Please verify your email address with the 6-digit code to continue.');
        return;
      }
    }
    if (nextStep === 3 && !isCurrentEmailVerified) {
      setErrorMessage('Please verify your email address in Step 1 before reviewing and paying.');
      setCheckoutStepDir(-1);
      setCheckoutStep(1);
      return;
    }
    setErrorMessage(null);
    setCheckoutStepDir(nextStep > checkoutStep ? 1 : -1);
    setCheckoutStep(nextStep);
  };

  return (
    <MotionConfig reducedMotion="user">
    <div
      className={`min-h-screen flex flex-col ${
        isLightTheme ? 'bg-slate-50 text-slate-900' : 'bg-[#F5F7F9] text-slate-900'
      }`}
    >
      {/* Top Bar Contract: Clean 3 Zones */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-6 px-6 lg:px-10 h-16 border-b border-slate-200/90 backdrop-blur-md bg-white/95 text-slate-900">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => navigateMode('PRICING', '/')}
          className="flex items-center gap-2.5 shrink-0 text-left whitespace-nowrap"
        >
          {effectiveBrandLogo ? (
            <img
              src={effectiveBrandLogo}
              alt="Allientic Checkout"
              referrerPolicy="no-referrer"
              className="h-7 w-auto max-w-[120px] object-contain rounded"
            />
          ) : (
            <span
              className="w-7 h-7 rounded-lg border flex items-center justify-center font-display font-bold text-sm shrink-0"
              style={{
                backgroundColor: `${accentStyle.hex}14`,
                borderColor: `${accentStyle.hex}35`,
                color: accentStyle.hex,
              }}
            >
              A
            </span>
          )}
          <span className="font-display text-[15px] font-semibold tracking-tight text-slate-900">
            Allientic Checkout
          </span>
        </button>

        {/* Zone 2: Clean Single-Line Navigation (Separate Dedicated URLs) */}
        <nav className="hidden md:flex items-center gap-7 text-[13px] font-medium h-full">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigateMode('PRICING', '/');
            }}
            className={`h-full flex items-center transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              portalMode === 'PRICING'
                ? 'text-slate-900 border-blue-600 font-semibold'
                : 'text-slate-500 border-transparent hover:text-slate-900'
            }`}
          >
            Pricing
          </a>
          <a
            href="/checkout"
            onClick={(e) => {
              e.preventDefault();
              navigateMode('CHECKOUT', session?.sessionToken ? `/checkout/${session.sessionToken}` : '/checkout');
            }}
            className={`h-full flex items-center transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              portalMode === 'CHECKOUT'
                ? 'text-slate-900 border-blue-600 font-semibold'
                : 'text-slate-500 border-transparent hover:text-slate-900'
            }`}
          >
            Checkout
          </a>
          <a
            href="/track"
            onClick={(e) => {
              e.preventDefault();
              if (onNavigate) onNavigate('/track');
              else window.location.assign('/track');
            }}
            className="h-full flex items-center transition-colors whitespace-nowrap shrink-0 border-b-2 text-slate-500 border-transparent hover:text-slate-900"
          >
            Track Order
          </a>
          <a
            href="/policies"
            onClick={(e) => {
              e.preventDefault();
              navigateMode('POLICIES', '/policies');
            }}
            className={`h-full flex items-center transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              portalMode === 'POLICIES'
                ? 'text-slate-900 border-blue-600 font-semibold'
                : 'text-slate-500 border-transparent hover:text-slate-900'
            }`}
          >
            Policies
          </a>
          <a
            href="/account"
            onClick={(e) => {
              e.preventDefault();
              navigateMode('ACCOUNT', '/account');
            }}
            className={`h-full flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              portalMode === 'ACCOUNT'
                ? 'text-slate-900 border-blue-600 font-semibold'
                : 'text-slate-500 border-transparent hover:text-slate-900'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>My Account</span>
          </a>
        </nav>

        {/* Zone 3: Currency Switcher + Mobile Menu Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs border border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 transition-colors">
            <Globe className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <select
              aria-label="Display Currency"
              value={selectedCurrency}
              onChange={(e) => setSelectedCurrency(e.target.value)}
              className="bg-transparent font-mono text-xs text-slate-800 focus:outline-none cursor-pointer"
            >
              {Object.values(geoInfo.currencies || DEFAULT_CURRENCIES).map((c: any) => (
                <option key={c.code} value={c.code} className="bg-white text-slate-900">
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="md:hidden p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Responsive Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden bg-white border-b border-slate-200 shadow-lg px-4 py-3 space-y-1 z-40">
          {[
            { label: 'Pricing', mode: 'PRICING' as CustomerPortalMode, path: '/' },
            {
              label: 'Checkout',
              mode: 'CHECKOUT' as CustomerPortalMode,
              path: session?.sessionToken ? `/checkout/${session.sessionToken}` : '/checkout',
            },
            { label: 'Track Order', mode: 'TRACK_ORDER' as CustomerPortalMode, path: '/track' },
            { label: 'My Account', mode: 'ACCOUNT' as CustomerPortalMode, path: '/account' },
            { label: 'Policies', mode: 'POLICIES' as CustomerPortalMode, path: '/policies' },
          ].map((navItem) => (
            <a
              key={navItem.label}
              href={navItem.path}
              onClick={(e) => {
                e.preventDefault();
                navigateMode(navItem.mode, navItem.path);
              }}
              className={`block px-3.5 py-2.5 rounded-xl text-sm transition-colors ${
                portalMode === navItem.mode
                  ? 'bg-blue-50 text-emerald-800 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {navItem.label}
            </a>
          ))}
        </div>
      )}

      <div className="flex-1 flex flex-col overflow-x-clip">
        <AnimatePresence mode="wait" initial={false} custom={portalDirection}>
          <motion.div
            key={portalMode}
            custom={portalDirection}
            variants={portalSlideVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.26, ease: SLIDE_EASE }}
            className="flex-1 flex flex-col"
          >
      {/* ===================================================================== */}
      {/* MODE 1: DEDICATED SINGLE-PRODUCT PRIVATE PURCHASE LINK (/pay/:token)  */}
      {/* Strictly accessible ONLY when opened with a direct /pay/:token link   */}
      {/* ===================================================================== */}
      {portalMode === 'PRIVATE_LINK' && (
        <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 space-y-6">
          {privatePaymentResult && !privateLinkData?.valid ? (
            /* Customer just completed payment on a single-use/final-use link: ALWAYS show verified receipt! */
            <div className="bg-white border border-emerald-300 rounded-2xl p-8 max-w-3xl mx-auto space-y-6 text-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="w-9 h-9 text-blue-600 shrink-0" />
                  <div>
                    <h1 className="text-lg font-bold text-slate-900">{effectiveThankYouTitle}</h1>
                    <p className="text-xs text-slate-500">
                      Order ID:{' '}
                      <span className="font-mono text-blue-600 font-semibold">
                        {privatePaymentResult.order?.orderNumber}
                      </span>{' '}
                      · Policy Accepted:{' '}
                      {privatePaymentResult.order?.acceptedPolicyVersion || XPERISERV_POLICY_VERSION}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRedirectCancelled(true);
                      const num = privatePaymentResult.order?.orderNumber || '';
                      const nextTrack = num ? `/track/${encodeURIComponent(num)}` : '/track';
                      if (onNavigate) onNavigate(nextTrack);
                      else window.location.assign(nextTrack);
                    }}
                    className="px-3.5 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-500"
                  >
                    Track Order
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRedirectCancelled(true);
                      setCustomerInvoiceOrder(privatePaymentResult.order);
                    }}
                    className="px-3.5 py-2 text-xs font-medium bg-slate-100 text-slate-800 rounded-lg border border-slate-300 hover:bg-slate-200"
                  >
                    Download GST Invoice
                  </button>
                </div>
              </div>

              {effectiveThankYouMessage && (
                <div className="bg-blue-50/80 border border-blue-200 rounded-lg p-3.5 text-xs text-emerald-100 leading-relaxed">
                  {effectiveThankYouMessage}
                </div>
              )}

              {effectiveRedirectUrl && (
                <div className="bg-slate-50 border border-emerald-300 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="text-slate-700">
                    {redirectCancelled ? (
                      <span>Auto-redirect paused. You can continue anytime:</span>
                    ) : (
                      <span>
                        Redirecting automatically in{' '}
                        <span className="font-mono font-bold text-blue-600">
                          {redirectCountdown ?? effectiveRedirectDelay}s
                        </span>
                        ...
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={effectiveRedirectUrl}
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold inline-flex items-center gap-1"
                    >
                      Continue Now
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    {!redirectCancelled && (
                      <button
                        type="button"
                        onClick={() => setRedirectCancelled(true)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                      >
                        Stay on Receipt
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-slate-50 border border-slate-200 rounded-lg p-4">
                <div>
                  <span className="text-slate-500 block">Order ID</span>
                  <span className="font-mono text-blue-600 font-bold text-sm">
                    {privatePaymentResult.order?.orderNumber}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Gateway Transaction ID</span>
                  <span className="font-mono text-slate-900">
                    {privatePaymentResult.payment?.transactionId}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Payment Gateway</span>
                  <span className="font-mono text-slate-800">
                    {privatePaymentResult.payment?.gatewayCode || 'Verified Gateway'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Amount Verified</span>
                  <span className="font-mono text-blue-600 font-bold">
                    {formatINR(privatePaymentResult.order?.totalAmountPaise)}
                  </span>
                </div>
              </div>
            </div>
          ) : privateLinkLoading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-xs text-slate-500">
              Validating cryptographic purchase token with checkout.allienticlab.in...
            </div>
          ) : !privateLinkData?.valid ? (
            /* Professional Expired / Revoked / Unavailable Purchase Link Page */
            <div className="bg-white border border-rose-200 rounded-2xl p-8 max-w-2xl mx-auto text-center space-y-5">
              <div className="w-12 h-12 rounded-full bg-rose-50 border border-rose-300 flex items-center justify-center text-rose-600 mx-auto">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <div className="text-xs font-mono uppercase tracking-wider text-rose-600">
                  Link Status: {privateLinkData?.reason || 'UNAVAILABLE'}
                </div>
                <h1 className="text-xl font-bold text-slate-900">
                  Purchase Link Unavailable or Limit Reached
                </h1>
                <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
                  {privateLinkData?.message ||
                    'This purchase link has expired, reached its maximum allowed purchase limit, or been revoked by an administrator.'}
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-500 space-y-1">
                <div>
                  Need a renewed purchase allocation link? Contact{' '}
                  <span className="font-mono text-blue-600">support@allienticlab.in</span>
                </div>
                <div className="text-[11px] font-mono text-slate-500">
                  Token Enumeration &amp; Replay Protection Active · SHA-256 Verified
                </div>
              </div>
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => changePortalMode('TRACK_ORDER')}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg border border-slate-300"
                >
                  Track Existing Order
                </button>
              </div>
            </div>
          ) : (
            /* Valid Dedicated Single-Product Private Checkout */
            (() => {
              const pProd = privateLinkData.product;
              const pLink = privateLinkData.link;
              const isPrivateProduct = pProd.isPrivate !== false;
              const isUnlimitedUses =
                Boolean(pLink.isUnlimited) || Number(pLink.maxPurchases || 0) >= 99999;
              const isCustomerAmountMode = linkZohoCfg.pricingMode === 'CUSTOMER_AMOUNT';
              const isRecurringMode = linkZohoCfg.pricingMode === 'RECURRING';
              const customRupeesVal = Number(customAmountRupeesInput);
              const effectiveQty = isCustomerAmountMode ? 1 : privateQuantity;
              const unitPaise = isCustomerAmountMode
                ? Math.max(0, Math.round((Number.isFinite(customRupeesVal) ? customRupeesVal : 0) * 100))
                : Number(pProd.unitPricePaise || 0);
              const setupFeePaise =
                isRecurringMode && Number(linkZohoCfg.setupFeePaise || 0) > 0
                  ? Number(linkZohoCfg.setupFeePaise)
                  : 0;
              const baseLinePaise = unitPaise * effectiveQty;
              const subPaise = baseLinePaise + setupFeePaise;
              const discountPaise =
                linkZohoCfg.allowCoupons !== false && linkCouponPreview
                  ? Math.min(subPaise, Number(linkCouponPreview.discountPaise || 0))
                  : 0;
              const taxablePaise = Math.max(0, subPaise - discountPaise);
              const gstPaise = Math.round((taxablePaise * Number(pProd.taxRatePercent || 18)) / 100);
              const shipPaise = Number(pProd.shippingChargesPaise || 0);
              const finalPayablePaise = taxablePaise + gstPaise + shipPaise;
              const recurringIntervalLabel =
                linkZohoCfg.billingFrequency === 'WEEKLY'
                  ? 'week'
                  : linkZohoCfg.billingFrequency === 'QUARTERLY'
                  ? 'quarter'
                  : linkZohoCfg.billingFrequency === 'YEARLY'
                  ? 'year'
                  : 'month';
              const effectiveCtaLabel =
                linkZohoCfg.buttonLabel || activeBranding.defaultButtonLabel || '';

              return (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                  {/* Left Column: Dedicated Single-Product Summary */}
                  <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5 text-slate-900">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-4 gap-2">
                      <div>
                        <span
                          className="text-[11px] font-mono uppercase font-semibold"
                          style={{ color: accentStyle.hex }}
                        >
                          {isCustomerAmountMode
                            ? 'Flexible Payment / Donation'
                            : isRecurringMode
                            ? `Recurring Plan · Billed Every ${recurringIntervalLabel}`
                            : isPrivateProduct
                            ? 'Dedicated Private Product Checkout'
                            : 'Direct Product Custom Link Checkout'}
                        </span>
                        <h2 className="text-base font-bold text-slate-900 mt-0.5">{pProd.name}</h2>
                      </div>
                      <span className="px-2.5 py-1 rounded bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-700 shrink-0">
                        {pProd.sku}
                      </span>
                    </div>

                    {pProd.imageUrl && (
                      <div className="rounded-xl overflow-hidden border border-slate-200 h-44 bg-slate-50">
                        <img
                          src={pProd.imageUrl}
                          alt={pProd.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}

                    <p className="text-xs text-slate-700 leading-relaxed">{pProd.description}</p>

                    {/* Zoho Checkout Pricing Mode: Customer-Entered Amount / Donations */}
                    {isCustomerAmountMode && (
                      <div className="bg-slate-50 border border-slate-300 rounded-xl p-4 space-y-3">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900">Enter Amount (INR)</span>
                          <span className="text-[11px] font-mono text-slate-500">
                            Min {formatBaseINR(linkZohoCfg.minAmountPaise || 1000)}
                            {linkZohoCfg.maxAmountPaise
                              ? ` · Max ${formatBaseINR(linkZohoCfg.maxAmountPaise)}`
                              : ''}
                          </span>
                        </div>
                        {Array.isArray(linkZohoCfg.suggestedAmountsRupees) &&
                          linkZohoCfg.suggestedAmountsRupees.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {linkZohoCfg.suggestedAmountsRupees.map((amt) => {
                                const activeChip = Number(customAmountRupeesInput) === amt;
                                return (
                                  <button
                                    key={amt}
                                    type="button"
                                    onClick={() => {
                                      setCustomAmountRupeesInput(String(amt));
                                      setLinkCouponPreview(null);
                                    }}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors ${
                                      activeChip
                                        ? 'text-slate-900 border-transparent'
                                        : 'bg-white border-slate-200 text-slate-700 hover:text-slate-900'
                                    }`}
                                    style={
                                      activeChip ? { backgroundColor: accentStyle.hex } : undefined
                                    }
                                  >
                                    ₹{amt.toLocaleString('en-IN')}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        <div className="flex items-center bg-white border border-slate-300 rounded-lg overflow-hidden">
                          <span className="px-3 py-2 text-sm font-mono font-bold text-slate-500 border-r border-slate-200">
                            ₹
                          </span>
                          <input
                            type="number"
                            min={Math.max(1, Math.round((linkZohoCfg.minAmountPaise || 1000) / 100))}
                            max={
                              linkZohoCfg.maxAmountPaise
                                ? Math.round(linkZohoCfg.maxAmountPaise / 100)
                                : undefined
                            }
                            step="1"
                            value={customAmountRupeesInput}
                            onChange={(e) => {
                              setCustomAmountRupeesInput(e.target.value);
                              setLinkCouponPreview(null);
                            }}
                            placeholder="Enter custom INR amount"
                            className="flex-1 bg-transparent px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:outline-none"
                          />
                        </div>
                      </div>
                    )}

                    {/* Zoho Checkout Pricing Mode: Recurring Plan Summary */}
                    {isRecurringMode && (
                      <div className="bg-slate-50 border border-indigo-300 rounded-xl p-3.5 space-y-1.5 text-xs">
                        <div className="flex items-center gap-2 font-semibold text-indigo-700">
                          <Repeat className="w-3.5 h-3.5" />
                          <span>
                            Recurring Subscription · {formatINR(unitPaise)} / {recurringIntervalLabel}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {linkZohoCfg.billingCycles && linkZohoCfg.billingCycles > 0
                            ? `Billed for ${linkZohoCfg.billingCycles} billing cycles.`
                            : 'Auto-renews until cancelled.'}
                          {setupFeePaise > 0
                            ? ` Includes one-time setup fee of ${formatINR(setupFeePaise)}.`
                            : ''}
                        </div>
                      </div>
                    )}

                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500">
                          {isCustomerAmountMode
                            ? 'Selected Contribution'
                            : isRecurringMode
                            ? `Plan Price (per ${recurringIntervalLabel})`
                            : 'Unit Price'}
                        </span>
                        <span className="font-mono font-semibold text-slate-900">
                          {formatINR(unitPaise)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">HSN / SAC Classification</span>
                        <span className="font-mono text-slate-700">{pProd.hsnSacCode}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Link Usage Allocation</span>
                        <span className="font-mono text-blue-600">
                          {isUnlimitedUses
                            ? 'Unlimited Purchases'
                            : `${pLink.remainingUses} of ${pLink.maxPurchases} remaining`}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Link Expires</span>
                        <span className="font-mono text-slate-700">
                          {pLink.neverExpires || new Date(pLink.expiresAt).getFullYear() >= 2090
                            ? 'Never Expires (Indefinite)'
                            : new Date(pLink.expiresAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>

                    {/* Quantity Selector (hidden for Customer-Entered Amount mode) */}
                    {!isCustomerAmountMode &&
                      (pLink.allowQuantity ? (
                        <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-xs">
                          <span className="text-slate-700 font-medium">
                            Select Quantity (Max {pProd.maxQuantityPerOrder})
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPrivateQuantity((q) => Math.max(1, q - 1));
                                setLinkCouponPreview(null);
                              }}
                              className="w-7 h-7 rounded bg-slate-50 border border-slate-200 text-slate-900 font-bold"
                            >
                              -
                            </button>
                            <span className="font-mono text-sm font-bold text-slate-900 w-8 text-center">
                              {privateQuantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setPrivateQuantity((q) =>
                                  Math.min(pProd.maxQuantityPerOrder || 5, q + 1)
                                );
                                setLinkCouponPreview(null);
                              }}
                              className="w-7 h-7 rounded bg-slate-50 border border-slate-200 text-slate-900 font-bold"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="text-xs text-slate-500 pt-2 border-t border-slate-200">
                          Quantity fixed to <span className="font-mono text-slate-900">1 unit</span> by
                          administrator link policy.
                        </div>
                      ))}

                    {/* Price, Setup Fee, Coupon Discount, GST & Shipping Breakdown */}
                    <div className="space-y-2 pt-3 border-t border-slate-200 text-xs">
                      <div className="flex justify-between text-slate-500">
                        <span>
                          {isCustomerAmountMode
                            ? 'Amount'
                            : `Subtotal (${effectiveQty} × ${formatINR(unitPaise)})`}
                        </span>
                        <span className="font-mono text-slate-800">{formatINR(baseLinePaise)}</span>
                      </div>
                      {setupFeePaise > 0 && (
                        <div className="flex justify-between text-slate-500">
                          <span>One-Time Setup / Onboarding Fee</span>
                          <span className="font-mono text-slate-800">{formatINR(setupFeePaise)}</span>
                        </div>
                      )}
                      {discountPaise > 0 && linkCouponPreview && (
                        <>
                          <div className="flex justify-between text-blue-600">
                            <span>Coupon ({linkCouponPreview.code})</span>
                            <span className="font-mono font-semibold">
                              -{formatINR(discountPaise)}
                            </span>
                          </div>
                          <div className="flex justify-between text-slate-600 font-medium">
                            <span>Taxable Amount</span>
                            <span className="font-mono text-slate-800">{formatINR(taxablePaise)}</span>
                          </div>
                        </>
                      )}
                      <div className="flex justify-between text-slate-500">
                        <span>GST ({pProd.taxRatePercent ?? 18}%)</span>
                        <span className="font-mono text-slate-800">{formatINR(gstPaise)}</span>
                      </div>
                      <div className="flex justify-between text-slate-500">
                        <span>Shipping &amp; Insured Handling</span>
                        <span className="font-mono text-slate-800">
                          {shipPaise > 0 ? formatINR(shipPaise) : 'Free Digital / SLA Delivery'}
                        </span>
                      </div>
                      <div className="flex justify-between text-sm font-bold text-slate-900 pt-2 border-t border-slate-200">
                        <span>Final Payable Amount</span>
                        <span className="font-mono text-base" style={{ color: accentStyle.hex }}>
                          {formatINR(finalPayablePaise)}
                        </span>
                      </div>
                    </div>
                  </section>

                  {/* Right Column: Private Product Billing, Policy Acceptance & Gateway Payment */}
                  <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-6 text-slate-900 overflow-x-clip">
                    <AnimatePresence mode="wait" initial={false} custom={1}>
                    {privatePaymentResult ? (
                      <motion.div
                        key="private-receipt"
                        custom={1}
                        variants={stepSlideVariants}
                        initial="enter"
                        animate="center"
                        exit="exit"
                        transition={{ duration: 0.28, ease: SLIDE_EASE }}
                        className="space-y-6"
                      >
                        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-5">
                          <div className="flex items-center gap-3">
                            <CheckCircle2 className="w-8 h-8 text-blue-600 shrink-0" />
                            <div>
                              <h2 className="text-lg font-bold text-slate-900">
                                {effectiveThankYouTitle}
                              </h2>
                              <p className="text-xs text-slate-500">
                                Order ID:{' '}
                                <span className="font-mono text-blue-600 font-semibold">
                                  {privatePaymentResult.order?.orderNumber}
                                </span>{' '}
                                · Policy Accepted: {privatePaymentResult.order?.acceptedPolicyVersion}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setRedirectCancelled(true);
                                const num = privatePaymentResult.order?.orderNumber || '';
                                const nextTrack = num ? `/track/${encodeURIComponent(num)}` : '/track';
                                if (onNavigate) onNavigate(nextTrack);
                                else window.location.assign(nextTrack);
                              }}
                              className="px-3 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-500"
                            >
                              Track Order
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRedirectCancelled(true);
                                setCustomerInvoiceOrder(privatePaymentResult.order);
                              }}
                              className="px-3 py-2 text-xs font-medium bg-slate-100 text-slate-800 rounded-lg border border-slate-300 hover:bg-slate-200"
                            >
                              Download GST Invoice
                            </button>
                          </div>
                        </div>

                        {effectiveThankYouMessage && (
                          <div className="bg-blue-50/80 border border-blue-200 rounded-lg p-3.5 text-xs text-emerald-100 leading-relaxed">
                            {effectiveThankYouMessage}
                          </div>
                        )}

                        {effectiveRedirectUrl && (
                          <div className="bg-slate-50 border border-emerald-300 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                            <div className="text-slate-700">
                              {redirectCancelled ? (
                                <span>Auto-redirect paused. Continue anytime:</span>
                              ) : (
                                <span>
                                  Redirecting automatically in{' '}
                                  <span className="font-mono font-bold text-blue-600">
                                    {redirectCountdown ?? effectiveRedirectDelay}s
                                  </span>
                                  ...
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <a
                                href={effectiveRedirectUrl}
                                rel="noopener noreferrer"
                                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold inline-flex items-center gap-1"
                              >
                                Continue Now
                                <ExternalLink className="w-3 h-3" />
                              </a>
                              {!redirectCancelled && (
                                <button
                                  type="button"
                                  onClick={() => setRedirectCancelled(true)}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                                >
                                  Stay on Receipt
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-slate-50 border border-slate-200 rounded-lg p-4">
                          <div>
                            <span className="text-slate-500 block">Order ID</span>
                            <span className="font-mono text-blue-600 font-bold text-sm">
                              {privatePaymentResult.order?.orderNumber}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Gateway Transaction ID</span>
                            <span className="font-mono text-slate-900">
                              {privatePaymentResult.payment?.transactionId}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Accepted Policy Version</span>
                            <span className="font-mono text-slate-800">
                              {privatePaymentResult.order?.acceptedPolicyVersion}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Amount Verified</span>
                            <span className="font-mono text-blue-600 font-bold">
                              {formatINR(privatePaymentResult.order?.totalAmountPaise)}
                            </span>
                          </div>
                        </div>
                      </motion.div>
                    ) : (
                      <motion.form
                        key="private-form"
                        custom={-1}
                        variants={stepSlideVariants}
                        initial="enter"
                        animate="center"
                        exit="exit"
                        transition={{ duration: 0.26, ease: SLIDE_EASE }}
                        onSubmit={handleExecutePrivateLinkPayment}
                        className="space-y-5"
                      >
                        <div className="border-b border-slate-200 pb-4">
                          <h1 className="text-lg font-bold text-slate-900">
                            {isPrivateProduct
                              ? 'Complete Private Product Purchase'
                              : 'Complete Product Purchase'}
                          </h1>
                          <p className="text-xs text-slate-500">
                            {isPrivateProduct ? 'Restricted to ' : 'Direct checkout for '}
                            <span className="text-slate-800">{pProd.name}</span> · Server-side
                            price &amp; signature verification enforced
                          </p>
                        </div>

                        {errorMessage && (
                          <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg p-3 text-xs">
                            {errorMessage}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div>
                            <label className="block text-slate-500 mb-1">Customer Name *</label>
                            <input
                              type="text"
                              required
                              value={customerName}
                              onChange={(e) => setCustomerName(e.target.value)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-slate-500 mb-1">
                              Email Address (Verification Required) *
                            </label>
                            <div className="flex flex-wrap sm:flex-nowrap gap-2">
                              <input
                                type="email"
                                required
                                value={customerEmail}
                                onChange={(e) => {
                                  setCustomerEmail(e.target.value);
                                  setOtpErrorMessage(null);
                                }}
                                placeholder="you@example.com"
                                className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:border-blue-600"
                              />
                              {isCurrentEmailVerified ? (
                                <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-50 border border-emerald-300 text-blue-700 font-semibold whitespace-nowrap">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Verified
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={sendingOtp || otpCooldown > 0 || !customerEmail.trim()}
                                  onClick={handleSendEmailOtp}
                                  className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-blue-700 font-semibold border border-blue-200 whitespace-nowrap inline-flex items-center gap-1.5"
                                >
                                  <Mail className="w-3.5 h-3.5" />
                                  <span>
                                    {sendingOtp
                                      ? 'Sending...'
                                      : otpCooldown > 0
                                      ? `Resend (${otpCooldown}s)`
                                      : otpSentToEmail === normalizedCustomerEmail
                                      ? 'Resend Code'
                                      : 'Send Code'}
                                  </span>
                                </button>
                              )}
                            </div>

                            <AnimatePresence initial={false}>
                            {!isCurrentEmailVerified &&
                              otpSentToEmail &&
                              otpSentToEmail === normalizedCustomerEmail && (
                                <motion.div
                                  key="private-otp-box"
                                  initial={{ opacity: 0, x: 16 }}
                                  animate={{ opacity: 1, x: 0 }}
                                  exit={{ opacity: 0, x: -12 }}
                                  transition={{ duration: 0.22, ease: SLIDE_EASE }}
                                  className="mt-2.5 bg-slate-50 border border-blue-200 rounded-lg p-3 space-y-2"
                                >
                                  <div className="text-[11px] text-slate-700">
                                    Enter the 6-digit verification code sent to{' '}
                                    <span className="font-mono text-blue-700">
                                      {otpSentToEmail}
                                    </span>
                                  </div>
                                  <div className="flex gap-2">
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      maxLength={6}
                                      value={otpCodeInput}
                                      onChange={(e) =>
                                        setOtpCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                                      }
                                      placeholder="6-digit code"
                                      className="w-40 bg-white border border-slate-300 rounded-lg px-3 py-1.5 font-mono text-sm tracking-[0.25em] text-center text-slate-900 focus:outline-none focus:border-blue-600"
                                    />
                                    <button
                                      type="button"
                                      disabled={verifyingOtp || otpCodeInput.length !== 6}
                                      onClick={handleVerifyEmailOtp}
                                      className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold"
                                    >
                                      {verifyingOtp ? 'Verifying...' : 'Verify Email'}
                                    </button>
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>

                            {otpStatusMessage && !otpErrorMessage && (
                              <div className="mt-1.5 text-[11px] text-blue-600">
                                {otpStatusMessage}
                              </div>
                            )}
                            {otpErrorMessage && (
                              <div className="mt-1.5 text-[11px] text-rose-600">
                                {otpErrorMessage}
                              </div>
                            )}
                          </div>
                          <div>
                            <label className="block text-slate-500 mb-1">Mobile Number *</label>
                            <input
                              type="tel"
                              required
                              value={customerMobile}
                              onChange={(e) => setCustomerMobile(e.target.value)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono text-slate-900"
                            />
                          </div>
                          {linkZohoCfg.collectGstin !== false && (
                            <>
                              <div>
                                <label className="block text-slate-500 mb-1">
                                  Customer GSTIN (Optional — 15-Digit GST No.)
                                </label>
                                <input
                                  type="text"
                                  maxLength={15}
                                  value={customerGstin}
                                  onChange={(e) => setCustomerGstin(e.target.value.toUpperCase())}
                                  placeholder="15-character GSTIN"
                                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono text-slate-900 uppercase"
                                />
                              </div>
                              <div>
                                <label className="block text-slate-500 mb-1">
                                  Company / Legal Entity Name (Optional)
                                </label>
                                <input
                                  type="text"
                                  value={companyName}
                                  onChange={(e) => setCompanyName(e.target.value)}
                                  placeholder="Company or Organization"
                                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900"
                                />
                              </div>
                            </>
                          )}
                          {linkZohoCfg.allowCoupons !== false && (
                            <div>
                              <label className="block text-slate-500 mb-1">
                                Promo / Discount Coupon (Optional)
                              </label>
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  value={couponInput}
                                  onChange={(e) => {
                                    setCouponInput(e.target.value.toUpperCase());
                                    if (linkCouponPreview) setLinkCouponPreview(null);
                                    if (linkCouponError) setLinkCouponError(null);
                                  }}
                                  placeholder="Enter promo code"
                                  className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono text-slate-900"
                                />
                                <button
                                  type="button"
                                  disabled={validatingLinkCoupon || !couponInput.trim()}
                                  onClick={() => handleValidateLinkCoupon(subPaise)}
                                  className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-blue-700 font-semibold border border-slate-300 whitespace-nowrap"
                                >
                                  {validatingLinkCoupon ? '...' : 'Apply'}
                                </button>
                              </div>
                              {linkCouponPreview && (
                                <div className="mt-1 text-[11px] text-blue-600 flex items-center gap-1">
                                  <Tag className="w-3 h-3" />
                                  <span>
                                    Applied {linkCouponPreview.code}: -{formatINR(discountPaise)}
                                  </span>
                                </div>
                              )}
                              {linkCouponError && (
                                <div className="mt-1 text-[11px] text-rose-600">
                                  {linkCouponError}
                                </div>
                              )}
                            </div>
                          )}
                          <div>
                            <label className="block text-slate-500 mb-1">Billing Address *</label>
                            <input
                              type="text"
                              required
                              value={billingAddressText}
                              onChange={(e) => setBillingAddressText(e.target.value)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900"
                            />
                          </div>
                          {(shipPaise > 0 || linkZohoCfg.collectShippingAddress) && (
                            <div className="sm:col-span-2">
                              <label className="block text-slate-500 mb-1">
                                Shipping / Delivery Address *
                              </label>
                              <input
                                type="text"
                                required
                                value={shippingAddressText}
                                onChange={(e) => setShippingAddressText(e.target.value)}
                                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900"
                              />
                            </div>
                          )}
                        </div>

                        {/* Zoho Checkout Dynamic Custom Form Fields */}
                        {Array.isArray(linkZohoCfg.customFields) &&
                          linkZohoCfg.customFields.length > 0 && (
                            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
                              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                Additional Details
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {linkZohoCfg.customFields.map((field) => {
                                  const val = customFieldValues[field.id];
                                  if (field.type === 'checkbox') {
                                    return (
                                      <label
                                        key={field.id}
                                        className="sm:col-span-2 flex items-center gap-2 text-slate-800 cursor-pointer"
                                      >
                                        <input
                                          type="checkbox"
                                          required={field.required}
                                          checked={Boolean(val)}
                                          onChange={(e) =>
                                            setCustomFieldValues((prev) => ({
                                              ...prev,
                                              [field.id]: e.target.checked,
                                            }))
                                          }
                                          className="rounded border-slate-300 bg-white"
                                        />
                                        <span>
                                          {field.label}
                                          {field.required ? ' *' : ''}
                                        </span>
                                      </label>
                                    );
                                  }
                                  if (field.type === 'select') {
                                    return (
                                      <div key={field.id}>
                                        <label className="block text-slate-500 mb-1">
                                          {field.label}
                                          {field.required ? ' *' : ''}
                                        </label>
                                        <select
                                          required={field.required}
                                          value={String(val ?? '')}
                                          onChange={(e) =>
                                            setCustomFieldValues((prev) => ({
                                              ...prev,
                                              [field.id]: e.target.value,
                                            }))
                                          }
                                          className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-900"
                                        >
                                          <option value="">
                                            {field.placeholder || 'Select an option'}
                                          </option>
                                          {(field.options || []).map((opt) => (
                                            <option key={opt} value={opt}>
                                              {opt}
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                    );
                                  }
                                  return (
                                    <div key={field.id}>
                                      <label className="block text-slate-500 mb-1">
                                        {field.label}
                                        {field.required ? ' *' : ''}
                                      </label>
                                      <input
                                        type={field.type}
                                        required={field.required}
                                        value={String(val ?? '')}
                                        onChange={(e) =>
                                          setCustomFieldValues((prev) => ({
                                            ...prev,
                                            [field.id]: e.target.value,
                                          }))
                                        }
                                        placeholder={field.placeholder || ''}
                                        className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-900"
                                      />
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                        {/* Payment Gateway Selection: PayU India, Easebuzz, Zoho Payments (Domestic India), PayPal, or PayGlocal */}
                        <div className="space-y-2">
                          <label className="block text-xs font-semibold text-slate-700">
                            Select Payment Gateway
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {checkoutGateways.map((gw) => {
                              const isSelected = selectedGatewayCode === gw.code;
                              const label =
                                gw.code === 'PAYU'
                                  ? 'PayU India'
                                  : gw.code === 'PAYPAL'
                                  ? 'PayPal'
                                  : gw.code === 'PAYGLOCAL'
                                  ? 'PayGlocal'
                                  : gw.code === 'EASEBUZZ'
                                  ? 'Easebuzz India (Domestic INR)'
                                  : 'Zoho Payments (Domestic INR)';
                              const desc =
                                gw.code === 'PAYU'
                                  ? 'PayU India Hosted Checkout (UPI, Cards, NetBanking)'
                                  : gw.code === 'PAYPAL'
                                  ? 'PayPal Checkout (PayPal Wallet, Global Cards & PayLater)'
                                  : gw.code === 'PAYGLOCAL'
                                  ? 'PayGlocal Cross-Border & Domestic (130+ Currencies, Cards & UPI)'
                                  : gw.code === 'EASEBUZZ'
                                  ? 'Easebuzz Pay Hosted Checkout (Domestic INR · UPI, Cards, NetBanking, Wallets)'
                                  : 'Zoho Payments India Domestic INR Only (UPI, Cards, NetBanking)';
                              return (
                                <button
                                  key={gw.code}
                                  type="button"
                                  onClick={() => {
                                    setExternalRedirectUrl(null);
                                    setErrorMessage(null);
                                    setSelectedGatewayCode(
                                      gw.code as
                                        | 'PAYU'
                                        | 'ZOHO_PAYMENTS'
                                        | 'PAYPAL'
                                        | 'PAYGLOCAL'
                                        | 'EASEBUZZ'
                                    );
                                  }}
                                  className={`text-left p-3.5 rounded-xl border transition-colors ${
                                    isSelected
                                      ? 'bg-blue-50/85 border-blue-600 text-white'
                                      : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-slate-900">{label}</span>
                                    <span className="text-[11px] font-mono text-blue-600">
                                      {isSelected ? 'Selected' : 'Select'}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-500 mt-1">{desc}</p>
                                </button>
                              );
                            })}
                          </div>
                          {domesticHiddenByRegionOrCurrency && (
                            <p className="text-[11px] text-slate-500">
                              Easebuzz and Zoho Payments support Domestic India (INR) orders only — international currencies route via PayGlocal / PayPal.
                            </p>
                          )}
                          {selectedGatewayCode === 'PAYPAL' && selectedCurrency === 'INR' && (
                            <p className="text-[11px] text-blue-700 bg-blue-50/80 border border-blue-200 rounded-lg px-3 py-1.5">
                              PayPal processes international checkout in USD — your INR total will be automatically converted to USD on PayPal&apos;s secure page.
                            </p>
                          )}
                          {selectedGatewayCode === 'ZOHO_PAYMENTS' && selectedCurrency === 'INR' && (
                            <div className="bg-slate-50 border border-blue-200 rounded-xl p-3.5 space-y-2.5 text-xs">
                              <label className="flex items-start gap-2.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={enableZohoAutoPay}
                                  onChange={(e) => setEnableZohoAutoPay(e.target.checked)}
                                  className="mt-0.5 rounded border-slate-300 text-emerald-500 focus:ring-emerald-500"
                                />
                                <div>
                                  <span className="font-semibold text-slate-900">
                                    Enable UPI AutoPay (Zoho Mandates)
                                  </span>
                                  <p className="text-[11px] text-slate-500 mt-0.5">
                                    Authorize recurring INR debits via your UPI app (₹1 mandate authorization · 24h NPCI pre-debit notice).
                                  </p>
                                </div>
                              </label>
                              {enableZohoAutoPay && (
                                <div className="pl-6 flex flex-wrap items-center gap-2">
                                  <span className="text-[11px] text-slate-500">Billing cycle:</span>
                                  <select
                                    value={zohoAutoPayFrequency}
                                    onChange={(e) =>
                                      setZohoAutoPayFrequency(e.target.value as any)
                                    }
                                    className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-[11px] text-slate-900"
                                  >
                                    <option value="monthly">Monthly</option>
                                    <option value="weekly">Weekly</option>
                                    <option value="fortnightly">Fortnightly</option>
                                    <option value="bi_monthly">Bi-Monthly</option>
                                    <option value="half_yearly">Half-Yearly</option>
                                    <option value="yearly">Yearly</option>
                                    <option value="as_presented">As Presented</option>
                                  </select>
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Mandatory Allientic Global Internet Services Terms & Privacy Policy Acceptance Checkbox */}
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs">
                          <label className="flex items-start gap-2.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={acceptedTermsAndPrivacy}
                              onChange={(e) => setAcceptedTermsAndPrivacy(e.target.checked)}
                              className="mt-0.5 rounded border-slate-300 text-emerald-500 focus:ring-emerald-500"
                            />
                            <span className="text-slate-700 leading-relaxed">
                              I accept the{' '}
                              <button
                                type="button"
                                onClick={() => setOpenPolicyModalId('terms-and-conditions')}
                                className="text-blue-600 hover:underline font-medium"
                              >
                                Terms &amp; Conditions
                              </button>
                              ,{' '}
                              <button
                                type="button"
                                onClick={() => setOpenPolicyModalId('privacy-policy')}
                                className="text-blue-600 hover:underline font-medium"
                              >
                                Privacy Policy
                              </button>
                              ,{' '}
                              <button
                                type="button"
                                onClick={() => setOpenPolicyModalId('refund-and-cancellation')}
                                className="text-blue-600 hover:underline font-medium"
                              >
                                Refund &amp; Cancellation Policy
                              </button>
                              , and{' '}
                              <button
                                type="button"
                                onClick={() => setOpenPolicyModalId('payment-terms')}
                                className="text-blue-600 hover:underline font-medium"
                              >
                                Payment Terms
                              </button>{' '}
                              of <strong>{COMPANY_LEGAL_NAME}</strong>.
                            </span>
                          </label>
                          <div className="text-[11px] font-mono text-slate-500 pl-6">
                            Audit Record: Policy Version {XPERISERV_POLICY_VERSION} + UTC Timestamp
                            stored with order.
                          </div>
                        </div>

                        {externalRedirectUrl && (
                          <div className="bg-blue-50 border border-emerald-400 rounded-xl p-4 space-y-2.5 text-xs">
                            <div className="font-semibold text-blue-700">
                              {selectedGatewayCode === 'ZOHO_PAYMENTS'
                                ? 'Zoho Payments'
                                : selectedGatewayCode === 'EASEBUZZ'
                                ? 'Easebuzz India'
                                : selectedGatewayCode === 'PAYPAL'
                                ? 'PayPal'
                                : 'PayGlocal'}{' '}
                              Secure Checkout Session Ready
                            </div>
                            <p className="text-slate-700 leading-relaxed">
                              Click below to open{' '}
                              {selectedGatewayCode === 'ZOHO_PAYMENTS'
                                ? 'Zoho Payments'
                                : selectedGatewayCode === 'EASEBUZZ'
                                ? 'Easebuzz India'
                                : selectedGatewayCode === 'PAYPAL'
                                ? 'PayPal'
                                : 'PayGlocal'}
                              &apos;s hosted checkout page securely in the top window:
                            </p>
                            <a
                              href={externalRedirectUrl}
                              target="_top"
                              rel="noopener noreferrer"
                              className="w-full py-3 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                            >
                              <ExternalLink className="w-4 h-4" />
                              <span>
                                Proceed to{' '}
                                {selectedGatewayCode === 'ZOHO_PAYMENTS'
                                  ? 'Zoho Payments'
                                  : selectedGatewayCode === 'EASEBUZZ'
                                  ? 'Easebuzz India'
                                  : selectedGatewayCode === 'PAYPAL'
                                  ? 'PayPal'
                                  : 'PayGlocal'}{' '}
                                Payment Page
                              </span>
                            </a>
                          </div>
                        )}

                        {!isCurrentEmailVerified && (
                          <div className="bg-amber-50/85 border border-amber-300/80 rounded-xl px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2">
                            <Mail className="w-4 h-4 text-amber-600 shrink-0" />
                            <span>
                              Verify your email address above with the 6-digit code to enable secure payment.
                            </span>
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={
                            processing ||
                            !acceptedTermsAndPrivacy ||
                            !isCurrentEmailVerified ||
                            finalPayablePaise <= 0
                          }
                          style={{ backgroundColor: accentStyle.hex }}
                          className="w-full py-3 px-5 rounded-xl hover:brightness-110 disabled:opacity-50 text-slate-900 font-semibold text-sm flex items-center justify-center gap-2 transition-all"
                        >
                          <Lock className="w-4 h-4" />
                          <span>
                            {processing
                              ? 'Verifying Gateway Signature...'
                              : effectiveCtaLabel
                              ? `${effectiveCtaLabel} · ${formatINR(finalPayablePaise)}`
                              : `Pay ${formatINR(finalPayablePaise)} via ${
                                  selectedGatewayCode === 'PAYU'
                                    ? 'PayU India'
                                    : selectedGatewayCode === 'PAYPAL'
                                    ? 'PayPal'
                                    : selectedGatewayCode === 'PAYGLOCAL'
                                    ? 'PayGlocal'
                                    : selectedGatewayCode === 'EASEBUZZ'
                                    ? 'Easebuzz India'
                                    : 'Zoho Payments'
                                }`}
                          </span>
                        </button>
                      </motion.form>
                    )}
                    </AnimatePresence>
                  </section>
                </div>
              );
            })()
          )}
        </main>
      )}

      {/* ===================================================================== */}
      {/* MODE 2: PUBLIC ORDER TRACKING PAGE (/track-order) — NO OTP REQUIRED   */}
      {/* ===================================================================== */}
      {portalMode === 'TRACK_ORDER' && (
        <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-8 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <span className="text-[11px] font-mono text-blue-600">
                  https://checkout.allienticlab.in/track-order
                </span>
                <h1 className="text-lg font-bold text-slate-900">Public Order Tracking</h1>
                <p className="text-xs text-slate-500">
                  Enter your Order ID (or Invoice / Reference number) to instantly view your order
                  status, courier tracking number, and GST invoice.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => handleTrackOrder(e)}
              className="grid grid-cols-1 sm:grid-cols-12 gap-3"
            >
              <div className="sm:col-span-5 relative">
                <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={trackOrderIdInput}
                  onChange={(e) => setTrackOrderIdInput(e.target.value.toUpperCase())}
                  placeholder="Enter your Order ID or Invoice Number"
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-3 py-2.5 text-xs font-mono text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>
              <div className="sm:col-span-4">
                <input
                  type="text"
                  value={trackContactInput}
                  onChange={(e) => setTrackContactInput(e.target.value)}
                  placeholder="Email or Mobile (Optional)"
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={trackingLoading}
                  className="w-full py-2.5 px-4 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors whitespace-nowrap"
                >
                  {trackingLoading ? 'Tracking...' : 'Track Order'}
                </button>
              </div>
            </form>
          </div>

          {trackingError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-4 text-xs">
              {trackingError}
            </div>
          )}

          {trackedData?.order && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">Order ID</span>
                    {trackedData.order.isPrivateLinkOrder && (
                      <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-mono text-blue-700">
                        Private Link Order
                      </span>
                    )}
                  </div>
                  <div className="text-xl font-bold font-mono text-slate-900">
                    {trackedData.order.orderNumber}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    Customer: <span className="text-slate-800">{trackedData.order.customerName}</span>{' '}
                    · <span className="font-mono">{trackedData.order.customerEmail}</span> · Order
                    Date: {new Date(trackedData.order.createdAt).toLocaleDateString()}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {trackedData.checkoutSession &&
                    trackedData.order.paymentStatus !== 'Captured' &&
                    trackedData.order.paymentStatus !== 'Partially Refunded' && (
                      <button
                        type="button"
                        onClick={() => {
                          onSwitchSession(trackedData.checkoutSession.sessionToken);
                          changePortalMode('CHECKOUT');
                        }}
                        className="px-3.5 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
                      >
                        Retry / Complete Payment
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => setCustomerInvoiceOrder(trackedData.order)}
                    className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg border border-slate-300"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Download GST Invoice PDF
                  </button>
                </div>
              </div>

              {/* Status Summary Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                  <span className="text-slate-500 block">Order / Processing Status</span>
                  <span className="text-sm font-bold text-slate-900 mt-0.5 block">
                    {trackedData.order.orderStatus}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                  <span className="text-slate-500 block">Payment Status</span>
                  <span className="text-sm font-bold text-blue-600 font-mono mt-0.5 block">
                    {trackedData.order.paymentStatus}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                  <span className="text-slate-500 block">Shipping / Fulfillment</span>
                  <span className="text-sm font-bold text-slate-800 mt-0.5 block">
                    {trackedData.order.fulfillmentStatus}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                  <span className="text-slate-500 block">Total Amount</span>
                  <span className="text-sm font-bold text-slate-900 font-mono tabular-nums mt-0.5 block">
                    {formatINR(trackedData.order.totalAmountPaise)}
                  </span>
                </div>
              </div>

              {/* Shipping Tracking & Accepted Policy Audit */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex items-center justify-between">
                  <div>
                    <span className="text-slate-500 block">Courier Tracking &amp; ETA</span>
                    <span className="font-mono text-slate-800 font-medium">
                      {trackedData.order.shippingTrackingNumber || 'Digital SLA / Instant Delivery'}
                    </span>
                    {trackedData.order.estimatedDeliveryDate && (
                      <span className="block text-[11px] text-blue-600">
                        Estimated Delivery: {trackedData.order.estimatedDeliveryDate}
                      </span>
                    )}
                  </div>
                  <Truck className="w-4 h-4 text-slate-500" />
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                  <span className="text-slate-500 block">Accepted {COMPANY_LEGAL_NAME} Policy Audit</span>
                  <span className="font-mono text-blue-600 font-medium">
                    {trackedData.order.acceptedPolicyVersion || XPERISERV_POLICY_VERSION}
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    Timestamp:{' '}
                    {new Date(
                      trackedData.order.acceptedPolicyTimestamp || trackedData.order.createdAt
                    ).toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-700">Product Purchased</h3>
                <div className="bg-slate-50 border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                  {(() => {
                    try {
                      return JSON.parse(trackedData.order.itemsJson || '[]');
                    } catch {
                      return [];
                    }
                  })().map((item: any, idx: number) => (
                    <div key={idx} className="p-3 flex items-center justify-between">
                      <div>
                        <div className="font-medium text-slate-900">{item.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          SKU: {item.sku} · Qty: {item.quantity}
                        </div>
                      </div>
                      <div className="font-mono tabular-nums text-slate-800 font-semibold">
                        {formatINR(item.unitPricePaise * item.quantity)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Order Activity Timeline */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-700">Order Activity Timeline</h3>
                <div className="space-y-2">
                  {(() => {
                    try {
                      return JSON.parse(trackedData.order.timelineJson || '[]');
                    } catch {
                      return [];
                    }
                  })().map((ev: any, idx: number) => (
                    <div
                      key={idx}
                      className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-start justify-between gap-4 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-800">{ev.action}</div>
                        <div className="text-slate-500 mt-0.5">{ev.note}</div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0">
                        {new Date(ev.timestamp).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      )}

      {/* ===================================================================== */}
      {/* MODE 2B: SAAS PRICING PLANS & SERVICES CATALOG (/pricing)             */}
      {/* ===================================================================== */}
      {/* FRONT PAGE (/ & /pricing): LIGHT FUTURISTIC PRICING ONLY              */}
      {/* ===================================================================== */}
      {portalMode === 'PRICING' && (
        <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 lg:py-12 space-y-6">
          {saasPlanError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 flex items-center justify-between gap-3">
              <span>{saasPlanError}</span>
              <button
                type="button"
                onClick={() => setSaasPlanError(null)}
                className="text-xs font-semibold text-rose-800 hover:underline whitespace-nowrap shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
          <SaasPricingSection
            selectedCurrency={selectedCurrency}
            formatINR={formatINR}
            onStartPlanCheckout={handleStartPlanCheckout}
            activatingPlanId={activatingPlanId}
            merchantGstin={geoInfo.merchantTaxConfig?.merchantGstin || ''}
            onNavigate={(path) => {
              if (path.startsWith('/policies/')) {
                navigateToPath(path, 'POLICIES', path.replace('/policies/', '').split('/')[0]);
              } else {
                navigateToPath(path);
              }
            }}
          />
        </main>
      )}

      {/* ===================================================================== */}
      {/* DEDICATED CUSTOMER ACCOUNT PORTAL (/account)                          */}
      {/* ===================================================================== */}
      {portalMode === 'ACCOUNT' && (
        <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 lg:py-12">
          <CustomerAccountPortal
            formatINR={formatINR}
            onNavigate={(path) => {
              if (path.startsWith('/merchant-pay/')) {
                navigateToPath(path);
              } else if (path.startsWith('/checkout')) {
                navigateMode('CHECKOUT', path);
              } else if (path.startsWith('/track-order')) {
                navigateMode('TRACK_ORDER', path);
              } else {
                navigateMode('PRICING', path);
              }
            }}
            onSwitchSession={onSwitchSession}
          />
        </main>
      )}

      {/* ===================================================================== */}
      {/* DEDICATED POLICIES PAGE (/policies & /policies/:slug)                 */}
      {/* ===================================================================== */}
      {portalMode === 'POLICIES' && (
        <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 lg:py-12">
          <PoliciesPage
            policies={livePolicies}
            version={livePolicyVersion}
            initialPolicySlug={activePolicySlug}
            merchantGstin={geoInfo.merchantTaxConfig?.merchantGstin || ''}
            onNavigate={(path) => {
              if (path === '/' || path === '/pricing') {
                navigateMode('PRICING', path);
              } else if (path.startsWith('/policies/')) {
                navigateToPath(path, 'POLICIES', path.replace('/policies/', '').split('/')[0]);
              } else {
                navigateToPath(path);
              }
            }}
          />
        </main>
      )}

      {/* ===================================================================== */}
      {/* NO GLOBAL PRODUCT STORE — MULTI-TENANT SAAS NOTICE (/products)        */}
      {/* ===================================================================== */}
      {portalMode === 'PRODUCTS' && (
        <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-16 lg:py-24">
          <div className="surface-card rounded-2xl p-10 md:p-14 text-center space-y-5">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Package className="w-6 h-6" />
            </div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
              Multi-Tenant Checkout SaaS
            </p>
            <h1 className="font-display text-2xl md:text-3xl font-semibold text-slate-900 tracking-tight">
              Products belong privately to each subscriber
            </h1>
            <p className="text-sm text-slate-500 max-w-xl mx-auto leading-relaxed">
              Allientic Checkout does not operate a public product store or shared marketplace. Businesses with an active subscription manage their own isolated products, private payment links, customers, and order tracking inside their workspace dashboard.
            </p>
            <div className="pt-3 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => navigateMode('ACCOUNT', '/account')}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors"
              >
                <span>Open My Workspace</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => navigateMode('PRICING', '/')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <span>View Subscription Plans</span>
              </button>
            </div>
          </div>
        </main>
      )}

      {/* ===================================================================== */}
      {/* DEDICATED CHECKOUT PAGE (/checkout & /checkout/:token)                */}
      {/* ===================================================================== */}
      {portalMode === 'CHECKOUT' && (
        <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 lg:py-10 space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-blue-700 tracking-wide">
                {COMPANY_LEGAL_NAME} · Encrypted Checkout
              </p>
              <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
                {session && order ? 'Complete Your Payment' : 'Checkout Workspace'}
              </h1>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => navigateMode('PRICING', '/')}
                className="text-xs font-medium text-slate-600 hover:text-blue-700 whitespace-nowrap"
              >
                ← Back to Pricing
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onNavigate) onNavigate('/track');
                  else window.location.assign('/track');
                }}
                className="text-xs font-medium text-slate-600 hover:text-blue-700 whitespace-nowrap"
              >
                Track Order
              </button>
            </div>
          </div>

          {(!session || !order) && (
            <div className="surface-card rounded-3xl p-12 text-center space-y-4">
              <Lock className="w-8 h-8 text-blue-600 mx-auto" />
              <h2 className="font-display text-xl font-semibold text-slate-900">
                No active checkout session selected
              </h2>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                Choose a SaaS subscription plan or a standalone product to start an email-verified checkout with GST invoicing.
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => navigateMode('PRICING', '/')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13px] font-semibold bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <span>View Pricing Plans</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigateMode('ACCOUNT', '/account')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13px] font-medium bg-white border border-slate-200 hover:bg-slate-50 text-slate-800"
                >
                  <span>Open Workspace</span>
                </button>
              </div>
            </div>
          )}

          {/* Active Checkout Session Grid */}
          {session && order && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Column: Active Product & Order Summary */}
              <section className="lg:col-span-5 bg-slate-50/90 border border-slate-200 rounded-2xl p-6 lg:p-8 space-y-6">
                <div className="space-y-1.5 border-b border-slate-200 pb-5">
                  <div className="text-xs text-slate-500 flex items-center justify-between">
                    <span>Order Reference</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(order.orderNumber);
                        setCopiedOrderId(true);
                        setTimeout(() => setCopiedOrderId(false), 1800);
                      }}
                      className="flex items-center gap-1.5 font-mono text-blue-600 hover:text-blue-700 transition-colors"
                    >
                      <span>{order.orderNumber}</span>
                      {copiedOrderId ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <div className="font-display text-3xl font-semibold tabular-nums text-slate-900 pt-1 tracking-tight">
                    {formatINR(order.totalAmountPaise)}
                  </div>
                  <p className="text-xs text-slate-500">
                    Inclusive of GST · Displayed in {selectedCurrency} · Settled in {order.currency}
                  </p>
                </div>

                {/* Selected Product Breakdown */}
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-slate-700">Order Summary</h3>
                  {items.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-start justify-between gap-4 py-3 border-b border-slate-200/80 text-sm last:border-b-0"
                    >
                      <div className="space-y-1">
                        <div className="font-medium text-slate-900">{item.name}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {item.sku} · Qty {item.quantity} · GST {item.taxRatePercent}%
                        </div>
                        <p className="text-xs text-slate-500 leading-relaxed">{item.description}</p>
                      </div>
                      <div className="font-mono tabular-nums text-sm font-medium text-slate-800 shrink-0">
                        {formatINR(item.unitPricePaise * item.quantity)}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Coupon Code */}
                {!isAlreadyPaid && (
                  <div className="space-y-2 pt-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Promo Code
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                        placeholder="Enter code"
                        className="flex-1 bg-[#F5F7F9] border border-slate-300/80 rounded-lg px-3.5 py-2.5 text-xs font-mono text-slate-900 focus:outline-none focus:border-blue-600 transition-colors"
                      />
                      <button
                        type="button"
                        onClick={handleApplyCoupon}
                        disabled={applyingCoupon}
                        className="px-4 py-2.5 text-xs font-medium bg-slate-100 text-slate-900 border border-slate-300/80 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
                      >
                        {applyingCoupon ? 'Applying...' : 'Apply'}
                      </button>
                    </div>
                    {couponMessage && <p className="text-xs text-blue-600">{couponMessage}</p>}
                  </div>
                )}

                {/* Tax & Total Breakdown */}
                <div className="space-y-2.5 pt-4 border-t border-slate-200 text-xs">
                  <div className="flex justify-between text-slate-500">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums text-slate-800">
                      {formatINR(order.subtotalPaise)}
                    </span>
                  </div>
                  {order.discountAmountPaise > 0 && (
                    <>
                      <div className="flex justify-between text-blue-600">
                        <span>Discount ({order.couponCode || 'Promo'})</span>
                        <span className="font-mono tabular-nums">
                          -{formatINR(order.discountAmountPaise)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600 font-medium">
                        <span>Taxable Amount</span>
                        <span className="font-mono tabular-nums text-slate-800">
                          {formatINR(Math.max(0, order.subtotalPaise - order.discountAmountPaise))}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between text-slate-500">
                    <span>
                      {(() => {
                        const taxable = Math.max(
                          0,
                          (order.subtotalPaise || 0) -
                            Math.min(order.subtotalPaise || 0, order.discountAmountPaise || 0)
                        );
                        const rate =
                          taxable > 0 && (order.taxAmountPaise || 0) > 0
                            ? Math.round((order.taxAmountPaise / taxable) * 100)
                            : 0;
                        return rate > 0 ? `GST (${rate}%)` : 'GST';
                      })()}
                    </span>
                    <span className="font-mono tabular-nums text-slate-800">
                      {formatINR(order.taxAmountPaise)}
                    </span>
                  </div>
                  {order.shippingChargesPaise > 0 && (
                    <div className="flex justify-between text-slate-500">
                      <span>Shipping</span>
                      <span className="font-mono tabular-nums text-slate-800">
                        {formatINR(order.shippingChargesPaise)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between items-baseline text-sm font-semibold text-slate-900 pt-3 border-t border-slate-200">
                    <span>Total Payable</span>
                    <span className="font-mono tabular-nums text-lg text-blue-600">
                      {formatINR(order.totalAmountPaise)}
                    </span>
                  </div>
                </div>
              </section>

              {/* Right Column: Guest Checkout + Mandatory Allientic Global Internet Services Policy Acceptance */}
              <section className="lg:col-span-7 surface-card rounded-2xl p-6 lg:p-8 space-y-6 overflow-x-clip">
                <AnimatePresence mode="wait" initial={false} custom={1}>
                {paymentResult || isAlreadyPaid ? (
                  <motion.div
                    key="checkout-receipt"
                    custom={1}
                    variants={stepSlideVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.28, ease: SLIDE_EASE }}
                    className="space-y-6"
                  >
                    {(() => {
                      const status = paymentResult?.payment?.status || order.paymentStatus;
                      const isSuccess =
                        status === 'Captured' ||
                        status === 'Paid' ||
                        status === 'Partially Refunded';
                      const isPending = status === 'Pending';

                      return (
                        <>
                          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-5">
                            <div className="flex items-center gap-3">
                              {isSuccess ? (
                                <CheckCircle2 className="w-8 h-8 text-blue-600 shrink-0" />
                              ) : isPending ? (
                                <Clock className="w-8 h-8 text-amber-600 shrink-0" />
                              ) : (
                                <XCircle className="w-8 h-8 text-rose-600 shrink-0" />
                              )}
                              <div>
                                <h2 className="text-lg font-bold text-slate-900">
                                  {isSuccess
                                    ? 'Payment Verified & Order Confirmed'
                                    : isPending
                                      ? 'Payment Pending Confirmation'
                                      : 'Payment Authorization Failed'}
                                </h2>
                                <p className="text-xs text-slate-500">
                                  Order ID:{' '}
                                  <span className="font-mono text-blue-600 font-semibold">
                                    {order.orderNumber}
                                  </span>{' '}
                                  · Accepted Policy: {order.acceptedPolicyVersion || XPERISERV_POLICY_VERSION}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <a
                                href={`/track/${encodeURIComponent(order.orderNumber)}`}
                                className="px-3 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-500 whitespace-nowrap"
                              >
                                Track Order Status
                              </a>
                              <button
                                type="button"
                                onClick={() => setCustomerInvoiceOrder(order)}
                                className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-100 text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-200 whitespace-nowrap"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                Invoice PDF
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-slate-50 border border-slate-200 rounded-lg p-4">
                            <div>
                              <span className="text-slate-500 block">Order ID (For Tracking)</span>
                              <span className="font-mono text-blue-600 font-bold text-sm">
                                {order.orderNumber}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Transaction ID</span>
                              <span className="font-mono text-slate-900 font-medium">
                                {paymentResult?.payment?.transactionId || 'TXN-ALT-VERIFIED'}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Payment Gateway</span>
                              <span className="font-mono text-slate-900">
                                {paymentResult?.payment?.gatewayCode ||
                                  session.selectedGateway ||
                                  selectedGatewayCode}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Accepted Policy Version</span>
                              <span className="font-mono text-blue-600">
                                {order.acceptedPolicyVersion || XPERISERV_POLICY_VERSION}
                              </span>
                            </div>
                          </div>

                          {!isSuccess && (
                            <div className="flex items-center justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  setPaymentResult(null);
                                  setSimulateOutcome('SUCCESS');
                                }}
                                className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-500 transition-colors"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                Retry Payment
                              </button>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </motion.div>
                ) : (
                  <motion.form
                    key="checkout-form"
                    custom={-1}
                    variants={stepSlideVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.24, ease: SLIDE_EASE }}
                    onSubmit={handleExecutePayment}
                    className="space-y-5"
                  >
                    <div className="border-b border-slate-200 pb-4 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <h1 className="text-lg font-bold text-slate-900">
                          Guest Checkout (No Account Required)
                        </h1>
                        <p className="text-xs text-slate-500">
                          Verify your email for instant receipt delivery &amp; choose your payment
                          gateway
                        </p>
                      </div>
                      <div className="text-xs font-mono text-slate-500">
                        Order ID: <span className="text-slate-900">{order.orderNumber}</span>
                      </div>
                    </div>

                    {/* Guided 3-Step Checkout Progress Bar */}
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-3 gap-2">
                        {CHECKOUT_STEPS.map((st) => {
                          const isCurrent = checkoutStep === st.id;
                          const isDone = checkoutStep > st.id;
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => goToCheckoutStep(st.id)}
                              className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors border ${
                                isCurrent
                                  ? 'border-blue-600 bg-blue-50/70 text-blue-700 font-semibold'
                                  : isDone
                                  ? 'border-slate-200 bg-slate-50 text-slate-800 hover:border-blue-300'
                                  : 'border-slate-200/80 bg-white text-slate-500 hover:border-slate-300'
                              }`}
                            >
                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-mono ${
                                  isCurrent
                                    ? 'bg-blue-600 text-white'
                                    : isDone
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-200 text-slate-600'
                                }`}
                              >
                                {isDone ? <Check className="w-3 h-3" /> : st.id}
                              </span>
                              <span className="truncate">{st.short}</span>
                            </button>
                          );
                        })}
                      </div>
                      <div className="h-1 w-full rounded-full bg-slate-100 overflow-hidden">
                        <motion.div
                          className="h-full bg-blue-600 rounded-full"
                          initial={false}
                          animate={{ width: `${(checkoutStep / CHECKOUT_STEPS.length) * 100}%` }}
                          transition={{ duration: 0.3, ease: SLIDE_EASE }}
                        />
                      </div>
                    </div>

                    {errorMessage && (
                      <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg p-3.5 text-xs flex items-center justify-between">
                        <span>{errorMessage}</span>
                        <button
                          type="button"
                          onClick={() => setErrorMessage(null)}
                          className="text-rose-600 hover:text-slate-900 font-medium ml-4"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}

                    <div className="relative overflow-x-clip">
                    <AnimatePresence mode="wait" initial={false} custom={checkoutStepDir}>
                    {checkoutStep === 1 && (
                    <motion.div
                      key="checkout-step-1"
                      custom={checkoutStepDir}
                      variants={stepSlideVariants}
                      initial="enter"
                      animate="center"
                      exit="exit"
                      transition={{ duration: 0.28, ease: SLIDE_EASE }}
                      className="space-y-3"
                    >
                      <h2 className="text-xs font-semibold text-slate-700">
                        1. Customer Contact &amp; Billing Details
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">Full Name *</label>
                          <input
                            type="text"
                            required
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs text-slate-500 mb-1">
                            Email Address (Verification Required for Order ID &amp; Receipt) *
                          </label>
                          <div className="flex flex-wrap sm:flex-nowrap gap-2">
                            <input
                              type="email"
                              required
                              value={customerEmail}
                              onChange={(e) => {
                                setCustomerEmail(e.target.value);
                                setOtpErrorMessage(null);
                              }}
                              placeholder="you@example.com"
                              className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                            />
                            {isCurrentEmailVerified ? (
                              <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-50 border border-emerald-300 text-xs text-blue-700 font-semibold whitespace-nowrap">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Verified
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={sendingOtp || otpCooldown > 0 || !customerEmail.trim()}
                                onClick={handleSendEmailOtp}
                                className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-xs text-blue-700 font-semibold border border-blue-200 whitespace-nowrap inline-flex items-center gap-1.5"
                              >
                                <Mail className="w-3.5 h-3.5" />
                                <span>
                                  {sendingOtp
                                    ? 'Sending...'
                                    : otpCooldown > 0
                                    ? `Resend (${otpCooldown}s)`
                                    : otpSentToEmail === normalizedCustomerEmail
                                    ? 'Resend Code'
                                    : 'Send Code'}
                                </span>
                              </button>
                            )}
                          </div>

                          <AnimatePresence initial={false}>
                          {!isCurrentEmailVerified &&
                            otpSentToEmail &&
                            otpSentToEmail === normalizedCustomerEmail && (
                              <motion.div
                                key="checkout-otp-box"
                                initial={{ opacity: 0, x: 16 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: -12 }}
                                transition={{ duration: 0.22, ease: SLIDE_EASE }}
                                className="mt-2.5 bg-slate-50 border border-blue-200 rounded-lg p-3 space-y-2 text-xs"
                              >
                                <div className="text-[11px] text-slate-700">
                                  Enter the 6-digit verification code sent to{' '}
                                  <span className="font-mono text-blue-700">
                                    {otpSentToEmail}
                                  </span>
                                </div>
                                <div className="flex gap-2">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={6}
                                    value={otpCodeInput}
                                    onChange={(e) =>
                                      setOtpCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                                    }
                                    placeholder="6-digit code"
                                    className="w-40 bg-white border border-slate-300 rounded-lg px-3 py-1.5 font-mono text-sm tracking-[0.25em] text-center text-slate-900 focus:outline-none focus:border-blue-600"
                                  />
                                  <button
                                    type="button"
                                    disabled={verifyingOtp || otpCodeInput.length !== 6}
                                    onClick={handleVerifyEmailOtp}
                                    className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold"
                                  >
                                    {verifyingOtp ? 'Verifying...' : 'Verify Email'}
                                  </button>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {otpStatusMessage && !otpErrorMessage && (
                            <div className="mt-1.5 text-[11px] text-blue-600">
                              {otpStatusMessage}
                            </div>
                          )}
                          {otpErrorMessage && (
                            <div className="mt-1.5 text-[11px] text-rose-600">
                              {otpErrorMessage}
                            </div>
                          )}
                        </div>
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">
                            Mobile Number *
                          </label>
                          <input
                            type="tel"
                            required
                            value={customerMobile}
                            onChange={(e) => setCustomerMobile(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-blue-600"
                          />
                        </div>
                        <div className="sm:col-span-2 rounded-xl border border-blue-200 bg-blue-50/60 p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="text-xs font-semibold text-slate-900">
                                GST Tax Invoice Details (Optional — Claim Input Tax Credit)
                              </div>
                              <div className="text-[11px] text-slate-600">
                                Add your business GSTIN &amp; legal name to receive a GST-compliant invoice automatically after payment.
                              </div>
                            </div>
                            {customerGstin.trim().length > 0 && (
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                                  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(
                                    customerGstin.trim().toUpperCase()
                                  )
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(
                                  customerGstin.trim().toUpperCase()
                                )
                                  ? 'Valid GSTIN Format'
                                  : 'Enter 15-char GSTIN'}
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                Customer GSTIN (15-Digit GST No.)
                              </label>
                              <input
                                type="text"
                                maxLength={15}
                                value={customerGstin}
                                onChange={(e) => setCustomerGstin(e.target.value.toUpperCase())}
                                placeholder="e.g. 27ABCDE1234F1Z5"
                                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 uppercase focus:outline-none focus:border-blue-600"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                Company / Legal Entity Name
                              </label>
                              <input
                                type="text"
                                value={companyName}
                                onChange={(e) => setCompanyName(e.target.value)}
                                placeholder="Company or Organization"
                                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                              />
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-blue-200/70 pt-2 text-[11px] text-slate-700">
                            <span>
                              Taxable Base: <strong className="font-mono">{formatINR(Math.max(0, (order.subtotalPaise || 0) - Math.min(order.subtotalPaise || 0, order.discountAmountPaise || 0)))}</strong>
                            </span>
                            <span>
                              GST / Tax: <strong className="font-mono">{formatINR(order.taxAmountPaise)}</strong>
                            </span>
                            <span>
                              Invoice Total: <strong className="font-mono text-slate-900">{formatINR(order.totalAmountPaise)}</strong>
                            </span>
                          </div>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs text-slate-500 mb-1">
                            Billing Address
                          </label>
                          <input
                            type="text"
                            value={billingAddressText}
                            onChange={(e) => setBillingAddressText(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                          />
                        </div>
                      </div>
                      <div className="pt-2 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => goToCheckoutStep(2)}
                          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors"
                        >
                          <span>Continue to Payment</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </motion.div>
                    )}

                    {/* Step 2: Customer Choice — PayU India, Easebuzz India, Zoho Payments (Domestic India), PayPal, or PayGlocal */}
                    {checkoutStep === 2 && (
                    <motion.div
                      key="checkout-step-2"
                      custom={checkoutStepDir}
                      variants={stepSlideVariants}
                      initial="enter"
                      animate="center"
                      exit="exit"
                      transition={{ duration: 0.28, ease: SLIDE_EASE }}
                      className="space-y-4"
                    >
                      <h2 className="text-xs font-semibold text-slate-700">
                        2. Select Payment Gateway (Domestic India INR: PayU, Easebuzz, Zoho · Global: PayGlocal, PayPal)
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {checkoutGateways.map((gw) => {
                          const isSelected = selectedGatewayCode === gw.code;
                          const label =
                            gw.code === 'PAYU'
                              ? 'PayU India'
                              : gw.code === 'PAYPAL'
                              ? 'PayPal'
                              : gw.code === 'PAYGLOCAL'
                              ? 'PayGlocal'
                              : gw.code === 'EASEBUZZ'
                              ? 'Easebuzz India (Domestic INR)'
                              : 'Zoho Payments (Domestic INR)';
                          const desc =
                            gw.code === 'PAYU'
                              ? 'Official PayU India Hosted Checkout (SHA-512 Verified)'
                              : gw.code === 'PAYPAL'
                              ? 'Official PayPal Checkout (Orders v2 · Global & India)'
                              : gw.code === 'PAYGLOCAL'
                              ? 'Official PayGlocal Checkout (Cross-Border 130+ Currencies & Domestic UPI/Cards)'
                              : gw.code === 'EASEBUZZ'
                              ? 'Official Easebuzz India PG Hosted Checkout (Domestic INR · UPI, Cards, NetBanking, Wallets)'
                              : 'India Domestic INR Only (UPI, RuPay/Domestic Cards, NetBanking)';
                          return (
                            <button
                              key={gw.code}
                              type="button"
                              onClick={() => {
                                setExternalRedirectUrl(null);
                                setErrorMessage(null);
                                setSelectedGatewayCode(
                                  gw.code as
                                    | 'PAYU'
                                    | 'ZOHO_PAYMENTS'
                                    | 'PAYPAL'
                                    | 'PAYGLOCAL'
                                    | 'EASEBUZZ'
                                );
                              }}
                              className={`text-left p-4 rounded-xl border transition-colors ${
                                isSelected
                                  ? 'bg-blue-50/85 border-blue-600 text-white'
                                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-sm font-bold text-slate-900">{label}</span>
                                <span className="text-xs font-mono text-blue-600">
                                  {isSelected ? 'Selected' : 'Select'}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 mt-1">{desc}</p>
                            </button>
                          );
                        })}
                      </div>
                      {domesticHiddenByRegionOrCurrency && (
                        <p className="text-xs text-slate-500">
                          Easebuzz and Zoho Payments support Domestic India (INR) orders only — international currencies route via PayGlocal / PayPal.
                        </p>
                      )}
                      {selectedGatewayCode === 'PAYPAL' && selectedCurrency === 'INR' && (
                        <p className="text-xs text-blue-700 bg-blue-50/80 border border-blue-200 rounded-lg px-3 py-2">
                          PayPal processes international checkout in USD — your INR total will be automatically converted to USD on PayPal&apos;s secure page.
                        </p>
                      )}
                      <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => goToCheckoutStep(1)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Back to Contact</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => goToCheckoutStep(3)}
                          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors"
                        >
                          <span>Continue to Review</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </motion.div>
                    )}

                    {/* Step 3: Mandatory Allientic Global Internet Services Terms & Policies Acceptance */}
                    {checkoutStep === 3 && (
                    <motion.div
                      key="checkout-step-3"
                      custom={checkoutStepDir}
                      variants={stepSlideVariants}
                      initial="enter"
                      animate="center"
                      exit="exit"
                      transition={{ duration: 0.28, ease: SLIDE_EASE }}
                      className="space-y-4"
                    >
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5 text-xs">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="font-semibold text-slate-800">{customerName || 'Guest Buyer'}</div>
                            <div className="text-slate-600">{customerEmail} · {customerMobile}</div>
                            {customerGstin.trim() && (
                              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                GSTIN: {customerGstin.trim().toUpperCase()}
                                {companyName.trim() ? ` · ${companyName.trim()}` : ''}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => goToCheckoutStep(1)}
                            className="text-blue-600 hover:underline font-medium shrink-0"
                          >
                            Edit
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-slate-200/80">
                          <div>
                            <span className="text-slate-500">Payment gateway: </span>
                            <span className="font-semibold text-slate-800">
                              {selectedGatewayCode === 'PAYU'
                                ? 'PayU India'
                                : selectedGatewayCode === 'PAYPAL'
                                ? 'PayPal'
                                : selectedGatewayCode === 'PAYGLOCAL'
                                ? 'PayGlocal'
                                : selectedGatewayCode === 'EASEBUZZ'
                                ? 'Easebuzz India'
                                : 'Zoho Payments'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => goToCheckoutStep(2)}
                            className="text-blue-600 hover:underline font-medium shrink-0"
                          >
                            Change
                          </button>
                        </div>
                      </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={acceptedTermsAndPrivacy}
                          onChange={(e) => setAcceptedTermsAndPrivacy(e.target.checked)}
                          className="mt-0.5 rounded border-slate-300 text-emerald-500 focus:ring-emerald-500"
                        />
                        <span className="text-slate-700 leading-relaxed">
                          I have read and accept the official{' '}
                          <button
                            type="button"
                            onClick={() => setOpenPolicyModalId('terms-and-conditions')}
                            className="text-blue-600 hover:underline font-medium"
                          >
                            Terms &amp; Conditions
                          </button>
                          ,{' '}
                          <button
                            type="button"
                            onClick={() => setOpenPolicyModalId('privacy-policy')}
                            className="text-blue-600 hover:underline font-medium"
                          >
                            Privacy Policy
                          </button>
                          ,{' '}
                          <button
                            type="button"
                            onClick={() => setOpenPolicyModalId('refund-and-cancellation')}
                            className="text-blue-600 hover:underline font-medium"
                          >
                            Refund &amp; Cancellation Policy
                          </button>
                          , and{' '}
                          <button
                            type="button"
                            onClick={() => setOpenPolicyModalId('shipping-and-delivery')}
                            className="text-blue-600 hover:underline font-medium"
                          >
                            Shipping &amp; Delivery Policy
                          </button>{' '}
                          of <strong>{COMPANY_LEGAL_NAME}</strong>.
                        </span>
                      </label>
                      <div className="text-[11px] font-mono text-slate-500 pl-6">
                        Policy Version: {XPERISERV_POLICY_VERSION} · Stored with order for audit
                        compliance
                      </div>
                    </div>

                    {externalRedirectUrl && (
                      <div className="bg-blue-50 border border-emerald-400 rounded-xl p-4 space-y-2.5 text-xs">
                        <div className="font-semibold text-blue-700">
                          {selectedGatewayCode === 'ZOHO_PAYMENTS'
                            ? 'Zoho Payments'
                            : selectedGatewayCode === 'EASEBUZZ'
                            ? 'Easebuzz India'
                            : selectedGatewayCode === 'PAYPAL'
                            ? 'PayPal'
                            : 'PayGlocal'}{' '}
                          Secure Checkout Session Ready
                        </div>
                        <p className="text-slate-700 leading-relaxed">
                          Click below to open{' '}
                          {selectedGatewayCode === 'ZOHO_PAYMENTS'
                            ? 'Zoho Payments'
                            : selectedGatewayCode === 'EASEBUZZ'
                            ? 'Easebuzz India'
                            : selectedGatewayCode === 'PAYPAL'
                            ? 'PayPal'
                            : 'PayGlocal'}
                          &apos;s hosted checkout page securely in the top window:
                        </p>
                        <a
                          href={externalRedirectUrl}
                          target="_top"
                          rel="noopener noreferrer"
                          className="w-full py-3 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                        >
                          <ExternalLink className="w-4 h-4" />
                          <span>
                            Proceed to{' '}
                            {selectedGatewayCode === 'ZOHO_PAYMENTS'
                              ? 'Zoho Payments'
                              : selectedGatewayCode === 'EASEBUZZ'
                              ? 'Easebuzz India'
                              : selectedGatewayCode === 'PAYPAL'
                              ? 'PayPal'
                              : 'PayGlocal'}{' '}
                            Payment Page
                          </span>
                        </a>
                      </div>
                    )}

                    {!isCurrentEmailVerified && (
                      <div className="bg-amber-50/85 border border-amber-300/80 rounded-xl px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2">
                        <Mail className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          Verify your email address above with the 6-digit code to enable secure payment.
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => goToCheckoutStep(2)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-700 transition-colors"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back</span>
                      </button>
                      <button
                        type="submit"
                        disabled={processing || !acceptedTermsAndPrivacy || !isCurrentEmailVerified}
                        className="flex-1 min-w-[200px] py-3 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                      >
                        <Lock className="w-4 h-4" />
                        <span>
                          {processing
                            ? 'Verifying Gateway Hash...'
                            : `Pay ${formatINR(order.totalAmountPaise)} with ${
                                selectedGatewayCode === 'PAYU'
                                  ? 'PayU India'
                                  : selectedGatewayCode === 'PAYPAL'
                                  ? 'PayPal'
                                  : selectedGatewayCode === 'PAYGLOCAL'
                                  ? 'PayGlocal'
                                  : selectedGatewayCode === 'EASEBUZZ'
                                  ? 'Easebuzz India'
                                  : 'Zoho Payments'
                              }`}
                        </span>
                      </button>
                    </div>
                    </motion.div>
                    )}
                    </AnimatePresence>
                    </div>
                  </motion.form>
                )}
                </AnimatePresence>
              </section>
            </div>
          )}
        </main>
      )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Official Allientic Global Internet Services Policy Footer */}
      <XperiservPolicyFooter
        policies={livePolicies}
        version={livePolicyVersion}
        merchantGstin={geoInfo.merchantTaxConfig?.merchantGstin || ''}
        onNavigate={(path) => {
          if (path.startsWith('/policies/')) {
            navigateToPath(path, 'POLICIES', path.replace('/policies/', '').split('/')[0]);
          } else if (path === '/policies') {
            navigateMode('POLICIES', '/policies');
          } else {
            navigateToPath(path);
          }
        }}
      />

      {openPolicyModalId && (
        <XperiservPolicyModal
          initialPolicyId={openPolicyModalId}
          policies={livePolicies}
          version={livePolicyVersion}
          merchantGstin={geoInfo.merchantTaxConfig?.merchantGstin || ''}
          onClose={() => setOpenPolicyModalId(null)}
        />
      )}

      {customerInvoiceOrder && (
        <InvoicePreviewModal
          order={customerInvoiceOrder}
          merchantTaxConfig={geoInfo.merchantTaxConfig}
          onClose={() => setCustomerInvoiceOrder(null)}
        />
      )}
    </div>
    </MotionConfig>
  );
};
