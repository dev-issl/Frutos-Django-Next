// 'use client'

// import { createContext, useContext, useReducer, useState, useEffect } from 'react'

// const CartContext = createContext(null)

// function cartReducer(state, action) {
//   switch (action.type) {
//     case 'ADD_ITEM': {
//       const existing = state.items.find(i => i.id === action.product.id)
//       if (existing) {
//         return {
//           ...state,
//           items: state.items.map(i =>
//             i.id === action.product.id
//               ? {
//                   ...i,
//                   qty: i.qty + action.qty,
//                   price: action.effectivePrice || action.product.price,
//                 }
//               : i
//           ),
//         }
//       }
//       return {
//         ...state,
//         items: [
//           ...state.items,
//           {
//             ...action.product,
//             price:         action.effectivePrice || action.product.price,
//             originalPrice: action.product.price,
//             qty:           action.qty,
//           },
//         ],
//       }
//     }
//     case 'REMOVE_ITEM':
//       return { ...state, items: state.items.filter(i => i.id !== action.id) }
//     case 'UPDATE_QTY': {
//       if (action.qty < 1) {
//         return { ...state, items: state.items.filter(i => i.id !== action.id) }
//       }
//       return {
//         ...state,
//         items: state.items.map(i =>
//           i.id === action.id ? { ...i, qty: action.qty } : i
//         ),
//       }
//     }
//     case 'HYDRATE':
//       return { ...state, items: action.items }
//     case 'CLEAR_CART':
//       return { ...state, items: [] }
//     default:
//       return state
//   }
// }

// export function CartProvider({ children }) {
//   const [state, dispatch]             = useReducer(cartReducer, { items: [] })
//   const [sidebarOpen, setSidebarOpen] = useState(false)
//   const [fulfillment, setFulfillment] = useState('delivery')
//   const [hydrated, setHydrated]       = useState(false)

//   // ── Restore cart from localStorage on first mount
//   useEffect(() => {
//     try {
//       const saved = localStorage.getItem('cart_items')
//       if (saved) {
//         const parsed = JSON.parse(saved)
//         if (Array.isArray(parsed) && parsed.length > 0) {
//           dispatch({ type: 'HYDRATE', items: parsed })
//         }
//       }
//     } catch {}
//     setHydrated(true)
//   }, [])

//   // ── Persist to localStorage whenever items change (only after hydration)
//   useEffect(() => {
//     if (hydrated) {
//       localStorage.setItem('cart_items', JSON.stringify(state.items))
//     }
//   }, [state.items, hydrated])

//   const totalItems = state.items.reduce((sum, i) => sum + i.qty, 0)
//   const subtotal   = state.items.reduce((sum, i) => sum + i.price * i.qty, 0)

//   function addItem(product, effectivePrice = null, qty = 1) {
//     dispatch({ type: 'ADD_ITEM', product, effectivePrice, qty })
//     setSidebarOpen(true)
//   }

//   function removeItem(id)     { dispatch({ type: 'REMOVE_ITEM', id }) }
//   function updateQty(id, qty) { dispatch({ type: 'UPDATE_QTY', id, qty }) }
//   function clearCart()        { dispatch({ type: 'CLEAR_CART' }) }

//   return (
//     <CartContext.Provider value={{
//       items: state.items,
//       totalItems,
//       subtotal,
//       fulfillment,
//       setFulfillment,
//       sidebarOpen,
//       setSidebarOpen,
//       addItem,
//       removeItem,
//       updateQty,
//       clearCart,
//     }}>
//       {children}
//     </CartContext.Provider>
//   )
// }

// export function useCart() {
//   const ctx = useContext(CartContext)
//   if (!ctx) throw new Error('useCart must be used within CartProvider')
//   return ctx
// }


'use client'

import { createContext, useContext, useReducer, useState, useEffect } from 'react'

const CartContext = createContext(null)

