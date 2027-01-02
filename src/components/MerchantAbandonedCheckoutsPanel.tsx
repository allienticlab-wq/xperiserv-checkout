import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Mail,
  MessageCircle,
  RefreshCw,
  Search,
  ShoppingCart,
} from 'lucide-react';

interface AbandonedCheckoutSession {
  id: number;
  sessionToken: string;
  orderReference: string;
  description: string;
  amountMinor: number;
  currency: string;
  amountFormatted: string;
  customerName: string;
  customerEmail: string;
  customerMobile: string | null;
  gatewayCode: string;
  status: string;
  createdAt: string;
  ageMinutes: number;
  recoveryUrl: string;
  whatsappUrl: string | null;
}

interface MerchantAbandonedCheckoutsPanelProps {
  customerToken: string;
}

function formatAge(minutes: number): string {
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export const MerchantAbandonedCheckoutsPanel: React.FC<MerchantAbandonedCheckoutsPanelProps> = ({
  customerToken,
}) => {
  const [sessions, setSessions] = useState<AbandonedCheckoutSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [sendingId, setSendingId] = useState<number | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/account/merchant/abandoned-checkouts', {
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not load open checkout sessions.');
      }
      setSessions(Array.isArray(data?.sessions) ? data.sessions : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load abandoned checkouts.');
    } finally {
      setLoading(false);
    }
  }, [customerToken]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const handleCopy = async (session: AbandonedCheckoutSession) => {
    try {
      await navigator.clipboard.writeText(session.recoveryUrl);
      setCopiedId(session.id);
      setNotice(`Recovery link copied for ${session.customerEmail}.`);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setNotice(`Recovery link: ${session.recoveryUrl}`);
    }
  };

  const handleResend = async (session: AbandonedCheckoutSession) => {
    setSendingId(session.id);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch(`/api/v1/account/merchant/abandoned-checkouts/${session.id}/resend`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${customerToken}`,
          'Content-Type': 'application/json',
        },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not resend reminder.');
      }
      setNotice(data?.message || 'Follow-up ready.');
    } catch (err: any) {
      setError(err?.message || 'Could not send reminder.');
    } finally {
      setSendingId(null);
    }
  };

  const q = search.trim().toLowerCase();
  const filtered = sessions.filter(
    (s) =>
      !q ||
      s.customerEmail.toLowerCase().includes(q) ||
      s.customerName.toLowerCase().includes(q) ||
      s.orderReference.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q)
  );

  const inrTotalPaise = sessions
    .filter((s) => s.currency === 'INR')
    .reduce((sum, s) => sum + (s.amountMinor || 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <ShoppingCart className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span>Abandoned Checkouts</span>
          </h2>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
            Track incomplete hosted checkout sessions and resend payment links to recover revenue.
          </p>
        </div>
        <button
          type="button"
          onClick={loadSessions}
          disabled={loading}
          className="inline-flex items-center gap-2 self-start sm:self-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-[13px] font-medium text-slate-700 dark:text-slate-200 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
          <div className="text-[12px] text-slate-500 dark:text-slate-400">Open Sessions</div>
          <div className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {sessions.length}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
          <div className="text-[12px] text-slate-500 dark:text-slate-400">Recoverable INR Value</div>
          <div className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {new Intl.NumberFormat('en-IN', {
              style: 'currency',
              currency: 'INR',
              maximumFractionDigits: 2,
            }).format(inrTotalPaise / 100)}
          </div>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-[13px] text-emerald-800 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-[13px] text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-700">
          <div className="relative max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search buyer, email, or reference..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3 py-2 text-[13px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-[13px] text-slate-500 dark:text-slate-400">
            Loading open checkout sessions...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <div className="text-[14px] font-medium text-slate-700 dark:text-slate-200">
              No abandoned checkouts found
            </div>
            <p className="text-[12px] text-slate-500 dark:text-slate-400">
              Unpaid hosted checkout sessions will appear here automatically for follow-up.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="py-3 px-4 font-semibold">Reference</th>
                  <th className="py-3 px-4 font-semibold">Customer</th>
                  <th className="py-3 px-4 font-semibold">Amount</th>
                  <th className="py-3 px-4 font-semibold">Age</th>
                  <th className="py-3 px-4 font-semibold text-right">Follow-Up Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-slate-900 dark:text-white">
                        {s.orderReference}
                      </div>
                      <div className="text-[12px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                        {s.description}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800 dark:text-slate-100">
                        {s.customerName}
                      </div>
                      <div className="text-[12px] text-slate-500 dark:text-slate-400">
                        {s.customerEmail}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-semibold tabular-nums text-slate-900 dark:text-white">
                      {s.amountFormatted}
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {formatAge(s.ageMinutes)}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleCopy(s)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-2.5 py-1.5 text-[12px] font-medium text-slate-700 dark:text-slate-200"
                        >
                          {copiedId === s.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>
                        {s.whatsappUrl && (
                          <a
                            href={s.whatsappUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 px-2.5 py-1.5 text-[12px] font-medium text-emerald-700 dark:text-emerald-300"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleResend(s)}
                          disabled={sendingId === s.id}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-2.5 py-1.5 text-[12px] font-medium text-white disabled:opacity-60"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>{sendingId === s.id ? 'Sending...' : 'Resend Link'}</span>
                        </button>
                        <a
                          href={s.recoveryUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Open checkout link"
                          className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
