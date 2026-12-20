import type { CatalogResponse, OfflinePassRecord, OrderDTO } from '../types/api';

const CATALOG_CACHE_KEY = 'tribunapay_catalog_cache_v3';
const CATALOG_ETAG_KEY = 'tribunapay_catalog_etag_v3';
const PASSES_STORAGE_KEY = 'tribunapay_offline_passes_v1';

export function loadCachedCatalog(): {
  catalog: CatalogResponse | null;
  etag: string | null;
} {
  try {
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    const etag = localStorage.getItem(CATALOG_ETAG_KEY);
    return {
      catalog: raw ? (JSON.parse(raw) as CatalogResponse) : null,
      etag,
    };
  } catch {
    return { catalog: null, etag: null };
  }
}

export function saveCachedCatalog(
  catalog: CatalogResponse,
  etag?: string | null
): void {
  try {
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(catalog));
    if (etag) {
      localStorage.setItem(CATALOG_ETAG_KEY, etag);
    }
  } catch {
    // Quota excedida o modo privado
  }
}

export function loadOfflinePasses(): OfflinePassRecord[] {
  try {
    const raw = localStorage.getItem(PASSES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OfflinePassRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflinePassFromOrder(order: OrderDTO): OfflinePassRecord[] {
  if (!order.redemptionToken) {
    return loadOfflinePasses();
  }

  const passes = loadOfflinePasses();
  const nextRecord: OfflinePassRecord = {
    orderId: order.id,
    eventName: order.eventName ?? null,
    orderType: order.orderType,
    customerName: order.customerName,
    items: order.items,
    totalAmount: order.totalAmount,
    status: order.status,
    paidAt: order.paidAt,
    redeemedAt: order.redeemedAt,
    redemptionToken: order.redemptionToken,
    savedAt: new Date().toISOString(),
  };

  const filtered = passes.filter((p) => p.orderId !== order.id);
  const updated = [nextRecord, ...filtered];

  try {
    localStorage.setItem(PASSES_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage errors
  }

  return updated;
}

export function markOfflinePassRedeemed(
  orderId: string,
  redeemedAt: string | null
): OfflinePassRecord[] {
  const passes = loadOfflinePasses();
  const updated = passes.map((pass) =>
    pass.orderId === orderId
      ? { ...pass, status: 'REDEEMED' as const, redeemedAt }
      : pass
  );
  try {
    localStorage.setItem(PASSES_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idemp-${Date.now()}-${Math.random().toString(16).slice(2, 14)}`;
}
