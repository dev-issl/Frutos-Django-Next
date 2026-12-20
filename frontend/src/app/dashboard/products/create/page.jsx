"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import { ArrowLeft, Loader2, FileText, Trash2 } from "lucide-react";
import Container from "@/app/dashboard/_components/Container";
import ProductForm from "@/app/dashboard/_components/ProductForm";
import { useToastContext } from "@/app/dashboard/_components/Toaster";
import {
  productsService,
  brandsService,
  colorsService,
  sizesService,
  subcategoriesService,
  categoriesService,
  storesService,
  siteSettingsService,
  displayUnitsService,
} from "@/app/dashboard/_lib/services";
import {
  PRODUCT_CREATE_DRAFT_KEY,
  loadFullProductDraft,
  clearProductDraft,
} from "@/app/dashboard/_lib/productDraft";

function formatDraftTime(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export default function CreateProductPage() {
  const router = useRouter();
  const toast = useToastContext();
  const { mutate } = useSWRConfig();

  const [initialDraft, setInitialDraft] = useState(null);
  const [draftReady, setDraftReady] = useState(false);
  const [draftStatus, setDraftStatus] = useState({ hasDraft: false, savedAt: null });
  const [formSessionKey, setFormSessionKey] = useState(0);
  const skipDraftFlushRef = useRef(null);

  useEffect(() => {
    let active = true;
    loadFullProductDraft(PRODUCT_CREATE_DRAFT_KEY)
      .then((loaded) => {
        if (!active) return;
        if (loaded) {
          setInitialDraft(loaded);
          setDraftStatus({ hasDraft: true, savedAt: loaded.updatedAt || null });
        }
      })
      .finally(() => {
        if (active) setDraftReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const { data: brandsRaw } = useSWR("ref-brands", () => brandsService.list({ page_size: 200 }));
  const { data: colorsRaw } = useSWR("ref-colors", () => colorsService.list({ page_size: 200 }));
  const { data: sizesRaw } = useSWR("ref-sizes", () => sizesService.list({ page_size: 200 }));
  const { data: categoriesRaw } = useSWR("ref-categories", () => categoriesService.list({ page_size: 200 }));
  const { data: subcatsRaw } = useSWR("ref-subcats", () => subcategoriesService.list({ page_size: 200 }));
  const { data: storesRaw, isLoading: storesLoading } = useSWR("ref-stores", () => storesService.list());
  const { data: catalogSettingsRaw } = useSWR("site-settings-catalog", () => siteSettingsService.list({ group: "catalog" }));
  const { data: displayUnitsRaw } = useSWR("ref-display-units", () => displayUnitsService.list({ page_size: 200 }));

  const brands = brandsRaw?.results || (Array.isArray(brandsRaw) ? brandsRaw : []);
  const colors = colorsRaw?.results || (Array.isArray(colorsRaw) ? colorsRaw : []);
  const sizes = sizesRaw?.results || (Array.isArray(sizesRaw) ? sizesRaw : []);
  const categories = categoriesRaw?.results || (Array.isArray(categoriesRaw) ? categoriesRaw : []);
  const subcategories = subcatsRaw?.results || (Array.isArray(subcatsRaw) ? subcatsRaw : []);
  const stores = storesRaw?.results || (Array.isArray(storesRaw) ? storesRaw : []);
  const catalogSettings = catalogSettingsRaw?.results || (Array.isArray(catalogSettingsRaw) ? catalogSettingsRaw : []);
  const displayUnits = displayUnitsRaw?.results || (Array.isArray(displayUnitsRaw) ? displayUnitsRaw : []);

  const productClassesStr = catalogSettings.find((s) => s.key === "product_classes")?.value || "";
  const productClasses = productClassesStr.split(",").map((s) => s.trim()).filter(Boolean);

  const formProps = { categories, brands, colors, sizes, subcategories, stores, productClasses, displayUnits };

  const handleCreate = async (payload) => {
    try {
      const result = await productsService.create(payload);
      skipDraftFlushRef.current = formSessionKey;
      await clearProductDraft(PRODUCT_CREATE_DRAFT_KEY);
      setInitialDraft(null);
      setDraftStatus({ hasDraft: false, savedAt: null });
      await mutate((key) => Array.isArray(key) && key[0] === productsService._basePath);
      toast.success("Created successfully");
      router.push("/dashboard/products");
      return result;
    } catch (err) {
      toast.error(err?.message || "Operation failed");
      throw err;
    }
  };

  const handleSaveDraft = ({ saved, empty }) => {
    if (empty || !saved) {
      toast.error("Please enter at least one product detail to save a draft");
      return;
    }
    toast.success("Saved as draft");
    router.push("/dashboard/products");
  };

  const handleDiscardDraft = async () => {
    skipDraftFlushRef.current = formSessionKey;
    await clearProductDraft(PRODUCT_CREATE_DRAFT_KEY);
    setInitialDraft(null);
    setDraftStatus({ hasDraft: false, savedAt: null });
    setFormSessionKey((k) => k + 1);
    toast.success("Draft discarded");
  };

  const isLoadingForm = !draftReady || (storesLoading && storesRaw === undefined);

  return (
    <Container
      title="Add Product"
      description="Create a new product in your catalog"
      actions={
        <Link
          href="/dashboard/products"
          className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-sm transition-colors no-underline whitespace-nowrap"
        >
          <ArrowLeft size={14} /> Back to Products
        </Link>
      }
    >
      {draftStatus.hasDraft && (
        <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 shadow-sm">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <FileText size={16} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-amber-950 flex flex-wrap items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-900 text-[10px] uppercase tracking-wider font-extrabold">
                  Draft Saved
                </span>
                {draftStatus.savedAt && (
                  <span className="text-amber-800/80 font-medium">
                    at {formatDraftTime(draftStatus.savedAt)}
                  </span>
                )}
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                Your unsaved changes are automatically kept as a draft until you publish or discard them.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDiscardDraft}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-red-50 hover:border-red-200 text-slate-700 hover:text-red-600 text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            <Trash2 size={13} /> Discard Draft
          </button>
        </div>
      )}

      <div className="w-full min-w-0 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-6">
        {isLoadingForm ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-[#00694C]" />
            <span className="text-xs font-medium">Loading product form...</span>
          </div>
        ) : (
          <ProductForm
            key={formSessionKey}
            onSubmit={handleCreate}
            submitLabel="Create Product"
            draftKey={PRODUCT_CREATE_DRAFT_KEY}
            initialDraft={initialDraft}
            draftSessionKey={formSessionKey}
            skipDraftFlushRef={skipDraftFlushRef}
            onDraftStatusChange={setDraftStatus}
            onSaveDraft={handleSaveDraft}
            {...formProps}
          />
        )}
      </div>
    </Container>
  );
}
