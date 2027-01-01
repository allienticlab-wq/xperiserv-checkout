import React, { useEffect, useState } from 'react';
import {
  Package,
  Plus,
  Pencil,
  Trash2,
  Link2,
  Copy,
  Check,
  Image as ImageIcon,
  X,
  Upload,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  SubscriptionGateBanner,
  WorkspaceEntitlements,
  formatMinorMoney,
} from './MerchantInsightsPanels.tsx';

interface ProductVariant {
  name: string;
  price: string;
  stock: string;
}

interface ProductItem {
  id: number;
  sku: string;
  name: string;
  slug: string;
  description: string;
  category: string;
  imageUrl: string | null;
  currency: string;
  priceMinor: number;
  compareAtPriceMinor: number | null;
  discountPercent: number;
  variants: Array<{ name: string; priceMinor?: number | null; stock?: number }>;
  stockQuantity: number;
  trackInventory: boolean;
  active: boolean;
  checkoutSlug: string | null;
}

const EMPTY_FORM = {
  name: '',
  sku: '',
  description: '',
  category: 'General',
  imageUrl: '',
  currency: 'INR',
  price: '',
  compareAtPrice: '',
  discountPercent: '0',
  stockQuantity: '10',
  trackInventory: true,
  active: true,
  variants: [] as ProductVariant[],
};

