"use client";

import { useState, useMemo, useEffect, useRef, Fragment } from "react";
import Link from "next/link";
import useSWR from "swr";
import * as XLSX from "xlsx";
import {
  Search, Download, ChevronDown, ChevronRight, ChevronLeft, RefreshCw,
  ArrowRight, RotateCcw, Loader2, ShieldCheck, Check, Calendar,
} from "lucide-react";
import Container from "@/app/dashboard/_components/Container";
import api from "@/app/dashboard/_lib/api";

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

function fmtDateLabel(ymd) {
  const p = parseYMD(ymd);
  if (!p) return "";
  return `${String(p.d).padStart(2, "0")}/${String(p.m + 1).padStart(2, "0")}/${p.y}`;
}

function FilterSelect({ value, onChange, options, placeholder = "Select...", align = "left", className = "" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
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

  const selected = options.find((o) => String(o.value) === String(value));

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border bg-white transition-all cursor-pointer text-left ${
          open
            ? "border-[#00694C] ring-2 ring-[#00694C]/15 text-slate-900 shadow-xs"
            : "border-slate-200 hover:border-slate-300 hover:bg-slate-50/60 text-slate-700"
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {selected?.dot && <span className={`w-2 h-2 rounded-full shrink-0 ${selected.dot}`} />}
          <span className="truncate">{selected?.label || placeholder}</span>
        </span>
        <ChevronDown
          size={14}
          className={`text-slate-400 shrink-0 transition-transform duration-150 ${open ? "rotate-180 text-[#00694C]" : ""}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute top-[calc(100%+6px)] z-50 w-full min-w-[215px] max-w-[calc(100vw-2rem)] bg-white border border-slate-200/90 rounded-xl shadow-xl shadow-slate-900/10 p-1.5 space-y-0.5 max-h-72 overflow-y-auto ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {options.map((opt) => {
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
                {isSelected && <Check size={13} className="text-[#00694C] shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function InlineDatePicker({ value, onChange, placeholder = "DD/MM/YYYY", align = "left", rangeStart = null, rangeEnd = null }) {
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
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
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

  const now = new Date();
  const todayStr = makeYMD(now.getFullYear(), now.getMonth(), now.getDate());
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  const firstDayOffset = (new Date(view.y, view.m, 1).getDay() + 6) % 7;

  const prevMonth = () => setView((cur) => (cur.m === 0 ? { y: cur.y - 1, m: 11 } : { y: cur.y, m: cur.m - 1 }));
  const nextMonth = () => setView((cur) => (cur.m === 11 ? { y: cur.y + 1, m: 0 } : { y: cur.y, m: cur.m + 1 }));

  const pick = (val) => {
    onChange(val);
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative flex-1 min-w-0">
      <button
        type="button"
        onClick={handleToggle}
        className={`w-full flex items-center justify-between gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border bg-white transition-all cursor-pointer tabular-nums ${
          open
            ? "border-[#00694C] ring-2 ring-[#00694C]/15 text-slate-900 shadow-xs"
            : "border-slate-200 hover:border-slate-300 hover:bg-slate-50/60"
        }`}
      >
        <span className={`truncate ${value ? "text-slate-700" : "text-slate-400"}`}>
          {value ? fmtDateLabel(value) : placeholder}
        </span>
        <Calendar size={13} className={`shrink-0 ${open ? "text-[#00694C]" : "text-slate-400"}`} />
      </button>

      {open && (
        <div
          className={`absolute top-[calc(100%+6px)] z-50 w-[264px] max-w-[calc(100vw-2rem)] bg-white border border-slate-200/90 rounded-xl shadow-xl shadow-slate-900/10 p-3 ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          <div className="flex items-center justify-between mb-2.5">
            <button
              type="button"
              onClick={prevMonth}
              className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Previous month"
            >
              <ChevronLeft size={15} />
            </button>
            <div className="text-xs font-bold text-slate-800">
              {MONTH_NAMES[view.m]} {view.y}
            </div>
            <button
              type="button"
              onClick={nextMonth}
              className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Next month"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-0.5 mb-1">
            {WEEK_DAYS.map((wd) => (
              <div key={wd} className="text-[10px] font-bold text-center text-slate-400 uppercase py-1">
                {wd}
              </div>
            ))}
          </div>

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
                rangeStart && rangeEnd && ymd >= rangeStart && ymd <= rangeEnd && rangeStart !== rangeEnd;
              return (
                <button
                  key={ymd}
                  type="button"
                  onClick={() => pick(ymd)}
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

          <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between">
            <button
              type="button"
              onClick={() => pick(todayStr)}
              className="px-2 py-1 text-[11px] font-semibold text-[#00694C] hover:bg-emerald-50 rounded-md cursor-pointer"
            >
              Today
            </button>
            <div className="flex items-center gap-1">
              {value && (
                <button
                  type="button"
                  onClick={() => pick("")}
                  className="px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-md cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const ACTION_OPTIONS = [
  { value: "ALL", label: "All Actions" },
  { value: "WHOLESALE_FULFILLMENT_EDIT", label: "WS Fulfillment Edit", dot: "bg-emerald-600" },
  { value: "ITEM_ADDED", label: "Item Added", dot: "bg-blue-500" },
  { value: "ITEM_REMOVED", label: "Item Removed", dot: "bg-rose-500" },
  { value: "ORDER_STATUS_CHANGE", label: "Order Status Change", dot: "bg-slate-500" },
  { value: "CUSTOMER_ITEM_EDIT", label: "Customer Edit", dot: "bg-amber-500" },
  { value: "ORDER_DELETED", label: "Moved to Trash", dot: "bg-orange-500" },
  { value: "ORDER_RESTORED", label: "Restored from Trash", dot: "bg-emerald-500" },
  { value: "ORDER_PERMANENT_DELETE", label: "Permanent Delete", dot: "bg-red-600" },
];

const ROLE_OPTIONS = [
  { value: "ALL", label: "All Roles" },
  { value: "ADMIN", label: "Admin", dot: "bg-slate-900" },
  { value: "STAFF", label: "Staff", dot: "bg-blue-600" },
  { value: "WHOLESALER", label: "Internal Wholesale", dot: "bg-emerald-600" },
  { value: "RESTAURANT", label: "External Wholesale", dot: "bg-amber-500" },
  { value: "CUSTOMER", label: "Customer", dot: "bg-slate-400" },
];

const ACTION_META = {
  WHOLESALE_FULFILLMENT_EDIT: { label: "WS Fulfillment Edit", cls: "bg-emerald-50 text-[#00694C] border-emerald-200" },
  ITEM_ADDED: { label: "Item Added", cls: "bg-blue-50 text-blue-700 border-blue-200" },
  ITEM_REMOVED: { label: "Item Removed", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  ORDER_STATUS_CHANGE: { label: "Status Change", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  CUSTOMER_ITEM_EDIT: { label: "Customer Edit", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  ORDER_DELETED: { label: "Moved to Trash", cls: "bg-orange-50 text-orange-700 border-orange-200" },
  ORDER_RESTORED: { label: "Restored from Trash", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  ORDER_PERMANENT_DELETE: { label: "Permanent Delete", cls: "bg-red-50 text-red-700 border-red-200" },
};

const ROLE_COLORS = {
  ADMIN: "bg-slate-900 text-white",
  STAFF: "bg-blue-100 text-blue-800",
  WHOLESALER: "bg-emerald-100 text-emerald-800",
  RESTAURANT: "bg-amber-100 text-amber-800",
  CUSTOMER: "bg-slate-100 text-slate-700",
};

export default function AuditLogPage() {
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("ALL");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState(null);

  const queryParams = useMemo(() => {
    const p = { page, page_size: 25 };
    if (search.trim()) p.search = search.trim();
    if (actionFilter !== "ALL") p.action = actionFilter;
    if (roleFilter !== "ALL") p.actor_role = roleFilter;
    if (dateFrom) p.date_from = dateFrom;
    if (dateTo) p.date_to = dateTo;
    return p;
  }, [page, search, actionFilter, roleFilter, dateFrom, dateTo]);

  const { data: raw, isLoading, error, mutate } = useSWR(
    ["order-audit-logs", queryParams],
    ([, params]) => api.get("/api/orders/audit-logs/", params),
    { revalidateOnFocus: false }
  );

  const logs = useMemo(() => (Array.isArray(raw) ? raw : raw?.results || []), [raw]);
  const totalCount = raw?.count ?? logs.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / 25));

  const pageSummary = useMemo(() => {
    let fulfillment = 0;
    let status = 0;
    let customer = 0;
    for (const l of logs) {
      if (["WHOLESALE_FULFILLMENT_EDIT", "ITEM_ADDED", "ITEM_REMOVED"].includes(l.action)) fulfillment += 1;
      else if (l.action === "ORDER_STATUS_CHANGE") status += 1;
      else if (l.action === "CUSTOMER_ITEM_EDIT") customer += 1;
    }
    return { fulfillment, status, customer };
  }, [logs]);

  const hasFilters = Boolean(search.trim() || actionFilter !== "ALL" || roleFilter !== "ALL" || dateFrom || dateTo);

  const resetFilters = () => {
    setSearch("");
    setActionFilter("ALL");
    setRoleFilter("ALL");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  };

  const handleExportExcel = () => {
    const rows = logs.map((l) => ({
      Timestamp: l.created_at ? new Date(l.created_at).toLocaleString() : "",
      "Order #": l.order_number,
      Action: ACTION_META[l.action]?.label || l.action,
      Product: l.product_name || "",
      "Changed By": l.actor_name || "",
      Email: l.actor_email || "",
      Role: l.actor_role || "",
      Summary: l.summary || "",
      Reason: l.reason || "",
      "IP Address": l.ip_address || "",
    }));
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Note: "No audit logs found" }]);
    ws["!cols"] = [{ wch: 20 }, { wch: 16 }, { wch: 20 }, { wch: 24 }, { wch: 20 }, { wch: 24 }, { wch: 12 }, { wch: 46 }, { wch: 30 }, { wch: 16 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Audit Log");
    XLSX.writeFile(wb, `ElArbol_Audit_Log_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <Container
      title="Audit Log"
      description="Immutable history of wholesale fulfillment edits, pricing & weight adjustments, status updates, and customer edits."
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => mutate()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
          >
            <RefreshCw size={13} /> Refresh
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#00694C] hover:bg-[#085041] text-white text-xs font-semibold cursor-pointer"
          >
            <Download size={13} /> Export Excel
          </button>
        </div>
      }
    >
      <div className="space-y-4 w-full min-w-0">
        {/* Summary Strip */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Total Audit Records</p>
              <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">{totalCount.toLocaleString()}</p>
            </div>
            <div className="p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Fulfillment Edits (page)</p>
              <p className="text-xl font-semibold text-[#00694C] tabular-nums mt-0.5">{pageSummary.fulfillment}</p>
            </div>
            <div className="p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Status Changes (page)</p>
              <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">{pageSummary.status}</p>
            </div>
            <div className="p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Customer Edits (page)</p>
              <p className="text-xl font-semibold text-amber-700 tabular-nums mt-0.5">{pageSummary.customer}</p>
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="bg-white border border-slate-200 rounded-lg p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
          <div className="relative lg:col-span-4">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search order #, product, staff name, email..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#00694C]/15 focus:border-[#00694C] transition-all"
            />
          </div>

          <FilterSelect
            value={actionFilter}
            onChange={(val) => { setActionFilter(val); setPage(1); }}
            options={ACTION_OPTIONS}
            className="lg:col-span-3"
          />

          <FilterSelect
            value={roleFilter}
            onChange={(val) => { setRoleFilter(val); setPage(1); }}
            options={ROLE_OPTIONS}
            className="lg:col-span-2"
          />

          <div className="lg:col-span-3 flex items-center gap-1.5">
            <InlineDatePicker
              value={dateFrom}
              onChange={(val) => {
                setDateFrom(val);
                if (val && dateTo && val > dateTo) setDateTo(val);
                setPage(1);
              }}
              placeholder="From"
              rangeStart={dateFrom || null}
              rangeEnd={dateTo || null}
            />
            <span className="text-slate-400 text-xs shrink-0">–</span>
            <InlineDatePicker
              value={dateTo}
              onChange={(val) => {
                setDateTo(val);
                if (val && dateFrom && val < dateFrom) setDateFrom(val);
                setPage(1);
              }}
              placeholder="To"
              align="right"
              rangeStart={dateFrom || null}
              rangeEnd={dateTo || null}
            />
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                title="Reset filters"
                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 cursor-pointer shrink-0 transition-colors"
              >
                <RotateCcw size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Audit Table */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {error ? (
            <div className="py-12 text-center text-xs text-red-600 flex flex-col items-center gap-2">
              <ShieldCheck size={24} className="text-red-400" />
              <p>{error?.status === 403 ? "Audit Log is restricted to Admin accounts." : "Failed to load audit logs."}</p>
            </div>
          ) : isLoading ? (
            <div className="py-14 flex items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 size={16} className="animate-spin" /> Loading audit trail...
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs min-w-[920px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                    <th className="w-8 px-2 py-2.5"></th>
                    <th className="px-3 py-2.5 text-left">Timestamp</th>
                    <th className="px-3 py-2.5 text-left">Order #</th>
                    <th className="px-3 py-2.5 text-left">Action</th>
                    <th className="px-3 py-2.5 text-left">Product / Scope</th>
                    <th className="px-3 py-2.5 text-left">Changed By</th>
                    <th className="px-3 py-2.5 text-left">Summary</th>
                    <th className="px-3 py-2.5 text-left">IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.length > 0 ? (
                    logs.map((log) => {
                      const isExpanded = expandedId === log.id;
                      const meta = ACTION_META[log.action] || { label: log.action, cls: "bg-slate-100 text-slate-700 border-slate-200" };
                      const roleCls = ROLE_COLORS[String(log.actor_role || "").toUpperCase()] || "bg-slate-100 text-slate-700";

                      return (
                        <Fragment key={log.id}>
                          <tr
                            onClick={() => setExpandedId(isExpanded ? null : log.id)}
                            className={`cursor-pointer transition-colors ${isExpanded ? "bg-slate-50" : "hover:bg-slate-50/70"}`}
                          >
                            <td className="px-2 py-2.5 text-center text-slate-400">
                              {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </td>
                            <td className="px-3 py-2.5 tabular-nums text-slate-600 whitespace-nowrap">
                              {log.created_at ? new Date(log.created_at).toLocaleString() : "—"}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <Link
                                href={`/dashboard/orders/${log.order_number}/invoice`}
                                onClick={(e) => e.stopPropagation()}
                                className="font-mono font-semibold text-[#00694C] hover:underline no-underline"
                              >
                                {log.order_number}
                              </Link>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span className={`inline-flex px-2 py-0.5 rounded border text-[10.5px] font-semibold ${meta.cls}`}>
                                {meta.label}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 font-medium text-slate-800 max-w-[170px] truncate" title={log.product_name}>
                              {log.product_name || "—"}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-slate-900">{log.actor_name || "System"}</span>
                                {log.actor_role && (
                                  <span className={`px-1.5 py-[1px] rounded text-[9.5px] font-bold uppercase ${roleCls}`}>
                                    {log.actor_role}
                                  </span>
                                )}
                              </div>
                              {log.actor_email && <p className="text-[10px] text-slate-400">{log.actor_email}</p>}
                            </td>
                            <td className="px-3 py-2.5 text-slate-700 max-w-[300px] truncate" title={log.summary}>
                              {log.summary || "—"}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[10.5px] text-slate-400 whitespace-nowrap">
                              {log.ip_address || "—"}
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-slate-50/80">
                              <td colSpan={8} className="px-6 py-3 border-t border-slate-100">
                                <div className="space-y-2.5">
                                  {log.reason && (
                                    <p className="text-xs text-slate-700">
                                      <strong className="text-slate-900">Reason / Note:</strong> {log.reason}
                                    </p>
                                  )}
                                  {Array.isArray(log.changes) && log.changes.length > 0 ? (
                                    <div className="border border-slate-200 rounded-md overflow-hidden bg-white max-w-2xl">
                                      <table className="w-full text-[11.5px]">
                                        <thead>
                                          <tr className="bg-slate-100 border-b border-slate-200 text-slate-600 font-semibold">
                                            <th className="px-3 py-1.5 text-left">Field</th>
                                            <th className="px-3 py-1.5 text-left">Previous Value</th>
                                            <th className="px-3 py-1.5 w-8"></th>
                                            <th className="px-3 py-1.5 text-left">New Value</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 tabular-nums">
                                          {log.changes.map((c, idx) => (
                                            <tr key={idx}>
                                              <td className="px-3 py-1.5 font-medium text-slate-700">{c.label || c.field}</td>
                                              <td className="px-3 py-1.5 text-rose-700 bg-rose-50/40">{String(c.old ?? "—")}</td>
                                              <td className="px-2 py-1.5 text-center text-slate-400"><ArrowRight size={12} /></td>
                                              <td className="px-3 py-1.5 text-emerald-700 font-semibold bg-emerald-50/40">{String(c.new ?? "—")}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  ) : (
                                    <p className="text-xs text-slate-400">No field-level diff recorded.</p>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={8} className="px-4 py-12 text-center text-slate-400">
                        No audit records found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="px-4 py-2.5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
              <span className="tabular-nums">Page {page} of {totalPages} ({totalCount} records)</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Container>
  );
}
