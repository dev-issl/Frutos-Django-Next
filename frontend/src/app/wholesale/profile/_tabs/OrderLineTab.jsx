'use client'

import { useState, useEffect, useMemo, useRef } from 'react'
import {
  Search, ChevronLeft, ChevronRight, ChevronDown, Check, Plus, Minus, Trash2,
  ShoppingBag, X, ArrowRight,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { signOut } from 'next-auth/react'
import { getProducts, getCategories } from '@/lib/api'
import { useCart } from '@/app/context/CartContext'
import SearchableSelect from '@/app/dashboard/_components/SearchableSelect'

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000/api').replace(/\/$/, '')

function fmtFactor(val) {
  const n = Number(val ?? 1)
  if (!Number.isFinite(n)) return '1'
  return parseFloat(n.toFixed(4)).toString()
}

function roundMoney(val) {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100
}

function getCategoryName(cat) {
  if (!cat) return ''
  if (typeof cat === 'string') return cat
  return cat.name || ''
}

function UnitDropdown({ options, value, basePrice, disabled, onChange, ariaLabel }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    function handleOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    function handleEsc(e) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [open])

  const selected = options.find((o) => o.key === value) || options[0]

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={selected?.fullLabel}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`w-[94px] px-2 py-1.5 text-[11px] font-semibold rounded border flex items-center justify-between gap-1 transition-colors ${
          disabled
            ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
            : open
              ? 'bg-white border-[#00694C] ring-1 ring-[#00694C]/30 text-[#00694C] cursor-pointer'
              : !selected?.isBase
                ? 'bg-emerald-50 border-[#00694C] text-[#00694C] cursor-pointer hover:bg-emerald-100/70'
                : 'bg-white border-slate-300 text-slate-700 cursor-pointer hover:border-slate-400'
        }`}
      >
        <span className="truncate">{selected?.label || 'Unit'}</span>
        <ChevronDown
          size={12}
          className={`shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[#00694C]' : 'text-slate-400'
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute right-0 mt-1.5 min-w-[220px] rounded-lg bg-white border border-slate-200 shadow-xl z-50 py-1"
        >
          {options.map((opt) => {
            const isSelected = opt.key === selected?.key
            const optPrice = roundMoney(basePrice * Number(opt.factor ?? 1))
            return (
              <button
                key={opt.key}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.key)
                  setOpen(false)
                }}
                className={`w-full px-3 py-2 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#00694C]/[0.07] text-[#00694C]'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold">{opt.label}</span>
                    <span
                      className={`text-[9.5px] font-semibold px-1.5 py-[1px] rounded ${
                        opt.isBase
                          ? 'bg-slate-100 text-slate-500'
                          : 'bg-emerald-50 text-[#00694C] border border-emerald-200/70'
                      }`}
                    >
                      {opt.isBase ? 'Full' : `${fmtFactor(opt.factor)}×`}
                    </span>
                  </div>
                  {opt.fullLabel && opt.fullLabel !== opt.label && (
                    <p className="text-[10px] text-slate-400 truncate mt-0.5">{opt.fullLabel}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs font-bold tabular-nums text-slate-900">
                    €{optPrice.toFixed(2)}
                  </span>
                  {isSelected && <Check size={13} className="text-[#00694C]" />}
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function OrderLineTab({ accessToken, isInternalWholesale = false }) {
  const router = useRouter()
  const { clearCart, addItem } = useCart()

  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState([])
  const [displayUnits, setDisplayUnits] = useState([])
  const [selectedUnits, setSelectedUnits] = useState({})
  const [loading, setLoading] = useState(true)

  const [activeCategory, setActiveCategory] = useState('All')
  const [activeSubCategory, setActiveSubCategory] = useState('All')
  const [activeClass, setActiveClass] = useState('All')
  const [searchQuery, setSearchQuery] = useState('')

  // Each entry: { cartKey, product, selectedUnit, unitPrice, basePrice, quantity }
  const [cart, setCart] = useState([])
  const [placingOrder, setPlacingOrder] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [orderNumber] = useState(() => `ORD-${Math.floor(Math.random() * 10000)}`)

  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 60

  useEffect(() => {
    async function fetchData() {
      try {
        setLoading(true)
        const [catsRes, prodsRes, unitsRes] = await Promise.all([
          getCategories(),
          getProducts({ accessToken, limit: 1000 }),
          fetch(`${API_BASE}/products/display-units/`, {
            headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
            cache: 'no-store',
          })
            .then((r) => (r.ok ? r.json() : []))
            .catch(() => []),
        ])
        setCategories(catsRes || [])
        setProducts(prodsRes || [])
        const unitsArr = Array.isArray(unitsRes) ? unitsRes : (unitsRes?.results || [])
        setDisplayUnits(unitsArr)
      } catch (err) {
        if (err.message && err.message.includes('401')) {
          console.warn('Session expired (401), logging out...')
          signOut({ callbackUrl: '/wholesale' })
          return
        }
        console.error('Error fetching data for order line:', err)
      } finally {
        setLoading(false)
      }
    }
    fetchData()
  }, [accessToken])

  // ── Tier-aware helpers (Internal vs External Wholesale) ───────────────────
  const getBasePrice = (item) => {
    if (!isInternalWholesale) {
      const resDisc = item.restaurant_discount_price ? parseFloat(item.restaurant_discount_price) : null
      const resPrice = item.restaurant_price ? parseFloat(item.restaurant_price) : null
      if (resDisc !== null && !isNaN(resDisc) && resDisc > 0 && (!resPrice || resDisc < resPrice)) return resDisc
      if (resPrice !== null && !isNaN(resPrice) && resPrice > 0) return resPrice
    }
    const wsDisc = item.wholesale_discount_price ? parseFloat(item.wholesale_discount_price) : null
    const wsPrice = item.wholesale_price
      ? parseFloat(item.wholesale_price)
      : (item.wholesalePrice ? parseFloat(item.wholesalePrice) : null)
    if (wsDisc !== null && !isNaN(wsDisc) && wsDisc > 0 && (!wsPrice || wsDisc < wsPrice)) return wsDisc
    if (wsPrice !== null && !isNaN(wsPrice) && wsPrice > 0) return wsPrice
    return item.discount_price ? parseFloat(item.discount_price) : parseFloat(item.price || 0)
  }

  const getBaseUnit = (item) => {
    if (!isInternalWholesale) {
      return (item.restaurant_unit || item.wholesale_unit || item.unit || item.wholesaleUnit || '').trim()
    }
    return (item.wholesale_unit || item.unit || item.wholesaleUnit || '').trim()
  }

  const getMinPurchase = (item) => {
    if (!isInternalWholesale) {
      return parseInt(item.restaurant_minimum_purchase, 10) || parseInt(item.minimum_purchase, 10) || 1
    }
    return parseInt(item.minimum_purchase, 10) || parseInt(item.minWholesaleQty, 10) || 1
  }

  const getStockInfo = (item) => {
    if (!isInternalWholesale) {
      if (item.is_unlimited_restaurant_stock) return { stock: Infinity, isUnlimited: true }
      if (item.restaurant_stock !== undefined && item.restaurant_stock !== null) {
        return { stock: Number(item.restaurant_stock), isUnlimited: false }
      }
    }
    if (item.is_unlimited_wholesale_stock) return { stock: Infinity, isUnlimited: true }
    if (item.wholesale_stock !== undefined && item.wholesale_stock !== null) {
      return { stock: Number(item.wholesale_stock), isUnlimited: false }
    }
    if (item.is_unlimited_stock) return { stock: Infinity, isUnlimited: true }
    if (item.stock !== undefined && item.stock !== null) {
      return { stock: Number(item.stock), isUnlimited: false }
    }
    return { stock: item.inStock ? 999999 : 0, isUnlimited: false }
  }

  const getMaxQtyForUnit = (item, unitFactor = 1) => {
    const { stock, isUnlimited } = getStockInfo(item)
    if (isUnlimited) return Infinity
    if (stock <= 0) return 0
    const f = Number(unitFactor || 1)
    if (f <= 0) return stock
    return Math.floor(stock / f)
  }

  // ── DisplayUnit matching & sub-unit resolution ────────────────────────────
  const normalizeUnitToken = (val) => {
    const s = String(val || '').trim().toLowerCase()
    return s.startsWith('per ') ? s.slice(4).trim() : s
  }

  const getUnitOptions = useMemo(() => {
    return (product) => {
      const baseUnitStr = getBaseUnit(product)
      const baseNorm = normalizeUnitToken(baseUnitStr)

      const matchedBase = baseNorm
        ? displayUnits.find(
            (u) =>
              normalizeUnitToken(u.abbreviation) === baseNorm ||
              normalizeUnitToken(u.name) === baseNorm
          )
        : null

      const baseOption = {
        key: matchedBase ? `du-${matchedBase.id}` : 'base',
        id: matchedBase?.id ?? null,
        label: matchedBase ? (matchedBase.abbreviation || matchedBase.name) : (baseUnitStr || 'Unit'),
        fullLabel: matchedBase?.name || baseUnitStr || 'Unit',
        factor: 1,
        isBase: true,
        baseUnitName: matchedBase ? (matchedBase.abbreviation || matchedBase.name) : baseUnitStr,
      }

      const subOptions = []
      const seenIds = new Set(matchedBase ? [matchedBase.id] : [])

      for (const u of displayUnits) {
        if (seenIds.has(u.id)) continue
        const uFactor = Number(u.factor ?? 1)
        if (!Number.isFinite(uFactor) || uFactor <= 0) continue

        const isLinkedChild = Boolean(matchedBase && u.parent_unit && Number(u.parent_unit) === Number(matchedBase.id))
        const isGlobalSubUnit = !u.parent_unit && uFactor !== 1

        if (isLinkedChild || isGlobalSubUnit) {
          seenIds.add(u.id)
          subOptions.push({
            key: `du-${u.id}`,
            id: u.id,
            label: (u.abbreviation || u.name || '').trim(),
            fullLabel: `${u.name} (${fmtFactor(uFactor)}×)`,
            factor: uFactor,
            isBase: false,
            baseUnitName: baseOption.baseUnitName,
          })
        }
      }

      subOptions.sort((a, b) => b.factor - a.factor)
      return [baseOption, ...subOptions]
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayUnits, isInternalWholesale])

  const getActiveUnitOption = (product) => {
    const opts = getUnitOptions(product)
    const pickedKey = selectedUnits[product.id]
    if (pickedKey) {
      const found = opts.find((o) => o.key === pickedKey)
      if (found) return found
    }
    return opts[0]
  }

  const getUnitPrice = (product, unitOpt) => {
    return roundMoney(getBasePrice(product) * Number(unitOpt?.factor ?? 1))
  }

  const makeCartKey = (productId, unitKey) => `${productId}__${unitKey || 'base'}`

  // ── Category tabs (unique non-empty category names with product counts) ───
  const categoryTabs = useMemo(() => {
    const counts = new Map()
    for (const p of products) {
      const name = getCategoryName(p.category).trim()
      if (name) counts.set(name, (counts.get(name) || 0) + 1)
    }
    const list = []
    const seen = new Set()
    for (const cat of categories) {
      const name = getCategoryName(cat).trim()
      if (!name || name === 'All' || seen.has(name)) continue
      seen.add(name)
      if (counts.has(name)) list.push({ name, count: counts.get(name) })
    }
    for (const [name, count] of counts.entries()) {
      if (!seen.has(name)) list.push({ name, count })
    }
    return list
  }, [categories, products])

  const availableSubCategories = useMemo(
    () =>
      Array.from(
        new Set(
          products
            .filter((p) => activeCategory === 'All' || getCategoryName(p.category) === activeCategory)
            .map((p) => p.sub_category?.name || p.sub_category || p.sub_category_name)
            .filter(Boolean)
        )
      ).sort(),
    [products, activeCategory]
  )

  const availableClasses = useMemo(
    () => Array.from(new Set(products.map((p) => p.variant).filter(Boolean))).sort(),
    [products]
  )

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return products
      .filter((p) => {
        const title = (p.name || p.title || '').toLowerCase()
        const matchesSearch = !q || title.includes(q)
        const matchesCat = activeCategory === 'All' || getCategoryName(p.category) === activeCategory
        const subStr = p.sub_category?.name || p.sub_category || p.sub_category_name
        const matchesSub = activeSubCategory === 'All' || subStr === activeSubCategory
        const matchesClass = activeClass === 'All' || p.variant === activeClass
        return matchesSearch && matchesCat && matchesSub && matchesClass
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  }, [products, searchQuery, activeCategory, activeSubCategory, activeClass])

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / itemsPerPage))
  const safePage = Math.min(currentPage, totalPages)
  const paginatedProducts = filteredProducts.slice((safePage - 1) * itemsPerPage, safePage * itemsPerPage)

  // ── Cart mutations ────────────────────────────────────────────────────────
  const getCartLine = (productId, unitKey) =>
    cart.find((item) => item.cartKey === makeCartKey(productId, unitKey))

  const getProductTotalLines = (productId) =>
    cart.filter((item) => item.id === productId)

  const setLineQuantity = (product, unitOpt, rawValue) => {
    const cartKey = makeCartKey(product.id, unitOpt.key)
    const cleaned = String(rawValue ?? '').replace(/[^\d]/g, '')

    if (cleaned === '' || cleaned === '0') {
      setCart((prev) => prev.filter((item) => item.cartKey !== cartKey))
      return
    }

    const num = parseInt(cleaned, 10)
    if (isNaN(num) || num <= 0) {
      setCart((prev) => prev.filter((item) => item.cartKey !== cartKey))
      return
    }

    const maxQty = getMaxQtyForUnit(product, unitOpt.factor)
    if (maxQty <= 0) return
    const clamped = Math.min(num, maxQty)
    const unitPrice = getUnitPrice(product, unitOpt)

    setCart((prev) => {
      const exists = prev.find((i) => i.cartKey === cartKey)
      if (exists) {
        return prev.map((i) =>
          i.cartKey === cartKey
            ? { ...i, quantity: clamped, unitPrice, selectedUnit: unitOpt }
            : i
        )
      }
      return [
        ...prev,
        {
          ...product,
          cartKey,
          selectedUnit: unitOpt,
          unitPrice,
          basePrice: getBasePrice(product),
          quantity: clamped,
        },
      ]
    })
  }

  const handleUnitChange = (product, newUnitKey) => {
    const opts = getUnitOptions(product)
    const nextOpt = opts.find((o) => o.key === newUnitKey) || opts[0]
    setSelectedUnits((prev) => ({ ...prev, [product.id]: nextOpt.key }))
  }

  const removeFromCart = (cartKey) => {
    setCart((prev) => prev.filter((item) => item.cartKey !== cartKey))
  }

  const updateCartDelta = (cartKey, delta) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.cartKey !== cartKey) return item
          const maxQty = getMaxQtyForUnit(item, item.selectedUnit?.factor || 1)
          const next = (parseInt(item.quantity, 10) || 0) + delta
          if (next <= 0) return null
          return { ...item, quantity: Math.min(next, maxQty) }
        })
        .filter(Boolean)
    )
  }

  const totalUnitsCount = cart.reduce((s, i) => s + (parseInt(i.quantity, 10) || 0), 0)
  const subtotal = cart.reduce(
    (sum, item) => sum + Number(item.unitPrice || 0) * (parseInt(item.quantity, 10) || 0),
    0
  )
  const tax = cart.reduce((sum, item) => {
    const rate = item.tax_rate ? parseFloat(item.tax_rate) / 100 : 0.05
    return sum + Number(item.unitPrice || 0) * (parseInt(item.quantity, 10) || 0) * rate
  }, 0)
  const effectiveTaxRate = subtotal > 0 ? (tax / subtotal) * 100 : 0
  const total = subtotal + tax

  const handlePlaceOrder = async () => {
    if (cart.length === 0) return
    setPlacingOrder(true)
    try {
      clearCart()
      cart.forEach((item) => {
        const opt = item.selectedUnit || {}
        const maxQty = getMaxQtyForUnit(item, opt.factor || 1)
        const finalQty = Math.min(Math.max(parseInt(item.quantity, 10) || 1, 1), maxQty)
        const unitPrice = roundMoney(item.unitPrice ?? getUnitPrice(item, opt))

        const cartProduct = {
          ...item,
          selected_unit_key: opt.key || 'base',
          display_unit_id: opt.id ?? null,
          selected_unit_name: opt.label || '',
          selected_unit_factor: opt.factor ?? 1,
          base_unit_name: opt.baseUnitName || getBaseUnit(item) || '',
          effectivePrice: unitPrice,
          // Keep min qty satisfied when ordering sub-units
          minimum_purchase: opt.factor && opt.factor < 1 ? 1 : item.minimum_purchase,
          restaurant_minimum_purchase: opt.factor && opt.factor < 1 ? 1 : item.restaurant_minimum_purchase,
        }
        delete cartProduct.cartKey
        delete cartProduct.selectedUnit
        delete cartProduct.unitPrice
        delete cartProduct.basePrice
        delete cartProduct.quantity

        addItem(cartProduct, unitPrice, finalQty)
      })
      router.push('/checkout')
    } catch (err) {
      console.error(err)
      alert('Failed to proceed to checkout')
    } finally {
      setPlacingOrder(false)
    }
  }

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Top Category Selector (Campos de Toledo inspired) */}
      <div className="text-center space-y-2.5">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => { setActiveCategory('All'); setActiveSubCategory('All'); setCurrentPage(1) }}
            className={`px-4 py-2 text-xs font-bold uppercase tracking-wide rounded-md border transition-colors cursor-pointer ${
              activeCategory === 'All'
                ? 'border-[#00694C] bg-[#00694C] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:border-[#00694C]/50 hover:text-[#00694C]'
            }`}
          >
            All Products ({products.length})
          </button>
          {categoryTabs.map((tab) => {
            const active = activeCategory === tab.name
            return (
              <button
                key={tab.name}
                type="button"
                onClick={() => { setActiveCategory(tab.name); setActiveSubCategory('All'); setCurrentPage(1) }}
                className={`px-4 py-2 text-xs font-bold uppercase tracking-wide rounded-md border transition-colors cursor-pointer ${
                  active
                    ? 'border-[#00694C] bg-[#00694C] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-[#00694C]/50 hover:text-[#00694C]'
                }`}
              >
                {tab.name} ({tab.count})
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Split: Order Sheet + Sticky Order Summary */}
      <div className="flex flex-col xl:flex-row gap-4 items-start">
        {/* Order Sheet Card */}
        <div className="flex-1 w-full min-w-0 bg-white border border-slate-300 rounded-md shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          {/* Clean Header Bar */}
          <div className="bg-white border-b border-slate-200 px-4 py-3 rounded-t-[5px] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-baseline gap-2 min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 tracking-tight truncate">
                Order Sheet
              </h2>
              <span className="text-xs text-slate-400 tabular-nums shrink-0">
                {filteredProducts.length} {filteredProducts.length === 1 ? 'product' : 'products'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {totalUnitsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setSummaryOpen(true)}
                  className="xl:hidden inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-medium cursor-pointer transition-colors"
                >
                  <ShoppingBag size={13} className="text-[#00694C]" />
                  <span className="tabular-nums">{totalUnitsCount} {totalUnitsCount === 1 ? 'item' : 'items'}</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-semibold text-[#00694C] tabular-nums">€{subtotal.toFixed(2)}</span>
                </button>
              )}
              <span className="hidden lg:inline text-[11px] text-slate-400">
                Set quantity &amp; unit to add
              </span>
            </div>
          </div>

          {/* Compact Search & Secondary Filters */}
          <div className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:flex-1 sm:min-w-[180px] sm:max-w-sm">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1) }}
                placeholder="Search product name..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-[#00694C] focus:border-[#00694C]"
              />
            </div>

            {availableSubCategories.length > 0 && (
              <div className="w-[calc(50%-4px)] sm:w-[170px]">
                <SearchableSelect
                  value={activeSubCategory}
                  onChange={(val) => { setActiveSubCategory(val); setCurrentPage(1) }}
                  options={[
                    { label: 'All Subcategories', value: 'All' },
                    ...availableSubCategories.map((sub) => ({ label: sub, value: sub })),
                  ]}
                  placeholder="All Subcategories"
                />
              </div>
            )}

            {availableClasses.length > 0 && (
              <div className="w-[calc(50%-4px)] sm:w-[140px]">
                <SearchableSelect
                  value={activeClass}
                  onChange={(val) => { setActiveClass(val); setCurrentPage(1) }}
                  options={[
                    { label: 'All Classes', value: 'All' },
                    ...availableClasses.map((cls) => ({ label: cls, value: cls })),
                  ]}
                  placeholder="All Classes"
                />
              </div>
            )}
          </div>

          {/* Order Sheet Grid (Campos de Toledo 3-column cell table) */}
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
              <div className="w-7 h-7 border-[3px] border-[#00694C] border-t-transparent rounded-full animate-spin" />
              <span>Loading wholesale catalog…</span>
            </div>
          ) : paginatedProducts.length === 0 ? (
            <div className="py-14 text-center text-sm text-slate-500">
              No products found for the selected filter.
            </div>
          ) : (
            <div className={`grid grid-cols-1 ${cart.length > 0 ? 'md:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'} border-collapse`}>
              {paginatedProducts.map((product) => {
                const unitOpts = getUnitOptions(product)
                const activeUnit = getActiveUnitOption(product)
                const lineItem = getCartLine(product.id, activeUnit.key)
                const allLinesForProduct = getProductTotalLines(product.id)
                const qtyValue = lineItem ? String(lineItem.quantity) : ''
                const isSelected = allLinesForProduct.length > 0
                const isActiveUnitInCart = Boolean(lineItem && lineItem.quantity > 0)

                const basePrice = getBasePrice(product)
                const activePrice = getUnitPrice(product, activeUnit)
                const maxQty = getMaxQtyForUnit(product, activeUnit.factor)
                const outOfStock = maxQty <= 0
                const step = getMinPurchase(product)

                return (
                  <div
                    key={product.id}
                    className={`border-b border-r border-slate-200 px-3 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 transition-colors min-w-0 ${
                      isSelected
                        ? 'bg-[#ECF7E4]/75 border-l-2 border-l-[#00694C]'
                        : outOfStock
                          ? 'bg-slate-50/70 opacity-65'
                          : 'bg-white hover:bg-slate-50/70'
                    }`}
                  >
                    {/* Product Name & Live Price */}
                    <div className="min-w-0 flex-1 pr-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="text-[12px] font-bold uppercase tracking-tight text-slate-900 truncate"
                          title={product.name || product.title}
                        >
                          {product.name || product.title}
                        </span>
                        {product.variant && (
                          <span className="px-1 py-[1px] text-[9px] font-bold rounded bg-slate-800 text-white uppercase shrink-0">
                            {product.variant}
                          </span>
                        )}
                      </div>

                      <div className="flex items-baseline gap-1.5 flex-wrap mt-0.5 text-[11px] tabular-nums">
                        <span className={`font-bold ${!activeUnit.isBase ? 'text-[#00694C]' : 'text-slate-700'}`}>
                          €{activePrice.toFixed(2)}
                        </span>
                        <span className="text-[10px] text-slate-500 font-medium">
                          / {activeUnit.label}
                        </span>
                        {!activeUnit.isBase && (
                          <span className="text-[9.5px] text-[#00694C]/80 font-semibold">
                            ({fmtFactor(activeUnit.factor)}× €{basePrice.toFixed(2)})
                          </span>
                        )}
                        {outOfStock && (
                          <span className="text-[9.5px] font-bold text-red-600 uppercase">Out of stock</span>
                        )}
                        {!outOfStock && step > 1 && activeUnit.isBase && (
                          <span className="text-[9.5px] text-amber-700 font-medium">Min {step}</span>
                        )}
                      </div>

                      {allLinesForProduct.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {allLinesForProduct.map((ln) => (
                            <span
                              key={ln.cartKey}
                              className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded bg-[#00694C]/10 text-[#00694C] text-[9.5px] font-bold tabular-nums"
                            >
                              {ln.quantity} {ln.selectedUnit?.label} · €{(Number(ln.unitPrice) * Number(ln.quantity)).toFixed(2)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Qty Input + Select Unit Dropdown (inline, Campos de Toledo style) */}
                    <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto justify-end">
                      <input
                        type="number"
                        min="0"
                        max={Number.isFinite(maxQty) ? maxQty : undefined}
                        inputMode="numeric"
                        disabled={outOfStock}
                        value={qtyValue}
                        onChange={(e) => setLineQuantity(product, activeUnit, e.target.value)}
                        placeholder="Qty"
                        aria-label={`Quantity for ${product.name || product.title}`}
                        className={`w-[54px] px-2 py-1.5 text-xs font-semibold text-center rounded border tabular-nums focus:outline-none focus:ring-1 focus:ring-[#00694C] focus:border-[#00694C] ${
                          isActiveUnitInCart
                            ? 'bg-white border-[#00694C] text-[#00694C]'
                            : 'bg-white border-slate-300 text-slate-800 placeholder:text-slate-400'
                        } disabled:bg-slate-100 disabled:cursor-not-allowed`}
                      />

                      <UnitDropdown
                        options={unitOpts}
                        value={activeUnit.key}
                        basePrice={basePrice}
                        disabled={outOfStock}
                        onChange={(nextKey) => handleUnitChange(product, nextKey)}
                        ariaLabel={`Unit for ${product.name || product.title}`}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
              <span className="tabular-nums">
                Showing {(safePage - 1) * itemsPerPage + 1}–{Math.min(safePage * itemsPerPage, filteredProducts.length)} of {filteredProducts.length}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safePage === 1}
                  className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="px-2 font-semibold tabular-nums">{safePage} / {totalPages}</span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage === totalPages}
                  className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Desktop Sticky Order Summary Panel — shown only when at least 1 product is selected */}
        {cart.length > 0 && (
        <aside className="hidden xl:flex flex-col w-[300px] shrink-0 bg-white border border-slate-300 rounded-md overflow-hidden sticky top-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] animate-in slide-in-from-right-4 fade-in duration-200">
          <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900 tracking-tight">Order Summary</span>
            <span className="text-xs font-medium text-slate-500 tabular-nums">
              {totalUnitsCount} {totalUnitsCount === 1 ? 'item' : 'items'}
            </span>
          </div>

          <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100">
            {cart.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-400">
                <ShoppingBag size={26} className="mx-auto mb-2 opacity-30" />
                <p className="font-medium text-slate-500">Your order list is empty</p>
                <p className="mt-1">Type a quantity and pick a unit in the table.</p>
              </div>
            ) : (
              cart.map((item) => {
                const opt = item.selectedUnit || {}
                const factor = Number(opt.factor ?? 1)
                const qty = parseInt(item.quantity, 10) || 0
                const unitLabel = opt.label || getBaseUnit(item)
                const equiv = factor !== 1 && opt.baseUnitName
                  ? `${parseFloat((factor * qty).toFixed(4))} ${opt.baseUnitName}`
                  : null
                const maxQty = getMaxQtyForUnit(item, factor)

                return (
                  <div key={item.cartKey} className="px-3 py-2.5 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-900 uppercase truncate" title={item.name || item.title}>
                        {item.name || item.title}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                        €{Number(item.unitPrice || 0).toFixed(2)} / {unitLabel}
                        {equiv && <span className="text-[#00694C] font-semibold ml-1">(≈ {equiv})</span>}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1.5">
                        <button
                          type="button"
                          onClick={() => updateCartDelta(item.cartKey, -1)}
                          className="w-5 h-5 rounded border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          <Minus size={11} />
                        </button>
                        <span className="min-w-[20px] text-center font-bold tabular-nums">{qty}</span>
                        <button
                          type="button"
                          disabled={qty >= maxQty}
                          onClick={() => updateCartDelta(item.cartKey, 1)}
                          className="w-5 h-5 rounded border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                        >
                          <Plus size={11} />
                        </button>
                        <span className="text-[10px] font-semibold text-slate-500 uppercase ml-0.5">{unitLabel}</span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <span className="font-bold text-slate-900 tabular-nums">
                        €{(Number(item.unitPrice || 0) * qty).toFixed(2)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeFromCart(item.cartKey)}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                        title="Remove"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>

          <div className="p-3 border-t border-slate-200 bg-slate-50 space-y-2">
            <div className="space-y-1 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>€{subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Tax {cart.length > 0 ? `(${Number(effectiveTaxRate.toFixed(1))}%)` : ''}</span>
                <span>€{tax.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-[#085041] pt-1.5 border-t border-slate-200">
                <span>Total</span>
                <span>€{total.toFixed(2)}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handlePlaceOrder}
              disabled={cart.length === 0 || placingOrder}
              className="w-full py-2.5 rounded bg-[#00694C] hover:bg-[#085041] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              {placingOrder ? 'Processing…' : 'Proceed to Checkout'}
              <ArrowRight size={14} />
            </button>

            <p className="text-[10px] text-center text-slate-400">Ref: {orderNumber}</p>
          </div>
        </aside>
        )}
      </div>

      {/* Floating Mobile/Tablet Order Summary Drawer */}
      {summaryOpen && (
        <div className="xl:hidden fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/40" onClick={() => setSummaryOpen(false)} />
          <div className="relative w-full max-w-sm bg-white h-full flex flex-col shadow-2xl">
            <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
              <div className="flex items-baseline gap-2">
                <span className="font-semibold text-sm text-slate-900">Order Summary</span>
                <span className="text-xs text-slate-400 tabular-nums">
                  {totalUnitsCount} {totalUnitsCount === 1 ? 'item' : 'items'}
                </span>
              </div>
              <button type="button" onClick={() => setSummaryOpen(false)} className="p-1 rounded text-slate-500 hover:bg-slate-100 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {cart.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">No items added yet.</div>
              ) : (
                cart.map((item) => {
                  const opt = item.selectedUnit || {}
                  const factor = Number(opt.factor ?? 1)
                  const qty = parseInt(item.quantity, 10) || 0
                  const unitLabel = opt.label || getBaseUnit(item)
                  const equiv = factor !== 1 && opt.baseUnitName
                    ? `${parseFloat((factor * qty).toFixed(4))} ${opt.baseUnitName}`
                    : null
                  return (
                    <div key={item.cartKey} className="px-4 py-3 flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-slate-900 uppercase truncate">{item.name || item.title}</p>
                        <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                          {qty} {unitLabel} × €{Number(item.unitPrice || 0).toFixed(2)}
                          {equiv && <span className="text-[#00694C] font-semibold ml-1">(≈ {equiv})</span>}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-bold text-slate-900 tabular-nums">
                          €{(Number(item.unitPrice || 0) * qty).toFixed(2)}
                        </span>
                        <button type="button" onClick={() => removeFromCart(item.cartKey)} className="text-slate-400 hover:text-red-600 cursor-pointer">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 space-y-2.5">
              <div className="flex justify-between text-sm font-bold text-[#085041] tabular-nums">
                <span>Total Payable</span>
                <span>€{total.toFixed(2)}</span>
              </div>
              <button
                type="button"
                onClick={handlePlaceOrder}
                disabled={cart.length === 0 || placingOrder}
                className="w-full py-3 rounded bg-[#00694C] hover:bg-[#085041] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                {placingOrder ? 'Processing…' : 'Proceed to Checkout'}
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Bottom Bar on Mobile/Tablet when cart has items */}
      {cart.length > 0 && !summaryOpen && (
        <div className="xl:hidden sticky bottom-3 z-30 flex justify-end pointer-events-none">
          <button
            type="button"
            onClick={() => setSummaryOpen(true)}
            className="pointer-events-auto inline-flex items-center gap-3 px-4 py-2.5 rounded-lg bg-[#085041] text-white shadow-lg border border-emerald-700 text-xs font-bold cursor-pointer hover:bg-[#064034] transition-colors"
          >
            <ShoppingBag size={15} className="text-emerald-200" />
            <span>{totalUnitsCount} Items</span>
            <span className="h-3.5 w-px bg-white/25" />
            <span className="tabular-nums text-emerald-100">€{total.toFixed(2)}</span>
          </button>
        </div>
      )}
    </div>
  )
}