export function MerchantProductsPanel({
  token,
  entitlements,
  onUpgrade,
  onEntitlementsChanged,
}: {
  token: string;
  entitlements: WorkspaceEntitlements | null;
  onUpgrade: () => void;
  onEntitlementsChanged?: () => void;
}) {
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [generatingId, setGeneratingId] = useState<number | null>(null);

  const loadProducts = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/v1/account/merchant/products', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load products');
      setProducts(json.products || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
  }, [token]);

  if (entitlements && !entitlements.features.products) {
    return (
      <SubscriptionGateBanner
        featureName="Product Management"
        reason={entitlements.reason}
        planName={entitlements.subscription?.planName}
        onUpgrade={onUpgrade}
      />
    );
  }

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError('');
    setModalOpen(true);
  };

  const openEdit = (p: ProductItem) => {
    setEditingId(p.id);
    setForm({
      name: p.name,
      sku: p.sku,
      description: p.description || '',
      category: p.category || 'General',
      imageUrl: p.imageUrl || '',
      currency: p.currency || 'INR',
      price: (p.priceMinor / 100).toFixed(2),
      compareAtPrice: p.compareAtPriceMinor ? (p.compareAtPriceMinor / 100).toFixed(2) : '',
      discountPercent: String(p.discountPercent || 0),
      stockQuantity: String(p.stockQuantity ?? 0),
      trackInventory: p.trackInventory,
      active: p.active,
      variants: (p.variants || []).map((v) => ({
        name: v.name,
        price: v.priceMinor != null ? (v.priceMinor / 100).toFixed(2) : '',
        stock: String(v.stock ?? 0),
      })),
    });
    setError('');
    setModalOpen(true);
  };

  const handleImageFile = (file: File | null) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setError('Please upload a PNG, JPEG, WebP, or GIF image (SVG is not supported).');
      return;
    }
    if (file.size > 1_400_000) {
      setError('Image must be under 1.4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, imageUrl: reader.result as string }));
        setError('');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = editingId
        ? `/api/v1/account/merchant/products/${editingId}`
        : '/api/v1/account/merchant/products';
      const method = editingId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...form,
          price: Number(form.price),
          compareAtPrice: form.compareAtPrice ? Number(form.compareAtPrice) : null,
          discountPercent: Number(form.discountPercent || 0),
          stockQuantity: Number(form.stockQuantity || 0),
          variants: form.variants.filter((v) => v.name.trim()),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not save product');
      setModalOpen(false);
      setNotice(editingId ? 'Product updated.' : 'Product created in your private workspace.');
      await loadProducts();
      onEntitlementsChanged?.();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (p: ProductItem) => {
    setError('');
    try {
      const res = await fetch(`/api/v1/account/merchant/products/${p.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ active: !p.active }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not update product status');
      await loadProducts();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleDelete = async (id: number) => {
    setError('');
    try {
      const res = await fetch(`/api/v1/account/merchant/products/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not delete product');
      setConfirmDeleteId(null);
      setNotice('Product deleted.');
      await loadProducts();
      onEntitlementsChanged?.();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleGenerateCheckout = async (p: ProductItem) => {
    setGeneratingId(p.id);
    setError('');
    try {
      const res = await fetch(`/api/v1/account/merchant/products/${p.id}/checkout-page`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate private checkout link');
      const slug = json.page?.slug;
      if (slug) {
        const link = `${window.location.origin}/p/${slug}`;
        try {
          await navigator.clipboard.writeText(link);
          setCopiedSlug(slug);
          setTimeout(() => setCopiedSlug(null), 2500);
        } catch {
          // ignore clipboard denial
        }
        setNotice(`Private checkout link ready: /p/${slug}`);
      }
      await loadProducts();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setGeneratingId(null);
    }
  };

  const limitLabel =
    entitlements?.limits.maxProducts === -1
      ? `${products.length} / Unlimited`
      : `${products.length} / ${entitlements?.limits.maxProducts ?? 0}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Package className="h-5 w-5 text-blue-600" />
            My Products
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Private products owned solely by your workspace · Plan usage: <span className="font-mono font-semibold">{limitLabel}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          Add Product
        </button>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-700">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          Loading products…
        </div>
      ) : products.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
          <Package className="mx-auto h-8 w-8 text-slate-400" />
          <div className="text-sm font-semibold text-slate-900 dark:text-white">No products added yet</div>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Add your own products or services to generate private checkout links and track inventory.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Create Your First Product
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {products.map((p) => {
            const effectiveMinor =
              p.discountPercent > 0
                ? Math.max(100, Math.round(p.priceMinor * (1 - p.discountPercent / 100)))
                : p.priceMinor;
            const checkoutUrl = p.checkoutSlug ? `${window.location.origin}/p/${p.checkoutSlug}` : null;

            return (
              <div
                key={p.id}
                className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
              >
                <div className="relative h-36 bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                  {p.imageUrl ? (
                    <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover" />
                  ) : (
                    <ImageIcon className="h-8 w-8 text-slate-300 dark:text-slate-600" />
                  )}
                  <span
                    className={`absolute top-2.5 right-2.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                      p.active
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-700 text-slate-100'
                    }`}
                  >
                    {p.active ? 'Active' : 'Inactive'}
                  </span>
                </div>

                <div className="flex-1 p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-mono text-slate-400">{p.sku} · {p.category}</div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-1">{p.name}</h3>
                    </div>
                  </div>
                  {p.description && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {p.description}
                    </p>
                  )}
                  <div className="flex items-baseline gap-2 pt-1">
                    <span className="font-mono text-base font-bold text-slate-900 dark:text-white">
                      {formatMinorMoney(effectiveMinor, p.currency)}
                    </span>
                    {p.discountPercent > 0 && (
                      <>
                        <span className="font-mono text-xs text-slate-400 line-through">
                          {formatMinorMoney(p.priceMinor, p.currency)}
                        </span>
                        <span className="text-[11px] font-semibold text-emerald-600">
                          -{p.discountPercent}%
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {p.trackInventory ? `Stock: ${p.stockQuantity} units` : 'Unlimited / Digital'}
                    {p.variants?.length > 0 && ` · ${p.variants.length} variant(s)`}
                  </div>
                </div>

                <div className="border-t border-slate-100 dark:border-slate-800 p-3 space-y-2 bg-slate-50/50 dark:bg-slate-950/30">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={generatingId === p.id}
                      onClick={() => handleGenerateCheckout(p)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                    >
                      {copiedSlug === p.checkoutSlug && p.checkoutSlug ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Link Copied
                        </>
                      ) : (
                        <>
                          <Link2 className="h-3.5 w-3.5" />
                          {p.checkoutSlug ? 'Copy Private Link' : 'Generate Checkout'}
                        </>
                      )}
                    </button>
                    {checkoutUrl && (
                      <a
                        href={checkoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                        title="Open private checkout"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                      >
                        <Pencil className="h-3 w-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(p)}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                      >
                        {p.active ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        {p.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                    {confirmDeleteId === p.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDelete(p.id)}
                          className="rounded bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded px-1.5 py-0.5 text-[10px] text-slate-500"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.id)}
                        className="rounded p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                        title="Delete product"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingId ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-5 space-y-4 text-xs">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Product Name *</span>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                    placeholder="e.g. Premium Consulting Package"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Category</span>
                  <input
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                    placeholder="e.g. Apparel, Services, Digital"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Description</span>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                  placeholder="Describe your product or service for the private checkout page"
                />
              </label>

              <div className="grid gap-4 sm:grid-cols-4">
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Currency</span>
                  <select
                    value={form.currency}
                    onChange={(e) => setForm({ ...form, currency: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="INR">INR</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Price *</span>
                  <input
                    required
                    type="number"
                    min="1"
                    step="0.01"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                    placeholder="999"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Discount (%)</span>
                  <input
                    type="number"
                    min="0"
                    max="90"
                    value={form.discountPercent}
                    onChange={(e) => setForm({ ...form, discountPercent: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Stock Qty</span>
                  <input
                    type="number"
                    min="0"
                    value={form.stockQuantity}
                    onChange={(e) => setForm({ ...form, stockQuantity: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                  />
                </label>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Product Image</span>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100">
                    <Upload className="h-3.5 w-3.5" />
                    Upload File
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => handleImageFile(e.target.files?.[0] || null)}
                    />
                  </label>
                  <input
                    value={form.imageUrl.startsWith('data:') ? '' : form.imageUrl}
                    onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                    className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-slate-900 dark:text-white"
                    placeholder="Or paste https:// image URL"
                  />
                  {form.imageUrl && (
                    <img
                      src={form.imageUrl}
                      alt="Preview"
                      className="h-10 w-10 rounded-lg object-cover border border-slate-200"
                    />
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Variants (optional)</span>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        variants: [...prev.variants, { name: '', price: '', stock: '0' }],
                      }))
                    }
                    className="text-blue-600 font-semibold hover:underline"
                  >
                    + Add Variant
                  </button>
                </div>
                {form.variants.map((v, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2">
                    <input
                      placeholder="Variant name (e.g. Large / Pro)"
                      value={v.name}
                      onChange={(e) => {
                        const next = [...form.variants];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setForm({ ...form, variants: next });
                      }}
                      className="col-span-6 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                    />
                    <input
                      type="number"
                      placeholder="Price"
                      value={v.price}
                      onChange={(e) => {
                        const next = [...form.variants];
                        next[idx] = { ...next[idx], price: e.target.value };
                        setForm({ ...form, variants: next });
                      }}
                      className="col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                    />
                    <input
                      type="number"
                      placeholder="Stock"
                      value={v.stock}
                      onChange={(e) => {
                        const next = [...form.variants];
                        next[idx] = { ...next[idx], stock: e.target.value };
                        setForm({ ...form, variants: next });
                      }}
                      className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          variants: prev.variants.filter((_, i) => i !== idx),
                        }))
                      }
                      className="col-span-1 flex items-center justify-center text-red-500 hover:bg-red-50 rounded"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={form.trackInventory}
                    onChange={(e) => setForm({ ...form, trackInventory: e.target.checked })}
                  />
                  Track inventory automatically
                </label>
                <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={form.active}
                    onChange={(e) => setForm({ ...form, active: e.target.checked })}
                  />
                  Active
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-blue-600 px-5 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {saving ? 'Saving…' : editingId ? 'Save Changes' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
