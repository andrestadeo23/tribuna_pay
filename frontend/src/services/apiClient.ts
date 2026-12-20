import type {
  AuthSession,
  CatalogItem,
  CatalogResponse,
  ClubProfile,
  CreateCatalogItemInput,
  CreateClubProfileInput,
  CreateOrderResult,
  CreateVenueEventInput,
  OperatorRole,
  OrderDTO,
  OrderType,
  OrdersDashboardSummary,
  RedeemResponse,
  SimulateWebhookResult,
  UpdateClubProfileInput,
  UpdateVenueEventInput,
  VenueEvent,
} from '../types/api';
import {
  clearAuthSession,
  loadAuthSession,
  saveAuthSession,
} from './authStorage';
import {
  loadCachedCatalog,
  saveCachedCatalog,
  saveOfflinePassFromOrder,
} from './offlineStorage';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function getAuthHeaders(): Record<string, string> {
  const session = loadAuthSession();
  if (!session?.token) return {};
  return { Authorization: `Bearer ${session.token}` };
}

async function parseErrorResponse(res: Response): Promise<never> {
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    details?: unknown;
  };
  const code = body.error ?? `HTTP_${res.status}`;
  if (
    res.status === 401 &&
    (code === 'TOKEN_EXPIRED' || code === 'INVALID_TOKEN' || code === 'AUTH_REQUIRED')
  ) {
    clearAuthSession();
    window.dispatchEvent(new CustomEvent('tribunapay:auth-expired'));
  }
  throw new ApiClientError(
    code,
    body.message ?? `Error de comunicación con el servidor (HTTP ${res.status}).`,
    res.status,
    body.details
  );
}

