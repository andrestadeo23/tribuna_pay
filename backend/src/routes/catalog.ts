import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../middleware/auth.js';
import { EVENT_STATUSES, SPORT_TYPES, VENUE_TYPES } from '../types/domain.js';
import {
  addCatalogItem,
  createNewClub,
  createVenueEvent,
  deleteVenueEvent,
  getCatalogWithCache,
  removeCatalogItem,
  resetCatalogToDefaults,
  updateActiveClubProfile,
  updateCatalogItemStock,
  updateVenueEvent,
} from '../services/catalogService.js';

export const catalogRouter = Router();

const hexColorRegex = /^#[0-9a-fA-F]{6}$/;
const safeLogoRegex =
  /^(https?:\/\/[^\s"'<>]+|data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+)$/;

const optionalNullableString = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .transform((v) => (v === null || v === '' ? null : v))
    .optional();

const optionalLogoUrlSchema = z
  .union([
    z
      .string()
      .trim()
      .max(180_000)
      .refine((v) => v === '' || safeLogoRegex.test(v), {
        message:
          'El logo debe ser una URL http(s) válida o una imagen PNG/JPG/WEBP en base64.',
      }),
    z.null(),
  ])
  .transform((v) => (v === null || v === '' ? null : v))
  .optional();

const optionalEmailSchema = z
  .union([
    z
      .string()
      .trim()
      .max(120)
      .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
        message: 'Correo de contacto inválido.',
      }),
    z.null(),
  ])
  .transform((v) => (v === null || v === '' ? null : v))
  .optional();

const optionalWebsiteSchema = z
  .union([
    z
      .string()
      .trim()
      .max(180)
      .refine((v) => v === '' || /^https?:\/\/[^\s"'<>]+$/.test(v), {
        message: 'El sitio web debe iniciar con http:// o https://.',
      }),
    z.null(),
  ])
  .transform((v) => (v === null || v === '' ? null : v))
  .optional();

const updateClubSchema = z.object({
  presetId: z.string().trim().min(1).max(60).optional(),
  clubName: z.string().trim().min(2).max(80).optional(),
  shortName: z.string().trim().min(2).max(32).optional(),
  stadiumName: z.string().trim().min(2).max(80).optional(),
  city: z.string().trim().min(2).max(60).optional(),
  sportType: z.enum(SPORT_TYPES).optional(),
  venueType: z.enum(VENUE_TYPES).optional(),
  eventName: z.string().trim().min(3).max(120).optional(),
  eventDate: z.string().trim().min(2).max(60).optional(),
  emblem: z.string().trim().min(1).max(4).optional(),
  logoUrl: optionalLogoUrlSchema,
  primaryColor: z.string().regex(hexColorRegex).optional(),
  accentColor: z.string().regex(hexColorRegex).optional(),
  tagline: z.string().trim().min(4).max(160).optional(),
  stadiumAddress: optionalNullableString(160),
  supportEmail: optionalEmailSchema,
  websiteUrl: optionalWebsiteSchema,
  socialHandle: optionalNullableString(60),
});

const createClubSchema = z.object({
  clubName: z.string().trim().min(2).max(80),
  shortName: z.string().trim().min(2).max(32),
  stadiumName: z.string().trim().min(2).max(80),
  city: z.string().trim().min(2).max(60),
  sportType: z.enum(SPORT_TYPES).optional(),
  venueType: z.enum(VENUE_TYPES).optional(),
  eventName: z.string().trim().min(3).max(120),
  eventDate: z.string().trim().min(2).max(60),
  emblem: z.string().trim().min(1).max(4),
  logoUrl: optionalLogoUrlSchema,
  primaryColor: z.string().regex(hexColorRegex),
  accentColor: z.string().regex(hexColorRegex),
  tagline: z.string().trim().min(4).max(160),
  stadiumAddress: optionalNullableString(160),
  supportEmail: optionalEmailSchema,
  websiteUrl: optionalWebsiteSchema,
  socialHandle: optionalNullableString(60),
});

