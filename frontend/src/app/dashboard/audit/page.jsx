"use client";

import { useState, useMemo, Fragment } from "react";
import Link from "next/link";
import useSWR from "swr";
import * as XLSX from "xlsx";
import {
  Search, Download, ChevronDown, ChevronRight, RefreshCw,
  ArrowRight, RotateCcw, Loader2, ShieldCheck,
} from "lucide-react";
import Container from "@/app/dashboard/_components/Container";
import api from "@/app/dashboard/_lib/api";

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
        <div className="bg-white border border-slate-200 rounded-lg p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2">
          <div className="relative lg:col-span-4">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search order #, product, staff name, email..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#00694C] focus:border-[#00694C]"
            />
          </div>

          <select
            value={actionFilter}
            onChange={(e) => { setActionFilter(e.target.value); setPage(1); }}
            className="lg:col-span-3 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-[#00694C]"
          >
            <option value="ALL">All Actions</option>
            <option value="WHOLESALE_FULFILLMENT_EDIT">WS Fulfillment Edit</option>
            <option value="ITEM_ADDED">Item Added</option>
            <option value="ITEM_REMOVED">Item Removed</option>
            <option value="ORDER_STATUS_CHANGE">Order Status Change</option>
            <option value="CUSTOMER_ITEM_EDIT">Customer Edit</option>
            <option value="ORDER_DELETED">Moved to Trash</option>
            <option value="ORDER_RESTORED">Restored from Trash</option>
            <option value="ORDER_PERMANENT_DELETE">Permanent Delete</option>
          </select>

          <select
            value={roleFilter}
            onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}
            className="lg:col-span-2 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-[#00694C]"
          >
            <option value="ALL">All Roles</option>
            <option value="ADMIN">Admin</option>
            <option value="STAFF">Staff</option>
            <option value="WHOLESALER">Internal Wholesale</option>
            <option value="RESTAURANT">External Wholesale</option>
            <option value="CUSTOMER">Customer</option>
          </select>

          <div className="lg:col-span-3 flex items-center gap-1.5">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
              className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-md border border-slate-200 text-slate-700"
              title="From date"
            />
            <span className="text-slate-400 text-xs">–</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
              className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-md border border-slate-200 text-slate-700"
              title="To date"
            />
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                title="Reset filters"
                className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 cursor-pointer shrink-0"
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
