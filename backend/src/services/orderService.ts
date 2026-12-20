import type { PoolClient } from 'pg';
import { env } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';
import type {
  CatalogItem,
  OrderItemInput,
  OrderItemSnapshot,
  OrderRecord,
  OrderType,
  PeyWebhookPayload,
} from '../types/domain.js';
import {
  amountsMatchInCents,
  centsToAmount,
  centsToDecimalString,
  multiplyCents,
  sumCents,
  toCents,
} from '../utils/money.js';
import {
  ClubNotFoundError,
  ensureCatalogPersistenceReady,
  findCatalogItemById,
  getActiveClubProfile,
  getClubProfileById,
  invalidateCatalogCache,
  resolveEventForClub,
} from './catalogService.js';
import { peyClient } from './peyClient.js';
import {
  signRedemptionToken,
  verifyRedemptionToken,
} from './tokenService.js';

export class DomainError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    code: string,
    message: string,
    statusCode = 400,
    details?: unknown
  ) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export interface CreateOrderInput {
  idempotencyKey: string;
  clubId?: string;
  eventId?: string;
  orderType: OrderType;
  customerName: string;
  customerPhone?: string;
  items: OrderItemInput[];
}

export interface OrderPublicDTO {
  id: string;
  idempotencyKey: string;
  clubId: string | null;
  eventId: string | null;
  eventName: string | null;
  orderType: OrderType;
  customerName: string;
  items: OrderItemSnapshot[];
  totalAmount: number;
  status: OrderRecord['status'];
  peyChargeId: string | null;
  codiPayload: string | null;
  redemptionToken: string | null;
  createdAt: string;
  paidAt: string | null;
  redeemedAt: string | null;
  expiresAt: string;
}

export function toOrderDTO(row: OrderRecord): OrderPublicDTO {
  return {
    id: row.id,
    idempotencyKey: row.idempotency_key,
    clubId: row.club_id ?? null,
    eventId: row.event_id ?? null,
    eventName: row.event_name ?? null,
    orderType: row.order_type,
    customerName: row.customer_name,
    items: row.items,
    totalAmount: Number(row.total_amount),
    status: row.status,
    peyChargeId: row.pey_charge_id,
    codiPayload: row.codi_payload,
    redemptionToken: row.redemption_token,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    redeemedAt: row.redeemed_at,
    expiresAt: row.expires_at,
  };
}

function summarizeItems(items: OrderItemSnapshot[]): string {
  return items.map((item) => `${item.quantity}x ${item.name}`).join(', ');
}

export interface AggregatedItemQuantity {
  catalogItemId: string;
  quantity: number;
}

/**
 * Agrupa cantidades por `catalogItemId` ordenadas alfabéticamente para validar stock
 * sin bypass por ítems repetidos y prevenir deadlocks en locks `FOR UPDATE`.
 */
export function aggregateItemQuantities(
  items: Array<{ catalogItemId: string; quantity: number }>
): AggregatedItemQuantity[] {
  const map = new Map<string, number>();
  for (const item of items) {
    map.set(
      item.catalogItemId,
      (map.get(item.catalogItemId) ?? 0) + item.quantity
    );
  }
  return Array.from(map.entries())
    .map(([catalogItemId, quantity]) => ({ catalogItemId, quantity }))
    .sort((a, b) => a.catalogItemId.localeCompare(b.catalogItemId));
}

export function assertStockAvailability(
  aggregated: AggregatedItemQuantity[],
  catalogItemsById: Map<string, CatalogItem>
): void {
  for (const entry of aggregated) {
    const item = catalogItemsById.get(entry.catalogItemId);
    if (!item || typeof item.stock !== 'number') continue;

    if (item.stock <= 0 || entry.quantity > item.stock) {
      throw new DomainError(
        'INSUFFICIENT_STOCK',
        item.stock <= 0
          ? `«${item.name}» se encuentra agotado.`
          : `Solo quedan ${item.stock} unidades disponibles de «${item.name}» (solicitaste ${entry.quantity}).`,
        409,
        {
          catalogItemId: item.id,
          name: item.name,
          available: item.stock,
          requested: entry.quantity,
        }
      );
    }
  }
}

