import React, { useState } from 'react';
import { ShieldCheck, Search, ArrowRight, Lock, Truck } from 'lucide-react';

export interface TenantBrandInfo {
  checkoutSubdomain: string;
  checkoutHost: string;
  businessName: string;
  brandName: string;
  brandAccentColor: string;
  brandLogoUrl: string;
}

export function MerchantBrandedPortal({
  tenant,
  onNavigate,
}: {
  tenant: TenantBrandInfo;
  onNavigate: (path: string) => void;
}) {
  const [trackingInput, setTrackingInput] = useState('');
  const accent = /^#[0-9a-fA-F]{6}$/.test(tenant.brandAccentColor || '')
    ? tenant.brandAccentColor
    : '#2563EB';
  const displayName = tenant.brandName || tenant.businessName || 'Verified Checkout';
  const initial = displayName.trim().charAt(0).toUpperCase() || 'C';

  const handleTrackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = trackingInput.trim();
    if (!code) return;
    onNavigate(`/track/${encodeURIComponent(code)}`);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean Branded Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            {tenant.brandLogoUrl ? (
              <img
                src={tenant.brandLogoUrl}
                alt={displayName}
                className="h-9 w-9 rounded-lg object-contain border border-slate-200 bg-white p-1"
              />
            ) : (
              <div
                className="flex h-9 w-9 items-center justify-center rounded-lg text-sm font-bold text-white"
                style={{ backgroundColor: accent }}
              >
                {initial}
              </div>
            )}
            <div>
              <div className="text-sm font-bold text-slate-900">{displayName}</div>
              <div className="text-[11px] font-mono text-slate-500">{tenant.checkoutHost}</div>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>Verified Checkout</span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-6 py-16">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm space-y-6">
          <div className="space-y-2 text-center">
            <div
              className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: accent }}
            >
              <Truck className="h-6 w-6" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {displayName} Checkout Portal
            </h1>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Private payment links are opened directly from the link shared by{' '}
              <span className="font-medium text-slate-800">{displayName}</span>. Already placed an
              order? Track your shipment status below.
            </p>
          </div>

          <form onSubmit={handleTrackSubmit} className="space-y-3 pt-2">
            <label className="block text-xs font-semibold text-slate-700">
              Track Your Order
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={trackingInput}
                  onChange={(e) => setTrackingInput(e.target.value)}
                  placeholder="Enter Tracking Code (TRK-...) or Order ID (ORD-M-...)"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-10 pr-3 text-sm font-mono text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 shrink-0"
                style={{ backgroundColor: accent }}
              >
                <span>Track Order</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </form>

          <div className="flex items-center justify-center gap-2 border-t border-slate-100 pt-5 text-xs text-slate-500">
            <Lock className="h-3.5 w-3.5 text-slate-400" />
            <span>Private encrypted checkout · No public product catalog</span>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white py-4 text-center text-[11px] text-slate-500">
        Secure payment portal operated by <span className="font-medium text-slate-700">{displayName}</span>
      </footer>
    </div>
  );
}
