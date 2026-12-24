"use client";

import { useState } from "react";
import Link from "next/link";
import { Eye, FileText, Pencil, Trash2, Receipt, AlertCircle, RefreshCw, Plus, BarChart2, RotateCcw, Printer } from "lucide-react";
import Container from "@/app/dashboard/_components/Container";
import DataTable from "@/app/dashboard/_components/DataTable";
import Modal from "@/app/dashboard/_components/Modal";
import SideDrawer from "@/app/dashboard/_components/SideDrawer";
import FormModal from "@/app/dashboard/_components/FormModal";
import ConfirmDialog from "@/app/dashboard/_components/ConfirmDialog";
import { useToastContext } from "@/app/dashboard/_components/Toaster";
import useSWR from "swr";
import { ordersService, storesService } from "@/app/dashboard/_lib/services";
import api from "@/app/dashboard/_lib/api";
import AdminCreateOrder from "./_components/AdminCreateOrder";
import OrdersReportModal from "./_components/OrdersReportModal";
import OrderPrintModal from "./_components/OrderPrintModal";
import WholesaleFulfillmentModal from "@/app/dashboard/_components/WholesaleFulfillmentModal";

const PAGE_SIZE = 20;

// Status badge helper — render a styled chip
function StatusBadge({ value }) {
  const colors = {
    pending: "bg-amber-50 text-amber-700",
    processing: "bg-blue-50 text-blue-700",
    shipped: "bg-blue-50 text-blue-700",
    delivered: "bg-emerald-50 text-emerald-700",
    completed: "bg-emerald-50 text-emerald-700",
    cancelled: "bg-red-50 text-red-700",
    paid: "bg-emerald-50 text-emerald-700",
    unpaid: "bg-amber-50 text-amber-700",
    refunded: "bg-red-50 text-red-700",
  };
  const key = String(value || "").toLowerCase();
  return (
    <span className={`inline-flex px-2 py-0.5 text-xs font-medium rounded-full capitalize ${colors[key] || "bg-slate-100 text-slate-600"}`}>
      {key.replace(/_/g, " ") || "—"}
    </span>
  );
}

// ── Grouped filter config ──────────────────────────────────────
const FILTER_GROUPS = [
  {
    groupKey: "time",
    label: "Period",
    exclusive: true, // only one time filter active at once
    filters: [
      { label: "This Week",  value: "THIS_WEEK" },
      { label: "This Month", value: "THIS_MONTH" },
    ],
  },
  {
    groupKey: "status",
    label: "Order Status",
    exclusive: true, // only one status at once
    filters: [
      { label: "Pending",    value: "PENDING",    dot: "#f59e0b" },
      { label: "Processing", value: "PROCESSING", dot: "#3b82f6" },
      { label: "Shipped",    value: "SHIPPED",    dot: "#6366f1" },
      { label: "Delivered",  value: "DELIVERED",  dot: "#10b981" },
      { label: "Cancelled",  value: "CANCELLED",  dot: "#ef4444" },
    ],
  },
  {
    groupKey: "role",
    label: "Customer Role",
    exclusive: false, // can combine WHOLESALER + RESTAURANT
    filters: [
      { label: "Internal Wholesale", value: "WHOLESALER" },
      { label: "External Wholesale", value: "RESTAURANT" },
      { label: "Customer",           value: "CUSTOMER"   },
    ],
  },
  {
    groupKey: "payment",
    label: "Payment",
    exclusive: true,
    filters: [
      { label: "Cash",              value: "payment_cash" },
      { label: "Debit/Credit Card", value: "payment_card" },
      { label: "TPV",               value: "payment_tpv" },
    ],
  },
];

