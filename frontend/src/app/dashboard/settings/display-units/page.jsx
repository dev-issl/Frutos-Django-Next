"use client";

import { useState, useMemo } from "react";
import { Plus, Pencil, Trash2, Search, CornerDownRight, Layers, Globe, Loader2 } from "lucide-react";
import useSWR from "swr";
import Container from "@/app/dashboard/_components/Container";
import Modal from "@/app/dashboard/_components/Modal";
import ConfirmDialog from "@/app/dashboard/_components/ConfirmDialog";
import { useToastContext } from "@/app/dashboard/_components/Toaster";
import { displayUnitsService } from "@/app/dashboard/_lib/services";

const inp =
  "w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00694C]/15 focus:border-[#00694C] transition-colors";
const lbl = "block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5";

const BASE_PRESETS = [
  { label: "Full (1×)", value: "1" },
  { label: "Half (0.5×)", value: "0.5" },
  { label: "Quarter (0.25×)", value: "0.25" },
  { label: "1/10 (0.1×)", value: "0.1" },
];

const SUB_PRESETS = [
  { label: "Half (0.5×)", value: "0.5" },
  { label: "Quarter (0.25×)", value: "0.25" },
  { label: "1/5 (0.2×)", value: "0.2" },
  { label: "1/10 (0.1×)", value: "0.1" },
];

function fmtFactor(val) {
  const n = Number(val ?? 1);
  if (!Number.isFinite(n)) return "1";
  return parseFloat(n.toFixed(4)).toString();
}

