"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import Link from "next/link";
import useSWR, { useSWRConfig } from "swr";
import * as XLSX from "xlsx";
import {
  ArrowLeft, Printer, Download, ChevronDown, ChevronLeft, ChevronRight, Table,
  FileSpreadsheet, Loader2, Calendar, Clock, Layers, Check, Search,
} from "lucide-react";
import {
  ordersService, productsService, storesService, siteSettingsService,
} from "@/app/dashboard/_lib/services";
import api from "@/app/dashboard/_lib/api";
import { useToastContext } from "@/app/dashboard/_components/Toaster";
import OrderPrintModal from "../_components/OrderPrintModal";

// ── Helpers matching Internal Wholesale Invoice ──────────────────────────────
function formatClass(val) {
  if (!val) return "";
  const s = String(val).trim();
  const match = s.match(/class\s*([a-z0-9]+)/i);
  if (match) return match[1].toUpperCase();
  if (/^[a-z0-9]$/i.test(s)) return s.toUpperCase();
  return s.toUpperCase();
}

function cleanUnit(unit) {
  if (!unit) return "";
  const s = String(unit).trim();
  return s.replace(/^per\s+/i, "").trim().toUpperCase();
}

function getCategoryPriority(name = "") {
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
}

function toDateInputValue(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function fmtSpanishDate(dateStr) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-");
  if (!y || !m || !d) return dateStr;
  return `${d}/${m}/${y}`;
}

function getOrderSegment(order) {
  const ut = String(order?.user_type || order?.wholesale_user_type || order?.wholesale_user?.user_type || "").toUpperCase();
  if (ut === "RESTAURANT" || ut === "EXTERNAL_WHOLESALE" || ut.includes("RESTAURANT") || ut.includes("EXTERNAL")) {
    return "RESTAURANT";
  }
  if (
    ut === "WHOLESALER" ||
    ut === "INTERNAL_WHOLESALE" ||
    ut === "WHOLESALE" ||
    ut.includes("INTERNAL") ||
    order?.is_wholesale_order ||
    order?.wholesale_user_id
  ) {
    return "WHOLESALER";
  }
  return "RETAIL";
}

const SEGMENT_META = {
  ALL: { label: "All Types", badge: "DAILY COMBINED", short: "All", cls: "bg-slate-100 text-slate-700" },
  RETAIL: { label: "Customer", badge: "CUSTOMER / GUEST", short: "Customer", cls: "bg-amber-50 text-amber-800 border border-amber-200" },
  WHOLESALER: { label: "Internal Wholesale", badge: "INTERNAL WHOLESALE", short: "Internal WS", cls: "bg-emerald-50 text-emerald-800 border border-emerald-200" },
  RESTAURANT: { label: "External Wholesale", badge: "EXTERNAL WHOLESALE", short: "External WS", cls: "bg-purple-50 text-purple-800 border border-purple-200" },
};

function formatUnitSummary(unitTotalsMap) {
  if (!unitTotalsMap || unitTotalsMap.size === 0) return "";
  return Array.from(unitTotalsMap.entries())
    .map(([u, q]) => {
      const qtyStr = Number.isInteger(q) ? String(q) : parseFloat(q.toFixed(2)).toString();
      return u ? `${qtyStr} ${u}` : qtyStr;
    })
    .join(" + ");
}

const TIME_PRESETS = [
  { label: "Full Day", from: "00:00", to: "23:59" },
  { label: "Morning", from: "06:00", to: "12:00" },
  { label: "Afternoon", from: "12:00", to: "18:00" },
  { label: "Evening", from: "18:00", to: "23:59" },
];

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEK_DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

function parseYMD(str) {
  if (!str || typeof str !== "string") return null;
  const parts = str.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return { y: parts[0], m: parts[1] - 1, d: parts[2] };
}

