"use client";

import { useState, useMemo, useRef } from "react";
import useSWR from "swr";
import {
  Save, X, Plus, Trash2, Search, Loader2, Eye, Scale, RotateCcw,
} from "lucide-react";
import api from "@/app/dashboard/_lib/api";
import { productsService, displayUnitsService } from "@/app/dashboard/_lib/services";
import { useToastContext } from "@/app/dashboard/_components/Toaster";
import { isInternalWholesaleOrderFn, computeInvoiceTotals } from "./InvoiceLayouts";

const ORDER_STATUSES = [
  { value: "PENDING", label: "Pending Confirmation" },
  { value: "PROCESSING", label: "Processing" },
  { value: "SHIPPED", label: "Shipped" },
  { value: "DELIVERED", label: "Delivered" },
  { value: "CANCELLED", label: "Cancelled" },
];

const PAYMENT_STATUSES = [
  { value: "PENDING", label: "Pending" },
  { value: "PAID", label: "Paid" },
  { value: "FAILED", label: "Failed" },
];

const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Debit / Credit Card" },
  { value: "tpv", label: "TPV (Virtual POS)" },
  { value: "bank_transfer", label: "Bank Transfer" },
];

const inputCls =
  "w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#00694C] focus:ring-1 focus:ring-[#00694C]/30 transition-colors";
const labelCls = "block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1";

function toStr(v) {
  return v === null || v === undefined ? "" : String(v);
}

function buildInitialDraft(order) {
  const { shipping, discount } = computeInvoiceTotals(order);
  const items = (order?.items || []).map((it) => ({
    localKey: `item-${it.id}`,
    id: it.id,
    product: it.product || null,
    leftover_pack: it.leftover_pack || null,
    product_name: it.product_name || (it.leftover_pack ? "Leftover Pack" : `Item #${it.id}`),
    unit_name: it.unit_name || it.size_name || "",
    quantity: toStr(it.quantity ?? 1),
    box_count: toStr(it.box_count),
    weight: toStr(it.weight),
    total_weight: toStr(it.total_weight),
    unit_price: toStr(it.unit_price ?? "0.00"),
    line_total_override: toStr(it.line_total_override),
    fulfillment_notes: it.fulfillment_notes || "",
    color_name: it.color_name || "",
    size_name: it.size_name || "",
  }));

  return {
    customer_name: order?.customer_name || "",
    customer_email: order?.customer_email || "",
    customer_phone: order?.customer_phone || "",
    street_address: order?.street_address || "",
    city: order?.city || "",
    postcode: order?.postcode || "",
    status: String(order?.status || "PENDING").toUpperCase(),
    payment_method: order?.payment_method || order?.payment?.payment_method || "cash",
    payment_status: String(order?.payment_status || "PENDING").toUpperCase(),
    tracking_number: order?.tracking_number || "",
    delivery_date: order?.delivery_date || "",
    delivery_slot_label: order?.delivery_slot_label || "",
    promo_discount: discount > 0 ? discount.toFixed(2) : "0.00",
    shipping_cost: shipping > 0 ? shipping.toFixed(2) : "0.00",
    reason: "",
    items,
  };
}

function calcLineTotal(item) {
  if (item.line_total_override !== "" && item.line_total_override !== null && item.line_total_override !== undefined) {
    const ov = Number(item.line_total_override);
    if (Number.isFinite(ov) && ov >= 0) return ov;
  }
  const q = Number(item.quantity || 0);
  const p = Number(item.unit_price || 0);
  return Math.max(0, q * p);
}

export function applyDraftToOrder(baseOrder, draft) {
  const subtotal = draft.items.reduce((s, it) => s + calcLineTotal(it), 0);
  const discount = Math.max(0, Number(draft.promo_discount || 0));
  const shipping = Math.max(0, Number(draft.shipping_cost || 0));
  const total = Math.max(0, subtotal - Math.min(subtotal, discount) + shipping);
  const statusObj = ORDER_STATUSES.find((s) => s.value === draft.status);
  const payObj = PAYMENT_STATUSES.find((p) => p.value === draft.payment_status);

  return {
    ...baseOrder,
    customer_name: draft.customer_name,
    customer_email: draft.customer_email,
    customer_phone: draft.customer_phone,
    street_address: draft.street_address,
    city: draft.city,
    postcode: draft.postcode,
    status: draft.status,
    status_display: statusObj?.label || draft.status,
    payment_method: draft.payment_method,
    payment_status: draft.payment_status,
    payment_status_display: payObj?.label || draft.payment_status,
    tracking_number: draft.tracking_number,
    delivery_date: draft.delivery_date,
    delivery_slot_label: draft.delivery_slot_label,
    cart_subtotal: subtotal.toFixed(2),
    promo_discount: Math.min(subtotal, discount).toFixed(2),
    total_amount: total.toFixed(2),
    items: draft.items.map((it) => ({
      ...it,
      quantity: Number(it.quantity || 1),
      unit_price: Number(it.unit_price || 0).toFixed(2),
      line_total_override: it.line_total_override !== "" ? Number(it.line_total_override).toFixed(2) : null,
      box_count: it.box_count !== "" ? it.box_count : null,
      weight: it.weight !== "" ? it.weight : null,
      total_weight: it.total_weight !== "" ? it.total_weight : null,
    })),
  };
}

