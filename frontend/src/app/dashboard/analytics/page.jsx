"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import useSWR from "swr";
import { motion } from "framer-motion";
import {
  BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  AreaChart, Area, Legend,
} from "recharts";
import {
  TrendingUp, ShoppingCart, Euro, Users, Package, CheckCircle2,
  Loader2, BarChart2, Store, MapPin, Tag, RefreshCw, ArrowUpRight,
} from "lucide-react";
import { fetchAdminDashboardStats } from "@/app/dashboard/_lib/auth";
import {
  ordersService, productsService, storesService, leftoverPacksService, offersService,
} from "@/app/dashboard/_lib/services";
import CustomDatePicker from "@/app/dashboard/_components/CustomDatePicker";
import StockReportPanel from "@/app/dashboard/_components/StockReportPanel";
import {
  SmoothNumber, SmoothChartViewport, SmoothProgressBar, SILK_EASE, CHART_ANIM,
} from "@/app/dashboard/_components/SmoothViz";

// ── Cohesive Enterprise Palette ──────────────────────────────────────────────
const BRAND = "#00694C";
const FALLBACK_PALETTE = ["#00694C", "#2563eb", "#d97706", "#4f46e5", "#64748b"];
const STATUS_COLORS = {
  PENDING: "#d97706",
  PROCESSING: "#2563eb",
  SHIPPED: "#4f46e5",
  DELIVERED: "#00694C",
  CANCELLED: "#dc2626",
};
const PAYMENT_COLORS = {
  PAID: "#00694C",
  PENDING: "#d97706",
  UNPAID: "#f59e0b",
  FAILED: "#dc2626",
  REFUNDED: "#64748b",
};

const SECTION_VARIANTS = {
  hidden: { opacity: 0, y: 14 },
  show: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.58, delay: Math.min(i * 0.05, 0.28), ease: SILK_EASE },
  }),
};