const createItemSchema = z.object({
  section: z.enum(['TICKET', 'FOOD_DRINK', 'SOUVENIR']),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().min(4).max(240),
  price: z.coerce.number().positive().max(100000),
  category: z.string().trim().min(2).max(60),
  badge: z.string().trim().max(30).optional(),
  stock: z.coerce.number().int().min(1).max(100000).optional(),
  pickupOrGate: z.string().trim().max(80).optional(),
});

const updateStockSchema = z.object({
  stock: z.union([z.coerce.number().int().min(0).max(100000), z.null()]),
});

const createEventSchema = z.object({
  clubId: z.string().trim().min(1).max(64).optional(),
  name: z.string().trim().min(3).max(120),
  eventDate: z.string().trim().min(2).max(60),
  status: z.enum(EVENT_STATUSES).optional(),
  isFeatured: z.boolean().optional(),
});

const updateEventSchema = z.object({
  clubId: z.string().trim().min(1).max(64).optional(),
  name: z.string().trim().min(3).max(120).optional(),
  eventDate: z.string().trim().min(2).max(60).optional(),
  status: z.enum(EVENT_STATUSES).optional(),
  isFeatured: z.boolean().optional(),
});

/**
 * GET /api/v1/catalog
 * Sirve perfil del recinto/organización, cartelera de eventos, entradas, alimentos y souvenirs desde Redis (ETag + Cache-Control).
 * Acepta opcionalmente `?clubId=...&eventId=...` para explorar cualquier recinto y fecha de la cartelera.
 */
catalogRouter.get('/', async (req, res, next) => {
  try {
    const clubId =
      typeof req.query.clubId === 'string' && req.query.clubId.trim()
        ? req.query.clubId.trim()
        : undefined;
    const eventId =
      typeof req.query.eventId === 'string' && req.query.eventId.trim()
        ? req.query.eventId.trim()
        : undefined;

    const { catalog, etag, cacheStatus } = await getCatalogWithCache({
      clubId,
      eventId,
    });

    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.setHeader('X-Cache', cacheStatus);

    const ifNoneMatch = req.header('If-None-Match');
    if (ifNoneMatch && ifNoneMatch.trim() === etag) {
      res.status(304).end();
      return;
    }

    res.status(200).json(catalog);
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/v1/catalog/club
 * Actualiza el perfil marca blanca del club/estadio activo o cambia a un preset.
 */
catalogRouter.post('/club', requireAdmin, async (req, res, next) => {
  try {
    const parsed = updateClubSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Datos inválidos para configurar el club o estadio.',
        issues: parsed.error.flatten(),
      });
      return;
    }

    await updateActiveClubProfile(parsed.data);
    const { catalog } = await getCatalogWithCache();
    res.status(200).json({ catalog });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/v1/catalog/clubs
 * Da de alta un nuevo club/estadio marca blanca con su propio catálogo base y lo activa.
 */
catalogRouter.post('/clubs', requireAdmin, async (req, res, next) => {
  try {
    const parsed = createClubSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Datos inválidos para registrar el nuevo club o estadio.',
        issues: parsed.error.flatten(),
      });
      return;
    }

    const club = await createNewClub(parsed.data);
    const { catalog } = await getCatalogWithCache();
    res.status(201).json({ club, catalog });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/v1/catalog/items
 * Permite a la administración del club/estadio agregar entradas, alimentos/bebidas o souvenirs al catálogo.
 */
catalogRouter.post('/items', requireAdmin, async (req, res, next) => {
  try {
    const parsed = createItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Datos inválidos para agregar un producto al catálogo.',
        issues: parsed.error.flatten(),
      });
      return;
    }

    const item = await addCatalogItem(parsed.data);
    const { catalog } = await getCatalogWithCache();
    res.status(201).json({ item, catalog });
  } catch (error) {
    next(error);
  }
});

/**
 * PATCH /api/v1/catalog/items/:id/stock
 * Permite al administrador ajustar o reabastecer el inventario de un artículo (null = ilimitado).
 */
