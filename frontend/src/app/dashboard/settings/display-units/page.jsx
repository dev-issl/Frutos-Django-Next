"use client";

import { useState, useMemo } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import useSWR from "swr";
import Container from "@/app/dashboard/_components/Container";
import DataTable from "@/app/dashboard/_components/DataTable";
import Modal from "@/app/dashboard/_components/Modal";
import ConfirmDialog from "@/app/dashboard/_components/ConfirmDialog";
import { useToastContext } from "@/app/dashboard/_components/Toaster";
import { useModel } from "@/app/dashboard/_lib/useModel";
import { displayUnitsService } from "@/app/dashboard/_lib/services";

const PAGE_SIZE = 20;

const inp = "w-full px-3 py-2 border border-gray-300 rounded-md text-sm bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#00694C] focus:border-[#00694C]";
const lbl = "block text-sm font-medium text-slate-700 mb-1";

const FACTOR_PRESETS = [
  { label: "Full (1×)", value: "1" },
  { label: "Half (0.5×)", value: "0.5" },
  { label: "Quarter (0.25×)", value: "0.25" },
  { label: "1/10 (0.1×)", value: "0.1" },
];

function fmtFactor(val) {
  const n = Number(val ?? 1);
  if (!Number.isFinite(n)) return "1";
  return parseFloat(n.toFixed(4)).toString();
}