function fmtCurrency(val, decimals = 0) {
  return `€${Number(val || 0).toLocaleString("en-IE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function formatLabel(raw) {
  return String(raw || "Unknown")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// ── Dark Executive Tooltip ───────────────────────────────────────────────────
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
                style={{ background: entry.color || entry.fill || entry.payload?.color || BRAND }}
              />
              {entry.name}
            </span>
            <span className="font-bold tabular-nums text-white">
              {currency
                ? fmtCurrency(entry.value, 2)
                : Number(entry.value || 0).toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── KPI Sparkline ────────────────────────────────────────────────────────────
function MiniSparkline({ data, color = BRAND }) {
  if (!data || data.length < 2) return null;
  return (
    <div className="h-8 w-20 shrink-0 hidden sm:block">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
        <AreaChart data={data} margin={{ top: 2, right: 1, left: 1, bottom: 1 }}>
          <Area
            type="monotone"
            dataKey="v"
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

// ── Reusable Donut Card with Center Total ────────────────────────────────────
function DonutCard({ title, subtitle, data, colorMap, centerLabel = "Total" }) {
  const total = data.reduce((s, d) => s + Number(d.value || 0), 0);
  return (
    <div className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col justify-between min-w-0 h-full">
      <div>
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
      </div>

      <div className="relative h-44 w-full my-2 min-w-0">
        {data.length === 0 ? (
          <div className="flex items-center justify-center h-full text-xs text-slate-400">No data</div>
        ) : (
          <>
            <SmoothChartViewport className="h-44">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <PieChart>
                  <Pie
                    data={data}
                    cx="50%"
                    cy="50%"
                    innerRadius="62%"
                    outerRadius="86%"
                    paddingAngle={2}
                    dataKey="value"
                    stroke="none"
                    isAnimationActive
                    animationBegin={CHART_ANIM.begin}
                    animationDuration={CHART_ANIM.pieDuration}
                    animationEasing={CHART_ANIM.easing}
                  >
                    {data.map((entry, i) => (
                      <Cell
                        key={entry.name}
                        fill={colorMap?.[entry.name] || FALLBACK_PALETTE[i % FALLBACK_PALETTE.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </SmoothChartViewport>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-xl font-bold text-slate-900 tabular-nums leading-none">
                <SmoothNumber value={total} duration={1100} />
              </span>
              <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mt-1">
                {centerLabel}
              </span>
            </div>
          </>
        )}
      </div>

      {data.length > 0 && (
        <div className="space-y-1.5 pt-2.5 border-t border-slate-100">
          {data.map((item, i) => {
            const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
            const dotColor = colorMap?.[item.name] || FALLBACK_PALETTE[i % FALLBACK_PALETTE.length];
            return (
              <div key={item.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-slate-700 font-medium truncate">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: dotColor }} />
                  <span className="truncate">{formatLabel(item.name)}</span>
                </span>
                <span className="tabular-nums text-slate-500 shrink-0 ml-2">
                  <strong className="text-slate-900">{item.value}</strong> · {pct}%
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AnalyticsPage() {
  const [filterType, setFilterType] = useState("ALL_TIME");
  const [customRange, setCustomRange] = useState({ start: "", end: "" });
  const [dailyMetric, setDailyMetric] = useState("orders"); // "orders" | "revenue"
  const [refreshing, setRefreshing] = useState(false);

  const { data: rawStats, isLoading: statsLoading, mutate: mutateStats } = useSWR(
    "analytics-stats", fetchAdminDashboardStats, { revalidateOnFocus: false }
  );
  const { data: recentOrders, mutate: mutateOrders } = useSWR(
    "analytics-orders",
    () => ordersService.list({ page_size: 500, ordering: "-ordered_at" }),
    { revalidateOnFocus: false }
  );
  const { data: topProductsRaw, mutate: mutateProducts } = useSWR(
    "analytics-products",
    () => productsService.list({ page_size: 10, ordering: "-created_at" }),
    { revalidateOnFocus: false }
  );
  const { data: storesRaw, mutate: mutateStores } = useSWR(
    "analytics-stores",
    () => storesService.list(),
    { revalidateOnFocus: false }
  );
  const { data: leftoverPacksData, mutate: mutatePacks } = useSWR(
    "analytics-leftover-packs",
    () => leftoverPacksService.list(),
    { revalidateOnFocus: false }
  );
  const { data: offersRaw, mutate: mutateOffers } = useSWR(
    "analytics-offers",
    () => offersService.list(),
    { revalidateOnFocus: false }
  );

  const handleRefreshAll = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        mutateStats(),
        mutateOrders(),
        mutateProducts(),
        mutateStores(),
        mutatePacks(),
        mutateOffers(),
      ]);
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  };

  const stats = rawStats?.statistics || rawStats || {};
  const allOrders = useMemo(
    () => (recentOrders?.results || (Array.isArray(recentOrders) ? recentOrders : [])),
    [recentOrders]
  );
  const allStores = useMemo(
    () => (Array.isArray(storesRaw) ? storesRaw : storesRaw?.results || []),
    [storesRaw]
  );
  const activeStores = allStores.filter((s) => s.is_active);
  const inactiveStores = allStores.filter((s) => !s.is_active);
  const leftoverPacks = useMemo(
    () => (Array.isArray(leftoverPacksData) ? leftoverPacksData : leftoverPacksData?.results || []),
    [leftoverPacksData]
  );
  const allOffers = useMemo(
    () => (Array.isArray(offersRaw) ? offersRaw : offersRaw?.results || []),
    [offersRaw]
  );
  const topProducts = useMemo(
    () => (topProductsRaw?.results || (Array.isArray(topProductsRaw) ? topProductsRaw : [])).slice(0, 10),
    [topProductsRaw]
  );

  const orders = useMemo(() => {
    if (!allOrders.length) return [];
    if (filterType === "ALL_TIME") return allOrders;

    const nowDtMemo = new Date();
    return allOrders.filter((o) => {
      const d = new Date(o.ordered_at);
      if (isNaN(d)) return false;
      if (filterType === "THIS_WEEK") {
        const oneWeekAgo = new Date(nowDtMemo);
        oneWeekAgo.setDate(nowDtMemo.getDate() - 7);
        return d >= oneWeekAgo;
      }
      if (filterType === "THIS_MONTH") {
        const oneMonthAgo = new Date(nowDtMemo);
        oneMonthAgo.setMonth(nowDtMemo.getMonth() - 1);
        return d >= oneMonthAgo;
      }
      if (filterType === "CUSTOM") {
        if (!customRange.start || !customRange.end) return true;
        const start = new Date(customRange.start);
        const end = new Date(customRange.end);
        end.setHours(23, 59, 59, 999);
        return d >= start && d <= end;
      }
      return true;
    });
  }, [allOrders, filterType, customRange.start, customRange.end]);

  // ── Core Aggregations ──────────────────────────────────────────────────────
  const totalRevenue =
    filterType === "ALL_TIME" && Number(stats?.total_revenue)
      ? Number(stats.total_revenue)
      : orders.reduce((s, o) => s + Number(o.total_amount || 0), 0);

  const totalOrders =
    filterType === "ALL_TIME" && Number(stats?.total_orders)
      ? Number(stats.total_orders)
      : orders.length;

  const activeOffersCount = allOffers.filter((o) => o.is_active !== false).length;
  const inactiveOffersCount = allOffers.filter((o) => o.is_active === false).length;
  const offersStatusData = [
    { name: "ACTIVE", value: activeOffersCount },
    { name: "INACTIVE", value: inactiveOffersCount },
  ].filter((d) => d.value > 0);

  const featureMap = {};
  allStores.forEach((s) => (s.features || []).forEach((f) => {
    const label = formatLabel(f);
    featureMap[label] = (featureMap[label] || 0) + 1;
  }));
  const featureBreakdown = Object.entries(featureMap).map(([name, value]) => ({ name, value }));

  const totalUsers = Number(stats?.total_users || 0);
  const totalProducts = Number(stats?.total_products || 0);
  const avgOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;
  const deliveredCount = orders.filter((o) => o.status === "DELIVERED").length;
  const deliveryRate = orders.length > 0 ? Math.round((deliveredCount / orders.length) * 100) : 0;
  const pendingCount = orders.filter((o) => o.status === "PENDING").length;

  // Monthly & Daily series
  const {
    monthlyData,
    dailyData,
    statusBreakdown,
    paymentBreakdown,
    storePerformanceArray,
    totalLeftoverPacksAvailable,
    totalLeftoverPacksSold,
    leftoverPackOrdersCount,
    leftoverPackRevenue,
    leftoverPacksByStore,
  } = useMemo(() => {
    const monthlyMap = {};
    orders.forEach((o) => {
      const d = new Date(o.ordered_at);
      if (isNaN(d)) return;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const month = d.toLocaleString("en-GB", { month: "short", year: "2-digit" });
      if (!monthlyMap[key]) monthlyMap[key] = { key, month, revenue: 0, orders: 0 };
      monthlyMap[key].revenue += Number(o.total_amount || 0);
      monthlyMap[key].orders += 1;
    });
    const mData = Object.values(monthlyMap)
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((m) => ({ ...m, revenue: Math.round((m.revenue + Number.EPSILON) * 100) / 100 }));

    const dMap = {};
    const now = new Date();
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const day = d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
      dMap[key] = { key, day, orders: 0, revenue: 0 };
    }
    orders.forEach((o) => {
      const d = new Date(o.ordered_at);
      if (isNaN(d)) return;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (dMap[key]) {
        dMap[key].orders += 1;
        dMap[key].revenue += Number(o.total_amount || 0);
      }
    });
    const dData = Object.values(dMap).map((x) => ({
      ...x,
      revenue: Math.round((x.revenue + Number.EPSILON) * 100) / 100,
    }));

    const stMap = {};
    const pyMap = {};
    orders.forEach((o) => {
      if (o.status) stMap[o.status] = (stMap[o.status] || 0) + 1;
      if (o.payment_status) pyMap[o.payment_status] = (pyMap[o.payment_status] || 0) + 1;
    });

    const spMap = {};
    allStores.forEach((s) => {
      spMap[s.id] = {
        id: s.id, name: s.name,
        todayOrders: 0, todayRev: 0,
        weekOrders: 0, weekRev: 0,
        monthOrders: 0, monthRev: 0,
      };
    });
    const todayStr = now.toDateString();
    const oneWeekAgo = new Date(now); oneWeekAgo.setDate(now.getDate() - 7);
    const oneMonthAgo = new Date(now); oneMonthAgo.setMonth(now.getMonth() - 1);
    orders.forEach((o) => {
      const storeId = o.fulfillment_store;
      if (!storeId || !spMap[storeId]) return;
      const d = new Date(o.ordered_at);
      if (isNaN(d)) return;
      const rev = Number(o.total_amount || 0);
      if (d.toDateString() === todayStr) {
        spMap[storeId].todayOrders += 1;
        spMap[storeId].todayRev += rev;
      }
      if (d >= oneWeekAgo) {
        spMap[storeId].weekOrders += 1;
        spMap[storeId].weekRev += rev;
      }
      if (d >= oneMonthAgo) {
        spMap[storeId].monthOrders += 1;
        spMap[storeId].monthRev += rev;
      }
    });

    let avail = 0;
    const pbsMap = {};
    const packToStore = {};
    leftoverPacks.forEach((pack) => {
      const stName = pack.store?.name || pack.store || "Unassigned";
      const stock = Number(pack.stock || 0);
      avail += stock;
      packToStore[pack.id] = stName;
      if (!pbsMap[stName]) pbsMap[stName] = { store: stName, available: 0, sold: 0 };
      pbsMap[stName].available += stock;
    });
    let sold = 0;
    let packOrders = 0;
    let packRev = 0;
    orders.forEach((o) => {
      let hasPack = false;
      (o.items || []).forEach((it) => {
        if (it.leftover_pack) {
          const qty = Number(it.quantity || 1);
          sold += qty;
          packRev += Number(it.unit_price || 0) * qty;
          hasPack = true;
          const pid = typeof it.leftover_pack === "object" ? it.leftover_pack.id : it.leftover_pack;
          const stName = packToStore[pid];
          if (stName && pbsMap[stName]) pbsMap[stName].sold += qty;
        }
      });
      if (hasPack) packOrders += 1;
    });

    return {
      monthlyData: mData,
      dailyData: dData,
      statusBreakdown: Object.entries(stMap).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
      paymentBreakdown: Object.entries(pyMap).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
      storePerformanceArray: Object.values(spMap).sort((a, b) => b.monthOrders - a.monthOrders),
      totalLeftoverPacksAvailable: avail,
      totalLeftoverPacksSold: sold,
      leftoverPackOrdersCount: packOrders,
      leftoverPackRevenue: Math.round((packRev + Number.EPSILON) * 100) / 100,
      leftoverPacksByStore: Object.values(pbsMap),
    };
  }, [orders, allStores, leftoverPacks]);

  const maxInvStock = Math.max(1, ...topProducts.map((p) => Number(p.stock || 0)));
  const totalPackUnits = totalLeftoverPacksAvailable + totalLeftoverPacksSold;
  const revSpark = dailyData.slice(-10).map((d) => ({ v: d.revenue }));
  const ordSpark = dailyData.slice(-10).map((d) => ({ v: d.orders }));

  if (statsLoading) {
    return (
      <div className="p-4 lg:p-6 min-h-[60vh] flex flex-col items-center justify-center gap-3 bg-[#f8fafc]">
        <Loader2 className="w-6 h-6 animate-spin text-[#00694C]" />
        <p className="text-xs font-medium text-slate-500">Loading analytics…</p>
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-5 lg:p-6 space-y-5 bg-[#f8fafc] min-h-full w-full min-w-0">
      {/* ── Executive Header & Period Controls ────────────────────────────── */}
      <motion.div
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col xl:flex-row xl:items-center justify-between gap-3"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Analytics</h1>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-[10px] font-bold text-[#00694C] uppercase tracking-wider">
              <span className="relative flex h-1.5 w-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#00694C]" />
              </span>
              Real-time
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Revenue velocity, fulfillment health, store benchmarks, offers, and inventory demand.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-0.5 p-1 bg-slate-200/70 rounded-lg border border-slate-200">
            {[
              { id: "ALL_TIME", label: "All Time" },
              { id: "THIS_MONTH", label: "Monthly" },
              { id: "THIS_WEEK", label: "Weekly" },
              { id: "CUSTOM", label: "Custom" },
            ].map((type) => (
              <button
                key={type.id}
                type="button"
                onClick={() => setFilterType(type.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer whitespace-nowrap ${
                  filterType === type.id
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {type.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRefreshAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-[#00694C]" : "text-slate-500"}`} />
            Refresh
          </button>
        </div>
      </motion.div>

      {/* Custom Date Range Strip */}
      {filterType === "CUSTOM" && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-3 shadow-xs"
        >
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Date Range:</span>
          <div className="flex items-center gap-2">
            <CustomDatePicker
              value={customRange.start}
              onChange={(val) => setCustomRange((prev) => ({ ...prev, start: val }))}
              placeholder="Start Date"
            />
            <span className="text-slate-400 text-xs">–</span>
            <CustomDatePicker
              value={customRange.end}
              onChange={(val) => setCustomRange((prev) => ({ ...prev, end: val }))}
              placeholder="End Date"
              align="right"
            />
          </div>
        </motion.div>
      )}

      {/* ── Primary KPI Strip (6 Animated Cards) ──────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
        {[
          {
            label: "Total Revenue",
            value: totalRevenue,
            prefix: "€",
            decimals: 2,
            sub: filterType === "ALL_TIME" ? "delivered cumulative" : "selected window",
            icon: Euro,
            iconBg: "bg-emerald-50 text-[#00694C]",
            accent: BRAND,
            spark: revSpark,
          },
          {
            label: "Total Orders",
            value: totalOrders,
            decimals: 0,
            sub: `${pendingCount} pending`,
            icon: ShoppingCart,
            iconBg: "bg-blue-50 text-blue-600",
            accent: "#2563eb",
            href: "/dashboard/orders",
            spark: ordSpark,
          },
          {
            label: "Avg Order Value",
            value: avgOrderValue,
            prefix: "€",
            decimals: 2,
            sub: "per order",
            icon: TrendingUp,
            iconBg: "bg-indigo-50 text-indigo-600",
            accent: "#4f46e5",
          },
          {
            label: "Delivery Rate",
            value: deliveryRate,
            suffix: "%",
            decimals: 0,
            sub: `${deliveredCount} delivered`,
            icon: CheckCircle2,
            iconBg: "bg-emerald-50 text-[#00694C]",
            accent: BRAND,
          },
          {
            label: "Total Users",
            value: totalUsers,
            decimals: 0,
            sub: `${Number(stats?.total_customers || 0)} customers`,
            icon: Users,
            iconBg: "bg-slate-100 text-slate-700",
            accent: "#64748b",
            href: "/dashboard/users",
          },
          {
            label: "Products Listed",
            value: totalProducts,
            decimals: 0,
            sub: `${activeOffersCount} active offers`,
            icon: Package,
            iconBg: "bg-amber-50 text-amber-700",
            accent: "#d97706",
            href: "/dashboard/products",
          },
        ].map((kpi, idx) => {
          const Icon = kpi.icon;
          const body = (
            <>
              <div className="flex items-start justify-between gap-2">
                <div className={`w-8 h-8 rounded-lg ${kpi.iconBg} flex items-center justify-center shrink-0`}>
                  <Icon className="w-4 h-4" />
                </div>
                {kpi.href && (
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#00694C] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0" />
                )}
              </div>
              <div className="mt-3 flex items-end justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-500 truncate">{kpi.label}</p>
                  <p className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mt-0.5 truncate">
                    <SmoothNumber
                      value={kpi.value}
                      prefix={kpi.prefix || ""}
                      suffix={kpi.suffix || ""}
                      decimals={kpi.decimals}
                      duration={1150}
                      delay={idx * 45}
                      immediate
                    />
                  </p>
                </div>
                {kpi.spark && <MiniSparkline data={kpi.spark} color={kpi.accent} />}
              </div>
              <p className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500 truncate">{kpi.sub}</p>
            </>
          );

          return (
            <motion.div
              key={kpi.label}
              custom={idx}
              initial="hidden"
              animate="show"
              variants={SECTION_VARIANTS}
              className="min-w-0"
            >
              {kpi.href ? (
                <Link
                  href={kpi.href}
                  className="group flex flex-col justify-between h-full bg-white border border-slate-200/90 hover:border-[#00694C]/40 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-md transition-all no-underline min-w-0"
                >
                  {body}
                </Link>
              ) : (
                <div className="flex flex-col justify-between h-full bg-white border border-slate-200/90 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] min-w-0">
                  {body}
                </div>
              )}
            </motion.div>
          );
        })}
      </div>

      {/* ── Row 1: Monthly Revenue & Monthly Order Volume ─────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <motion.div
          custom={1}
          initial="hidden"
          animate="show"
          variants={SECTION_VARIANTS}
          className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] min-w-0"
        >
          <div className="mb-4">
            <h3 className="text-sm font-bold text-slate-900">Monthly Revenue (€)</h3>
            <p className="text-xs text-slate-500 mt-0.5">Chronological revenue progression</p>
          </div>
          <SmoothChartViewport immediate delay={0.08} className="h-56">
            {monthlyData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <AreaChart data={monthlyData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="analyticsRevFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#00694C" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#00694C" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} tickFormatter={(v) => `€${v}`} />
                  <Tooltip content={<ChartTooltip currency />} />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    name="Revenue"
                    stroke="#00694C"
                    fill="url(#analyticsRevFill)"
                    strokeWidth={2.5}
                    isAnimationActive
                    animationBegin={CHART_ANIM.begin}
                    animationDuration={CHART_ANIM.areaDuration}
                    animationEasing={CHART_ANIM.easing}
                    activeDot={{ r: 5, fill: "#00694C", stroke: "#fff", strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-full text-xs text-slate-400">No revenue data yet</div>
            )}
          </SmoothChartViewport>
        </motion.div>

        <motion.div
          custom={2}
          initial="hidden"
          animate="show"
          variants={SECTION_VARIANTS}
          className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] min-w-0"
        >
          <div className="mb-4">
            <h3 className="text-sm font-bold text-slate-900">Monthly Order Volume</h3>
            <p className="text-xs text-slate-500 mt-0.5">Total orders placed each month</p>
          </div>
          <SmoothChartViewport immediate delay={0.14} className="h-56">
            {monthlyData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <BarChart data={monthlyData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: "#f1f5f9" }} />
                  <Bar
                    dataKey="orders"
                    name="Orders"
                    fill="#2563eb"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={42}
                    isAnimationActive
                    animationBegin={140}
                    animationDuration={CHART_ANIM.barDuration}
                    animationEasing={CHART_ANIM.easing}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-full text-xs text-slate-400">No order data yet</div>
            )}
          </SmoothChartViewport>
        </motion.div>
      </div>

      {/* ── Row 2: Daily Trend + Status Donut + Payment Donut ─────────────── */}
      <motion.div
        custom={1}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.12 }}
        variants={SECTION_VARIANTS}
        className="grid grid-cols-1 lg:grid-cols-12 gap-4"
      >
        <div className="lg:col-span-6 bg-white border border-slate-200/90 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] min-w-0 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Last 14 Days Trend</h3>
              <p className="text-xs text-slate-500 mt-0.5">Daily store momentum</p>
            </div>
            <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200/80">
              {[
                { id: "orders", label: "Orders" },
                { id: "revenue", label: "Revenue (€)" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setDailyMetric(m.id)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer transition-all ${
                    dailyMetric === m.id ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <SmoothChartViewport className="h-56">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <AreaChart data={dailyData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="dailyMetricFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={dailyMetric === "revenue" ? "#00694C" : "#2563eb"} stopOpacity={0.2} />
                    <stop offset="95%" stopColor={dailyMetric === "revenue" ? "#00694C" : "#2563eb"} stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} minTickGap={16} />
                <YAxis
                  tick={{ fontSize: 10, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={dailyMetric === "revenue"}
                />
                <Tooltip content={<ChartTooltip currency={dailyMetric === "revenue"} />} />
                <Area
                  type="monotone"
                  dataKey={dailyMetric}
                  name={dailyMetric === "revenue" ? "Revenue" : "Orders"}
                  stroke={dailyMetric === "revenue" ? "#00694C" : "#2563eb"}
                  fill="url(#dailyMetricFill)"
                  strokeWidth={2.25}
                  isAnimationActive
                  animationBegin={CHART_ANIM.begin}
                  animationDuration={CHART_ANIM.areaDuration}
                  animationEasing={CHART_ANIM.easing}
                />
              </AreaChart>
            </ResponsiveContainer>
          </SmoothChartViewport>
        </div>

        <div className="lg:col-span-3 min-w-0">
          <DonutCard
            title="Orders by Status"
            subtitle="Fulfillment breakdown"
            data={statusBreakdown}
            colorMap={STATUS_COLORS}
            centerLabel="Orders"
          />
        </div>

        <div className="lg:col-span-3 min-w-0">
          <DonutCard
            title="Payment Status"
            subtitle="Collection health"
            data={paymentBreakdown}
            colorMap={PAYMENT_COLORS}
            centerLabel="Orders"
          />
        </div>
      </motion.div>

      {/* ── Row 3: Stores Overview ────────────────────────────────────────── */}
      <motion.div
        custom={1}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.12 }}
        variants={SECTION_VARIANTS}
        className="grid grid-cols-1 lg:grid-cols-3 gap-4"
      >
        <div className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] min-w-0">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#00694C] flex items-center justify-center shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">Store Summary</h3>
          </div>
          <div className="space-y-1">
            {[
              { label: "Total Stores", value: allStores.length, cls: "text-slate-900" },
              { label: "Active", value: activeStores.length, cls: "text-[#00694C]" },
              { label: "Inactive", value: inactiveStores.length, cls: "text-slate-400" },
            ].map(({ label, value, cls }) => (
              <div key={label} className="flex items-center justify-between py-2.5 border-b border-slate-100 last:border-0">
                <span className="text-xs font-medium text-slate-600">{label}</span>
                <span className={`text-base font-bold tabular-nums ${cls}`}>
                  <SmoothNumber value={value} />
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] min-w-0">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Store Features Distribution</h3>
          <SmoothChartViewport className="h-40">
            {featureBreakdown.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <BarChart data={featureBreakdown} margin={{ top: 6, right: 6, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: "#64748b" }} allowDecimals={false} axisLine={false} tickLine={false} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: "#f1f5f9" }} />
                  <Bar
                    dataKey="value"
                    name="Stores"
                    fill="#00694C"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={44}
                    isAnimationActive
                    animationBegin={CHART_ANIM.begin}
                    animationDuration={CHART_ANIM.barDuration}
                    animationEasing={CHART_ANIM.easing}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-full text-xs text-slate-400">No stores data</div>
            )}
          </SmoothChartViewport>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] min-w-0">
          <div className="flex items-center gap-2.5 mb-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">Store Locations</h3>
          </div>
          <div className="space-y-2 max-h-44 overflow-y-auto db-scroll pr-1">
            {allStores.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">No stores yet</p>
            ) : (
              allStores.map((store) => (
                <div key={store.id} className="flex items-center gap-3 p-2 rounded-lg hover:bg-slate-50 transition-colors">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${store.is_active ? "bg-[#00694C]" : "bg-slate-300"}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-800 truncate">{store.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{store.city || "—"}</p>
                  </div>
                  {(store.features || []).slice(0, 1).map((f) => (
                    <span key={f} className="text-[10px] px-2 py-0.5 bg-emerald-50 text-[#00694C] rounded font-semibold capitalize shrink-0">
                      {f}
                    </span>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      </motion.div>

      {/* ── Row 4: Store Performance Analytics ────────────────────────────── */}
      <motion.div
        custom={1}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.1 }}
        variants={SECTION_VARIANTS}
        className="bg-white border border-slate-200/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden min-w-0"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <BarChart2 className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Store Performance Analytics</h3>
            <p className="text-[11px] text-slate-500">Monthly revenue &amp; order benchmarks by branch</p>
          </div>
        </div>

        <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="border border-slate-100 rounded-lg p-3.5 min-w-0">
            <h4 className="text-xs font-bold text-slate-700 mb-3">Revenue by Store (Month)</h4>
            <SmoothChartViewport className="h-44">
              {storePerformanceArray.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                  <BarChart data={storePerformanceArray} margin={{ top: 6, right: 6, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTooltip currency />} cursor={{ fill: "#f1f5f9" }} />
                    <Bar
                      dataKey="monthRev"
                      name="Monthly Revenue"
                      fill="#00694C"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={48}
                      isAnimationActive
                      animationBegin={CHART_ANIM.begin}
                      animationDuration={CHART_ANIM.barDuration}
                      animationEasing={CHART_ANIM.easing}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex items-center justify-center h-full text-xs text-slate-400">No data</div>
              )}
            </SmoothChartViewport>
          </div>

          <div className="border border-slate-100 rounded-lg p-3.5 min-w-0">
            <h4 className="text-xs font-bold text-slate-700 mb-3">Orders by Store (Month)</h4>
            <SmoothChartViewport delay={0.12} className="h-44">
              {storePerformanceArray.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                  <BarChart data={storePerformanceArray} margin={{ top: 6, right: 6, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "#64748b" }} allowDecimals={false} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTooltip />} cursor={{ fill: "#f1f5f9" }} />
                    <Bar
                      dataKey="monthOrders"
                      name="Monthly Orders"
                      fill="#2563eb"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={48}
                      isAnimationActive
                      animationBegin={140}
                      animationDuration={CHART_ANIM.barDuration}
                      animationEasing={CHART_ANIM.easing}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex items-center justify-center h-full text-xs text-slate-400">No data</div>
              )}
            </SmoothChartViewport>
          </div>
        </div>

        <div className="overflow-x-auto border-t border-slate-100">
          <table className="w-full min-w-[680px] text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500">
                <th className="px-4 py-2.5 text-left">Store Name</th>
                <th className="px-4 py-2.5 text-right">Today Orders</th>
                <th className="px-4 py-2.5 text-right">Week Orders</th>
                <th className="px-4 py-2.5 text-right">Month Orders</th>
                <th className="px-4 py-2.5 text-right">Today Revenue</th>
                <th className="px-4 py-2.5 text-right">Week Revenue</th>
                <th className="px-4 py-2.5 text-right">Month Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {storePerformanceArray.length > 0 ? (
                storePerformanceArray.map((store) => (
                  <tr key={store.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3 font-bold text-slate-800">{store.name}</td>
                    <td className="px-4 py-3 text-right text-slate-600 tabular-nums">{store.todayOrders}</td>
                    <td className="px-4 py-3 text-right text-slate-600 tabular-nums">{store.weekOrders}</td>
                    <td className="px-4 py-3 text-right text-slate-800 font-semibold tabular-nums">{store.monthOrders}</td>
                    <td className="px-4 py-3 text-right text-[#00694C] font-semibold tabular-nums">{fmtCurrency(store.todayRev, 2)}</td>
                    <td className="px-4 py-3 text-right text-[#00694C] font-semibold tabular-nums">{fmtCurrency(store.weekRev, 2)}</td>
                    <td className="px-4 py-3 text-right text-[#00694C] font-bold tabular-nums">{fmtCurrency(store.monthRev, 2)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-xs text-slate-400">No store performance data available</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </motion.div>

      {/* ── Row 5: Offers & Leftover Packs ────────────────────────────────── */}
      <motion.div
        custom={1}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.1 }}
        variants={SECTION_VARIANTS}
        className="grid grid-cols-1 xl:grid-cols-12 gap-4"
      >
        {/* Offers Analytics */}
        <div className="xl:col-span-6 bg-white border border-slate-200/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden min-w-0 flex flex-col">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <Tag className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">Offers Analytics</h3>
          </div>

          <div className="p-4 space-y-4 flex-1">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-slate-200/80 p-3 bg-slate-50/50">
                <p className="text-[11px] font-medium text-slate-500">Total Offers</p>
                <p className="text-2xl font-bold text-slate-900 mt-0.5"><SmoothNumber value={allOffers.length} /></p>
              </div>
              <div className="rounded-lg border border-emerald-200/70 p-3 bg-emerald-50/40">
                <p className="text-[11px] font-medium text-[#00694C]">Active Offers</p>
                <p className="text-2xl font-bold text-[#00694C] mt-0.5"><SmoothNumber value={activeOffersCount} delay={80} /></p>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-500 mb-1.5">
                <span>Active ({activeOffersCount}) vs Inactive ({inactiveOffersCount})</span>
                <span className="font-semibold text-slate-700 tabular-nums">
                  {allOffers.length > 0 ? Math.round((activeOffersCount / allOffers.length) * 100) : 0}% active
                </span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden flex">
                <SmoothProgressBar
                  pct={(activeOffersCount / (allOffers.length || 1)) * 100}
                  className="bg-[#00694C] h-full"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <SmoothChartViewport className="h-32">
                {offersStatusData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <PieChart>
                      <Pie
                        data={offersStatusData}
                        cx="50%"
                        cy="50%"
                        innerRadius="60%"
                        outerRadius="86%"
                        dataKey="value"
                        stroke="none"
                        isAnimationActive
                        animationBegin={CHART_ANIM.begin}
                        animationDuration={CHART_ANIM.pieDuration}
                        animationEasing={CHART_ANIM.easing}
                      >
                        {offersStatusData.map((entry) => (
                          <Cell key={entry.name} fill={entry.name === "ACTIVE" ? "#00694C" : "#94a3b8"} />
                        ))}
                      </Pie>
                      <Tooltip content={<ChartTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex items-center justify-center h-full text-xs text-slate-400">No offers</div>
                )}
              </SmoothChartViewport>

              <div className="space-y-1.5">
                {allOffers.length === 0 ? (
                  <p className="text-xs text-slate-400">No offers available</p>
                ) : (
                  [...allOffers]
                    .sort((a, b) => (b.items?.length || 0) - (a.items?.length || 0))
                    .slice(0, 3)
                    .map((offer) => (
                      <div key={offer.id || offer.slug} className="flex items-center gap-2.5 p-2 rounded-lg border border-slate-100 bg-slate-50/60">
                        {offer.banner_image_url || offer.banner_image ? (
                          <img src={offer.banner_image_url || offer.banner_image} alt={offer.title} className="w-7 h-7 rounded object-cover shrink-0" />
                        ) : (
                          <div className="w-7 h-7 rounded bg-slate-200 flex items-center justify-center shrink-0">
                            <Tag className="w-3 h-3 text-slate-400" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-slate-800 truncate">{offer.title}</p>
                          <p className="text-[10px] text-slate-500">{offer.items?.length || 0} products</p>
                        </div>
                        <span className={`w-2 h-2 rounded-full shrink-0 ${offer.is_active !== false ? "bg-[#00694C]" : "bg-slate-300"}`} />
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Leftover Packs Analytics */}
        <div className="xl:col-span-6 bg-white border border-slate-200/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden min-w-0 flex flex-col">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#00694C] flex items-center justify-center shrink-0">
              <Package className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">Leftover Packs Analytics</h3>
          </div>

          <div className="p-4 space-y-4 flex-1">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-lg border border-slate-200/80 p-3 bg-slate-50/50">
                <p className="text-[11px] font-medium text-slate-500 truncate">Total Packs</p>
                <p className="text-xl font-bold text-slate-900 mt-0.5"><SmoothNumber value={leftoverPacks.length} /></p>
              </div>
              <div className="rounded-lg border border-emerald-200/70 p-3 bg-emerald-50/40">
                <p className="text-[11px] font-medium text-[#00694C] truncate">Pack Revenue</p>
                <p className="text-xl font-bold text-[#00694C] mt-0.5 truncate"><SmoothNumber value={leftoverPackRevenue} prefix="€" delay={60} /></p>
              </div>
              <div className="rounded-lg border border-slate-200/80 p-3 bg-slate-50/50">
                <p className="text-[11px] font-medium text-slate-500 truncate">Pack Orders</p>
                <p className="text-xl font-bold text-slate-900 mt-0.5"><SmoothNumber value={leftoverPackOrdersCount} delay={120} /></p>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-500 mb-1.5">
                <span>Available ({totalLeftoverPacksAvailable}) vs Sold ({totalLeftoverPacksSold})</span>
                <span className="font-semibold text-slate-700 tabular-nums">{totalPackUnits} total units</span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden flex">
                <SmoothProgressBar
                  pct={(totalLeftoverPacksAvailable / (totalPackUnits || 1)) * 100}
                  className="bg-[#00694C] h-full"
                />
                <SmoothProgressBar
                  pct={(totalLeftoverPacksSold / (totalPackUnits || 1)) * 100}
                  delay={0.12}
                  className="bg-amber-500 h-full"
                />
              </div>
            </div>

            <SmoothChartViewport className="h-36">
              {leftoverPacksByStore.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                  <BarChart data={leftoverPacksByStore} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="store" tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "#64748b" }} allowDecimals={false} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTooltip />} cursor={{ fill: "#f1f5f9" }} />
                    <Legend wrapperStyle={{ fontSize: "11px" }} />
                    <Bar
                      dataKey="available"
                      name="Available"
                      stackId="a"
                      fill="#00694C"
                      maxBarSize={56}
                      isAnimationActive
                      animationBegin={CHART_ANIM.begin}
                      animationDuration={CHART_ANIM.barDuration}
                      animationEasing={CHART_ANIM.easing}
                    />
                    <Bar
                      dataKey="sold"
                      name="Sold"
                      stackId="a"
                      fill="#d97706"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={56}
                      isAnimationActive
                      animationBegin={180}
                      animationDuration={CHART_ANIM.barDuration}
                      animationEasing={CHART_ANIM.easing}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex items-center justify-center h-full text-xs text-slate-400">No leftover packs data found</div>
              )}
            </SmoothChartViewport>
          </div>
        </div>
      </motion.div>

      {/* ── Row 6: Product Inventory Overview ─────────────────────────────── */}
      <motion.div
        custom={1}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.08 }}
        variants={SECTION_VARIANTS}
        className="bg-white border border-slate-200/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden min-w-0"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <BarChart2 className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">Product Inventory Overview</h3>
          </div>
          <Link href="/dashboard/products" className="text-xs font-semibold text-[#00694C] hover:underline no-underline">
            View catalog →
          </Link>
        </div>

        {topProducts.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="px-4 py-2.5 text-left w-10">#</th>
                  <th className="px-4 py-2.5 text-left">Product Name</th>
                  <th className="px-4 py-2.5 text-right">Price</th>
                  <th className="px-4 py-2.5 text-right">Stock</th>
                  <th className="px-4 py-2.5 text-left">Status</th>
                  <th className="px-4 py-2.5 text-left w-36">Stock Level</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topProducts.map((product, i) => {
                  const stockVal = Number(product.stock || 0);
                  const stockPct = Math.min(100, (stockVal / maxInvStock) * 100);
                  const stockColor = stockPct > 60 ? "#00694C" : stockPct > 25 ? "#d97706" : "#dc2626";
                  return (
                    <tr key={product.id || i} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-2.5 text-slate-400 tabular-nums">{i + 1}</td>
                      <td className="px-4 py-2.5 font-semibold text-slate-800 max-w-[220px] truncate">{product.name}</td>
                      <td className="px-4 py-2.5 text-right text-slate-700 tabular-nums">{fmtCurrency(product.price, 2)}</td>
                      <td className="px-4 py-2.5 text-right text-slate-900 font-semibold tabular-nums">{product.stock ?? "—"}</td>
                      <td className="px-4 py-2.5">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          product.is_active !== false
                            ? "bg-emerald-50 text-[#00694C] border-emerald-200"
                            : "bg-slate-100 text-slate-500 border-slate-200"
                        }`}>
                          {product.is_active !== false ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                          <SmoothProgressBar
                            pct={stockVal > 0 ? Math.max(4, stockPct) : 0}
                            color={stockColor}
                            delay={Math.min(i * 0.035, 0.28)}
                            duration={0.85}
                            className="h-full rounded-full"
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-4 py-10 text-center text-xs text-slate-400">No products data available</div>
        )}
      </motion.div>

      {/* ── Stock Report & Top Ordered Products Section ───────────────────── */}
      <motion.div
        custom={1}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.05 }}
        variants={SECTION_VARIANTS}
        className="pt-1"
      >
        <StockReportPanel
          orders={allOrders}
          stores={allStores}
          showHeader={true}
          title="Stock Management & Demand Breakdown"
          subtitle="Inventory health, product velocity, customer segments, category share, and exportable reports"
        />
      </motion.div>
    </div>
  );
}