function cartReducer(state, action) {
  switch (action.type) {
    case 'ADD_ITEM': {
      const itemType = action.product.item_type || 'product'
      const unitKey = action.product.selected_unit_key || ''
      const existing = state.items.find(
        i => i.id === action.product.id && (i.item_type || 'product') === itemType && (i.selected_unit_key || '') === unitKey
      )
      if (existing) {
        return {
          ...state,
          items: state.items.map(i =>
            (i.id === action.product.id && (i.item_type || 'product') === itemType && (i.selected_unit_key || '') === unitKey)
              ? {
                  ...i,
                  qty: i.qty + action.qty,
                  price: action.effectivePrice || action.product.price,
                }
              : i
          ),
        }
      }
      return {
        ...state,
        items: [
          ...state.items,
          {
            ...action.product,
            item_type:         itemType,
            selected_unit_key: unitKey,
            price:             action.effectivePrice || action.product.price,
            originalPrice:     action.product.price,
            qty:               action.qty,
          },
        ],
      }
    }
    case 'REMOVE_ITEM': {
      const targetUnitKey = action.selected_unit_key ?? null
      return {
        ...state,
        items: state.items.filter(i => {
          const sameBase = i.id === action.id && (i.item_type || 'product') === action.item_type
          if (!sameBase) return true
          if (targetUnitKey === null) return false
          return (i.selected_unit_key || '') !== targetUnitKey
        }),
      }
    }
    case 'UPDATE_QTY': {
      const targetUnitKey = action.selected_unit_key ?? null
      if (action.qty < 1) {
        return {
          ...state,
          items: state.items.filter(i => {
            const sameBase = i.id === action.id && (i.item_type || 'product') === action.item_type
            if (!sameBase) return true
            if (targetUnitKey === null) return false
            return (i.selected_unit_key || '') !== targetUnitKey
          }),
        }
      }
      return {
        ...state,
        items: state.items.map(i => {
          const sameBase = i.id === action.id && (i.item_type || 'product') === action.item_type
          const sameUnit = targetUnitKey === null || (i.selected_unit_key || '') === targetUnitKey
          return (sameBase && sameUnit) ? { ...i, qty: action.qty } : i
        }),
      }
    }
    case 'SET_PROMO':
      return {
        ...state,
        promoState: typeof action.promo === 'function' ? action.promo(state.promoState) : action.promo,
      }
    case 'HYDRATE':
      return {
        ...state,
        items: action.items ?? state.items,
        promoState: action.promoState !== undefined ? action.promoState : state.promoState,
        hydrated: true,
      }
    case 'CLEAR_CART':
      return { ...state, items: [], promoState: null }
    default:
      return state
  }
}

