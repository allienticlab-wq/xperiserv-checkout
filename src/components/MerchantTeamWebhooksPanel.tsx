import React, { useCallback, useEffect, useState } from 'react';
import { Users, Webhook, Plus, Trash2, Send, CheckCircle2, AlertCircle } from 'lucide-react';

interface MerchantTeamWebhooksPanelProps {
  customerToken: string;
}

const ROLES = ['Admin', 'Finance', 'Viewer'] as const;

export const MerchantTeamWebhooksPanel: React.FC<MerchantTeamWebhooksPanelProps> = ({
  customerToken,
}) => {
  const [ownerEmail, setOwnerEmail] = useState('');
  const [members, setMembers] = useState<any[]>([]);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookSecretMask, setWebhookSecretMask] = useState('');
  const [webhookLogs, setWebhookLogs] = useState<any[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<(typeof ROLES)[number]>('Finance');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [teamRes, whRes] = await Promise.all([
        fetch('/api/v1/account/merchant/team', {
          headers: { Authorization: `Bearer ${customerToken}` },
        }),
        fetch('/api/v1/account/merchant/webhooks', {
          headers: { Authorization: `Bearer ${customerToken}` },
        }),
      ]);
      const teamData = await teamRes.json();
      const whData = await whRes.json();
      if (teamRes.ok) {
        setOwnerEmail(teamData.ownerEmail || '');
        setMembers(Array.isArray(teamData.members) ? teamData.members : []);
      }
      if (whRes.ok) {
        setWebhookUrl(whData.webhookUrl || '');
        setWebhookSecretMask(whData.webhookSecretMask || '');
        setWebhookLogs(Array.isArray(whData.logs) ? whData.logs : []);
      }
    } catch {
      // handled via empty states
    }
  }, [customerToken]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/v1/account/merchant/team', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          memberEmail: inviteEmail,
          memberName: inviteName,
          role: inviteRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not add team member');
      setInviteEmail('');
      setInviteName('');
      setMessage({ type: 'ok', text: `Added ${data.member.memberEmail} as ${data.member.role}.` });
      await loadAll();
    } catch (err: any) {
      setMessage({ type: 'err', text: err.message || 'Invite failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (id: number, role: string) => {
    await fetch(`/api/v1/account/merchant/team/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({ role }),
    });
    await loadAll();
  };

  const handleRemove = async (id: number) => {
    await fetch(`/api/v1/account/merchant/team/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    await loadAll();
  };

  const handleSendTestWebhook = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/v1/account/merchant/webhooks/test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Webhook test failed');
      setMessage({
        type: data.log?.status === 'Delivered' ? 'ok' : 'err',
        text: `Test webhook ${data.log?.status || 'sent'} (${data.log?.responseSnippet || 'done'}).`,
      });
      await loadAll();
    } catch (err: any) {
      setMessage({ type: 'err', text: err.message || 'Test ping failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {message && (
        <div
          className={`rounded-xl px-4 py-3 text-xs border flex items-center gap-2 ${
            message.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-300'
              : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-300'
          }`}
        >
          {message.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Team Roles Card */}
      <div className="surface-card dark:bg-slate-900 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            <Users className="w-4 h-4 text-blue-600" />
            <span>Workspace Team &amp; Roles</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Assign Admin, Finance, or Viewer roles for teammates managing payment pages and reports.
          </p>
        </div>

        <form onSubmit={handleInvite} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
          <input
            type="text"
            value={inviteName}
            onChange={(e) => setInviteName(e.target.value)}
            placeholder="Full name"
            className="sm:col-span-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-slate-100"
          />
          <input
            type="email"
            required
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="teammate@allienticlab.in"
            className="sm:col-span-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-slate-100"
          />
          <select
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as any)}
            className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-slate-100"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          <button
            type="submit"
            disabled={busy}
            className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold px-3 py-2"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Member</span>
          </button>
        </form>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Workspace Owner</div>
              <div className="font-mono text-[11px] text-slate-500">{ownerEmail}</div>
            </div>
            <span className="px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold text-[11px]">
              Owner
            </span>
          </div>
          {members.map((m) => (
            <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">{m.memberName}</div>
                <div className="font-mono text-[11px] text-slate-500">{m.memberEmail}</div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={m.role}
                  onChange={(e) => handleRoleChange(m.id, e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-800 dark:text-slate-200"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleRemove(m.id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600"
                  title="Remove member"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Signed Webhooks Card */}
      <div className="surface-card dark:bg-slate-900 dark:border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              <Webhook className="w-4 h-4 text-blue-600" />
              <span>Signed Webhook Deliveries</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every payment event sends an HMAC-SHA256 signature in <span className="font-mono">X-Allientic-Signature</span>.
              {webhookSecretMask ? ` Secret: ${webhookSecretMask}` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={busy || !webhookUrl}
            onClick={handleSendTestWebhook}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send Signed Test</span>
          </button>
        </div>

        {!webhookUrl && (
          <div className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-xl px-4 py-2.5">
            Set a public HTTPS webhook URL in the API Keys &amp; Domain tab to enable live signed delivery pings.
          </div>
        )}

        {webhookLogs.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center border-t border-slate-100 dark:border-slate-800">
            No webhook deliveries logged yet.
          </div>
        ) : (
          <div className="overflow-x-auto border-t border-slate-100 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                  <th className="py-2.5 pr-4 font-semibold">Event</th>
                  <th className="py-2.5 pr-4 font-semibold">Status</th>
                  <th className="py-2.5 pr-4 font-semibold">HTTP</th>
                  <th className="py-2.5 font-semibold">Response</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {webhookLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-4 font-mono text-slate-800 dark:text-slate-200">{log.eventType}</td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                          log.status === 'Delivered'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : log.status === 'Failed'
                              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {log.httpStatus || '—'}
                    </td>
                    <td className="py-2.5 text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                      {log.responseSnippet}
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
