"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import Link from "next/link";
import { X, Printer, FileText, Receipt, Loader2, Pencil } from "lucide-react";
import { siteSettingsService, productsService } from "@/app/dashboard/_lib/services";
import api from "@/app/dashboard/_lib/api";
import {
  A4Invoice,
  POSInvoice,
  WholesaleInvoice,
  isInternalWholesaleOrderFn,
  computeInvoiceTotals,
} from "./InvoiceLayouts";

const emptySubscribe = () => () => {};

export default function OrderPrintModal({ order, onClose, onStatusChanged }) {
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const [invoiceType, setInvoiceType] = useState("a4");
  const [printing, setPrinting] = useState(false);
  const [localOrder, setLocalOrder] = useState(order);

  useEffect(() => {
    if (!order) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [order, onClose]);

  const activeOrder = localOrder || order;
  const isInternalWholesale = isInternalWholesaleOrderFn(activeOrder);

  const { data: settingsRaw } = useSWR(
    order ? "site-settings-invoice" : null,
    () => siteSettingsService.list({ page_size: 100 }),
    { revalidateOnFocus: false }
  );
  const { data: productsRaw } = useSWR(
    order && isInternalWholesale ? "all-products-invoice" : null,
    () => productsService.list({ page_size: 1000 }),
    { revalidateOnFocus: false }
  );

  if (!mounted || !order || !activeOrder) return null;

  const settingsMap = {};
  (settingsRaw?.results || (Array.isArray(settingsRaw) ? settingsRaw : [])).forEach((s) => {
    settingsMap[s.key] = s.value;
  });
  const storeName = settingsMap.store_name || "El-Arbol";
  const logoUrl = settingsMap.logo_url || "/el-erbol-logo.png";
  const contactEmail = settingsMap.contact_email || "";
  const contactPhone = settingsMap.contact_phone || "";
  const contactAddress = settingsMap.contact_address || "";
  const allProducts = productsRaw?.results || [];

  const { items, subtotal, total, shipping } = computeInvoiceTotals(activeOrder);
  const isPending = String(activeOrder.status || "").toUpperCase() === "PENDING";

  const handlePrintClick = async () => {
    setPrinting(true);
    try {
      if (isPending) {
        const res = await api.post(`/api/orders/${encodeURIComponent(activeOrder.order_number)}/mark-printed/`, {});
        if (res?.order) {
          setLocalOrder(res.order);
          onStatusChanged?.(res.order, Boolean(res.status_changed));
        }
      }
    } catch (err) {
      console.error("Failed to mark order as processing on print:", err);
    } finally {
      setPrinting(false);
      // Small tick so React paints the updated status before the print dialog opens
      setTimeout(() => {
        window.print();
      }, 60);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[120] flex flex-col bg-slate-900/60 backdrop-blur-[2px] p-2 sm:p-5 print:bg-white print:p-0 print:block"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <style>{`
        @media print {
          html, body {
            background-color: white !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body > *:not(#order-print-modal-portal) {
            display: none !important;
          }
          #order-print-modal-portal,
          #order-print-modal-portal > div {
            position: static !important;
            inset: auto !important;
            background: white !important;
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
            height: auto !important;
            max-height: none !important;
            box-shadow: none !important;
            border: none !important;
            display: block !important;
          }
          #modal-invoice-print-area {
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
            background: white !important;
          }
          @page {
            margin: 10mm;
          }
        }
      `}</style>

      <div className="w-full max-w-5xl mx-auto flex flex-col max-h-full bg-slate-100 rounded-2xl shadow-2xl border border-slate-200 overflow-hidden print:rounded-none print:shadow-none print:border-0 print:max-w-none print:bg-white">
        {/* Toolbar — hidden when printing */}
        <div className="print:hidden shrink-0 bg-white border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <h3 className="text-sm font-bold text-slate-900 truncate">
              Print Preview · #{activeOrder.order_number}
            </h3>
            <span
              className={`px-2 py-0.5 text-[11px] font-bold rounded-full uppercase tracking-wide ${
                isPending
                  ? "bg-amber-50 text-amber-700 border border-amber-200"
                  : String(activeOrder.status || "").toUpperCase() === "PROCESSING"
                    ? "bg-blue-50 text-blue-700 border border-blue-200"
                    : "bg-slate-100 text-slate-700 border border-slate-200"
              }`}
            >
              {activeOrder.status_display || activeOrder.status}
            </span>
            {isPending && (
              <span className="text-[11px] text-slate-500 hidden md:inline">
                Status changes to Processing only when you click Print.
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isInternalWholesale && (
              <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                <button
                  type="button"
                  onClick={() => setInvoiceType("a4")}
                  className={`flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    invoiceType === "a4" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" /> A4
                </button>
                <button
                  type="button"
                  onClick={() => setInvoiceType("pos")}
                  className={`flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    invoiceType === "pos" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" /> POS
                </button>
              </div>
            )}

            <Link
              href={`/dashboard/orders/${encodeURIComponent(activeOrder.order_number)}/invoice?edit=1`}
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 transition-colors no-underline"
            >
              <Pencil className="w-3.5 h-3.5 text-[#00694C]" /> Edit
            </Link>

            <button
              type="button"
              onClick={handlePrintClick}
              disabled={printing}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#00694C] hover:bg-[#085041] text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              {printing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              Print
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
              aria-label="Close preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Invoice Content */}
        <div id="modal-invoice-print-area" className="flex-1 overflow-y-auto p-4 sm:p-6 print:p-0 print:overflow-visible">
          {isInternalWholesale ? (
            <WholesaleInvoice
              order={activeOrder}
              items={items}
              subtotal={subtotal}
              total={total}
              shipping={shipping}
              storeName={storeName}
              logoUrl={logoUrl}
              contactEmail={contactEmail}
              contactPhone={contactPhone}
              contactAddress={contactAddress}
              allProducts={allProducts}
            />
          ) : invoiceType === "pos" ? (
            <POSInvoice
              order={activeOrder}
              items={items}
              subtotal={subtotal}
              total={total}
              shipping={shipping}
              storeName={storeName}
              logoUrl={logoUrl}
              contactEmail={contactEmail}
              contactPhone={contactPhone}
              contactAddress={contactAddress}
            />
          ) : (
            <A4Invoice
              order={activeOrder}
              items={items}
              subtotal={subtotal}
              total={total}
              shipping={shipping}
              storeName={storeName}
              logoUrl={logoUrl}
              contactEmail={contactEmail}
              contactPhone={contactPhone}
              contactAddress={contactAddress}
            />
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(
    <div id="order-print-modal-portal">{modalContent}</div>,
    document.body
  );
}