export async function loginOperator(input: {
  role: OperatorRole;
  passcode: string;
  operatorName?: string;
}): Promise<AuthSession> {
  const res = await fetch(`${API_BASE}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: input.role,
      passcode: input.passcode,
      operatorName: input.operatorName?.trim() || undefined,
    }),
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
      details?: unknown;
    };
    throw new ApiClientError(
      body.error ?? `HTTP_${res.status}`,
      body.message ?? 'Credenciales inválidas.',
      res.status,
      body.details
    );
  }

  const session = (await res.json()) as AuthSession;
  saveAuthSession(session);
  return session;
}

export async function fetchCurrentSession(): Promise<{
  user: AuthSession['user'];
  expiresAt: string;
}> {
  const res = await fetch(`${API_BASE}/api/v1/auth/me`, {
    headers: {
      Accept: 'application/json',
      ...getAuthHeaders(),
    },
  });

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  return (await res.json()) as {
    user: AuthSession['user'];
    expiresAt: string;
  };
}

export interface FetchCatalogOptions {
  forceNetwork?: boolean;
  clubId?: string;
  eventId?: string;
}

/**
 * Cache-First para el catálogo: devuelve caché local inmediatamente si coincide
 * y revalida contra Redis/API usando ETag (`If-None-Match`).
 * Acepta `clubId` y `eventId` para explorar cualquier recinto y fecha de la cartelera.
 */
export async function fetchCatalogCacheFirst(
  forceOrOptions: boolean | FetchCatalogOptions = false
): Promise<{
  catalog: CatalogResponse;
  source: 'network' | 'etag-cache' | 'offline-cache';
  redisCacheHeader: string | null;
}> {
  const options: FetchCatalogOptions =
    typeof forceOrOptions === 'boolean'
      ? { forceNetwork: forceOrOptions }
      : forceOrOptions;
  const { forceNetwork = false, clubId, eventId } = options;

  const { catalog: localCatalog, etag } = loadCachedCatalog();
  const isCustomTarget = Boolean(clubId || eventId);
  const localMatchesTarget =
    localCatalog &&
    (!clubId || localCatalog.club.id === clubId) &&
    (!eventId || localCatalog.eventId === eventId);

  const params = new URLSearchParams();
  if (clubId) params.set('clubId', clubId);
  if (eventId) params.set('eventId', eventId);
  const queryStr = params.toString();
  const url = `${API_BASE}/api/v1/catalog${queryStr ? `?${queryStr}` : ''}`;

  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (etag && !forceNetwork && !isCustomTarget) {
      headers['If-None-Match'] = etag;
    }

    const res = await fetch(url, { headers });

    if (res.status === 304 && localCatalog) {
      return {
        catalog: localCatalog,
        source: 'etag-cache',
        redisCacheHeader: res.headers.get('X-Cache'),
      };
    }

    if (!res.ok) {
      await parseErrorResponse(res);
    }

    const catalog = (await res.json()) as CatalogResponse;
    saveCachedCatalog(catalog, isCustomTarget ? null : res.headers.get('ETag'));
    return {
      catalog,
      source: 'network',
      redisCacheHeader: res.headers.get('X-Cache'),
    };
  } catch (error) {
    if (localCatalog && (localMatchesTarget || !isCustomTarget)) {
      return {
        catalog: localCatalog,
        source: 'offline-cache',
        redisCacheHeader: null,
      };
    }
    throw error;
  }
}

export async function updateClubProfile(
  input: UpdateClubProfileInput
): Promise<CatalogResponse> {
  const res = await fetch(`${API_BASE}/api/v1/catalog/club`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  const data = (await res.json()) as { catalog: CatalogResponse };
  saveCachedCatalog(data.catalog, null);
  return data.catalog;
}

export async function createClubProfile(
  input: CreateClubProfileInput
): Promise<{ club: ClubProfile; catalog: CatalogResponse }> {
  const res = await fetch(`${API_BASE}/api/v1/catalog/clubs`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  const data = (await res.json()) as {
    club: ClubProfile;
    catalog: CatalogResponse;
  };
  saveCachedCatalog(data.catalog, null);
  return data;
}

export async function createCatalogItem(
  input: CreateCatalogItemInput
): Promise<{ item: CatalogItem; catalog: CatalogResponse }> {
  const res = await fetch(`${API_BASE}/api/v1/catalog/items`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  const data = (await res.json()) as {
    item: CatalogItem;
    catalog: CatalogResponse;
  };
  saveCachedCatalog(data.catalog, null);
  return data;
}

export async function updateCatalogItemStock(
  itemId: string,
  stock: number | null
): Promise<{ item: CatalogItem; catalog: CatalogResponse }> {
  const res = await fetch(
    `${API_BASE}/api/v1/catalog/items/${encodeURIComponent(itemId)}/stock`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify({ stock }),
    }
  );

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  const data = (await res.json()) as {
    item: CatalogItem;
    catalog: CatalogResponse;
  };
  saveCachedCatalog(data.catalog, null);
  return data;
}

export async function deleteCatalogItem(
  itemId: string
): Promise<CatalogResponse> {
  const res = await fetch(
    `${API_BASE}/api/v1/catalog/items/${encodeURIComponent(itemId)}`,
    {
      method: 'DELETE',
      headers: {
        ...getAuthHeaders(),
      },
    }
  );

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  const data = (await res.json()) as { catalog: CatalogResponse };
  saveCachedCatalog(data.catalog, null);
  return data.catalog;
}

export async function resetClubCatalog(): Promise<CatalogResponse> {
  const res = await fetch(`${API_BASE}/api/v1/catalog/reset`, {
    method: 'POST',
    headers: {
      ...getAuthHeaders(),
    },
  });

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  const data = (await res.json()) as { catalog: CatalogResponse };
  saveCachedCatalog(data.catalog, null);
  return data.catalog;
}

export async function createVenueEvent(
  input: CreateVenueEventInput
): Promise<{ event: VenueEvent; catalog: CatalogResponse }> {
  const res = await fetch(`${API_BASE}/api/v1/catalog/events`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  const data = (await res.json()) as {
    event: VenueEvent;
    catalog: CatalogResponse;
  };
  saveCachedCatalog(data.catalog, null);
  return data;
}

export async function updateVenueEvent(
  eventId: string,
  input: UpdateVenueEventInput
): Promise<{ event: VenueEvent; catalog: CatalogResponse }> {
  const res = await fetch(
    `${API_BASE}/api/v1/catalog/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(input),
    }
  );

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  const data = (await res.json()) as {
    event: VenueEvent;
    catalog: CatalogResponse;
  };
  saveCachedCatalog(data.catalog, null);
  return data;
}

