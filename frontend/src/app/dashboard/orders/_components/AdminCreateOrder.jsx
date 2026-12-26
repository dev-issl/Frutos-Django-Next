"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import api from "@/app/dashboard/_lib/api";
import { getDeliveryWindows, getDeliveryOption } from "@/lib/api";
import { Loader2, Check, Package, ArrowRight, ArrowLeft, ChevronDown } from "lucide-react";
import { useToastContext } from "@/app/dashboard/_components/Toaster";

// Reuse website's checkout components
import DeliverySection from "@/app/checkout/components/DeliverySection";
import PaymentSection from "@/app/checkout/components/PaymentSection";

function UnitSelectDropdown({ value, options = [], onChange, fmtFactor, isSubUnit = false }) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const selected = options.find((o) => o.key === value) || options[0];

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const menuWidth = Math.max(rect.width, 196);
    const estHeight = Math.min(options.length * 40 + 44, 280);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < estHeight && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(280, openUp ? spaceAbove : spaceBelow));

    let left = rect.right - menuWidth;
    if (left < 12) left = 12;
    if (left + menuWidth > window.innerWidth - 12) left = Math.max(12, window.innerWidth - menuWidth - 12);

    return {
      left,
      width: menuWidth,
      maxHeight,
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + 6, top: "auto" }
        : { top: rect.bottom + 6, bottom: "auto" }),
    };
  };

  const toggleOpen = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const pos = computePosition();
    if (pos) {
      setCoords(pos);
      setOpen(true);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e) => {
      if (triggerRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onScrollOrResize = (e) => {
      if (menuRef.current && e?.target && menuRef.current.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`inline-flex items-center justify-between gap-2 min-w-[106px] max-w-[160px] px-2.5 py-1.5 text-xs sm:text-sm font-medium border rounded-lg transition-all cursor-pointer select-none ${
          open
            ? "border-[#00694C] ring-2 ring-[#00694C]/15 bg-white text-slate-900"
            : isSubUnit
              ? "bg-emerald-50 border-[#00694C]/70 text-[#00694C] hover:bg-emerald-100/70"
              : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50/70"
        }`}
      >
        <span className="truncate">
          {selected ? (selected.isBase ? selected.label : `${selected.label} (${fmtFactor(selected.factor)}×)`) : "Unit"}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
            open ? "rotate-180 text-[#00694C]" : isSubUnit ? "text-[#00694C]" : "text-slate-400"
          }`}
        />
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              position: "fixed",
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              top: coords.top === "auto" ? "auto" : `${coords.top}px`,
              bottom: coords.bottom === "auto" ? "auto" : `${coords.bottom}px`,
              maxHeight: `${coords.maxHeight}px`,
              zIndex: 9999,
            }}
            className="bg-white border border-slate-200/90 rounded-xl shadow-xl shadow-slate-900/12 overflow-hidden flex flex-col"
          >
            <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between shrink-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Select Unit
              </span>
              <span className="text-[10px] font-medium text-slate-400 tabular-nums">
                {options.length}
              </span>
            </div>

            <div className="overflow-y-auto p-1.5 space-y-0.5 flex-1">
              {options.map((opt) => {
                const isSelected = selected?.key === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(opt);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-emerald-50 text-[#00694C]"
                        : "text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-xs truncate ${isSelected ? "font-bold" : "font-semibold"}`}>
                          {opt.label}
                        </span>
                        {opt.isBase ? (
                          <span className="px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-wide rounded bg-slate-100 text-slate-500 shrink-0">
                            Base
                          </span>
                        ) : (
                          <span className="px-1.5 py-[1px] text-[9px] font-bold rounded bg-emerald-100/80 text-[#00694C] tabular-nums shrink-0">
                            {fmtFactor(opt.factor)}×
                          </span>
                        )}
                      </div>
                      {opt.fullName && opt.fullName.trim().toLowerCase() !== opt.label.trim().toLowerCase() && (
                        <p className="text-[10px] text-slate-400 truncate mt-0.5">{opt.fullName}</p>
                      )}
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#00694C] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

export default function AdminCreateOrder({ onBack, storeId, onSuccess }) {
  const toast = useToastContext();

  // Step State (1 = Product Selection, 2 = Checkout Details)
  const [step, setStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Filter State
  const [activeCategory, setActiveCategory] = useState("ALL");
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 25;

  // Order Items State
  // Format: { [productId]: { selected: boolean, qty: number, size: string } }
  const [orderItems, setOrderItems] = useState({});

  // Checkout State
  const [form, setForm] = useState({
    name: "",
    email: "",
    street: "",
    city: "",
    postcode: "",
    phone: "",
  });
  const [paymentMethod, setPaymentMethod] = useState("card");
  const [cardForm, setCardForm] = useState({ number: "", expiry: "", cvv: "" });
  const [selectedDate, setSelectedDate] = useState(0);
  const [selectedSlot, setSelectedSlot] = useState("");
  const [deliveryDates, setDeliveryDates] = useState([]);
  const [deliverySlots, setDeliverySlots] = useState([]);
  const [deliveryConfig, setDeliveryConfig] = useState(null);

  // Category Scroll Drag State
  const categoryScrollRef = useRef(null);
  const isDraggingCategory = useRef(false);
  const startPos = useRef({ x: 0, left: 0 });
  const hasDragged = useRef(false);

  const handleCategoryMouseDown = (e) => {
    isDraggingCategory.current = true;
    hasDragged.current = false;
    startPos.current = {
      x: e.pageX - categoryScrollRef.current.offsetLeft,
      left: categoryScrollRef.current.scrollLeft
    };
  };

  const handleCategoryMouseLeave = () => {
    isDraggingCategory.current = false;
  };

  const handleCategoryMouseUp = () => {
    isDraggingCategory.current = false;
  };

  const handleCategoryMouseMove = (e) => {
    if (!isDraggingCategory.current) return;
    e.preventDefault();
    const x = e.pageX - categoryScrollRef.current.offsetLeft;
    const walk = (x - startPos.current.x) * 2;
    if (Math.abs(walk) > 5) {
      hasDragged.current = true;
    }
    categoryScrollRef.current.scrollLeft = startPos.current.left - walk;
  };

  const handleCategoryClick = (cat) => {
    if (!hasDragged.current) {
      setActiveCategory(cat);
    }
  };

  // Fetch Products & Display Units
  const url = storeId 
    ? `/api/products/products/?store=${storeId}&page_size=500` 
    : `/api/products/products/?page_size=500`;

  const { data: rawData, isLoading } = useSWR(
    url,
    (url) => api.get(url),
    { revalidateOnFocus: false }
  );
  const { data: unitsRaw } = useSWR(
    "/api/products/display-units/",
    (u) => api.get(u),
    { revalidateOnFocus: false }
  );

  const products = Array.isArray(rawData) ? rawData : (rawData?.results || []);
  const displayUnits = Array.isArray(unitsRaw) ? unitsRaw : (unitsRaw?.results || []);
  const allCategories = Array.from(new Set(products.map(p => p.category?.name).filter(Boolean))).sort();

  const fmtFactor = (val) => {
    const n = Number(val ?? 1);
    if (!Number.isFinite(n)) return "1";
    return parseFloat(n.toFixed(4)).toString();
  };

  const getProductBaseUnit = (product) => {
    return String(product.unit || product.wholesale_unit || "kg").trim();
  };

  const getBasePrice = (product) => {
    const disc = product.discount_price ? Number(product.discount_price) : 0;
    const reg = Number(product.price || 0);
    return disc > 0 && disc < reg ? disc : reg;
  };

  // Build available unit & sub-unit options for each product from Display Units
  const getUnitOptions = (product) => {
    const candidateNames = [product.unit, product.wholesale_unit, product.restaurant_unit]
      .filter(Boolean)
      .map((s) => String(s).trim());
    const baseStr = getProductBaseUnit(product);
    const baseNorms = candidateNames.map((s) => s.toLowerCase());

    const matchedBase = displayUnits.find(
      (u) =>
        baseNorms.includes((u.abbreviation || "").trim().toLowerCase()) ||
        baseNorms.includes((u.name || "").trim().toLowerCase())
    );

    const options = [];
    const seenIds = new Set();

    const baseOpt = {
      key: matchedBase ? `du-${matchedBase.id}` : "base",
      id: matchedBase?.id ?? null,
      label: matchedBase ? (matchedBase.abbreviation || matchedBase.name) : baseStr.replace(/^per\s+/i, ""),
      factor: 1,
      isBase: true,
      baseUnitName: matchedBase ? (matchedBase.abbreviation || matchedBase.name) : baseStr.replace(/^per\s+/i, ""),
    };
    options.push(baseOpt);
    if (matchedBase) seenIds.add(matchedBase.id);

    // Linked child sub-units (e.g., MEDIO CAJA linked to CAJA, GM linked to KG) and global sub-units
    for (const u of displayUnits) {
      if (seenIds.has(u.id)) continue;
      const uFactor = Number(u.factor ?? 1);
      if (!Number.isFinite(uFactor) || uFactor <= 0) continue;

      const isLinked = Boolean(matchedBase && u.parent_unit && Number(u.parent_unit) === Number(matchedBase.id));
      const isGlobalSub = !u.parent_unit && uFactor !== 1;
      if (isLinked || isGlobalSub) {
        seenIds.add(u.id);
        options.push({
          key: `du-${u.id}`,
          id: u.id,
          label: (u.abbreviation || u.name || "").trim(),
          fullName: u.name,
          factor: uFactor,
          isBase: false,
          baseUnitName: baseOpt.baseUnitName,
        });
      }
    }

    // Also include any other linked parent/sub display unit if product had no match
    if (!matchedBase) {
      for (const u of displayUnits) {
        if (seenIds.has(u.id)) continue;
        const uFactor = Number(u.factor ?? 1);
        if (!Number.isFinite(uFactor) || uFactor <= 0) continue;
        seenIds.add(u.id);
        options.push({
          key: `du-${u.id}`,
          id: u.id,
          label: (u.abbreviation || u.name || "").trim(),
          fullName: u.name,
          factor: uFactor,
          isBase: uFactor === 1,
          baseUnitName: baseOpt.baseUnitName,
        });
      }
    }

    return options;
  };

  const getActiveUnitOption = (product) => {
    const opts = getUnitOptions(product);
    const chosenKey = orderItems[product.id]?.unitKey;
    if (chosenKey) {
      const found = opts.find((o) => o.key === chosenKey);
      if (found) return found;
    }
    return opts[0];
  };

  const getEffectivePrice = (product, unitOpt) => {
    const opt = unitOpt || getActiveUnitOption(product);
    return Math.round((getBasePrice(product) * Number(opt?.factor ?? 1) + Number.EPSILON) * 100) / 100;
  };

  // Fetch Delivery Details on Mount
  useEffect(() => {
    async function loadDeliveryInfo() {
      try {
        const [windows, opt] = await Promise.all([
          getDeliveryWindows(),
          getDeliveryOption()
        ]);
        if (windows) {
          setDeliveryDates(windows.dates || []);
          setDeliverySlots(windows.slots || []);
          const firstAvailable = (windows.slots || []).find(s => s.is_available);
          if (firstAvailable) setSelectedSlot(String(firstAvailable.id));
        }
        if (opt) setDeliveryConfig(opt);
      } catch (err) {
        console.error("Failed to load delivery info", err);
      }
    }
    loadDeliveryInfo();
  }, []);

  const displayedProducts = products.filter(p => {
    if (activeCategory !== "ALL" && p.category?.name !== activeCategory) return false;
    if (searchTerm && !p.name.toLowerCase().includes(searchTerm.toLowerCase())) return false;
    return true;
  });

  // Reset pagination on filter change
  useEffect(() => {
    setCurrentPage(1);
  }, [activeCategory, searchTerm]);

  const totalPages = Math.ceil(displayedProducts.length / PAGE_SIZE);
  const paginatedProducts = displayedProducts.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  // Calculate totals
  const getSelectedItemsArray = () => {
    return Object.keys(orderItems)
      .filter(id => orderItems[id]?.selected && orderItems[id]?.qty > 0)
      .map(id => {
        const product = products.find(p => String(p.id) === id);
        if (!product) return null;
        const unitOpt = getActiveUnitOption(product);
        const unitPrice = getEffectivePrice(product, unitOpt);
        return {
          product,
          qty: parseInt(orderItems[id].qty, 10) || 1,
          size: unitOpt.label,
          unitOpt,
          unitPrice,
        };
      })
      .filter(Boolean);
  };

  const calculateTotalItems = () => {
    let count = 0;
    getSelectedItemsArray().forEach(item => {
      count += item.qty;
    });
    return count;
  };

  const calculateSubtotal = () => {
    let total = 0;
    getSelectedItemsArray().forEach(item => {
      total += item.qty * Number(item.unitPrice || 0);
    });
    return total;
  };

  const deliveryFee = () => {
    if (!deliveryConfig || !deliveryConfig.is_active || deliveryConfig.charge_type === 'free') return 0;
    if (deliveryConfig.charge_type === 'flat') return Number(deliveryConfig.flat_fee);
    if (deliveryConfig.charge_type === 'threshold') {
      return calculateSubtotal() >= Number(deliveryConfig.free_threshold) ? 0 : Number(deliveryConfig.flat_fee);
    }
    return 0;
  };

  const handleUpdateItem = (productId, field, value) => {
    setOrderItems((prev) => {
      const current = prev[productId] || {};

      if (field === "qty") {
        const nextQty = Math.max(0, Number(value) || 0);
        return {
          ...prev,
          [productId]: {
            ...current,
            qty: nextQty,
            selected: nextQty > 0,
          },
        };
      }

      if (field === "selected") {
        const isChecked = Boolean(value);
        return {
          ...prev,
          [productId]: {
            ...current,
            selected: isChecked,
            qty: isChecked ? (current.qty > 0 ? current.qty : 1) : 0,
          },
        };
      }

      return {
        ...prev,
        [productId]: {
          ...current,
          [field]: value,
        },
      };
    });
  };

  const toggleSelectAll = (e) => {
    const isChecked = e.target.checked;
    const newOrderItems = { ...orderItems };
    displayedProducts.forEach(p => {
      newOrderItems[p.id] = {
        ...newOrderItems[p.id],
        selected: isChecked,
        qty: newOrderItems[p.id]?.qty || 1, // give default qty 1 if selected
        size: newOrderItems[p.id]?.size || "kg"
      };
      if (!isChecked) {
        newOrderItems[p.id].qty = 0;
      }
    });
    setOrderItems(newOrderItems);
  };

  const allDisplayedSelected = displayedProducts.length > 0 && displayedProducts.every(p => orderItems[p.id]?.selected);

  const proceedToCheckout = () => {
    if (calculateTotalItems() === 0) {
      toast.error("Please select at least one product with a quantity greater than 0.");
      return;
    }
    setStep(2);
  };

  const handleSubmitOrder = async () => {
    // Validate form
    if (!form.name.trim()) return toast.error('Please enter customer full name.');
    if (!form.email.trim()) return toast.error('Please enter email address.');
    if (!form.street.trim()) return toast.error('Please enter street address.');
    if (!form.city.trim()) return toast.error('Please enter city.');

    setIsSubmitting(true);
    try {
      const itemsPayload = getSelectedItemsArray().map(item => ({
        product_id: item.product.id,
        quantity: item.qty,
        size: item.unitOpt?.label || item.size,
        unit_name: item.unitOpt?.label || item.size,
        unit_factor: item.unitOpt?.factor ?? 1,
        base_unit_name: item.unitOpt?.baseUnitName || getProductBaseUnit(item.product),
        ...(item.unitOpt?.id ? { display_unit: Number(item.unitOpt.id) } : {}),
        unit_price: item.unitPrice,
      }));

      const dateObj = deliveryDates[selectedDate];
      const slotObj = deliverySlots.find(s => String(s.id) === String(selectedSlot));

      const fee = deliveryFee();
      const payload = {
        customer_name: form.name.trim(),
        customer_email: form.email.trim(),
        customer_phone: form.phone.trim(),
        items: itemsPayload,
        shipping_address: {
          address_line_1: form.street.trim(),
          city: form.city.trim(),
          state: form.city.trim() || "N/A",
          country: "Spain",
          postal_code: form.postcode.trim() || "00000"
        },
        payment: {
          transaction_id: "MANUAL_ORDER_" + Date.now(),
          payment_method: paymentMethod.toLowerCase(),
          sender_number: "POS_ADMIN"
        },
        delivery_date: dateObj?.date || dateObj?.full || dateObj?.label || '',
        delivery_slot: slotObj?.id ?? selectedSlot,
        delivery_slot_label: slotObj?.time || slotObj?.label || '',
        subtotal: calculateSubtotal(),
        shipping_cost: fee,
        ...(fee === 0 ? { shipping_method_id: "free" } : {}),
        total_amount: calculateSubtotal() + fee,
        comment: "Manually created from Admin Portal"
      };

      await api.post("/api/orders/confirm-payment/", payload);

      toast.success("Order created successfully!");
      if (onBack) onBack();
    } catch (error) {
      toast.error(error?.message || "Failed to create order");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden min-h-[70vh]">

      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3 sm:p-5 border-b border-slate-100 bg-slate-50">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-800">
            {step === 1 ? "Step 1: Select Products" : "Step 2: Checkout Details"}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500">
            {step === 1 ? "Choose products, quantities, and sizes." : "Enter delivery and payment information."}
          </p>
        </div>
        <div className="flex flex-wrap sm:flex-nowrap sm:flex-row gap-2 w-full sm:w-auto mt-2 sm:mt-0">
          {step === 2 && (
            <button
              onClick={() => setStep(1)}
              className="w-full sm:w-auto justify-center px-3 py-1.5 sm:px-4 sm:py-2 bg-white border border-slate-200 text-slate-600 font-semibold rounded-md text-xs sm:text-sm hover:bg-slate-50 shadow-sm flex items-center gap-2"
            >
              <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> Back
            </button>
          )}
          <button
            onClick={onBack}
            className="w-full sm:w-auto justify-center cursor-pointer px-3 py-1.5 sm:px-4 sm:py-2 bg-white border border-slate-200 text-slate-600 font-semibold rounded-md text-xs sm:text-sm hover:bg-red-50 hover:text-red-600 hover:border-red-200 shadow-sm transition-colors"
          >
            Cancel Order
          </button>
        </div>
      </div>

      {step === 1 && (
        <div className="flex flex-col flex-1">
          {/* Filters */}
          <div className="p-3 pb-1.5 sm:p-4 sm:pb-2 border-b border-slate-100 flex flex-col sm:flex-row gap-3 sm:gap-4 items-center justify-between bg-white">
            <div
              ref={categoryScrollRef}
              onMouseDown={handleCategoryMouseDown}
              onMouseLeave={handleCategoryMouseLeave}
              onMouseUp={handleCategoryMouseUp}
              onMouseMove={handleCategoryMouseMove}
              className="flex overflow-x-auto gap-2 pb-2 db-scroll max-w-full cursor-grab active:cursor-grabbing select-none w-full"
            >
              <button
                onClick={() => handleCategoryClick("ALL")}
                className={`cursor-pointer px-3 py-1.5 sm:px-4 sm:py-2 rounded-md text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 ${activeCategory === "ALL"
                  ? "bg-[#00694C] text-white shadow-sm"
                  : "bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100"
                  }`}
              >
                All Products
              </button>
              {allCategories.map(cat => (
                <button
                  key={cat}
                  onClick={() => handleCategoryClick(cat)}
                  className={`cursor-pointer px-3 py-1.5 sm:px-4 sm:py-2 rounded-md text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 ${activeCategory === cat
                    ? "bg-[#00694C] text-white shadow-sm"
                    : "bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100"
                    }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="w-full sm:w-64 shrink-0 mt-1 sm:mt-0">
              <input
                type="text"
                placeholder="Search products..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full px-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#00694C]"
              />
            </div>
          </div>

          {/* Product Table */}
          <div className="flex-1 overflow-y-auto bg-slate-50/50 p-2 sm:p-4">
            {isLoading ? (
              <div className="flex items-center justify-center h-64">
                <Loader2 className="w-8 h-8 text-[#00694C] animate-spin" />
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm text-slate-600">
                    <thead className="bg-slate-50 text-slate-500 font-medium border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2 w-12 text-center whitespace-nowrap">
                          <input
                            type="checkbox"
                            className="w-4 h-4 accent-[#00694C] rounded cursor-pointer"
                            checked={allDisplayedSelected}
                            onChange={toggleSelectAll}
                          />
                        </th>
                        <th className="px-3 py-2 w-16 whitespace-nowrap">Photo</th>
                        <th className="px-3 py-2 whitespace-nowrap">Product Name</th>
                        <th className="px-3 py-2 whitespace-nowrap hidden sm:table-cell">Category</th>
                        <th className="px-3 py-2 whitespace-nowrap">Price</th>
                        <th className="px-3 py-2 text-center whitespace-nowrap">Quantity</th>
                        <th className="px-3 py-2 text-center whitespace-nowrap">Size Unit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedProducts.length === 0 ? (
                        <tr><td colSpan="7" className="text-center py-8 text-slate-500">No products found.</td></tr>
                      ) : (
                        paginatedProducts.map(product => {
                          const unitOpts = getUnitOptions(product);
                          const activeUnit = getActiveUnitOption(product);
                          const basePrice = getBasePrice(product);
                          const activePrice = getEffectivePrice(product, activeUnit);
                          return (
                          <tr key={product.id} className={`transition-colors ${orderItems[product.id]?.selected && orderItems[product.id]?.qty > 0 ? "bg-emerald-50/40" : "hover:bg-slate-50/50"}`}>
                            <td className="px-3 py-1.5 text-center whitespace-nowrap">
                              <input
                                type="checkbox"
                                className="w-4 h-4 accent-[#00694C] rounded cursor-pointer"
                                checked={!!orderItems[product.id]?.selected}
                                onChange={(e) => handleUpdateItem(product.id, "selected", e.target.checked)}
                              />
                            </td>
                            <td className="px-3 py-1.5 whitespace-nowrap">
                              {product.thumbnail_url || product.image ? (
                                <img src={product.thumbnail_url || product.image} alt="" className="w-8 h-8 rounded-md object-cover border border-slate-100 shrink-0" />
                              ) : (
                                <div className="w-8 h-8 rounded-md bg-slate-100 flex items-center justify-center border border-slate-100 shrink-0">
                                  <Package className="w-4 h-4 text-slate-400" />
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-1.5 font-semibold text-slate-800 whitespace-nowrap">
                              <div className="truncate max-w-[150px] sm:max-w-[250px]">{product.name}</div>
                            </td>
                            <td className="px-3 py-1.5 whitespace-nowrap hidden sm:table-cell">{product.category?.name || "—"}</td>
                            <td className="px-3 py-1.5 font-medium whitespace-nowrap tabular-nums">
                              <span className={!activeUnit.isBase ? "font-bold text-[#00694C]" : "text-slate-800"}>
                                €{activePrice.toFixed(2)}
                              </span>
                              <span className="text-[11px] text-slate-400 ml-1">/ {activeUnit.label}</span>
                              {!activeUnit.isBase && (
                                <div className="text-[10px] text-[#00694C]/80 font-medium">
                                  {fmtFactor(activeUnit.factor)}× €{basePrice.toFixed(2)}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-1.5 whitespace-nowrap">
                              <div className="flex justify-center">
                                <input
                                  type="number" min="0" placeholder="0"
                                  value={orderItems[product.id]?.qty || ""}
                                  onChange={(e) => handleUpdateItem(product.id, "qty", parseInt(e.target.value, 10) || 0)}
                                  className="w-16 sm:w-20 px-2 py-1.5 text-sm text-center border border-slate-200 rounded focus:outline-none focus:border-[#00694C] tabular-nums"
                                />
                              </div>
                            </td>
                            <td className="px-3 py-1.5 whitespace-nowrap">
                              <div className="flex justify-center">
                                <UnitSelectDropdown
                                  value={activeUnit.key}
                                  options={unitOpts}
                                  fmtFactor={fmtFactor}
                                  isSubUnit={!activeUnit.isBase}
                                  onChange={(nextOpt) => {
                                    handleUpdateItem(product.id, "unitKey", nextOpt.key);
                                    handleUpdateItem(product.id, "size", nextOpt.label);
                                  }}
                                />
                              </div>
                            </td>
                          </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {/* Pagination Controls */}
                {totalPages > 1 && (
                  <div className="border-t border-slate-200 p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white">
                    <p className="text-xs sm:text-sm text-slate-500 text-center sm:text-left">
                      Showing <span className="font-medium text-slate-800">{(currentPage - 1) * PAGE_SIZE + 1}</span> to <span className="font-medium text-slate-800">{Math.min(currentPage * PAGE_SIZE, displayedProducts.length)}</span> of <span className="font-medium text-slate-800">{displayedProducts.length}</span> products
                    </p>
                    <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5 sm:gap-2">
                      <button
                        onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                        className="px-3 py-1 text-sm border border-slate-200 rounded text-slate-600 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Previous
                      </button>
                      <div className="flex items-center gap-1">
                        {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => {
                          // Simple pagination: show current, first, last, and neighbors
                          if (
                            page === 1 ||
                            page === totalPages ||
                            (page >= currentPage - 1 && page <= currentPage + 1)
                          ) {
                            return (
                              <button
                                key={page}
                                onClick={() => setCurrentPage(page)}
                                className={`w-8 h-8 flex items-center justify-center text-sm rounded ${currentPage === page
                                  ? "bg-[#00694C] text-white"
                                  : "text-slate-600 hover:bg-slate-100"
                                  }`}
                              >
                                {page}
                              </button>
                            );
                          } else if (
                            page === currentPage - 2 ||
                            page === currentPage + 2
                          ) {
                            return <span key={page} className="px-1 text-slate-400">...</span>;
                          }
                          return null;
                        })}
                      </div>
                      <button
                        onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                        className="px-3 py-1 text-sm border border-slate-200 rounded text-slate-600 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Sticky Bottom Bar */}
          <div className="bg-white border-t border-slate-200 p-4 sm:p-5 flex flex-wrap items-center justify-between shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] z-10 gap-4">
            <div className="flex gap-4 sm:gap-8">
              <div>
                <p className="text-[10px] sm:text-xs text-slate-500 uppercase tracking-wider font-bold mb-0.5 sm:mb-1">Selected</p>
                <p className="text-lg sm:text-xl font-black text-slate-800">{calculateTotalItems()}</p>
              </div>
              <div>
                <p className="text-[10px] sm:text-xs text-slate-500 uppercase tracking-wider font-bold mb-0.5 sm:mb-1">Subtotal</p>
                <p className="text-lg sm:text-xl font-black text-[#00694C]">€{calculateSubtotal().toFixed(2)}</p>
              </div>
            </div>
            <button
              onClick={proceedToCheckout}
              disabled={calculateTotalItems() === 0}
              className="flex items-center justify-center flex-1 sm:flex-none gap-2 bg-[#00694C] hover:bg-[#005940] text-white px-4 sm:px-6 py-2 sm:py-3 rounded-lg font-bold text-sm sm:text-base shadow-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <span className="hidden sm:inline">Proceed to Checkout</span>
              <span className="sm:hidden">Checkout</span>
              <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="p-3 sm:p-6 md:p-8 bg-slate-50 flex-1 overflow-y-auto">
          <div className="max-w-4xl mx-auto space-y-4 sm:space-y-6">

            {/* Delivery Section (from Website) */}
            <DeliverySection
              form={form}
              setForm={setForm}
              selectedDate={selectedDate}
              setSelectedDate={setSelectedDate}
              selectedSlot={selectedSlot}
              setSelectedSlot={setSelectedSlot}
              deliveryDates={deliveryDates}
              deliverySlots={deliverySlots}
              prefilled={false}
              savedAddresses={[]}
              isAuthenticated={false} // Allow editing email
            />

            {/* Payment Section (from Website) */}
            <PaymentSection
              paymentMethod={paymentMethod}
              setPaymentMethod={setPaymentMethod}
              cardForm={cardForm}
              setCardForm={setCardForm}
            />

            {/* Order Summary & Submit */}
            <div className="bg-white p-4 sm:p-6 md:p-8 rounded-xl border border-slate-200 shadow-sm mt-4 sm:mt-8">
              <h3 className="text-lg sm:text-xl font-bold text-slate-800 mb-4 sm:mb-6">Order Summary</h3>
              <div className="divide-y divide-slate-100 mb-6">
                {getSelectedItemsArray().map((item, idx) => (
                  <div key={idx} className="py-3 flex justify-between items-center">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-slate-100 rounded flex items-center justify-center shrink-0">
                        {item.product.thumbnail_url || item.product.image ? (
                          <img src={item.product.thumbnail_url || item.product.image} className="w-full h-full object-cover rounded" alt="" />
                        ) : (
                          <Package className="w-5 h-5 text-slate-400" />
                        )}
                      </div>
                      <div>
                        <p className="font-semibold text-slate-800 text-sm">{item.product.name}</p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          Qty: {item.qty} {item.size}
                          {item.unitOpt && !item.unitOpt.isBase ? ` (${fmtFactor(item.unitOpt.factor)}×)` : ""} × €{Number(item.unitPrice || 0).toFixed(2)}
                        </p>
                      </div>
                    </div>
                    <p className="font-bold text-slate-800 tabular-nums">€{(item.qty * Number(item.unitPrice || 0)).toFixed(2)}</p>
                  </div>
                ))}
              </div>
              <div className="border-t border-slate-200 pt-4 space-y-2">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-medium">€{calculateSubtotal().toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Delivery Fee</span>
                  <span className="font-medium">€{deliveryFee().toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-lg font-black text-[#00694C] pt-2">
                  <span>Total Amount</span>
                  <span>€{(calculateSubtotal() + deliveryFee()).toFixed(2)}</span>
                </div>
              </div>

              <div className="mt-4 sm:mt-6">
                <button
                  onClick={handleSubmitOrder}
                  disabled={isSubmitting}
                  className="w-full flex items-center justify-center gap-2 bg-[#00694C] hover:bg-[#005940] text-white px-4 py-2.5 sm:px-6 sm:py-3 rounded-lg font-bold text-sm sm:text-base shadow-sm hover:shadow-md transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin" /> : <Check className="w-4 h-4 sm:w-5 sm:h-5" />}
                  Confirm Order
                </button>
              </div>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}
