"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import useSWR from "swr";
import { motion } from "framer-motion";
import {
  Euro, ShoppingCart, Users, Package, Loader2, Store, MapPin, Archive,
  Tag, UserCircle, ShieldCheck, Briefcase, Clock, BadgeCheck, UserX,
  RefreshCw, ArrowUpRight, Plus, BarChart3, Layers, TrendingUp,
  CreditCard, CheckCircle2, Truck, Hourglass, XCircle,
} from "lucide-react";
import {
  AreaChart, Area, BarChart, Bar, Cell, PieChart, Pie,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import { fetchAdminDashboardStats } from "@/app/dashboard/_lib/auth";
import {
  ordersService, storesService, leftoverPacksService, offersService,
} from "@/app/dashboard/_lib/services";
import {
  SmoothNumber, SmoothChartViewport, SmoothProgressBar, SILK_EASE, CHART_ANIM,
} from "@/app/dashboard/_components/SmoothViz";

// ── Design Palette (Clean Enterprise El-Árbol) ───────────────────────────────
const BRAND = "#00694C";
const STATUS_META = {
  PENDING:    { label: "Pending",    color: "#d97706", bg: "bg-amber-50",   text: "text-amber-700",   border: "border-amber-200",   icon: Hourglass },
  PROCESSING: { label: "Processing", color: "#2563eb", bg: "bg-blue-50",    text: "text-blue-700",    border: "border-blue-200",    icon: Layers },
  SHIPPED:    { label: "Shipped",    color: "#4f46e5", bg: "bg-indigo-50",  text: "text-indigo-700",  border: "border-indigo-200",  icon: Truck },
  DELIVERED:  { label: "Delivered",  color: "#00694C", bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200", icon: CheckCircle2 },
  CANCELLED:  { label: "Cancelled",  color: "#dc2626", bg: "bg-red-50",     text: "text-red-700",     border: "border-red-200",     icon: XCircle },
};

const SEGMENT_META = {
  RETAIL:     { label: "Customer / Guest",   color: "#3b82f6", badge: "bg-slate-100 text-slate-700" },
  WHOLESALER: { label: "Internal Wholesale", color: "#00694C", badge: "bg-emerald-50 text-[#00694C]" },
  RESTAURANT: { label: "External Wholesale", color: "#d97706", badge: "bg-amber-50 text-amber-800" },
};

const PAYMENT_COLORS = ["#00694C", "#2563eb", "#d97706", "#64748b", "#7c3aed"];

const PERIOD_OPTIONS = [
  { id: "7d",  label: "7D",  days: 7 },
  { id: "14d", label: "14D", days: 14 },
  { id: "30d", label: "30D", days: 30 },
  { id: "all", label: "All", days: null },
];

const CARD_VARIANTS = {
  hidden: { opacity: 0, y: 12 },
  show: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.56, delay: Math.min(i * 0.045, 0.32), ease: SILK_EASE },
  }),
};

