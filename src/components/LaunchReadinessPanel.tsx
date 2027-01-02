import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { adminFetch } from '../lib/adminAuthClient.ts';

interface ReadinessCheck {
  id: string;
  category: 'Security' | 'Database' | 'Payments' | 'Email' | 'Platform';
  title: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  detail: string;
  remediation?: string;
}

interface LaunchReadinessResponse {
  checkedAt: string;
  scorePercent: number;
  summary: {
    total: number;
    passCount: number;
    warnCount: number;
    failCount: number;
  };
  checks: ReadinessCheck[];
}

export const LaunchReadinessPanel: React.FC = () => {
  const [data, setData] = useState<LaunchReadinessResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'ALL' | 'PASS' | 'WARN' | 'FAIL'>('ALL');

  const loadChecks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch('/api/v1/superadmin/launch-readiness');
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || 'Could not load launch readiness checks.');
      }
      setData(json);
    } catch (err: any) {
      setError(err?.message || 'Failed to load launch readiness audit.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadChecks();
  }, [loadChecks]);

  const filtered = (data?.checks || []).filter((c) => filter === 'ALL' || c.status === filter);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div>
            <h3 className="text-[16px] font-semibold text-slate-900 dark:text-white">
              Security &amp; Launch Readiness
            </h3>
            <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
              Live audit of encryption keys, database schema, gateways, proxy hardening, and mail setup.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {data && (
            <div className="text-right">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Readiness Score
              </div>
              <div
                className={`text-xl font-bold tabular-nums ${
                  data.scorePercent >= 85
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : data.scorePercent >= 60
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {data.scorePercent}%
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={loadChecks}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-3.5 py-2 text-[13px] font-medium text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Re-check</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-[13px] text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { id: 'ALL' as const, label: 'Total Checks', value: data.summary.total, cls: 'text-slate-900 dark:text-white' },
              { id: 'PASS' as const, label: 'Passed', value: data.summary.passCount, cls: 'text-emerald-600 dark:text-emerald-400' },
              { id: 'WARN' as const, label: 'Recommendations', value: data.summary.warnCount, cls: 'text-amber-600 dark:text-amber-400' },
              { id: 'FAIL' as const, label: 'Action Required', value: data.summary.failCount, cls: 'text-rose-600 dark:text-rose-400' },
            ].map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => setFilter(card.id)}
                className={`text-left rounded-xl border p-4 transition-colors ${
                  filter === card.id
                    ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/40'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="text-[12px] text-slate-500 dark:text-slate-400">{card.label}</div>
                <div className={`text-2xl font-bold tabular-nums mt-1 ${card.cls}`}>{card.value}</div>
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {filtered.map((check) => (
              <div
                key={check.id}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 flex items-start gap-3.5"
              >
                <div className="mt-0.5 shrink-0">
                  {check.status === 'PASS' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  ) : check.status === 'WARN' ? (
                    <AlertTriangle className="w-5 h-5 text-amber-500 dark:text-amber-400" />
                  ) : (
                    <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-slate-900 dark:text-white">
                      {check.title}
                    </span>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {check.category}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                        check.status === 'PASS'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : check.status === 'WARN'
                            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                            : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {check.status === 'PASS'
                        ? 'Healthy'
                        : check.status === 'WARN'
                          ? 'Recommended'
                          : 'Action Needed'}
                    </span>
                  </div>
                  <p className="text-[13px] text-slate-600 dark:text-slate-300 mt-1">
                    {check.detail}
                  </p>
                  {check.remediation && (
                    <p className="text-[12px] text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 rounded-lg px-3 py-2 mt-2">
                      Next step: {check.remediation}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="text-[12px] text-slate-400 dark:text-slate-500 text-right">
            Last audited: {new Date(data.checkedAt).toLocaleString()}
          </div>
        </>
      )}
    </div>
  );
};