async function decrementOrderStockInTransaction(
  client: PoolClient,
  clubId: string,
  items: OrderItemSnapshot[]
): Promise<boolean> {
  const aggregated = aggregateItemQuantities(items);
  let updatedAny = false;

  for (const entry of aggregated) {
    const locked = await client.query<{ id: string; stock: number | null }>(
      `SELECT id, stock
       FROM catalog_items
       WHERE club_id = $1 AND id = $2
       FOR UPDATE`,
      [clubId, entry.catalogItemId]
    );

    if (locked.rows.length === 0 || locked.rows[0].stock === null) {
      continue;
    }

    const currentStock = locked.rows[0].stock;
    if (currentStock < entry.quantity) {
      console.warn(
        `[Stock Alert] Pago aprobado con stock ajustado a 0 (club=${clubId}, item=${entry.catalogItemId}, stockPrevio=${currentStock}, solicitado=${entry.quantity})`
      );
    }

    await client.query(
      `UPDATE catalog_items
       SET stock = GREATEST(0, stock - $3),
           updated_at = NOW()
       WHERE club_id = $1 AND id = $2 AND stock IS NOT NULL`,
      [clubId, entry.catalogItemId, entry.quantity]
    );
    updatedAny = true;
  }

  return updatedAny;
}

/**
 * Motor transaccional unificado (TICKET y CONCESSION):
 * 1. Valida catálogo y calcula monto autoritativo en servidor.
 * 2. Inserta orden en PostgreSQL en estado `PENDING_PAYMENT` (con red de seguridad UNIQUE idempotency_key).
 * 3. Invoca `peyClient.createCodiCharge` para generar el QR/Push CoDi.
 * 4. Persiste `pey_charge_id` y `codi_payload`.
 */