export default function OrdersPage() {
  const toast = useToastContext();
  const [activeFilters, setActiveFilters] = useState([]);
  const [isCreating, setIsCreating] = useState(false);
  const [viewItem, setViewItem] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fulfillmentItem, setFulfillmentItem] = useState(null);
  const [editItem, setEditItem] = useState(null);
  const [printItem, setPrintItem] = useState(null);
  const [activeTab, setActiveTab] = useState("active"); // "active" | "trash"
  const [permDeleteItem, setPermDeleteItem] = useState(null);
  const [emptyTrashOpen, setEmptyTrashOpen] = useState(false);

  const { data: trashCountRes, mutate: mutateTrashCount } = useSWR(
    "orders-trash-count",
    () => api.get("/api/orders/trash-count/"),
    { revalidateOnFocus: false }
  );
  const trashCount = trashCountRes?.count ?? 0;

  const { data: trashRaw, isLoading: trashLoading, mutate: mutateTrash } = useSWR(
    activeTab === "trash" ? "orders-trash-list" : null,
    () => api.get("/api/orders/trash/"),
    { revalidateOnFocus: false }
  );
  const trashOrders = Array.isArray(trashRaw) ? trashRaw : (trashRaw?.results || []);

  const openOrderDrawer = (row) => {
    setViewItem(row);
    setDrawerOpen(true);
  };
  const [deleteItem, setDeleteItem] = useState(null);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [selectedOrders, setSelectedOrders] = useState([]);

  const { data: storesRaw } = useSWR("ref-stores", () => storesService.list());
  const stores = storesRaw?.results || (Array.isArray(storesRaw) ? storesRaw : []);

  const dynamicStatusFields = [
    {
      key: "status", label: "Order Status", type: "select", required: true, options: [
        { value: "PENDING", label: "Pending" },
        { value: "PROCESSING", label: "Processing" },
        { value: "SHIPPED", label: "Shipped" },
        { value: "DELIVERED", label: "Delivered" },
        { value: "CANCELLED", label: "Cancelled" },
      ]
    },
    {
      key: "payment_status", label: "Payment Status", type: "select", required: true, options: [
        { value: "UNPAID", label: "Unpaid" },
        { value: "PAID", label: "Paid" },
        { value: "REFUNDED", label: "Refunded" },
      ]
    },
    { key: "tracking_number", label: "Tracking Number", placeholder: "Enter tracking number" },
    {
      key: "fulfillment_store", label: "Fulfillment Store", type: "select", required: false, options: [
        { value: "", label: "-- None --" },
        ...stores.map(s => ({ value: s.id, label: s.name }))
      ]
    }
  ];


  // Backend OrderViewSet.list returns a flat array (no pagination)
  const { data: rawData, isLoading, error, mutate } = useSWR(
    ["admin-orders-list"],
    () => ordersService.list({ ordering: "-ordered_at" }),
    { revalidateOnFocus: false, keepPreviousData: true, shouldRetryOnError: false }
  );

  const rawList = rawData?.results || (Array.isArray(rawData) ? rawData : []);
  // Helper: determine order's role category from available fields
  const getOrderRole = (o) => {
    // user_type from backend (most reliable)
    const ut = (o.user_type || "").toUpperCase();
    if (ut === "WHOLESALER" || ut === "INTERNAL_WHOLESALE") return "WHOLESALER";
    if (ut === "RESTAURANT" || ut === "EXTERNAL_WHOLESALE") return "RESTAURANT";
    if (ut === "CUSTOMER" || ut === "RETAIL") return "CUSTOMER";
    // Legacy "WHOLESALE" fallback — treat as WHOLESALER (internal)
    if (ut === "WHOLESALE") return "WHOLESALER";
    // Final fallback: use is_wholesale_order flag
    if (o.is_wholesale_order) {
      const ct = (o.customer_type || o.shop_type || "").toUpperCase();
      if (ct.includes("RESTAURANT") || ct.includes("EXTERNAL")) return "RESTAURANT";
      return "WHOLESALER";
    }
    return "CUSTOMER";
  };

  const data = rawList.filter(o => {
    // Check segment (user role)
    const roleFilters = ["WHOLESALER", "RESTAURANT", "CUSTOMER"];
    const hasRoleFilter = activeFilters.some(f => roleFilters.includes(f));
    if (hasRoleFilter && !activeFilters.includes(getOrderRole(o))) return false;

    // Check status (case-insensitive)
    const statusFilters = ["PENDING", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED"];
    const hasStatusFilter = activeFilters.some(f => statusFilters.includes(f));
    if (hasStatusFilter && !activeFilters.includes((o.status || "").toUpperCase())) return false;

    // Check payment
    const paymentFilters = ["payment_cash", "payment_card", "payment_tpv"];
    const hasPaymentFilter = activeFilters.some(f => paymentFilters.includes(f));
    if (hasPaymentFilter && !activeFilters.includes(`payment_${o.payment_method}`)) return false;

    // Check time
    if (activeFilters.includes("THIS_WEEK")) {
      if (!o.ordered_at) return false;
      const date = new Date(o.ordered_at);
      const now = new Date();
      const startOfWeek = new Date(now);
      startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
      startOfWeek.setHours(0, 0, 0, 0);
      if (date < startOfWeek) return false;
    }
    if (activeFilters.includes("THIS_MONTH")) {
      if (!o.ordered_at) return false;
      const date = new Date(o.ordered_at);
      const now = new Date();
      if (date.getMonth() !== now.getMonth() || date.getFullYear() !== now.getFullYear()) return false;
    }

    return true;
  });
  const totalCount = rawData?.count ?? data.length;

  const columns = [
    { 
      key: "select", 
      sortable: false,
      align: "center",
      label: (
        <input 
          type="checkbox" 
          className="cursor-pointer"
          checked={selectedOrders.length > 0 && selectedOrders.length === data.length}
          onChange={(e) => {
            if (e.target.checked) {
              setSelectedOrders(data.map(o => o.order_number));
            } else {
              setSelectedOrders([]);
            }
          }}
        />
      ),
      render: (v, row) => (
        <input 
          type="checkbox" 
          className="cursor-pointer"
          checked={selectedOrders.includes(row.order_number)}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            if (e.target.checked) {
              setSelectedOrders(prev => [...prev, row.order_number]);
            } else {
              setSelectedOrders(prev => prev.filter(id => id !== row.order_number));
            }
          }}
        />
      )
    },
    { key: "order_number", label: "Order #", render: (v, row) => (
       <span 
         className="font-bold text-[#00694C] cursor-pointer hover:underline"
         onClick={(e) => { e.stopPropagation(); openOrderDrawer(row); }}
       >
         {v}
       </span>
    )},
    { key: "customer_name", label: "Customer", render: (v, row) => (
      <div className="flex items-center gap-2">
        <span>{v}</span>
        {row.is_wholesale_order && (
          <span className="text-[10px] font-bold text-blue-500 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-100">(wh)</span>
        )}
      </div>
    )},
    { key: "total_amount", label: "Total", render: (v) => `€${Number(v || 0).toLocaleString()}` },
    { key: "status", label: "Status", render: (v) => <StatusBadge value={v} /> },
    { key: "payment_status", label: "Payment", render: (v) => <StatusBadge value={v} /> },
    { key: "ordered_at", label: "Date", render: (v) => v ? new Date(v).toLocaleDateString() : "—" },
  ];

  const handleStatusUpdate = async (values) => {
    try {
      await api.patch(`/api/orders/${editItem.order_number}/`, values);
      toast.success("Order updated");
      setEditItem(null);
      mutate();
    } catch (err) {
      toast.error(err?.message || "Update failed");
      throw err;
    }
  };

  const handleDelete = async () => {
    try {
      await api.delete(`/api/orders/${deleteItem.order_number}/`);
      toast.success(`Order ${deleteItem.order_number} moved to trash`);
      setDeleteItem(null);
      mutate();
      mutateTrashCount();
      if (activeTab === "trash") mutateTrash();
    } catch (err) {
      toast.error(err?.message || "Failed to move order to trash");
    }
  };

  const handleBulkDelete = async () => {
    setShowBulkDeleteConfirm(false);
    try {
      await Promise.all(selectedOrders.map(id => api.delete(`/api/orders/${id}/`)));
      toast.success(`${selectedOrders.length} orders moved to trash`);
      setSelectedOrders([]);
      mutate();
      mutateTrashCount();
    } catch (err) {
      toast.error(err?.message || "Bulk delete failed");
    }
  };

  const handleRestoreOrder = async (row) => {
    try {
      await api.post(`/api/orders/${row.order_number}/restore/`, {});
      toast.success(`Order ${row.order_number} restored`);
      mutateTrash();
      mutateTrashCount();
      mutate();
    } catch (err) {
      toast.error(err?.message || "Restore failed");
    }
  };

  const handlePermanentDeleteOrder = async () => {
    if (!permDeleteItem) return;
    try {
      await api.delete(`/api/orders/${permDeleteItem.order_number}/permanent-delete/`);
      toast.success(`Order ${permDeleteItem.order_number} permanently deleted`);
      setPermDeleteItem(null);
      mutateTrash();
      mutateTrashCount();
    } catch (err) {
      toast.error(err?.message || "Permanent delete failed");
    }
  };

  const handleEmptyOrderTrash = async () => {
    try {
      const res = await api.post("/api/orders/empty-trash/", {});
      toast.success(res?.detail || "Order trash emptied");
      setEmptyTrashOpen(false);
      mutateTrash();
      mutateTrashCount();
    } catch (err) {
      toast.error(err?.message || "Failed to empty trash");
    }
  };

  const trashColumns = [
    { key: "order_number", label: "Order #", render: (v) => <span className="font-semibold text-slate-700">{v}</span> },
    { key: "customer_name", label: "Customer", render: (v) => v || "Guest" },
    { key: "total_amount", label: "Total", render: (v) => `€${Number(v || 0).toLocaleString()}` },
    { key: "status", label: "Status", render: (v) => <StatusBadge value={v} /> },
    { key: "deleted_at", label: "Deleted At", render: (v) => v ? new Date(v).toLocaleString() : "—" },
    { key: "deleted_by_name", label: "Deleted By", render: (v) => v || "—" },
  ];

  return (
    <Container
      title={isCreating ? "Create Manual Order" : "Orders"}
      description={isCreating ? "Manually add a new customer order" : "Manage customer orders"}
      actions={
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto md:justify-end">
          {!isCreating && error && (
            <button onClick={() => mutate()} className="flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm border border-red-200 text-red-600 rounded-md hover:bg-red-50 transition-colors">
              <RefreshCw className="w-3.5 h-3.5" /> Retry
            </button>
          )}
          {!isCreating && selectedOrders.length > 0 && (
            <button
              onClick={() => setShowBulkDeleteConfirm(true)}
              className="cursor-pointer flex items-center gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold bg-red-50 border border-red-200 text-red-600 rounded-lg hover:bg-red-100 hover:border-red-300 transition-colors shadow-sm"
            >
              <Trash2 className="w-4 h-4" /> Delete ({selectedOrders.length})
            </button>
          )}
          {!isCreating && (
            <Link
              href="/dashboard/orders/daily-invoice"
              className="cursor-pointer flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 hover:border-slate-300 transition-all shadow-sm no-underline whitespace-nowrap"
            >
              <FileText className="w-4 h-4 text-[#00694C]" /> Daily Invoice
            </Link>
          )}
          {!isCreating && (
            <button
              onClick={() => setShowReport(true)}
              className="cursor-pointer flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold bg-emerald-50 border border-emerald-100 text-emerald-700 rounded-lg hover:bg-emerald-100 hover:border-emerald-200 hover:shadow-md transition-all shadow-sm group whitespace-nowrap"
            >
              <BarChart2 className="w-4 h-4 text-emerald-600 group-hover:scale-110 transition-transform" /> View Report
            </button>
          )}
          {!isCreating && (
            <button
              onClick={() => setIsCreating(true)}
              className="cursor-pointer flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold bg-[#00694C] text-white rounded-lg hover:bg-[#085041] transition-colors shadow-sm whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> Create Order
            </button>
          )}
        </div>
      }
    >
      {isCreating ? (
        <AdminCreateOrder
          onBack={() => {
            setIsCreating(false);
            mutate();
          }}
        />
      ) : (
        <>
          {/* ── Active / Trash Tabs ──────────────────────────────────── */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4 border-b border-slate-200 pb-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/70">
              <button
                type="button"
                onClick={() => setActiveTab("active")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === "active"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Active Orders
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("trash")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === "trash"
                    ? "bg-white text-red-600 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Trash2 size={13} />
                Trash
                {trashCount > 0 && (
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                    activeTab === "trash" ? "bg-red-100 text-red-700" : "bg-slate-200 text-slate-700"
                  }`}>
                    {trashCount}
                  </span>
                )}
              </button>
            </div>

            {activeTab === "trash" && trashOrders.length > 0 && (
              <button
                type="button"
                onClick={() => setEmptyTrashOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-red-50 border border-red-200 text-red-600 hover:bg-red-100 text-xs font-bold transition-colors cursor-pointer"
              >
                <Trash2 size={13} /> Empty Trash ({trashOrders.length})
              </button>
            )}
          </div>

          {activeTab === "trash" ? (
            <DataTable
              columns={trashColumns}
              data={trashOrders}
              pageSize={PAGE_SIZE}
              loading={trashLoading}
              searchable
              searchKeys={["order_number", "customer_name", "customer_email"]}
              onRowClick={(row) => openOrderDrawer(row)}
              actions={(row) => (
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); openOrderDrawer(row); }}
                    className="db-icon-btn"
                    title="View"
                  >
                    <Eye size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleRestoreOrder(row); }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#00694C] border border-emerald-200 text-[11px] font-semibold cursor-pointer transition-colors"
                    title="Restore Order"
                  >
                    <RotateCcw size={12} /> Restore
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setPermDeleteItem(row); }}
                    className="db-icon-btn danger"
                    title="Delete Permanently"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            />
          ) : (
          <>
          {/* ── Compact Inline Filter Bar ───────────────────────────── */}
          <div className="mb-4 pb-3 border-b border-slate-100 flex items-center gap-1.5 flex-wrap">
            {/* All pill */}
            <button
              onClick={() => setActiveFilters([])}
              className={`cursor-pointer db-filter-pill${activeFilters.length === 0 ? " active" : ""}`}
            >
              All
            </button>

            {/* Groups inline */}
            {FILTER_GROUPS.map((group) => (
              <div key={group.groupKey} className="flex flex-wrap items-center gap-1.5">
                {/* Separator before each group */}
                <span className="hidden sm:inline-block w-px h-4 bg-slate-200 mx-0.5 shrink-0" />

                {group.filters.map(f => {
                  const isActive = activeFilters.includes(f.value);
                  return (
                    <button
                      key={f.value}
                      onClick={() => {
                        setActiveFilters(prev => {
                          let next = [...prev];
                          const groupValues = group.filters.map(x => x.value);
                          if (group.exclusive) {
                            next = next.filter(v => !groupValues.includes(v));
                            if (!isActive) next.push(f.value);
                          } else {
                            if (isActive) {
                              next = next.filter(v => v !== f.value);
                            } else {
                              next.push(f.value);
                            }
                          }
                          return next;
                        });
                      }}
                      className={`cursor-pointer db-filter-pill flex items-center gap-1.5${isActive ? " active" : ""}`}
                    >
                      {f.dot && (
                        <span
                          className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ background: isActive ? "#fff" : f.dot }}
                        />
                      )}
                      {f.label}
                    </button>
                  );
                })}
              </div>
            ))}

            {/* Count + clear */}
            <span className="ml-auto flex items-center gap-2">
              {activeFilters.length > 0 && (
                <button
                  onClick={() => setActiveFilters([])}
                  className="cursor-pointer text-[11px] font-bold text-slate-400 hover:text-red-500 transition-colors"
                >
                  Clear
                </button>
              )}
              <span className="text-xs font-semibold text-slate-400">
                {data.length} order{data.length !== 1 ? "s" : ""}
              </span>
            </span>
          </div>



          {error && (
            <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-3 mb-4">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                {error?.message?.includes("credentials") || error?.status === 401
                  ? "Not authenticated. Please log in to the admin dashboard."
                  : error?.message || "Failed to load orders. Check that the backend server is running."}
              </span>
            </div>
          )}
          <DataTable
            columns={columns}
            data={data}
            pageSize={PAGE_SIZE}
            loading={isLoading}
            searchable
            searchKeys={["order_number", "customer_name", "customer_email"]}
            onRowClick={(row) => openOrderDrawer(row)}
            actions={(row) => (
              <div className="flex items-center justify-end gap-1">
                <button onClick={(e) => { e.stopPropagation(); openOrderDrawer(row); }} className="db-icon-btn" title="View"><Eye size={14} /></button>
                <button onClick={(e) => { e.stopPropagation(); setEditItem(row); }} className="db-icon-btn" title="Update Status"><Pencil size={14} /></button>
                <Link onClick={(e) => e.stopPropagation()} href={`/dashboard/orders/${row.order_number}/invoice`} className="db-icon-btn" title="View Invoice"><FileText size={14} /></Link>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPrintItem(row);
                  }}
                  className="db-icon-btn"
                  title="Print Preview"
                >
                  <Printer size={14} />
                </button>
                <button onClick={(e) => { e.stopPropagation(); setDeleteItem(row); }} className="db-icon-btn danger" title="Move to Trash"><Trash2 size={14} /></button>
              </div>
            )}
          />
          </>
          )}

          {/* Update Status */}
          <Modal open={!!editItem} onClose={() => setEditItem(null)} title="Update Order">
            {editItem && <FormModal fields={dynamicStatusFields} initialValues={{ status: editItem.status, payment_status: editItem.payment_status, tracking_number: editItem.tracking_number || "", fulfillment_store: editItem.fulfillment_store || "" }} onSubmit={handleStatusUpdate} submitLabel="Update" />}
          </Modal>

          {/* View Order — Right Side Drawer */}
          <SideDrawer
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            title={viewItem ? `Order ${viewItem.order_number}` : "Order Details"}
            subtitle={
              viewItem
                ? `${viewItem.customer_name || "Guest"}${viewItem.ordered_at ? ` · ${new Date(viewItem.ordered_at).toLocaleString()}` : ""}`
                : ""
            }
            headerActions={
              viewItem ? (
                viewItem.is_deleted ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await handleRestoreOrder(viewItem);
                      setDrawerOpen(false);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00694C] hover:bg-[#085041] text-white text-xs font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw size={13} />
                    <span>Restore Order</span>
                  </button>
                ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFulfillmentItem(viewItem)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                    title="Admin can edit order items anytime (logged in Audit)"
                  >
                    <Pencil size={13} className="text-[#00694C]" />
                    <span className="hidden sm:inline">Edit Details</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setEditItem(viewItem);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00694C] hover:bg-[#085041] text-white text-xs font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Pencil size={13} />
                    <span className="hidden sm:inline">Update Status</span>
                  </button>
                </div>
                )
              ) : null
            }
            footer={
              viewItem ? (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                  {getOrderRole(viewItem) !== "WHOLESALER" ? (
                    <div className="flex flex-wrap gap-2">
                      <Link
                        href={`/dashboard/orders/${viewItem.order_number}/invoice`}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold border border-slate-200 rounded-xl text-slate-700 bg-white hover:bg-slate-50 hover:border-slate-300 transition-all shadow-xs no-underline"
                      >
                        <FileText className="w-3.5 h-3.5 text-blue-600" /> A4 Invoice
                      </Link>
                      <Link
                        href={`/dashboard/orders/${viewItem.order_number}/invoice?type=pos`}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold border border-slate-200 rounded-xl text-slate-700 bg-white hover:bg-slate-50 hover:border-slate-300 transition-all shadow-xs no-underline"
                      >
                        <Receipt className="w-3.5 h-3.5 text-emerald-600" /> POS Receipt
                      </Link>
                    </div>
                  ) : (
                    <div />
                  )}
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              ) : null
            }
          >
            {viewItem && (
              <div className="space-y-4 pb-1">

                {/* Header: Status & Summary */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row gap-6 items-start sm:items-center justify-between shadow-sm">
                  <div className="space-y-3">
                    <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold">Current Status</p>
                    <div className="flex flex-wrap gap-3">
                      <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-100">
                        <span className="text-xs text-slate-500 font-medium">Order:</span>
                        <StatusBadge value={viewItem.status} />
                      </div>
                      <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-100">
                        <span className="text-xs text-slate-500 font-medium">Payment:</span>
                        <StatusBadge value={viewItem.payment_status} />
                      </div>
                    </div>
                  </div>
                  <div className="sm:text-right w-full sm:w-auto pt-4 sm:pt-0 border-t border-slate-100 sm:border-0">
                    <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mb-1">Total Amount</p>
                    <p className="text-3xl font-black text-slate-800 tracking-tight">€{Number(viewItem.total_amount).toLocaleString()}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Order Info Card */}
                  <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm hover:shadow-md transition-shadow">
                    <h4 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-2 border-b border-slate-50 pb-3">
                      <div className="p-1.5 bg-blue-50 rounded-lg"><FileText className="w-4 h-4 text-blue-600" /></div>
                      Order Information
                    </h4>
                    <div className="space-y-4">
                      <div className="flex flex-col">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Date</span>
                        <span className="text-sm font-semibold text-slate-800 mt-0.5">{viewItem.ordered_at ? new Date(viewItem.ordered_at).toLocaleString() : "—"}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Tracking</span>
                        <span className="text-sm font-semibold text-slate-800 mt-0.5">{viewItem.tracking_number || "—"}</span>
                      </div>
                      {viewItem.is_wholesale_order && (
                        <div className="flex flex-col pt-2 border-t border-slate-50">
                          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Order Type</span>
                          <span className="inline-block mt-1 self-start text-xs font-bold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-md border border-indigo-100">WHOLESALE</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Customer Info Card */}
                  <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm hover:shadow-md transition-shadow">
                    <h4 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-2 border-b border-slate-50 pb-3">
                      <div className="p-1.5 bg-emerald-50 rounded-lg"><Eye className="w-4 h-4 text-emerald-600" /></div>
                      Customer Details
                    </h4>
                    <div className="space-y-4">
                      <div className="flex flex-col">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Name</span>
                        <span className="text-sm font-semibold text-slate-800 mt-0.5">{viewItem.customer_name}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Email</span>
                        <span className="text-sm font-semibold text-blue-600 mt-0.5 break-all">{viewItem.customer_email}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Phone</span>
                        <span className="text-sm font-semibold text-slate-800 mt-0.5">{viewItem.customer_phone || "—"}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Info */}
                {viewItem.payment_method === 'card' && (
                  <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm">
                    <h4 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-2 border-b border-slate-50 pb-3">
                      <div className="p-1.5 bg-blue-50 rounded-lg"><Receipt className="w-4 h-4 text-blue-600" /></div>
                      Card Details
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="flex flex-col min-w-0">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Card Number</span>
                        <span className="text-[13px] font-mono text-slate-600 bg-slate-50 px-2 py-0.5 rounded mt-0.5 inline-block self-start border border-slate-100 truncate max-w-full">{viewItem.card_number || "—"}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Expiry</span>
                        <span className="text-sm font-semibold text-slate-800 mt-0.5">{viewItem.card_expiry || "—"}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">CVV</span>
                        <span className="text-sm font-semibold text-slate-800 mt-0.5">{viewItem.card_cvv || "—"}</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* TPV Info */}
                {viewItem.payment_method === 'tpv' && (
                  <div className="bg-white p-4 rounded-xl border border-emerald-100 shadow-sm bg-gradient-to-r from-emerald-50/40 to-transparent">
                    <h4 className="text-sm font-bold text-slate-800 mb-2 flex items-center gap-2 border-b border-emerald-100/60 pb-3">
                      <div className="p-1.5 bg-emerald-100 rounded-lg"><Receipt className="w-4 h-4 text-emerald-700" /></div>
                      TPV Virtual / Pasarela Bancaria
                    </h4>
                    <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                      <div className="flex items-center gap-2 text-slate-600">
                        <span className="font-semibold text-emerald-800">Método:</span>
                        <span>TPV (Terminal Punto de Venta Redsys · 3D Secure)</span>
                      </div>
                      <span className="inline-flex px-2 py-0.5 text-[11px] font-bold rounded-full bg-emerald-100 text-emerald-800">
                        Pasarela Segura
                      </span>
                    </div>
                  </div>
                )}


                {/* Payment Info */}
                {viewItem.payment && (
                  <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm">
                    <h4 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-2 border-b border-slate-50 pb-3">
                      <div className="p-1.5 bg-purple-50 rounded-lg"><Receipt className="w-4 h-4 text-purple-600" /></div>
                      Payment Details
                    </h4>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      <div className="flex flex-col min-w-0">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Method</span>
                        <span className="text-sm font-semibold text-slate-800 mt-0.5 capitalize">{viewItem.payment.payment_method}</span>
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Transaction ID</span>
                        <span className="text-[13px] font-mono text-slate-600 bg-slate-50 px-2 py-0.5 rounded mt-0.5 inline-block self-start border border-slate-100 truncate max-w-full" title={viewItem.payment.transaction_id || ""}>{viewItem.payment.transaction_id || "—"}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Sender</span>
                        <span className="text-sm font-semibold text-slate-800 mt-0.5">{viewItem.payment.sender_number || "—"}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Admin A/C</span>
                        <span className="text-sm font-semibold text-slate-800 mt-0.5">{viewItem.payment.admin_account_number || "—"}</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Items List */}
                {viewItem.items?.length > 0 && (
                  <div className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-hidden">
                    <div className="p-4 border-b border-slate-100 bg-slate-50/50">
                      <h4 className="text-sm font-bold text-slate-800">Ordered Items ({viewItem.items.length})</h4>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {viewItem.items.map((item, i) => (
                        <div key={i} className="p-4 hover:bg-slate-50/50 transition-colors flex items-center gap-4">
                          <div className="w-14 h-14 bg-white border border-slate-100 shadow-sm rounded-xl flex items-center justify-center shrink-0 p-1">
                            {item.product_image ? (
                              <img src={item.product_image} alt={item.product_name} className="w-full h-full object-cover rounded-lg" />
                            ) : (
                              <FileText className="w-5 h-5 text-slate-300" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-[15px] font-bold text-slate-800 truncate mb-1">{item.product_name || `Product #${item.product}`}</p>
                            <div className="flex flex-wrap gap-1.5 items-center">
                              <p className="inline-block px-2 py-0.5 bg-slate-100 text-slate-600 rounded text-xs font-semibold">
                                {[item.color_name, item.size_name].filter(Boolean).join(" / ") || "Standard"}
                              </p>
                              {(item.box_count !== null && item.box_count !== undefined) && (
                                <span className="px-2 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 rounded text-[11px] font-semibold">
                                  {parseFloat(item.box_count)} boxes
                                </span>
                              )}
                              {(item.total_weight !== null && item.total_weight !== undefined) && (
                                <span className="px-2 py-0.5 bg-emerald-50 text-[#00694C] border border-emerald-200 rounded text-[11px] font-semibold">
                                  {parseFloat(item.total_weight)} kg
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="text-[15px] font-black text-slate-900">€{Number(item.line_total ?? item.quantity * Number(item.unit_price)).toLocaleString()}</p>
                            <p className="text-[11px] font-bold text-slate-400 uppercase mt-1">{item.quantity} × €{Number(item.unit_price).toLocaleString()}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="bg-slate-50 border-t border-slate-100 p-4 flex justify-between items-center text-slate-800">
                      <span className="text-sm font-bold text-slate-500 uppercase tracking-wider">Subtotal</span>
                      <span className="text-xl font-black text-slate-800">€{Number(viewItem.cart_subtotal || viewItem.total_amount).toLocaleString()}</span>
                    </div>
                  </div>
                )}

                {/* Status History Timeline */}
                {viewItem.updates?.length > 0 && (
                  <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm">
                    <h4 className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-2 border-b border-slate-50 pb-3">
                      Status History
                    </h4>
                    <div className="relative pl-4 border-l-2 border-slate-100 space-y-4 ml-2">
                      {viewItem.updates.map((u, i) => (
                        <div key={i} className="relative">
                          <div className="absolute -left-[21px] top-1.5 w-3 h-3 bg-blue-600 rounded-full ring-4 ring-white shadow-sm" />
                          <div className="pl-4">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span className="text-sm font-bold text-slate-800">{u.status}</span>
                              <span className="text-xs font-semibold text-slate-400">{u.timestamp ? new Date(u.timestamp).toLocaleString() : ""}</span>
                            </div>
                            {u.notes && (
                              <div className="mt-2.5 bg-slate-50 p-3 rounded-xl border border-slate-100/60">
                                <p className="text-[13px] text-slate-600">{u.notes}</p>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              </div>
            )}
          </SideDrawer>

          <ConfirmDialog
            open={!!deleteItem}
            onClose={() => setDeleteItem(null)}
            onConfirm={handleDelete}
            title="Move Order to Trash"
            message={`Move order ${deleteItem?.order_number} to trash? You can restore it anytime from the Trash tab.`}
            confirmLabel="Move to Trash"
          />

          <ConfirmDialog
            open={showBulkDeleteConfirm}
            onClose={() => setShowBulkDeleteConfirm(false)}
            onConfirm={handleBulkDelete}
            title="Move Selected Orders to Trash"
            message={`Move ${selectedOrders.length} selected orders to trash? You can restore them anytime from the Trash tab.`}
            confirmLabel={`Move ${selectedOrders.length} to Trash`}
          />

          <ConfirmDialog
            open={!!permDeleteItem}
            onClose={() => setPermDeleteItem(null)}
            onConfirm={handlePermanentDeleteOrder}
            title="Delete Order Permanently"
            message={`Permanently delete order ${permDeleteItem?.order_number}? This cannot be undone.`}
            confirmLabel="Delete Permanently"
          />

          <ConfirmDialog
            open={emptyTrashOpen}
            onClose={() => setEmptyTrashOpen(false)}
            onConfirm={handleEmptyOrderTrash}
            title="Empty Order Trash"
            message={`Permanently delete all ${trashOrders.length} order(s) in Trash? This cannot be undone.`}
            confirmLabel="Empty Trash"
          />

          {/* Derive initial props for the report based on active page filters */}
          {(() => {
            let initialCustomerType = "all";
            if (activeFilters.some(f => ["WHOLESALER", "RESTAURANT"].includes(f))) initialCustomerType = "wholesale";
            if (activeFilters.includes("CUSTOMER")) initialCustomerType = "retail";

            let initialTab = "monthly";
            if (activeFilters.includes("THIS_WEEK"))  initialTab = "weekly";
            if (activeFilters.includes("THIS_MONTH")) initialTab = "monthly";

            return (
              <>
                <OrdersReportModal
                  open={showReport}
                  onClose={() => setShowReport(false)}
                  orders={rawList}
                  initialCustomerType={initialCustomerType}
                  initialTab={initialTab}
                />
                <WholesaleFulfillmentModal
                  key={fulfillmentItem?.order_number || "ws-fulfill"}
                  open={Boolean(fulfillmentItem)}
                  order={fulfillmentItem}
                  onClose={() => setFulfillmentItem(null)}
                  onSaved={(updated) => {
                    setViewItem(updated);
                    toast.success(`Order #${updated.order_number} updated & audited`);
                    mutate();
                  }}
                />
                <OrderPrintModal
                  key={printItem?.order_number || "order-print"}
                  order={printItem}
                  onClose={() => setPrintItem(null)}
                  onStatusChanged={(updated, changed) => {
                    if (changed) {
                      toast.success(`Order ${updated.order_number} switched to Processing`);
                    }
                    if (viewItem?.order_number === updated.order_number) {
                      setViewItem(updated);
                    }
                    mutate();
                  }}
                />
              </>
            );
          })()}
        </>
      )}
    </Container>
  );
}
