"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { X, Plus, Trash2, Search, Loader2, AlertCircle, Scale, Package } from "lucide-react";
import api from "@/app/dashboard/_lib/api";

function toNum(v) {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function fmtMoney(v) {
  return Number(v || 0).toLocaleString("en-IE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function buildInitialRows(order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  return items.map((it, idx) => ({
    rowKey: `existing-${it.id || idx}`,
    id: it.id || null,
    product: it.product || null,
    name: it.product_name || `Product #${it.product}`,
    unit_name: it.unit_name || it.size_name || "",
    quantity: String(it.quantity ?? 1),
    box_count: it.box_count !== null && it.box_count !== undefined ? String(parseFloat(it.box_count)) : "",
    weight: it.weight !== null && it.weight !== undefined ? String(parseFloat(it.weight)) : "",
    total_weight: it.total_weight !== null && it.total_weight !== undefined ? String(parseFloat(it.total_weight)) : "",
    total_weight_manual: false,
    unit_price: it.unit_price !== null && it.unit_price !== undefined ? String(Number(it.unit_price).toFixed(2)) : "0.00",
    line_total_override:
      it.line_total_override !== null && it.line_total_override !== undefined
        ? String(Number(it.line_total_override).toFixed(2))
        : "",
    fulfillment_notes: it.fulfillment_notes || "",
  }));
}

function computeRowTotalWeight(row) {
  if (row.total_weight_manual && row.total_weight !== "") {
    return toNum(row.total_weight);
  }
  const boxes = toNum(row.box_count);
  const w = toNum(row.weight);
  if (boxes !== null && w !== null) return Math.round(boxes * w * 1000) / 1000;
  return toNum(row.total_weight);
}

function computeRowTotalPrice(row) {
  if (row.line_total_override !== "" && row.line_total_override !== null && row.line_total_override !== undefined) {
    const ov = toNum(row.line_total_override);
    if (ov !== null) return Math.round(ov * 100) / 100;
  }
  const qty = Math.max(0, Number(row.quantity || 0));
  const price = Math.max(0, Number(row.unit_price || 0));
  return Math.round(qty * price * 100) / 100;
}