export default function InvoiceEditorPanel({
  order,
  canChangeStatus = true,
  draft,
  onDraftChange,
  onCancel,
  onSaved,
  onTogglePreview,
  showLivePreview = false,
}) {
  const toast = useToastContext();
  const isWholesale = Boolean(order?.is_wholesale_order || isInternalWholesaleOrderFn(order));
  const hasWeightData = (order?.items || []).some(
    (it) => it.box_count || it.weight || it.total_weight
  );
  const [showLogisticsCols, setShowLogisticsCols] = useState(isWholesale || hasWeightData);
  const [productQuery, setProductQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const nextKeyRef = useRef(1);

  const { data: productsRaw } = useSWR(
    "invoice-editor-products",
    () => productsService.list({ page_size: 1000 }),
    { revalidateOnFocus: false }
  );
  const { data: unitsRaw } = useSWR(
    "invoice-editor-units",
    () => displayUnitsService.list({ page_size: 200 }),
    { revalidateOnFocus: false }
  );

  const catalogProducts = useMemo(
    () => (Array.isArray(productsRaw) ? productsRaw : productsRaw?.results || []),
    [productsRaw]
  );
  const unitSuggestions = useMemo(() => {
    const list = Array.isArray(unitsRaw) ? unitsRaw : unitsRaw?.results || [];
    const vals = list.map((u) => (u.abbreviation || u.name || "").toUpperCase()).filter(Boolean);
    return Array.from(new Set([...vals, "KG", "BOX", "CAJ", "MED", "PIE", "MAN", "BAN", "PCS"]));
  }, [unitsRaw]);

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return catalogProducts.slice(0, 12);
    return catalogProducts
      .filter((p) => String(p.name || "").toLowerCase().includes(q))
      .slice(0, 15);
  }, [catalogProducts, productQuery]);

  const updateField = (field, value) => {
    onDraftChange({ ...draft, [field]: value });
  };

  const updateItem = (index, field, value) => {
    const next = draft.items.map((it, idx) => {
      if (idx !== index) return it;
      const updated = { ...it, [field]: value };
      // Auto-calculate total weight when box_count or weight changes (if user hasn't explicitly overridden total_weight)
      if (field === "box_count" || field === "weight") {
        const b = Number(updated.box_count);
        const w = Number(updated.weight);
        if (updated.box_count !== "" && updated.weight !== "" && Number.isFinite(b) && Number.isFinite(w)) {
          updated.total_weight = (b * w).toFixed(3).replace(/\.?0+$/, "");
        }
      }
      return updated;
    });
    onDraftChange({ ...draft, items: next });
  };

  const handleAddProduct = (prod) => {
    const basePrice = isWholesale
      ? Number(prod.wholesale_discount_price || prod.wholesale_price || prod.discount_price || prod.price || 0)
      : Number(prod.discount_price || prod.price || 0);
    const defaultUnit = isWholesale
      ? (prod.wholesale_unit || prod.unit || "KG")
      : (prod.unit || "KG");
    const newRow = {
      localKey: `new-${prod.id}-${nextKeyRef.current++}`,
      id: null,
      product: prod.id,
      leftover_pack: null,
      product_name: prod.name,
      unit_name: String(defaultUnit).toUpperCase(),
      quantity: "1",
      box_count: "",
      weight: "",
      total_weight: "",
      unit_price: basePrice.toFixed(2),
      line_total_override: "",
      fulfillment_notes: "",
      color_name: "",
      size_name: "",
    };
    onDraftChange({ ...draft, items: [...draft.items, newRow] });
    setProductQuery("");
    setPickerOpen(false);
  };

  const handleRemoveItem = (index) => {
    if (draft.items.length <= 1) {
      toast.error("Invoice must have at least one item.");
      return;
    }
    onDraftChange({ ...draft, items: draft.items.filter((_, idx) => idx !== index) });
  };

  const handleReset = () => {
    onDraftChange(buildInitialDraft(order));
  };

  const subtotal = draft.items.reduce((s, it) => s + calcLineTotal(it), 0);
  const discountVal = Math.max(0, Number(draft.promo_discount || 0));
  const effectiveDiscount = Math.min(subtotal, discountVal);
  const shippingVal = Math.max(0, Number(draft.shipping_cost || 0));
  const grandTotal = Math.max(0, subtotal - effectiveDiscount + shippingVal);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!draft.customer_name.trim()) {
      toast.error("Customer name is required.");
      return;
    }
    if (!draft.customer_email.trim()) {
      toast.error("Customer email is required.");
      return;
    }
    if (draft.items.length === 0) {
      toast.error("Invoice must have at least one item.");
      return;
    }

    const payload = {
      customer_name: draft.customer_name.trim(),
      customer_email: draft.customer_email.trim(),
      customer_phone: draft.customer_phone.trim(),
      street_address: draft.street_address.trim(),
      city: draft.city.trim(),
      postcode: draft.postcode.trim(),
      payment_method: draft.payment_method,
      payment_status: draft.payment_status,
      tracking_number: draft.tracking_number.trim(),
      delivery_date: draft.delivery_date.trim(),
      delivery_slot_label: draft.delivery_slot_label.trim(),
      promo_discount: draft.promo_discount === "" ? "0.00" : draft.promo_discount,
      shipping_cost: draft.shipping_cost === "" ? "0.00" : draft.shipping_cost,
      reason: draft.reason.trim(),
      ...(canChangeStatus ? { status: draft.status } : {}),
      items: draft.items.map((it) => ({
        ...(it.id ? { id: it.id } : { product: it.product }),
        unit_name: it.unit_name.trim(),
        quantity: parseInt(it.quantity, 10) || 1,
        box_count: it.box_count === "" ? null : it.box_count,
        weight: it.weight === "" ? null : it.weight,
        total_weight: it.total_weight === "" ? null : it.total_weight,
        unit_price: it.unit_price === "" ? "0.00" : it.unit_price,
        line_total_override: it.line_total_override === "" ? null : it.line_total_override,
        fulfillment_notes: it.fulfillment_notes.trim(),
      })),
    };

    setSaving(true);
    try {
      const updated = await api.post(
        `/api/orders/${encodeURIComponent(order.order_number)}/edit-invoice/`,
        payload
      );
      toast.success("Invoice updated & logged to Audit Log.");
      onSaved?.(updated);
    } catch (err) {
      toast.error(err?.data?.detail || err?.message || "Failed to save invoice changes.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="max-w-4xl mx-auto mb-6 bg-white border border-slate-300 rounded-lg shadow-xs overflow-hidden print:hidden"
    >
      {/* Header Strip */}
      <div className="px-4 sm:px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Edit Invoice · #{order.order_number}
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Changes update the invoice preview immediately and are recorded in the Audit Log.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTogglePreview}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
              showLivePreview
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            {showLivePreview ? "Hide Live Preview" : "Live Preview"}
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
            title="Reset unsaved edits"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>

          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" /> Cancel
          </button>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-md bg-[#00694C] hover:bg-[#085041] text-white transition-colors cursor-pointer disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Invoice
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-6">
        {/* Section 1: Bill To & Invoice Metadata */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-900 pb-1 border-b border-slate-200">
              Bill To (Customer Details)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Customer Name *</label>
                <input
                  type="text"
                  required
                  className={inputCls}
                  value={draft.customer_name}
                  onChange={(e) => updateField("customer_name", e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>Phone</label>
                <input
                  type="text"
                  className={inputCls}
                  value={draft.customer_phone}
                  onChange={(e) => updateField("customer_phone", e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Email *</label>
                <input
                  type="email"
                  required
                  className={inputCls}
                  value={draft.customer_email}
                  onChange={(e) => updateField("customer_email", e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Street Address</label>
                <input
                  type="text"
                  className={inputCls}
                  value={draft.street_address}
                  onChange={(e) => updateField("street_address", e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>City</label>
                <input
                  type="text"
                  className={inputCls}
                  value={draft.city}
                  onChange={(e) => updateField("city", e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>Postcode</label>
                <input
                  type="text"
                  className={inputCls}
                  value={draft.postcode}
                  onChange={(e) => updateField("postcode", e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-900 pb-1 border-b border-slate-200">
              Invoice, Payment &amp; Delivery
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Order Status</label>
                <select
                  className={`${inputCls} ${!canChangeStatus ? "bg-slate-100 text-slate-500 cursor-not-allowed" : ""}`}
                  value={draft.status}
                  disabled={!canChangeStatus}
                  onChange={(e) => updateField("status", e.target.value)}
                >
                  {ORDER_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Payment Status</label>
                <select
                  className={inputCls}
                  value={draft.payment_status}
                  onChange={(e) => updateField("payment_status", e.target.value)}
                >
                  {PAYMENT_STATUSES.map((p) => (
                    <option key={p.value} value={p.value}>{p.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Payment Method</label>
                <select
                  className={inputCls}
                  value={draft.payment_method}
                  onChange={(e) => updateField("payment_method", e.target.value)}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                  {!PAYMENT_METHODS.some((m) => m.value === draft.payment_method) && draft.payment_method && (
                    <option value={draft.payment_method}>{draft.payment_method}</option>
                  )}
                </select>
              </div>
              <div>
                <label className={labelCls}>Tracking No.</label>
                <input
                  type="text"
                  className={inputCls}
                  placeholder="Optional"
                  value={draft.tracking_number}
                  onChange={(e) => updateField("tracking_number", e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>Delivery Date</label>
                <input
                  type="date"
                  className={inputCls}
                  value={draft.delivery_date}
                  onChange={(e) => updateField("delivery_date", e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>Delivery Slot</label>
                <input
                  type="text"
                  className={inputCls}
                  placeholder="e.g., 10:00 - 12:00"
                  value={draft.delivery_slot_label}
                  onChange={(e) => updateField("delivery_slot_label", e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Line Items Table */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-slate-200">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-900">
              Line Items ({draft.items.length})
            </h3>
            <button
              type="button"
              onClick={() => setShowLogisticsCols((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors cursor-pointer ${
                showLogisticsCols
                  ? "bg-emerald-50 text-[#00694C] border-emerald-200"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Scale className="w-3 h-3" />
              {showLogisticsCols ? "Hide Box / Weight" : "Show Box / Weight"}
            </button>
          </div>

          <datalist id="invoice-unit-suggestions">
            {unitSuggestions.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full min-w-[680px] text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2 px-2.5 text-left min-w-[180px]">Item &amp; Note</th>
                  <th className="py-2 px-2 text-left w-24">Unit</th>
                  <th className="py-2 px-2 text-center w-16">Qty</th>
                  {showLogisticsCols && (
                    <>
                      <th className="py-2 px-2 text-right w-18">Boxes</th>
                      <th className="py-2 px-2 text-right w-20">Wt (kg)</th>
                      <th className="py-2 px-2 text-right w-22">Tot Wt</th>
                    </>
                  )}
                  <th className="py-2 px-2 text-right w-24">Unit Price (€)</th>
                  <th className="py-2 px-2 text-right w-28">Line Total (€)</th>
                  <th className="py-2 px-2 text-center w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {draft.items.map((it, idx) => {
                  const computed = Number(it.quantity || 0) * Number(it.unit_price || 0);
                  const isOverridden = it.line_total_override !== "";
                  return (
                    <tr key={it.localKey} className="align-top hover:bg-slate-50/50">
                      <td className="py-2 px-2.5">
                        <p className="font-semibold text-slate-900 leading-tight">{it.product_name}</p>
                        <input
                          type="text"
                          className="mt-1 w-full px-2 py-1 text-[11px] bg-slate-50 border border-slate-200 rounded text-slate-700 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#00694C]"
                          placeholder="Optional note on invoice..."
                          value={it.fulfillment_notes}
                          onChange={(e) => updateItem(idx, "fulfillment_notes", e.target.value)}
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          list="invoice-unit-suggestions"
                          className={inputCls}
                          placeholder="KG"
                          value={it.unit_name}
                          onChange={(e) => updateItem(idx, "unit_name", e.target.value)}
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          required
                          className={`${inputCls} text-center tabular-nums`}
                          value={it.quantity}
                          onChange={(e) => updateItem(idx, "quantity", e.target.value)}
                        />
                      </td>
                      {showLogisticsCols && (
                        <>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              className={`${inputCls} text-right tabular-nums`}
                              placeholder="—"
                              value={it.box_count}
                              onChange={(e) => updateItem(idx, "box_count", e.target.value)}
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min="0"
                              step="0.001"
                              className={`${inputCls} text-right tabular-nums`}
                              placeholder="—"
                              value={it.weight}
                              onChange={(e) => updateItem(idx, "weight", e.target.value)}
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min="0"
                              step="0.001"
                              className={`${inputCls} text-right tabular-nums`}
                              placeholder="Auto"
                              value={it.total_weight}
                              onChange={(e) => updateItem(idx, "total_weight", e.target.value)}
                            />
                          </td>
                        </>
                      )}
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          required
                          className={`${inputCls} text-right tabular-nums`}
                          value={it.unit_price}
                          onChange={(e) => updateItem(idx, "unit_price", e.target.value)}
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          className={`${inputCls} text-right font-semibold tabular-nums ${
                            isOverridden ? "border-amber-400 bg-amber-50/40" : ""
                          }`}
                          placeholder={computed.toFixed(2)}
                          title="Leave blank for auto (Qty × Price), or enter custom total override"
                          value={it.line_total_override}
                          onChange={(e) => updateItem(idx, "line_total_override", e.target.value)}
                        />
                        {isOverridden && (
                          <button
                            type="button"
                            onClick={() => updateItem(idx, "line_total_override", "")}
                            className="text-[10px] text-amber-700 hover:underline mt-0.5 block ml-auto cursor-pointer"
                          >
                            Use auto (€{computed.toFixed(2)})
                          </button>
                        )}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(idx)}
                          disabled={draft.items.length <= 1}
                          className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                          title="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Add Product Picker */}
          <div className="relative">
            {!pickerOpen ? (
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-dashed border-slate-300 text-slate-700 hover:border-[#00694C] hover:text-[#00694C] hover:bg-emerald-50/40 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Product Line
              </button>
            ) : (
              <div className="border border-slate-300 rounded-lg bg-white p-3 shadow-sm">
                <div className="flex items-center gap-2 mb-2">
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    autoFocus
                    className="flex-1 text-xs focus:outline-none text-slate-900 placeholder:text-slate-400"
                    placeholder="Search product by name to add..."
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => { setPickerOpen(false); setProductQuery(""); }}
                    className="text-xs text-slate-500 hover:text-slate-800 px-2 py-0.5 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border-t border-slate-100">
                  {filteredProducts.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-400">No matching products</p>
                  ) : (
                    filteredProducts.map((p) => {
                      const pPrice = isWholesale
                        ? (p.wholesale_discount_price || p.wholesale_price || p.price || 0)
                        : (p.discount_price || p.price || 0);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleAddProduct(p)}
                          className="w-full py-2 px-2 flex items-center justify-between gap-2 text-left text-xs hover:bg-emerald-50/60 transition-colors cursor-pointer"
                        >
                          <span className="font-medium text-slate-800 truncate">{p.name}</span>
                          <span className="text-slate-500 shrink-0 tabular-nums">
                            €{Number(pPrice).toFixed(2)} / {(isWholesale ? p.wholesale_unit : p.unit) || "kg"}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Section 3: Totals & Audit Note */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 pt-3 border-t border-slate-200 items-start">
          <div className="md:col-span-7">
            <label className={labelCls}>Reason / Audit Note (Optional)</label>
            <textarea
              rows={2}
              className={inputCls}
              placeholder="e.g., Adjusted weight after dispatch, corrected customer address, applied courtesy discount..."
              value={draft.reason}
              onChange={(e) => updateField("reason", e.target.value)}
            />
          </div>

          <div className="md:col-span-5 bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Subtotal</span>
              <span className="font-semibold text-slate-900 tabular-nums">€{subtotal.toFixed(2)}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <label className="text-slate-600">Discount (€)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                className="w-28 px-2 py-1 text-right text-xs bg-white border border-slate-300 rounded tabular-nums focus:outline-none focus:border-[#00694C]"
                value={draft.promo_discount}
                onChange={(e) => updateField("promo_discount", e.target.value)}
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <label className="text-slate-600">Shipping (€)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                className="w-28 px-2 py-1 text-right text-xs bg-white border border-slate-300 rounded tabular-nums focus:outline-none focus:border-[#00694C]"
                value={draft.shipping_cost}
                onChange={(e) => updateField("shipping_cost", e.target.value)}
              />
            </div>
            <div className="pt-2 border-t-2 border-slate-900 flex items-center justify-between text-sm font-bold text-slate-900">
              <span>Grand Total</span>
              <span className="tabular-nums">€{grandTotal.toFixed(2)}</span>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}

export { buildInitialDraft };
