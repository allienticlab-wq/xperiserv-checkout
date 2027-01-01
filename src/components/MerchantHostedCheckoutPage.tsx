import React, { useEffect, useState } from 'react';
import { ShieldCheck, CheckCircle2, ArrowRight, Lock, AlertCircle } from 'lucide-react';
import { COMPANY_LEGAL_NAME } from '../data/xperiservPolicies.ts';

interface MerchantHostedCheckoutPageProps {
  sessionToken: string;
  onNavigate: (path: string) => void;
}

function formatMoney(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat(currency === 'USD' ? 'en-US' : 'en-IN', {
    style: 'currency',
    currency: currency === 'USD' ? 'USD' : 'INR',
    maximumFractionDigits: 2,
  }).format((amountMinor || 0) / 100);
}

export const MerchantHostedCheckoutPage: React.FC<MerchantHostedCheckoutPageProps> = ({
  sessionToken,
  onNavigate,
}) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedGateway, setSelectedGateway] = useState<string>('PAYU');
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetch(`/api/v1/merchant-pay/${encodeURIComponent(sessionToken)}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Checkout session not found');
        if (active) {
          setData(json);
          setSelectedGateway(
            json.gateways?.[0]?.code || json.session?.gatewayCode || 'PAYU'
          );
        }
      })
      .catch((err) => {
        if (active) setError(err.message || 'Unable to load checkout session');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionToken]);

  const handlePay = async () => {
    setPaying(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/merchant-pay/${encodeURIComponent(sessionToken)}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gatewayCode: selectedGateway }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Payment could not be completed');
      setData((prev: any) =>
        prev
          ? {
              ...prev,
              tracking: json.tracking || prev.tracking || null,
              session: {
                ...prev.session,
                status: json.session?.status || 'Completed',
                externalPaymentRef: json.session?.externalPaymentRef,
                gatewayCode: json.session?.gatewayCode || selectedGateway,
              },
            }
          : prev
      );
    } catch (err: any) {
      setError(err.message || 'Payment error');
    } finally {
      setPaying(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F7F9] flex items-center justify-center p-6 text-sm text-slate-500">
        Loading checkout...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="min-h-screen bg-[#F5F7F9] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
          <h1 className="font-display text-xl font-semibold text-slate-900">
            Checkout link unavailable
          </h1>
          <p className="text-sm text-slate-500">{error}</p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold"
          >
            Return Home
          </button>
        </div>
      </div>
    );
  }

  const session = data.session;
  const merchant = data.merchant;
  const gateways: any[] = data.gateways || [];
  const accent = merchant.accentColor || '#059669';
  const isPaid = session.status === 'Completed';

  return (
    <div className="min-h-screen bg-[#F5F7F9] flex flex-col items-center justify-center px-4 py-12">
      <div className="max-w-lg w-full bg-white border border-slate-200 rounded-3xl shadow-[0_24px_60px_-32px_rgba(15,23,42,0.18)] overflow-hidden">
        {/* Merchant Header */}
        <div className="px-7 py-6 border-b border-slate-100 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {merchant.logoUrl ? (
              <img
                src={merchant.logoUrl}
                alt={merchant.brandName}
                referrerPolicy="no-referrer"
                className="h-9 w-auto max-w-[120px] object-contain rounded"
              />
            ) : (
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center text-white font-display font-bold text-base shrink-0"
                style={{ backgroundColor: accent }}
              >
                {(merchant.brandName || 'M').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="font-display text-base font-semibold text-slate-900 truncate">
                {merchant.brandName}
              </div>
              <div className="text-xs font-mono text-slate-400 truncate">
                {merchant.customDomain || 'Hosted Secure Checkout'}
              </div>
            </div>
          </div>
          <Lock className="w-4 h-4 text-slate-400 shrink-0" />
        </div>

        {/* Body */}
        <div className="p-7 space-y-6">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              {error}
            </div>
          )}

          {/* Amount Summary */}
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs text-slate-500 truncate">{session.description}</div>
              <div className="text-xs font-mono text-slate-400 mt-0.5">
                Ref: {session.orderReference}
              </div>
            </div>
            <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 shrink-0">
              {formatMoney(session.amountMinor, session.currency)}
            </div>
          </div>

          {isPaid ? (
            <div className="text-center space-y-4 py-4">
              <CheckCircle2 className="w-12 h-12 mx-auto" style={{ color: accent }} />
              <div className="space-y-1">
                <h1 className="font-display text-2xl font-semibold text-slate-900">
                  Payment confirmed
                </h1>
                <p className="text-sm text-slate-500">
                  Thank you, {session.customerName}. Reference:{' '}
                  <span className="font-mono text-slate-800">{session.externalPaymentRef}</span>
                </p>
                {data?.tracking?.trackingCode && (
                  <p className="text-xs text-slate-500">
                    Order: <span className="font-mono font-semibold text-slate-800">{data.tracking.orderNumber}</span> · Tracking:{' '}
                    <span className="font-mono font-semibold text-blue-700">{data.tracking.trackingCode}</span>
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {data?.tracking?.trackingPath && (
                  <a
                    href={data.tracking.trackingPath}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
                  >
                    <span>Track Your Order</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                )}
                {session.returnUrl && (
                  <a
                    href={session.returnUrl}
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-white text-sm font-semibold"
                    style={{ backgroundColor: accent }}
                  >
                    <span>Continue to {merchant.brandName}</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="text-xs text-slate-600 flex items-center justify-between border-b border-slate-100 pb-3">
                <span>Billed to</span>
                <span className="font-medium text-slate-900">
                  {session.customerName} · {session.customerEmail}
                </span>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-slate-800">Select payment gateway</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(gateways.length > 0
                    ? gateways
                    : [
                        { code: 'PAYU', displayName: 'PayU India', environment: 'SANDBOX' },
                        { code: 'ZOHO_PAYMENTS', displayName: 'Zoho Payments', environment: 'SANDBOX' },
                      ]
                  ).map((gw) => {
                    const selected = selectedGateway === gw.code;
                    return (
                      <button
                        key={gw.code}
                        type="button"
                        onClick={() => setSelectedGateway(gw.code)}
                        className={`p-4 rounded-xl border text-left transition-colors ${
                          selected
                            ? 'bg-white border-slate-900 shadow-sm'
                            : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="text-sm font-semibold text-slate-900">{gw.displayName}</div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {gw.environment === 'PRODUCTION' ? 'Live' : 'Test Mode'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                disabled={paying}
                onClick={handlePay}
                className="w-full py-3.5 rounded-xl text-white text-sm font-semibold flex items-center justify-center gap-2 transition-opacity disabled:opacity-60"
                style={{ backgroundColor: accent }}
              >
                <span>
                  {paying
                    ? 'Processing payment...'
                    : `Pay ${formatMoney(session.amountMinor, session.currency)}`}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* White-label Footer */}
        <div className="px-7 py-4 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
            TLS encrypted checkout
          </span>
          {!merchant.hidePlatformBranding && <span>Powered by {COMPANY_LEGAL_NAME}</span>}
        </div>
      </div>
    </div>
  );
};
