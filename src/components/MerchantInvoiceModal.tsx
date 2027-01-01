import React, { useEffect, useState } from 'react';
import { X, Printer, FileText, AlertCircle } from 'lucide-react';
import { formatMinorMoney } from './MerchantInsightsPanels.tsx';

interface InvoiceData {
  invoiceNumber: string;
  issuedAt: string;
  isTaxInvoice: boolean;
  currency: string;
  orderNumber: string;
  trackingCode: string;
  paymentStatus: string;
  orderStatus: string;
  gatewayCode: string;
  seller: {
    legalName: string;
    brandName: string;
    gstin: string | null;
    address: string | null;
    email: string;
    logoUrl: string | null;
    accentColor: string;
  };
  buyer: {
    name: string;
    email: string;
    mobile: string | null;
    address: string | null;
    city: string | null;
  };
  items: Array<{
    name: string;
    quantity: number;
    unitPriceMinor: number;
    lineTotalMinor: number;
  }>;
  summary: {
    subtotalMinor: number;
    discountMinor: number;
    taxRatePercent: number;
    taxableMinor: number;
    cgstMinor: number;
    sgstMinor: number;
    taxTotalMinor: number;
    grandTotalMinor: number;
  };
}

export function MerchantInvoiceModal({
  token,
  orderId,
  onClose,
}: {
  token: string;
  orderId: number;
  onClose: () => void;
}) {
  const [invoice, setInvoice] = useState<InvoiceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetch(`/api/v1/account/merchant/orders/${orderId}/invoice`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Could not load invoice');
        if (active) setInvoice(json.invoice);
      })
      .catch((err: any) => {
        if (active) setError(err.message || 'Failed to load invoice');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, orderId]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs print:static print:bg-white print:p-0">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl print:max-h-none print:max-w-none print:rounded-none print:border-0 print:shadow-none">
        {/* Toolbar (hidden on print) */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 print:hidden">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">
              {invoice?.isTaxInvoice ? 'GST Tax Invoice' : 'Order Invoice'}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {invoice && (
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Printer className="h-3.5 w-3.5" />
                Print / Save PDF
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              aria-label="Close invoice"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-8 text-xs text-slate-700">
          {loading && (
            <div className="py-12 text-center text-sm text-slate-500">Generating invoice…</div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {invoice && (
            <div className="space-y-6">
              {/* Seller & Invoice Metadata */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
                <div className="space-y-1.5 max-w-sm">
                  {invoice.seller.logoUrl && (
                    <img
                      src={invoice.seller.logoUrl}
                      alt={invoice.seller.brandName}
                      className="h-9 w-auto object-contain mb-2"
                    />
                  )}
                  <div className="text-base font-bold text-slate-900">
                    {invoice.seller.legalName}
                  </div>
                  {invoice.seller.address && (
                    <div className="text-[11px] text-slate-500 whitespace-pre-line">
                      {invoice.seller.address}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-600">{invoice.seller.email}</div>
                  {invoice.seller.gstin && (
                    <div className="font-mono text-[11px] font-semibold text-slate-900 pt-0.5">
                      GSTIN: {invoice.seller.gstin}
                    </div>
                  )}
                </div>

                <div className="text-right space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-blue-700">
                    {invoice.isTaxInvoice ? 'Tax Invoice' : 'Invoice / Receipt'}
                  </div>
                  <div className="font-mono text-lg font-bold text-slate-900">
                    {invoice.invoiceNumber}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Date: {new Date(invoice.issuedAt).toLocaleDateString('en-IN')}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    Order: {invoice.orderNumber}
                  </div>
                  <div className="pt-1">
                    <span
                      className={`inline-flex rounded px-2 py-0.5 text-[10px] font-semibold ${
                        invoice.paymentStatus === 'Paid'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}
                    >
                      {invoice.paymentStatus} · {invoice.gatewayCode}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bill To */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Billed To
                  </div>
                  <div className="text-sm font-semibold text-slate-900">{invoice.buyer.name}</div>
                  <div className="text-[11px] text-slate-600">{invoice.buyer.email}</div>
                  {invoice.buyer.mobile && (
                    <div className="text-[11px] font-mono text-slate-500">{invoice.buyer.mobile}</div>
                  )}
                  {(invoice.buyer.address || invoice.buyer.city) && (
                    <div className="text-[11px] text-slate-500 pt-0.5">
                      {[invoice.buyer.address, invoice.buyer.city].filter(Boolean).join(', ')}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Order Reference
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Tracking Code:{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {invoice.trackingCode}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Fulfillment Status:{' '}
                    <span className="font-semibold text-slate-900">{invoice.orderStatus}</span>
                  </div>
                  {invoice.isTaxInvoice && (
                    <div className="text-[11px] text-slate-600">
                      GST Rate:{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {invoice.summary.taxRatePercent}% (Inclusive)
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Line Items */}
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Item / Description</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Qty</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Unit Price</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoice.items.map((item, idx) => (
                      <tr key={idx}>
                        <td className="px-4 py-3 font-medium text-slate-900">{item.name}</td>
                        <td className="px-4 py-3 text-right font-mono">{item.quantity}</td>
                        <td className="px-4 py-3 text-right font-mono">
                          {formatMinorMoney(item.unitPriceMinor, invoice.currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                          {formatMinorMoney(item.lineTotalMinor, invoice.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals & Tax Breakdown */}
              <div className="flex justify-end">
                <div className="w-full max-w-xs space-y-2 text-xs">
                  {invoice.summary.discountMinor > 0 && (
                    <div className="flex justify-between text-slate-500">
                      <span>Discount</span>
                      <span className="font-mono">
                        -{formatMinorMoney(invoice.summary.discountMinor, invoice.currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600">
                    <span>{invoice.isTaxInvoice ? 'Taxable Value' : 'Subtotal'}</span>
                    <span className="font-mono">
                      {formatMinorMoney(invoice.summary.taxableMinor, invoice.currency)}
                    </span>
                  </div>
                  {invoice.isTaxInvoice && (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>CGST ({invoice.summary.taxRatePercent / 2}%)</span>
                        <span className="font-mono">
                          {formatMinorMoney(invoice.summary.cgstMinor, invoice.currency)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>SGST ({invoice.summary.taxRatePercent / 2}%)</span>
                        <span className="font-mono">
                          {formatMinorMoney(invoice.summary.sgstMinor, invoice.currency)}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                    <span>Grand Total</span>
                    <span className="font-mono">
                      {formatMinorMoney(invoice.summary.grandTotalMinor, invoice.currency)}
                    </span>
                  </div>
                </div>
              </div>

              {!invoice.isTaxInvoice && (
                <div className="rounded-lg border border-blue-100 bg-blue-50/70 px-3.5 py-2.5 text-[11px] text-blue-800 print:hidden">
                  Add your seller GSTIN and billing address under{' '}
                  <strong>Settings → Checkout brand &amp; webhooks</strong> to issue GST-compliant
                  tax invoices with CGST/SGST breakdown.
                </div>
              )}

              <div className="border-t border-slate-100 pt-4 text-center text-[10px] text-slate-400">
                Computer-generated invoice issued by {invoice.seller.legalName}. No signature required.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
