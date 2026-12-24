


// Force cache invalidation
"use client";

import { useState, useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  Plus, Eye, Pencil, Trash2, ExternalLink, RotateCcw,
  Image as ImageIcon, SlidersHorizontal, FileText, ArrowRight, BarChart3,
} from "lucide-react";
import Container from "@/app/dashboard/_components/Container";
import DataTable from "@/app/dashboard/_components/DataTable";
import SideDrawer from "@/app/dashboard/_components/SideDrawer";
import ConfirmDialog from "@/app/dashboard/_components/ConfirmDialog";
import { useModel } from "@/app/dashboard/_lib/useModel";
import SearchableSelect from "@/app/dashboard/_components/SearchableSelect";
import {
  productsService, categoriesService, storesService, siteSettingsService,
} from "@/app/dashboard/_lib/services";
import { useToastContext } from "@/app/dashboard/_components/Toaster";
import useSWR from "swr";
import api from "@/app/dashboard/_lib/api";
import CategoryFilter from "@/app/dashboard/_components/CategoryFilter";
import ClassFilter from "@/app/dashboard/_components/ClassFilter";

const PAGE_SIZE = 20;

import ProductView from "@/app/dashboard/_components/ProductView";
import ProductDetailDefaultsModal from "@/app/dashboard/_components/ProductDetailDefaultsModal";
import {
  PRODUCT_CREATE_DRAFT_KEY,
  subscribeProductDraft,
  getProductDraftRawSnapshot,
  parseProductDraftRaw,
  clearProductDraft,
} from "@/app/dashboard/_lib/productDraft";