export async function createOrder(
  input: CreateOrderInput
): Promise<{ order: OrderPublicDTO; created: boolean }> {
  // Red de seguridad en BD si Redis fue reiniciado entre reintentos del cliente
  await ensureCatalogPersistenceReady();
  const existingByKey = await query<OrderRecord>(
    `SELECT * FROM orders WHERE idempotency_key = $1`,
    [input.idempotencyKey]
  );

  if (existingByKey.rows.length > 0) {
    return { order: toOrderDTO(existingByKey.rows[0]), created: false };
  }

  const requestedClubId = input.clubId?.trim();
  const club = requestedClubId
    ? await getClubProfileById(requestedClubId)
    : await getActiveClubProfile();
  if (!club) {
    throw new ClubNotFoundError(requestedClubId ?? 'active');
  }
  const { activeEvent } = await resolveEventForClub(club, input.eventId);
  const snapshots: OrderItemSnapshot[] = [];
  const subtotalCentsList: number[] = [];
  const catalogItemsById = new Map<string, CatalogItem>();

  for (const item of input.items) {
    let catalogItem = catalogItemsById.get(item.catalogItemId);
    if (!catalogItem) {
      catalogItem = await findCatalogItemById(item.catalogItemId, club.id);
      if (catalogItem) {
        catalogItemsById.set(item.catalogItemId, catalogItem);
      }
    }
    if (!catalogItem) {
      throw new DomainError(
        'CATALOG_ITEM_NOT_FOUND',
        `El producto '${item.catalogItemId}' no existe en el catálogo del evento.`,
        400
      );
    }

    if (catalogItem.orderType !== input.orderType) {
      throw new DomainError(
        'ORDER_TYPE_MISMATCH',
        `El artículo '${catalogItem.name}' pertenece a '${catalogItem.orderType}', no a '${input.orderType}'.`,
        400
      );
    }

    const unitPriceCents = toCents(catalogItem.price);
    const subtotalCents = multiplyCents(unitPriceCents, item.quantity);
    subtotalCentsList.push(subtotalCents);

    snapshots.push({
      catalogItemId: catalogItem.id,
      name: catalogItem.name,
      unitPrice: centsToAmount(unitPriceCents),
      quantity: item.quantity,
      subtotal: centsToAmount(subtotalCents),
      meta: {
        ...(catalogItem.meta ?? {}),
        section: catalogItem.section,
      },
    });
  }

  // Validación previa de inventario antes de generar cobro CoDi en Pey
  assertStockAvailability(aggregateItemQuantities(input.items), catalogItemsById);

  const totalAmountCents = sumCents(subtotalCentsList);
  if (totalAmountCents <= 0) {
    throw new DomainError(
      'INVALID_TOTAL_AMOUNT',
      'El monto total de la orden debe ser mayor a cero.',
      400
    );
  }
  const totalAmountDecimal = centsToDecimalString(totalAmountCents);
  const totalAmount = centsToAmount(totalAmountCents);

  const expiresAt = new Date(
    Date.now() + env.orderExpirationSeconds * 1000
  ).toISOString();

  const insertResult = await query<OrderRecord>(
    `INSERT INTO orders (
        idempotency_key,
        club_id,
        event_id,
        event_name,
        order_type,
        customer_name,
        items,
        total_amount,
        status,
        expires_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, 'PENDING_PAYMENT', $9)
      RETURNING *`,
    [
      input.idempotencyKey,
      club.id,
      activeEvent.id,
      activeEvent.name,
      input.orderType,
      input.customerName,
      JSON.stringify(snapshots),
      totalAmountDecimal,
      expiresAt,
    ]
  );

  const pendingOrder = insertResult.rows[0];
  const isSouvenirOrder =
    input.orderType === 'CONCESSION' &&
    snapshots.every((s) => s.meta?.section === 'SOUVENIR');
  const conceptPrefix =
    input.orderType === 'TICKET'
      ? 'Boleto'
      : isSouvenirOrder
        ? 'Tienda'
        : 'Barra';
  const concept = `${conceptPrefix} ${club.shortName} ${summarizeItems(snapshots)}`;

  try {
    const charge = await peyClient.createCodiCharge({
      orderId: pendingOrder.id,
      idempotencyKey: input.idempotencyKey,
      amount: totalAmount,
      concept,
      customerName: input.customerName,
      orderType: input.orderType,
      expiresInSeconds: env.orderExpirationSeconds,
      customerPhone: input.customerPhone,
    });

    const updated = await query<OrderRecord>(
      `UPDATE orders
       SET pey_charge_id = $2,
           codi_payload = $3,
           expires_at = $4
       WHERE id = $1
       RETURNING *`,
      [pendingOrder.id, charge.peyChargeId, charge.codiPayload, charge.expiresAt]
    );

    return { order: toOrderDTO(updated.rows[0]), created: true };
  } catch (error) {
    // Si falla la llamada a Pey, limpiamos el registro huérfano para permitir reintento limpio con la misma llave
    await query(
      `DELETE FROM orders WHERE id = $1 AND status = 'PENDING_PAYMENT' AND pey_charge_id IS NULL`,
      [pendingOrder.id]
    ).catch(() => undefined);
    throw error;
  }
}

export async function getOrderById(id: string): Promise<OrderPublicDTO | null> {
  const result = await query<OrderRecord>(
    `SELECT * FROM orders WHERE id = $1`,
    [id]
  );
  if (result.rows.length === 0) return null;
  return toOrderDTO(result.rows[0]);
}

export interface OrdersDashboardSummary {
  totalOrders: number;
  paidOrRedeemedCount: number;
  pendingCount: number;
  redeemedCount: number;
  paidRevenueMxn: number;
  estimatedCardFeeSavingsMxn: number;
  revenueBySection: {
    tickets: number;
    concessions: number;
    souvenirs: number;
  };
  orders: OrderPublicDTO[];
}

