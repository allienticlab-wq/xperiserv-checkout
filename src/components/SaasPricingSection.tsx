import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ArrowRight,
  Layers,
  RefreshCw,
  AlertCircle,
  ChevronDown,
  Send,
  CheckCircle2,
  Copy,
  Globe,
  Minus,
  Repeat,
  QrCode,
  Code2,
  ShieldCheck,
  FileText,
  Palette,
  HeartHandshake,
  GraduationCap,
  Briefcase,
  Dumbbell,
  Download,
  Lock,
  Share2,
  CreditCard,
} from 'lucide-react';
import { COMPANY_LEGAL_NAME } from '../data/xperiservPolicies.ts';
import { CheckoutHero3D } from './CheckoutHero3D.tsx';
import { AllienticCheckoutShowcase } from './AllienticCheckoutShowcase.tsx';

export interface SaasServiceSummary {
  name: string;
  category?: string;
  slaTier?: string;
}

export interface SaasPlan {
  id: number;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  category: string;
  monthlyPricePaise: number;
  yearlyPricePaise: number;
  monthlyPriceUsdCents?: number;
  yearlyPriceUsdCents?: number;
  currency: string;
  taxRatePercent: number;
  seatLimit: number;
  usageQuotaLabel: string;
  features: string[];
  servicesIncluded: SaasServiceSummary[];
  allowByoKeys?: boolean;
  allowCustomDomain?: boolean;
  maxPaymentGateways?: number;
  isFeatured: boolean;
  badgeLabel?: string | null;
  active: boolean;
  sortOrder: number;
}

interface SaasPricingSectionProps {
  selectedCurrency?: string;
  formatINR: (paise: number) => string;
  onStartPlanCheckout: (payload: {
    plan: SaasPlan;
    billingCycle: 'MONTHLY' | 'YEARLY';
    currency: 'INR' | 'USD';
  }) => Promise<void>;
  activatingPlanId?: number | null;
  merchantGstin?: string;
  onNavigate?: (path: string) => void;
}

function formatUsdFromCents(cents: number): string {
  const val = (cents || 0) / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: val % 1 === 0 ? 0 : 2,
  }).format(val);
}

const USE_CASES = [
  {
    icon: Repeat,
    title: 'SaaS & Subscriptions',
    desc: 'Collect recurring monthly or yearly fees with trials, setup charges, and automated retry rules.',
  },
  {
    icon: Briefcase,
    title: 'Agencies & Freelancers',
    desc: 'Send branded retainer or milestone payment links and issue GST invoices automatically.',
  },
  {
    icon: GraduationCap,
    title: 'Education & Workshops',
    desc: 'Sell seats with quantity limits, custom registration fields, and instant confirmation receipts.',
  },
  {
    icon: HeartHandshake,
    title: 'Non-Profits & Donations',
    desc: 'Accept flexible customer-entered amounts with suggested tiers and clean donor receipts.',
  },
  {
    icon: Dumbbell,
    title: 'Memberships & Clinics',
    desc: 'Automate recurring membership renewals with UPI AutoPay and instant payment links.',
  },
  {
    icon: Download,
    title: 'Digital Products',
    desc: 'Share direct links or embed checkout buttons on landing pages — no full online store required.',
  },
];

