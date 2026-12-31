import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  FileText,
  Building2,
  Copy,
  Check,
  Mail,
  Clock,
  ArrowRight,
  Lock,
} from 'lucide-react';
import {
  COMPANY_BILLING_EMAIL,
  COMPANY_COPYRIGHT,
  COMPANY_LEGAL_NAME,
  COMPANY_REGISTERED_ADDRESS,
  COMPANY_SUPPORT_EMAIL,
  XPERISERV_POLICIES,
  XPERISERV_POLICY_VERSION,
  XperiservPolicy,
  findPolicyBySlug,
} from '../data/xperiservPolicies.ts';

interface PoliciesPageProps {
  policies?: XperiservPolicy[];
  version?: string;
  initialPolicySlug?: string;
  merchantGstin?: string;
  onNavigate: (path: string) => void;
}

export const PoliciesPage: React.FC<PoliciesPageProps> = ({
  policies,
  version,
  initialPolicySlug,
  merchantGstin,
  onNavigate,
}) => {
  const activeList = policies && policies.length > 0 ? policies : XPERISERV_POLICIES;
  const activeVersion = version || XPERISERV_POLICY_VERSION;

  const resolveInitialId = (slug?: string): XperiservPolicy['id'] => {
    if (!slug) return activeList[0]?.id || 'terms-and-conditions';
    const match = activeList.find((p) => p.id === slug) || findPolicyBySlug(slug);
    return match?.id || activeList[0]?.id || 'terms-and-conditions';
  };

  const [selectedId, setSelectedId] = useState<XperiservPolicy['id']>(() =>
    resolveInitialId(initialPolicySlug)
  );
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    if (initialPolicySlug) {
      setSelectedId(resolveInitialId(initialPolicySlug));
    }
  }, [initialPolicySlug]);

  const activePolicy = activeList.find((p) => p.id === selectedId) || activeList[0];

  const handleSelectPolicy = (pol: XperiservPolicy) => {
    setSelectedId(pol.id);
    onNavigate(`/policies/${pol.id}`);
  };

  const handleCopyPolicyLink = async () => {
    const shareUrl = `${window.location.origin}/policies/${activePolicy.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className="space-y-8 animate-fade-up">
      {/* Light Futuristic Header Banner */}
      <section className="relative rounded-3xl overflow-hidden border border-slate-200/80 bg-white">
        <img
          src="/src/assets/images/pricing_futuristic_light_1798660484743.jpg"
          alt="Light futuristic frosted glass architectural background"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-r from-white/95 via-white/85 to-white/40" />
        <div className="relative z-10 px-7 py-9 md:px-10 md:py-11 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 tracking-wide">
              <ShieldCheck className="w-4 h-4" />
              <span>Legal Governance &amp; Compliance Center</span>
            </div>
            <h1 className="font-display text-[clamp(1.75rem,3vw,2.45rem)] font-semibold tracking-tight text-slate-900 leading-[1.1]">
              Policies &amp; Platform Ownership
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed max-w-xl">
              Every SaaS subscription, checkout flow, payment link, API, and service delivery on this platform is owned and operated by{' '}
              <span className="font-semibold text-slate-900">{COMPANY_LEGAL_NAME}</span> under one unified GSTIN.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="rounded-xl bg-white/90 backdrop-blur border border-slate-200 px-4 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Policy Version
              </div>
              <div className="font-mono text-xs font-semibold text-slate-900 mt-0.5">
                {activeVersion}
              </div>
            </div>
            <div className="rounded-xl bg-white/90 backdrop-blur border border-slate-200 px-4 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Unified GSTIN
              </div>
              <div className="font-mono text-xs font-semibold text-emerald-700 mt-0.5">
                {merchantGstin ? merchantGstin : 'Printed on Tax Invoice'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Split Layout: Policy Navigation + Dedicated Policy Document */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-24">
          <div className="surface-card rounded-2xl p-2.5 space-y-1">
            <div className="px-3 py-2 text-[11px] font-mono uppercase tracking-wider text-slate-400">
              All Policies ({activeList.length})
            </div>
            {activeList.map((pol) => {
              const isSelected = pol.id === activePolicy?.id;
              return (
                <a
                  key={pol.id}
                  href={`/policies/${pol.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    handleSelectPolicy(pol);
                  }}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] transition-colors ${
                    isSelected
                      ? 'bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200/80'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
                  }`}
                >
                  <span className="truncate">{pol.shortLabel}</span>
                  <ArrowRight
                    className={`w-3.5 h-3.5 shrink-0 transition-opacity ${
                      isSelected ? 'text-emerald-600 opacity-100' : 'opacity-30'
                    }`}
                  />
                </a>
              );
            })}
          </div>

          {/* Registered Entity Card */}
          <div className="surface-card rounded-2xl p-5 space-y-3 text-xs text-slate-600">
            <div className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900">
              <Building2 className="w-4 h-4 text-emerald-600" />
              <span>{COMPANY_LEGAL_NAME}</span>
            </div>
            <p className="leading-relaxed text-slate-500">{COMPANY_REGISTERED_ADDRESS}</p>
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-slate-400" />
                <span className="font-mono text-slate-800">{COMPANY_SUPPORT_EMAIL}</span>
              </div>
              <div className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-slate-400" />
                <span className="font-mono text-slate-800">{COMPANY_BILLING_EMAIL}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <span>Mon–Fri · 9:00 AM – 6:00 PM IST</span>
              </div>
            </div>
          </div>
        </aside>

        {/* Full Readable Policy Document */}
        {activePolicy && (
          <article className="lg:col-span-8 surface-card rounded-2xl p-7 md:p-9 space-y-7">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
              <div className="space-y-2 max-w-2xl">
                <div className="flex items-center gap-2 text-emerald-700 text-xs font-mono">
                  <FileText className="w-4 h-4" />
                  <span>/policies/{activePolicy.id}</span>
                </div>
                <h2 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
                  {activePolicy.title}
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">{activePolicy.summary}</p>
              </div>
              <button
                type="button"
                onClick={handleCopyPolicyLink}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors whitespace-nowrap shrink-0"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Link Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Policy URL</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500 font-mono">
              <span>Version: {activePolicy.version}</span>
              <span>Effective: {activePolicy.effectiveDate}</span>
              <span>Owner: {COMPANY_LEGAL_NAME}</span>
            </div>

            <div className="space-y-6">
              {activePolicy.sections.map((sec, idx) => (
                <section key={idx} className="space-y-2 pb-5 border-b border-slate-100 last:border-b-0 last:pb-0">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    {sec.heading}
                  </h3>
                  <p className="text-[14px] text-slate-600 leading-relaxed">{sec.body}</p>
                </section>
              ))}
            </div>

            <div className="pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
              <span>{COMPANY_COPYRIGHT}</span>
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/');
                }}
                className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 hover:text-emerald-800"
              >
                <span>Back to Pricing</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </article>
        )}
      </div>
    </div>
  );
};
