'use client'

import { useState, useEffect, useMemo } from 'react'
import { X, Plus, Minus, Trash2, Search, Package, AlertCircle, Loader2, Check } from 'lucide-react'

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000/api').replace(/\/$/, '')

function fmtMoney(n) {
  return Number(n || 0).toLocaleString('en-IE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function fmtFactor(val) {
  const n = Number(val ?? 1)
  if (!Number.isFinite(n)) return '1'
  return parseFloat(n.toFixed(4)).toString()
}

function roundMoney(val) {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100
}

function makeDraftItems(order) {
  const raw = Array.isArray(order?.items) ? order.items : []
  return raw.map((item, idx) => {
    const productId = item.product || item.productId || null
    const leftoverPackId = item.leftover_pack || item.leftoverPack || null
    const unitName = item.unit_name || item.unitName || item.size_name || ''
    const unitFactor = Number(item.unit_factor ?? item.unitFactor ?? 1) || 1
    const baseUnitName = item.base_unit_name || item.baseUnitName || ''
    const key = productId
      ? `p:${productId}:${unitName.toLowerCase()}:${fmtFactor(unitFactor)}`
      : leftoverPackId
        ? `pack:${leftoverPackId}`
        : `row:${item.id || idx}`

    return {
      key,
      product: productId,
      leftover_pack: leftoverPackId,
      name: item.product_name || item.productName || 'Item',
      image: item.product_image || item.productImage || null,
      unit_name: unitName,
      unit_factor: unitFactor,
      base_unit_name: baseUnitName,
      display_unit: item.display_unit || null,
      unit_price: Number(item.unit_price ?? item.unitPrice ?? 0),
      quantity: Math.max(1, parseInt(item.quantity, 10) || 1),
      color: item.color || null,
      size: item.size || null,
      isPack: Boolean(leftoverPackId && !productId),
    }
  })
}

export default function EditOrderModal({
  open,
  order,
  onClose,
  onSaved,
  authFetch,
  accessToken,
  isWholesale = false,
  isInternalWholesale = true,
}) {
  const [items, setItems] = useState(() => makeDraftItems(order))
  const [showCatalog, setShowCatalog] = useState(false)
  const [catalog, setCatalog] = useState([])
  const [displayUnits, setDisplayUnits] = useState([])
  const [pickedUnitMap, setPickedUnitMap] = useState({})
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const orderNumber = order?.order_number || order?.orderNumber || ''
  const originalSubtotal = useMemo(
    () =>
      makeDraftItems(order).reduce(
        (sum, it) => sum + Number(it.unit_price || 0) * Number(it.quantity || 0),
        0
      ),
    [order]
  )
  const originalTotal = Number(order?.total_amount ?? order?.total ?? originalSubtotal)
  const originalPromo = Number(order?.promo_discount ?? 0)
  const deliveryFee = Math.max(
    0,
    roundMoney(originalTotal - Math.max(0, originalSubtotal - originalPromo))
  )

  const newSubtotal = useMemo(
    () => roundMoney(items.reduce((sum, it) => sum + Number(it.unit_price || 0) * Number(it.quantity || 0), 0)),
    [items]
  )
  const newEffectivePromo = Math.min(newSubtotal, originalPromo)
  const estimatedTotal = Math.max(0, roundMoney(newSubtotal - newEffectivePromo + deliveryFee))
  const diff = roundMoney(estimatedTotal - originalTotal)

  const hasChanges = useMemo(() => {
    const orig = makeDraftItems(order)
    if (orig.length !== items.length) return true
    const map = new Map(orig.map((it) => [it.key, it.quantity]))
    return items.some((it) => map.get(it.key) !== it.quantity)
  }, [order, items])

  // Load product catalog & display units when user opens "Add Product"
  useEffect(() => {
    if (!open || !showCatalog || catalog.length > 0) return
    let active = true
    const headers = accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
    Promise.resolve()
      .then(() => {
        if (active) setCatalogLoading(true)
        return Promise.all([
          fetch(`${API_BASE}/products/products/?page_size=500`, { headers, cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : []))
            .catch(() => []),
          isWholesale
            ? fetch(`${API_BASE}/products/display-units/`, { headers, cache: 'no-store' })
                .then((r) => (r.ok ? r.json() : []))
                .catch(() => [])
            : Promise.resolve([]),
        ])
      })
      .then(([prodRes, unitRes]) => {
        if (!active) return
        const pList = Array.isArray(prodRes) ? prodRes : (prodRes?.results || [])
        setCatalog(pList.filter((p) => p.is_active !== false))
        const uList = Array.isArray(unitRes) ? unitRes : (unitRes?.results || [])
        setDisplayUnits(uList)
      })
      .finally(() => {
        if (active) setCatalogLoading(false)
      })
    return () => {
      active = false
    }
  }, [open, showCatalog, catalog.length, accessToken, isWholesale])

  // ── Tier pricing & unit options helpers ───────────────────────────────────
  const getTierBasePrice = (prod) => {
    if (isWholesale) {
      if (!isInternalWholesale) {
        const rd = prod.restaurant_discount_price ? Number(prod.restaurant_discount_price) : 0
        const rp = prod.restaurant_price ? Number(prod.restaurant_price) : 0
        if (rd > 0 && (!rp || rd < rp)) return rd
        if (rp > 0) return rp
      }
      const wd = prod.wholesale_discount_price ? Number(prod.wholesale_discount_price) : 0
      const wp = prod.wholesale_price ? Number(prod.wholesale_price) : 0
      if (wd > 0 && (!wp || wd < wp)) return wd
      if (wp > 0) return wp
    }
    const d = prod.discount_price ? Number(prod.discount_price) : 0
    const p = prod.price ? Number(prod.price) : 0
    if (d > 0 && (!p || d < p)) return d
    return p
  }

  const getProductBaseUnit = (prod) => {
    if (isWholesale) {
      if (!isInternalWholesale) return (prod.restaurant_unit || prod.wholesale_unit || prod.unit || '').trim()
      return (prod.wholesale_unit || prod.unit || '').trim()
    }
    return (prod.unit || '').trim()
  }

  const getProductStock = (prod) => {
    if (isWholesale) {
      if (!isInternalWholesale) {
        if (prod.is_unlimited_restaurant_stock) return Infinity
        if (prod.restaurant_stock !== undefined && prod.restaurant_stock !== null) return Number(prod.restaurant_stock)
      }
      if (prod.is_unlimited_wholesale_stock) return Infinity
      if (prod.wholesale_stock !== undefined && prod.wholesale_stock !== null) return Number(prod.wholesale_stock)
    }
    if (prod.is_unlimited_stock) return Infinity
    return Number(prod.stock ?? 0)
  }

  const getUnitOptions = (prod) => {
    const baseStr = getProductBaseUnit(prod)
    if (!isWholesale) {
      return [{ key: 'base', id: null, label: baseStr || 'unit', factor: 1, isBase: true, baseUnitName: baseStr }]
    }
    const norm = baseStr.toLowerCase()
    const matchedBase = norm
      ? displayUnits.find(
          (u) =>
            (u.abbreviation || '').trim().toLowerCase() === norm ||
            (u.name || '').trim().toLowerCase() === norm
        )
      : null

    const baseOpt = {
      key: matchedBase ? `du-${matchedBase.id}` : 'base',
      id: matchedBase?.id ?? null,
      label: matchedBase ? (matchedBase.abbreviation || matchedBase.name) : (baseStr || 'unit'),
      factor: 1,
      isBase: true,
      baseUnitName: matchedBase ? (matchedBase.abbreviation || matchedBase.name) : baseStr,
    }

    const subs = []
    const seen = new Set(matchedBase ? [matchedBase.id] : [])
    for (const u of displayUnits) {
      if (seen.has(u.id)) continue
      const f = Number(u.factor ?? 1)
      if (!Number.isFinite(f) || f <= 0) continue
      const isChild = Boolean(matchedBase && u.parent_unit && Number(u.parent_unit) === Number(matchedBase.id))
      const isGlobalSub = !u.parent_unit && f !== 1
      if (isChild || isGlobalSub) {
        seen.add(u.id)
        subs.push({
          key: `du-${u.id}`,
          id: u.id,
          label: (u.abbreviation || u.name || '').trim(),
          factor: f,
          isBase: false,
          baseUnitName: baseOpt.baseUnitName,
        })
      }
    }
    subs.sort((a, b) => b.factor - a.factor)
    return [baseOpt, ...subs]
  }

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase()
    return catalog
      .filter((p) => {
        if (!q) return true
        return [p.name, p.variant, p.category?.name].filter(Boolean).join(' ').toLowerCase().includes(q)
      })
      .slice(0, 30)
  }, [catalog, search])

  // ── Draft item actions ────────────────────────────────────────────────────
  const updateQty = (key, nextQty) => {
    setError('')
    const parsed = parseInt(nextQty, 10)
    if (isNaN(parsed) || parsed < 1) return
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, quantity: parsed } : it)))
  }

  const removeItem = (key) => {
    if (items.length <= 1) {
      setError('An order must have at least one item. Use Cancel Order to remove the entire order.')
      return
    }
    setError('')
    setItems((prev) => prev.filter((it) => it.key !== key))
  }

  const addCatalogProduct = (prod, unitOpt) => {
    setError('')
    const factor = Number(unitOpt?.factor ?? 1)
    const unitName = isWholesale ? (unitOpt?.label || getProductBaseUnit(prod)) : ''
    const unitPrice = roundMoney(getTierBasePrice(prod) * factor)
    const key = `p:${prod.id}:${unitName.toLowerCase()}:${fmtFactor(factor)}`

    setItems((prev) => {
      const existing = prev.find((it) => it.key === key)
      if (existing) {
        return prev.map((it) => (it.key === key ? { ...it, quantity: it.quantity + 1 } : it))
      }
      return [
        ...prev,
        {
          key,
          product: prod.id,
          leftover_pack: null,
          name: prod.variant ? `${prod.name} (${prod.variant})` : prod.name,
          image: prod.thumbnail_url || null,
          unit_name: unitName,
          unit_factor: factor,
          base_unit_name: unitOpt?.baseUnitName || getProductBaseUnit(prod),
          display_unit: unitOpt?.id ?? null,
          unit_price: unitPrice,
          quantity: 1,
          color: null,
          size: null,
          isPack: false,
        },
      ]
    })
  }

  const handleSave = async () => {
    if (!orderNumber || items.length === 0 || saving) return
    setSaving(true)
    setError('')

    const payload = {
      items: items.map((it) =>
        it.isPack
          ? { leftover_pack: it.leftover_pack, quantity: it.quantity }
          : {
              product: it.product,
              quantity: it.quantity,
              ...(it.display_unit ? { display_unit: Number(it.display_unit) } : {}),
              ...(it.unit_name ? { unit_name: it.unit_name } : {}),
              ...(it.color ? { color: it.color } : {}),
              ...(it.size ? { size: it.size } : {}),
            }
      ),
    }

    try {
      const url = `${API_BASE}/orders/${encodeURIComponent(orderNumber)}/edit-items/`
      let res
      if (accessToken) {
        res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(payload),
        })
      } else if (authFetch) {
        res = await authFetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      } else {
        throw new Error('Authentication required to edit this order.')
      }

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data?.detail || data?.error || `Failed to update order (HTTP ${res.status})`)
      }

      onSaved?.(data)
      onClose?.()
    } catch (err) {
      setError(err?.message || 'Unable to save order changes.')
    } finally {
      setSaving(false)
    }
  }

  if (!open || !order) return null

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center p-3 sm:p-4">
      <div className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]" onClick={() => !saving && onClose?.()} />

      <div className="relative w-full max-w-2xl max-h-[90vh] bg-white rounded-xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-slate-900 tracking-tight">
                Edit Order <span className="font-mono text-[#00694C]">#{orderNumber}</span>
              </h2>
              <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-bold uppercase tracking-wider">
                Pending
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Update quantities, remove items, or add new products before processing starts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => !saving && onClose?.()}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Current Order Items */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Order Items ({items.length})
              </span>
              <button
                type="button"
                onClick={() => setShowCatalog((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#00694C] hover:text-[#085041] cursor-pointer"
              >
                <Plus size={13} />
                {showCatalog ? 'Hide Catalog' : 'Add Product'}
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {items.map((item) => (
                <div key={item.key} className="px-3.5 py-2.5 flex items-center gap-3 flex-wrap sm:flex-nowrap">
                  <div className="w-10 h-10 rounded-md bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                    {item.image ? (
                      <img src={item.image} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Package size={15} className="text-slate-400" />
                    )}
                  </div>

                  <div className="flex-1 min-w-[140px]">
                    <p className="text-xs font-semibold text-slate-900 truncate">{item.name}</p>
                    <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      <span>€{fmtMoney(item.unit_price)}</span>
                      {item.unit_name && (
                        <span className="px-1.5 py-[1px] rounded bg-slate-100 text-slate-600 font-semibold text-[10px] uppercase">
                          {item.unit_name}
                          {item.unit_factor !== 1 ? ` · ${fmtFactor(item.unit_factor)}×` : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 ml-auto">
                    <div className="inline-flex items-center rounded-md border border-slate-200 bg-white">
                      <button
                        type="button"
                        disabled={item.quantity <= 1}
                        onClick={() => updateQty(item.key, item.quantity - 1)}
                        className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                        aria-label="Decrease quantity"
                      >
                        <Minus size={12} />
                      </button>
                      <input
                        type="number"
                        min="1"
                        value={item.quantity}
                        onChange={(e) => updateQty(item.key, e.target.value)}
                        className="w-10 h-7 text-center text-xs font-semibold text-slate-900 border-x border-slate-200 focus:outline-none tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => updateQty(item.key, item.quantity + 1)}
                        className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
                        aria-label="Increase quantity"
                      >
                        <Plus size={12} />
                      </button>
                    </div>

                    <span className="w-16 text-right text-xs font-bold text-slate-900 tabular-nums">
                      €{fmtMoney(item.unit_price * item.quantity)}
                    </span>

                    <button
                      type="button"
                      onClick={() => removeItem(item.key)}
                      title={items.length <= 1 ? 'Cannot remove last item' : 'Remove item'}
                      className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Inline Add Product Picker */}
          {showCatalog && (
            <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50/50">
              <div className="p-3 border-b border-slate-200 bg-white">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search product to add…"
                    autoFocus
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#00694C] focus:border-[#00694C]"
                  />
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                {catalogLoading ? (
                  <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 size={14} className="animate-spin" /> Loading products…
                  </div>
                ) : filteredCatalog.length > 0 ? (
                  filteredCatalog.map((prod) => {
                    const unitOpts = getUnitOptions(prod)
                    const chosenKey = pickedUnitMap[prod.id]
                    const activeOpt = unitOpts.find((o) => o.key === chosenKey) || unitOpts[0]
                    const price = roundMoney(getTierBasePrice(prod) * Number(activeOpt.factor ?? 1))
                    const stock = getProductStock(prod)
                    const outOfStock = stock !== Infinity && stock <= 0
                    const itemKey = `p:${prod.id}:${(isWholesale ? activeOpt.label : '').toLowerCase()}:${fmtFactor(activeOpt.factor)}`
                    const alreadyIn = items.some((it) => it.key === itemKey)

                    return (
                      <div key={prod.id} className="px-3 py-2 flex items-center gap-2.5 bg-white hover:bg-slate-50/70">
                        <div className="w-8 h-8 rounded bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                          {prod.thumbnail_url ? (
                            <img src={prod.thumbnail_url} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Package size={12} className="text-slate-400" />
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {prod.name}
                            {prod.variant ? <span className="ml-1 text-[10px] text-slate-400">({prod.variant})</span> : null}
                          </p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            €{fmtMoney(price)} / {activeOpt.label || 'unit'}
                            {outOfStock && <span className="ml-1.5 text-red-600 font-semibold">Out of stock</span>}
                          </p>
                        </div>

                        {isWholesale && unitOpts.length > 1 && (
                          <select
                            value={activeOpt.key}
                            onChange={(e) => setPickedUnitMap((m) => ({ ...m, [prod.id]: e.target.value }))}
                            className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 bg-white text-slate-700 cursor-pointer focus:outline-none focus:border-[#00694C]"
                          >
                            {unitOpts.map((opt) => (
                              <option key={opt.key} value={opt.key}>
                                {opt.isBase ? opt.label : `${opt.label} (${fmtFactor(opt.factor)}×)`}
                              </option>
                            ))}
                          </select>
                        )}

                        <button
                          type="button"
                          disabled={outOfStock}
                          onClick={() => addCatalogProduct(prod, activeOpt)}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                            alreadyIn
                              ? 'bg-emerald-50 text-[#00694C] border border-emerald-200 hover:bg-emerald-100'
                              : 'bg-[#00694C] text-white hover:bg-[#085041]'
                          }`}
                        >
                          {alreadyIn ? <Check size={11} /> : <Plus size={11} />}
                          {alreadyIn ? '+1' : 'Add'}
                        </button>
                      </div>
                    )
                  })
                ) : (
                  <div className="py-6 text-center text-xs text-slate-400">No matching products</div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Summary */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-baseline gap-3 flex-wrap text-xs tabular-nums">
            <span className="text-slate-500">
              Previous: <strong className="text-slate-700">€{fmtMoney(originalTotal)}</strong>
            </span>
            <span className="text-slate-300">→</span>
            <span className="text-sm font-bold text-slate-900">
              New Total: <span className="text-[#00694C]">€{fmtMoney(estimatedTotal)}</span>
            </span>
            {diff !== 0 && (
              <span className={`px-1.5 py-0.5 rounded text-[10.5px] font-bold ${
                diff > 0 ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              }`}>
                {diff > 0 ? `+€${fmtMoney(diff)}` : `-€${fmtMoney(Math.abs(diff))}`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || !hasChanges || items.length === 0}
              onClick={handleSave}
              className="px-4 py-2 rounded-lg bg-[#00694C] hover:bg-[#085041] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {saving && <Loader2 size={13} className="animate-spin" />}
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