function getOrderSegment(order) {
  const ut = String(order?.user_type || order?.wholesale_user?.user_type || "").toUpperCase();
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

function fmtCurrency(val, decimals = 0) {
  return `€${Number(val || 0).toLocaleString("en-IE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function formatPaymentLabel(raw) {
  const s = String(raw || "unknown").toLowerCase();
  if (s === "tpv") return "TPV";
  if (s === "cash") return "Cash";
  if (s === "card") return "Card";
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

// ── Clean Custom Recharts Tooltip ────────────────────────────────────────────
function ChartTooltip({ active, payload, label, currency = false }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-slate-900 text-white rounded-lg px-3 py-2 shadow-xl border border-slate-700/80 text-xs">
      {label && <p className="font-semibold text-slate-300 mb-1">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-200">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: entry.color || entry.payload?.color || BRAND }}
              />
              {entry.name}
            </span>
            <span className="font-bold tabular-nums text-white">
              {currency || entry.dataKey === "revenue" || entry.dataKey === "valueEur"
                ? fmtCurrency(entry.value, 2)
                : Number(entry.value || 0).toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Compact Sparkline for KPI Cards ──────────────────────────────────────────
function MiniSparkline({ data, color = BRAND, dataKey = "v" }) {
  if (!data || data.length < 2) return null;
  return (
    <div className="h-8 w-20 shrink-0 hidden sm:block">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
        <AreaChart data={data} margin={{ top: 2, right: 1, left: 1, bottom: 1 }}>
          <Area
            type="monotone"
            dataKey={dataKey}
            stroke={color}
            strokeWidth={1.75}
            fill={color}
            fillOpacity={0.12}
            isAnimationActive
            animationDuration={CHART_ANIM.sparkDuration}
            animationEasing={CHART_ANIM.easing}
            animationBegin={180}
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function DashboardHomePage() {
  const [period, setPeriod] = useState("14d");
  const [trendMetric, setTrendMetric] = useState("revenue"); // "revenue" | "orders"
  const [storeTab, setStoreTab] = useState("all"); // "all" | "active" | "offline"
  const [refreshing, setRefreshing] = useState(false);

  const { data: rawStats, isLoading: statsLoading, mutate: mutateStats } = useSWR(
    "admin-dashboard-stats",
    fetchAdminDashboardStats,
    { revalidateOnFocus: false }
  );
  const { data: ordersRaw, isLoading: ordersLoading, mutate: mutateOrders } = useSWR(
    "dash-recent-orders",
    () => ordersService.list({ ordering: "-ordered_at" }),
    { revalidateOnFocus: false }
  );
  const { data: storesRaw, mutate: mutateStores } = useSWR(
    "dash-stores",
    () => storesService.list(),
    { revalidateOnFocus: false }
  );
  const { data: leftoverPacksData, mutate: mutatePacks } = useSWR(
    "dash-leftover-packs",
    () => leftoverPacksService.list(),
    { revalidateOnFocus: false }
  );
  const { data: offersRaw, mutate: mutateOffers } = useSWR(
    "dash-offers",
    () => offersService.list(),
    { revalidateOnFocus: false }
  );

  const stats = rawStats?.statistics || rawStats || {};
  const allOrders = useMemo(
    () => (Array.isArray(ordersRaw) ? ordersRaw : ordersRaw?.results || []),
    [ordersRaw]
  );
  const allStores = useMemo(
    () => (Array.isArray(storesRaw) ? storesRaw : storesRaw?.results || []),
    [storesRaw]
  );
  const leftoverPacks = useMemo(
    () => (Array.isArray(leftoverPacksData) ? leftoverPacksData : leftoverPacksData?.results || []),
    [leftoverPacksData]
  );
  const allOffers = useMemo(
    () => (Array.isArray(offersRaw) ? offersRaw : offersRaw?.results || []),
    [offersRaw]
  );

  const handleRefreshAll = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        mutateStats(),
        mutateOrders(),
        mutateStores(),
        mutatePacks(),
        mutateOffers(),
      ]);
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  };

  // ── Filter Orders by Selected Period ────────────────────────────────────────
  const periodDays = PERIOD_OPTIONS.find((p) => p.id === period)?.days ?? null;

  const periodOrders = useMemo(() => {
    if (!periodDays) return allOrders;
    const cutoff = new Date();
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - (periodDays - 1));
    return allOrders.filter((o) => {
      const dt = new Date(o.ordered_at || o.created_at);
      return !isNaN(dt) && dt >= cutoff;
    });
  }, [allOrders, periodDays]);

  // ── Core Dynamic Metrics & Visualizations ───────────────────────────────────
  const {
    periodRevenue,
    periodOrdersCount,
    avgOrderValue,
    fulfillmentRate,
    trendSeries,
    statusSeries,
    segmentSeries,
    paymentSeries,
    pipelineSteps,
    availableLeftoverPacks,
    soldLeftoverPacks,
    activeOffersCount,
    revSpark,
    ordSpark,
  } = useMemo(() => {
    let revSum = 0;
    const statusMap = { PENDING: 0, PROCESSING: 0, SHIPPED: 0, DELIVERED: 0, CANCELLED: 0 };
    const segMap = {
      RETAIL:     { key: "RETAIL",     ...SEGMENT_META.RETAIL,     orders: 0, revenue: 0 },
      WHOLESALER: { key: "WHOLESALER", ...SEGMENT_META.WHOLESALER, orders: 0, revenue: 0 },
      RESTAURANT: { key: "RESTAURANT", ...SEGMENT_META.RESTAURANT, orders: 0, revenue: 0 },
    };
    const payMap = {};

    periodOrders.forEach((o) => {
      const st = String(o.status || "PENDING").toUpperCase();
      if (statusMap[st] !== undefined) statusMap[st] += 1;
      else statusMap[st] = 1;

      const amt = Number(o.total_amount || 0);
      if (st !== "CANCELLED") revSum += amt;

      const seg = getOrderSegment(o);
      segMap[seg].orders += 1;
      if (st !== "CANCELLED") segMap[seg].revenue += amt;

      const pm = formatPaymentLabel(o.payment?.payment_method || o.payment_method);
      if (!payMap[pm]) payMap[pm] = { name: pm, count: 0, revenue: 0 };
      payMap[pm].count += 1;
      if (st !== "CANCELLED") payMap[pm].revenue += amt;
    });

    const nonCancelledCount = Math.max(0, periodOrders.length - (statusMap.CANCELLED || 0));
    const aov = nonCancelledCount > 0 ? revSum / nonCancelledCount : 0;
    const fRate = nonCancelledCount > 0 ? Math.round(((statusMap.DELIVERED || 0) / nonCancelledCount) * 100) : 0;

    // Build daily / monthly trend series
    const buckets = new Map();
    if (periodDays) {
      const now = new Date();
      for (let i = periodDays - 1; i >= 0; i -= 1) {
        const d = new Date(now);
        d.setHours(0, 0, 0, 0);
        d.setDate(d.getDate() - i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const label = d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
        buckets.set(key, { key, label, orders: 0, revenue: 0 });
      }
      periodOrders.forEach((o) => {
        const d = new Date(o.ordered_at || o.created_at);
        if (isNaN(d)) return;
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const b = buckets.get(key);
        if (b) {
          b.orders += 1;
          if (String(o.status || "").toUpperCase() !== "CANCELLED") {
            b.revenue += Number(o.total_amount || 0);
          }
        }
      });
    } else {
      // "All" -> group by YYYY-MM sorted ascending
      const sortedOrders = [...periodOrders].sort(
        (a, b) => new Date(a.ordered_at || a.created_at) - new Date(b.ordered_at || b.created_at)
      );
      sortedOrders.forEach((o) => {
        const d = new Date(o.ordered_at || o.created_at);
        if (isNaN(d)) return;
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        const label = d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
        if (!buckets.has(key)) buckets.set(key, { key, label, orders: 0, revenue: 0 });
        const b = buckets.get(key);
        b.orders += 1;
        if (String(o.status || "").toUpperCase() !== "CANCELLED") {
          b.revenue += Number(o.total_amount || 0);
        }
      });
    }

    const tSeries = Array.from(buckets.values()).map((b) => ({
      ...b,
      revenue: Math.round((b.revenue + Number.EPSILON) * 100) / 100,
    }));

    const stSeries = Object.entries(STATUS_META)
      .map(([key, meta]) => ({
        key,
        name: meta.label,
        value: statusMap[key] || 0,
        color: meta.color,
      }))
      .filter((s) => s.value > 0);

    const segArr = Object.values(segMap).map((s) => ({
      ...s,
      revenue: Math.round((s.revenue + Number.EPSILON) * 100) / 100,
      shareOrders: periodOrders.length > 0 ? Math.round((s.orders / periodOrders.length) * 100) : 0,
      shareRev: revSum > 0 ? Math.round((s.revenue / revSum) * 100) : 0,
    }));

    const payArr = Object.values(payMap)
      .sort((a, b) => b.count - a.count)
      .map((p, i) => ({
        ...p,
        revenue: Math.round((p.revenue + Number.EPSILON) * 100) / 100,
        color: PAYMENT_COLORS[i % PAYMENT_COLORS.length],
        pct: periodOrders.length > 0 ? Math.round((p.count / periodOrders.length) * 100) : 0,
      }));

    const pSteps = ["PENDING", "PROCESSING", "SHIPPED", "DELIVERED"].map((st) => ({
      key: st,
      label: STATUS_META[st].label,
      color: STATUS_META[st].color,
      count: statusMap[st] || 0,
      pct: nonCancelledCount > 0 ? Math.round(((statusMap[st] || 0) / nonCancelledCount) * 100) : 0,
    }));

    let availPacks = 0;
    leftoverPacks.forEach((p) => { availPacks += Number(p.stock || 0); });
    let soldPacks = 0;
    allOrders.forEach((o) => {
      (o.items || []).forEach((it) => {
        if (it.leftover_pack) soldPacks += Number(it.quantity || 1);
      });
    });

    const tail = tSeries.slice(-10);
    return {
      periodRevenue: Math.round((revSum + Number.EPSILON) * 100) / 100,
      periodOrdersCount: periodOrders.length,
      avgOrderValue: aov,
      fulfillmentRate: fRate,
      trendSeries: tSeries,
      statusSeries: stSeries,
      segmentSeries: segArr,
      paymentSeries: payArr,
      pipelineSteps: pSteps,
      availableLeftoverPacks: availPacks,
      soldLeftoverPacks: soldPacks,
      activeOffersCount: allOffers.filter((o) => o.is_active !== false).length,
      revSpark: tail.map((x) => ({ v: x.revenue })),
      ordSpark: tail.map((x) => ({ v: x.orders })),
    };
  }, [periodOrders, periodDays, leftoverPacks, allOrders, allOffers]);

  const activeStores = allStores.filter((s) => s.is_active);
  const inactiveStores = allStores.filter((s) => !s.is_active);
  const displayedStores =
    storeTab === "active" ? activeStores : storeTab === "offline" ? inactiveStores : allStores;
  const recentOrders = periodOrders.slice(0, 7);

  const userSegments = [
    { label: "Customers", value: Number(stats?.total_customers || 0), icon: UserCircle, color: "#2563eb", softBg: "bg-blue-50 text-blue-600" },
    { label: "Wholesale", value: Number(stats?.total_wholesale || 0), icon: Users, color: "#00694C", softBg: "bg-emerald-50 text-[#00694C]", sub: `${Number(stats?.wholesale_approved || 0)} approved · ${Number(stats?.wholesale_pending || 0)} pending` },
    { label: "Sellers",   value: Number(stats?.total_sellers || 0),   icon: Briefcase, color: "#4f46e5", softBg: "bg-indigo-50 text-indigo-600" },
    { label: "Admins",    value: Number(stats?.total_admins || 0),    icon: ShieldCheck, color: "#be123c", softBg: "bg-rose-50 text-rose-600" },
  ];

  const topStaff = stats?.top_staff || [];
  const maxStaffTasks = Math.max(1, ...topStaff.map((s) => Number(s.completed_tasks || 0)));

  return (
    <div className="p-3 sm:p-5 lg:p-6 bg-[#f8fafc] min-h-full w-full min-w-0 space-y-5">
      {/* ── Executive Header Bar ──────────────────────────────────────────── */}
      <motion.div
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col lg:flex-row lg:items-center justify-between gap-3"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Dashboard Overview
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-[10px] font-bold text-[#00694C] uppercase tracking-wider">
              <span className="relative flex h-1.5 w-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#00694C]" />
              </span>
              Live
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Real-time sales, fulfillment pipeline, wholesale mix, and team activity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Period Switcher */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/70 border border-slate-200">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`relative px-2.5 sm:px-3 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                  period === opt.id
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRefreshAll}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
            title="Refresh metrics"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-[#00694C]" : "text-slate-500"}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <Link
            href="/dashboard/stock-management"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 no-underline transition-colors"
          >
            <BarChart3 className="w-3.5 h-3.5 text-[#00694C]" />
            <span className="hidden sm:inline">Stock Report</span>
          </Link>

          <Link
            href="/dashboard/orders"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00694C] hover:bg-[#085041] text-white text-xs font-semibold no-underline shadow-xs transition-colors"
          >
            <Plus className="w-3.5 h-3.5" /> Orders
          </Link>
        </div>
      </motion.div>

      {/* ── Primary KPI Strip (6 Animated Cards) ──────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
        {[
          {
            label: `Revenue (${period.toUpperCase()})`,
            value: periodRevenue,
            prefix: "€",
            decimals: 2,
            sub: `Delivered total: ${fmtCurrency(stats?.total_revenue, 2)}`,
            icon: Euro,
            accent: "#00694C",
            iconBg: "bg-emerald-50 text-[#00694C]",
            href: "/dashboard/analytics",
            spark: revSpark,
          },
          {
            label: "Pending Amount",
            value: Number(stats?.total_pending_amount || 0),
            prefix: "€",
            decimals: 0,
            sub: `${Number(stats?.pending_orders || 0)} pending orders`,
            icon: Clock,
            accent: "#d97706",
            iconBg: "bg-amber-50 text-amber-600",
            href: "/dashboard/orders",
          },
          {
            label: `Orders (${period.toUpperCase()})`,
            value: periodOrdersCount,
            decimals: 0,
            sub: `Avg: ${fmtCurrency(avgOrderValue, 2)} · ${fulfillmentRate}% delivered`,
            icon: ShoppingCart,
            accent: "#2563eb",
            iconBg: "bg-blue-50 text-blue-600",
            href: "/dashboard/orders",
            spark: ordSpark,
          },
          {
            label: "Catalog Products",
            value: Number(stats?.total_products || 0),
            decimals: 0,
            sub: `${activeOffersCount} active offers`,
            icon: Package,
            accent: "#4f46e5",
            iconBg: "bg-indigo-50 text-indigo-600",
            href: "/dashboard/products",
          },
          {
            label: "Registered Users",
            value: Number(stats?.total_users || 0),
            decimals: 0,
            sub: `${Number(stats?.wholesale_approved || 0)} wholesale approved`,
            icon: Users,
            accent: "#0f766e",
            iconBg: "bg-teal-50 text-teal-700",
            href: "/dashboard/users",
          },
          {
            label: "Leftover Packs",
            value: leftoverPacks.length,
            decimals: 0,
            sub: `${availableLeftoverPacks} in stock · ${soldLeftoverPacks} sold`,
            icon: Archive,
            accent: "#64748b",
            iconBg: "bg-slate-100 text-slate-600",
            href: "/dashboard/leftover-packs",
          },
        ].map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <motion.div
              key={kpi.label}
              custom={idx}
              initial="hidden"
              animate="show"
              variants={CARD_VARIANTS}
              className="min-w-0"
            >
              <Link
                href={kpi.href}
                className="group flex flex-col justify-between h-full bg-white rounded-xl border border-slate-200/90 hover:border-[#00694C]/40 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-md transition-all no-underline min-w-0"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className={`w-8 h-8 rounded-lg ${kpi.iconBg} flex items-center justify-center shrink-0`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#00694C] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0" />
                </div>

                <div className="mt-3 flex items-end justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-slate-500 truncate">{kpi.label}</p>
                    <p className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mt-0.5 truncate">
                      {statsLoading && kpi.prefix === "€" && kpi.value === 0 ? (
                        <span className="inline-block w-16 h-6 bg-slate-100 rounded animate-pulse" />
                      ) : (
                        <SmoothNumber
                          value={kpi.value}
                          prefix={kpi.prefix || ""}
                          decimals={kpi.decimals}
                          duration={1150}
                          delay={idx * 45}
                          immediate
                        />
                      )}
                    </p>
                  </div>
                  {kpi.spark && <MiniSparkline data={kpi.spark} color={kpi.accent} />}
                </div>

                <p className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500 truncate">
                  {kpi.sub}
                </p>
              </Link>
            </motion.div>
          );
        })}
      </div>

      {/* ── Main Visualization Row: Revenue/Orders Trend + Status Donut ───── */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Trend Chart */}
        <motion.div
          custom={2}
          initial="hidden"
          animate="show"
          variants={CARD_VARIANTS}
          className="xl:col-span-8 bg-white rounded-xl border border-slate-200/90 p-4 sm:p-5 min-w-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#00694C]" />
                {trendMetric === "revenue" ? "Revenue Trend" : "Order Volume Trend"}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {period === "all"
                  ? "Monthly performance across all recorded orders"
                  : `Daily performance over the last ${periodDays} days`}
              </p>
            </div>
            <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200/80">
              {[
                { id: "revenue", label: "Revenue (€)" },
                { id: "orders",  label: "Orders" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setTrendMetric(m.id)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer transition-all ${
                    trendMetric === m.id
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <SmoothChartViewport immediate delay={0.08} className="h-64 sm:h-72">
            {ordersLoading ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400 gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading chart…
              </div>
            ) : trendSeries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No order data for this period.
              </div>
            ) : trendMetric === "revenue" ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <AreaChart data={trendSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="overviewRevFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#00694C" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#00694C" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={18}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `€${v}`}
                  />
                  <Tooltip content={<ChartTooltip currency />} />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    name="Revenue"
                    stroke="#00694C"
                    strokeWidth={2.5}
                    fill="url(#overviewRevFill)"
                    isAnimationActive
                    animationBegin={CHART_ANIM.begin}
                    animationDuration={CHART_ANIM.areaDuration}
                    animationEasing={CHART_ANIM.easing}
                    activeDot={{ r: 5, fill: "#00694C", stroke: "#fff", strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <BarChart data={trendSeries} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={18}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: "#f1f5f9" }} />
                  <Bar
                    dataKey="orders"
                    name="Orders"
                    fill="#2563eb"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={36}
                    isAnimationActive
                    animationBegin={CHART_ANIM.begin}
                    animationDuration={CHART_ANIM.barDuration}
                    animationEasing={CHART_ANIM.easing}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </SmoothChartViewport>
        </motion.div>

        {/* Order Status Donut */}
        <motion.div
          custom={3}
          initial="hidden"
          animate="show"
          variants={CARD_VARIANTS}
          className="xl:col-span-4 bg-white rounded-xl border border-slate-200/90 p-4 sm:p-5 min-w-0 flex flex-col justify-between shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div>
            <h2 className="text-sm font-bold text-slate-900">Order Status Mix</h2>
            <p className="text-xs text-slate-500 mt-0.5">Distribution in selected window</p>
          </div>

          <div className="relative h-48 sm:h-52 w-full my-2 min-w-0">
            {statusSeries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No orders yet
              </div>
            ) : (
              <>
                <SmoothChartViewport immediate delay={0.14} className="h-48 sm:h-52">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <PieChart>
                      <Pie
                        data={statusSeries}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius="62%"
                        outerRadius="86%"
                        paddingAngle={2}
                        stroke="none"
                        isAnimationActive
                        animationBegin={140}
                        animationDuration={CHART_ANIM.pieDuration}
                        animationEasing={CHART_ANIM.easing}
                      >
                        {statusSeries.map((entry) => (
                          <Cell key={entry.key} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip content={<ChartTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                </SmoothChartViewport>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-2xl font-bold text-slate-900 tabular-nums leading-none">
                    <SmoothNumber value={periodOrdersCount} duration={1100} immediate />
                  </span>
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mt-1">
                    Orders
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="space-y-1.5 pt-2 border-t border-slate-100">
            {statusSeries.map((s) => {
              const pct = periodOrdersCount > 0 ? Math.round((s.value / periodOrdersCount) * 100) : 0;
              return (
                <div key={s.key} className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-slate-700 font-medium">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: s.color }} />
                    {s.name}
                  </span>
                  <span className="tabular-nums text-slate-500">
                    <strong className="text-slate-900">{s.value}</strong> · {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        </motion.div>
      </div>

      {/* ── Secondary Visualizations: Segment Mix + Pipeline + Payment Mix ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Revenue by Customer Segment */}
        <motion.div
          custom={4}
          initial="hidden"
          animate="show"
          variants={CARD_VARIANTS}
          className="bg-white rounded-xl border border-slate-200/90 p-4 sm:p-5 min-w-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Channel Revenue</h3>
              <p className="text-xs text-slate-500 mt-0.5">Customer vs Wholesale share</p>
            </div>
            <Tag className="w-4 h-4 text-slate-400 shrink-0" />
          </div>

          <div className="space-y-4">
            {segmentSeries.map((seg) => (
              <div key={seg.key}>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-slate-800">{seg.label}</span>
                  <span className="tabular-nums font-bold text-slate-900">{fmtCurrency(seg.revenue, 2)}</span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <SmoothProgressBar
                    pct={Math.max(seg.revenue > 0 ? 4 : 0, seg.shareRev)}
                    color={seg.color}
                    className="h-full rounded-full"
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1 tabular-nums">
                  <span>{seg.orders} order{seg.orders !== 1 ? "s" : ""}</span>
                  <span>{seg.shareRev}% of revenue</span>
                </div>
              </div>
            ))}
          </div>
        </motion.div>

        {/* Fulfillment Pipeline */}
        <motion.div
          custom={5}
          initial="hidden"
          animate="show"
          variants={CARD_VARIANTS}
          className="bg-white rounded-xl border border-slate-200/90 p-4 sm:p-5 min-w-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Fulfillment Pipeline</h3>
              <p className="text-xs text-slate-500 mt-0.5">Active order progress stages</p>
            </div>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-[#00694C] tabular-nums">
              {fulfillmentRate}% done
            </span>
          </div>

          <div className="space-y-3.5">
            {pipelineSteps.map((step) => {
              const Icon = STATUS_META[step.key].icon;
              return (
                <div key={step.key}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="flex items-center gap-1.5 font-medium text-slate-700">
                      <Icon className="w-3.5 h-3.5" style={{ color: step.color }} />
                      {step.label}
                    </span>
                    <span className="tabular-nums text-slate-500">
                      <strong className="text-slate-900">{step.count}</strong> ({step.pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <SmoothProgressBar
                      pct={step.count > 0 ? Math.max(4, step.pct) : 0}
                      color={step.color}
                      duration={0.9}
                      className="h-full rounded-full"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </motion.div>

        {/* Payment Method Mix */}
        <motion.div
          custom={6}
          initial="hidden"
          animate="show"
          variants={CARD_VARIANTS}
          className="bg-white rounded-xl border border-slate-200/90 p-4 sm:p-5 min-w-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Payment Methods</h3>
              <p className="text-xs text-slate-500 mt-0.5">Order count &amp; collected value</p>
            </div>
            <CreditCard className="w-4 h-4 text-slate-400 shrink-0" />
          </div>

          {paymentSeries.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">No payments in this period</div>
          ) : (
            <div className="space-y-3">
              {paymentSeries.slice(0, 5).map((p) => (
                <div key={p.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">{p.name}</span>
                    <span className="tabular-nums text-slate-500">
                      <strong className="text-slate-900">{fmtCurrency(p.revenue, 2)}</strong> · {p.count} ({p.pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <SmoothProgressBar
                      pct={Math.max(4, p.pct)}
                      color={p.color}
                      duration={0.9}
                      className="h-full rounded-full"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </motion.div>
      </div>

      {/* ── People Row: User Demographics + Staff Performance ─────────────── */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <motion.div
          custom={7}
          initial="hidden"
          animate="show"
          variants={CARD_VARIANTS}
          className="xl:col-span-6 bg-white rounded-xl border border-slate-200/90 overflow-hidden min-w-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">User Demographics</h3>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 font-medium">
              <UserX className="w-3.5 h-3.5 text-slate-400" />
              {Number(stats?.inactive_users || 0)} inactive
            </span>
          </div>

          <div className="grid grid-cols-2 divide-x divide-y divide-slate-100">
            {userSegments.map((seg) => {
              const Icon = seg.icon;
              return (
                <div key={seg.label} className="p-4 hover:bg-slate-50/70 transition-colors min-w-0">
                  <div className="flex items-center gap-3">
                    <div className={`w-9 h-9 rounded-lg ${seg.softBg} flex items-center justify-center shrink-0`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-slate-500 truncate">{seg.label}</p>
                      <p className="text-xl font-bold text-slate-900 tabular-nums leading-tight">
                        <SmoothNumber value={seg.value} />
                      </p>
                    </div>
                  </div>
                  {seg.sub && (
                    <p className="text-[11px] text-slate-500 mt-2 truncate">{seg.sub}</p>
                  )}
                </div>
              );
            })}
          </div>
        </motion.div>

        <motion.div
          custom={8}
          initial="hidden"
          animate="show"
          variants={CARD_VARIANTS}
          className="xl:col-span-6 bg-white rounded-xl border border-slate-200/90 overflow-hidden min-w-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <BadgeCheck className="w-4 h-4 text-[#00694C]" /> Staff Performance
            </h3>
            <Link href="/dashboard/staff" className="text-xs font-semibold text-[#00694C] hover:underline no-underline">
              {Number(stats?.total_staff || 0)} staff →
            </Link>
          </div>

          <div className="p-4 space-y-3">
            {topStaff.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">No staff performance data yet.</p>
            ) : (
              topStaff.map((staff, idx) => {
                const tasks = Number(staff.completed_tasks || 0);
                const pct = Math.round((tasks / maxStaffTasks) * 100);
                return (
                  <div key={staff.id || idx} className="flex items-center gap-3 min-w-0">
                    <span className={`w-6 h-6 rounded-md text-[11px] font-bold flex items-center justify-center shrink-0 ${
                      idx === 0 ? "bg-amber-100 text-amber-800" : idx === 1 ? "bg-slate-200 text-slate-700" : "bg-orange-100 text-orange-800"
                    }`}>
                      {idx + 1}
                    </span>
                    {staff.photo ? (
                      <img src={staff.photo} alt={staff.name} className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0" />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-xs shrink-0">
                        {(staff.name || "S").charAt(0)}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900 truncate">{staff.name}</span>
                        <span className="font-bold text-[#00694C] tabular-nums shrink-0">{tasks} tasks</span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate mb-1">{staff.role}</p>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <SmoothProgressBar
                          pct={Math.max(tasks > 0 ? 6 : 0, pct)}
                          delay={idx * 0.08}
                          duration={0.9}
                          className="h-full rounded-full bg-[#00694C]"
                        />
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </motion.div>
      </div>

      {/* ── Bottom Row: Store Locations + Recent Orders ───────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <motion.div
          custom={9}
          initial="hidden"
          animate="show"
          variants={CARD_VARIANTS}
          className="lg:col-span-4 bg-white rounded-xl border border-slate-200/90 overflow-hidden flex flex-col min-w-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Store className="w-4 h-4 text-[#00694C]" /> Store Locations
            </h2>
            <div className="inline-flex p-0.5 rounded-md bg-slate-100 text-[10px] font-semibold">
              {[
                { id: "all", label: `All (${allStores.length})` },
                { id: "active", label: `Live (${activeStores.length})` },
                { id: "offline", label: `Off (${inactiveStores.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setStoreTab(t.id)}
                  className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                    storeTab === t.id ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 divide-y divide-slate-100">
            {!storesRaw ? (
              <div className="py-12 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-300" /></div>
            ) : displayedStores.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">No stores in this view.</div>
            ) : (
              displayedStores.slice(0, 5).map((store) => (
                <div key={store.id} className="px-4 sm:px-5 py-3 flex items-center gap-3 hover:bg-slate-50/70 transition-colors">
                  {store.image ? (
                    <img src={store.image} alt={store.name} className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0" />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center border border-slate-200 shrink-0">
                      <Store className="w-4 h-4 text-slate-400" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{store.name}</p>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5 truncate">
                      <MapPin className="w-3 h-3 shrink-0 text-slate-400" /> {store.city || "—"}
                    </p>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                    store.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                  }`}>
                    {store.is_active ? "Active" : "Offline"}
                  </span>
                </div>
              ))
            )}
          </div>

          {allStores.length > 5 && (
            <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/60 text-center">
              <Link href="/dashboard/stores" className="text-xs font-semibold text-[#00694C] hover:underline no-underline">
                View all {allStores.length} stores →
              </Link>
            </div>
          )}
        </motion.div>

        {/* Recent Orders */}
        <motion.div
          custom={10}
          initial="hidden"
          animate="show"
          variants={CARD_VARIANTS}
          className="lg:col-span-8 bg-white rounded-xl border border-slate-200/90 overflow-hidden flex flex-col min-w-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-[#00694C]" /> Recent Orders
            </h2>
            <Link href="/dashboard/orders" className="text-xs font-semibold text-[#00694C] hover:underline no-underline">
              View all orders →
            </Link>
          </div>

          <div className="overflow-x-auto w-full flex-1">
            {ordersLoading ? (
              <div className="py-16 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-300" /></div>
            ) : (
              <table className="w-full min-w-[600px] text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500">
                    <th className="px-4 py-2.5 text-left">Order #</th>
                    <th className="px-4 py-2.5 text-left">Customer</th>
                    <th className="px-4 py-2.5 text-left">Channel</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5 text-left">Status</th>
                    <th className="px-4 py-2.5 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentOrders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                        No orders in selected period.
                      </td>
                    </tr>
                  ) : (
                    recentOrders.map((order) => {
                      const stKey = String(order.status || "PENDING").toUpperCase();
                      const sc = STATUS_META[stKey] || STATUS_META.PENDING;
                      const seg = getOrderSegment(order);
                      const segMeta = SEGMENT_META[seg];
                      return (
                        <tr key={order.id || order.order_number} className="hover:bg-slate-50/70 transition-colors">
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#00694C] whitespace-nowrap">
                            <Link href={`/dashboard/orders/${order.order_number}/invoice`} className="hover:underline no-underline text-[#00694C]">
                              #{order.order_number}
                            </Link>
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-800 max-w-[160px] truncate">
                            {order.customer_name || "Guest"}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-semibold ${segMeta.badge}`}>
                              {seg === "WHOLESALER" ? "Internal WS" : seg === "RESTAURANT" ? "External WS" : "Customer"}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {fmtCurrency(order.total_amount, 2)}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${sc.bg} ${sc.text} ${sc.border}`}>
                              {sc.label}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right text-slate-500 tabular-nums whitespace-nowrap">
                            {order.ordered_at
                              ? new Date(order.ordered_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
                              : "—"}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>
        </motion.div>
      </div>
    </div>
  );
}
