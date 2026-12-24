"use client";

export function isInternalWholesaleOrderFn(order) {
  if (!order) return false;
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
}

export function getInvoiceItemTotal(item) {
  if (
    item?.line_total_override !== null &&
    item?.line_total_override !== undefined &&
    item?.line_total_override !== "" &&
    Number.isFinite(Number(item.line_total_override))
  ) {
    return Number(item.line_total_override);
  }
  return Number(item?.quantity || 0) * Number(item?.unit_price || 0);
}

export function computeInvoiceTotals(order) {
  const items = order?.items || [];
  const itemsTotal = items.reduce((sum, item) => sum + getInvoiceItemTotal(item), 0);
  const rawSubtotal = Number(order?.cart_subtotal);
  const subtotal =
    order?.cart_subtotal !== null &&
    order?.cart_subtotal !== undefined &&
    order?.cart_subtotal !== "" &&
    Number.isFinite(rawSubtotal)
      ? rawSubtotal
      : itemsTotal;
  const rawDiscount = Number(order?.promo_discount);
  const discount =
    order?.promo_discount !== null &&
    order?.promo_discount !== undefined &&
    order?.promo_discount !== "" &&
    Number.isFinite(rawDiscount) &&
    rawDiscount > 0
      ? rawDiscount
      : 0;
  const rawTotal = Number(order?.total_amount);
  const total =
    order?.total_amount !== null &&
    order?.total_amount !== undefined &&
    order?.total_amount !== "" &&
    Number.isFinite(rawTotal)
      ? rawTotal
      : Math.max(0, itemsTotal - discount);
  const shipping = Math.max(0, total - Math.max(0, subtotal - discount));
  return { items, subtotal, discount, total, shipping };
}

export const DEFAULT_INVOICE_LOGO = "/el-erbol-logo.png";

function cleanPostcode(postcode) {
  return String(postcode || "").trim().replace(/[-,\s]+$/, "");
}

function formatPaymentMethod(order) {
  const raw = order?.payment?.payment_method || order?.payment_method || "";
  const lower = String(raw).toLowerCase();
  if (lower === "tpv") return "TPV (Virtual POS)";
  if (lower === "cash") return "Cash";
  if (lower === "card") return "Debit / Credit Card";
  return raw ? String(raw).replace(/_/g, " ") : "—";
}