/* ─── Display Unit Form ─────────────────────────────────────────────── */
function DisplayUnitForm({ initial = {}, allUnits = [], onSubmit, submitLabel = "Save" }) {
  const [name, setName] = useState(initial.name || "");
  const [abbreviation, setAbbreviation] = useState(initial.abbreviation || "");
  const [parentUnit, setParentUnit] = useState(initial.parent_unit ? String(initial.parent_unit) : "");
  const [factor, setFactor] = useState(initial.factor !== undefined && initial.factor !== null ? fmtFactor(initial.factor) : "1");
  const [submitting, setSubmitting] = useState(false);

  const parentOptions = allUnits.filter((u) => String(u.id) !== String(initial.id || ""));
  const numericFactor = Number(factor);
  const validFactor = Number.isFinite(numericFactor) && numericFactor > 0;
  const selectedParentObj = parentOptions.find((u) => String(u.id) === String(parentUnit));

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
      <div>
        <label className={lbl}>Unit Name *</label>
        <input required className={inp} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., MEDIO CAJA (HALF BOX)" />
      </div>

      <div>
        <label className={lbl}>Abbreviation (Optional)</label>
        <input className={inp} value={abbreviation} onChange={(e) => setAbbreviation(e.target.value)} placeholder="e.g., MED" />
      </div>

      <div className="pt-2 border-t border-slate-100 space-y-3">
        <div>
          <label className={lbl}>Base / Parent Unit (Optional)</label>
          <select
            className={inp}
            value={parentUnit}
            onChange={(e) => setParentUnit(e.target.value)}
          >
            <option value="">None (Base unit or global sub-unit)</option>
            {parentOptions.map((u) => (
              <option key={u.id} value={String(u.id)}>
                {u.name}{u.abbreviation ? ` (${u.abbreviation})` : ""}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 mt-1">
            Link e.g. <strong>MEDIO CAJA</strong> to <strong>CAJA (BOX)</strong> so wholesale users can order half boxes on any BOX product. Leave empty with multiplier ≠ 1 to allow this sub-unit on all wholesale products.
          </p>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="text-sm font-medium text-slate-700">Price &amp; Quantity Multiplier *</label>
            <div className="flex flex-wrap gap-1">
              {FACTOR_PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setFactor(p.value)}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded border cursor-pointer transition-colors ${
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
            className={inp}
            value={factor}
            onChange={(e) => setFactor(e.target.value)}
            placeholder="e.g., 0.5 for half"
          />
          {validFactor && (
            <div className="mt-2 px-3 py-2 rounded-md bg-emerald-50/70 border border-emerald-200/70 text-[11px] text-emerald-900">
              Preview: If a product&apos;s {selectedParentObj ? (selectedParentObj.abbreviation || selectedParentObj.name) : "base unit"} price is <strong>€20.00</strong>, ordering <strong>1 × {abbreviation.trim() || name.trim() || "unit"}</strong> calculates <strong>€{(20 * numericFactor).toFixed(2)}</strong> ({fmtFactor(numericFactor)}×).
            </div>
          )}
        </div>
      </div>

      <div className="flex justify-end pt-1">
        <button type="submit" disabled={submitting || !name.trim() || !validFactor} className="px-4 py-2 text-sm font-medium bg-[#00694C] text-white rounded-md hover:bg-[#085041] disabled:opacity-50 cursor-pointer">
          {submitting ? "Saving..." : submitLabel}
        </button>
      </div>
    </form>
  );
}

export default function DisplayUnitsPage() {
  const toast = useToastContext();
  const { data, loading, totalCount, params, setSearch, setPage, create, update, remove } = useModel(displayUnitsService, {
    defaultParams: { page: 1, page_size: PAGE_SIZE },
    onSuccess: (msg) => toast.success(msg),
    onError: (err) => toast.error(err?.message || "Operation failed"),
  });

  const { data: allUnitsRaw, mutate: refreshAllUnits } = useSWR(
    "all-display-units-lookup",
    () => displayUnitsService.list({ page_size: 200 }),
    { revalidateOnFocus: false }
  );
  const allUnits = useMemo(
    () => (Array.isArray(allUnitsRaw) ? allUnitsRaw : allUnitsRaw?.results || data || []),
    [allUnitsRaw, data]
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [deleteItem, setDeleteItem] = useState(null);

  const columns = [
    { key: "name", label: "Unit Name", render: (v) => <span className="font-medium text-slate-900">{v}</span> },
    { key: "abbreviation", label: "Abbreviation", render: (v) => v ? <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded text-xs border border-slate-200">{v}</span> : "—" },
    {
      key: "parent_unit",
      label: "Base / Parent Unit",
      render: (_, row) => {
        if (row.parent_unit_name) {
          return (
            <span className="text-xs text-slate-700 font-medium">
              {row.parent_unit_abbreviation || row.parent_unit_name}
            </span>
          );
        }
        const f = Number(row.factor ?? 1);
        if (f !== 1) {
          return <span className="text-xs text-[#00694C] font-medium">Global sub-unit</span>;
        }
        return <span className="text-xs text-slate-400">Base unit</span>;
      },
    },
    {
      key: "factor",
      label: "Multiplier",
      render: (v, row) => {
        const f = Number(v ?? 1);
        const isChildWithOne = Boolean(row.parent_unit) && f === 1;
        return (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`px-2 py-0.5 rounded text-xs font-semibold tabular-nums border ${
              isChildWithOne
                ? "bg-amber-50 text-amber-800 border-amber-300"
                : f !== 1
                  ? "bg-emerald-50 text-[#00694C] border-emerald-200"
                  : "bg-slate-50 text-slate-600 border-slate-200"
            }`}>
              {fmtFactor(f)}×
            </span>
            {isChildWithOne && (
              <span className="text-[10.5px] font-medium text-amber-700" title="Edit this unit and set multiplier (e.g. 0.5 for half, 0.25 for quarter, 0.1 for 100g)">
                Set ratio (e.g. 0.5)
              </span>
            )}
          </div>
        );
      },
    },
    { key: "created_at", label: "Created At", render: (v) => v ? new Date(v).toLocaleDateString() : "—" },
    {
      key: "actions", label: "Actions", sortable: false, align: "right", render: (_, row) => (
        <div className="flex items-center justify-end gap-2">
          <button onClick={() => setEditItem(row)} className="p-1.5 text-slate-400 hover:text-[#00694C] hover:bg-teal-50 rounded transition-colors cursor-pointer"><Pencil className="w-4 h-4" /></button>
          <button onClick={() => setDeleteItem(row)} className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer"><Trash2 className="w-4 h-4" /></button>
        </div>
      ),
    },
  ];

  return (
    <Container
      title="Display Units"
      description="Manage base measurement units and wholesale sub-units (e.g., Half Box = 0.5× Box)"
      actions={
        <button onClick={() => setCreateOpen(true)} className="flex items-center gap-2 bg-[#00694C] text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-[#085041] transition-colors cursor-pointer">
          <Plus className="w-4 h-4" /> Add Unit
        </button>
      }
    >
      <DataTable
        columns={columns}
        data={data}
        serverSide
        totalItems={totalCount}
        currentPage={params.page || 1}
        pageSize={PAGE_SIZE}
        onSearch={setSearch}
        onPageChange={setPage}
        loading={loading}
        searchable
      />

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Add Display Unit">
        <DisplayUnitForm
          allUnits={allUnits}
          onSubmit={async (p) => { await create(p); refreshAllUnits(); setCreateOpen(false); }}
          submitLabel="Create Unit"
        />
      </Modal>

      <Modal open={!!editItem} onClose={() => setEditItem(null)} title="Edit Display Unit">
        <DisplayUnitForm
          key={editItem?.id || "edit"}
          initial={editItem || {}}
          allUnits={allUnits}
          onSubmit={async (p) => { await update(editItem.id, p); refreshAllUnits(); setEditItem(null); }}
          submitLabel="Save Changes"
        />
      </Modal>

      <ConfirmDialog
        open={!!deleteItem}
        title="Delete Unit"
        message={`Are you sure you want to delete "${deleteItem?.name}"? This action cannot be undone.`}
        confirmLabel="Delete"
        destructive={true}
        onConfirm={async () => { await remove(deleteItem.id); refreshAllUnits(); setDeleteItem(null); }}
        onClose={() => setDeleteItem(null)}
      />
    </Container>
  );
}
