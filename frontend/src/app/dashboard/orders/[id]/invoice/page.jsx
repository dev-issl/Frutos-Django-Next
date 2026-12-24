"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Printer, Download, ArrowLeft, Loader2, FileText, Receipt, ChevronDown, Table, FileSpreadsheet, Pencil } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import { ordersService, siteSettingsService, productsService } from "@/app/dashboard/_lib/services";
import { fetchAdminProfile } from "@/app/dashboard/_lib/auth";
import api from "@/app/dashboard/_lib/api";
import {
  POSInvoice,
  A4Invoice,
  WholesaleInvoice,
  DEFAULT_INVOICE_LOGO,
  computeInvoiceTotals,
} from "../../_components/InvoiceLayouts";
import InvoiceEditorPanel, { buildInitialDraft, applyDraftToOrder } from "../../_components/InvoiceEditorPanel";

/* ─── Main Invoice Page ─── */

/* ─── Main Invoice Page ─── */
export default function InvoicePage() {
  const { id } = useParams();
  const { mutate: globalMutate } = useSWRConfig();
  // Read ?type=pos from URL after mount (avoids useSearchParams/Suspense requirement)
  const [invoiceType, setInvoiceType] = useState("a4");
  const [downloading, setDownloading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [showLivePreview, setShowLivePreview] = useState(true);
  const [draft, setDraft] = useState(null);
  const autoPrintedRef = useRef(false);
  const autoEditOpenedRef = useRef(false);

  const { data: meData } = useSWR("current-user-profile-invoice", fetchAdminProfile, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });
  const currentUser = meData?.user || meData || null;
  const currentRole = String(currentUser?.user_type || currentUser?.userType || "").toUpperCase();
  const isAdminUser = Boolean(currentUser?.is_superuser || currentRole === "ADMIN");
  const staffProfile = currentUser?.staff_profile || null;

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (!e.target.closest('#download-dropdown-container')) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const { data: settingsRaw } = useSWR(
    "site-settings-invoice",
    () => siteSettingsService.list({ page_size: 100 }),
    { revalidateOnFocus: false }
  );
  const settingsMap = {};
  (settingsRaw?.results || (Array.isArray(settingsRaw) ? settingsRaw : [])).forEach(s => { settingsMap[s.key] = s.value; });
  const storeName = settingsMap.store_name || "El-Arbol";
  const logoUrl = settingsMap.logo_url || DEFAULT_INVOICE_LOGO;
  const contactEmail = settingsMap.contact_email || "";
  const contactPhone = settingsMap.contact_phone || "";
  const contactAddress = settingsMap.contact_address || "";

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("type") === "pos") setInvoiceType("pos");
    }
  }, []);

  const { data: order, isLoading, error, mutate: mutateOrder } = useSWR(
    id ? ["order-invoice-detail", id] : null,
    () => ordersService.get(id),
    { revalidateOnFocus: false }
  );

  const markPrintedIfPending = useCallback(async () => {
    if (!id || !order) return;
    if (String(order.status || "").toUpperCase() !== "PENDING") return;
    try {
      const res = await api.post(`/api/orders/${encodeURIComponent(id)}/mark-printed/`, {});
      if (res?.order) {
        mutateOrder(res.order, false);
        globalMutate(["admin-orders-list"]);
      }
    } catch (err) {
      console.error("Failed to mark order as processing on print:", err);
    }
  }, [id, order, mutateOrder, globalMutate]);

  const handlePrint = useCallback(async () => {
    setPrinting(true);
    try {
      await markPrintedIfPending();
    } finally {
      setPrinting(false);
      window.print();
    }
  }, [markPrintedIfPending]);

  useEffect(() => {
    if (typeof window === "undefined" || !order || isLoading || autoPrintedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("autoprint") === "1") {
      autoPrintedRef.current = true;
      const timer = setTimeout(() => {
        handlePrint();
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [order, isLoading, handlePrint]);

  const canEditInvoice = Boolean(
    order && (
      isAdminUser ||
      (
        currentRole === "STAFF" &&
        String(order.status || "").toUpperCase() === "PENDING" &&
        (staffProfile?.can_update_orders || staffProfile?.can_edit_wholesale_order_details)
      )
    )
  );
  const canChangeStatus = Boolean(
    isAdminUser || (currentRole === "STAFF" && staffProfile?.can_change_order_status)
  );

  useEffect(() => {
    if (typeof window === "undefined" || !order || isLoading || autoEditOpenedRef.current || !canEditInvoice) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("edit") === "1") {
      autoEditOpenedRef.current = true;
      const timer = setTimeout(() => {
        setDraft(buildInitialDraft(order));
        setEditMode(true);
        setShowLivePreview(true);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [order, isLoading, canEditInvoice]);

  const isInternalWholesaleOrder = Boolean(
    order && (() => {
      const ut = String(order.user_type || order.wholesale_user_type || order.wholesale_user?.user_type || "").toUpperCase();
      if (ut === "RESTAURANT" || ut === "EXTERNAL_WHOLESALE" || ut.includes("RESTAURANT") || ut.includes("EXTERNAL")) {
        return false;
      }
      if (ut === "WHOLESALER" || ut === "INTERNAL_WHOLESALE" || ut === "WHOLESALE" || ut.includes("INTERNAL")) {
        return true;
      }
      if (order.is_wholesale_order || order.wholesale_user_id) {
        const ct = String(order.customer_type || order.shop_type || "").toUpperCase();
        if (ct.includes("RESTAURANT") || ct.includes("EXTERNAL")) return false;
        return true;
      }
      return false;
    })()
  );

  const { data: productsRaw } = useSWR(
    isInternalWholesaleOrder ? "all-products-invoice" : null,
    () => productsService.list({ page_size: 1000 }),
    { revalidateOnFocus: false }
  );
  const allProducts = productsRaw?.results || [];

  const handleDownloadPDF = async () => {
    setDownloading(true);
    setDropdownOpen(false);
    try {
      const element = document.getElementById("invoice-print-area");
      if (!element) throw new Error("Invoice area not found");
      
      // Inject CSS to fix Tailwind V4 html2canvas lab color issue
      const style = document.createElement('style');
      style.innerHTML = `
        #invoice-print-area .text-slate-900 { color: #0f172a !important; }
        #invoice-print-area .text-slate-800 { color: #1e293b !important; }
        #invoice-print-area .text-slate-700 { color: #334155 !important; }
        #invoice-print-area .text-slate-600 { color: #475569 !important; }
        #invoice-print-area .text-slate-500 { color: #64748b !important; }
        #invoice-print-area .text-slate-400 { color: #94a3b8 !important; }
        #invoice-print-area .text-slate-300 { color: #cbd5e1 !important; }
        #invoice-print-area .text-black { color: #000000 !important; }
        #invoice-print-area .text-white { color: #ffffff !important; }
        #invoice-print-area .bg-slate-800 { background-color: #1e293b !important; }
        #invoice-print-area .bg-slate-200 { background-color: #e2e8f0 !important; }
        #invoice-print-area .bg-slate-100 { background-color: #f1f5f9 !important; }
        #invoice-print-area .bg-slate-50 { background-color: #f8fafc !important; }
        #invoice-print-area .bg-white { background-color: #ffffff !important; }
        #invoice-print-area .bg-slate-200\\/50 { background-color: rgba(226, 232, 240, 0.5) !important; }
        #invoice-print-area .border-slate-800 { border-color: #1e293b !important; }
        #invoice-print-area .border-slate-400 { border-color: #94a3b8 !important; }
        #invoice-print-area .border-slate-300 { border-color: #cbd5e1 !important; }
        #invoice-print-area .border-slate-200 { border-color: #e2e8f0 !important; }
        #invoice-print-area .border-slate-100 { border-color: #f1f5f9 !important; }
        #invoice-print-area .border-gray-300 { border-color: #d1d5db !important; }
        #invoice-print-area .border-black { border-color: #000000 !important; }
      `;
      document.head.appendChild(style);

      const html2pdf = (await import("html2pdf.js")).default;
      const opt = {
        margin:       10,
        filename:     `invoice-${id}.pdf`,
        image:        { type: 'jpeg', quality: 1 },
        html2canvas:  { scale: 3, useCORS: true, logging: false },
        jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' }
      };

      if (invoiceType === "pos" && !isInternalWholesaleOrder) {
         opt.jsPDF = { unit: 'mm', format: [80, 297], orientation: 'portrait' };
         opt.margin = 2;
      }

      await html2pdf().set(opt).from(element).save();
      document.head.removeChild(style);

    } catch (err) {
      console.error("PDF generation failed:", err);
      // Fallback to browser print which handles Tailwind V4 properly
      window.print();
    } finally {
      setDownloading(false);
    }
  };

  const generateExportData = () => {
    let exportData = [];
    
    if (isInternalWholesaleOrder) {
        const getWholesaleType = (o) => {
          const ut = (o?.user_type || o?.wholesale_user_type || o?.wholesale_user?.user_type || "").toUpperCase();
          if (ut === "RESTAURANT" || ut === "EXTERNAL_WHOLESALE" || ut.includes("RESTAURANT") || ut.includes("EXTERNAL")) {
            return "EXTERNAL";
          }
          if (ut === "WHOLESALER" || ut === "INTERNAL_WHOLESALE" || ut === "WHOLESALE" || ut.includes("INTERNAL")) {
            return "INTERNAL";
          }
          if (o?.is_wholesale_order) {
            const ct = (o?.customer_type || o?.shop_type || "").toUpperCase();
            if (ct.includes("RESTAURANT") || ct.includes("EXTERNAL")) return "EXTERNAL";
            return "INTERNAL";
          }
          return "INTERNAL";
        };
        const isExternalWholesale = getWholesaleType(order) === "EXTERNAL";

        const orderedItemsMap = items.reduce((acc, item) => {
          if (item && item.product) {
            acc[item.product] = item;
            acc[String(item.product)] = item;
          }
          return acc;
        }, {});

        const formatClass = (val) => {
          if (!val) return "";
          return String(val)
            .replace(/^(class|clase)\s+/i, "")
            .replace(/^calidad\s+/i, "")
            .trim();
        };

        const cleanUnit = (unit) => {
          if (!unit) return "KG";
          return String(unit).replace(/^per\s+/i, "").trim().toUpperCase();
        };

        const getCategoryPriority = (name = "") => {
          const norm = String(name)
            .trim()
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "");
          if (
            norm.includes("frutas y verduras") ||
            norm.includes("frutas") ||
            norm.includes("verduras") ||
            norm.includes("fruta") ||
            norm.includes("verdura") ||
            norm.includes("fruit")
          ) {
            return 0;
          }
          return 1;
        };
        
        let targetList = allProducts;
        if (isExternalWholesale) {
          targetList = allProducts.filter(p => !!orderedItemsMap[p.id] || !!orderedItemsMap[String(p.id)]);
        }

        const sortedProducts = [...targetList].sort((a, b) => {
           const catA = String(a.category_name || a.category || "FRUTAS Y VERDURAS");
           const catB = String(b.category_name || b.category || "FRUTAS Y VERDURAS");
           
           const prioA = getCategoryPriority(catA);
           const prioB = getCategoryPriority(catB);
           if (prioA !== prioB) return prioA - prioB;
           if (catA.toLowerCase() !== catB.toLowerCase()) return catA.localeCompare(catB);
           
           const subA = String(a.subcategory_name || a.subcategory || "General");
           const subB = String(b.subcategory_name || b.subcategory || "General");
           if (subA.toLowerCase() !== subB.toLowerCase()) return subA.localeCompare(subB);
           
           return String(a.name || "").localeCompare(String(b.name || ""));
        });

        exportData = sortedProducts.map((p, index) => {
            const ordered = orderedItemsMap[p.id] || orderedItemsMap[String(p.id)];
            const classVal = formatClass(p.variant || (ordered && ordered.size_name) || p.quality);
            const unitVal = cleanUnit((ordered && (ordered.unit_name || ordered.size_name)) || p.wholesale_unit || p.unit || "KG");

            return {
                "#": index + 1,
                "Category": p.category_name || p.category || "FRUTAS Y VERDURAS",
                "Product Name": p.name || 'Unknown Product',
                "Class": classVal || "—",
                "Order Qty": ordered ? ordered.quantity : "",
                "Unit": ordered ? unitVal : "",
            };
        });
        
        const exportTotal = Math.round((Math.max(0, Number(total)) + Number.EPSILON) * 100) / 100;
        exportData.push({});
        exportData.push({ "Product Name": "Total Items", "Order Qty": items.length });
        exportData.push({ "Product Name": "Total", "Order Qty": `€${exportTotal.toFixed(2)}` });
        
    } else {
        exportData = items.map((item, index) => ({
            "#": index + 1,
            "Product Name": item.product_name || item.product || 'Unknown Product',
            "Size/Variant": item.size_name || item.size || "—",
            "Quantity": item.quantity,
            "Unit Price": Number(item.unit_price).toFixed(2),
            "Amount": (item.quantity * Number(item.unit_price)).toFixed(2)
        }));

        exportData.push({});
        exportData.push({ "Product Name": "Subtotal", "Amount": Number(subtotal).toFixed(2) });
        if (shipping > 0) {
            exportData.push({ "Product Name": "Shipping", "Amount": Number(shipping).toFixed(2) });
        }
        exportData.push({ "Product Name": "Total", "Amount": Number(total).toFixed(2) });
    }
    
    return exportData;
  };

  const handleDownloadExcel = async () => {
    setDownloading(true);
    setDropdownOpen(false);
    try {
      const XLSX = await import('xlsx');
      const excelData = generateExportData();
      const worksheet = XLSX.utils.json_to_sheet(excelData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Invoice");
      XLSX.writeFile(workbook, `invoice-${id}.xlsx`);
    } catch (err) {
      console.error("Excel generation failed:", err);
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadCSV = async () => {
    setDownloading(true);
    setDropdownOpen(false);
    try {
      const XLSX = await import('xlsx');
      const excelData = generateExportData();
      const worksheet = XLSX.utils.json_to_sheet(excelData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Invoice");
      XLSX.writeFile(workbook, `invoice-${id}.csv`);
    } catch (err) {
      console.error("CSV generation failed:", err);
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadHTML = async () => {
    setDownloading(true);
    setDropdownOpen(false);
    try {
      const res = await api.download(`/api/orders/invoice/${id}/?download=1`);
      if (!res.ok) throw new Error("Failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `invoice-${id}.html`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("HTML download failed:", err);
      window.print();
    } finally {
      setDownloading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="p-4 lg:p-6 flex items-center justify-center min-h-[50vh]">
        <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="p-4 lg:p-6">
        <Link href="/dashboard/orders" className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 mb-4">
          <ArrowLeft className="w-4 h-4" /> Back to Orders
        </Link>
        <div className="text-center py-12">
          <p className="text-slate-500">
            {error?.status === 404 ? `Order "${id}" not found.` : error?.message || "Failed to load order details."}
          </p>
          <Link href="/dashboard/orders" className="text-sm text-slate-600 underline mt-2 inline-block">Back to Orders</Link>
        </div>
      </div>
    );
  }

  const handleOpenEdit = () => {
    if (!order) return;
    setDraft(buildInitialDraft(order));
    setEditMode(true);
    setShowLivePreview(true);
  };

  const handleCancelEdit = () => {
    setEditMode(false);
    setDraft(null);
  };

  const handleSavedEdit = (updatedOrder) => {
    mutateOrder(updatedOrder, false);
    globalMutate(["admin-orders-list"]);
    setEditMode(false);
    setDraft(null);
  };

  const displayOrder = editMode && draft ? applyDraftToOrder(order, draft) : order;
  const { items, subtotal, total, shipping } = computeInvoiceTotals(displayOrder);

  return (
    <div className="p-3 sm:p-5 lg:p-6 w-full min-w-0">
      {/* Actions bar — responsive, never clips off right edge */}
      <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2.5 mb-4 print:hidden">
        <Link href="/dashboard/orders" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 no-underline">
          <ArrowLeft className="w-4 h-4" /> Back to Orders
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {/* Format Toggle - Hidden for Internal Wholesale */}
          {!isInternalWholesaleOrder && (
            <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
              <button
                onClick={() => setInvoiceType("a4")}
                className={`flex items-center gap-1 px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${invoiceType === "a4" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                <FileText className="w-3.5 h-3.5" /> A4
              </button>
              <button
                onClick={() => setInvoiceType("pos")}
                className={`flex items-center gap-1 px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${invoiceType === "pos" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                <Receipt className="w-3.5 h-3.5" /> POS
              </button>
            </div>
          )}
          {canEditInvoice && !editMode && (
            <button
              type="button"
              onClick={handleOpenEdit}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 transition-colors cursor-pointer shadow-xs"
            >
              <Pencil className="w-3.5 h-3.5 text-[#00694C]" /> Edit Invoice
            </button>
          )}
          <button
            onClick={handlePrint}
            disabled={printing}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg bg-[#00694C] hover:bg-[#085041] text-white transition-colors cursor-pointer disabled:opacity-60 shadow-xs"
            title={String(order.status || "").toUpperCase() === "PENDING" ? "Print & switch status to Processing" : "Print invoice"}
          >
            {printing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />} Print
          </button>
          <div id="download-dropdown-container" className="relative">
            <button
              onClick={() => setDropdownOpen(!dropdownOpen)}
              disabled={downloading}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-semibold bg-gray-900 text-white rounded-lg hover:bg-gray-800 transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed shadow-xs"
            >
              {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Download
              <ChevronDown className="w-3.5 h-3.5 ml-0.5 opacity-70" />
            </button>
            
            {dropdownOpen && (
              <div className="absolute right-0 mt-1.5 w-44 bg-white border border-slate-200/90 rounded-xl shadow-xl shadow-slate-900/10 p-1.5 z-50 space-y-0.5">
                <button
                  onClick={handleDownloadPDF}
                  className="w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-red-500" /> PDF
                </button>
                <button
                  onClick={handleDownloadExcel}
                  className="w-full text-left px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <Table className="w-4 h-4 text-green-600" /> Excel
                </button>
                <button
                  onClick={handleDownloadCSV}
                  className="w-full text-left px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-orange-500" /> CSV
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Print isolation styles to hide everything except the invoice */}
      <style>{`
        @media print {
          html, body {
            background-color: white !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body * {
            visibility: hidden !important;
          }
          #invoice-print-area, #invoice-print-area * {
            visibility: visible !important;
          }
          #invoice-print-area {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          @page {
            margin: 10mm;
          }
        }
      `}</style>

      {/* Inline Invoice Editor (when Edit Invoice is active) */}
      {editMode && draft && (
        <InvoiceEditorPanel
          order={order}
          canChangeStatus={canChangeStatus}
          draft={draft}
          onDraftChange={setDraft}
          onCancel={handleCancelEdit}
          onSaved={handleSavedEdit}
          showLivePreview={showLivePreview}
          onTogglePreview={() => setShowLivePreview((v) => !v)}
        />
      )}

      {/* Invoice Content */}
      {(!editMode || showLivePreview) && (
        <div id="invoice-print-area" className="w-full">
          {isInternalWholesaleOrder ? (
            <WholesaleInvoice order={displayOrder} items={items} subtotal={subtotal} total={total} shipping={shipping} storeName={storeName} logoUrl={logoUrl} contactEmail={contactEmail} contactPhone={contactPhone} contactAddress={contactAddress} allProducts={allProducts} />
          ) : invoiceType === "pos" ? (
            <POSInvoice order={displayOrder} items={items} subtotal={subtotal} total={total} shipping={shipping} storeName={storeName} logoUrl={logoUrl} contactEmail={contactEmail} contactPhone={contactPhone} contactAddress={contactAddress} />
          ) : (
            <A4Invoice order={displayOrder} items={items} subtotal={subtotal} total={total} shipping={shipping} storeName={storeName} logoUrl={logoUrl} contactEmail={contactEmail} contactPhone={contactPhone} contactAddress={contactAddress} />
          )}
        </div>
      )}
    </div>
  );
}
