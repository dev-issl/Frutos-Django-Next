"use client";

import { useState, useEffect } from "react";
import { Calendar, Settings } from "lucide-react";
import SearchableSelect from "@/app/dashboard/_components/SearchableSelect";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000/api";

const COUPON_TYPES = [
  { value: "PRODUCT_DISCOUNT", label: "Product Discount" },
  { value: "MIN_PRODUCT_QUANTITY", label: "Minimum Product Quantity" },
  { value: "SHIPPING_DISCOUNT", label: "Shipping Discount" },
  { value: "CART_TOTAL_DISCOUNT", label: "Cart Total Discount" },
  { value: "FIRST_TIME_USER", label: "First Time User" },
  { value: "USER_SPECIFIC", label: "User Specific" },
];

const inp =
  "w-full min-w-0 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 focus:bg-white transition-all";
const lbl = "block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5";

function toLocalDatetime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function CouponForm({ initial = {}, onSubmit, submitLabel = "Save" }) {
  // Derive initial applicable_products IDs from applicable_products_data or applicable_products
  const initProductIds = (() => {
    if (initial.applicable_products_data?.length)
      return initial.applicable_products_data.map((p) => p.id);
    if (initial.applicable_products?.length)
      return initial.applicable_products;
    return [];
  })();

  const [v, setV] = useState({
    code: "",
    type: "PRODUCT_DISCOUNT",
    discount_type: "PERCENT",
    discount_percent: "",
    discount_amount: "",
    min_quantity_required: "1",
    min_cart_total: "",
    usage_limit: "",
    active: "true",
    valid_from: "",
    expires_at: "",
    ...initial,
    discount_type: initial.discount_type || "PERCENT",
    discount_percent: initial.discount_percent != null ? String(initial.discount_percent) : "",
    discount_amount: initial.discount_amount != null ? String(initial.discount_amount) : "",
    active: String(initial.active ?? true),
    usage_limit: initial.usage_limit != null ? String(initial.usage_limit) : "",
    target_user_type: initial.target_user_type === "WHOLESALE" ? "WHOLESALER" : (initial.target_user_type || ""),
    valid_from: toLocalDatetime(initial.valid_from),
    expires_at: toLocalDatetime(initial.expires_at),
  });

  const [selectedProductIds, setSelectedProductIds] = useState(initProductIds);
  const [products, setProducts] = useState([]);
  const [prodLoading, setProdLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const set = (k, val) => setV((p) => ({ ...p, [k]: val }));

  // Load products list once
  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/products/products/?page_size=200`)
      .then((r) => r.json())
      .then((d) => {
        if (!active) return;
        setProducts(Array.isArray(d?.results) ? d.results : Array.isArray(d) ? d : []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setProdLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const toggleProduct = (id) =>
    setSelectedProductIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onSubmit({
        code: v.code,
        type: v.type,
        discount_type: v.discount_type,
        discount_percent: v.discount_type === "PERCENT" ? (v.discount_percent || 0) : 0,
        discount_amount: v.discount_type === "FLAT" ? (v.discount_amount || 0) : 0,
        min_quantity_required: parseInt(v.min_quantity_required) || 1,
        min_cart_total: v.min_cart_total || null,
        usage_limit: v.usage_limit ? parseInt(v.usage_limit) : null,
        active: v.active === "true",
        valid_from: v.valid_from ? new Date(v.valid_from).toISOString() : null,
        expires_at: v.expires_at ? new Date(v.expires_at).toISOString() : null,
        applicable_products: selectedProductIds,
        target_user_type: v.target_user_type || null,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const btnBase =
    "px-4 py-2.5 text-sm rounded-xl border transition-all cursor-pointer font-bold shadow-sm";
  const btnActive = `${btnBase} bg-amber-50 border-amber-200 text-amber-700 ring-2 ring-amber-500/20`;
  const btnInactive = `${btnBase} bg-white border-slate-200 text-slate-500 hover:bg-slate-50`;

  return (
    <form onSubmit={handleSubmit} className="w-full min-w-0 flex flex-col gap-5 sm:gap-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start">
        {/* LEFT COLUMN: Setup */}
        <div className="min-w-0 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4 sm:space-y-5">
          <h3 className="font-bold text-slate-800 flex items-center gap-2 border-b border-slate-100 pb-3">
            <Settings className="w-4 h-4 text-slate-400 shrink-0" /> Coupon Configuration
          </h3>

          <div className="min-w-0">
            <label className={lbl}>Coupon Code *</label>
            <input
              required
              className={inp + " uppercase font-black tracking-widest text-[#00694C]"}
              value={v.code}
              onChange={(e) => set("code", e.target.value.toUpperCase())}
              placeholder="e.g., SAVE20"
            />
          </div>

          <div className="min-w-0">
            <label className={lbl}>Coupon Type *</label>
            <SearchableSelect
              required
              value={v.type}
              onChange={(val) => set("type", val)}
              options={COUPON_TYPES}
            />
          </div>

          <div className="min-w-0">
            <label className={lbl}>Target User Type</label>
            <SearchableSelect
              value={v.target_user_type || ""}
              onChange={(val) => set("target_user_type", val)}
              options={[
                { value: "", label: "All Users" },
                { value: "CUSTOMER", label: "Normal Users" },
                { value: "WHOLESALER", label: "Wholesale Users" },
                { value: "RESTAURANT", label: "Restaurant Users" },
              ]}
            />
          </div>

          <div className="min-w-0">
            <label className={lbl}>Discount Type *</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
              <button
                style={{ cursor: "pointer" }}
                type="button"
                className={v.discount_type === "PERCENT" ? btnActive : btnInactive}
                onClick={() => set("discount_type", "PERCENT")}
              >
                % Percentage
              </button>
              <button
                style={{ cursor: "pointer" }}
                type="button"
                className={v.discount_type === "FLAT" ? btnActive : btnInactive}
                onClick={() => set("discount_type", "FLAT")}
              >
                € Flat Amount
              </button>
            </div>
          </div>

          {v.discount_type === "PERCENT" ? (
            <div className="min-w-0">
              <label className={lbl}>Discount % *</label>
              <input
                required
                type="number"
                min="0"
                max="100"
                step="0.01"
                className={`${inp} text-amber-600 font-bold bg-amber-50/30`}
                value={v.discount_percent}
                onChange={(e) => set("discount_percent", e.target.value)}
                placeholder="e.g., 20"
              />
            </div>
          ) : (
            <div className="min-w-0">
              <label className={lbl}>Flat Discount Amount (€) *</label>
              <input
                required
                type="number"
                min="0"
                step="0.01"
                className={`${inp} text-amber-600 font-bold bg-amber-50/30`}
                value={v.discount_amount}
                onChange={(e) => set("discount_amount", e.target.value)}
                placeholder="e.g., 50"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="min-w-0">
              <label className={lbl}>Min Quantity</label>
              <input
                type="number"
                min="1"
                className={inp}
                value={v.min_quantity_required}
                onChange={(e) => set("min_quantity_required", e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <label className={lbl}>Usage Limit</label>
              <input
                type="number"
                min="1"
                className={inp}
                value={v.usage_limit}
                onChange={(e) => set("usage_limit", e.target.value)}
                placeholder="Unlimited"
              />
            </div>
          </div>

          {v.type === "CART_TOTAL_DISCOUNT" && (
            <div className="min-w-0">
              <label className={lbl}>Min Cart Total (€)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                className={inp}
                value={v.min_cart_total || ""}
                onChange={(e) => set("min_cart_total", e.target.value)}
                placeholder="0.00"
              />
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Limits & Products */}
        <div className="min-w-0 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4 sm:space-y-5">
          <h3 className="font-bold text-slate-800 flex items-center gap-2 border-b border-slate-100 pb-3">
            <Calendar className="w-4 h-4 text-slate-400 shrink-0" /> Active Period & Products
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="min-w-0">
              <label className={lbl}>Valid From *</label>
              <input
                required
                type="datetime-local"
                className={`${inp} cursor-pointer`}
                value={v.valid_from}
                onChange={(e) => set("valid_from", e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <label className={lbl}>Expires At *</label>
              <input
                required
                type="datetime-local"
                className={`${inp} cursor-pointer`}
                value={v.expires_at}
                onChange={(e) => set("expires_at", e.target.value)}
              />
            </div>
          </div>

          <div className="min-w-0">
            <label className={lbl}>Status</label>
            <SearchableSelect
              value={v.active}
              onChange={(val) => set("active", val)}
              options={[
                { value: "true", label: "Active" },
                { value: "false", label: "Inactive" },
              ]}
            />
          </div>

          <div className="flex flex-col flex-1 mt-2 min-w-0">
            <label className={lbl}>
              Applicable Products{" "}
              <span className="text-slate-400 font-normal lowercase">
                (leave empty = all products)
              </span>
            </label>
            {prodLoading ? (
              <div className="p-4 text-center text-sm font-semibold text-slate-500 bg-slate-50 rounded-xl border border-slate-200">
                Loading products...
              </div>
            ) : (
              <div className="border border-slate-200 rounded-xl bg-slate-50 h-52 sm:h-60 overflow-y-auto divide-y divide-slate-100 shadow-inner p-1">
                {products.map((p) => (
                  <label
                    key={p.id}
                    className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-white rounded-lg transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={selectedProductIds.includes(p.id)}
                      onChange={() => toggleProduct(p.id)}
                      className="w-4 h-4 shrink-0 text-[#00694C] bg-slate-100 border-slate-300 rounded focus:ring-[#00694C] focus:ring-2"
                    />
                    <span className="text-sm font-medium text-slate-700 break-words">
                      {p.name}
                    </span>
                  </label>
                ))}
                {products.length === 0 && (
                  <p className="text-xs text-slate-400 px-3 py-2">No products found.</p>
                )}
              </div>
            )}
            {selectedProductIds.length > 0 && (
              <p className="text-xs font-bold text-indigo-600 mt-2 bg-indigo-50 px-3 py-1.5 rounded-lg border border-indigo-100 inline-block w-fit">
                {selectedProductIds.length} product(s) selected
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="flex justify-end pt-4 sm:pt-5 border-t border-slate-200">
        <button
          style={{ cursor: "pointer" }}
          type="submit"
          disabled={submitting}
          className="px-8 py-3 text-sm font-black tracking-wide bg-[#00694C] text-white rounded-xl hover:bg-[#085041] disabled:opacity-50 transition-colors shadow-md hover:shadow-lg w-full sm:w-auto"
        >
          {submitting ? "SAVING..." : submitLabel.toUpperCase()}
        </button>
      </div>
    </form>
  );
}