function classifyOrderSection(
  order: OrderPublicDTO
): 'tickets' | 'concessions' | 'souvenirs' {
  if (order.orderType === 'TICKET') return 'tickets';
  const hasSouvenir = order.items.some(
    (item) =>
      item.meta?.section === 'SOUVENIR' || item.catalogItemId.startsWith('mer-')
  );
  return hasSouvenir ? 'souvenirs' : 'concessions';
}

export async function listRecentOrdersAndSummary(
  limit = 30,
  clubId?: string,
  eventId?: string
): Promise<OrdersDashboardSummary> {
  await ensureCatalogPersistenceReady();
  const safeLimit = Math.max(1, Math.min(100, limit));
  const normalizedClubId = clubId?.trim();
  const normalizedEventId = eventId?.trim();
  const result =
    normalizedClubId && normalizedEventId
      ? await query<OrderRecord>(
          `SELECT * FROM orders WHERE club_id = $1 AND event_id = $2 ORDER BY created_at DESC LIMIT $3`,
          [normalizedClubId, normalizedEventId, safeLimit]
        )
      : normalizedEventId
        ? await query<OrderRecord>(
            `SELECT * FROM orders WHERE event_id = $1 ORDER BY created_at DESC LIMIT $2`,
            [normalizedEventId, safeLimit]
          )
        : normalizedClubId
          ? await query<OrderRecord>(
              `SELECT * FROM orders WHERE club_id = $1 ORDER BY created_at DESC LIMIT $2`,
              [normalizedClubId, safeLimit]
            )
          : await query<OrderRecord>(
              `SELECT * FROM orders ORDER BY created_at DESC LIMIT $1`,
              [safeLimit]
            );

  const orders = result.rows.map(toOrderDTO);
  let paidRevenueCents = 0;
  let paidOrRedeemedCount = 0;
  let pendingCount = 0;
  let redeemedCount = 0;
  let ticketsCents = 0;
  let concessionsCents = 0;
  let souvenirsCents = 0;

  for (const order of orders) {
    if (order.status === 'PENDING_PAYMENT') {
      pendingCount += 1;
    }
    if (order.status === 'PAID' || order.status === 'REDEEMED') {
      paidOrRedeemedCount += 1;
      if (order.status === 'REDEEMED') redeemedCount += 1;
      const cents = toCents(order.totalAmount);
      paidRevenueCents += cents;

      const bucket = classifyOrderSection(order);
      if (bucket === 'tickets') ticketsCents += cents;
      else if (bucket === 'souvenirs') souvenirsCents += cents;
      else concessionsCents += cents;
    }
  }

  const paidRevenueMxn = centsToAmount(paidRevenueCents);
  // Ahorro estimado frente a comisión típica de tarjeta/gateway (~3.5% + IVA)
  const estimatedCardFeeSavingsMxn = Number((paidRevenueMxn * 0.035).toFixed(2));

  return {
    totalOrders: orders.length,
    paidOrRedeemedCount,
    pendingCount,
    redeemedCount,
    paidRevenueMxn,
    estimatedCardFeeSavingsMxn,
    revenueBySection: {
      tickets: centsToAmount(ticketsCents),
      concessions: centsToAmount(concessionsCents),
      souvenirs: centsToAmount(souvenirsCents),
    },
    orders,
  };
}

export async function getOrderByChargeId(
  peyChargeId: string
): Promise<OrderPublicDTO | null> {
  const result = await query<OrderRecord>(
    `SELECT * FROM orders WHERE pey_charge_id = $1`,
    [peyChargeId]
  );
  if (result.rows.length === 0) return null;
  return toOrderDTO(result.rows[0]);
}

export interface ProcessWebhookResult {
  received: true;
  duplicate: boolean;
  providerEventId: string;
  order: OrderPublicDTO | null;
}