export function CartProvider({ children }) {
  const [state, dispatch]             = useReducer(cartReducer, { items: [], promoState: null, hydrated: false })
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [fulfillment, setFulfillment] = useState('delivery')

  const hydrated = state.hydrated
  const promoState = state.promoState
  const setPromoState = (promo) => dispatch({ type: 'SET_PROMO', promo })

  // ── Restore cart & promo from localStorage on first mount ──────────────────
  useEffect(() => {
    let validItems = []
    let validPromo = null
    try {
      const saved = localStorage.getItem('cart_items')
      const parsedItems = saved ? JSON.parse(saved) : []
      validItems = Array.isArray(parsedItems) ? parsedItems : []

      const savedPromo = localStorage.getItem('cart_promo')
      const parsedPromo = savedPromo ? JSON.parse(savedPromo) : null
      validPromo = parsedPromo && parsedPromo.code && validItems.length > 0 ? parsedPromo : null
    } catch {}
    dispatch({ type: 'HYDRATE', items: validItems, promoState: validPromo })
  }, [])

  // ── Persist to localStorage whenever items or promo change (only after hydration)
  useEffect(() => {
    if (hydrated) {
      localStorage.setItem('cart_items', JSON.stringify(state.items))
      if (state.items.length === 0) {
        localStorage.removeItem('cart_promo')
      }
    }
  }, [state.items, hydrated])

  useEffect(() => {
    if (!hydrated) return
    try {
      if (promoState && promoState.code) {
        localStorage.setItem('cart_promo', JSON.stringify(promoState))
      } else {
        localStorage.removeItem('cart_promo')
      }
    } catch {}
  }, [promoState, hydrated])

  // ── Listen for cross-component clear cart events (e.g. logout) ─────────────
  useEffect(() => {
    function handleClear() {
      dispatch({ type: 'CLEAR_CART' })
      try { localStorage.removeItem('cart_promo') } catch {}
    }
    window.addEventListener('cart_clear', handleClear)
    return () => window.removeEventListener('cart_clear', handleClear)
  }, [])

  const totalItems = state.items.reduce((sum, i) => sum + i.qty, 0)
  const subtotal   = state.items.reduce((sum, i) => sum + (i.effectivePrice ?? i.price) * i.qty, 0)

  // ── Promo discount calculation ─────────────────────────────────────────────
  // applicable_product_ids = [] means coupon applies to ALL products
  // applicable_product_ids = [id1, id2] means ONLY those products get discount
  const applicableIds = promoState?.applicable_product_ids || []
  const hasApplicableRestriction = applicableIds.length > 0

  // Items that qualify for this coupon
  const qualifyingItems = promoState
    ? state.items.filter(item =>
        !hasApplicableRestriction ||
        applicableIds.includes(String(item.id))
      )
    : []

  // min_quantity & min_cart_total checks
  const qualifyingQty = qualifyingItems.reduce((sum, i) => sum + i.qty, 0)
  const qualifyingSubtotal = qualifyingItems.reduce(
    (sum, item) => sum + (item.effectivePrice ?? item.price) * item.qty,
    0
  )
  const meetsMinQty = promoState
    ? qualifyingQty >= (promoState.min_quantity_required || 1)
    : false
  const meetsMinTotal = promoState
    ? subtotal >= Number(promoState.min_cart_total || 0)
    : false
  const promoStillValid = Boolean(promoState && qualifyingItems.length > 0 && meetsMinQty && meetsMinTotal)

  const promoDiscount = (promoState && promoStillValid && promoState.coupon_type !== 'SHIPPING_DISCOUNT')
    ? (() => {
        if (promoState.discount_type === 'FLAT') {
          return Math.min(qualifyingSubtotal, Number(promoState.flat_discount_amount || 0))
        }
        return qualifyingSubtotal * (Number(promoState.discount_percent || 0) / 100)
      })()
    : 0

  function getShippingDiscount(deliveryFee) {
    if (!promoState || !promoStillValid || promoState.coupon_type !== 'SHIPPING_DISCOUNT') return 0
    const fee = Math.max(0, Number(deliveryFee || 0))
    if (fee <= 0) return 0
    if (promoState.discount_type === 'FLAT') {
      return Math.min(fee, Number(promoState.flat_discount_amount || 0))
    }
    return Math.min(fee, fee * (Number(promoState.discount_percent || 0) / 100))
  }

  const discountedSubtotal = Math.max(0, subtotal - promoDiscount)

  function addItem(product, effectivePrice = null, qty = 1) {
    dispatch({ type: 'ADD_ITEM', product, effectivePrice, qty })
  }

  function removeItem(id, item_type = 'product', selected_unit_key = null) { dispatch({ type: 'REMOVE_ITEM', id, item_type, selected_unit_key }) }
  function updateQty(id, qty, item_type = 'product', selected_unit_key = null) { dispatch({ type: 'UPDATE_QTY', id, qty, item_type, selected_unit_key }) }

  // ── clearCart — promo ও reset হয় ──────────────────────────────────────────
  function clearCart() {
    dispatch({ type: 'CLEAR_CART' })
    setPromoState(null)
    try { localStorage.removeItem('cart_promo') } catch {}
  }

  return (
    <CartContext.Provider value={{
      items: state.items,
      totalItems,
      subtotal,
      fulfillment,
      setFulfillment,
      sidebarOpen,
      setSidebarOpen,
      addItem,
      removeItem,
      updateQty,
      clearCart,
      // ── Promo ──────────────────────────────────────────────────────────────
      promoState,
      setPromoState,
      promoStillValid,
      promoDiscount,
      getShippingDiscount,
      discountedSubtotal,
    }}>
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart must be used within CartProvider')
  return ctx
}