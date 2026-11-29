import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  X,
  QrCode,
  Code2,
  Share2,
  Copy,
  Check,
  Download,
  ExternalLink,
  Mail,
  MessageCircle,
} from 'lucide-react';
import { ACCENT_STYLES, ZohoAccentColor } from '../types/zohoCheckout.ts';

interface ShareEmbedLinkModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  productName: string;
  linkUrl: string;
  priceLabel?: string;
  accentColor?: ZohoAccentColor;
  showToast: (msg: string) => void;
}

export const ShareEmbedLinkModal: React.FC<ShareEmbedLinkModalProps> = ({
  open,
  onClose,
  title,
  productName,
  linkUrl,
  priceLabel,
  accentColor = 'emerald',
  showToast,
}) => {
  const [tab, setTab] = useState<'QR_SHARE' | 'BUTTON' | 'IFRAME'>('QR_SHARE');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Embed button customization
  const [btnLabel, setBtnLabel] = useState<string>(
    priceLabel ? `Pay ${priceLabel}` : 'Pay Now'
  );
  const [btnColor, setBtnColor] = useState<string>(
    ACCENT_STYLES[accentColor]?.hex || '#059669'
  );
  const [btnRadius, setBtnRadius] = useState<'6px' | '10px' | '999px'>('10px');
  const [iframeHeight, setIframeHeight] = useState<string>('780');

  useEffect(() => {
    if (!open || !linkUrl) return;
    setBtnLabel(priceLabel ? `Pay ${priceLabel}` : 'Pay Now');
    setBtnColor(ACCENT_STYLES[accentColor]?.hex || '#059669');
    QRCode.toDataURL(linkUrl, {
      width: 320,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [open, linkUrl, priceLabel, accentColor]);

  if (!open) return null;

  const copyText = (text: string, key: string, label: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    showToast(`Copied ${label}`);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const escapeAttr = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const safeHref = escapeAttr(linkUrl);
  const safeBtnLabel = escapeAttr(btnLabel || 'Pay Now');
  const safeBtnColor = /^#[0-9a-fA-F]{3,8}$/.test(btnColor) ? btnColor : '#059669';

  const buttonHtmlSnippet = `<a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;background:${safeBtnColor};color:#ffffff;font-family:system-ui,-apple-system,sans-serif;font-size:14px;font-weight:700;padding:12px 24px;border-radius:${btnRadius};text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,0.18);">${safeBtnLabel}</a>`;

  const iframeHeightNum = Math.max(480, Math.min(1600, Number(iframeHeight) || 780));
  const iframeSnippet = `<iframe src="${safeHref}" title="${escapeAttr(productName || title)}" width="100%" height="${iframeHeightNum}" style="border:1px solid #1e293b;border-radius:12px;max-width:100%;" loading="lazy"></iframe>`;

  const shareText = `${productName}${priceLabel ? ` (${priceLabel})` : ''} — Pay securely here: ${linkUrl}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  const emailUrl = `mailto:?subject=${encodeURIComponent(`Payment Link: ${productName}`)}&body=${encodeURIComponent(shareText)}`;
  const twitterUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`;
  const linkedinUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(linkUrl)}`;

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `qr-${(productName || 'payment-link').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast('Downloaded QR Code PNG');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Share2 className="w-4 h-4 text-emerald-400" />
              Share, QR Code &amp; Website Embed
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5 truncate max-w-md">
              {productName} · {title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-slate-800 bg-slate-950/50 px-6 gap-2 pt-3">
          {[
            { id: 'QR_SHARE', label: 'QR Code & Social Share', icon: QrCode },
            { id: 'BUTTON', label: 'Embed Pay Button', icon: Code2 },
            { id: 'IFRAME', label: 'Embed Checkout Form', icon: ExternalLink },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as any)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors ${
                  active
                    ? 'border-emerald-500 text-emerald-400 bg-slate-900'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {tab === 'QR_SHARE' && (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
              {/* Scannable QR */}
              <div className="sm:col-span-5 flex flex-col items-center gap-3 bg-slate-950 border border-slate-800 rounded-xl p-4">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="Checkout QR Code"
                    className="w-44 h-44 rounded-lg bg-white p-2"
                  />
                ) : (
                  <div className="w-44 h-44 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-xs text-slate-500">
                    Generating QR...
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleDownloadQr}
                  disabled={!qrDataUrl}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download QR PNG
                </button>
              </div>

              {/* Direct URL + 1-Click Share */}
              <div className="sm:col-span-7 space-y-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1.5">
                    Direct Hosted Checkout URL
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={linkUrl}
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-emerald-300"
                    />
                    <button
                      type="button"
                      onClick={() => copyText(linkUrl, 'url', 'Checkout URL')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white rounded-lg border border-slate-700"
                    >
                      {copiedKey === 'url' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      Copy
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-2">
                    Share Instantly With Customers
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-500/35 text-emerald-300 text-xs font-semibold"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp
                    </a>
                    <a
                      href={emailUrl}
                      className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-blue-950/60 hover:bg-blue-900/60 border border-blue-500/35 text-blue-300 text-xs font-semibold"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      Email Customer
                    </a>
                    <a
                      href={twitterUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold"
                    >
                      Share on X
                    </a>
                    <a
                      href={linkedinUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-sky-950/60 hover:bg-sky-900/60 border border-sky-500/35 text-sky-300 text-xs font-semibold"
                    >
                      LinkedIn
                    </a>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500">
                  Customers scanning this QR code or clicking your link land directly on the hosted checkout page with all active gateways enabled.
                </p>
              </div>
            </div>
          )}

          {tab === 'BUTTON' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">Button Label</label>
                  <input
                    type="text"
                    value={btnLabel}
                    onChange={(e) => setBtnLabel(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Button Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={btnColor}
                      onChange={(e) => setBtnColor(e.target.value)}
                      className="w-10 h-9 rounded bg-slate-950 border border-slate-800 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={btnColor}
                      onChange={(e) => setBtnColor(e.target.value)}
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-white font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Corner Style</label>
                  <select
                    value={btnRadius}
                    onChange={(e) => setBtnRadius(e.target.value as any)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
                  >
                    <option value="6px">Subtle Rounded</option>
                    <option value="10px">Modern Rounded</option>
                    <option value="999px">Pill Button</option>
                  </select>
                </div>
              </div>

              {/* Live Preview */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-6 flex flex-col items-center justify-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                  Live Button Preview
                </span>
                <a
                  href={linkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    backgroundColor: safeBtnColor,
                    borderRadius: btnRadius,
                  }}
                  className="inline-flex items-center justify-center px-6 py-3 text-sm font-bold text-white shadow-lg"
                >
                  {btnLabel || 'Pay Now'}
                </a>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-semibold text-slate-400">
                    Copy &amp; Paste HTML Snippet (Works on WordPress, Webflow, Wix, Shopify, HTML)
                  </label>
                  <button
                    type="button"
                    onClick={() => copyText(buttonHtmlSnippet, 'btnHtml', 'Pay Button HTML')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md"
                  >
                    {copiedKey === 'btnHtml' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy HTML
                  </button>
                </div>
                <textarea
                  readOnly
                  rows={4}
                  value={buttonHtmlSnippet}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-emerald-300"
                />
              </div>
            </div>
          )}

          {tab === 'IFRAME' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 text-xs">
                <label className="text-slate-400">Embed Height (px):</label>
                <input
                  type="number"
                  min={480}
                  max={1600}
                  value={iframeHeight}
                  onChange={(e) => setIframeHeight(e.target.value)}
                  className="w-28 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white font-mono"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-semibold text-slate-400">
                    Responsive Checkout Iframe Embed Code
                  </label>
                  <button
                    type="button"
                    onClick={() => copyText(iframeSnippet, 'iframe', 'Iframe Embed Code')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md"
                  >
                    {copiedKey === 'iframe' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy Embed Code
                  </button>
                </div>
                <textarea
                  readOnly
                  rows={4}
                  value={iframeSnippet}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-sky-300"
                />
              </div>

              <p className="text-[11px] text-slate-400 bg-slate-950 border border-slate-800 rounded-lg p-3">
                Paste this iframe anywhere on your website to display the full checkout page inline. Redirect-based gateways automatically open top-level checkout when needed.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