/**
 * Procesa webhooks entrantes de Pey de forma estrictamente idempotente (Capa 3 de 4):
 * - Inserta `provider_event_id` en `payment_events` con `ON CONFLICT DO NOTHING`.
 * - Si ya existía, responde de forma segura sin volver a mutar el estado ni re-firmar tokens.
 * - Si `payment.approved`, transiciona `PENDING_PAYMENT -> PAID` y firma el QR de redención.
 */
export async function processPeyWebhook(
  payload: PeyWebhookPayload
): Promise<ProcessWebhookResult> {
  let stockChanged = false;

  const result = await withTransaction<ProcessWebhookResult>(async (client) => {
    const eventInsert = await client.query<{ id: string }>(
      `INSERT INTO payment_events (
          provider_event_id,
          pey_charge_id,
          event_type,
          raw_payload
        )
        VALUES ($1, $2, $3, $4::jsonb)
        ON CONFLICT (provider_event_id) DO NOTHING
        RETURNING id`,
      [
        payload.event_id,
        payload.charge_id,
        payload.event_type,
        JSON.stringify(payload),
      ]
    );

    if (eventInsert.rowCount === 0) {
      const existingOrder = payload.order_id
        ? await client.query<OrderRecord>(
            `SELECT * FROM orders WHERE pey_charge_id = $1 OR id = $2 LIMIT 1`,
            [payload.charge_id, payload.order_id]
          )
        : await client.query<OrderRecord>(
            `SELECT * FROM orders WHERE pey_charge_id = $1 LIMIT 1`,
            [payload.charge_id]
          );
      return {
        received: true,
        duplicate: true,
        providerEventId: payload.event_id,
        order: existingOrder.rows[0] ? toOrderDTO(existingOrder.rows[0]) : null,
      };
    }

    const orderResult = payload.order_id
      ? await client.query<OrderRecord>(
          `SELECT * FROM orders
           WHERE pey_charge_id = $1 OR id = $2
           FOR UPDATE`,
          [payload.charge_id, payload.order_id]
        )
      : await client.query<OrderRecord>(
          `SELECT * FROM orders
           WHERE pey_charge_id = $1
           FOR UPDATE`,
          [payload.charge_id]
        );

    if (orderResult.rows.length === 0) {
      throw new DomainError(
        'ORDER_NOT_FOUND',
        `No se encontró orden asociada al cobro ${payload.charge_id}.`,
        404
      );
    }

    const order = orderResult.rows[0];

    // Solo permitimos transiciones desde PENDING_PAYMENT (nunca degradar PAID o REDEEMED)
    if (order.status !== 'PENDING_PAYMENT') {
      return {
        received: true,
        duplicate: false,
        providerEventId: payload.event_id,
        order: toOrderDTO(order),
      };
    }

    if (payload.event_type === 'payment.approved') {
      // Validación financiera estricta en centavos: el monto aprobado en Pey debe coincidir exactamente con la orden
      if (!amountsMatchInCents(order.total_amount, payload.amount)) {
        throw new DomainError(
          'WEBHOOK_AMOUNT_MISMATCH',
          `El monto reportado por Pey (${payload.amount}) no coincide con el total de la orden (${order.total_amount}).`,
          422
        );
      }

      const redemptionToken = signRedemptionToken({
        orderId: order.id,
        orderType: order.order_type,
        customerName: order.customer_name,
        itemsSummary: summarizeItems(order.items),
      });

      const paidUpdate = await client.query<OrderRecord>(
        `UPDATE orders
         SET status = 'PAID',
             paid_at = COALESCE($2::timestamptz, NOW()),
             redemption_token = $3
         WHERE id = $1 AND status = 'PENDING_PAYMENT'
         RETURNING *`,
        [order.id, payload.paid_at ?? null, redemptionToken]
      );

      if ((paidUpdate.rowCount ?? 0) > 0 && order.club_id) {
        stockChanged = await decrementOrderStockInTransaction(
          client,
          order.club_id,
          order.items
        );
      }

      return {
        received: true as const,
        duplicate: false,
        providerEventId: payload.event_id,
        order: toOrderDTO(paidUpdate.rows[0] ?? order),
      };
    }

    const nextStatus =
      payload.event_type === 'payment.expired' ? 'EXPIRED' : 'FAILED';

    const failedUpdate = await client.query<OrderRecord>(
      `UPDATE orders
       SET status = $2
       WHERE id = $1 AND status = 'PENDING_PAYMENT'
       RETURNING *`,
      [order.id, nextStatus]
    );

    return {
      received: true as const,
      duplicate: false,
      providerEventId: payload.event_id,
      order: toOrderDTO(failedUpdate.rows[0] ?? order),
    };
  });

  if (stockChanged) {
    await invalidateCatalogCache();
  }

  return result;
}