/* ─── POS Receipt Layout (thermal 80mm) ─── */
export function POSInvoice({ order, items, subtotal, total, shipping, storeName, logoUrl, contactEmail, contactPhone, contactAddress }) {
  const resolvedLogo = logoUrl || DEFAULT_INVOICE_LOGO;
  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-sm mx-auto print:shadow-none print:border-0" style={{ maxWidth: "80mm" }}>
      <div className="p-4 print:p-2 text-center" style={{ fontFamily: "monospace", fontSize: "12px" }}>
        <div className="border-b border-dashed border-gray-300 pb-2.5 mb-2.5">
          <img
            src={resolvedLogo}
            alt={storeName}
            style={{ height: "54px", width: "54px" }}
            className="mx-auto mb-1.5 object-contain rounded-full"
          />
          <p className="font-bold text-sm text-slate-900 uppercase tracking-wide">{storeName}</p>
          {contactAddress && <p className="text-[10px] text-slate-500 mt-0.5">{contactAddress}</p>}
          {contactEmail && <p className="text-[10px] text-slate-500">{contactEmail}</p>}
          {contactPhone && <p className="text-[10px] text-slate-500">{contactPhone}</p>}
        </div>

        <div className="text-left mb-2 text-[11px] text-slate-700 space-y-0.5">
          <p>Order: <span className="font-bold text-slate-900">#{order.order_number}</span></p>
          <p>Date: {order.ordered_at ? new Date(order.ordered_at).toLocaleString() : "—"}</p>
          <p>Customer: <span className="font-semibold">{order.customer_name || "Guest"}</span></p>
          {order.customer_phone && <p>Phone: {order.customer_phone}</p>}
          {(order.street_address || order.city) && (
            <p>
              Addr: {order.street_address}{order.city && `, ${order.city}`}{cleanPostcode(order.postcode) && ` - ${cleanPostcode(order.postcode)}`}
            </p>
          )}
        </div>

        <div className="border-b border-dashed border-gray-300 mb-2" />

        <div className="text-left text-[11px]">
          {items.map((item, i) => {
            const lineAmount = getInvoiceItemTotal(item);
            return (
              <div key={i} className="mb-1.5">
                <div className="flex justify-between text-slate-900 font-semibold">
                  <span className="flex-1 truncate pr-2">{item.product_name || `#${item.product}`}</span>
                </div>
                <div className="flex justify-between text-slate-500 text-[10px]">
                  <span>
                    {item.quantity} × €{Number(item.unit_price).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    {(item.unit_name || item.size_name) && ` (${item.unit_name || item.size_name})`}
                  </span>
                  <span className="text-slate-900 font-bold">€{lineAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                {item.fulfillment_notes && (
                  <p className="text-[9.5px] text-slate-500 italic truncate">{item.fulfillment_notes}</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="border-b border-dashed border-gray-300 my-2" />

        <div className="text-[11px] space-y-0.5">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span><span>€{subtotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
          {Number(order?.promo_discount || 0) > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Discount</span><span>-€{Number(order.promo_discount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
          )}
          {shipping > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Shipping</span><span>€{shipping.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-sm text-slate-900 pt-1.5 border-t border-dashed border-gray-400 mt-1">
            <span>TOTAL</span><span>€{total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
        </div>

        {(order.payment || order.payment_method) && (
          <div className="text-left text-[10px] text-slate-500 mt-2 pt-2 border-t border-dashed border-gray-300 space-y-0.5">
            <p>Payment: {formatPaymentMethod(order)}</p>
            <p>Status: {order.payment_status_display || order.payment_status || "Pending"}</p>
            {order.payment?.transaction_id && <p>Txn: {order.payment.transaction_id}</p>}
          </div>
        )}

        <div className="border-t border-dashed border-gray-300 mt-2.5 pt-2">
          <p className="text-[10px] text-slate-500 font-semibold">Thank you for shopping!</p>
          <p className="text-[10px] text-slate-400">{storeName}</p>
        </div>
      </div>
    </div>
  );
}

/* ─── Classic Flat A4 Invoice Layout ─── */
export function A4Invoice({ order, items, subtotal, total, shipping, storeName, logoUrl, contactEmail, contactPhone, contactAddress }) {
  const resolvedLogo = logoUrl || DEFAULT_INVOICE_LOGO;
  const cleanPin = cleanPostcode(order.postcode);
  const formattedDate = order.ordered_at
    ? new Date(order.ordered_at).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" })
    : "—";
  const fmtEur = (n) =>
    Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="bg-white border border-slate-300 max-w-[210mm] mx-auto print:border-0 print:shadow-none print:max-w-none">
      <div className="p-8 sm:p-12 print:p-10 flex flex-col justify-between text-slate-900" style={{ minHeight: "290mm" }}>
        <div>
          {/* Classic Header: Logo + Company on Left, INVOICE + Metadata on Right */}
          <div className="flex flex-col sm:flex-row print:flex-row justify-between items-start gap-6 pb-6 border-b-2 border-slate-900">
            <div className="flex items-start gap-4">
              <img
                src={resolvedLogo}
                alt={storeName}
                className="w-[70px] h-[70px] object-contain shrink-0"
              />
              <div className="leading-snug">
                <h1 className="text-xl font-bold tracking-wide text-slate-900 uppercase">
                  {storeName}
                </h1>
                <p className="text-xs font-medium text-slate-700">Frutas y Verduras S.L.</p>
                <div className="mt-1.5 text-xs text-slate-600 space-y-0.5">
                  {contactAddress && <p>{contactAddress}</p>}
                  {contactEmail && <p>{contactEmail}</p>}
                  {contactPhone && <p>Tel: {contactPhone}</p>}
                </div>
              </div>
            </div>

            <div className="sm:text-right print:text-right shrink-0 w-full sm:w-auto">
              <h2 className="text-2xl font-bold tracking-widest text-slate-900 uppercase mb-2">
                Invoice
              </h2>
              <table className="text-xs sm:ml-auto print:ml-auto border-collapse">
                <tbody>
                  <tr>
                    <td className="pr-3 py-0.5 text-slate-500 text-left sm:text-right print:text-right">Invoice No.</td>
                    <td className="py-0.5 font-semibold text-slate-900 tabular-nums text-left sm:text-right print:text-right">#{order.order_number}</td>
                  </tr>
                  <tr>
                    <td className="pr-3 py-0.5 text-slate-500 text-left sm:text-right print:text-right">Date</td>
                    <td className="py-0.5 text-slate-900 tabular-nums text-left sm:text-right print:text-right">{formattedDate}</td>
                  </tr>
                  <tr>
                    <td className="pr-3 py-0.5 text-slate-500 text-left sm:text-right print:text-right">Status</td>
                    <td className="py-0.5 text-slate-900 text-left sm:text-right print:text-right">{order.status_display || order.status}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Flat 2-Column Bill To & Payment Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-8 py-7 text-xs">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-900 pb-1 mb-2 border-b border-slate-300">
                Bill To
              </p>
              <p className="text-sm font-bold text-slate-900">{order.customer_name || "Guest"}</p>
              {order.customer_email && <p className="text-slate-600 mt-0.5">{order.customer_email}</p>}
              {order.customer_phone && <p className="text-slate-600 mt-0.5">Tel: {order.customer_phone}</p>}
              {(order.street_address || order.city || cleanPin) && (
                <p className="text-slate-600 mt-1.5 leading-relaxed">
                  {order.street_address && <>{order.street_address}<br /></>}
                  {[order.city, cleanPin].filter(Boolean).join(", ")}
                </p>
              )}
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-900 pb-1 mb-2 border-b border-slate-300">
                Payment Details
              </p>
              <table className="w-full text-xs border-collapse">
                <tbody>
                  <tr>
                    <td className="py-0.5 text-slate-500 w-32">Payment Method</td>
                    <td className="py-0.5 text-slate-900 font-medium">{formatPaymentMethod(order)}</td>
                  </tr>
                  <tr>
                    <td className="py-0.5 text-slate-500">Payment Status</td>
                    <td className="py-0.5 text-slate-900 font-medium">{order.payment_status_display || order.payment_status || "Pending"}</td>
                  </tr>
                  {order.tracking_number && (
                    <tr>
                      <td className="py-0.5 text-slate-500">Tracking No.</td>
                      <td className="py-0.5 text-slate-900 tabular-nums">{order.tracking_number}</td>
                    </tr>
                  )}
                  {order.payment?.transaction_id && (
                    <tr>
                      <td className="py-0.5 text-slate-500">Transaction ID</td>
                      <td className="py-0.5 text-slate-900">{order.payment.transaction_id}</td>
                    </tr>
                  )}
                  {order.payment?.sender_number && (
                    <tr>
                      <td className="py-0.5 text-slate-500">Sender</td>
                      <td className="py-0.5 text-slate-900">{order.payment.sender_number}</td>
                    </tr>
                  )}
                  {order.delivery_date && (
                    <tr>
                      <td className="py-0.5 text-slate-500">Delivery</td>
                      <td className="py-0.5 text-slate-900">
                        {order.delivery_date}{order.delivery_slot_label ? ` (${order.delivery_slot_label})` : ""}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Classic Accounting Table */}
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
                {items.length > 0 ? (
                  items.map((item, i) => {
                    const unitLabel = item.unit_name || item.size_name || "—";
                    const lineAmount = getInvoiceItemTotal(item);
                    const metaBits = [
                      item.color_name,
                      item.box_count ? `${item.box_count} box` : null,
                      item.total_weight ? `${item.total_weight} kg` : null,
                      item.fulfillment_notes || null,
                    ].filter(Boolean);
                    return (
                      <tr key={i} className="border-b border-slate-200">
                        <td className="py-3 pr-2 text-slate-500 tabular-nums">{i + 1}</td>
                        <td className="py-3 px-2 text-slate-900 font-medium">
                          {item.product_name || item.product || "Unknown Product"}
                          {metaBits.length > 0 && (
                            <span className="block text-[11px] text-slate-500 font-normal">
                              {metaBits.join(" · ")}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-2 text-center text-slate-700 uppercase">{unitLabel}</td>
                        <td className="py-3 px-2 text-center text-slate-900 tabular-nums">{item.quantity}</td>
                        <td className="py-3 px-2 text-right text-slate-700 tabular-nums">€{fmtEur(item.unit_price)}</td>
                        <td className="py-3 pl-2 text-right text-slate-900 font-semibold tabular-nums">€{fmtEur(lineAmount)}</td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="6" className="py-8 text-center text-slate-400 border-b border-slate-200">
                      No items found for this order.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Classic Totals Section */}
          <div className="flex flex-col sm:flex-row print:flex-row justify-between items-start gap-6">
            <div className="text-[11px] text-slate-500 max-w-xs leading-relaxed">
              <p className="font-bold text-slate-700 uppercase tracking-wider mb-1">Terms &amp; Notes</p>
              <p>Prices shown include IVA (21%) where applicable. Thank you for your business.</p>
            </div>

            <table className="w-full sm:w-72 print:w-68 text-xs border-collapse">
              <tbody>
                <tr>
                  <td className="py-1.5 text-slate-600">Subtotal (Excl. Tax)</td>
                  <td className="py-1.5 text-right text-slate-900 tabular-nums">€{fmtEur(subtotal / 1.21)}</td>
                </tr>
                <tr>
                  <td className="py-1.5 text-slate-600">IVA (21%)</td>
                  <td className="py-1.5 text-right text-slate-900 tabular-nums">€{fmtEur(subtotal - subtotal / 1.21)}</td>
                </tr>
                <tr className="border-t border-slate-200">
                  <td className="py-1.5 text-slate-600">Subtotal (Incl. Tax)</td>
                  <td className="py-1.5 text-right text-slate-900 font-medium tabular-nums">€{fmtEur(subtotal)}</td>
                </tr>
                {Number(order?.promo_discount || 0) > 0 && (
                  <tr>
                    <td className="py-1.5 text-slate-600">Discount</td>
                    <td className="py-1.5 text-right text-slate-900 tabular-nums">-€{fmtEur(order.promo_discount)}</td>
                  </tr>
                )}
                {shipping > 0 && (
                  <tr>
                    <td className="py-1.5 text-slate-600">Shipping</td>
                    <td className="py-1.5 text-right text-slate-900 tabular-nums">€{fmtEur(shipping)}</td>
                  </tr>
                )}
                <tr className="border-t-2 border-b-2 border-slate-900">
                  <td className="py-2.5 text-sm font-bold uppercase tracking-wide text-slate-900">Total</td>
                  <td className="py-2.5 text-right text-base font-bold text-slate-900 tabular-nums">€{fmtEur(total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Classic Minimal Footer */}
        <div className="mt-14 pt-4 border-t border-slate-300 flex flex-col sm:flex-row print:flex-row items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>{storeName} · Frutas y Verduras S.L.</span>
          <span>{[contactAddress, contactEmail, contactPhone].filter(Boolean).join(" · ")}</span>
        </div>
      </div>
    </div>
  );
}

/* ─── Wholesale Invoice Layout ─── */
export function WholesaleInvoice({ order, items, total, storeName, allProducts = [] }) {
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

  const formatPrice = (val) => {
    if (val === undefined || val === null || val === "") return "";
    const num = Number(val);
    if (isNaN(num)) return "";
    return num.toLocaleString(undefined, {
      minimumFractionDigits: num % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    });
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

  const orderedItemsMap = items.reduce((acc, item) => {
    if (item && item.product) {
      acc[item.product] = item;
      acc[String(item.product)] = item;
    }
    return acc;
  }, {});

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
  const isInternalWholesale = !isExternalWholesale;

  let targetProducts = [];
  if (isExternalWholesale) {
    const productsInOrder = allProducts.filter(
      (p) => !!orderedItemsMap[p.id] || !!orderedItemsMap[String(p.id)]
    );
    const foundIds = new Set(productsInOrder.map((p) => String(p.id)));
    const missingItems = items.filter((it) => it && it.product && !foundIds.has(String(it.product)));
    const syntheticProducts = missingItems.map((it) => ({
      id: it.product,
      name: it.product_name || "Ordered Product",
      category_name: it.category_name || "FRUTAS Y VERDURAS",
      sub_category_name: it.sub_category_name || "General",
      variant: it.size_name || it.variant || "",
      wholesale_unit: it.size_name || it.unit || "KG",
      wholesale_price: it.unit_price,
    }));
    targetProducts = [...productsInOrder, ...syntheticProducts];
  } else {
    const foundIds = new Set(allProducts.map((p) => String(p.id)));
    const missingItems = items.filter((it) => it && it.product && !foundIds.has(String(it.product)));
    const syntheticProducts = missingItems.map((it) => ({
      id: it.product,
      name: it.product_name || "Ordered Product",
      category_name: it.category_name || "FRUTAS Y VERDURAS",
      sub_category_name: it.sub_category_name || "General",
      variant: it.size_name || it.variant || "",
      wholesale_unit: it.size_name || it.unit || "KG",
      wholesale_price: it.unit_price,
    }));
    targetProducts = [...allProducts, ...syntheticProducts];
  }

  const productsByCategoryAndSub = targetProducts.reduce((acc, p) => {
    const cat = (p.category_name || (p.category && p.category.name) || "FRUTAS Y VERDURAS").trim();
    const subcat = (p.sub_category_name || (p.sub_category && p.sub_category.name) || "General").trim();
    if (!acc[cat]) acc[cat] = {};
    if (!acc[cat][subcat]) acc[cat][subcat] = [];
    acc[cat][subcat].push(p);
    return acc;
  }, {});

  const orderDate = order.ordered_at
    ? new Date(order.ordered_at).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" })
    : "";

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-sm max-w-4xl mx-auto print:shadow-none print:border-0 print:max-w-none">
      <div className="p-3 sm:p-4 print:p-6" style={{ minHeight: "297mm", margin: "0 auto" }}>
        <div className="flex justify-between items-center border-b-2 border-black pb-2 mb-3">
          <div className="flex items-center gap-2.5">
            <img
              src={DEFAULT_INVOICE_LOGO}
              alt={storeName}
              className="w-8 h-8 object-contain shrink-0"
            />
            <h1 className="text-sm font-bold text-black uppercase tracking-wide">
              Tienda: {storeName}
            </h1>
            <span className={`px-1.5 py-0.5 text-[9px] font-bold rounded uppercase tracking-wider ${
              isExternalWholesale ? "bg-purple-100 text-purple-800" : "bg-emerald-100 text-emerald-800"
            }`}>
              {isExternalWholesale ? "External Wholesale" : "Internal Wholesale"}
            </span>
          </div>
          <div className="text-xs font-bold text-black">
            #{order.order_number} {orderDate && `| Fecha: ${orderDate}`}
          </div>
        </div>

        <div className="mb-4 space-y-3">
          {Object.keys(productsByCategoryAndSub).length > 0 ? (
            Object.entries(productsByCategoryAndSub)
              .sort(([catA, subA], [catB, subB]) => {
                const prioA = getCategoryPriority(catA);
                const prioB = getCategoryPriority(catB);
                if (prioA !== prioB) return prioA - prioB;

                const hasOrderedA = Object.values(subA).some((sub) => sub.some((p) => orderedItemsMap[p.id] || orderedItemsMap[String(p.id)]));
                const hasOrderedB = Object.values(subB).some((sub) => sub.some((p) => orderedItemsMap[p.id] || orderedItemsMap[String(p.id)]));
                if (hasOrderedA && !hasOrderedB) return -1;
                if (!hasOrderedA && hasOrderedB) return 1;

                return catA.localeCompare(catB);
              })
              .map(([category, subcategories]) => (
                <div key={category} className="break-inside-avoid">
                  <div className="bg-slate-200 print:bg-slate-200 border-b border-slate-300 px-2.5 py-0.5 mb-1.5 rounded-t-sm flex items-center justify-between">
                    <h4 className="text-[11px] font-black text-slate-800 uppercase tracking-widest">
                      {category}
                    </h4>
                  </div>

                  {Object.entries(subcategories)
                    .sort(([subA, prodsA], [subB, prodsB]) => {
                      const hasOrderedA = prodsA.some((p) => orderedItemsMap[p.id] || orderedItemsMap[String(p.id)]);
                      const hasOrderedB = prodsB.some((p) => orderedItemsMap[p.id] || orderedItemsMap[String(p.id)]);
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

                        <div className={`grid ${
                          isExternalWholesale
                            ? "grid-cols-1 sm:grid-cols-2 md:grid-cols-3"
                            : "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4"
                        } border-l border-t border-slate-300`}>
                          {prods
                            .sort((p1, p2) => {
                              const o1 = (orderedItemsMap[p1.id] || orderedItemsMap[String(p1.id)]) ? 1 : 0;
                              const o2 = (orderedItemsMap[p2.id] || orderedItemsMap[String(p2.id)]) ? 1 : 0;
                              if (o1 !== o2) return o2 - o1;
                              return p1.name.localeCompare(p2.name);
                            })
                            .map((p) => {
                              const ordered = orderedItemsMap[p.id] || orderedItemsMap[String(p.id)];
                              const classCode = formatClass(p.variant || (ordered && ordered.size_name) || p.quality);
                              const unitCode = cleanUnit((ordered && (ordered.unit_name || ordered.size_name)) || p.wholesale_unit || p.unit || "KG");
                              const rawPrice = ordered ? (ordered.unit_price || p.wholesale_price || p.price) : (p.wholesale_price || p.price);
                              const priceStr = formatPrice(rawPrice);

                              return (
                                <div
                                  key={p.id}
                                  className={`flex items-center justify-between border-r border-b border-slate-300 px-2 py-1 text-[11px] leading-tight ${
                                    ordered ? "bg-slate-50 print:bg-slate-50 font-medium" : "bg-white"
                                  }`}
                                  style={{ minHeight: "30px" }}
                                >
                                  <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1 py-0.5">
                                    <span
                                      className={`uppercase truncate ${
                                        ordered ? "font-bold text-slate-900 text-[11px]" : "text-slate-700 text-[10.5px]"
                                      }`}
                                      title={p.name}
                                    >
                                      {p.name}
                                    </span>

                                    {ordered && (
                                      <div className="inline-flex items-center gap-1 shrink-0">
                                        <span className="inline-flex items-center px-1.5 py-[1px] bg-slate-200/90 print:bg-slate-200 text-slate-900 rounded font-black text-[10px] whitespace-nowrap">
                                          {ordered.quantity} {unitCode}
                                        </span>

                                        {classCode && (
                                          <span className="inline-flex items-center px-1 py-[1px] bg-slate-800 print:bg-slate-800 text-white rounded font-black text-[9px] uppercase tracking-tight shrink-0">
                                            {classCode}
                                          </span>
                                        )}

                                        {!isInternalWholesale && priceStr && (
                                          <span className="text-slate-900 font-black text-[10.5px] whitespace-nowrap">
                                            €{priceStr}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  {!ordered && (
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
              ))
          ) : (
            <div className="p-8 text-center text-slate-400 border border-slate-200 rounded-lg">
              {isExternalWholesale ? "No ordered wholesale products found for this order." : "Loading products grid..."}
            </div>
          )}
        </div>

        {(() => {
          const itemsSum = items.reduce((sum, it) => sum + getInvoiceItemTotal(it), 0);
          const hasOrderTotal =
            order?.total_amount !== null &&
            order?.total_amount !== undefined &&
            order?.total_amount !== "" &&
            Number.isFinite(Number(order.total_amount));
          const hasTotalProp =
            total !== null &&
            total !== undefined &&
            total !== "" &&
            Number.isFinite(Number(total));
          const rawTotal = hasOrderTotal
            ? Number(order.total_amount)
            : hasTotalProp
            ? Number(total)
            : itemsSum;
          const displayTotal = Math.round((Math.max(0, rawTotal) + Number.EPSILON) * 100) / 100;

          return (
            <div className="flex justify-between items-center border-t-2 border-black pt-2 mt-4 text-xs font-bold">
              <div className="text-slate-600">
                Total Items: <span className="text-black">{items.length}</span>
              </div>
              <div className="text-right text-sm">
                Total:{" "}
                <span className="text-black font-black">
                  €{displayTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