export default function WholesaleFulfillmentModal({
  open,
  order,
  onClose,
  onSaved,
  endpoint = null,
  titleLabel = "Edit Wholesale Order Details",
}) {
  const [rows, setRows] = useState(() => buildInitialRows(order));
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Add product catalog
  const [showAdd, setShowAdd] = useState(false);
  const [search, setSearch] = useState("");
  const [catalog, setCatalog] = useState([]);
  const [displayUnits, setDisplayUnits] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const nextRowIdRef = useRef(1);

  useEffect(() => {
    if (!open || displayUnits.length > 0) return;
    let mounted = true;
    Promise.all([
      api.get("/api/products/display-units/").catch(() => []),
      api.get("/api/products/products/", { page_size: 500 }).catch(() => []),
    ]).then(([unitsRes, prodsRes]) => {
      if (!mounted) return;
      setDisplayUnits(Array.isArray(unitsRes) ? unitsRes : unitsRes?.results || []);
      setCatalog(Array.isArray(prodsRes) ? prodsRes : prodsRes?.results || []);
    });
    return () => {
      mounted = false;
    };
  }, [open, displayUnits.length]);

  const handleOpenAdd = () => {
    setShowAdd((v) => !v);
    if (!catalog.length) {
      setLoadingCatalog(true);
      api
        .get("/api/products/products/", { page_size: 500 })
        .then((res) => setCatalog(Array.isArray(res) ? res : res?.results || []))
        .catch(() => {})
        .finally(() => setLoadingCatalog(false));
    }
  };

  const updateRow = (rowKey, patch) => {
    setError("");
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== rowKey) return r;
        const next = { ...r, ...patch };
        // Auto-update total_weight when box_count or weight changes (unless user explicitly typed total_weight)
        if ("box_count" in patch || "weight" in patch) {
          const b = toNum(next.box_count);
          const w = toNum(next.weight);
          if (b !== null && w !== null) {
            next.total_weight = String(Math.round(b * w * 1000) / 1000);
            next.total_weight_manual = false;
          }
        }
        return next;
      })
    );
  };

  const removeRow = (rowKey) => {
    if (rows.length <= 1) {
      setError("An order must keep at least one item.");
      return;
    }
    setRows((prev) => prev.filter((r) => r.rowKey !== rowKey));
  };

  const addProduct = (prod) => {
    const isExt = String(order?.user_type || "").toUpperCase() === "RESTAURANT";
    const price = isExt
      ? (prod.restaurant_discount_price || prod.restaurant_price || prod.wholesale_price || prod.price || 0)
      : (prod.wholesale_discount_price || prod.wholesale_price || prod.price || 0);
    const unit = isExt
      ? (prod.restaurant_unit || prod.wholesale_unit || prod.unit || "")
      : (prod.wholesale_unit || prod.unit || "");

    const seq = nextRowIdRef.current++;
    const newRow = {
      rowKey: `new-${prod.id}-${seq}`,
      id: null,
      product: prod.id,
      name: prod.variant ? `${prod.name} (${prod.variant})` : prod.name,
      unit_name: unit,
      quantity: "1",
      box_count: "",
      weight: prod.weight ? String(parseFloat(prod.weight)) : "",
      total_weight: "",
      total_weight_manual: false,
      unit_price: String(Number(price).toFixed(2)),
      line_total_override: "",
      fulfillment_notes: "",
    };
    setRows((prev) => [...prev, newRow]);
    setShowAdd(false);
    setSearch("");
  };

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog
      .filter((p) => {
        if (!q) return true;
        return [p.name, p.variant, p.category?.name].filter(Boolean).join(" ").toLowerCase().includes(q);
      })
      .slice(0, 20);
  }, [catalog, search]);

  const summary = useMemo(() => {
    const oldTotal = Number(order?.total_amount || 0);
    const oldSub = Number(order?.cart_subtotal || 0);
    const oldPromo = Number(order?.promo_discount || 0);
    const deliveryFee = Math.max(0, oldTotal - Math.max(0, oldSub - oldPromo));

    const newSub = rows.reduce((s, r) => s + computeRowTotalPrice(r), 0);
    const effPromo = Math.min(newSub, oldPromo);
    const newTotal = Math.max(0, Math.round((newSub - effPromo + deliveryFee) * 100) / 100);
    const totalBoxes = rows.reduce((s, r) => s + (toNum(r.box_count) || 0), 0);
    const totalWeight = rows.reduce((s, r) => s + (computeRowTotalWeight(r) || 0), 0);
    return {
      oldTotal,
      newSub: Math.round(newSub * 100) / 100,
      newTotal,
      diff: Math.round((newTotal - oldTotal) * 100) / 100,
      totalBoxes: Math.round(totalBoxes * 100) / 100,
      totalWeight: Math.round(totalWeight * 1000) / 1000,
    };
  }, [rows, order]);

  const handleSave = async () => {
    if (!order?.order_number || rows.length === 0 || saving) return;
    setSaving(true);
    setError("");
    try {
      const payload = {
        reason: reason.trim(),
        items: rows.map((r) => ({
          ...(r.id ? { id: r.id } : {}),
          product: r.product,
          unit_name: r.unit_name,
          quantity: Math.max(1, parseInt(r.quantity, 10) || 1),
          box_count: r.box_count === "" ? null : r.box_count,
          weight: r.weight === "" ? null : r.weight,
          total_weight: r.total_weight === "" ? null : r.total_weight,
          unit_price: r.unit_price === "" ? "0.00" : r.unit_price,
          line_total_override: r.line_total_override === "" ? null : r.line_total_override,
          fulfillment_notes: r.fulfillment_notes,
        })),
      };

      const targetEndpoint =
        endpoint ||
        `/api/orders/${encodeURIComponent(order.order_number)}/wholesale-fulfillment-edit/`;
      const updated = await api.post(targetEndpoint, payload);
      onSaved?.(updated);
      onClose?.();
    } catch (err) {
      const rawMsg = String(err?.data?.detail || err?.message || "");
      const isHtml = rawMsg.includes("<!DOCTYPE") || rawMsg.includes("<html");
      setError(
        isHtml
          ? "Server error occurred while saving changes. Please try again."
          : rawMsg || "Failed to save fulfillment changes."
      );
    } finally {
      setSaving(false);
    }
  };

  if (!open || !order) return null;

  return (
    <div className="fixed inset-0 z-[1060] flex items-center justify-center p-2 sm:p-4">
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" onClick={() => !saving && onClose?.()} />

      <div className="relative w-full max-w-6xl max-h-[92vh] bg-white rounded-xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {titleLabel} · <span className="font-mono text-[#00694C]">#{order.order_number}</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Adjust unit, quantity, boxes, weight, total weight, sale price &amp; total price. Every change is recorded in the Audit Log.
            </p>
          </div>
          <button
            type="button"
            onClick={() => !saving && onClose?.()}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Spreadsheet Editor Table */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">Order Lines ({rows.length})</span>
              <button
                type="button"
                onClick={handleOpenAdd}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#00694C] hover:bg-[#085041] text-white text-xs font-semibold cursor-pointer"
              >
                <Plus size={13} /> Add Product
              </button>
            </div>

            {showAdd && (
              <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2">
                <div className="relative max-w-md">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search product to add..."
                    autoFocus
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-[#00694C]"
                  />
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 bg-white border border-slate-200 rounded">
                  {loadingCatalog ? (
                    <div className="py-4 text-center text-xs text-slate-400">Loading products...</div>
                  ) : filteredCatalog.length > 0 ? (
                    filteredCatalog.map((prod) => (
                      <div key={prod.id} className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50">
                        <div className="flex items-center gap-2 min-w-0">
                          <Package size={13} className="text-slate-400 shrink-0" />
                          <span className="font-medium text-slate-800 truncate">{prod.name}</span>
                          {prod.variant && <span className="text-[10px] text-slate-400">({prod.variant})</span>}
                        </div>
                        <button
                          type="button"
                          onClick={() => addProduct(prod)}
                          className="px-2 py-0.5 rounded bg-emerald-50 text-[#00694C] border border-emerald-200 hover:bg-emerald-100 font-semibold cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    ))
                  ) : (
                    <div className="py-4 text-center text-xs text-slate-400">No products found</div>
                  )}
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs min-w-[980px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                    <th className="px-3 py-2 text-left min-w-[170px]">Product</th>
                    <th className="px-2 py-2 text-left w-[125px]">Unit</th>
                    <th className="px-2 py-2 text-right w-[74px]">Qty</th>
                    <th className="px-2 py-2 text-right w-[82px]">Boxes</th>
                    <th className="px-2 py-2 text-right w-[94px]">Weight/Box</th>
                    <th className="px-2 py-2 text-right w-[100px]">Total Wt (kg)</th>
                    <th className="px-2 py-2 text-right w-[96px]">Sale Price (€)</th>
                    <th className="px-2 py-2 text-right w-[104px]">Total Price (€)</th>
                    <th className="px-2 py-2 text-left min-w-[130px]">Note</th>
                    <th className="px-2 py-2 text-center w-[42px]"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row) => {
                    const autoTotalPrice = computeRowTotalPrice(row);
                    const hasCustomTotal = row.line_total_override !== "";
                    return (
                      <tr key={row.rowKey} className="hover:bg-slate-50/60">
                        <td className="px-3 py-2 font-semibold text-slate-900">
                          <span className="truncate block max-w-[180px]" title={row.name}>{row.name}</span>
                        </td>
                        <td className="px-2 py-2">
                          <input
                            list={`unit-opts-${row.rowKey}`}
                            value={row.unit_name}
                            onChange={(e) => updateRow(row.rowKey, { unit_name: e.target.value })}
                            placeholder="CAJ, KG..."
                            className="w-full px-2 py-1 border border-slate-200 rounded bg-white text-xs font-medium uppercase focus:outline-none focus:border-[#00694C]"
                          />
                          <datalist id={`unit-opts-${row.rowKey}`}>
                            {displayUnits.map((u) => (
                              <option key={u.id} value={u.abbreviation || u.name}>{u.name}</option>
                            ))}
                          </datalist>
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={row.quantity}
                            onChange={(e) => updateRow(row.rowKey, { quantity: e.target.value })}
                            className="w-full px-2 py-1 border border-slate-200 rounded text-right tabular-nums font-semibold focus:outline-none focus:border-[#00694C]"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.box_count}
                            onChange={(e) => updateRow(row.rowKey, { box_count: e.target.value })}
                            placeholder="0"
                            className="w-full px-2 py-1 border border-slate-200 rounded text-right tabular-nums focus:outline-none focus:border-[#00694C]"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min="0"
                            step="0.001"
                            value={row.weight}
                            onChange={(e) => updateRow(row.rowKey, { weight: e.target.value })}
                            placeholder="0.000"
                            className="w-full px-2 py-1 border border-slate-200 rounded text-right tabular-nums focus:outline-none focus:border-[#00694C]"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min="0"
                            step="0.001"
                            value={row.total_weight}
                            onChange={(e) => updateRow(row.rowKey, { total_weight: e.target.value, total_weight_manual: true })}
                            placeholder="auto"
                            className="w-full px-2 py-1 border border-slate-200 rounded text-right tabular-nums bg-slate-50/70 focus:bg-white focus:outline-none focus:border-[#00694C]"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.unit_price}
                            onChange={(e) => updateRow(row.rowKey, { unit_price: e.target.value })}
                            className="w-full px-2 py-1 border border-slate-200 rounded text-right tabular-nums font-medium focus:outline-none focus:border-[#00694C]"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={hasCustomTotal ? row.line_total_override : ""}
                            onChange={(e) => updateRow(row.rowKey, { line_total_override: e.target.value })}
                            placeholder={autoTotalPrice.toFixed(2)}
                            title="Leave empty to auto-calculate Qty × Sale Price"
                            className={`w-full px-2 py-1 border rounded text-right tabular-nums font-bold focus:outline-none focus:border-[#00694C] ${
                              hasCustomTotal
                                ? "border-amber-300 bg-amber-50/60 text-amber-900"
                                : "border-slate-200 bg-slate-50/70 text-slate-900"
                            }`}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            value={row.fulfillment_notes}
                            onChange={(e) => updateRow(row.rowKey, { fulfillment_notes: e.target.value })}
                            placeholder="Optional note"
                            className="w-full px-2 py-1 border border-slate-200 rounded text-xs focus:outline-none focus:border-[#00694C]"
                          />
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeRow(row.rowKey)}
                            className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50 cursor-pointer"
                            title="Remove row"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Audit Reason */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Reason / Audit Note <span className="text-slate-400 font-normal">(recommended — stored in Audit Log)</span>
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Adjusted actual box weight after weighing at warehouse, updated wholesale sale price..."
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#00694C] focus:border-[#00694C]"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
            <span className="inline-flex items-center gap-1 text-slate-600">
              <Scale size={13} className="text-slate-400" />
              Boxes: <strong className="text-slate-900">{summary.totalBoxes}</strong>
            </span>
            <span className="text-slate-600">
              Total Weight: <strong className="text-slate-900">{summary.totalWeight} kg</strong>
            </span>
            <span className="text-slate-400">|</span>
            <span className="text-slate-500">
              Prev: <strong>€{fmtMoney(summary.oldTotal)}</strong>
            </span>
            <span className="text-sm font-bold text-slate-900">
              New Total: <span className="text-[#00694C]">€{fmtMoney(summary.newTotal)}</span>
            </span>
            {summary.diff !== 0 && (
              <span className={`px-1.5 py-0.5 rounded text-[10.5px] font-bold border ${
                summary.diff > 0
                  ? "bg-amber-50 text-amber-700 border-amber-200"
                  : "bg-emerald-50 text-emerald-700 border-emerald-200"
              }`}>
                {summary.diff > 0 ? `+€${fmtMoney(summary.diff)}` : `-€${fmtMoney(Math.abs(summary.diff))}`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || rows.length === 0}
              onClick={handleSave}
              className="px-4 py-2 rounded-lg bg-[#00694C] hover:bg-[#085041] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {saving && <Loader2 size={13} className="animate-spin" />}
              {saving ? "Saving..." : "Save & Record Audit"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