export interface RedeemResult {
  redeemed: true;
  order: OrderPublicDTO;
  verifiedClaims: {
    orderId: string;
    orderType: OrderType;
    itemsSummary: string;
    nonce: string;
  };
}

/**
 * Redención atómica en puerta o barra (Capa 4 de 4):
 * - Verifica firma HMAC-SHA256 y vigencia del QR.
 * - Ejecuta `UPDATE orders SET status = 'REDEEMED', redeemed_at = NOW() WHERE id = $1 AND status = 'PAID' RETURNING *`.
 * - Bloquea instantáneamente cualquier segundo escaneo (`409 ALREADY_REDEEMED`).
 */
export async function redeemOrderByToken(
  redemptionToken: string
): Promise<RedeemResult> {
  const verification = verifyRedemptionToken(redemptionToken);

  if (!verification.valid || !verification.payload) {
    throw new DomainError(
      verification.reason ?? 'INVALID_TOKEN',
      verification.reason === 'TOKEN_EXPIRED'
        ? 'El código QR del pase ha expirado.'
        : 'El código QR no es válido o fue alterado.',
      400
    );
  }

  const { order_id: orderId, type, items_summary, nonce } = verification.payload;

  const atomicUpdate = await query<OrderRecord>(
    `UPDATE orders
     SET status = 'REDEEMED', redeemed_at = NOW()
     WHERE id = $1 AND status = 'PAID' AND redemption_token = $2
     RETURNING *`,
    [orderId, redemptionToken.trim()]
  );

  if (atomicUpdate.rowCount && atomicUpdate.rows.length > 0) {
    return {
      redeemed: true,
      order: toOrderDTO(atomicUpdate.rows[0]),
      verifiedClaims: {
        orderId,
        orderType: type,
        itemsSummary: items_summary,
        nonce,
      },
    };
  }

  // rowCount === 0 -> diagnosticamos causa exacta
  const current = await query<OrderRecord>(
    `SELECT * FROM orders WHERE id = $1`,
    [orderId]
  );

  if (current.rows.length === 0) {
    throw new DomainError(
      'ORDER_NOT_FOUND',
      'La orden referenciada por este QR no existe.',
      404
    );
  }

  const order = current.rows[0];
  if (order.status === 'REDEEMED') {
    throw new DomainError(
      'ALREADY_REDEEMED',
      'Este código QR ya fue utilizado previamente.',
      409,
      {
        orderId: order.id,
        orderType: order.order_type,
        customerName: order.customer_name,
        redeemedAt: order.redeemed_at,
      }
    );
  }

  if (order.status === 'PAID' && order.redemption_token !== redemptionToken.trim()) {
    throw new DomainError(
      'TOKEN_MISMATCH',
      'El código QR presentado no coincide con el token vigente emitido para esta orden.',
      400
    );
  }

  throw new DomainError(
    'ORDER_NOT_PAID',
    `La orden no está pagada (estado actual: ${order.status}).`,
    400,
    { status: order.status }
  );
}
