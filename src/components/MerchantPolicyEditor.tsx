import React, { useState, useEffect } from 'react';
import { adminFetch } from '../lib/adminAuthClient.ts';
import {
  XPERISERV_POLICIES,
  XPERISERV_POLICY_VERSION,
  XperiservPolicy,
} from '../data/xperiservPolicies.ts';
import {
  Scale,
  Save,
  RotateCcw,
  Plus,
  Trash2,
  CheckCircle2,
  ExternalLink,
  FileText,
  Eye,
  AlertCircle,
} from 'lucide-react';
import { XperiservPolicyModal } from './XperiservPolicyFooter.tsx';

interface MerchantPolicyEditorProps {
  showToast: (msg: string) => void;
  onSaved?: () => void;
}

export const MerchantPolicyEditor: React.FC<MerchantPolicyEditorProps> = ({
  showToast,
  onSaved,
}) => {
  const [policies, setPolicies] = useState<XperiservPolicy[]>(XPERISERV_POLICIES);
  const [activePolicyId, setActivePolicyId] = useState<XperiservPolicy['id']>('privacy-policy');
  const [policyVersion, setPolicyVersion] = useState<string>(XPERISERV_POLICY_VERSION);
  const [domain, setDomain] = useState<string>('https://checkout.allienticlab.in');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [previewPolicyId, setPreviewPolicyId] = useState<XperiservPolicy['id'] | null>(null);

  const fetchPolicies = async () => {
    setLoading(true);
    try {
      const res = await adminFetch('/api/v1/policies');
      const data = await res.json();
      if (data?.policies && Array.isArray(data.policies)) {
        setPolicies(data.policies);
        if (data.version) setPolicyVersion(data.version);
        if (data.domain) setDomain(data.domain);
      }
    } catch {
      showToast('Could not fetch custom policies, using defaults');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPolicies();
  }, []);

  const activePolicyIndex = policies.findIndex((p) => p.id === activePolicyId);
  const currentPolicy = policies[activePolicyIndex] || policies[0];

  const updateCurrentPolicy = (patch: Partial<XperiservPolicy>) => {
    setPolicies((prev) => {
      const updated = [...prev];
      if (activePolicyIndex >= 0) {
        updated[activePolicyIndex] = { ...updated[activePolicyIndex], ...patch };
      }
      return updated;
    });
  };

  const handleUpdateSection = (secIndex: number, field: 'heading' | 'body', value: string) => {
    if (!currentPolicy) return;
    const newSections = [...currentPolicy.sections];
    newSections[secIndex] = { ...newSections[secIndex], [field]: value };
    updateCurrentPolicy({ sections: newSections });
  };

  const handleAddSection = () => {
    if (!currentPolicy) return;
    const newSections = [
      ...currentPolicy.sections,
      {
        heading: `${currentPolicy.sections.length + 1}. New Policy Clause`,
        body: 'Describe the policy terms, legal stipulations, and customer obligations here.',
      },
    ];
    updateCurrentPolicy({ sections: newSections });
    showToast('Added new clause');
  };

  const handleRemoveSection = (secIndex: number) => {
    if (!currentPolicy || currentPolicy.sections.length <= 1) {
      showToast('A policy must contain at least one clause');
      return;
    }
    const newSections = currentPolicy.sections.filter((_, idx) => idx !== secIndex);
    updateCurrentPolicy({ sections: newSections });
    showToast('Removed clause');
  };

  const handleSavePolicies = async () => {
    setSaving(true);
    try {
      const res = await adminFetch('/api/v1/policies', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: policyVersion,
          domain,
          policies,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast('Merchant policies saved & published successfully');
        if (onSaved) onSaved();
      } else {
        showToast(data.error || 'Failed to update policies');
      }
    } catch {
      showToast('Failed to save merchant policies');
    } finally {
      setSaving(false);
    }
  };

  const [confirmReset, setConfirmReset] = useState(false);

  const handleResetToDefaults = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      setTimeout(() => setConfirmReset(false), 4500);
      return;
    }
    setConfirmReset(false);
    setPolicies(XPERISERV_POLICIES);
    setPolicyVersion(XPERISERV_POLICY_VERSION);
    showToast('Reset to canonical Allientic Global defaults. Click "Save & Publish" to commit.');
  };

  if (loading) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
        Loading merchant legal policies...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner & Quick Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-emerald-600" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Merchant Legal &amp; Policy Customizer
            </h2>
            <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70 text-[10px] font-mono">
              Live Checkout Sync Active
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Edit and publish merchant policy terms (Privacy, Terms of Service, Cancellation &amp; Refund, Shipping, Contact, Payment Terms, Disclaimer).
            Changes are saved to PostgreSQL and immediately reflected in customer checkout modals and receipts.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleResetToDefaults}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg transition-colors ${
              confirmReset
                ? 'bg-rose-600 text-white border-rose-600 hover:bg-rose-700'
                : 'text-slate-700 bg-slate-100 hover:bg-slate-200 border-slate-300'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {confirmReset ? 'Click Again to Reset' : 'Reset Defaults'}
          </button>
          <button
            type="button"
            onClick={() => setPreviewPolicyId(activePolicyId)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-sky-700 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/35 hover:bg-sky-50 dark:hover:bg-sky-950/40 border border-sky-300 rounded-lg transition-colors"
          >
            <Eye className="w-3.5 h-3.5" />
            Live Preview
          </button>
          <button
            type="button"
            onClick={handleSavePolicies}
            disabled={saving}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors disabled:opacity-50 shadow-lg shadow-emerald-950"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Publishing...' : 'Save & Publish Policies'}
          </button>
        </div>
      </div>

      {/* Policy Selector Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {policies.map((pol) => (
          <button
            key={pol.id}
            type="button"
            onClick={() => setActivePolicyId(pol.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
              activePolicyId === pol.id
                ? 'bg-emerald-600 text-white shadow'
                : 'bg-white text-slate-500 hover:text-slate-900 border border-slate-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            {pol.shortLabel}
          </button>
        ))}
      </div>

      {/* Active Policy Editor Workspace */}
      {currentPolicy && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Metadata & Core Parameters */}
          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-700 pb-3 flex items-center justify-between">
              <span>Policy Properties</span>
              <span className="font-mono text-[11px] text-emerald-600">{currentPolicy.id}</span>
            </h3>

            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Display Title</label>
              <input
                type="text"
                value={currentPolicy.title}
                onChange={(e) => updateCurrentPolicy({ title: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-medium focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Short Tab Label</label>
              <input
                type="text"
                value={currentPolicy.shortLabel}
                onChange={(e) => updateCurrentPolicy({ shortLabel: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-medium focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Effective Date</label>
              <input
                type="text"
                value={currentPolicy.effectiveDate}
                onChange={(e) => updateCurrentPolicy({ effectiveDate: e.target.value })}
                placeholder="e.g. 01 November 2026"
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Canonical Web URL</label>
              <input
                type="text"
                value={currentPolicy.url}
                onChange={(e) => updateCurrentPolicy({ url: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono text-[11px] focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Global Policy Version</label>
              <input
                type="text"
                value={policyVersion}
                onChange={(e) => setPolicyVersion(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono text-[11px] focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Executive Summary</label>
              <textarea
                rows={4}
                value={currentPolicy.summary}
                onChange={(e) => updateCurrentPolicy({ summary: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 text-xs leading-relaxed focus:border-emerald-500 resize-none"
              />
            </div>
          </div>

          {/* Right Column: Clauses & Sections Editor */}
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Clauses &amp; Policy Sections ({currentPolicy.sections.length})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Each numbered clause will be presented to customers during checkout and legal review.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddSection}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-600/20 text-emerald-700 dark:text-emerald-400 border border-emerald-300 rounded-lg hover:bg-emerald-600/30 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Clause
              </button>
            </div>

            <div className="space-y-4">
              {currentPolicy.sections.map((section, idx) => (
                <div
                  key={idx}
                  className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="w-6 h-6 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center font-mono font-bold text-slate-500 dark:text-slate-400 text-[11px] shrink-0">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={section.heading}
                      onChange={(e) => handleUpdateSection(idx, 'heading', e.target.value)}
                      placeholder="Clause Heading (e.g. 1. Refund Settlement Timeline)"
                      className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-slate-900 dark:text-slate-100 font-semibold focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveSection(idx)}
                      title="Delete Clause"
                      className="p-1.5 rounded-lg bg-rose-50/90 text-rose-600 border border-rose-200 dark:border-rose-800/70 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div>
                    <textarea
                      rows={3}
                      value={section.body}
                      onChange={(e) => handleUpdateSection(idx, 'body', e.target.value)}
                      placeholder="Clause body and legal details..."
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-slate-700 dark:text-slate-300 text-xs leading-relaxed focus:border-emerald-500"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 text-[11px]">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>Synchronized with DPDP Act 2023, IT Rules, and PCI-DSS compliance</span>
              </div>
              <button
                type="button"
                onClick={handleSavePolicies}
                disabled={saving}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Publishing...' : 'Save & Publish Policies'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Live Preview */}
      {previewPolicyId && (
        <XperiservPolicyModal
          initialPolicyId={previewPolicyId}
          policies={policies}
          version={policyVersion}
          onClose={() => setPreviewPolicyId(null)}
        />
      )}
    </div>
  );
};
