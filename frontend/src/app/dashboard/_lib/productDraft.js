"use client";

export const PRODUCT_CREATE_DRAFT_KEY = "elarbol_product_create_draft_v1";
const DRAFT_CHANGE_EVENT = "elarbol-product-draft-change";

function notifyDraftChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(DRAFT_CHANGE_EVENT));
  }
}

export function subscribeProductDraft(callback) {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener("focus", handler);
  window.addEventListener(DRAFT_CHANGE_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener("focus", handler);
    window.removeEventListener(DRAFT_CHANGE_EVENT, handler);
  };
}

export function getProductDraftRawSnapshot(draftKey = PRODUCT_CREATE_DRAFT_KEY) {
  if (typeof window === "undefined" || !draftKey) return null;
  try {
    return window.localStorage.getItem(draftKey);
  } catch {
    return null;
  }
}

export function parseProductDraftRaw(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !hasProductDraftContent(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const IDB_NAME = "elarbol_dashboard_drafts";
const IDB_STORE = "draft_media";
const IDB_VERSION = 1;

function openMediaDB() {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDraftMedia(draftKey, media = {}) {
  try {
    const db = await openMediaDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      store.put(
        {
          thumbnail: media.thumbnail || null,
          additionalImages: Array.isArray(media.additionalImages) ? media.additionalImages : [],
          promoImageFile: media.promoImageFile || null,
          farmStoryImageFile: media.farmStoryImageFile || null,
        },
        draftKey
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Gracefully ignore if storage is restricted
  }
}

export async function loadDraftMedia(draftKey) {
  try {
    const db = await openMediaDB();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(draftKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function clearDraftMedia(draftKey) {
  try {
    const db = await openMediaDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      store.delete(draftKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Gracefully ignore
  }
}

const STRING_FIELDS_TO_CHECK = [
  "name",
  "slug",
  "description",
  "short_description",
  "promo_card_title",
  "shipping_info_title",
  "shipping_info",
  "return_policy_title",
  "return_policy",
  "farm_story_eyebrow",
  "farm_story_title",
  "farm_story_description",
  "farm_story_cta_text",
  "farm_story_cta_url",
  "origin",
  "unit",
  "wholesale_unit",
  "badge",
  "badge_color",
  "variant",
  "price",
  "discount_price",
  "wholesale_price",
  "wholesale_discount_price",
  "restaurant_price",
  "restaurant_discount_price",
  "restaurant_unit",
  "restaurant_minimum_purchase",
  "minimum_purchase",
  "tax_rate",
  "stock",
  "wholesale_stock",
  "restaurant_stock",
  "weight",
  "length",
  "width",
  "height",
  "shop",
  "brand",
  "category",
  "sub_category",
  "shipping_category",
];

export function hasProductDraftContent(snapshot) {
  if (!snapshot) return false;
  const {
    form = {},
    specs = [],
    highlights = [],
    nutritionRows = [],
    trustBadges = [],
    farmStoryStats = [],
    variants = [],
    mediaMeta = {},
  } = snapshot;

  for (const field of STRING_FIELDS_TO_CHECK) {
    const val = form[field];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return true;
    }
  }

  if (form.is_active && String(form.is_active) !== "true") return true;
  if (form.nutrition_serving_size && String(form.nutrition_serving_size).trim() !== "" && form.nutrition_serving_size !== "per 100g") {
    return true;
  }
  if (
    form.is_unlimited_stock === false ||
    form.is_unlimited_wholesale_stock === false ||
    form.is_unlimited_restaurant_stock === false
  ) {
    return true;
  }
  if ((form.colors && form.colors.length > 0) || (form.sizes && form.sizes.length > 0)) {
    return true;
  }
  if (
    specs.length > 0 ||
    highlights.length > 0 ||
    nutritionRows.length > 0 ||
    trustBadges.length > 0 ||
    farmStoryStats.length > 0 ||
    variants.length > 0
  ) {
    return true;
  }
  if (
    mediaMeta.hasThumbnail ||
    (mediaMeta.additionalImagesCount || 0) > 0 ||
    mediaMeta.hasPromoImage ||
    mediaMeta.hasFarmStoryImage
  ) {
    return true;
  }

  return false;
}

export function saveProductDraftSync(draftKey, snapshot) {
  if (typeof window === "undefined" || !draftKey) return null;
  try {
    if (!hasProductDraftContent(snapshot)) {
      window.localStorage.removeItem(draftKey);
      notifyDraftChange();
      return null;
    }
    const payload = {
      ...snapshot,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(draftKey, JSON.stringify(payload));
    notifyDraftChange();
    return payload;
  } catch {
    return null;
  }
}

export function loadProductDraftSync(draftKey) {
  if (typeof window === "undefined" || !draftKey) return null;
  try {
    const raw = window.localStorage.getItem(draftKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !hasProductDraftContent(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function loadFullProductDraft(draftKey) {
  const jsonDraft = loadProductDraftSync(draftKey);
  if (!jsonDraft) return null;
  const media = await loadDraftMedia(draftKey);
  return {
    ...jsonDraft,
    media: media || null,
  };
}

export async function clearProductDraft(draftKey) {
  if (typeof window !== "undefined" && draftKey) {
    try {
      window.localStorage.removeItem(draftKey);
      notifyDraftChange();
    } catch {
      // Ignore storage errors
    }
  }
  if (draftKey) {
    await clearDraftMedia(draftKey);
  }
}
