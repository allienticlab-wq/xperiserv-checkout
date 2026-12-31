import React, { useState } from 'react';
import {
  COMPANY_COPYRIGHT,
  COMPANY_LEGAL_NAME,
  COMPANY_REGISTERED_ADDRESS,
  COMPANY_SUPPORT_EMAIL,
  XPERISERV_POLICIES,
  XPERISERV_POLICY_VERSION,
  XperiservPolicy,
} from '../data/xperiservPolicies.ts';
import {
  ShieldCheck,
  FileText,
  X,
  Building2,
  Mail,
  Clock,
  CheckCircle2,
  ArrowUpRight,
} from 'lucide-react';

interface XperiservPolicyFooterProps {
  compact?: boolean;
  onOpenPolicyId?: (policyId: XperiservPolicy['id']) => void;
  onNavigate?: (path: string) => void;
  policies?: XperiservPolicy[];
  version?: string;
  merchantGstin?: string;
}

export const XperiservPolicyModal: React.FC<{
  initialPolicyId?: XperiservPolicy['id'] | 'ALL';
  onClose: () => void;
  policies?: XperiservPolicy[];
  version?: string;
  merchantGstin?: string;
}> = ({ initialPolicyId = 'ALL', onClose, policies, version, merchantGstin }) => {
  const [selectedTab, setSelectedTab] = useState<XperiservPolicy['id'] | 'ALL'>(initialPolicyId);

  const activePolicyList = policies && policies.length > 0 ? policies : XPERISERV_POLICIES;
  const activeVersion = version || XPERISERV_POLICY_VERSION;

  const displayedPolicies =
    selectedTab === 'ALL'
      ? activePolicyList
      : activePolicyList.filter((p) => p.id === selectedTab);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="surface-modal rounded-2xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden animate-fade-up">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-white">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 tracking-tight">
                {COMPANY_LEGAL_NAME} — Legal &amp; Compliance Policies
              </h2>
              <p className="text-xs font-mono text-slate-500">
                {activeVersion} · Unified GSTIN: {merchantGstin || 'Issued on Tax Invoice'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close policies"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Policy Selector Tabs */}
        <div className="px-6 py-3 border-b border-slate-200 bg-slate-50 flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSelectedTab('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              selectedTab === 'ALL'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white text-slate-600 hover:text-slate-900 border border-slate-200'
            }`}
          >
            All Policies ({activePolicyList.length})
          </button>
          {activePolicyList.map((pol) => (
            <button
              key={pol.id}
              type="button"
              onClick={() => setSelectedTab(pol.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                selectedTab === pol.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-white text-slate-600 hover:text-slate-900 border border-slate-200'
              }`}
            >
              {pol.shortLabel}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-[13px] bg-[#F8FAFC]">
          {displayedPolicies.map((pol) => (
            <div key={pol.id} className="surface-card rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                    <h3 className="text-sm font-bold text-slate-900">{pol.title}</h3>
                  </div>
                  <p className="text-slate-500 mt-1">{pol.summary}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-[11px] text-slate-500 bg-white px-2.5 py-1 rounded border border-slate-200">
                    {pol.version}
                  </span>
                  <a
                    href={`/policies/${pol.id}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-50 border border-blue-200 text-blue-700 hover:bg-emerald-100 font-medium"
                  >
                    <span>Open Page</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {pol.sections.map((sec, idx) => (
                  <div
                    key={idx}
                    className="bg-slate-50 border border-slate-200/90 rounded-lg p-3.5 space-y-1.5"
                  >
                    <div className="font-semibold text-slate-900">{sec.heading}</div>
                    <p className="text-slate-500 leading-relaxed">{sec.body}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              {COMPANY_COPYRIGHT} · {COMPANY_SUPPORT_EMAIL}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg"
          >
            Close Policy Viewer
          </button>
        </div>
      </div>
    </div>
  );
};

export const XperiservPolicyFooter: React.FC<XperiservPolicyFooterProps> = ({
  compact = false,
  onNavigate,
  policies,
  version,
  merchantGstin,
}) => {
  const [modalPolicyId, setModalPolicyId] = useState<XperiservPolicy['id'] | 'ALL' | null>(null);
  const activePolicyList = policies && policies.length > 0 ? policies : XPERISERV_POLICIES;
  const activeVersion = version || XPERISERV_POLICY_VERSION;

  const openPolicy = (policyId: XperiservPolicy['id'] | 'ALL') => {
    if (onNavigate) {
      onNavigate(policyId === 'ALL' ? '/policies' : `/policies/${policyId}`);
      return;
    }
    setModalPolicyId(policyId);
  };

  return (
    <>
      <footer className="border-t border-slate-200/90 bg-white/90 backdrop-blur-sm text-slate-500">
        <div className="max-w-6xl mx-auto px-6 py-10 space-y-7">
          {!compact && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pb-7 border-b border-slate-200/80 text-[13px]">
              <div className="space-y-2">
                <div className="font-display font-semibold text-slate-900 flex items-center gap-2 text-sm">
                  <Building2 className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Allientic Checkout</span>
                </div>
                <p className="text-xs font-medium text-slate-700">
                  Owned &amp; operated by {COMPANY_LEGAL_NAME}
                </p>
                <p className="text-slate-500 leading-relaxed max-w-xs">
                  {COMPANY_REGISTERED_ADDRESS}
                </p>
                <p className="font-mono text-[11px] text-slate-600">
                  Unified GSTIN:{' '}
                  <span className="font-semibold text-blue-700">
                    {merchantGstin || 'Issued under Allientic Global Internet Services'}
                  </span>
                </p>
              </div>
              <div className="space-y-2">
                <div className="font-display font-semibold text-slate-900 flex items-center gap-2 text-sm">
                  <Mail className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Support &amp; Grievance Desk</span>
                </div>
                <p className="text-slate-500">
                  <span className="font-mono text-slate-800 text-xs">{COMPANY_SUPPORT_EMAIL}</span>
                </p>
                <p className="text-xs text-slate-500 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" /> Mon–Fri, 9:00 AM – 6:00 PM IST
                </p>
              </div>
              <div className="space-y-2.5 md:text-right">
                <div className="font-display font-semibold text-slate-900 text-sm">
                  Platform Policies
                </div>
                <p className="text-xs font-mono text-slate-500">{activeVersion}</p>
                <a
                  href="/policies"
                  onClick={(e) => {
                    if (onNavigate) {
                      e.preventDefault();
                      openPolicy('ALL');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 px-3.5 py-2 rounded-lg transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <FileText className="w-3.5 h-3.5 text-blue-600" />
                  <span>View All Policies</span>
                </a>
              </div>
            </div>
          )}

          {/* Dedicated URL Policy Links */}
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {activePolicyList.map((pol) => (
                <a
                  key={pol.id}
                  href={`/policies/${pol.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    openPolicy(pol.id);
                  }}
                  className="text-slate-600 hover:text-blue-700 transition-colors"
                >
                  {pol.shortLabel}
                </a>
              ))}
            </div>
            <div className="text-xs text-slate-500 font-medium">{COMPANY_COPYRIGHT}</div>
          </div>
        </div>
      </footer>

      {modalPolicyId && (
        <XperiservPolicyModal
          initialPolicyId={modalPolicyId}
          policies={activePolicyList}
          version={activeVersion}
          merchantGstin={merchantGstin}
          onClose={() => setModalPolicyId(null)}
        />
      )}
    </>
  );
};
