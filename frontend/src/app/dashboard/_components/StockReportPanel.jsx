"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import useSWR from "swr";
import * as XLSX from "xlsx";
import {
  ComposedChart, BarChart, Bar, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import {
  Download, FileSpreadsheet, FileText, Printer, Search,
  RotateCcw, ChevronDown, ArrowUpDown, ArrowUp, ArrowDown,
  Image as ImageIcon, Check,
} from "lucide-react";
import {
  productsService, ordersService, categoriesService, storesService,
} from "@/app/dashboard/_lib/services";
import CustomDatePicker from "@/app/dashboard/_components/CustomDatePicker";
import {
  SmoothNumber, SmoothChartViewport, CHART_ANIM,
} from "@/app/dashboard/_components/SmoothViz";

const LOW_STOCK_THRESHOLD = 10;
const PAGE_SIZE = 15;

const PERIOD_OPTIONS = [
  { id: "daily", label: "Today" },
  { id: "weekly", label: "7 Days" },
  { id: "monthly", label: "This Month" },
  { id: "yearly", label: "This Year" },
  { id: "all", label: "All Time" },
  { id: "custom", label: "Custom" },
];

// Disciplined corporate chart palette
const COLORS = {
  primary: "#00694C",
  blue: "#2563eb",
  teal: "#0f766e",
  amber: "#d97706",
  red: "#dc2626",
  slate: "#64748b",
  lightSlate: "#94a3b8",
};

const PIE_PALETTE = [
  "#00694C", "#2563eb", "#0f766e", "#d97706", "#475569", "#7c3aed", "#0284c7", "#94a3b8",
];

const STOCK_STATUS_META = {
  IN_STOCK: { label: "In Stock", color: "#059669", dot: "bg-emerald-500", text: "text-emerald-700" },
  LOW: { label: "Low Stock", color: "#d97706", dot: "bg-amber-500", text: "text-amber-700" },
  OUT: { label: "Out of Stock", color: "#dc2626", dot: "bg-red-500", text: "text-red-700" },
  UNLIMITED: { label: "Unlimited", color: "#00694C", dot: "bg-[#00694C]", text: "text-[#00694C]" },
};

const SEGMENT_META = {
  RETAIL: { label: "Retail / Guest", color: "#00694C" },
  WHOLESALER: { label: "Internal Wholesale", color: "#2563eb" },
  RESTAURANT: { label: "External Wholesale", color: "#d97706" },
};

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtMoney(n) {
  return Number(n || 0).toLocaleString("en-IE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtCompactMoney(n) {
  const num = Number(n || 0);
  if (Math.abs(num) >= 1000) return `€${(num / 1000).toFixed(1)}k`;
  return `€${Math.round(num)}`;
}

function fmtShortDate(d) {
  if (!d) return "—";
  const dt = new Date(d);
  if (isNaN(dt)) return "—";
  return dt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function getStockStatus(product) {
  if (product.is_unlimited_stock) return "UNLIMITED";
  const qty = Number(product.stock ?? 0);
  if (qty <= 0) return "OUT";
  if (qty <= LOW_STOCK_THRESHOLD) return "LOW";
  return "IN_STOCK";
}

function getOrderSegment(order) {
  const ut = String(order.user_type || "").toUpperCase();
  if (ut === "RESTAURANT") return "RESTAURANT";
  if (ut === "WHOLESALER" || order.is_wholesale_order) return "WHOLESALER";
  return "RETAIL";
}

function extractProductStoreIds(product) {
  if (!Array.isArray(product.stores)) return [];
  return product.stores
    .map((s) => (s && typeof s === "object" ? String(s.id) : String(s)))
    .filter(Boolean);
}

function formatStockCell(qty, isUnlimited) {
  if (isUnlimited) return "Unlimited";
  return Number(qty ?? 0).toLocaleString();
}

function formatCsvStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function truncateLabel(str, max = 18) {
  const s = String(str || "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function ReportTooltip({ active, payload, label, currencyKeys = [] }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3 py-2 text-[11px]">
      {label && <p className="text-slate-800 font-semibold mb-1.5 border-b border-slate-100 pb-1">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => {
          const isCurr = currencyKeys.includes(entry.dataKey) || String(entry.name || "").includes("€");
          return (
            <div key={idx} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-slate-600">
                <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: entry.color || entry.fill }} />
                {entry.name}
              </span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {isCurr ? `€${fmtMoney(entry.value)}` : Number(entry.value || 0).toLocaleString()}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TopProductTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3 py-2.5 text-[11px] min-w-[200px]">
      <p className="font-semibold text-slate-900 mb-1.5 border-b border-slate-100 pb-1">{row.fullName}</p>
      <div className="space-y-1 text-slate-600 tabular-nums">
        <div className="flex justify-between gap-4">
          <span>Units Ordered</span>
          <span className="font-semibold text-slate-900">{Number(row.unitsOrdered).toLocaleString()}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span>Orders</span>
          <span className="font-semibold text-slate-900">{Number(row.orderCount).toLocaleString()}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span>Revenue</span>
          <span className="font-semibold text-slate-900">€{fmtMoney(row.revenue)}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span>Share of Units</span>
          <span className="font-semibold text-slate-900">{row.sharePct}%</span>
        </div>
        {!row.isLeftoverPack && (
          <div className="flex justify-between gap-4 pt-1 border-t border-slate-100">
            <span>Stock on Hand</span>
            <span className="font-semibold text-slate-900">
              {row.isUnlimitedStock ? "Unlimited" : Number(row.stock ?? 0).toLocaleString()}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function StatusDot({ status }) {
  const meta = STOCK_STATUS_META[status] || STOCK_STATUS_META.IN_STOCK;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${meta.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}

function SortIcon({ active, dir }) {
  if (!active) return <ArrowUpDown size={11} className="text-slate-300" />;
  return dir === "asc"
    ? <ArrowUp size={11} className="text-[#00694C]" />
    : <ArrowDown size={11} className="text-[#00694C]" />;
}

function PanelCard({ title, subtitle, action, children, className = "" }) {
  return (
    <div className={`bg-white border border-slate-200 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col min-w-0 ${className}`}>
      <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[13px] font-semibold text-slate-900 leading-tight">{title}</h3>
          {subtitle && <p className="text-[11px] text-slate-500 mt-0.5 truncate">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className="p-4 flex-1 min-w-0">{children}</div>
    </div>
  );
}

function SegmentedToggle({ options, value, onChange }) {
  return (
    <div className="inline-flex items-center border border-slate-200 rounded-md bg-slate-50 p-0.5">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
            value === opt.value
              ? "bg-white text-slate-900 shadow-sm border border-slate-200/80"
              : "text-slate-500 hover:text-slate-800 border border-transparent"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function FilterDropdown({ value, onChange, options, placeholder, align = "left", searchable = false, className = "" }) {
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
    function handleEsc(e) {
      if (e.key === "Escape") {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, []);

  const selected = options.find((o) => String(o.value) === String(value));
  const showSearch = searchable || options.length > 7;
  const filtered = query.trim()
    ? options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase()))
    : options;

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => { setOpen((v) => !v); setQuery(""); }}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs rounded-md bg-white border transition-colors cursor-pointer text-left ${
          open
            ? "border-[#00694C] ring-1 ring-[#00694C]/30 text-slate-900"
            : "border-slate-200 hover:border-slate-300 text-slate-700"
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {selected?.dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${selected.dot}`} />}
          <span className={`truncate font-medium ${selected ? "text-slate-800" : "text-slate-400"}`}>
            {selected?.label || placeholder}
          </span>
        </span>
        <ChevronDown size={13} className={`text-slate-400 shrink-0 transition-transform duration-150 ${open ? "rotate-180 text-[#00694C]" : ""}`} />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute ${align === "right" ? "right-0" : "left-0"} mt-1.5 w-full min-w-[200px] rounded-lg bg-white border border-slate-200 shadow-lg z-50 overflow-hidden`}
        >
          {showSearch && (
            <div className="p-1.5 border-b border-slate-100 bg-slate-50/70">
              <div className="relative">
                <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter options…"
                  autoFocus
                  className="w-full pl-6 pr-2 py-1 text-[11px] rounded bg-white border border-slate-200 text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#00694C]"
                />
              </div>
            </div>
          )}

          <div className="py-1 max-h-60 overflow-y-auto">
            {filtered.length > 0 ? filtered.map((opt) => {
              const isSelected = String(opt.value) === String(value);
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    setQuery("");
                  }}
                  className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-[#00694C]/[0.07] text-[#00694C] font-semibold"
                      : "text-slate-700 hover:bg-slate-50 font-medium"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {opt.dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${opt.dot}`} />}
                    <span className="truncate">{opt.label}</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {opt.meta !== undefined && (
                      <span className={`text-[10px] tabular-nums ${isSelected ? "text-[#00694C]/80" : "text-slate-400"}`}>
                        {opt.meta}
                      </span>
                    )}
                    {isSelected && <Check size={13} className="text-[#00694C]" />}
                  </span>
                </button>
              );
            }) : (
              <div className="px-3 py-3 text-[11px] text-slate-400 text-center">No matching options</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function PieWithBreakdown({ data, valueFormatter = (v) => Number(v).toLocaleString(), emptyText = "No data", innerRadius = 46, outerRadius = 70 }) {
  const total = data.reduce((s, d) => s + Number(d.value || 0), 0);
  if (data.length === 0 || total <= 0) {
    return (
      <div className="h-[220px] flex items-center justify-center text-xs text-slate-400">
        {emptyText}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center min-h-[220px]">
      <SmoothChartViewport className="sm:col-span-5 h-[196px]">
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={innerRadius}
              outerRadius={outerRadius}
              paddingAngle={1.5}
              strokeWidth={0}
              isAnimationActive
              animationBegin={CHART_ANIM.begin}
              animationDuration={CHART_ANIM.pieDuration}
              animationEasing={CHART_ANIM.easing}
            >
              {data.map((entry, idx) => (
                <Cell key={idx} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip
              formatter={(value, name) => [`${valueFormatter(value)} (${((Number(value) / total) * 100).toFixed(1)}%)`, name]}
              contentStyle={{ fontSize: "11px", borderRadius: "8px", border: "1px solid #e2e8f0" }}
            />
          </PieChart>
        </ResponsiveContainer>
      </SmoothChartViewport>
      <div className="sm:col-span-7 space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
        {data.map((item) => {
          const pct = ((Number(item.value) / total) * 100).toFixed(1);
          return (
            <div key={item.name} className="flex items-center justify-between gap-2 text-xs py-1 border-b border-slate-50 last:border-0">
              <span className="flex items-center gap-2 min-w-0 text-slate-700">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
                <span className="truncate font-medium" title={item.name}>{item.name}</span>
              </span>
              <span className="tabular-nums shrink-0 text-right">
                <span className="font-semibold text-slate-900">{valueFormatter(item.value)}</span>
                <span className="text-[11px] text-slate-400 ml-1.5">{pct}%</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function StockReportPanel({
  orders: ordersProp,
  stores: storesProp,
  title = "Stock Management & Demand Analytics",
  subtitle = "",
  showHeader = false,
}) {
  // ── Filters ───────────────────────────────────────────────────────────────
  const [period, setPeriod] = useState("monthly");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [segmentFilter, setSegmentFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [storeFilter, setStoreFilter] = useState("ALL");
  const [stockFilter, setStockFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  // ── Chart & Table View Controls ───────────────────────────────────────────
  const [topChartMetric, setTopChartMetric] = useState("units");
  const [segmentMetric, setSegmentMetric] = useState("revenue");
  const [categoryBarMetric, setCategoryBarMetric] = useState("stock_vs_demand");
  const [storeMetric, setStoreMetric] = useState("orders");
  const [activeTab, setActiveTab] = useState("top_ordered"); // "top_ordered" | "inventory" | "attention"
  const [page, setPage] = useState(1);
  const [topSort, setTopSort] = useState({ key: "unitsOrdered", dir: "desc" });
  const [invSort, setInvSort] = useState({ key: "stockSort", dir: "asc" });

  // ── Export Dropdown ───────────────────────────────────────────────────────
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (exportRef.current && !exportRef.current.contains(e.target)) {
        setExportOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // ── Data Fetching ─────────────────────────────────────────────────────────
  const { data: productsRaw, isLoading: productsLoading } = useSWR(
    "stock-report-products",
    () => productsService.list({ page_size: 1000 }),
    { revalidateOnFocus: false }
  );
  const { data: ordersRaw, isLoading: ordersLoading } = useSWR(
    ordersProp ? null : "stock-report-orders",
    () => ordersService.list({ ordering: "-ordered_at" }),
    { revalidateOnFocus: false }
  );
  const { data: categoriesRaw } = useSWR(
    "stock-report-categories",
    () => categoriesService.list({ page_size: 200 }),
    { revalidateOnFocus: false }
  );
  const { data: storesRaw } = useSWR(
    storesProp ? null : "stock-report-stores",
    () => storesService.list(),
    { revalidateOnFocus: false }
  );

  const products = useMemo(
    () => productsRaw?.results || (Array.isArray(productsRaw) ? productsRaw : []),
    [productsRaw]
  );
  const allOrders = useMemo(() => {
    if (Array.isArray(ordersProp)) return ordersProp;
    return ordersRaw?.results || (Array.isArray(ordersRaw) ? ordersRaw : []);
  }, [ordersProp, ordersRaw]);
  const categories = useMemo(
    () => categoriesRaw?.results || (Array.isArray(categoriesRaw) ? categoriesRaw : []),
    [categoriesRaw]
  );
  const stores = useMemo(() => {
    if (Array.isArray(storesProp)) return storesProp;
    return storesRaw?.results || (Array.isArray(storesRaw) ? storesRaw : []);
  }, [storesProp, storesRaw]);

  const isLoading = productsLoading || (!ordersProp && ordersLoading);

  // ── Date Range ────────────────────────────────────────────────────────────
  const { periodStart, periodEnd, periodLabel } = useMemo(() => {
    const now = new Date();
    const sod = startOfDay(now);
    const eod = endOfDay(now);

    if (period === "daily") {
      return { periodStart: sod, periodEnd: eod, periodLabel: `Today (${fmtShortDate(now)})` };
    }
    if (period === "weekly") {
      const start = new Date(sod);
      start.setDate(start.getDate() - 6);
      return { periodStart: start, periodEnd: eod, periodLabel: `${fmtShortDate(start)} – ${fmtShortDate(now)}` };
    }
    if (period === "monthly") {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { periodStart: start, periodEnd: eod, periodLabel: now.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) };
    }
    if (period === "yearly") {
      const start = new Date(now.getFullYear(), 0, 1);
      return { periodStart: start, periodEnd: eod, periodLabel: `Year ${now.getFullYear()}` };
    }
    if (period === "custom") {
      const start = customFrom ? startOfDay(new Date(customFrom)) : null;
      const end = customTo ? endOfDay(new Date(customTo)) : null;
      const lbl = customFrom && customTo
        ? `${fmtShortDate(customFrom)} – ${fmtShortDate(customTo)}`
        : customFrom
          ? `From ${fmtShortDate(customFrom)}`
          : customTo
            ? `Until ${fmtShortDate(customTo)}`
            : "Custom Range";
      return { periodStart: start, periodEnd: end, periodLabel: lbl };
    }
    return { periodStart: null, periodEnd: null, periodLabel: "All Time" };
  }, [period, customFrom, customTo]);

  // ── Filtered Products ─────────────────────────────────────────────────────
  const productById = useMemo(() => {
    const map = new Map();
    products.forEach((p) => {
      if (p?.id) map.set(String(p.id), p);
    });
    return map;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== "ALL" && String(p.category?.id || "") !== String(categoryFilter)) return false;
      if (storeFilter !== "ALL" && !extractProductStoreIds(p).includes(String(storeFilter))) return false;
      if (stockFilter !== "ALL" && getStockStatus(p) !== stockFilter) return false;
      if (q) {
        const hay = [
          p.name,
          p.variant,
          p.category?.name,
          p.sub_category?.name,
          ...(Array.isArray(p.stores) ? p.stores.map((s) => s?.name || "") : []),
        ].filter(Boolean).join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [products, categoryFilter, storeFilter, stockFilter, search]);

  const filteredProductIds = useMemo(
    () => new Set(filteredProducts.map((p) => String(p.id))),
    [filteredProducts]
  );

  // ── Filtered Orders (excl. CANCELLED) ─────────────────────────────────────
  const periodOrders = useMemo(() => {
    return allOrders.filter((o) => {
      if (String(o.status || "").toUpperCase() === "CANCELLED") return false;
      if (segmentFilter !== "ALL" && getOrderSegment(o) !== segmentFilter) return false;
      if (!o.ordered_at) return period === "all";
      const d = new Date(o.ordered_at);
      if (isNaN(d)) return false;
      if (periodStart && d < periodStart) return false;
      if (periodEnd && d > periodEnd) return false;
      return true;
    });
  }, [allOrders, periodStart, periodEnd, segmentFilter, period]);

  // ── Core Aggregations ─────────────────────────────────────────────────────
  const analytics = useMemo(() => {
    const demandMap = new Map();
    const orderIdsMatched = new Set();
    const trendMap = new Map();
    const segmentMap = {
      RETAIL: { units: 0, revenue: 0, orders: new Set() },
      WHOLESALER: { units: 0, revenue: 0, orders: new Set() },
      RESTAURANT: { units: 0, revenue: 0, orders: new Set() },
    };
    const catDemandMap = new Map();
    const storeDemandMap = new Map();

    let unitsSum = 0;
    let revSum = 0;

    const hasProductSpecificFilter =
      categoryFilter !== "ALL" || storeFilter !== "ALL" || stockFilter !== "ALL";
    const q = search.trim().toLowerCase();

    const now = new Date();
    let trendMode = "day";

    if (period === "daily") {
      trendMode = "hour";
      for (let h = 0; h < 24; h++) {
        const key = String(h).padStart(2, "0");
        trendMap.set(key, { label: `${key}:00`, units: 0, revenue: 0, orders: 0, _seen: new Set() });
      }
    } else if (period === "weekly") {
      trendMode = "day";
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        trendMap.set(key, { label: d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric" }), units: 0, revenue: 0, orders: 0, _seen: new Set() });
      }
    } else if (period === "monthly") {
      trendMode = "day";
      const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      for (let day = 1; day <= daysInMonth; day++) {
        const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        trendMap.set(key, { label: `${day}`, units: 0, revenue: 0, orders: 0, _seen: new Set() });
      }
    } else if (period === "yearly") {
      trendMode = "month";
      for (let m = 0; m < 12; m++) {
        const d = new Date(now.getFullYear(), m, 1);
        const key = `${now.getFullYear()}-${String(m + 1).padStart(2, "0")}`;
        trendMap.set(key, { label: d.toLocaleDateString("en-GB", { month: "short" }), units: 0, revenue: 0, orders: 0, _seen: new Set() });
      }
    } else if (period === "custom" && periodStart && periodEnd) {
      const diffDays = Math.round((periodEnd - periodStart) / (1000 * 60 * 60 * 24));
      if (diffDays <= 62) {
        trendMode = "day";
        const cursor = new Date(periodStart);
        while (cursor <= periodEnd) {
          const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
          trendMap.set(key, { label: cursor.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }), units: 0, revenue: 0, orders: 0, _seen: new Set() });
          cursor.setDate(cursor.getDate() + 1);
        }
      } else {
        trendMode = "month";
      }
    } else {
      trendMode = "month";
    }

    periodOrders.forEach((order) => {
      const orderId = order.order_number || order.id;
      const oDate = order.ordered_at ? new Date(order.ordered_at) : null;
      const seg = getOrderSegment(order);
      const items = Array.isArray(order.items) ? order.items : [];
      const orderStoreId = order.fulfillment_store ? String(order.fulfillment_store) : null;

      items.forEach((item) => {
        const pid = item.product ? String(item.product) : null;
        const isLeftoverPack = !pid && Boolean(item.leftover_pack);
        const qty = Number(item.quantity || 0);
        const lineRev = item.line_total !== undefined
          ? Number(item.line_total || 0)
          : qty * Number(item.unit_price || 0);

        if (pid) {
          if (!filteredProductIds.has(pid)) return;
        } else if (isLeftoverPack) {
          if (hasProductSpecificFilter) return;
          if (storeFilter !== "ALL" && orderStoreId !== String(storeFilter)) return;
          if (q && !String(item.product_name || "").toLowerCase().includes(q)) return;
        } else {
          return;
        }

        const key = pid || `leftover:${item.leftover_pack}`;
        const prod = pid ? productById.get(pid) : null;
        const catName = prod?.category?.name || (isLeftoverPack ? "Leftover Packs" : "Uncategorized");

        if (!demandMap.has(key)) {
          demandMap.set(key, {
            key,
            id: pid || String(item.leftover_pack),
            name: prod?.name || item.product_name || "Unknown Product",
            variant: prod?.variant || "",
            fullName: prod
              ? (prod.variant ? `${prod.name} (${prod.variant})` : prod.name)
              : (item.product_name || "Unknown Product"),
            categoryName: catName,
            thumbnail: prod?.thumbnail_url || item.product_image || null,
            stock: prod ? Number(prod.stock ?? 0) : null,
            isUnlimitedStock: Boolean(prod?.is_unlimited_stock),
            stockStatus: prod ? getStockStatus(prod) : null,
            isLeftoverPack,
            unitsOrdered: 0,
            revenue: 0,
            orderCount: 0,
            _orderSet: new Set(),
          });
        }

        const entry = demandMap.get(key);
        entry.unitsOrdered += qty;
        entry.revenue += lineRev;
        if (!entry._orderSet.has(orderId)) {
          entry._orderSet.add(orderId);
          entry.orderCount += 1;
        }

        unitsSum += qty;
        revSum += lineRev;
        orderIdsMatched.add(orderId);

        // Segment aggregation
        if (segmentMap[seg]) {
          segmentMap[seg].units += qty;
          segmentMap[seg].revenue += lineRev;
          segmentMap[seg].orders.add(orderId);
        }

        // Category demand aggregation
        if (!catDemandMap.has(catName)) {
          catDemandMap.set(catName, { units: 0, revenue: 0 });
        }
        catDemandMap.get(catName).units += qty;
        catDemandMap.get(catName).revenue += lineRev;

        // Store demand aggregation (by fulfillment_store if present)
        if (orderStoreId) {
          if (!storeDemandMap.has(orderStoreId)) {
            storeDemandMap.set(orderStoreId, { units: 0, revenue: 0, orders: new Set() });
          }
          const sd = storeDemandMap.get(orderStoreId);
          sd.units += qty;
          sd.revenue += lineRev;
          sd.orders.add(orderId);
        }

        // Trend bucket
        if (oDate && !isNaN(oDate)) {
          let tKey = "";
          let tLabel = "";
          if (trendMode === "hour") {
            tKey = String(oDate.getHours()).padStart(2, "0");
            tLabel = `${tKey}:00`;
          } else if (trendMode === "day") {
            tKey = `${oDate.getFullYear()}-${String(oDate.getMonth() + 1).padStart(2, "0")}-${String(oDate.getDate()).padStart(2, "0")}`;
            tLabel = oDate.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
          } else {
            tKey = `${oDate.getFullYear()}-${String(oDate.getMonth() + 1).padStart(2, "0")}`;
            tLabel = oDate.toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
          }
          if (!trendMap.has(tKey)) {
            trendMap.set(tKey, { label: tLabel, units: 0, revenue: 0, orders: 0, _seen: new Set() });
          }
          const tb = trendMap.get(tKey);
          tb.units += qty;
          tb.revenue += lineRev;
          if (!tb._seen.has(orderId)) {
            tb._seen.add(orderId);
            tb.orders += 1;
          }
        }
      });
    });

    const topOrderedList = Array.from(demandMap.values())
      .map(({ _orderSet, ...rest }) => ({
        ...rest,
        revenue: Math.round(rest.revenue * 100) / 100,
        sharePct: unitsSum > 0 ? Math.round((rest.unitsOrdered / unitsSum) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.unitsOrdered - a.unitsOrdered || b.revenue - a.revenue);

    const orderedByProductId = new Map();
    topOrderedList.forEach((row) => {
      if (!row.isLeftoverPack) orderedByProductId.set(row.id, row);
    });

    const trendData = Array.from(trendMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, val]) => ({
        label: val.label,
        units: Math.round(val.units * 100) / 100,
        revenue: Math.round(val.revenue * 100) / 100,
        orders: val.orders,
      }));

    const segmentSummary = Object.entries(SEGMENT_META).map(([key, meta]) => ({
      key,
      name: meta.label,
      color: meta.color,
      units: Math.round(segmentMap[key].units * 100) / 100,
      revenue: Math.round(segmentMap[key].revenue * 100) / 100,
      orders: segmentMap[key].orders.size,
    }));

    return {
      orderedByProductId,
      topOrderedList,
      totalUnitsOrdered: unitsSum,
      totalPeriodRevenue: revSum,
      activeOrderCount: orderIdsMatched.size,
      trendData,
      segmentSummary,
      catDemandMap,
      storeDemandMap,
    };
  }, [periodOrders, filteredProductIds, productById, categoryFilter, storeFilter, stockFilter, search, period, periodStart, periodEnd]);

  // ── Enriched Inventory + Category & Store Charts ──────────────────────────
  const { inventoryRows, stockSummary, categoryChartData, categoryRevenuePie, storeChartData } = useMemo(() => {
    const catStats = new Map();
    const storeSkuMap = new Map();

    let inStock = 0;
    let low = 0;
    let out = 0;
    let unlimited = 0;
    let active = 0;
    let totalFiniteUnits = 0;
    let totalFiniteValue = 0;

    const rows = [];
    for (const p of filteredProducts) {
      const status = getStockStatus(p);
      const demand = analytics.orderedByProductId.get(String(p.id));
      const unitPrice = Number(p.discount_price || p.price || 0);
      const retailStock = p.is_unlimited_stock ? null : Math.max(0, Number(p.stock ?? 0));
      const wholesaleStock = p.is_unlimited_wholesale_stock ? null : Math.max(0, Number(p.wholesale_stock ?? 0));
      const restaurantStock = p.is_unlimited_restaurant_stock ? null : Math.max(0, Number(p.restaurant_stock ?? 0));
      const inventoryValue = retailStock !== null ? retailStock * unitPrice : null;
      const catName = p.category?.name || "Uncategorized";

      if (p.is_active !== false) active += 1;
      if (status === "UNLIMITED") unlimited += 1;
      else if (status === "LOW") low += 1;
      else if (status === "OUT") out += 1;
      else inStock += 1;

      if (retailStock !== null) {
        totalFiniteUnits += retailStock;
        totalFiniteValue += inventoryValue;
      }

      if (!catStats.has(catName)) {
        catStats.set(catName, {
          name: catName,
          shortName: truncateLabel(catName, 15),
          retailStock: 0,
          wholesaleStock: 0,
          restaurantStock: 0,
          skuCount: 0,
          orderedUnits: 0,
          revenue: 0,
        });
      }
      const cs = catStats.get(catName);
      cs.skuCount += 1;
      if (retailStock !== null) cs.retailStock += retailStock;
      if (wholesaleStock !== null) cs.wholesaleStock += wholesaleStock;
      if (restaurantStock !== null) cs.restaurantStock += restaurantStock;

      for (const sid of extractProductStoreIds(p)) {
        if (!storeSkuMap.has(sid)) storeSkuMap.set(sid, { skus: 0, finiteUnits: 0 });
        const sm = storeSkuMap.get(sid);
        sm.skus += 1;
        if (retailStock !== null) sm.finiteUnits += retailStock;
      }

      const storeNames = Array.isArray(p.stores) && p.stores.length > 0
        ? (stores.length > 0 && p.stores.length === stores.length
          ? "All Stores"
          : p.stores.map((s) => s?.name || "").filter(Boolean).join(", ") || `${p.stores.length} stores`)
        : "—";

      rows.push({
        id: String(p.id),
        name: p.name,
        variant: p.variant || "",
        fullName: p.variant ? `${p.name} (${p.variant})` : p.name,
        thumbnail: p.thumbnail_url || null,
        categoryName: catName,
        subCategoryName: p.sub_category?.name || "—",
        storeNames,
        retailStock: p.is_unlimited_stock ? null : Number(p.stock ?? 0),
        wholesaleStock: p.is_unlimited_wholesale_stock ? null : Number(p.wholesale_stock ?? 0),
        restaurantStock: p.is_unlimited_restaurant_stock ? null : Number(p.restaurant_stock ?? 0),
        isUnlimitedRetail: Boolean(p.is_unlimited_stock),
        isUnlimitedWholesale: Boolean(p.is_unlimited_wholesale_stock),
        isUnlimitedRestaurant: Boolean(p.is_unlimited_restaurant_stock),
        stockSort: p.is_unlimited_stock ? Number.MAX_SAFE_INTEGER : Number(p.stock ?? 0),
        unitPrice,
        inventoryValue,
        orderedQty: demand?.unitsOrdered || 0,
        orderedRevenue: demand?.revenue || 0,
        stockStatus: status,
        isActive: p.is_active !== false,
      });
    }

    // Attach category demand from orders
    analytics.catDemandMap.forEach((val, catName) => {
      if (!catStats.has(catName)) {
        catStats.set(catName, {
          name: catName,
          shortName: truncateLabel(catName, 15),
          retailStock: 0,
          wholesaleStock: 0,
          restaurantStock: 0,
          skuCount: 0,
          orderedUnits: 0,
          revenue: 0,
        });
      }
      catStats.get(catName).orderedUnits += Math.round(val.units * 100) / 100;
      catStats.get(catName).revenue += Math.round(val.revenue * 100) / 100;
    });

    const catArr = Array.from(catStats.values()).sort(
      (a, b) => (b.retailStock + b.orderedUnits) - (a.retailStock + a.orderedUnits)
    );

    const catRevPie = [...catArr]
      .filter((c) => c.revenue > 0)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 7)
      .map((c, idx) => ({
        name: c.name,
        value: Math.round(c.revenue * 100) / 100,
        color: PIE_PALETTE[idx % PIE_PALETTE.length],
      }));

    const storeRows = stores.map((s) => {
      const sid = String(s.id);
      const sku = storeSkuMap.get(sid) || { skus: 0, finiteUnits: 0 };
      const dem = analytics.storeDemandMap.get(sid) || { units: 0, revenue: 0, orders: new Set() };
      return {
        id: sid,
        name: s.name,
        shortName: truncateLabel(s.name, 16),
        skus: sku.skus,
        stockUnits: sku.finiteUnits,
        orders: dem.orders.size,
        units: Math.round(dem.units * 100) / 100,
        revenue: Math.round(dem.revenue * 100) / 100,
      };
    });

    const stockHealthPie = [
      { name: "In Stock", value: inStock, color: STOCK_STATUS_META.IN_STOCK.color },
      { name: "Low Stock", value: low, color: STOCK_STATUS_META.LOW.color },
      { name: "Out of Stock", value: out, color: STOCK_STATUS_META.OUT.color },
      { name: "Unlimited", value: unlimited, color: STOCK_STATUS_META.UNLIMITED.color },
    ].filter((d) => d.value > 0);

    return {
      inventoryRows: rows,
      stockSummary: {
        total: rows.length,
        active,
        inStock,
        low,
        out,
        unlimited,
        totalFiniteUnits,
        totalFiniteValue,
        stockHealthPie,
      },
      categoryChartData: catArr.slice(0, 8),
      categoryRevenuePie: catRevPie,
      storeChartData: storeRows,
    };
  }, [filteredProducts, analytics, stores]);

  const attentionRows = useMemo(
    () => inventoryRows.filter((r) => r.stockStatus === "OUT" || r.stockStatus === "LOW").sort((a, b) => a.stockSort - b.stockSort),
    [inventoryRows]
  );

  // ── Derived Chart Datasets ────────────────────────────────────────────────
  const topChartData = useMemo(() => {
    const metricKey = topChartMetric === "revenue" ? "revenue" : "unitsOrdered";
    return [...analytics.topOrderedList]
      .sort((a, b) => b[metricKey] - a[metricKey])
      .slice(0, 10)
      .map((item, idx) => ({
        ...item,
        shortName: `${idx + 1}. ${truncateLabel(item.fullName, 19)}`,
      }));
  }, [analytics.topOrderedList, topChartMetric]);

  const segmentPieData = useMemo(
    () => analytics.segmentSummary
      .map((s) => ({ name: s.name, value: s[segmentMetric], color: s.color }))
      .filter((d) => d.value > 0),
    [analytics.segmentSummary, segmentMetric]
  );

  const sortedStoreChartData = useMemo(
    () => [...storeChartData].sort((a, b) => b[storeMetric] - a[storeMetric]).slice(0, 8),
    [storeChartData, storeMetric]
  );

  const topProduct = analytics.topOrderedList[0] || null;

  // ── Table Sorting & Pagination ────────────────────────────────────────────
  const sortedTopRows = useMemo(() => {
    const copy = [...analytics.topOrderedList];
    const { key, dir } = topSort;
    copy.sort((a, b) => {
      const av = a[key] ?? "";
      const bv = b[key] ?? "";
      const cmp = typeof av === "string" ? av.localeCompare(bv) : Number(av) - Number(bv);
      return dir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [analytics.topOrderedList, topSort]);

  const sortedInvRows = useMemo(() => {
    const copy = [...inventoryRows];
    const { key, dir } = invSort;
    copy.sort((a, b) => {
      const av = a[key] ?? (key === "inventoryValue" ? -1 : "");
      const bv = b[key] ?? (key === "inventoryValue" ? -1 : "");
      const cmp = typeof av === "string" ? av.localeCompare(bv) : Number(av) - Number(bv);
      return dir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [inventoryRows, invSort]);

  const activeRows = activeTab === "top_ordered"
    ? sortedTopRows
    : activeTab === "attention"
      ? attentionRows
      : sortedInvRows;

  const totalPages = Math.max(1, Math.ceil(activeRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = activeRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const toggleSort = (table, key) => {
    if (table === "top") {
      setTopSort((prev) => ({ key, dir: prev.key === key && prev.dir === "desc" ? "asc" : "desc" }));
    } else {
      setInvSort((prev) => ({ key, dir: prev.key === key && prev.dir === "asc" ? "desc" : "asc" }));
    }
    setPage(1);
  };

  const resetFilters = () => {
    setPeriod("monthly");
    setCustomFrom("");
    setCustomTo("");
    setSegmentFilter("ALL");
    setCategoryFilter("ALL");
    setStoreFilter("ALL");
    setStockFilter("ALL");
    setSearch("");
    setPage(1);
  };

  const hasFilterChanges =
    segmentFilter !== "ALL" ||
    categoryFilter !== "ALL" ||
    storeFilter !== "ALL" ||
    stockFilter !== "ALL" ||
    search.trim() !== "";

  // ── Exports ───────────────────────────────────────────────────────────────
  const buildFilterSummaryText = () => {
    const parts = [`Period: ${periodLabel}`];
    if (segmentFilter !== "ALL") parts.push(`Segment: ${SEGMENT_META[segmentFilter]?.label || segmentFilter}`);
    if (categoryFilter !== "ALL") {
      const catName = categories.find((c) => String(c.id) === String(categoryFilter))?.name || categoryFilter;
      parts.push(`Category: ${catName}`);
    }
    if (storeFilter !== "ALL") {
      const stName = stores.find((s) => String(s.id) === String(storeFilter))?.name || storeFilter;
      parts.push(`Store: ${stName}`);
    }
    if (stockFilter !== "ALL") parts.push(`Stock: ${STOCK_STATUS_META[stockFilter]?.label || stockFilter}`);
    if (search.trim()) parts.push(`Search: "${search.trim()}"`);
    return parts.join(" · ");
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const summaryRows = [
      ["El-Arbol — Stock Management & Demand Report"],
      ["Generated", new Date().toLocaleString()],
      ["Filters", buildFilterSummaryText()],
      [],
      ["Metric", "Value"],
      ["Total SKUs", stockSummary.total],
      ["Active SKUs", stockSummary.active],
      ["In Stock (>10)", stockSummary.inStock],
      [`Low Stock (1–${LOW_STOCK_THRESHOLD})`, stockSummary.low],
      ["Out of Stock", stockSummary.out],
      ["Unlimited Stock", stockSummary.unlimited],
      ["Finite Retail Units", stockSummary.totalFiniteUnits],
      ["Finite Retail Stock Value (EUR)", Number(stockSummary.totalFiniteValue.toFixed(2))],
      ["Orders in Period (excl. Cancelled)", analytics.activeOrderCount],
      ["Units Ordered in Period", analytics.totalUnitsOrdered],
      ["Period Revenue (EUR)", Number(analytics.totalPeriodRevenue.toFixed(2))],
      ["Top Ordered Product", topProduct ? `${topProduct.fullName} (${topProduct.unitsOrdered} units)` : "N/A"],
    ];
    const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
    wsSummary["!cols"] = [{ wch: 36 }, { wch: 46 }];
    XLSX.utils.book_append_sheet(wb, wsSummary, "Summary");

    const topSheetRows = sortedTopRows.map((r, i) => ({
      Rank: i + 1,
      Product: r.fullName,
      Category: r.categoryName,
      Orders: r.orderCount,
      "Units Ordered": r.unitsOrdered,
      "Share %": r.sharePct,
      "Revenue (EUR)": Number(r.revenue.toFixed(2)),
      "Stock on Hand": r.isLeftoverPack ? "Pack" : (r.isUnlimitedStock ? "Unlimited" : (r.stock ?? 0)),
      Status: r.isLeftoverPack ? "Leftover Pack" : (STOCK_STATUS_META[r.stockStatus]?.label || "—"),
    }));
    const wsTop = XLSX.utils.json_to_sheet(topSheetRows.length ? topSheetRows : [{ Note: "No orders in selected period" }]);
    wsTop["!cols"] = [{ wch: 6 }, { wch: 32 }, { wch: 20 }, { wch: 9 }, { wch: 14 }, { wch: 9 }, { wch: 15 }, { wch: 14 }, { wch: 15 }];
    XLSX.utils.book_append_sheet(wb, wsTop, "Top Ordered");

    const invSheetRows = sortedInvRows.map((r) => ({
      Product: r.fullName,
      Category: r.categoryName,
      "Sub Category": r.subCategoryName,
      Stores: r.storeNames,
      "Retail Stock": formatStockCell(r.retailStock, r.isUnlimitedRetail),
      "Internal WS Stock": formatStockCell(r.wholesaleStock, r.isUnlimitedWholesale),
      "External WS Stock": formatStockCell(r.restaurantStock, r.isUnlimitedRestaurant),
      "Ordered (Period)": r.orderedQty,
      "Unit Price (EUR)": Number(r.unitPrice.toFixed(2)),
      "Stock Value (EUR)": r.inventoryValue === null ? "Unlimited" : Number(r.inventoryValue.toFixed(2)),
      Status: STOCK_STATUS_META[r.stockStatus]?.label || "—",
      Active: r.isActive ? "Yes" : "No",
    }));
    const wsInv = XLSX.utils.json_to_sheet(invSheetRows.length ? invSheetRows : [{ Note: "No products match filters" }]);
    wsInv["!cols"] = [{ wch: 32 }, { wch: 20 }, { wch: 18 }, { wch: 24 }, { wch: 13 }, { wch: 16 }, { wch: 16 }, { wch: 15 }, { wch: 15 }, { wch: 16 }, { wch: 14 }, { wch: 8 }];
    XLSX.utils.book_append_sheet(wb, wsInv, "Stock Inventory");

    const catSheetRows = categoryChartData.map((c) => ({
      Category: c.name,
      SKUs: c.skuCount,
      "Retail Stock": c.retailStock,
      "Internal WS Stock": c.wholesaleStock,
      "External WS Stock": c.restaurantStock,
      "Units Ordered": c.orderedUnits,
      "Revenue (EUR)": Number(c.revenue.toFixed(2)),
    }));
    const wsCat = XLSX.utils.json_to_sheet(catSheetRows.length ? catSheetRows : [{ Note: "No categories" }]);
    wsCat["!cols"] = [{ wch: 24 }, { wch: 8 }, { wch: 13 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 15 }];
    XLSX.utils.book_append_sheet(wb, wsCat, "Category Summary");

    XLSX.writeFile(wb, `ElArbol_Stock_Report_${period}_${formatCsvStamp()}.xlsx`);
    setExportOpen(false);
  };

  const handleExportCsv = (mode) => {
    let rows = [];
    let filename = `ElArbol_Stock_Inventory_${period}_${formatCsvStamp()}.csv`;

    if (mode === "top_ordered") {
      rows = sortedTopRows.map((r, i) => ({
        Rank: i + 1,
        Product: r.fullName,
        Category: r.categoryName,
        Orders: r.orderCount,
        "Units Ordered": r.unitsOrdered,
        "Share %": r.sharePct,
        "Revenue (EUR)": Number(r.revenue.toFixed(2)),
        "Stock on Hand": r.isLeftoverPack ? "Pack" : (r.isUnlimitedStock ? "Unlimited" : (r.stock ?? 0)),
        Status: r.isLeftoverPack ? "Leftover Pack" : (STOCK_STATUS_META[r.stockStatus]?.label || "—"),
      }));
      filename = `ElArbol_Top_Ordered_${period}_${formatCsvStamp()}.csv`;
    } else {
      const source = mode === "attention" ? attentionRows : sortedInvRows;
      rows = source.map((r) => ({
        Product: r.fullName,
        Category: r.categoryName,
        Stores: r.storeNames,
        "Retail Stock": formatStockCell(r.retailStock, r.isUnlimitedRetail),
        "Internal WS Stock": formatStockCell(r.wholesaleStock, r.isUnlimitedWholesale),
        "External WS Stock": formatStockCell(r.restaurantStock, r.isUnlimitedRestaurant),
        "Ordered (Period)": r.orderedQty,
        "Unit Price (EUR)": Number(r.unitPrice.toFixed(2)),
        "Stock Value (EUR)": r.inventoryValue === null ? "Unlimited" : Number(r.inventoryValue.toFixed(2)),
        Status: STOCK_STATUS_META[r.stockStatus]?.label || "—",
      }));
      filename = mode === "attention"
        ? `ElArbol_Low_Out_Stock_${formatCsvStamp()}.csv`
        : `ElArbol_Stock_Inventory_${period}_${formatCsvStamp()}.csv`;
    }

    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Note: "No data" }]);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setExportOpen(false);
  };

  const handlePrintPdf = () => {
    const win = window.open("", "_blank", "width=1120,height=820");
    if (!win) return;

    const topRowsHtml = sortedTopRows.slice(0, 50).map((r, i) => `
      <tr>
        <td style="text-align:center;color:#64748b">${i + 1}</td>
        <td><strong>${escHtml(r.fullName)}</strong><div style="font-size:10px;color:#64748b">${escHtml(r.categoryName)}</div></td>
        <td style="text-align:right">${r.orderCount}</td>
        <td style="text-align:right;font-weight:700">${Number(r.unitsOrdered).toLocaleString()}</td>
        <td style="text-align:right">${r.sharePct}%</td>
        <td style="text-align:right">€${fmtMoney(r.revenue)}</td>
        <td style="text-align:right">${r.isLeftoverPack ? "Pack" : (r.isUnlimitedStock ? "Unlimited" : Number(r.stock ?? 0).toLocaleString())}</td>
      </tr>
    `).join("");

    const invRowsHtml = sortedInvRows.slice(0, 200).map((r) => `
      <tr>
        <td><strong>${escHtml(r.fullName)}</strong><div style="font-size:10px;color:#64748b">${escHtml(r.categoryName)}</div></td>
        <td>${escHtml(r.storeNames)}</td>
        <td style="text-align:right;font-weight:600">${escHtml(formatStockCell(r.retailStock, r.isUnlimitedRetail))}</td>
        <td style="text-align:right">${escHtml(formatStockCell(r.wholesaleStock, r.isUnlimitedWholesale))}</td>
        <td style="text-align:right">${escHtml(formatStockCell(r.restaurantStock, r.isUnlimitedRestaurant))}</td>
        <td style="text-align:right">${Number(r.orderedQty).toLocaleString()}</td>
        <td style="text-align:right">€${fmtMoney(r.unitPrice)}</td>
        <td style="text-align:left">${escHtml(STOCK_STATUS_META[r.stockStatus]?.label || "—")}</td>
      </tr>
    `).join("");

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>El-Arbol Stock Report — ${escHtml(periodLabel)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 28px; font-size: 11px; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
    h1 { font-size: 18px; margin: 0; color: #0f172a; letter-spacing: -0.01em; }
    .sub { color: #475569; margin: 3px 0 0; font-size: 11px; }
    .meta { text-align: right; color: #475569; font-size: 10px; line-height: 1.5; }
    .kpis { display: grid; grid-template-columns: repeat(6, 1fr); border: 1px solid #cbd5e1; margin-bottom: 18px; }
    .kpi { padding: 10px 12px; border-right: 1px solid #e2e8f0; }
    .kpi:last-child { border-right: none; }
    .kpi-l { font-size: 9px; font-weight: 700; text-transform: uppercase; color: #64748b; letter-spacing: 0.04em; }
    .kpi-v { font-size: 15px; font-weight: 700; margin-top: 3px; font-variant-numeric: tabular-nums; }
    h2 { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #334155; margin: 18px 0 6px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
    th { background: #f8fafc; color: #334155; font-size: 10px; font-weight: 700; text-transform: uppercase; padding: 7px 8px; border: 1px solid #cbd5e1; text-align: left; }
    td { padding: 6px 8px; border: 1px solid #e2e8f0; font-variant-numeric: tabular-nums; }
    .ftr { margin-top: 18px; padding-top: 8px; border-top: 1px solid #cbd5e1; display: flex; justify-content: space-between; font-size: 10px; color: #64748b; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h1>El-Arbol · Stock &amp; Demand Report</h1>
      <p class="sub">${escHtml(buildFilterSummaryText())}</p>
    </div>
    <div class="meta">
      <div>Generated: ${escHtml(new Date().toLocaleString())}</div>
      <div>Orders (excl. cancelled): ${analytics.activeOrderCount}</div>
    </div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="kpi-l">Total SKUs</div><div class="kpi-v">${stockSummary.total}</div></div>
    <div class="kpi"><div class="kpi-l">In Stock</div><div class="kpi-v">${stockSummary.inStock + stockSummary.unlimited}</div></div>
    <div class="kpi"><div class="kpi-l">Low Stock</div><div class="kpi-v">${stockSummary.low}</div></div>
    <div class="kpi"><div class="kpi-l">Out of Stock</div><div class="kpi-v">${stockSummary.out}</div></div>
    <div class="kpi"><div class="kpi-l">Units Ordered</div><div class="kpi-v">${Number(analytics.totalUnitsOrdered).toLocaleString()}</div></div>
    <div class="kpi"><div class="kpi-l">Revenue</div><div class="kpi-v">€${fmtMoney(analytics.totalPeriodRevenue)}</div></div>
  </div>
  <h2>Top Ordered Products (${escHtml(periodLabel)})</h2>
  ${sortedTopRows.length > 0 ? `<table><thead><tr><th style="width:36px;text-align:center">#</th><th>Product</th><th style="text-align:right">Orders</th><th style="text-align:right">Units</th><th style="text-align:right">Share</th><th style="text-align:right">Revenue</th><th style="text-align:right">Stock</th></tr></thead><tbody>${topRowsHtml}</tbody></table>` : `<p style="color:#64748b;font-size:11px">No orders recorded in this period.</p>`}
  <h2>Stock Inventory (${sortedInvRows.length} SKUs${sortedInvRows.length > 200 ? " · first 200 shown" : ""})</h2>
  <table><thead><tr><th>Product</th><th>Stores</th><th style="text-align:right">Retail</th><th style="text-align:right">Internal WS</th><th style="text-align:right">External WS</th><th style="text-align:right">Ordered</th><th style="text-align:right">Price</th><th>Status</th></tr></thead><tbody>${invRowsHtml}</tbody></table>
  <div class="ftr"><span>El-Arbol Inventory Control</span><span>Finite Retail Stock Value: €${fmtMoney(stockSummary.totalFiniteValue)}</span></div>
  <script>window.addEventListener('load', () => { setTimeout(() => window.print(), 250); });</script>
</body>
</html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
    setExportOpen(false);
  };

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Optional section heading (used when embedded inside Analytics) */}
      {showHeader && (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pt-4 border-t border-slate-200">
          <div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <span className="text-xs text-slate-500 font-medium">{periodLabel}</span>
        </div>
      )}

      {/* Control Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-3 space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {/* Period segmented control */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap items-center border border-slate-200 rounded-md bg-slate-50 p-0.5">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => { setPeriod(opt.id); setPage(1); }}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    period === opt.id
                      ? "bg-[#00694C] text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {period === "custom" && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <CustomDatePicker
                  value={customFrom}
                  onChange={(v) => { setCustomFrom(v); setPage(1); }}
                  placeholder="From"
                />
                <span className="text-xs text-slate-400">–</span>
                <CustomDatePicker
                  value={customTo}
                  onChange={(v) => { setCustomTo(v); setPage(1); }}
                  placeholder="To"
                  align="right"
                />
              </div>
            )}

            <span className="text-[11px] font-medium text-slate-500 hidden sm:inline">
              {periodLabel}
            </span>
          </div>

          {/* Export Actions */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors cursor-pointer"
            >
              <Printer size={13} className="text-slate-500" />
              Print / PDF
            </button>

            <div className="relative" ref={exportRef}>
              <button
                type="button"
                onClick={() => setExportOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#00694C] hover:bg-[#085041] text-white text-xs font-medium transition-colors cursor-pointer"
              >
                <Download size={13} />
                Export
                <ChevronDown size={12} className={`transition-transform ${exportOpen ? "rotate-180" : ""}`} />
              </button>

              {exportOpen && (
                <div className="absolute right-0 mt-1.5 w-56 rounded-lg bg-white border border-slate-200 shadow-lg py-1 z-40">
                  <button
                    type="button"
                    onClick={handleExportExcel}
                    className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <FileSpreadsheet size={15} className="text-[#00694C] shrink-0" />
                    <div>
                      <p className="text-xs font-medium text-slate-800">Excel Report (.xlsx)</p>
                      <p className="text-[10px] text-slate-500">4 sheets: Summary, Demand, Stock, Categories</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportCsv("top_ordered")}
                    className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <FileText size={15} className="text-slate-500 shrink-0" />
                    <div>
                      <p className="text-xs font-medium text-slate-800">Top Ordered (.csv)</p>
                      <p className="text-[10px] text-slate-500">{sortedTopRows.length} items in period</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportCsv("inventory")}
                    className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <FileText size={15} className="text-slate-500 shrink-0" />
                    <div>
                      <p className="text-xs font-medium text-slate-800">Stock Inventory (.csv)</p>
                      <p className="text-[10px] text-slate-500">{sortedInvRows.length} SKUs</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportCsv("attention")}
                    className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <FileText size={15} className="text-amber-600 shrink-0" />
                    <div>
                      <p className="text-xs font-medium text-slate-800">Low / Out of Stock (.csv)</p>
                      <p className="text-[10px] text-slate-500">{attentionRows.length} items need review</p>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Filter Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 pt-2.5 border-t border-slate-100">
          <div className="relative lg:col-span-3">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search SKU, product, category…"
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md bg-white border border-slate-200 text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#00694C] focus:border-[#00694C]"
            />
          </div>

          <FilterDropdown
            className="lg:col-span-2"
            value={segmentFilter}
            onChange={(val) => { setSegmentFilter(val); setPage(1); }}
            placeholder="All Customer Types"
            options={[
              { value: "ALL", label: "All Customer Types" },
              { value: "RETAIL", label: "Retail / Guest", dot: "bg-[#00694C]" },
              { value: "WHOLESALER", label: "Internal Wholesale", dot: "bg-blue-600" },
              { value: "RESTAURANT", label: "External Wholesale", dot: "bg-amber-500" },
            ]}
          />

          <FilterDropdown
            className="lg:col-span-3"
            value={categoryFilter}
            onChange={(val) => { setCategoryFilter(val); setPage(1); }}
            placeholder="All Categories"
            options={[
              { value: "ALL", label: "All Categories", meta: categories.length || undefined },
              ...categories.map((c) => ({ value: String(c.id), label: c.name })),
            ]}
          />

          <FilterDropdown
            className="lg:col-span-2"
            value={storeFilter}
            onChange={(val) => { setStoreFilter(val); setPage(1); }}
            placeholder="All Stores"
            options={[
              { value: "ALL", label: "All Stores", meta: stores.length || undefined },
              ...stores.map((s) => ({ value: String(s.id), label: s.name })),
            ]}
          />

          <div className="lg:col-span-2 flex items-center gap-1.5">
            <FilterDropdown
              className="flex-1 min-w-0"
              align="right"
              value={stockFilter}
              onChange={(val) => { setStockFilter(val); setPage(1); }}
              placeholder="All Stock Status"
              options={[
                { value: "ALL", label: "All Stock Status" },
                { value: "IN_STOCK", label: `In Stock (> ${LOW_STOCK_THRESHOLD})`, dot: "bg-emerald-500" },
                { value: "LOW", label: `Low Stock (≤ ${LOW_STOCK_THRESHOLD})`, dot: "bg-amber-500" },
                { value: "OUT", label: "Out of Stock (0)", dot: "bg-red-500" },
                { value: "UNLIMITED", label: "Unlimited", dot: "bg-[#00694C]" },
              ]}
            />
            {(hasFilterChanges || period !== "monthly") && (
              <button
                type="button"
                onClick={resetFilters}
                title="Reset filters"
                className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
              >
                <RotateCcw size={13} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Dense Executive KPI Strip */}
      <div className="bg-white border border-slate-200 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Catalog SKUs</p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5"><SmoothNumber value={stockSummary.total} /></p>
            <p className="text-[11px] text-slate-400 mt-0.5">{stockSummary.active} active</p>
          </div>
          <div className="p-3.5">
            <p className="text-[11px] font-medium text-slate-500">In Stock</p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
              <SmoothNumber value={stockSummary.inStock + stockSummary.unlimited} delay={40} />
            </p>
            <p className="text-[11px] text-emerald-700 mt-0.5">
              {stockSummary.total > 0 ? `${Math.round(((stockSummary.inStock + stockSummary.unlimited) / stockSummary.total) * 100)}% available` : "—"}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Low / Out</p>
            <p className="text-xl font-semibold tabular-nums mt-0.5 text-slate-900">
              <span className={stockSummary.low > 0 ? "text-amber-600" : ""}><SmoothNumber value={stockSummary.low} delay={80} /></span>
              <span className="text-slate-300 mx-1">/</span>
              <span className={stockSummary.out > 0 ? "text-red-600" : ""}><SmoothNumber value={stockSummary.out} delay={100} /></span>
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">Threshold ≤ {LOW_STOCK_THRESHOLD}</p>
          </div>
          <div className="p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Stock Value</p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
              <SmoothNumber value={Math.round(stockSummary.totalFiniteValue)} prefix="€" delay={120} />
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">{stockSummary.totalFiniteUnits.toLocaleString()} finite units</p>
          </div>
          <div className="p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Units Ordered</p>
            <p className="text-xl font-semibold text-[#00694C] tabular-nums mt-0.5">
              <SmoothNumber value={analytics.totalUnitsOrdered} delay={160} />
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">{analytics.activeOrderCount} orders</p>
          </div>
          <div className="p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Period Revenue</p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
              <SmoothNumber value={Math.round(analytics.totalPeriodRevenue)} prefix="€" delay={200} />
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">Excl. cancelled</p>
          </div>
          <div className="p-3.5 col-span-2 sm:col-span-4 xl:col-span-1 border-t xl:border-t-0 border-slate-200">
            <p className="text-[11px] font-medium text-slate-500">Top Product</p>
            {topProduct ? (
              <>
                <p className="text-sm font-semibold text-slate-900 truncate mt-1" title={topProduct.fullName}>
                  {topProduct.fullName}
                </p>
                <p className="text-[11px] text-[#00694C] font-medium mt-0.5 tabular-nums">
                  {Number(topProduct.unitsOrdered).toLocaleString()} units ({topProduct.sharePct}%)
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-slate-400 mt-1">No orders</p>
                <button
                  type="button"
                  onClick={() => { setPeriod("all"); setPage(1); }}
                  className="text-[11px] font-medium text-[#00694C] hover:underline mt-0.5 cursor-pointer"
                >
                  View all time
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Charts Row 1: Order Trend (Composed Bar + Line) & Stock Health Pie */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <PanelCard
          className="xl:col-span-8"
          title={
            period === "daily"
              ? "Hourly Order Volume & Revenue"
              : period === "weekly"
                ? "Daily Order Volume & Revenue (7 Days)"
                : period === "monthly"
                  ? "Daily Order Volume & Revenue (This Month)"
                  : period === "yearly"
                    ? "Monthly Order Volume & Revenue (This Year)"
                    : "Order Volume & Revenue Trend"
          }
          subtitle={`Combined units ordered (bars) and revenue € (line) · ${periodLabel}`}
        >
          <SmoothChartViewport className="h-[260px]">
            {analytics.trendData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <ComposedChart data={analytics.trendData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="left" tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: "#2563eb" }} axisLine={false} tickLine={false} tickFormatter={fmtCompactMoney} />
                  <Tooltip content={<ReportTooltip currencyKeys={["revenue"]} />} />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar
                    yAxisId="left"
                    dataKey="units"
                    name="Units Ordered"
                    fill={COLORS.primary}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={24}
                    isAnimationActive
                    animationBegin={CHART_ANIM.begin}
                    animationDuration={CHART_ANIM.barDuration}
                    animationEasing={CHART_ANIM.easing}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="revenue"
                    name="Revenue (€)"
                    stroke={COLORS.blue}
                    strokeWidth={2}
                    dot={{ r: 2.5, fill: COLORS.blue }}
                    activeDot={{ r: 4 }}
                    isAnimationActive
                    animationBegin={180}
                    animationDuration={CHART_ANIM.lineDuration}
                    animationEasing={CHART_ANIM.easing}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No trend data for selected range</div>
            )}
          </SmoothChartViewport>
        </PanelCard>

        <PanelCard
          className="xl:col-span-4"
          title="Stock Health Distribution"
          subtitle={`Retail SKU status · Low threshold ≤ ${LOW_STOCK_THRESHOLD}`}
        >
          <PieWithBreakdown
            data={stockSummary.stockHealthPie}
            valueFormatter={(v) => `${Number(v).toLocaleString()} SKU`}
            emptyText="No products match filters"
          />
        </PanelCard>
      </div>

      {/* Charts Row 2: Top Ordered Products Bar & Customer Segment Pie */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <PanelCard
          className="xl:col-span-7"
          title="Top Ordered Products"
          subtitle={`Ranked top 10 products for ${periodLabel}`}
          action={
            <SegmentedToggle
              value={topChartMetric}
              onChange={setTopChartMetric}
              options={[
                { value: "units", label: "Units" },
                { value: "revenue", label: "Revenue" },
              ]}
            />
          }
        >
          <SmoothChartViewport className="h-[270px]">
            {isLoading ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">Loading data…</div>
            ) : topChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <BarChart data={topChartData} layout="vertical" margin={{ top: 4, right: 20, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 10, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => (topChartMetric === "revenue" ? fmtCompactMoney(v) : v)}
                  />
                  <YAxis
                    type="category"
                    dataKey="shortName"
                    width={150}
                    tick={{ fontSize: 11, fill: "#334155" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<TopProductTooltip />} cursor={{ fill: "#f8fafc" }} />
                  <Bar
                    dataKey={topChartMetric === "revenue" ? "revenue" : "unitsOrdered"}
                    name={topChartMetric === "revenue" ? "Revenue (€)" : "Units Ordered"}
                    fill={COLORS.primary}
                    radius={[0, 3, 3, 0]}
                    maxBarSize={20}
                    isAnimationActive
                    animationBegin={CHART_ANIM.begin}
                    animationDuration={CHART_ANIM.barDuration}
                    animationEasing={CHART_ANIM.easing}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-xs text-slate-400 gap-2">
                <p>No product orders recorded for {periodLabel}</p>
                {period !== "all" && (
                  <button
                    type="button"
                    onClick={() => { setPeriod("all"); setPage(1); }}
                    className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                  >
                    Switch to All Time
                  </button>
                )}
              </div>
            )}
          </SmoothChartViewport>
        </PanelCard>

        <PanelCard
          className="xl:col-span-5"
          title="Demand by Customer Segment"
          subtitle={`Retail vs Internal & External Wholesale · ${periodLabel}`}
          action={
            <SegmentedToggle
              value={segmentMetric}
              onChange={setSegmentMetric}
              options={[
                { value: "revenue", label: "Revenue" },
                { value: "units", label: "Units" },
                { value: "orders", label: "Orders" },
              ]}
            />
          }
        >
          <PieWithBreakdown
            data={segmentPieData}
            valueFormatter={(v) => (segmentMetric === "revenue" ? `€${fmtMoney(v)}` : Number(v).toLocaleString())}
            emptyText={`No segment orders in ${periodLabel}`}
          />
        </PanelCard>
      </div>

      {/* Charts Row 3: Category Stock vs Demand Bar & Category Revenue Pie */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <PanelCard
          className="xl:col-span-7"
          title="Category Stock vs. Demand"
          subtitle="Compare available inventory against period order volume by category"
          action={
            <SegmentedToggle
              value={categoryBarMetric}
              onChange={setCategoryBarMetric}
              options={[
                { value: "stock_vs_demand", label: "Stock vs Orders" },
                { value: "channels", label: "By Channel" },
              ]}
            />
          }
        >
          <SmoothChartViewport className="h-[260px]">
            {categoryChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <BarChart data={categoryChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="shortName" tick={{ fontSize: 10, fill: "#475569" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} />
                  <Tooltip content={<ReportTooltip />} cursor={{ fill: "#f8fafc" }} />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  {categoryBarMetric === "stock_vs_demand" ? (
                    <>
                      <Bar dataKey="retailStock" name="Retail Stock" fill={COLORS.slate} radius={[3, 3, 0, 0]} maxBarSize={26} isAnimationActive animationBegin={CHART_ANIM.begin} animationDuration={CHART_ANIM.barDuration} animationEasing={CHART_ANIM.easing} />
                      <Bar dataKey="orderedUnits" name="Ordered Units" fill={COLORS.primary} radius={[3, 3, 0, 0]} maxBarSize={26} isAnimationActive animationBegin={160} animationDuration={CHART_ANIM.barDuration} animationEasing={CHART_ANIM.easing} />
                    </>
                  ) : (
                    <>
                      <Bar dataKey="retailStock" name="Retail Stock" stackId="ch" fill={COLORS.primary} maxBarSize={32} isAnimationActive animationBegin={CHART_ANIM.begin} animationDuration={CHART_ANIM.barDuration} animationEasing={CHART_ANIM.easing} />
                      <Bar dataKey="wholesaleStock" name="Internal WS" stackId="ch" fill={COLORS.blue} maxBarSize={32} isAnimationActive animationBegin={150} animationDuration={CHART_ANIM.barDuration} animationEasing={CHART_ANIM.easing} />
                      <Bar dataKey="restaurantStock" name="External WS" stackId="ch" fill={COLORS.amber} radius={[3, 3, 0, 0]} maxBarSize={32} isAnimationActive animationBegin={220} animationDuration={CHART_ANIM.barDuration} animationEasing={CHART_ANIM.easing} />
                    </>
                  )}
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No category data available</div>
            )}
          </SmoothChartViewport>
        </PanelCard>

        <PanelCard
          className="xl:col-span-5"
          title="Revenue Share by Category"
          subtitle={`Top categories contributing to period revenue · ${periodLabel}`}
        >
          <PieWithBreakdown
            data={categoryRevenuePie}
            valueFormatter={(v) => `€${fmtMoney(v)}`}
            emptyText={`No category revenue in ${periodLabel}`}
          />
        </PanelCard>
      </div>

      {/* Charts Row 4: Store Coverage & Performance */}
      {storeChartData.length > 0 && (
        <PanelCard
          title="Store Inventory & Fulfillment Overview"
          subtitle="Assigned SKUs, finite stock units, and fulfillment order activity across stores"
          action={
            <SegmentedToggle
              value={storeMetric}
              onChange={setStoreMetric}
              options={[
                { value: "orders", label: "Orders" },
                { value: "revenue", label: "Revenue" },
                { value: "skus", label: "SKUs" },
                { value: "stockUnits", label: "Stock Units" },
              ]}
            />
          }
        >
          <SmoothChartViewport className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <BarChart data={sortedStoreChartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="shortName" tick={{ fontSize: 10, fill: "#475569" }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 10, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                  tickFormatter={(v) => (storeMetric === "revenue" ? fmtCompactMoney(v) : v)}
                />
                <Tooltip content={<ReportTooltip currencyKeys={["revenue"]} />} cursor={{ fill: "#f8fafc" }} />
                <Bar
                  dataKey={storeMetric}
                  name={
                    storeMetric === "revenue"
                      ? "Revenue (€)"
                      : storeMetric === "orders"
                        ? "Orders"
                        : storeMetric === "skus"
                          ? "Assigned SKUs"
                          : "Retail Stock Units"
                  }
                  fill={storeMetric === "revenue" ? COLORS.blue : COLORS.teal}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive
                  animationBegin={CHART_ANIM.begin}
                  animationDuration={CHART_ANIM.barDuration}
                  animationEasing={CHART_ANIM.easing}
                />
              </BarChart>
            </ResponsiveContainer>
          </SmoothChartViewport>
        </PanelCard>
      )}

      {/* Detailed Ledger Tables */}
      <div className="bg-white border border-slate-200 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="px-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-5 overflow-x-auto">
            {[
              { id: "top_ordered", label: "Top Ordered Products", count: sortedTopRows.length },
              { id: "inventory", label: "Stock Inventory", count: sortedInvRows.length },
              { id: "attention", label: "Low / Out of Stock", count: attentionRows.length, warn: attentionRows.length > 0 },
            ].map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => { setActiveTab(tab.id); setPage(1); }}
                  className={`py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? "border-[#00694C] text-[#00694C]"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`text-[11px] tabular-nums px-1.5 py-0.5 rounded ${
                    tab.warn && !active
                      ? "bg-amber-50 text-amber-700"
                      : active
                        ? "bg-emerald-50 text-[#00694C]"
                        : "bg-slate-100 text-slate-500"
                  }`}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => handleExportCsv(activeTab)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 my-2 sm:my-0 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer self-start sm:self-auto"
          >
            <Download size={12} className="text-slate-500" />
            Export CSV
          </button>
        </div>

        <div className="overflow-x-auto">
          {activeTab === "top_ordered" ? (
            <table className="w-full text-xs min-w-[760px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="px-4 py-2.5 text-center w-12">#</th>
                  <th className="px-4 py-2.5 text-left">
                    <button type="button" onClick={() => toggleSort("top", "fullName")} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900">
                      Product <SortIcon active={topSort.key === "fullName"} dir={topSort.dir} />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-left">Category</th>
                  <th className="px-4 py-2.5 text-right">
                    <button type="button" onClick={() => toggleSort("top", "orderCount")} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ml-auto">
                      Orders <SortIcon active={topSort.key === "orderCount"} dir={topSort.dir} />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-right">
                    <button type="button" onClick={() => toggleSort("top", "unitsOrdered")} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ml-auto">
                      Units <SortIcon active={topSort.key === "unitsOrdered"} dir={topSort.dir} />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-right">Share</th>
                  <th className="px-4 py-2.5 text-right">
                    <button type="button" onClick={() => toggleSort("top", "revenue")} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ml-auto">
                      Revenue <SortIcon active={topSort.key === "revenue"} dir={topSort.dir} />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-right">Stock</th>
                  <th className="px-4 py-2.5 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedRows.length > 0 ? pagedRows.map((row, idx) => {
                  const rank = (safePage - 1) * PAGE_SIZE + idx + 1;
                  return (
                    <tr key={row.key} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-2.5 text-center text-slate-400 tabular-nums font-medium">{rank}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {row.thumbnail ? (
                            <img src={row.thumbnail} alt="" className="w-8 h-8 rounded object-cover border border-slate-200 shrink-0" />
                          ) : (
                            <div className="w-8 h-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                              <ImageIcon size={13} className="text-slate-400" />
                            </div>
                          )}
                          <span className="font-medium text-slate-900 truncate max-w-[240px]">{row.fullName}</span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{row.categoryName}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{row.orderCount}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-slate-900">{Number(row.unitsOrdered).toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right w-32">
                        <div className="flex items-center justify-end gap-2">
                          <div className="w-12 h-1.5 bg-slate-100 rounded-sm overflow-hidden">
                            <div className="h-full bg-[#00694C]" style={{ width: `${Math.min(100, row.sharePct)}%` }} />
                          </div>
                          <span className="tabular-nums text-slate-600 w-9 text-right">{row.sharePct}%</span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium text-slate-900">€{fmtMoney(row.revenue)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                        {row.isLeftoverPack ? "Pack" : (row.isUnlimitedStock ? "Unlimited" : Number(row.stock ?? 0).toLocaleString())}
                      </td>
                      <td className="px-4 py-2.5">
                        {row.isLeftoverPack ? (
                          <span className="text-xs text-slate-500">Pack</span>
                        ) : (
                          <StatusDot status={row.stockStatus} />
                        )}
                      </td>
                    </tr>
                  );
                }) : (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                      {isLoading ? "Loading data…" : `No product orders recorded for ${periodLabel}.`}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs min-w-[920px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="px-4 py-2.5 text-left">
                    <button type="button" onClick={() => toggleSort("inv", "fullName")} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900">
                      Product <SortIcon active={invSort.key === "fullName"} dir={invSort.dir} />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-left">Category</th>
                  <th className="px-4 py-2.5 text-left">Stores</th>
                  <th className="px-4 py-2.5 text-right">
                    <button type="button" onClick={() => toggleSort("inv", "stockSort")} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ml-auto">
                      Retail <SortIcon active={invSort.key === "stockSort"} dir={invSort.dir} />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-right">Internal WS</th>
                  <th className="px-4 py-2.5 text-right">External WS</th>
                  <th className="px-4 py-2.5 text-right">
                    <button type="button" onClick={() => toggleSort("inv", "orderedQty")} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ml-auto">
                      Ordered <SortIcon active={invSort.key === "orderedQty"} dir={invSort.dir} />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-right">
                    <button type="button" onClick={() => toggleSort("inv", "unitPrice")} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ml-auto">
                      Price <SortIcon active={invSort.key === "unitPrice"} dir={invSort.dir} />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-right">
                    <button type="button" onClick={() => toggleSort("inv", "inventoryValue")} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ml-auto">
                      Value <SortIcon active={invSort.key === "inventoryValue"} dir={invSort.dir} />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedRows.length > 0 ? pagedRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {row.thumbnail ? (
                          <img src={row.thumbnail} alt="" className="w-8 h-8 rounded object-cover border border-slate-200 shrink-0" />
                        ) : (
                          <div className="w-8 h-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                            <ImageIcon size={13} className="text-slate-400" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <span className="font-medium text-slate-900 truncate block max-w-[230px]">{row.fullName}</span>
                          {!row.isActive && <span className="text-[10px] text-slate-400">Inactive</span>}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{row.categoryName}</td>
                    <td className="px-4 py-2.5 text-slate-600 max-w-[160px] truncate" title={row.storeNames}>{row.storeNames}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatStockCell(row.retailStock, row.isUnlimitedRetail)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-600 whitespace-nowrap">
                      {formatStockCell(row.wholesaleStock, row.isUnlimitedWholesale)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-600 whitespace-nowrap">
                      {formatStockCell(row.restaurantStock, row.isUnlimitedRestaurant)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-medium text-[#00694C]">
                      {Number(row.orderedQty).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-700 whitespace-nowrap">
                      €{fmtMoney(row.unitPrice)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {row.inventoryValue === null ? "—" : `€${fmtMoney(row.inventoryValue)}`}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusDot status={row.stockStatus} />
                    </td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                      {isLoading
                        ? "Loading inventory…"
                        : activeTab === "attention"
                          ? "All filtered products are adequately stocked."
                          : "No products match the selected filters."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        {activeRows.length > PAGE_SIZE && (
          <div className="px-4 py-2.5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
            <span className="tabular-nums">
              {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, activeRows.length)} of {activeRows.length}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer font-medium text-slate-700"
              >
                Previous
              </button>
              <span className="px-2 tabular-nums font-medium text-slate-700">{safePage} / {totalPages}</span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer font-medium text-slate-700"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
