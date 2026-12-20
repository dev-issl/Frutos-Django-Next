"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import { ArrowLeft, Loader2, AlertCircle } from "lucide-react";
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

export default function EditProductPage() {
  const params = useParams();
  const router = useRouter();
  const toast = useToastContext();
  const { mutate } = useSWRConfig();

  const rawSlug = params?.slug;
  const slug = rawSlug ? decodeURIComponent(String(rawSlug)) : "";

  const { data: product, error, isLoading } = useSWR(
    slug ? ["product-detail", slug] : null,
    () => productsService.get(slug),
    { revalidateOnFocus: false }
  );

  const { data: brandsRaw } = useSWR("ref-brands", () => brandsService.list({ page_size: 200 }));
  const { data: colorsRaw } = useSWR("ref-colors", () => colorsService.list({ page_size: 200 }));
  const { data: sizesRaw } = useSWR("ref-sizes", () => sizesService.list({ page_size: 200 }));
  const { data: categoriesRaw } = useSWR("ref-categories", () => categoriesService.list({ page_size: 200 }));
  const { data: subcatsRaw } = useSWR("ref-subcats", () => subcategoriesService.list({ page_size: 200 }));
  const { data: storesRaw } = useSWR("ref-stores", () => storesService.list());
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

  const handleUpdate = async (payload) => {
    try {
      const result = await productsService.update(product?.slug || slug, payload);
      await mutate((key) => Array.isArray(key) && key[0] === productsService._basePath);
      await mutate(["product-detail", slug], result, false);
      if (result?.slug && result.slug !== slug) {
        await mutate(["product-detail", result.slug], result, false);
      }
      toast.success("Updated successfully");
      router.push("/dashboard/products");
      return result;
    } catch (err) {
      toast.error(err?.message || "Operation failed");
      throw err;
    }
  };

  return (
    <Container
      title={product?.name ? `Edit Product: ${product.name}` : "Edit Product"}
      description="Update product details, pricing, stock, media, and specifications"
      actions={
        <Link
          href="/dashboard/products"
          className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-sm transition-colors no-underline whitespace-nowrap"
        >
          <ArrowLeft size={14} /> Back to Products
        </Link>
      }
    >
      <div className="w-full min-w-0 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-6">
        {isLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-[#00694C]" />
            <span className="text-xs font-medium">Loading product details...</span>
          </div>
        ) : error || !product ? (
          <div className="py-12 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-red-500 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">
              {error?.message || "Product not found"}
            </p>
            <Link
              href="/dashboard/products"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00694C] text-white text-xs font-bold hover:bg-[#085041] no-underline"
            >
              <ArrowLeft size={14} /> Return to Products
            </Link>
          </div>
        ) : (
          <ProductForm
            key={product.id || product.slug}
            initialValues={product}
            onSubmit={handleUpdate}
            submitLabel="Save Changes"
            {...formProps}
          />
        )}
      </div>
    </Container>
  );
}