catalogRouter.patch('/items/:id/stock', requireAdmin, async (req, res, next) => {
  try {
    const parsed = updateStockSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Debes enviar stock (entero >= 0) o null para stock ilimitado.',
        issues: parsed.error.flatten(),
      });
      return;
    }

    const itemId = Array.isArray(req.params.id)
      ? req.params.id[0]
      : req.params.id;
    const item = await updateCatalogItemStock(itemId, parsed.data.stock);
    if (!item) {
      res.status(404).json({
        error: 'CATALOG_ITEM_NOT_FOUND',
        message: 'No se encontró el artículo solicitado en el catálogo.',
      });
      return;
    }

    const { catalog } = await getCatalogWithCache();
    res.status(200).json({ item, catalog });
  } catch (error) {
    next(error);
  }
});

/**
 * DELETE /api/v1/catalog/items/:id
 * Retira un producto del catálogo activo del club/estadio.
 */
catalogRouter.delete('/items/:id', requireAdmin, async (req, res, next) => {
  try {
    const itemId = Array.isArray(req.params.id)
      ? req.params.id[0]
      : req.params.id;
    const removed = await removeCatalogItem(itemId);
    if (!removed) {
      res.status(404).json({
        error: 'CATALOG_ITEM_NOT_FOUND',
        message: 'No se encontró el artículo solicitado en el catálogo.',
      });
      return;
    }

    const { catalog } = await getCatalogWithCache();
    res.status(200).json({ removed: true, catalog });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/v1/catalog/events
 * Crea un nuevo evento o fecha en el calendario del recinto activo (o del clubId indicado).
 */
catalogRouter.post('/events', requireAdmin, async (req, res, next) => {
  try {
    const parsed = createEventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Datos inválidos para registrar un nuevo evento.',
        issues: parsed.error.flatten(),
      });
      return;
    }

    const event = await createVenueEvent(parsed.data);
    const { catalog } = await getCatalogWithCache({
      clubId: parsed.data.clubId,
      eventId: event.id,
    });
    res.status(201).json({ event, catalog });
  } catch (error) {
    next(error);
  }
});

/**
 * PATCH /api/v1/catalog/events/:id
 * Actualiza nombre, fecha, estado o destacado de un evento del recinto.
 */
catalogRouter.patch('/events/:id', requireAdmin, async (req, res, next) => {
  try {
    const parsed = updateEventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Datos inválidos para actualizar el evento.',
        issues: parsed.error.flatten(),
      });
      return;
    }

    const eventId = Array.isArray(req.params.id)
      ? req.params.id[0]
      : req.params.id;
    const { clubId, ...patch } = parsed.data;
    const event = await updateVenueEvent(eventId, patch, clubId);
    if (!event) {
      res.status(404).json({
        error: 'EVENT_NOT_FOUND',
        message: 'No se encontró el evento solicitado en este recinto.',
      });
      return;
    }

    const { catalog } = await getCatalogWithCache({ clubId });
    res.status(200).json({ event, catalog });
  } catch (error) {
    next(error);
  }
});

/**
 * DELETE /api/v1/catalog/events/:id
 * Elimina un evento secundario del recinto (siempre se conserva al menos uno).
 */
catalogRouter.delete('/events/:id', requireAdmin, async (req, res, next) => {
  try {
    const eventId = Array.isArray(req.params.id)
      ? req.params.id[0]
      : req.params.id;
    const clubId =
      typeof req.query.clubId === 'string' && req.query.clubId.trim()
        ? req.query.clubId.trim()
        : undefined;

    const outcome = await deleteVenueEvent(eventId, clubId);
    if (outcome === 'not_found') {
      res.status(404).json({
        error: 'EVENT_NOT_FOUND',
        message: 'No se encontró el evento solicitado.',
      });
      return;
    }
    if (outcome === 'last_event') {
      res.status(409).json({
        error: 'CANNOT_DELETE_LAST_EVENT',
        message:
          'Cada recinto debe conservar al menos un evento activo en su cartelera.',
      });
      return;
    }

    const { catalog } = await getCatalogWithCache({ clubId });
    res.status(200).json({ removed: true, catalog });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/v1/catalog/reset
 * Restaura los artículos predeterminados del club activo.
 */
catalogRouter.post('/reset', requireAdmin, async (_req, res, next) => {
  try {
    await resetCatalogToDefaults();
    const { catalog } = await getCatalogWithCache();
    res.status(200).json({ catalog });
  } catch (error) {
    next(error);
  }
});