export async function deleteVenueEvent(
  eventId: string,
  clubId?: string
): Promise<CatalogResponse> {
  const queryStr = clubId ? `?clubId=${encodeURIComponent(clubId)}` : '';
  const res = await fetch(
    `${API_BASE}/api/v1/catalog/events/${encodeURIComponent(eventId)}${queryStr}`,
    {
      method: 'DELETE',
      headers: {
        ...getAuthHeaders(),
      },
    }
  );

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  const data = (await res.json()) as { catalog: CatalogResponse };
  saveCachedCatalog(data.catalog, null);
  return data.catalog;
}

export async function fetchOrdersDashboard(
  limit = 30
): Promise<OrdersDashboardSummary> {
  const res = await fetch(`${API_BASE}/api/v1/orders?limit=${limit}`, {
    headers: {
      Accept: 'application/json',
      ...getAuthHeaders(),
    },
  });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  return (await res.json()) as OrdersDashboardSummary;
}

export async function createOrderWithIdempotency(input: {
  idempotencyKey: string;
  clubId?: string;
  eventId?: string;
  orderType: OrderType;
  customerName: string;
  customerPhone?: string;
  items: Array<{ catalogItemId: string; quantity: number }>;
}): Promise<CreateOrderResult> {
  const res = await fetch(`${API_BASE}/api/v1/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': input.idempotencyKey,
    },
    body: JSON.stringify({
      clubId: input.clubId || undefined,
      eventId: input.eventId || undefined,
      orderType: input.orderType,
      customerName: input.customerName,
      customerPhone: input.customerPhone || undefined,
      items: input.items,
    }),
  });

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  const data = (await res.json()) as {
    order: OrderDTO;
    idempotencyKey: string;
    reusedExistingOrder: boolean;
  };

  if (data.order.status === 'PAID' && data.order.redemptionToken) {
    saveOfflinePassFromOrder(data.order);
  }

  return {
    ...data,
    replayedFromRedis: res.headers.get('X-Idempotency-Replayed') === 'true',
  };
}

export async function fetchOrderStatus(orderId: string): Promise<OrderDTO> {
  const res = await fetch(`${API_BASE}/api/v1/orders/${encodeURIComponent(orderId)}`);
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  const data = (await res.json()) as { order: OrderDTO };
  if (data.order.status === 'PAID' && data.order.redemptionToken) {
    saveOfflinePassFromOrder(data.order);
  }
  return data.order;
}

export async function simulatePeyWebhook(input: {
  orderId: string;
  outcome: 'approved' | 'rejected' | 'expired';
  simulateDuplicate?: boolean;
}): Promise<SimulateWebhookResult> {
  const res = await fetch(`${API_BASE}/api/v1/dev/simulate-pey-webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  const result = (await res.json()) as SimulateWebhookResult;
  const updatedOrder = result.firstDelivery.order;
  if (updatedOrder?.status === 'PAID' && updatedOrder.redemptionToken) {
    saveOfflinePassFromOrder(updatedOrder);
  }
  return result;
}

export async function redeemPassToken(
  redemptionToken: string
): Promise<RedeemResponse> {
  const res = await fetch(`${API_BASE}/api/v1/redeem`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ redemptionToken }),
  });

  if (!res.ok) {
    await parseErrorResponse(res);
  }

  return (await res.json()) as RedeemResponse;
}
