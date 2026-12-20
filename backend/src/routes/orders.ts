import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../middleware/auth.js';
import { idempotencyMiddleware } from '../middleware/idempotency.js';
import {
  createOrder,
  getOrderById,
  listRecentOrdersAndSummary,
} from '../services/orderService.js';

export const ordersRouter = Router();

const createOrderSchema = z.object({
  clubId: z.string().trim().min(1).max(64).optional(),
  eventId: z.string().trim().min(1).max(80).optional(),
  orderType: z.enum(['TICKET', 'CONCESSION']),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(8).max(20).optional(),
  items: z
    .array(
      z.object({
        catalogItemId: z.string().trim().min(1),
        quantity: z.number().int().min(1).max(20),
      })
    )
    .min(1)
    .max(20),
});

const uuidSchema = z.string().uuid();

/**
 * GET /api/v1/orders
 * Resumen de ventas y órdenes recientes para el Panel de Administración del Club/Estadio.
 */
ordersRouter.get('/', requireAdmin, async (req, res, next) => {
  try {
    const rawLimit = Number(req.query.limit ?? 30);
    const limit = Number.isFinite(rawLimit) ? rawLimit : 30;
    const clubId =
      typeof req.query.clubId === 'string' ? req.query.clubId : undefined;
    const eventId =
      typeof req.query.eventId === 'string' ? req.query.eventId : undefined;
    const summary = await listRecentOrdersAndSummary(limit, clubId, eventId);
    res.status(200).json(summary);
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/v1/orders
 * Protegido con middleware de idempotencia en Redis (`Idempotency-Key` obligatorio).
 */
ordersRouter.post('/', idempotencyMiddleware, async (req, res, next) => {
  try {
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Datos inválidos para crear la orden.',
        issues: parsed.error.flatten(),
      });
      return;
    }

    const { order, created } = await createOrder({
      idempotencyKey: req.idempotencyKey!,
      clubId: parsed.data.clubId,
      eventId: parsed.data.eventId,
      orderType: parsed.data.orderType,
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone,
      items: parsed.data.items,
    });

    res.status(created ? 201 : 200).json({
      order,
      idempotencyKey: req.idempotencyKey,
      reusedExistingOrder: !created,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/orders/:id
 * Consulta estado de pago y obtiene token QR firmado cuando la orden está en PAID.
 */
ordersRouter.get('/:id', async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({
        error: 'INVALID_ORDER_ID',
        message: 'El identificador de orden debe ser un UUID válido.',
      });
      return;
    }

    const order = await getOrderById(idCheck.data);
    if (!order) {
      res.status(404).json({
        error: 'ORDER_NOT_FOUND',
        message: 'No se encontró la orden solicitada.',
      });
      return;
    }

    res.status(200).json({ order });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/orders/:id/pass
 * Devuelve el pase digital offline-ready con token QR firmado criptográficamente.
 */
ordersRouter.get('/:id/pass', async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({
        error: 'INVALID_ORDER_ID',
        message: 'El identificador de orden debe ser un UUID válido.',
      });
      return;
    }

    const order = await getOrderById(idCheck.data);
    if (!order) {
      res.status(404).json({
        error: 'ORDER_NOT_FOUND',
        message: 'No se encontró la orden solicitada.',
      });
      return;
    }

    if (!order.redemptionToken || (order.status !== 'PAID' && order.status !== 'REDEEMED')) {
      res.status(409).json({
        error: 'PASS_NOT_READY',
        message: `El pase digital solo está disponible cuando el pago ha sido confirmado (estado actual: ${order.status}).`,
        status: order.status,
      });
      return;
    }

    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.status(200).json({
      orderId: order.id,
      clubId: order.clubId,
      eventId: order.eventId,
      eventName: order.eventName,
      orderType: order.orderType,
      customerName: order.customerName,
      items: order.items,
      totalAmount: order.totalAmount,
      status: order.status,
      paidAt: order.paidAt,
      redeemedAt: order.redeemedAt,
      redemptionToken: order.redemptionToken,
    });
  } catch (error) {
    next(error);
  }
});