// ── Main Page ──────────────────────────────────────────────────
export default function ProductsPage() {
  const toast = useToastContext();
  const { data, loading, totalCount, params, setParams, setSearch, setPage, mutate } = useModel(productsService, {
    defaultParams: { page: 1, page_size: PAGE_SIZE },
    onSuccess: (msg) => toast.success(msg),
    onError: (err) => toast.error(err?.message || "Operation failed"),
  });

  const [activeTab, setActiveTab] = useState("active"); // "active" | "trash"
  const [trashPage, setTrashPage] = useState(1);
  const [trashSearch, setTrashSearch] = useState("");
  const [permDeleteItem, setPermDeleteItem] = useState(null);
  const [emptyTrashOpen, setEmptyTrashOpen] = useState(false);

  const { data: trashCountRes, mutate: mutateTrashCount } = useSWR(
    "products-trash-count",
    () => api.get("/api/products/products/trash-count/"),
    { revalidateOnFocus: false }
  );
  const trashCount = trashCountRes?.count ?? 0;

  const { data: trashRaw, isLoading: trashLoading, mutate: mutateTrash } = useSWR(
    activeTab === "trash" ? ["products-trash", trashPage, trashSearch] : null,
    ([, p, q]) => api.get("/api/products/products/trash/", { page: p, page_size: PAGE_SIZE, ...(q ? { search: q } : {}) }),
    { revalidateOnFocus: false }
  );
  const trashItems = Array.isArray(trashRaw) ? trashRaw : (trashRaw?.results || []);
  const trashTotalCount = trashRaw?.count ?? trashItems.length;

  const { data: categoriesRaw } = useSWR("ref-categories", () => categoriesService.list({ page_size: 200 }));
  const { data: storesRaw } = useSWR("ref-stores", () => storesService.list());
  const { data: catalogSettingsRaw } = useSWR("site-settings-catalog", () => siteSettingsService.list({ group: "catalog" }));

  const categories = categoriesRaw?.results || (Array.isArray(categoriesRaw) ? categoriesRaw : []);
  const stores = storesRaw?.results || (Array.isArray(storesRaw) ? storesRaw : []);
  const catalogSettings = catalogSettingsRaw?.results || (Array.isArray(catalogSettingsRaw) ? catalogSettingsRaw : []);
  
  const productClassesStr = catalogSettings.find(s => s.key === 'product_classes')?.value || "";
  const productClasses = productClassesStr.split(',').map(s => s.trim()).filter(Boolean);

  const [viewItem, setViewItem] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deleteItem, setDeleteItem] = useState(null);
  const [defaultsOpen, setDefaultsOpen] = useState(false);

  const openProductDrawer = (row) => {
    setViewItem(row);
    setDrawerOpen(true);
  };

  const rawDraft = useSyncExternalStore(
    subscribeProductDraft,
    () => getProductDraftRawSnapshot(PRODUCT_CREATE_DRAFT_KEY),
    () => null
  );
  const draft = useMemo(() => parseProductDraftRaw(rawDraft), [rawDraft]);

  const draftCategoryName = draft?.form?.category
    ? categories.find((c) => String(c.id) === String(draft.form.category))?.name
    : null;
  const draftImagesCount =
    (draft?.mediaMeta?.hasThumbnail ? 1 : 0) +
    (draft?.mediaMeta?.additionalImagesCount || 0) +
    (draft?.mediaMeta?.hasPromoImage ? 1 : 0) +
    (draft?.mediaMeta?.hasFarmStoryImage ? 1 : 0);

  const handleDiscardDraft = async () => {
    await clearProductDraft(PRODUCT_CREATE_DRAFT_KEY);
    toast.success("Draft discarded");
  };

  const handleDelete = async () => {
    try {
      await api.delete(`/api/products/products/${encodeURIComponent(deleteItem.slug || deleteItem.id)}/`);
      toast.success(`"${deleteItem.name}" moved to trash`);
      setDeleteItem(null);
      await mutate();
      mutateTrashCount();
      if (activeTab === "trash") mutateTrash();
    } catch (err) {
      toast.error(err?.message || "Failed to move product to trash");
    }
  };

  const handleRestore = async (row) => {
    try {
      await api.post(`/api/products/products/${encodeURIComponent(row.slug || row.id)}/restore/`, {});
      toast.success(`"${row.name}" restored`);
      mutateTrash();
      mutateTrashCount();
      mutate();
    } catch (err) {
      toast.error(err?.message || "Restore failed");
    }
  };

  const handlePermanentDelete = async () => {
    if (!permDeleteItem) return;
    try {
      await api.delete(`/api/products/products/${encodeURIComponent(permDeleteItem.slug || permDeleteItem.id)}/permanent-delete/`);
      toast.success(`"${permDeleteItem.name}" permanently deleted`);
      setPermDeleteItem(null);
      mutateTrash();
      mutateTrashCount();
    } catch (err) {
      toast.error(err?.message || "Permanent delete failed");
    }
  };

  const handleEmptyTrash = async () => {
    try {
      const res = await api.post("/api/products/products/empty-trash/", {});
      toast.success(res?.detail || "Product trash emptied");
      setEmptyTrashOpen(false);
      setTrashPage(1);
      mutateTrash();
      mutateTrashCount();
    } catch (err) {
      toast.error(err?.message || "Failed to empty trash");
    }
  };

  const trashColumns = [
    {
      key: "thumbnail_url", label: "Photo", sortable: false, render: (v) => v ? (
        <div className="w-10 h-10 min-w-[40px] shrink-0">
          <img src={v} alt="" className="w-full h-full rounded-md object-cover border border-slate-200 opacity-75" />
        </div>
      ) : (
        <div className="w-10 h-10 min-w-[40px] shrink-0 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center">
          <ImageIcon className="w-4 h-4 text-slate-400" />
        </div>
      )
    },
    { key: "name", label: "Name", render: (v) => <span className="font-semibold text-slate-700">{v}</span> },
    { key: "category", label: "Category", render: (v) => v?.name || "—" },
    { key: "price", label: "Price", render: (v) => `€${Number(v || 0).toLocaleString()}` },
    { key: "deleted_at", label: "Deleted At", render: (v) => v ? new Date(v).toLocaleString() : "—" },
    { key: "deleted_by_name", label: "Deleted By", render: (v) => v || "—" },
  ];

  const columns = [
    {
      key: "thumbnail_url", label: "Photo", sortable: false, render: (v) => v ? (
        <div className="w-10 h-10 min-w-[40px] shrink-0">
          <img src={v} alt="" className="w-full h-full rounded-md object-cover border border-slate-200" />
        </div>
      ) : (
        <div className="w-10 h-10 min-w-[40px] shrink-0 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center">
          <ImageIcon className="w-4 h-4 text-slate-400" />
        </div>
      )
    },
    {
      key: "name",
      label: "Name",
      render: (v, row) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openProductDrawer(row);
          }}
          className="text-left inline-flex items-center gap-1.5 font-semibold text-slate-800 hover:text-[#00694C] hover:underline transition-colors cursor-pointer bg-transparent border-0 p-0"
        >
          <span>{v}</span>
          {row.variant && (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-500 uppercase no-underline">
              {row.variant}
            </span>
          )}
        </button>
      ),
    },
    { key: "price", label: "Price", render: (v) => `€${Number(v).toLocaleString()}` },
    { key: "discount_price", label: "Sale Price", render: (v) => v ? `€${Number(v).toLocaleString()}` : "—" },
    {
      key: "stock",
      label: "Stock",
      render: (v, row) => row.is_unlimited_stock ? (
        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full text-xs border border-emerald-200">
          ∞ Unlimited
        </span>
      ) : (
        <span>{v ?? 0}</span>
      )
    },
    { key: "stores", label: "Stores", render: (v) => Array.isArray(v) && v.length > 0 ? (stores.length > 0 && v.length === stores.length ? "All" : `${v.length} store${v.length > 1 ? 's' : ''}`) : "—" },
    { key: "category", label: "Category", render: (v) => v?.name || "—" },
    { key: "sub_category", label: "Sub Category", render: (v) => v?.name || "—" },
    { key: "is_active", label: "Status", render: (v) => v ? "active" : "inactive", type: "status" },
  ];

  return (
    <Container
      title="Products"
      description="Manage your product catalog"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard/stock-management"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-sm transition-colors no-underline"
          >
            <BarChart3 size={14} className="text-[#00694C]" /> Stock Management
          </Link>
          <button
            style={{ cursor: 'pointer' }}
            onClick={() => setDefaultsOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-sm transition-colors"
          >
            <SlidersHorizontal size={14} className="text-[#00694C]" /> Details Page Defaults
          </button>
          <Link href="/dashboard/products/create" className="db-btn-primary no-underline">
            <Plus size={15} /> Add Product
          </Link>
        </div>
      }
    >
      {draft && (
        <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3.5 shadow-sm">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <FileText size={17} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-amber-200/90 text-amber-900 text-[10px] font-extrabold uppercase tracking-wider">
                  Draft
                </span>
                <span className="text-sm font-bold text-slate-900 truncate">
                  {draft.form?.name?.trim() || "Untitled Product"}
                </span>
              </div>
              <p className="text-xs text-amber-900/80 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {draft.updatedAt && (
                  <span>
                    Saved {new Date(draft.updatedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                  </span>
                )}
                {draft.form?.price !== "" && draft.form?.price !== undefined && (
                  <span>· €{Number(draft.form.price).toLocaleString()}</span>
                )}
                {draftCategoryName && <span>· {draftCategoryName}</span>}
                {draft.variants?.length > 0 && (
                  <span>· {draft.variants.length} variant{draft.variants.length > 1 ? "s" : ""}</span>
                )}
                {draftImagesCount > 0 && (
                  <span>· {draftImagesCount} image{draftImagesCount > 1 ? "s" : ""}</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
            <Link
              href="/dashboard/products/create"
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00694C] hover:bg-[#085041] text-white text-xs font-bold shadow-sm transition-colors no-underline whitespace-nowrap"
            >
              Continue Draft <ArrowRight size={13} />
            </Link>
            <button
              type="button"
              onClick={handleDiscardDraft}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 bg-white hover:bg-red-50 hover:border-red-200 text-slate-700 hover:text-red-600 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              title="Discard draft"
            >
              <Trash2 size={13} /> Discard
            </button>
          </div>
        </div>
      )}

      {/* Active / Trash Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 border-b border-slate-200 pb-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/70">
          <button
            type="button"
            onClick={() => setActiveTab("active")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "active"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Active Products
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab("trash"); setTrashPage(1); }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "trash"
                ? "bg-white text-red-600 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Trash2 size={13} />
            Trash
            {trashCount > 0 && (
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                activeTab === "trash" ? "bg-red-100 text-red-700" : "bg-slate-200 text-slate-700"
              }`}>
                {trashCount}
              </span>
            )}
          </button>
        </div>

        {activeTab === "trash" && trashTotalCount > 0 && (
          <button
            type="button"
            onClick={() => setEmptyTrashOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-red-50 border border-red-200 text-red-600 hover:bg-red-100 text-xs font-bold transition-colors cursor-pointer"
          >
            <Trash2 size={13} /> Empty Trash ({trashTotalCount})
          </button>
        )}
      </div>

      {activeTab === "trash" ? (
        <DataTable
          columns={trashColumns}
          data={trashItems}
          serverSide
          totalItems={trashTotalCount}
          currentPage={trashPage}
          pageSize={PAGE_SIZE}
          onSearch={(q) => { setTrashSearch(q); setTrashPage(1); }}
          onPageChange={setTrashPage}
          loading={trashLoading}
          searchable
          actions={(row) => (
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); handleRestore(row); }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#00694C] border border-emerald-200 text-[11px] font-semibold cursor-pointer transition-colors"
                title="Restore Product"
              >
                <RotateCcw size={12} /> Restore
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setPermDeleteItem(row); }}
                className="db-icon-btn danger"
                title="Delete Permanently"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        />
      ) : (
      <DataTable
        columns={columns} data={data} serverSide
        totalItems={totalCount} currentPage={params.page || 1} pageSize={PAGE_SIZE}
        onSearch={setSearch} onPageChange={p => setPage(p)}
        loading={loading} searchable
        onRowClick={(row) => openProductDrawer(row)}
        extraFilters={
          <div className="flex flex-wrap gap-2 items-center w-full sm:w-auto">
            <CategoryFilter 
              categories={categories}
              selectedCategory={params.category}
              selectedSubCategory={params.subcategory}
              onChange={(cat, sub) => {
                setParams(p => {
                  const next = { ...p, page: 1 };
                  if (cat) next.category = cat; else delete next.category;
                  if (sub) next.subcategory = sub; else delete next.subcategory;
                  return next;
                });
              }}
            />
            <ClassFilter
              classes={productClasses}
              selectedClass={params.variant}
              onChange={(variant) => {
                setParams(p => {
                  const next = { ...p, page: 1 };
                  if (variant) next.variant = variant; else delete next.variant;
                  return next;
                });
              }}
            />
          </div>
        }
        actions={(row) => (
          <div className="flex items-center justify-end gap-1">
            <button style={{ cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); openProductDrawer(row); }}
              className="db-icon-btn" title="View Product Details">
              <Eye className="w-3.5 h-3.5" />
            </button>
            <Link
              href={`/dashboard/products/${encodeURIComponent(row.slug || row.id)}/edit`}
              onClick={(e) => e.stopPropagation()}
              className="db-icon-btn"
            >
              <Pencil className="w-3.5 h-3.5" />
            </Link>
            <button style={{ cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); setDeleteItem(row); }}
              className="db-icon-btn danger" title="Move to Trash">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      />
      )}

      <SideDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={viewItem?.name || "Product Details"}
        subtitle={viewItem ? `${viewItem.category?.name || "Uncategorized"}${viewItem.slug ? ` · ${viewItem.slug}` : ""}` : ""}
        headerActions={
          viewItem ? (
            <Link
              href={`/dashboard/products/${encodeURIComponent(viewItem.slug || viewItem.id)}/edit`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00694C] hover:bg-[#085041] text-white text-xs font-bold shadow-sm transition-colors no-underline whitespace-nowrap"
            >
              <Pencil size={13} />
              <span className="hidden sm:inline">Edit Product</span>
            </Link>
          ) : null
        }
        footer={
          viewItem ? (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
              <Link
                href={`/products/${encodeURIComponent(viewItem.slug || viewItem.id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors no-underline"
              >
                <ExternalLink size={13} className="text-[#00694C]" /> View on Storefront
              </Link>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="flex-1 sm:flex-none px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Close
                </button>
                <Link
                  href={`/dashboard/products/${encodeURIComponent(viewItem.slug || viewItem.id)}/edit`}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#00694C] hover:bg-[#085041] text-white text-xs font-bold shadow-sm transition-colors no-underline"
                >
                  <Pencil size={13} /> Edit Product
                </Link>
              </div>
            </div>
          ) : null
        }
      >
        {viewItem && <ProductView item={viewItem} stores={stores} />}
      </SideDrawer>

      <ConfirmDialog
        open={!!deleteItem} onClose={() => setDeleteItem(null)} onConfirm={handleDelete}
        title="Move Product to Trash"
        message={`Move "${deleteItem?.name}" to trash? You can restore it anytime from the Trash tab.`}
        confirmLabel="Move to Trash"
      />

      <ConfirmDialog
        open={!!permDeleteItem} onClose={() => setPermDeleteItem(null)} onConfirm={handlePermanentDelete}
        title="Delete Permanently"
        message={`Permanently delete "${permDeleteItem?.name}"? This cannot be undone and will remove it from the database.`}
        confirmLabel="Delete Permanently"
      />

      <ConfirmDialog
        open={emptyTrashOpen} onClose={() => setEmptyTrashOpen(false)} onConfirm={handleEmptyTrash}
        title="Empty Product Trash"
        message={`Permanently delete all ${trashTotalCount} product(s) in Trash? This action cannot be undone.`}
        confirmLabel="Empty Trash"
      />

      <ProductDetailDefaultsModal open={defaultsOpen} onClose={() => setDefaultsOpen(false)} />
    </Container>
  );
}