export const SaasPricingSection: React.FC<SaasPricingSectionProps> = ({
  selectedCurrency,
  formatINR,
  onStartPlanCheckout,
  activatingPlanId,
  merchantGstin,
  onNavigate,
}) => {
  const pricingRef = useRef<HTMLElement | null>(null);
  const [plans, setPlans] = useState<SaasPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [billingCycle, setBillingCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [displayCurrency, setDisplayCurrency] = useState<'INR' | 'USD'>(
    selectedCurrency === 'USD' ? 'USD' : 'INR'
  );
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [platformStatus, setPlatformStatus] = useState<{
    status: string;
    slaTarget: string;
  } | null>(null);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [quoteForm, setQuoteForm] = useState({
    name: '',
    email: '',
    phone: '',
    companyName: '',
    expectedSeats: '50',
    monthlyVolume: '$50k – $250k / mo',
    requirements: '',
  });
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteSuccess, setQuoteSuccess] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedCurrency === 'USD' || selectedCurrency === 'INR') {
      setDisplayCurrency(selectedCurrency);
    }
  }, [selectedCurrency]);

  const fetchPlans = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/saas/plans');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load pricing plans');
      setPlans(Array.isArray(data.plans) ? data.plans : []);
    } catch (err: any) {
      setError(err.message || 'Unable to load pricing plans right now');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlans();
    fetch('/api/v1/public/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.status) setPlatformStatus({ status: d.status, slaTarget: d.slaTarget || '99.9%' });
      })
      .catch(() => {});
  }, []);

  const formatPlanPrice = (plan: SaasPlan, cycle: 'MONTHLY' | 'YEARLY', divideBy12 = false) => {
    if (displayCurrency === 'USD') {
      const baseCents =
        cycle === 'YEARLY'
          ? plan.yearlyPriceUsdCents || 39000
          : plan.monthlyPriceUsdCents || 3900;
      const effectiveCents = divideBy12 ? Math.round(baseCents / 12) : baseCents;
      return formatUsdFromCents(effectiveCents);
    }
    const basePaise = cycle === 'YEARLY' ? plan.yearlyPricePaise : plan.monthlyPricePaise;
    const effectivePaise = divideBy12 ? Math.round(basePaise / 12) : basePaise;
    return formatINR(effectivePaise);
  };

  const integrationSnippet = `curl -X POST ${typeof window !== 'undefined' ? window.location.origin : 'https://checkout.allienticlab.in'}/api/v1/merchant/checkout/sessions \\
  -H "Authorization: Bearer ak_live_YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "amount": ${displayCurrency === 'USD' ? '49' : '1999'},
    "currency": "${displayCurrency}",
    "gatewayCode": "PAYU",
    "orderReference": "ORD-1042",
    "customerName": "Priya Nair",
    "customerEmail": "priya@customer.com",
    "returnUrl": "https://yourstore.com/thank-you"
  }'`;

  const handleCopySnippet = () => {
    navigator.clipboard?.writeText(integrationSnippet).catch(() => {});
    setCopiedSnippet(true);
    window.setTimeout(() => setCopiedSnippet(false), 1800);
  };

  const handleSubmitQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuoteBusy(true);
    setQuoteError(null);
    setQuoteSuccess(null);
    try {
      const res = await fetch('/api/v1/saas/enterprise-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...quoteForm,
          expectedSeats: Number(quoteForm.expectedSeats || 25),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setQuoteError(data.error || 'Could not submit your inquiry.');
      } else {
        setQuoteSuccess(
          `Request received (${data.quote?.referenceCode}). Our team will follow up within 1 business day.`
        );
        setQuoteForm({
          name: '',
          email: '',
          phone: '',
          companyName: '',
          expectedSeats: '50',
          monthlyVolume: '$50k – $250k / mo',
          requirements: '',
        });
      }
    } catch {
      setQuoteError('Network error submitting request. Please try again.');
    } finally {
      setQuoteBusy(false);
    }
  };

  const faqItems = [
    {
      q: 'What is Allientic Checkout?',
      a: `Allientic Checkout is a hosted payment page and multi-gateway checkout platform owned by ${COMPANY_LEGAL_NAME}. It lets you collect one-time, recurring, and custom-amount payments via shareable links, QR codes, or embedded forms without building a full online store.`,
    },
    {
      q: 'Can I connect my own PayU India and Zoho Payments API keys?',
      a: 'Yes. Every plan includes encrypted server-side storage for your own PayU India (Key + Salt) and Zoho Payments (Client ID, Secret, Account ID) credentials so funds settle directly into your merchant bank account.',
    },
    {
      q: 'How does white-label custom domain checkout work?',
      a: 'Growth and Enterprise subscribers can connect a custom hostname (such as pay.yourcompany.com) inside /account, verify one DNS TXT record, and run hosted checkout with their own logo, accent color, and zero platform branding.',
    },
    {
      q: 'How can I share a payment page with my customers?',
      a: 'You can copy the direct payment link for email or WhatsApp, print the generated QR code, embed the checkout form on any website with an iframe snippet, or create sessions programmatically using our REST API.',
    },
    {
      q: 'How are INR and USD plans billed and invoiced?',
      a: `INR subscriptions include GST tax invoices under ${COMPANY_LEGAL_NAME}${merchantGstin ? ` (${merchantGstin})` : ''}. USD subscriptions are billed cleanly in USD for international businesses.`,
    },
    {
      q: 'Can I switch plans, pause, or cancel anytime?',
      a: 'Yes. Sign in at /account with a one-time email code to manage active subscriptions, rotate API keys, update gateways, download invoices, upgrade, pause, or cancel.',
    },
  ];

  return (
    <div className="space-y-16 md:space-y-20">
      {/* 1. Futuristic 3D Opening Hero */}
      <CheckoutHero3D
        displayCurrency={displayCurrency}
        onChangeCurrency={setDisplayCurrency}
        onScrollToPricing={() => {
          pricingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }}
        onOpenConnectPortal={() => onNavigate?.('/account')}
      />

      {/* 2. Supported Payment Rails & Platform Highlights Strip */}
      <section className="py-5 border-y border-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 text-xs text-slate-600">
          <span className="font-mono uppercase tracking-wider text-slate-400 text-[11px]">
            Built for direct collection
          </span>
          <div className="flex flex-wrap items-center gap-x-7 gap-y-2 font-medium text-slate-800">
            <span className="inline-flex items-center gap-1.5">
              <CreditCard className="w-3.5 h-3.5 text-blue-600" />
              PayU India
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CreditCard className="w-3.5 h-3.5 text-blue-600" />
              Zoho Payments
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Repeat className="w-3.5 h-3.5 text-blue-600" />
              UPI AutoPay
            </span>
            <span className="inline-flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5 text-blue-600" />
              Links &amp; QR
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-blue-600" />
              INR &amp; USD
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
              GST Invoices
            </span>
          </div>
        </div>
      </section>

      {/* 3. Alternating Feature Showcase (Core Checkout Capabilities) */}
      <section className="space-y-16 md:space-y-20">
        {/* Row A: One-Time, Recurring & Customer-Entered Payments */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5 space-y-4">
            <div className="text-xs font-mono uppercase tracking-wider text-blue-700 font-semibold">
              Flexible Billing
            </div>
            <h2 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 leading-tight">
              Collect one-time, recurring, or custom amounts
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Accept fixed payments with quantity controls, recurring subscriptions with automatic renewal cycles, or customer-entered amounts for donations, tips, and client retainers — all from one page builder.
            </p>
            <ul className="space-y-2 text-[13px] text-slate-700 pt-1">
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>Weekly, monthly, and yearly recurring billing cycles</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>Coupon codes, custom checkout fields &amp; GSTIN capture</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>Automated retry rules &amp; instant payment receipts</span>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              {
                label: 'One-Time',
                price: displayCurrency === 'USD' ? '$79' : '₹4,999',
                note: 'Fixed fee · Quantity picker',
                detail: 'Instant invoice & receipt',
              },
              {
                label: 'Recurring',
                price: displayCurrency === 'USD' ? '$49 / mo' : '₹2,999 / mo',
                note: 'Auto-charge & retries',
                detail: 'UPI AutoPay & Cards',
                featured: true,
              },
              {
                label: 'Custom Amount',
                price: displayCurrency === 'USD' ? 'Any USD' : 'Any INR',
                note: 'Pay-what-you-want tiers',
                detail: 'Donations & retainers',
              },
            ].map((card) => (
              <div
                key={card.label}
                className={`rounded-2xl p-5 flex flex-col justify-between gap-6 border ${
                  card.featured
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-900 border-slate-200'
                }`}
              >
                <div className="space-y-2">
                  <div
                    className={`text-[11px] font-mono uppercase tracking-wider ${
                      card.featured ? 'text-emerald-400' : 'text-slate-500'
                    }`}
                  >
                    {card.label}
                  </div>
                  <div className="font-display text-2xl font-semibold tabular-nums tracking-tight">
                    {card.price}
                  </div>
                </div>
                <div
                  className={`space-y-1 text-xs pt-4 border-t ${
                    card.featured ? 'border-slate-800 text-slate-300' : 'border-slate-100 text-slate-600'
                  }`}
                >
                  <div className="font-medium">{card.note}</div>
                  <div className={card.featured ? 'text-slate-400' : 'text-slate-500'}>
                    {card.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Row B: Multi-Channel Sharing */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 order-2 lg:order-1 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              {
                icon: Share2,
                title: 'Direct Payment Link',
                desc: 'Share clean URLs via email, WhatsApp, SMS, or inside invoices.',
                code: 'pay.yourbrand.com/p/starter',
              },
              {
                icon: QrCode,
                title: 'Scannable QR Codes',
                desc: 'Print or display instant QR codes that open mobile-ready checkout.',
                code: 'PNG / SVG Instant Export',
              },
              {
                icon: Code2,
                title: 'Website Embed Widget',
                desc: 'Drop a pay button or full embedded form directly into any page.',
                code: '<iframe src=".../embed=1" />',
              },
              {
                icon: FileText,
                title: 'Instant GST Receipts',
                desc: 'Send branded payment confirmations and tax invoices automatically.',
                code: 'HSN/SAC · Unified GSTIN',
              },
            ].map(({ icon: Icon, title, desc, code }) => (
              <div
                key={title}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
              >
                <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-display text-[15px] font-semibold text-slate-900">
                    {title}
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{desc}</p>
                </div>
                <div className="text-[11px] font-mono text-slate-500 pt-2 border-t border-slate-100 truncate">
                  {code}
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-5 order-1 lg:order-2 space-y-4">
            <div className="text-xs font-mono uppercase tracking-wider text-blue-700 font-semibold">
              Multi-Channel Sharing
            </div>
            <h2 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 leading-tight">
              Share anywhere your customers already are
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Publish a payment page once and distribute it across social media, email invoices, print collateral, or embedded directly inside your existing website or SaaS app.
            </p>
            <a
              href="#live-builder"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800 transition-colors pt-1"
            >
              <span>Test Link, QR &amp; Embed Preview</span>
              <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </div>

        {/* Row C: White-Label Branding & Custom Domain */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5 space-y-4">
            <div className="text-xs font-mono uppercase tracking-wider text-blue-700 font-semibold">
              Brand &amp; Custom Domain
            </div>
            <h2 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 leading-tight">
              Your logo, your colors, your own domain
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Build customer trust by keeping every buyer on a branded payment experience. On Growth and Enterprise plans, point a custom domain like <span className="font-mono text-slate-900">pay.yourbrand.com</span> with a single DNS TXT verification and hide platform branding completely.
            </p>
            <ul className="space-y-2 text-[13px] text-slate-700 pt-1">
              <li className="flex items-start gap-2.5">
                <Palette className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>Custom accent color, logo &amp; thank-you redirect URL</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>Single DNS TXT verification managed from /account</span>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-[0_18px_40px_-30px_rgba(15,23,42,0.22)]">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
                <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
                <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
              </div>
              <div className="flex-1 flex items-center gap-2 px-3 py-1 rounded-md bg-white border border-slate-200 font-mono text-[11px] text-slate-700">
                <Lock className="w-3 h-3 text-blue-600 shrink-0" />
                <span>https://pay.yourbrand.com/checkout</span>
              </div>
            </div>
            <div className="p-6 md:p-7 grid grid-cols-1 sm:grid-cols-2 gap-6 items-center">
              <div className="space-y-3">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
                  DNS Verification Record
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 font-mono text-[11px] text-slate-700 space-y-1">
                  <div>
                    <span className="text-slate-400">TYPE:</span> TXT
                  </div>
                  <div>
                    <span className="text-slate-400">HOST:</span> _allientic.pay
                  </div>
                  <div className="truncate">
                    <span className="text-slate-400">VALUE:</span> ac-verify=9f3a8c...
                  </div>
                </div>
                <div className="text-xs text-blue-700 font-medium flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>White-label domain verified</span>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 space-y-3 bg-[#F8FAFC]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center font-display font-bold text-xs">
                    Y
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-900">Your Brand Pvt. Ltd.</div>
                    <div className="text-[11px] text-slate-500">Zero platform branding</div>
                  </div>
                </div>
                <div className="h-2 rounded-full bg-slate-200 w-3/4" />
                <div className="h-2 rounded-full bg-slate-200 w-1/2" />
                <div className="pt-2">
                  <div className="w-full py-2 rounded-lg bg-blue-600 text-white text-center text-[11px] font-semibold">
                    Pay {displayCurrency === 'USD' ? '$149' : '₹12,499'} Securely
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Interactive Payment Page Builder Showcase */}
      <AllienticCheckoutShowcase
        defaultCurrency={displayCurrency}
        onOpenPortal={() => onNavigate?.('/account')}
      />

      {/* 5. Built for Every Business (Use Cases Grid) */}
      <section className="pt-14 border-t border-slate-200 space-y-8">
        <div className="space-y-2 max-w-2xl">
          <h2 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900">
            Designed for every way you collect payments
          </h2>
          <p className="text-sm text-slate-600">
            Whether you sell software subscriptions, host workshops, or accept flexible client retainers, launch a dedicated checkout flow in minutes.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {USE_CASES.map(({ icon: Icon, title, desc }) => (
            <div
              key={title}
              className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 hover:border-slate-300 transition-colors"
            >
              <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center">
                <Icon className="w-4 h-4" />
              </div>
              <h3 className="font-display text-[15px] font-semibold text-slate-900">{title}</h3>
              <p className="text-[13px] text-slate-600 leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 6. Developer Integration & Own Gateway API Keys */}
      <section className="pt-14 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <div className="lg:col-span-5 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-mono uppercase tracking-wider text-blue-700 font-semibold">
              BYO Gateway Keys &amp; REST API
            </div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
              Integrate in three steps
            </h2>
            <p className="text-sm text-slate-600">
              Collect payments directly into your own PayU India or Zoho Payments account without rebuilding checkout UI.
            </p>
          </div>

          <div className="space-y-5">
            <div className="pb-5 border-b border-slate-200 space-y-1">
              <h3 className="font-display text-[15px] font-semibold text-slate-900">
                01. Add your PayU &amp; Zoho API keys
              </h3>
              <p className="text-[13px] text-slate-600 leading-relaxed">
                Sign in to your account portal and store your encrypted Merchant Key, Salt, or Zoho OAuth credentials in seconds.
              </p>
            </div>
            <div className="pb-5 border-b border-slate-200 space-y-1">
              <h3 className="font-display text-[15px] font-semibold text-slate-900">
                02. Create sessions from your platform
              </h3>
              <p className="text-[13px] text-slate-600 leading-relaxed">
                Call our single REST endpoint with your Allientic API key for any INR or USD order and redirect buyers to the hosted page.
              </p>
            </div>
            <div className="space-y-1">
              <h3 className="font-display text-[15px] font-semibold text-slate-900">
                03. Launch on your custom domain
              </h3>
              <p className="text-[13px] text-slate-600 leading-relaxed">
                On Growth and Enterprise plans, point a subdomain like <span className="font-mono text-slate-800">pay.yourbrand.com</span> with your logo and brand color.
              </p>
            </div>
          </div>

          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/account')}
              className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-800 transition-colors"
            >
              <Globe className="w-4 h-4" />
              <span>Open Merchant Portal</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="lg:col-span-7 rounded-2xl overflow-hidden border border-slate-200 bg-slate-950 text-slate-100 shadow-[0_20px_50px_-30px_rgba(15,23,42,0.45)]">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 text-xs">
            <span className="font-mono text-slate-300">POST /api/v1/merchant/checkout/sessions</span>
            <button
              type="button"
              onClick={handleCopySnippet}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition-colors whitespace-nowrap"
            >
              {copiedSnippet ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedSnippet ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="p-5 text-[12px] leading-relaxed font-mono overflow-x-auto text-blue-200/95">
            <code>{integrationSnippet}</code>
          </pre>
        </div>
      </section>

      {/* 7. Simple INR & USD Pricing Section */}
      <section ref={pricingRef} id="pricing" className="pt-14 border-t border-slate-200 space-y-8 scroll-mt-20">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h2 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900">
              Simple pricing in INR &amp; USD
            </h2>
            <p className="text-sm text-slate-600">
              Connect your PayU India and Zoho Payments keys on every plan. Enable custom white-label domains on Growth and Enterprise.
            </p>
            {platformStatus && (
              <p className="text-xs font-mono text-slate-500">
                Status: {platformStatus.status === 'operational' ? 'Operational' : 'Degraded'} · Target uptime {platformStatus.slaTarget}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {/* Currency Segmented Toggle */}
            <div className="inline-flex items-center p-1 rounded-xl bg-white border border-slate-200">
              {(['INR', 'USD'] as const).map((curr) => (
                <button
                  key={curr}
                  type="button"
                  onClick={() => setDisplayCurrency(curr)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-mono font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    displayCurrency === curr
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {curr}
                </button>
              ))}
            </div>

            {/* Billing Cycle Segmented Toggle */}
            <div className="inline-flex items-center p-1 rounded-xl bg-white border border-slate-200">
              <button
                type="button"
                onClick={() => setBillingCycle('MONTHLY')}
                className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  billingCycle === 'MONTHLY'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('YEARLY')}
                className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  billingCycle === 'YEARLY'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Yearly</span>
                <span
                  className={`text-[11px] font-semibold ${
                    billingCycle === 'YEARLY' ? 'text-blue-300' : 'text-blue-700'
                  }`}
                >
                  -17%
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Error State */}
        {error && (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-4 text-[13px] text-rose-800">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={fetchPlans}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-xs font-medium text-rose-700 hover:bg-rose-50 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}

        {/* Pricing Cards */}
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="rounded-3xl p-8 h-[460px] bg-white border border-slate-200/80"
              />
            ))}
          </div>
        ) : plans.length === 0 ? (
          <div className="rounded-3xl p-14 text-center space-y-2.5 bg-white border border-slate-200">
            <Layers className="w-7 h-7 text-slate-400 mx-auto" />
            <div className="text-base font-semibold text-slate-900">
              No subscription plans published yet
            </div>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Pricing tiers will appear here once published by {COMPANY_LEGAL_NAME}.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            {plans.map((plan) => {
              const isActivating = activatingPlanId === plan.id;
              const customDomainAllowed =
                Boolean(plan.allowCustomDomain) ||
                plan.slug === 'growth' ||
                plan.slug === 'enterprise';

              return (
                <div
                  key={plan.id}
                  className={`relative rounded-3xl p-7 md:p-8 flex flex-col justify-between gap-7 transition-shadow ${
                    plan.isFeatured
                      ? 'bg-white border-2 border-blue-600 shadow-[0_24px_50px_-28px_rgba(37,99,235,0.28)]'
                      : 'bg-white border border-slate-200 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.16)]'
                  }`}
                >
                  <div className="space-y-6">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-xl font-semibold text-slate-900 tracking-tight">
                          {plan.name}
                        </h3>
                        {plan.badgeLabel && (
                          <span
                            className={`text-[11px] font-medium ${
                              plan.isFeatured ? 'text-blue-700' : 'text-slate-500'
                            }`}
                          >
                            {plan.badgeLabel}
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] text-slate-500">{plan.tagline}</p>
                    </div>

                    {/* Price Block */}
                    <div className="pb-5 border-b border-slate-100 space-y-1.5">
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-display text-[2.5rem] leading-none font-semibold tabular-nums tracking-[-0.03em] text-slate-900">
                          {formatPlanPrice(plan, billingCycle, billingCycle === 'YEARLY')}
                        </span>
                        <span className="text-sm text-slate-500">/ mo</span>
                      </div>
                      <div className="text-xs font-mono text-slate-500">
                        {billingCycle === 'YEARLY'
                          ? `${formatPlanPrice(plan, 'YEARLY')} billed yearly`
                          : 'Billed monthly'}
                        {displayCurrency === 'INR' ? ` · +${plan.taxRatePercent}% GST` : ' · USD'}
                      </div>
                      <div className="text-xs text-slate-600 pt-1">
                        {plan.usageQuotaLabel} · Up to {plan.seatLimit} seats
                      </div>
                    </div>

                    {/* Core Capability List */}
                    <ul className="space-y-2.5 text-[13px] text-slate-700">
                      <li className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                        <span>Own PayU &amp; Zoho Payments API keys</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                        <span>One-time, recurring &amp; QR payment pages</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        {customDomainAllowed ? (
                          <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                        ) : (
                          <Minus className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                        )}
                        <span className={customDomainAllowed ? 'font-medium text-slate-900' : 'text-slate-400'}>
                          {customDomainAllowed
                            ? 'White-label custom domain checkout'
                            : 'Allientic hosted domain only'}
                        </span>
                      </li>
                      {plan.features.slice(0, 3).map((feat, idx) => (
                        <li key={idx} className="flex items-start gap-2.5 text-slate-600">
                          <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={isActivating}
                    onClick={() => onStartPlanCheckout({ plan, billingCycle, currency: displayCurrency })}
                    className={`w-full py-3.5 px-5 rounded-xl text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                      plan.isFeatured
                        ? 'bg-blue-600 hover:bg-blue-700 text-white'
                        : 'bg-slate-900 hover:bg-slate-800 text-white'
                    } disabled:opacity-60`}
                  >
                    <span>
                      {isActivating
                        ? 'Preparing Checkout...'
                        : `Start with ${plan.name} (${displayCurrency})`}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 8. Plan Comparison Matrix */}
      {plans.length > 0 && (
        <section className="pt-12 border-t border-slate-200 space-y-5">
          <div className="space-y-1">
            <h2 className="font-display text-xl font-semibold text-slate-900 tracking-tight">
              Compare plans
            </h2>
            <p className="text-[13px] text-slate-500">
              Pricing and features update live in both INR and USD.
            </p>
          </div>
          <div className="surface-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600">
                    <th className="py-3.5 px-5 font-semibold">Feature</th>
                    {plans.map((p) => (
                      <th
                        key={p.id}
                        className={`py-3.5 px-5 font-display text-sm font-semibold ${
                          p.isFeatured ? 'text-blue-700' : 'text-slate-900'
                        }`}
                      >
                        {p.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-700">
                      Price ({billingCycle.toLowerCase()})
                    </td>
                    {plans.map((p) => (
                      <td key={p.id} className="py-3 px-5 font-mono tabular-nums font-semibold text-slate-900">
                        {formatPlanPrice(p, billingCycle)}
                        {billingCycle === 'YEARLY' ? ' / yr' : ' / mo'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-700">One-Time, Recurring &amp; Custom Amount</td>
                    {plans.map((p) => (
                      <td key={p.id} className="py-3 px-5">
                        <Check className="w-4 h-4 text-blue-600" />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-700">Links, QR Codes &amp; Website Embed</td>
                    {plans.map((p) => (
                      <td key={p.id} className="py-3 px-5">
                        <Check className="w-4 h-4 text-blue-600" />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-700">Custom Fields, Coupons &amp; GST Invoices</td>
                    {plans.map((p) => (
                      <td key={p.id} className="py-3 px-5">
                        <Check className="w-4 h-4 text-blue-600" />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-700">Own PayU &amp; Zoho Payments API Keys</td>
                    {plans.map((p) => (
                      <td key={p.id} className="py-3 px-5">
                        <Check className="w-4 h-4 text-blue-600" />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-700">White-Label Custom Domain</td>
                    {plans.map((p) => {
                      const ok = Boolean(p.allowCustomDomain) || p.slug === 'growth' || p.slug === 'enterprise';
                      return (
                        <td key={p.id} className="py-3 px-5 text-slate-400">
                          {ok ? <Check className="w-4 h-4 text-blue-600" /> : '—'}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-700">REST API &amp; Hosted Checkout Sessions</td>
                    {plans.map((p) => (
                      <td key={p.id} className="py-3 px-5">
                        <Check className="w-4 h-4 text-blue-600" />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-700">Team Seats</td>
                    {plans.map((p) => (
                      <td key={p.id} className="py-3 px-5 font-mono tabular-nums text-slate-700">
                        Up to {p.seatLimit}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* 9. FAQ Accordion + Enterprise White-Label Quote Form */}
      <section className="pt-12 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-6 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-xl font-semibold text-slate-900 tracking-tight">
              Frequently asked questions
            </h2>
            <p className="text-[13px] text-slate-500">
              Everything you need to know about Allientic Checkout, gateway keys, and white-labeling.
            </p>
          </div>
          <div className="surface-card rounded-2xl divide-y divide-slate-100 overflow-hidden">
            {faqItems.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={idx}>
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left text-[13px] font-semibold text-slate-900 hover:bg-slate-50 transition-colors"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180 text-blue-600' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-[13px] text-slate-600 leading-relaxed">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <form
          onSubmit={handleSubmitQuote}
          className="lg:col-span-6 surface-card rounded-2xl p-6 md:p-7 space-y-4"
        >
          <div className="space-y-1">
            <h2 className="font-display text-xl font-semibold text-slate-900 tracking-tight">
              Enterprise white-label quote
            </h2>
            <p className="text-[13px] text-slate-500">
              High-volume routing, dedicated domain deployment, or custom SLA under {COMPANY_LEGAL_NAME}.
            </p>
          </div>

          {quoteSuccess && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-emerald-800 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-blue-600" />
              <span>{quoteSuccess}</span>
            </div>
          )}

          {quoteError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              {quoteError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 font-medium mb-1">Full Name</label>
              <input
                type="text"
                required
                value={quoteForm.name}
                onChange={(e) => setQuoteForm({ ...quoteForm, name: e.target.value })}
                placeholder="Your name"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25"
              />
            </div>
            <div>
              <label className="block text-slate-600 font-medium mb-1">Work Email</label>
              <input
                type="email"
                required
                value={quoteForm.email}
                onChange={(e) => setQuoteForm({ ...quoteForm, email: e.target.value })}
                placeholder="name@company.com"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25"
              />
            </div>
            <div>
              <label className="block text-slate-600 font-medium mb-1">Company Name</label>
              <input
                type="text"
                required
                value={quoteForm.companyName}
                onChange={(e) => setQuoteForm({ ...quoteForm, companyName: e.target.value })}
                placeholder="Organization Pvt. Ltd."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25"
              />
            </div>
            <div>
              <label className="block text-slate-600 font-medium mb-1">Phone (Optional)</label>
              <input
                type="text"
                value={quoteForm.phone}
                onChange={(e) => setQuoteForm({ ...quoteForm, phone: e.target.value })}
                placeholder="+91 98XXXXXXXX"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25"
              />
            </div>
            <div>
              <label className="block text-slate-600 font-medium mb-1">Expected Seats</label>
              <input
                type="number"
                min={1}
                max={100000}
                value={quoteForm.expectedSeats}
                onChange={(e) => setQuoteForm({ ...quoteForm, expectedSeats: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 font-mono focus:bg-white focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25"
              />
            </div>
            <div>
              <label className="block text-slate-600 font-medium mb-1">Monthly Volume</label>
              <select
                value={quoteForm.monthlyVolume}
                onChange={(e) => setQuoteForm({ ...quoteForm, monthlyVolume: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25"
              >
                <option value="Under $10k / mo">Under $10k / mo</option>
                <option value="$10k – $50k / mo">$10k – $50k / mo</option>
                <option value="$50k – $250k / mo">$50k – $250k / mo</option>
                <option value="Above $250k / mo">Above $250k / mo</option>
              </select>
            </div>
          </div>

          <div className="text-xs">
            <label className="block text-slate-600 font-medium mb-1">Requirements</label>
            <textarea
              rows={3}
              required
              value={quoteForm.requirements}
              onChange={(e) => setQuoteForm({ ...quoteForm, requirements: e.target.value })}
              placeholder="Custom domain hostname, PayU / Zoho volume, or SLA targets..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25"
            />
          </div>

          <button
            type="submit"
            disabled={quoteBusy}
            className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{quoteBusy ? 'Submitting...' : 'Request Custom Quote'}</span>
          </button>
        </form>
      </section>
    </div>
  );
};