/* ─── Unit / Sub-Unit Form Modal Body ──────────────────────────────────── */
function DisplayUnitForm({
  mode = "base", // "base" | "sub" | "edit"
  initial = {},
  presetParent = null,
  baseUnits = [],
  onSubmit,
  onCancel,
  submitLabel = "Save",
}) {
  const initialParentId = presetParent
    ? String(presetParent.id)
    : initial.parent_unit
      ? String(initial.parent_unit)
      : "";
  const isSubMode = mode === "sub" || Boolean(presetParent);

  const [name, setName] = useState(initial.name || "");
  const [abbreviation, setAbbreviation] = useState(initial.abbreviation || "");
  const [parentUnit, setParentUnit] = useState(initialParentId);
  const [factor, setFactor] = useState(
    initial.factor !== undefined && initial.factor !== null
      ? fmtFactor(initial.factor)
      : isSubMode
        ? "0.5"
        : "1"
  );
  const [showParentPicker, setShowParentPicker] = useState(mode === "edit");
  const [submitting, setSubmitting] = useState(false);

  const parentOptions = baseUnits.filter((u) => String(u.id) !== String(initial.id || ""));
  const selectedParentObj = parentOptions.find((u) => String(u.id) === String(parentUnit));
  const numericFactor = Number(factor);
  const validFactor = Number.isFinite(numericFactor) && numericFactor > 0;
  const presets = isSubMode || Boolean(parentUnit) ? SUB_PRESETS : BASE_PRESETS;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !validFactor) return;
    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        abbreviation: abbreviation.trim(),
        parent_unit: parentUnit ? Number(parentUnit) : null,
        factor: numericFactor.toFixed(4),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Parent Unit Context Banner when adding a Sub-Unit */}
      {isSubMode && selectedParentObj && !showParentPicker && (
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs">
          <div className="flex items-center gap-2 text-emerald-900">
            <CornerDownRight className="w-4 h-4 text-[#00694C] shrink-0" />
            <span>
              Sub-unit under{" "}
              <strong>
                {selectedParentObj.name}
                {selectedParentObj.abbreviation ? ` (${selectedParentObj.abbreviation})` : ""}
              </strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowParentPicker(true)}
            className="text-[11px] font-semibold text-[#00694C] hover:underline cursor-pointer shrink-0"
          >
            Change
          </button>
        </div>
      )}

      <div>
        <label className={lbl}>{isSubMode || parentUnit ? "Sub-Unit Name *" : "Unit Name *"}</label>
        <input
          required
          className={inp}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={isSubMode || parentUnit ? "e.g., MEDIO CAJA (HALF BOX)" : "e.g., CAJA (BOX) or KILO"}
        />
      </div>

      <div>
        <label className={lbl}>Abbreviation / Short Code</label>
        <input
          className={inp}
          value={abbreviation}
          onChange={(e) => setAbbreviation(e.target.value)}
          placeholder={isSubMode || parentUnit ? "e.g., MED" : "e.g., CAJ or KG"}
        />
      </div>

      {(showParentPicker || (mode === "base" && parentUnit)) && (
        <div className="pt-2 border-t border-slate-100">
          <label className={lbl}>Parent / Base Unit (Optional)</label>
          <select
            className={inp}
            value={parentUnit}
            onChange={(e) => setParentUnit(e.target.value)}
          >
            <option value="">None (Main Base Unit or Global Sub-Unit)</option>
            {parentOptions.map((u) => (
              <option key={u.id} value={String(u.id)}>
                {u.name}
                {u.abbreviation ? ` (${u.abbreviation})` : ""}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 mt-1">
            Leave empty for a main unit (like <strong>CAJA</strong> / <strong>KG</strong>) or a global sub-unit (multiplier ≠ 1).
          </p>
        </div>
      )}

      <div className="pt-2 border-t border-slate-100 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Price &amp; Qty Multiplier *
          </label>
          <div className="flex flex-wrap gap-1">
            {presets.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => setFactor(p.value)}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded border cursor-pointer transition-colors ${
                  fmtFactor(factor) === p.value
                    ? "bg-[#00694C] text-white border-[#00694C]"
                    : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <input
          required
          type="number"
          step="0.0001"
          min="0.0001"
          className={`${inp} tabular-nums`}
          value={factor}
          onChange={(e) => setFactor(e.target.value)}
          placeholder="e.g., 0.5 for half"
        />

        {validFactor && (
          <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
            <span className="font-semibold text-slate-900">Auto-calculation preview:</span>{" "}
            If 1 {selectedParentObj ? (selectedParentObj.abbreviation || selectedParentObj.name) : "base unit"} ={" "}
            <strong>€20.00</strong>, ordering{" "}
            <strong>1 × {abbreviation.trim() || name.trim() || "unit"}</strong> ={" "}
            <strong className="text-[#00694C]">€{(20 * numericFactor).toFixed(2)}</strong> ({fmtFactor(numericFactor)}×) ·{" "}
            <strong>2 ×</strong> ={" "}
            <strong className="text-[#00694C]">€{(40 * numericFactor).toFixed(2)}</strong>.
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs sm:text-sm font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting || !name.trim() || !validFactor}
          className="px-4 py-2 text-xs sm:text-sm font-bold bg-[#00694C] text-white rounded-lg hover:bg-[#085041] disabled:opacity-50 cursor-pointer"
        >
          {submitting ? "Saving..." : submitLabel}
        </button>
      </div>
    </form>
  );
}

export default function DisplayUnitsPage() {
  const toast = useToastContext();
  const [search, setSearch] = useState("");
  const [createBaseOpen, setCreateBaseOpen] = useState(false);
  const [addSubParent, setAddSubParent] = useState(null);
  const [editItem, setEditItem] = useState(null);
  const [deleteItem, setDeleteItem] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data: unitsRaw, isLoading, mutate } = useSWR(
    "all-display-units-hierarchy",
    () => displayUnitsService.list({ page_size: 200 }),
    { revalidateOnFocus: false }
  );

  const allUnits = useMemo(
    () => (Array.isArray(unitsRaw) ? unitsRaw : unitsRaw?.results || []),
    [unitsRaw]
  );

  // Organize into: Base Units (with nested subUnits[]) and Global Sub-Units (no parent, factor != 1)
  const { baseUnits, globalSubUnits, subCountTotal } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matchesQuery = (u) => {
      if (!q) return true;
      return (
        String(u.name || "").toLowerCase().includes(q) ||
        String(u.abbreviation || "").toLowerCase().includes(q)
      );
    };

    const childMap = new Map();
    const globals = [];
    const bases = [];

    allUnits.forEach((u) => {
      const f = Number(u.factor ?? 1);
      if (u.parent_unit) {
        const pid = String(u.parent_unit);
        if (!childMap.has(pid)) childMap.set(pid, []);
        childMap.get(pid).push(u);
      } else if (f !== 1) {
        globals.push(u);
      } else {
        bases.push(u);
      }
    });

    const enrichedBases = bases
      .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")))
      .map((base) => {
        const children = (childMap.get(String(base.id)) || []).sort(
          (a, b) => Number(b.factor ?? 1) - Number(a.factor ?? 1)
        );
        const baseMatches = matchesQuery(base);
        const matchingChildren = children.filter(matchesQuery);
        return {
          ...base,
          subUnits: baseMatches ? children : matchingChildren,
          totalSubCount: children.length,
          visible: !q || baseMatches || matchingChildren.length > 0,
        };
      })
      .filter((b) => b.visible);

    const filteredGlobals = globals
      .filter(matchesQuery)
      .sort((a, b) => Number(b.factor ?? 1) - Number(a.factor ?? 1));

    const totalSubs = allUnits.filter((u) => Boolean(u.parent_unit) || Number(u.factor ?? 1) !== 1).length;

    return {
      baseUnits: enrichedBases,
      globalSubUnits: filteredGlobals,
      subCountTotal: totalSubs,
    };
  }, [allUnits, search]);

  const rawBaseUnits = useMemo(
    () => allUnits.filter((u) => !u.parent_unit && Number(u.factor ?? 1) === 1),
    [allUnits]
  );

  const handleCreate = async (payload) => {
    try {
      await displayUnitsService.create(payload);
      toast.success(payload.parent_unit ? "Sub-unit added successfully!" : "Unit added successfully!");
      await mutate();
      setCreateBaseOpen(false);
      setAddSubParent(null);
    } catch (err) {
      toast.error(err?.data?.detail || err?.message || "Failed to create unit");
    }
  };

  const handleUpdate = async (payload) => {
    if (!editItem) return;
    try {
      await displayUnitsService.update(editItem.id, payload);
      toast.success("Unit updated successfully!");
      await mutate();
      setEditItem(null);
    } catch (err) {
      toast.error(err?.data?.detail || err?.message || "Failed to update unit");
    }
  };

  const handleDelete = async () => {
    if (!deleteItem) return;
    setDeleting(true);
    try {
      await displayUnitsService.remove(deleteItem.id);
      toast.success("Unit deleted successfully!");
      await mutate();
      setDeleteItem(null);
    } catch (err) {
      toast.error(err?.data?.detail || err?.message || "Failed to delete unit");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Container
      title="Display Units"
      description="Create base units (e.g., BOX, KG) and add sub-units underneath them (e.g., Half 0.5×, Quarter 0.25×) for exact order pricing."
      actions={
        <button
          type="button"
          onClick={() => setCreateBaseOpen(true)}
          className="inline-flex items-center gap-2 bg-[#00694C] text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#085041] transition-colors cursor-pointer shadow-xs"
        >
          <Plus className="w-4 h-4" /> Add Unit
        </button>
      }
    >
      {/* Top Search & Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search units or sub-units..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:border-[#00694C] focus:ring-2 focus:ring-[#00694C]/15 transition-all"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 font-semibold text-slate-700 tabular-nums">
            <Layers className="w-3.5 h-3.5 text-slate-500" />
            {rawBaseUnits.length} Base Units
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 font-semibold text-[#00694C] tabular-nums">
            <CornerDownRight className="w-3.5 h-3.5" />
            {subCountTotal} Sub-Units
          </span>
        </div>
      </div>

      {/* Hierarchical Base Units -> Nested Sub-Units */}
      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-xl py-16 flex flex-col items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-[#00694C]" />
          <span className="text-xs font-medium">Loading display units…</span>
        </div>
      ) : baseUnits.length === 0 && globalSubUnits.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl py-14 px-4 text-center">
          <p className="text-sm font-semibold text-slate-700">No display units found</p>
          <p className="text-xs text-slate-500 mt-1">
            {search ? "Try clearing your search filter." : "Click \"+ Add Unit\" to create your first base unit (e.g., BOX or KG)."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {baseUnits.map((base) => (
            <div
              key={base.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              {/* Base Unit Header Row */}
              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-sm font-bold text-slate-900">{base.name}</span>
                  {base.abbreviation && (
                    <span className="px-2 py-0.5 rounded text-xs font-mono font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                      {base.abbreviation}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-slate-100 text-slate-500">
                    Base · 1×
                  </span>
                  {base.totalSubCount > 0 && (
                    <span className="text-[11px] font-medium text-[#00694C] tabular-nums">
                      ({base.totalSubCount} sub-unit{base.totalSubCount !== 1 ? "s" : ""})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAddSubParent(base)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-50 text-[#00694C] border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Sub-Unit
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditItem(base)}
                    className="inline-flex items-center justify-center p-1.5 rounded-lg text-blue-700 bg-blue-50 border border-blue-200/80 hover:bg-blue-100 transition-colors cursor-pointer"
                    title="Edit Unit"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteItem(base)}
                    className="inline-flex items-center justify-center p-1.5 rounded-lg text-rose-700 bg-rose-50 border border-rose-200/80 hover:bg-rose-100 transition-colors cursor-pointer"
                    title="Delete Unit"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Nested Sub-Units Under This Base Unit */}
              <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5">
                {base.subUnits.length === 0 ? (
                  <p className="text-[11px] text-slate-400 pl-1">
                    No sub-units under {base.abbreviation || base.name} yet — click{" "}
                    <strong className="text-slate-600">+ Add Sub-Unit</strong> to add e.g. Half (0.5×) or Quarter (0.25×).
                  </p>
                ) : (
                  <div className="space-y-1.5 pl-2 sm:pl-4 border-l-2 border-[#00694C]/30">
                    {base.subUnits.map((sub) => {
                      const f = Number(sub.factor ?? 1);
                      const isRatioUnset = f === 1;
                      return (
                        <div
                          key={sub.id}
                          className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200/90 rounded-lg px-3 py-2"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <CornerDownRight className="w-3.5 h-3.5 text-[#00694C] shrink-0" />
                            <span className="text-xs sm:text-sm font-semibold text-slate-800">{sub.name}</span>
                            {sub.abbreviation && (
                              <span className="px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                {sub.abbreviation}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-bold tabular-nums border ${
                                isRatioUnset
                                  ? "bg-amber-50 text-amber-800 border-amber-300"
                                  : "bg-emerald-50 text-[#00694C] border-emerald-200"
                              }`}
                            >
                              {fmtFactor(f)}×
                            </span>
                            {isRatioUnset ? (
                              <span className="text-[11px] font-medium text-amber-700">
                                Set multiplier (e.g. 0.5)
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-500 tabular-nums hidden md:inline">
                                €20.00 → €{(20 * f).toFixed(2)}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setEditItem(sub)}
                              className="inline-flex items-center justify-center p-1.5 rounded-md text-blue-700 bg-blue-50 border border-blue-200/80 hover:bg-blue-100 transition-colors cursor-pointer"
                              title="Edit Sub-Unit"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteItem(sub)}
                              className="inline-flex items-center justify-center p-1.5 rounded-md text-rose-700 bg-rose-50 border border-rose-200/80 hover:bg-rose-100 transition-colors cursor-pointer"
                              title="Delete Sub-Unit"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Global Sub-Units Section (no parent, factor != 1) */}
          {globalSubUnits.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="px-4 py-3 border-b border-slate-100 bg-slate-50 flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#00694C]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Global Sub-Units (Available on All Products)
                </h3>
              </div>
              <div className="divide-y divide-slate-100">
                {globalSubUnits.map((sub) => {
                  const f = Number(sub.factor ?? 1);
                  return (
                    <div key={sub.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-xs sm:text-sm font-semibold text-slate-800">{sub.name}</span>
                        {sub.abbreviation && (
                          <span className="px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                            {sub.abbreviation}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded text-[11px] font-bold tabular-nums bg-emerald-50 text-[#00694C] border border-emerald-200">
                          {fmtFactor(f)}×
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums hidden md:inline">
                          €20.00 → €{(20 * f).toFixed(2)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditItem(sub)}
                          className="inline-flex items-center justify-center p-1.5 rounded-md text-blue-700 bg-blue-50 border border-blue-200/80 hover:bg-blue-100 transition-colors cursor-pointer"
                          title="Edit Sub-Unit"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteItem(sub)}
                          className="inline-flex items-center justify-center p-1.5 rounded-md text-rose-700 bg-rose-50 border border-rose-200/80 hover:bg-rose-100 transition-colors cursor-pointer"
                          title="Delete Sub-Unit"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal: Add Base Unit */}
      <Modal open={createBaseOpen} onClose={() => setCreateBaseOpen(false)} title="Add Display Unit">
        <DisplayUnitForm
          mode="base"
          baseUnits={rawBaseUnits}
          onSubmit={handleCreate}
          onCancel={() => setCreateBaseOpen(false)}
          submitLabel="Create Unit"
        />
      </Modal>

      {/* Modal: Add Sub-Unit Under Specific Base Unit */}
      <Modal
        open={Boolean(addSubParent)}
        onClose={() => setAddSubParent(null)}
        title={`Add Sub-Unit · ${addSubParent?.abbreviation || addSubParent?.name || ""}`}
      >
        {addSubParent && (
          <DisplayUnitForm
            key={`sub-${addSubParent.id}`}
            mode="sub"
            presetParent={addSubParent}
            baseUnits={rawBaseUnits}
            onSubmit={handleCreate}
            onCancel={() => setAddSubParent(null)}
            submitLabel="Create Sub-Unit"
          />
        )}
      </Modal>

      {/* Modal: Edit Existing Unit / Sub-Unit */}
      <Modal
        open={Boolean(editItem)}
        onClose={() => setEditItem(null)}
        title={editItem?.parent_unit ? "Edit Sub-Unit" : "Edit Display Unit"}
      >
        {editItem && (
          <DisplayUnitForm
            key={`edit-${editItem.id}`}
            mode="edit"
            initial={editItem}
            baseUnits={rawBaseUnits}
            onSubmit={handleUpdate}
            onCancel={() => setEditItem(null)}
            submitLabel="Save Changes"
          />
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteItem)}
        title={deleteItem?.parent_unit ? "Delete Sub-Unit" : "Delete Unit"}
        message={
          deleteItem?.totalSubCount > 0
            ? `Delete "${deleteItem?.name}"? Its linked sub-units will be unlinked safely.`
            : `Are you sure you want to delete "${deleteItem?.name}"? This action cannot be undone.`
        }
        confirmLabel={deleting ? "Deleting..." : "Delete"}
        destructive={true}
        onConfirm={handleDelete}
        onClose={() => !deleting && setDeleteItem(null)}
      />
    </Container>
  );
}