function makeYMD(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function FilterSelect({ value, onChange, options, align = "left", minWidth = "min-w-[168px]", menuWidth = "min-w-[215px]" }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
        setQuery("");
      }
    }
    function handleKey(e) {
      if (e.key === "Escape") {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, []);

  const selected = options.find((o) => String(o.value) === String(value));
  const showSearch = options.length > 7;
  const filtered = query.trim()
    ? options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase()))
    : options;

  return (
    <div ref={ref} className={`relative ${minWidth}`}>
      <button
        type="button"
        onClick={() => { setOpen((v) => !v); setQuery(""); }}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full flex items-center justify-between gap-2.5 px-3 py-1.5 text-xs font-medium rounded-lg border bg-white transition-all cursor-pointer text-left ${
          open
            ? "border-[#00694C] ring-2 ring-[#00694C]/15 text-slate-900 shadow-xs"
            : "border-slate-200 hover:border-slate-300 hover:bg-slate-50/60 text-slate-700"
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {selected?.dot && (
            <span className={`w-2 h-2 rounded-full shrink-0 ${selected.dot}`} />
          )}
          <span className="truncate">{selected?.label || "Select..."}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-150 ${open ? "rotate-180 text-[#00694C]" : ""}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute top-[calc(100%+6px)] z-50 ${menuWidth} max-w-[calc(100vw-2rem)] bg-white border border-slate-200/90 rounded-xl shadow-xl shadow-slate-900/10 overflow-hidden ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {showSearch && (
            <div className="p-2 border-b border-slate-100">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#00694C]"
                  autoFocus
                />
              </div>
            </div>
          )}
          <div className="p-1.5 max-h-64 overflow-y-auto space-y-0.5">
            {filtered.length > 0 ? (
              filtered.map((opt) => {
                const isSelected = String(opt.value) === String(value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                      setQuery("");
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-xs text-left transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-emerald-50 text-[#00694C] font-semibold"
                        : "text-slate-700 hover:bg-slate-50 font-medium"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {opt.dot && <span className={`w-2 h-2 rounded-full shrink-0 ${opt.dot}`} />}
                      <span className="truncate">{opt.label}</span>
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#00694C] shrink-0" />}
                  </button>
                );
              })
            ) : (
              <div className="px-3 py-4 text-center text-xs text-slate-400">No options found</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function InlineDatePicker({ value, onChange, align = "left", rangeStart = null, rangeEnd = null }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => {
    const p = parseYMD(value);
    if (p) return { y: p.y, m: p.m };
    const now = new Date();
    return { y: now.getFullYear(), m: now.getMonth() };
  });
  const ref = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
      }
    }
    function handleKey(e) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, []);

  const handleToggle = () => {
    if (!open) {
      const p = parseYMD(value);
      if (p) setView({ y: p.y, m: p.m });
    }
    setOpen((v) => !v);
  };

  const todayStr = toDateInputValue(new Date());
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  // Monday-first offset: Sun(0) -> 6, Mon(1) -> 0, ...
  const firstDayOffset = (new Date(view.y, view.m, 1).getDay() + 6) % 7;

  const prevMonth = () => {
    setView((cur) => (cur.m === 0 ? { y: cur.y - 1, m: 11 } : { y: cur.y, m: cur.m - 1 }));
  };
  const nextMonth = () => {
    setView((cur) => (cur.m === 11 ? { y: cur.y + 1, m: 0 } : { y: cur.y, m: cur.m + 1 }));
  };

  const pickDate = (ymd) => {
    onChange(ymd);
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        className={`flex items-center justify-between gap-2.5 min-w-[128px] px-2.5 py-1.5 text-xs font-medium rounded-lg border bg-white transition-all cursor-pointer tabular-nums ${
          open
            ? "border-[#00694C] ring-2 ring-[#00694C]/15 text-slate-900 shadow-xs"
            : "border-slate-200 hover:border-slate-300 hover:bg-slate-50/60 text-slate-700"
        }`}
      >
        <span>{value ? fmtSpanishDate(value) : "DD/MM/YYYY"}</span>
        <Calendar className={`w-3.5 h-3.5 shrink-0 ${open ? "text-[#00694C]" : "text-slate-400"}`} />
      </button>

      {open && (
        <div
          className={`absolute top-[calc(100%+6px)] z-50 w-[268px] bg-white border border-slate-200/90 rounded-xl shadow-xl shadow-slate-900/10 p-3 ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {/* Month Header */}
          <div className="flex items-center justify-between mb-2.5">
            <button
              type="button"
              onClick={prevMonth}
              className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="text-xs font-bold text-slate-800 tracking-wide">
              {MONTH_NAMES[view.m]} {view.y}
            </div>
            <button
              type="button"
              onClick={nextMonth}
              className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Weekdays */}
          <div className="grid grid-cols-7 gap-0.5 mb-1">
            {WEEK_DAYS.map((wd) => (
              <div key={wd} className="text-[10px] font-bold text-center text-slate-400 uppercase py-1">
                {wd}
              </div>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-0.5">
            {Array.from({ length: firstDayOffset }).map((_, i) => (
              <div key={`e-${i}`} className="h-8" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const ymd = makeYMD(view.y, view.m, day);
              const isSelected = ymd === value;
              const isToday = ymd === todayStr;
              const inRange =
                rangeStart &&
                rangeEnd &&
                ymd >= rangeStart &&
                ymd <= rangeEnd &&
                rangeStart !== rangeEnd;

              return (
                <button
                  key={ymd}
                  type="button"
                  onClick={() => pickDate(ymd)}
                  className={`h-8 w-full rounded-lg flex items-center justify-center text-xs tabular-nums transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-[#00694C] text-white font-bold shadow-xs"
                      : inRange
                        ? "bg-emerald-50 text-[#00694C] font-semibold hover:bg-emerald-100"
                        : isToday
                          ? "bg-slate-100 text-[#00694C] font-bold ring-1 ring-[#00694C]/30 hover:bg-emerald-50"
                          : "text-slate-700 font-medium hover:bg-slate-100"
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          {/* Footer Shortcuts */}
          <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between">
            <button
              type="button"
              onClick={() => pickDate(todayStr)}
              className="px-2 py-1 text-[11px] font-semibold text-[#00694C] hover:bg-emerald-50 rounded-md transition-colors cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function DailyCombinedInvoicePage() {
  const toast = useToastContext();
  const { mutate: globalMutate } = useSWRConfig();
  const [printing, setPrinting] = useState(false);
  const [printModalOrder, setPrintModalOrder] = useState(null);

  const todayStr = useMemo(() => toDateInputValue(new Date()), []);
  const yesterdayStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return toDateInputValue(d);
  }, []);

  // ── Filters ────────────────────────────────────────────────────────────────
  const [dateMode, setDateMode] = useState("today"); // "today" | "yesterday" | "custom" | "range"
  const [fromDate, setFromDate] = useState(todayStr);
  const [toDate, setToDate] = useState(todayStr);
  const [fromTime, setFromTime] = useState("00:00");
  const [toTime, setToTime] = useState("23:59");
  const [segmentFilter, setSegmentFilter] = useState("ALL"); // ALL | WHOLESALER | RESTAURANT | RETAIL
  const [statusFilter, setStatusFilter] = useState("ACTIVE"); // ACTIVE | PENDING | PROCESSING | SHIPPED | DELIVERED
  const [storeFilter, setStoreFilter] = useState("ALL");
  const [viewMode, setViewMode] = useState("full"); // "full" | "ordered_only"
  const [showOrderList, setShowOrderList] = useState(false);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // ── Data fetching ──────────────────────────────────────────────────────────
  const { data: ordersRaw, isLoading: ordersLoading, mutate: mutateOrders } = useSWR(
    "daily-invoice-orders",
    () => ordersService.list({ ordering: "-ordered_at" }),
    { revalidateOnFocus: false }
  );
  const { data: productsRaw, isLoading: productsLoading } = useSWR(
    "daily-invoice-products",
    () => productsService.list({ page_size: 1000 }),
    { revalidateOnFocus: false }
  );
  const { data: storesRaw } = useSWR(
    "daily-invoice-stores",
    () => storesService.list(),
    { revalidateOnFocus: false }
  );
  const { data: settingsRaw } = useSWR(
    "daily-invoice-settings",
    () => siteSettingsService.list({ page_size: 200 }),
    { revalidateOnFocus: false }
  );

  const allOrders = useMemo(
    () => (Array.isArray(ordersRaw) ? ordersRaw : ordersRaw?.results || []),
    [ordersRaw]
  );
  const allProducts = useMemo(
    () => (Array.isArray(productsRaw) ? productsRaw : productsRaw?.results || []),
    [productsRaw]
  );
  const stores = useMemo(
    () => (Array.isArray(storesRaw) ? storesRaw : storesRaw?.results || []),
    [storesRaw]
  );
  const settings = useMemo(
    () => (Array.isArray(settingsRaw) ? settingsRaw : settingsRaw?.results || []),
    [settingsRaw]
  );

  const storeName = useMemo(() => {
    if (storeFilter !== "ALL") {
      const matched = stores.find((s) => String(s.id) === String(storeFilter));
      if (matched?.name) return matched.name;
    }
    const found = settings.find((s) => s.key === "store_name" || s.key === "site_name" || s.key === "company_name");
    return found?.value || "El-Arbol";
  }, [storeFilter, stores, settings]);

  const settingsMap = useMemo(() => {
    const map = {};
    settings.forEach((s) => { if (s?.key) map[s.key] = s.value; });
    return map;
  }, [settings]);
  const logoUrl = settingsMap.logo_url || "/el-erbol-logo.png";
  const contactEmail = settingsMap.contact_email || "";
  const contactPhone = settingsMap.contact_phone || "";
  const contactAddress = settingsMap.contact_address || "";

  const activeFromDate = dateMode === "today" ? todayStr : dateMode === "yesterday" ? yesterdayStr : fromDate;
  const activeToDate = dateMode === "range" ? toDate : activeFromDate;

  // ── Orders matching Date + Time window + Status + Store (before segment) ───
  const baseWindowOrders = useMemo(() => {
    if (!activeFromDate || !activeToDate) return [];
    const startBound = new Date(`${activeFromDate}T${fromTime || "00:00"}:00`);
    const endBound = new Date(`${activeToDate}T${toTime || "23:59"}:59.999`);

    return allOrders.filter((order) => {
      if (!order.ordered_at) return false;
      const dt = new Date(order.ordered_at);
      if (isNaN(dt)) return false;
      if (dt < startBound || dt > endBound) return false;

      const st = String(order.status || "").toUpperCase();
      if (statusFilter === "ACTIVE") {
        if (st === "CANCELLED") return false;
      } else if (st !== statusFilter) {
        return false;
      }

      if (storeFilter !== "ALL" && String(order.fulfillment_store || "") !== String(storeFilter)) return false;
      return true;
    });
  }, [allOrders, activeFromDate, activeToDate, fromTime, toTime, statusFilter, storeFilter]);

  const segmentCounts = useMemo(() => {
    const counts = { ALL: baseWindowOrders.length, RETAIL: 0, WHOLESALER: 0, RESTAURANT: 0 };
    baseWindowOrders.forEach((o) => {
      const seg = getOrderSegment(o);
      counts[seg] = (counts[seg] || 0) + 1;
    });
    return counts;
  }, [baseWindowOrders]);

  const filteredOrders = useMemo(() => {
    if (segmentFilter === "ALL") return baseWindowOrders;
    return baseWindowOrders.filter((o) => getOrderSegment(o) === segmentFilter);
  }, [baseWindowOrders, segmentFilter]);

  const isA4Format = segmentFilter === "RETAIL" || segmentFilter === "RESTAURANT";

  // ── Combine quantities across all filtered orders per product ──────────────
  const { combinedByProductId, syntheticProducts, totalOrderedLines, totalQuantityCount, grandTotal } = useMemo(() => {
    const productLookup = new Map();
    allProducts.forEach((p) => {
      if (p?.id) productLookup.set(String(p.id), p);
    });

    const combinedMap = new Map();
    const synthetics = new Map();
    let totalQty = 0;
    let sumTotal = 0;

    filteredOrders.forEach((order) => {
      const orderNum = order.order_number || String(order.id);
      const oTotal = Number(order.total_amount);
      if (Number.isFinite(oTotal)) {
        sumTotal += oTotal;
      } else {
        const itemsSum = (order.items || []).reduce(
          (s, it) => s + Number(it?.quantity || 0) * Number(it?.unit_price || 0),
          0
        );
        sumTotal += itemsSum;
      }

      (order.items || []).forEach((item) => {
        const qty = Number(item?.quantity || 0);
        if (qty <= 0) return;
        totalQty += qty;

        const pid = item.product ? String(item.product) : null;
        const key = pid || (item.leftover_pack ? `pack-${item.leftover_pack}` : `item-${item.product_name || "unknown"}`);
        const prod = pid ? productLookup.get(pid) : null;

        const unitCode = cleanUnit(
          item.unit_name ||
          item.size_name ||
          prod?.wholesale_unit ||
          prod?.unit ||
          (item.leftover_pack ? "PACK" : "KG")
        );
        const classCode = formatClass(prod?.variant || item.variant || "");

        if (!combinedMap.has(key)) {
          combinedMap.set(key, {
            key,
            name: prod?.name || item.product_name || "Ordered Product",
            categoryName: (prod?.category?.name || prod?.category_name || (item.leftover_pack ? "LEFTOVER PACKS" : "FRUTAS Y VERDURAS")).trim(),
            subCategoryName: (prod?.sub_category?.name || prod?.sub_category_name || "General").trim(),
            classCode,
            unitTotals: new Map(),
            totalQty: 0,
            orders: new Set(),
          });
        }

        const entry = combinedMap.get(key);
        entry.totalQty += qty;
        entry.orders.add(orderNum);
        entry.unitTotals.set(unitCode, (entry.unitTotals.get(unitCode) || 0) + qty);

        if (!prod && !synthetics.has(key)) {
          synthetics.set(key, {
            id: key,
            name: entry.name,
            category_name: entry.categoryName,
            sub_category_name: entry.subCategoryName,
            variant: classCode,
            wholesale_unit: unitCode,
          });
        }
      });
    });

    return {
      combinedByProductId: combinedMap,
      syntheticProducts: Array.from(synthetics.values()),
      totalOrderedLines: combinedMap.size,
      totalQuantityCount: totalQty,
      grandTotal: Math.round((sumTotal + Number.EPSILON) * 100) / 100,
    };
  }, [filteredOrders, allProducts]);

  // ── Build grouped picking grid (exact Internal Wholesale structure) ────────
  const productsByCategoryAndSub = useMemo(() => {
    const baseProducts = viewMode === "ordered_only"
      ? allProducts.filter((p) => combinedByProductId.has(String(p.id)))
      : allProducts;
    const targetProducts = [...baseProducts, ...syntheticProducts];

    return targetProducts.reduce((acc, p) => {
      const cat = (p.category_name || p.category?.name || "FRUTAS Y VERDURAS").trim();
      const subcat = (p.sub_category_name || p.sub_category?.name || "General").trim();
      if (!acc[cat]) acc[cat] = {};
      if (!acc[cat][subcat]) acc[cat][subcat] = [];
      acc[cat][subcat].push(p);
      return acc;
    }, {});
  }, [allProducts, syntheticProducts, combinedByProductId, viewMode]);

  // ── Labels ─────────────────────────────────────────────────────────────────
  const dateLabel = activeFromDate === activeToDate
    ? fmtSpanishDate(activeFromDate)
    : `${fmtSpanishDate(activeFromDate)} - ${fmtSpanishDate(activeToDate)}`;
  const isFullDay = fromTime === "00:00" && toTime === "23:59";
  const timeLabel = isFullDay ? "Full Day" : `${fromTime} - ${toTime}`;
  const docCode = activeFromDate === activeToDate
    ? `DAILY-${activeFromDate.replaceAll("-", "")}`
    : `DAILY-${activeFromDate.replaceAll("-", "")}-${activeToDate.replaceAll("-", "")}`;

  const segmentBadgeText = (SEGMENT_META[segmentFilter] || SEGMENT_META.ALL).badge;

  // ── Combined line items for A4 format (Customer & External Wholesale) ──────
  const { a4Items, a4Subtotal, a4Shipping } = useMemo(() => {
    const productLookup = new Map();
    allProducts.forEach((p) => { if (p?.id) productLookup.set(String(p.id), p); });

    const lineMap = new Map();
    let sumSubtotal = 0;

    filteredOrders.forEach((order) => {
      const itemsSum = (order.items || []).reduce(
        (s, it) => s + Number(it?.quantity || 0) * Number(it?.unit_price || 0),
        0
      );
      const rawSub = Number(order.cart_subtotal);
      const orderSub =
        order.cart_subtotal !== null &&
        order.cart_subtotal !== undefined &&
        order.cart_subtotal !== "" &&
        Number.isFinite(rawSub)
          ? rawSub
          : itemsSum;
      sumSubtotal += orderSub;

      (order.items || []).forEach((item) => {
        const qty = Number(item?.quantity || 0);
        if (qty <= 0) return;
        const unitPrice = Math.round((Number(item?.unit_price || 0) + Number.EPSILON) * 100) / 100;
        const pid = item.product ? String(item.product) : null;
        const prod = pid ? productLookup.get(pid) : null;
        const unitCode = cleanUnit(
          item.unit_name ||
          item.size_name ||
          prod?.unit ||
          prod?.wholesale_unit ||
          (item.leftover_pack ? "PACK" : "KG")
        );
        const pKey = pid || (item.leftover_pack ? `pack-${item.leftover_pack}` : `name-${item.product_name || "unknown"}`);
        const groupKey = `${pKey}__${unitCode}__${unitPrice.toFixed(2)}`;

        if (!lineMap.has(groupKey)) {
          lineMap.set(groupKey, {
            key: groupKey,
            name: prod?.name || item.product_name || "Ordered Product",
            unit: unitCode,
            quantity: 0,
            unitPrice,
            orders: new Set(),
          });
        }
        const entry = lineMap.get(groupKey);
        entry.quantity += qty;
        entry.orders.add(order.order_number || String(order.id));
      });
    });

    const list = Array.from(lineMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    const roundedSub = Math.round((sumSubtotal + Number.EPSILON) * 100) / 100;
    const ship = grandTotal - roundedSub > 0.009 ? Math.round((grandTotal - roundedSub + Number.EPSILON) * 100) / 100 : 0;
    return { a4Items: list, a4Subtotal: roundedSub, a4Shipping: ship };
  }, [filteredOrders, allProducts, grandTotal]);

  // ── Excel & CSV exports (format matches active User Type!) ─────────────────
  const buildExportRows = () => {
    if (isA4Format) {
      return a4Items.map((it, idx) => ({
        "#": idx + 1,
        Product: it.name,
        Unit: it.unit || "—",
        Qty: it.quantity,
        "Unit Price (€)": Number(it.unitPrice.toFixed(2)),
        "Amount (€)": Number((it.quantity * it.unitPrice).toFixed(2)),
        "Orders Count": it.orders.size,
      }));
    }
    return Array.from(combinedByProductId.values())
      .sort((a, b) => {
        const pa = getCategoryPriority(a.categoryName);
        const pb = getCategoryPriority(b.categoryName);
        if (pa !== pb) return pa - pb;
        const cc = a.categoryName.localeCompare(b.categoryName);
        if (cc !== 0) return cc;
        return a.name.localeCompare(b.name);
      })
      .map((entry, idx) => ({
        "#": idx + 1,
        Category: entry.categoryName.toUpperCase(),
        Subcategory: entry.subCategoryName.toUpperCase(),
        Product: entry.name.toUpperCase(),
        Class: entry.classCode || "",
        "Combined Quantity": formatUnitSummary(entry.unitTotals),
        "Orders Count": entry.orders.size,
      }));
  };

  const handleDownloadExcel = () => {
    const rows = buildExportRows();
    const wb = XLSX.utils.book_new();
    let headerAoA;
    let cols;
    if (isA4Format) {
      headerAoA = [
        [storeName.toUpperCase(), segmentBadgeText, `#${docCode}`],
        [`Date: ${dateLabel}`, `Time: ${timeLabel}`, `Orders Combined: ${filteredOrders.length}`],
        [],
        ["#", "Product", "Unit", "Qty", "Unit Price (€)", "Amount (€)", "Orders Count"],
        ...rows.map((r) => [r["#"], r.Product, r.Unit, r.Qty, r["Unit Price (€)"], r["Amount (€)"], r["Orders Count"]]),
        [],
        ["", "", "", "", "Subtotal (Without Tax):", Number((a4Subtotal / 1.21).toFixed(2)), ""],
        ["", "", "", "", "Tax (IVA 21%):", Number((a4Subtotal - a4Subtotal / 1.21).toFixed(2)), ""],
        ["", "", "", "", "Total (€):", Number(grandTotal.toFixed(2)), ""],
      ];
      cols = [{ wch: 5 }, { wch: 32 }, { wch: 10 }, { wch: 8 }, { wch: 14 }, { wch: 14 }, { wch: 13 }];
    } else {
      headerAoA = [
        [`TIENDA: ${storeName.toUpperCase()}`, segmentBadgeText, `#${docCode}`],
        [`Date: ${dateLabel}`, `Time: ${timeLabel}`, `Orders Combined: ${filteredOrders.length}`],
        [],
        ["#", "Category", "Subcategory", "Product", "Class", "Combined Quantity", "Orders Count"],
        ...rows.map((r) => [r["#"], r.Category, r.Subcategory, r.Product, r.Class, r["Combined Quantity"], r["Orders Count"]]),
        [],
        ["", "", "", "", "Total Ordered Products:", totalOrderedLines, ""],
        ["", "", "", "", "Total (€):", Number(grandTotal.toFixed(2)), ""],
      ];
      cols = [{ wch: 5 }, { wch: 24 }, { wch: 18 }, { wch: 30 }, { wch: 8 }, { wch: 20 }, { wch: 14 }];
    }
    const ws = XLSX.utils.aoa_to_sheet(headerAoA);
    ws["!cols"] = cols;
    XLSX.utils.book_append_sheet(wb, ws, "Daily Invoice");
    XLSX.writeFile(wb, `ElArbol_${docCode}_${segmentFilter}.xlsx`);
    setDropdownOpen(false);
  };

  const handleDownloadCSV = () => {
    const rows = buildExportRows();
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Note: "No orders in selected range" }]);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ElArbol_${docCode}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setDropdownOpen(false);
  };

  const isLoading = ordersLoading || productsLoading;
  const pendingInView = useMemo(
    () => filteredOrders.filter((o) => String(o.status || "").toUpperCase() === "PENDING"),
    [filteredOrders]
  );

  const handlePrintBatch = async () => {
    setPrinting(true);
    try {
      const pendingNums = pendingInView.map((o) => o.order_number).filter(Boolean);
      if (pendingNums.length > 0) {
        const res = await api.post("/api/orders/mark-printed-bulk/", { order_numbers: pendingNums });
        if (res?.changed_count > 0) {
          const typeLabel = segmentFilter === "ALL" ? "" : `${SEGMENT_META[segmentFilter]?.label || ""} `;
          toast.success(`${res.changed_count} pending ${typeLabel}order(s) switched to Processing`);
          mutateOrders();
          globalMutate(["admin-orders-list"]);
        }
      }
    } catch (err) {
      toast.error(err?.message || "Failed to update printed order status");
    } finally {
      setPrinting(false);
      setTimeout(() => {
        window.print();
      }, 60);
    }
  };

  return (
    <div className="space-y-4 w-full max-w-6xl mx-auto min-w-0 px-0.5 sm:px-0 pb-8">
      {/* Top Action Bar (hidden when printing) */}
      <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/dashboard/orders"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 no-underline"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Orders
          </Link>
          {pendingInView.length > 0 && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
              {pendingInView.length} pending · switches to Processing on print
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={handlePrintBatch}
            disabled={printing}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-[#00694C] text-white hover:bg-[#085041] transition-colors cursor-pointer shadow-xs disabled:opacity-60"
          >
            {printing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />} Print / PDF
          </button>

          <div ref={dropdownRef} className="relative flex-1 sm:flex-none">
            <button
              type="button"
              onClick={() => setDropdownOpen((v) => !v)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold bg-gray-900 text-white rounded-lg hover:bg-gray-800 transition-colors cursor-pointer shadow-xs"
            >
              <Download className="w-4 h-4" /> Download
              <ChevronDown className="w-3.5 h-3.5 opacity-70" />
            </button>
            {dropdownOpen && (
              <div className="absolute right-0 mt-1.5 w-44 bg-white border border-slate-200/90 rounded-xl shadow-xl shadow-slate-900/10 p-1.5 z-50 space-y-0.5">
                <button
                  type="button"
                  onClick={handleDownloadExcel}
                  className="w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Table className="w-4 h-4 text-emerald-600" /> Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCSV}
                  className="w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4 text-orange-500" /> CSV
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Filter Bar (hidden when printing) */}
      <div className="print:hidden bg-white border border-slate-200 rounded-lg p-3.5 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Date Mode */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 uppercase mr-1">
              <Calendar className="w-3.5 h-3.5" /> Date:
            </span>
            {[
              { id: "today", label: "Today" },
              { id: "yesterday", label: "Yesterday" },
              { id: "custom", label: "Single Date" },
              { id: "range", label: "Date Range" },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setDateMode(m.id);
                  if (m.id === "today") { setFromDate(todayStr); setToDate(todayStr); }
                  if (m.id === "yesterday") { setFromDate(yesterdayStr); setToDate(yesterdayStr); }
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded border cursor-pointer transition-colors ${
                  dateMode === m.id
                    ? "bg-[#00694C] text-white border-[#00694C]"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {m.label}
              </button>
            ))}

            {(dateMode === "custom" || dateMode === "range") && (
              <InlineDatePicker
                value={fromDate}
                onChange={(val) => {
                  setFromDate(val);
                  if (dateMode === "custom" || (dateMode === "range" && val > toDate)) {
                    setToDate(val);
                  }
                }}
                rangeStart={dateMode === "range" ? fromDate : null}
                rangeEnd={dateMode === "range" ? toDate : null}
              />
            )}
            {dateMode === "range" && (
              <>
                <span className="text-xs text-slate-400">to</span>
                <InlineDatePicker
                  value={toDate}
                  align="right"
                  onChange={(val) => {
                    setToDate(val);
                    if (val < fromDate) setFromDate(val);
                  }}
                  rangeStart={fromDate}
                  rangeEnd={toDate}
                />
              </>
            )}
          </div>

          {/* Time Window (Morning → Evening) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 uppercase mr-1">
              <Clock className="w-3.5 h-3.5" /> Time:
            </span>
            <input
              type="time"
              value={fromTime}
              onClick={(e) => e.currentTarget.showPicker?.()}
              onChange={(e) => setFromTime(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 hover:border-slate-300 rounded-lg bg-white text-slate-700 tabular-nums cursor-pointer focus:outline-none focus:border-[#00694C] focus:ring-2 focus:ring-[#00694C]/15"
            />
            <span className="text-xs text-slate-400">–</span>
            <input
              type="time"
              value={toTime}
              onClick={(e) => e.currentTarget.showPicker?.()}
              onChange={(e) => setToTime(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 hover:border-slate-300 rounded-lg bg-white text-slate-700 tabular-nums cursor-pointer focus:outline-none focus:border-[#00694C] focus:ring-2 focus:ring-[#00694C]/15"
            />
            <div className="flex flex-wrap items-center gap-1 w-full sm:w-auto sm:ml-1">
              {TIME_PRESETS.map((tp) => {
                const active = fromTime === tp.from && toTime === tp.to;
                return (
                  <button
                    key={tp.label}
                    type="button"
                    onClick={() => { setFromTime(tp.from); setToTime(tp.to); }}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md border cursor-pointer transition-colors ${
                      active
                        ? "bg-slate-800 text-white border-slate-800"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {tp.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* User Type Quick Tabs with live order counts */}
        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "ALL", label: "All Types", activeCls: "bg-slate-900 text-white border-slate-900" },
              { id: "RETAIL", label: "Customer", activeCls: "bg-amber-600 text-white border-amber-600" },
              { id: "WHOLESALER", label: "Internal Wholesale", activeCls: "bg-[#00694C] text-white border-[#00694C]" },
              { id: "RESTAURANT", label: "External Wholesale", activeCls: "bg-purple-700 text-white border-purple-700" },
            ].map((tab) => {
              const active = segmentFilter === tab.id;
              const count = segmentCounts[tab.id] ?? 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSegmentFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                    active
                      ? `${tab.activeCls} shadow-xs`
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none tabular-nums ${
                      active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
          <span className="text-[11px] font-medium text-slate-400">
            {isA4Format ? "Format: Standard A4 Invoice" : "Format: Picking Grid (No per-item price)"}
          </span>
        </div>

        <div className="pt-2.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <FilterSelect
              value={statusFilter}
              onChange={setStatusFilter}
              minWidth="w-full sm:w-auto sm:min-w-[196px]"
              options={[
                { value: "ACTIVE", label: "All Active (excl. Cancelled)", dot: "bg-[#00694C]" },
                { value: "PENDING", label: "Pending Only", dot: "bg-amber-500" },
                { value: "PROCESSING", label: "Processing Only", dot: "bg-blue-500" },
                { value: "SHIPPED", label: "Shipped Only", dot: "bg-indigo-500" },
                { value: "DELIVERED", label: "Delivered Only", dot: "bg-emerald-600" },
              ]}
            />

            {stores.length > 0 && (
              <FilterSelect
                value={storeFilter}
                onChange={setStoreFilter}
                minWidth="w-full sm:w-auto sm:min-w-[152px]"
                options={[
                  { value: "ALL", label: "All Stores" },
                  ...stores.map((s) => ({ value: String(s.id), label: s.name })),
                ]}
              />
            )}

            {!isA4Format && (
              <div className="inline-flex border border-slate-200 rounded-lg bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode("full")}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                    viewMode === "full" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
                  }`}
                >
                  Full Grid
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("ordered_only")}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                    viewMode === "ordered_only" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
                  }`}
                >
                  Ordered Only
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowOrderList((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00694C] hover:underline cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            {filteredOrders.length} {filteredOrders.length === 1 ? "order" : "orders"} combined
          </button>
        </div>

        {/* Optional expandable list of included orders — click to preview/print individual order */}
        {showOrderList && filteredOrders.length > 0 && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
            {filteredOrders.map((o) => {
              const seg = getOrderSegment(o);
              const segMeta = SEGMENT_META[seg] || SEGMENT_META.RETAIL;
              const isOrdPending = String(o.status || "").toUpperCase() === "PENDING";
              return (
                <button
                  key={o.order_number}
                  type="button"
                  onClick={() => setPrintModalOrder(o)}
                  title="Preview / print this individual order"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-700 hover:border-[#00694C] hover:text-[#00694C] hover:bg-emerald-50/40 cursor-pointer transition-colors"
                >
                  <span>#{o.order_number}</span>
                  <span className="font-sans text-slate-500">({o.customer_name || "Guest"} · €{Number(o.total_amount || 0).toFixed(2)})</span>
                  <span className={`font-sans px-1.5 py-0.5 rounded text-[9.5px] font-bold ${segMeta.cls}`}>
                    {segMeta.short}
                  </span>
                  <span className={`font-sans px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                    isOrdPending ? "bg-amber-100 text-amber-800" : "bg-blue-50 text-blue-700"
                  }`}>
                    {String(o.status || "").toUpperCase()}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Print isolation styles (same as Internal Wholesale invoice) */}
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
          #daily-invoice-print-area, #daily-invoice-print-area * {
            visibility: visible !important;
          }
          #daily-invoice-print-area {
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

      {/* Consolidated Invoice — A4 for Customer & External Wholesale, Picking Grid for Internal Wholesale & All */}
      <div id="daily-invoice-print-area" className="w-full">
        {isA4Format ? (
          <div className="bg-white border border-slate-300 max-w-[210mm] mx-auto print:border-0 print:shadow-none print:max-w-none">
            <div className="p-8 sm:p-12 print:p-10 text-slate-900" style={{ minHeight: "290mm" }}>
              {/* Classic Header with Logo */}
              <div className="flex flex-col sm:flex-row print:flex-row justify-between items-start gap-6 pb-6 mb-7 border-b-2 border-slate-900">
                <div className="flex items-start gap-4">
                  <img src={logoUrl} alt={storeName} className="w-[70px] h-[70px] object-contain shrink-0" />
                  <div className="leading-snug">
                    <h1 className="text-xl font-bold tracking-wide text-slate-900 uppercase">{storeName}</h1>
                    <p className="text-xs font-medium text-slate-700">Frutas y Verduras S.L.</p>
                    <div className="mt-1.5 text-xs text-slate-600 space-y-0.5">
                      {contactAddress && <p>{contactAddress}</p>}
                      {contactEmail && <p>{contactEmail}</p>}
                      {contactPhone && <p>Tel: {contactPhone}</p>}
                    </div>
                  </div>
                </div>
                <div className="sm:text-right print:text-right shrink-0 w-full sm:w-auto">
                  <h2 className="text-2xl font-bold tracking-widest text-slate-900 uppercase mb-2">Daily Invoice</h2>
                  <table className="text-xs sm:ml-auto print:ml-auto border-collapse">
                    <tbody>
                      <tr>
                        <td className="pr-3 py-0.5 text-slate-500 text-left sm:text-right print:text-right">Ref.</td>
                        <td className="py-0.5 font-semibold text-slate-900 tabular-nums text-left sm:text-right print:text-right">#{docCode}</td>
                      </tr>
                      <tr>
                        <td className="pr-3 py-0.5 text-slate-500 text-left sm:text-right print:text-right">Date</td>
                        <td className="py-0.5 text-slate-900 tabular-nums text-left sm:text-right print:text-right">{dateLabel}</td>
                      </tr>
                      {!isFullDay && (
                        <tr>
                          <td className="pr-3 py-0.5 text-slate-500 text-left sm:text-right print:text-right">Time</td>
                          <td className="py-0.5 text-slate-900 tabular-nums text-left sm:text-right print:text-right">{timeLabel}</td>
                        </tr>
                      )}
                      <tr>
                        <td className="pr-3 py-0.5 text-slate-500 text-left sm:text-right print:text-right">Type</td>
                        <td className="py-0.5 text-slate-900 font-medium text-left sm:text-right print:text-right">{segmentBadgeText}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Summary Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-8 py-5 mb-6 text-xs">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-900 pb-1 mb-2 border-b border-slate-300">
                    Summary
                  </p>
                  <p className="text-sm font-bold text-slate-900">
                    {segmentFilter === "RESTAURANT" ? "External Wholesale Orders" : "Customer & Guest Orders"}
                  </p>
                  <p className="text-slate-600 mt-0.5">Combined Orders: {filteredOrders.length}</p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-900 pb-1 mb-2 border-b border-slate-300">
                    Period
                  </p>
                  <p className="text-slate-900 font-medium">{dateLabel}</p>
                  <p className="text-slate-600 mt-0.5">{timeLabel}</p>
                </div>
              </div>

              {/* Classic Accounting Table */}
              {isLoading ? (
                <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin" /> Loading orders…
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto print:overflow-visible mb-8">
                  <table className="w-full min-w-[460px] print:min-w-0 text-xs border-collapse">
                    <thead>
                      <tr className="border-y border-slate-900 text-[11px] font-bold uppercase tracking-wider text-slate-900">
                        <th className="py-2.5 pr-2 text-left w-10">#</th>
                        <th className="py-2.5 px-2 text-left">Description</th>
                        <th className="py-2.5 px-2 text-center w-20">Unit</th>
                        <th className="py-2.5 px-2 text-center w-16">Qty</th>
                        <th className="py-2.5 px-2 text-right w-24">Unit Price</th>
                        <th className="py-2.5 pl-2 text-right w-28">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {a4Items.length > 0 ? (
                        a4Items.map((it, i) => (
                          <tr key={it.key} className="border-b border-slate-200">
                            <td className="py-3 pr-2 text-slate-500 tabular-nums">{i + 1}</td>
                            <td className="py-3 px-2 text-slate-900 font-medium">{it.name}</td>
                            <td className="py-3 px-2 text-center text-slate-700 uppercase">{it.unit || "—"}</td>
                            <td className="py-3 px-2 text-center text-slate-900 tabular-nums">{it.quantity}</td>
                            <td className="py-3 px-2 text-right text-slate-700 tabular-nums">
                              €{it.unitPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="py-3 pl-2 text-right font-semibold text-slate-900 tabular-nums">
                              €{(it.quantity * it.unitPrice).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan="6" className="py-8 text-center text-slate-400 border-b border-slate-200">
                            No {segmentFilter === "RESTAURANT" ? "external wholesale" : "customer / guest"} orders found for {dateLabel} ({timeLabel}).
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  </div>

                  {/* Classic Totals Section */}
                  <div className="flex justify-end mt-4">
                    <table className="w-full sm:w-72 print:w-68 text-xs border-collapse">
                      <tbody>
                        <tr>
                          <td className="py-1.5 text-slate-600">Subtotal (Excl. Tax)</td>
                          <td className="py-1.5 text-right text-slate-900 tabular-nums">
                            €{(a4Subtotal / 1.21).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                        <tr>
                          <td className="py-1.5 text-slate-600">IVA (21%)</td>
                          <td className="py-1.5 text-right text-slate-900 tabular-nums">
                            €{(a4Subtotal - a4Subtotal / 1.21).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                        <tr className="border-t border-slate-200">
                          <td className="py-1.5 text-slate-600">Subtotal (Incl. Tax)</td>
                          <td className="py-1.5 text-right text-slate-900 font-medium tabular-nums">
                            €{a4Subtotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                        {a4Shipping > 0 && (
                          <tr>
                            <td className="py-1.5 text-slate-600">Shipping</td>
                            <td className="py-1.5 text-right text-slate-900 tabular-nums">
                              €{a4Shipping.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        )}
                        <tr className="border-t-2 border-b-2 border-slate-900">
                          <td className="py-2.5 text-sm font-bold uppercase tracking-wide text-slate-900">Total</td>
                          <td className="py-2.5 text-right text-base font-bold text-slate-900 tabular-nums">
                            €{grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {/* Classic Minimal Footer */}
              <div className="mt-14 pt-4 border-t border-slate-300 flex flex-col sm:flex-row print:flex-row items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>
                  {filteredOrders.length} orders · {totalQuantityCount} total units combined
                </span>
                <span>{storeName}{contactEmail && ` · ${contactEmail}`}</span>
              </div>
            </div>
          </div>
        ) : (
        <div className="bg-white border border-slate-200 rounded-lg shadow-sm max-w-4xl mx-auto print:shadow-none print:border-0 print:max-w-none">
          <div className="p-3 sm:p-4 print:p-6" style={{ minHeight: "297mm", margin: "0 auto" }}>
            {/* Header matching Internal Wholesale invoice */}
            <div className="flex flex-wrap justify-between items-end gap-2 border-b-2 border-black pb-1.5 mb-3">
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold text-black uppercase tracking-wide">
                  Tienda: {storeName}
                </h1>
                <span className="px-1.5 py-0.5 text-[9px] font-bold rounded uppercase tracking-wider bg-emerald-100 text-emerald-800">
                  {segmentBadgeText}
                </span>
              </div>
              <div className="text-xs font-bold text-black">
                #{docCode} | Fecha: {dateLabel} {!isFullDay && `(${timeLabel})`}
              </div>
            </div>

            {/* Items Grid */}
            {isLoading ? (
              <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin" /> Loading orders &amp; catalog…
              </div>
            ) : Object.keys(productsByCategoryAndSub).length > 0 ? (
              <div className="mb-4 space-y-3">
                {Object.entries(productsByCategoryAndSub)
                  .sort(([catA, subA], [catB, subB]) => {
                    const prioA = getCategoryPriority(catA);
                    const prioB = getCategoryPriority(catB);
                    if (prioA !== prioB) return prioA - prioB;

                    const hasOrderedA = Object.values(subA).some((arr) =>
                      arr.some((p) => combinedByProductId.has(String(p.id)))
                    );
                    const hasOrderedB = Object.values(subB).some((arr) =>
                      arr.some((p) => combinedByProductId.has(String(p.id)))
                    );
                    if (hasOrderedA && !hasOrderedB) return -1;
                    if (!hasOrderedA && hasOrderedB) return 1;

                    return catA.localeCompare(catB);
                  })
                  .map(([category, subcategories]) => (
                    <div key={category} className="break-inside-avoid">
                      {/* Category Bar */}
                      <div className="bg-slate-200 print:bg-slate-200 border-b border-slate-300 px-2.5 py-0.5 mb-1.5 rounded-t-sm flex items-center justify-between">
                        <h4 className="text-[11px] font-black text-slate-800 uppercase tracking-widest">
                          {category}
                        </h4>
                      </div>

                      {Object.entries(subcategories)
                        .sort(([subA, prodsA], [subB, prodsB]) => {
                          const hasOrderedA = prodsA.some((p) => combinedByProductId.has(String(p.id)));
                          const hasOrderedB = prodsB.some((p) => combinedByProductId.has(String(p.id)));
                          if (hasOrderedA && !hasOrderedB) return -1;
                          if (!hasOrderedA && hasOrderedB) return 1;
                          if (subA === "General" || subA === "Others") return 1;
                          if (subB === "General" || subB === "Others") return -1;
                          return subA.localeCompare(subB);
                        })
                        .map(([subcat, prods]) => (
                          <div key={subcat} className="mb-2">
                            <div className="bg-slate-100 print:bg-slate-100 border border-b-0 border-slate-300 px-2 py-0.5 rounded-t-sm inline-block">
                              <h5 className="text-[9.5px] font-bold text-slate-700 uppercase tracking-wider">
                                {subcat}
                              </h5>
                            </div>

                            {/* 4-column picking grid (responsive on mobile/tablet, strict 4-col on print) */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 print:grid-cols-4 border-l border-t border-slate-300">
                              {prods
                                .sort((p1, p2) => {
                                  const o1 = combinedByProductId.has(String(p1.id)) ? 1 : 0;
                                  const o2 = combinedByProductId.has(String(p2.id)) ? 1 : 0;
                                  if (o1 !== o2) return o2 - o1;
                                  return String(p1.name || "").localeCompare(String(p2.name || ""));
                                })
                                .map((p) => {
                                  const agg = combinedByProductId.get(String(p.id));
                                  const classCode = formatClass(p.variant || agg?.classCode || p.quality);
                                  const combinedQtyLabel = agg ? formatUnitSummary(agg.unitTotals) : "";

                                  return (
                                    <div
                                      key={p.id}
                                      className={`flex items-center justify-between border-r border-b border-slate-300 px-2 py-1 text-[11px] leading-tight ${
                                        agg ? "bg-slate-50 print:bg-slate-50 font-medium" : "bg-white"
                                      }`}
                                      style={{ minHeight: "30px" }}
                                    >
                                      <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1 py-0.5">
                                        <span
                                          className={`uppercase truncate ${
                                            agg ? "font-bold text-slate-900 text-[11px]" : "text-slate-700 text-[10.5px]"
                                          }`}
                                          title={p.name}
                                        >
                                          {p.name}
                                        </span>

                                        {agg && (
                                          <div className="inline-flex items-center gap-1 shrink-0">
                                            <span className="inline-flex items-center px-1.5 py-[1px] bg-slate-200/90 print:bg-slate-200 text-slate-900 rounded font-black text-[10px] whitespace-nowrap">
                                              {combinedQtyLabel}
                                            </span>

                                            {classCode && (
                                              <span className="inline-flex items-center px-1 py-[1px] bg-slate-800 print:bg-slate-800 text-white rounded font-black text-[9px] uppercase tracking-tight shrink-0">
                                                {classCode}
                                              </span>
                                            )}
                                          </div>
                                        )}
                                      </div>

                                      {!agg && (
                                        <div className="w-7 shrink-0 flex items-center justify-end pl-1">
                                          <span className="w-5 h-3.5 border border-dashed border-slate-300 rounded-[2px]" />
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                            </div>
                          </div>
                        ))}
                    </div>
                  ))}
              </div>
            ) : (
              <div className="p-8 text-center text-slate-400 border border-slate-200 rounded-lg text-sm">
                No orders found for {dateLabel} ({timeLabel}).
              </div>
            )}

            {/* Footer Totals (no per-item price, accurate combined total) */}
            <div className="mt-4 pt-2 border-t-2 border-black flex flex-wrap justify-between items-center gap-2 text-xs text-slate-800">
              <div className="flex flex-wrap items-center gap-3">
                <span>Orders: <strong className="text-black">{filteredOrders.length}</strong></span>
                <span>Total Items: <strong className="text-black">{totalOrderedLines}</strong></span>
                <span>Total Units: <strong className="text-black">{totalQuantityCount}</strong></span>
              </div>
              <div className="text-sm font-black text-black">
                Total: €{grandTotal.toFixed(2)}
              </div>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* Individual order print preview modal (status switches to Processing ONLY when Print clicked) */}
      <OrderPrintModal
        key={printModalOrder?.order_number || "daily-single-print"}
        order={printModalOrder}
        onClose={() => setPrintModalOrder(null)}
        onStatusChanged={(updated, changed) => {
          if (changed) {
            toast.success(`Order ${updated.order_number} switched to Processing`);
          }
          mutateOrders();
          globalMutate(["admin-orders-list"]);
        }}
      />
    </div>
  );
}
