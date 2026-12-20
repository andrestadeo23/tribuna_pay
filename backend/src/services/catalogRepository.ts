import type { PoolClient } from 'pg';
import { env } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';
import { applySchemaMigrations } from '../db/schema.js';
import {
  EVENT_STATUSES,
  SPORT_TYPES,
  VENUE_TYPES,
  type CatalogItem,
  type CatalogSection,
  type ClubProfile,
  type EventStatus,
  type OrderType,
  type SportType,
  type VenueEvent,
  type VenueType,
} from '../types/domain.js';
import {
  CLUB_PRESETS,
  DEV_TEST_ITEM_ID,
  buildDefaultEvents,
  buildDefaultItems,
} from './catalogDefaults.js';

export interface ClubProfilePatch {
  presetId?: string;
  clubName?: string;
  shortName?: string;
  stadiumName?: string;
  city?: string;
  sportType?: SportType;
  venueType?: VenueType;
  eventName?: string;
  eventDate?: string;
  emblem?: string;
  logoUrl?: string | null;
  primaryColor?: string;
  accentColor?: string;
  tagline?: string;
  stadiumAddress?: string | null;
  supportEmail?: string | null;
  websiteUrl?: string | null;
  socialHandle?: string | null;
}

export interface VenueEventPatch {
  name?: string;
  eventDate?: string;
  status?: EventStatus;
  isFeatured?: boolean;
}

export interface CatalogRepository {
  ensureReady(): Promise<void>;
  getActiveClub(): Promise<ClubProfile>;
  getClubById(clubId: string): Promise<ClubProfile | null>;
  listClubs(): Promise<ClubProfile[]>;
  updateClub(patch: ClubProfilePatch): Promise<ClubProfile | null>;
  createClub(
    profile: ClubProfile,
    defaultItems: CatalogItem[]
  ): Promise<ClubProfile>;
  listEvents(clubId: string): Promise<VenueEvent[]>;
  findEventById(clubId: string, eventId: string): Promise<VenueEvent | null>;
  createEvent(event: VenueEvent): Promise<VenueEvent>;
  updateEvent(
    clubId: string,
    eventId: string,
    patch: VenueEventPatch
  ): Promise<VenueEvent | null>;
  deleteEvent(
    clubId: string,
    eventId: string
  ): Promise<'deleted' | 'not_found' | 'last_event'>;
  listActiveItems(clubId: string): Promise<CatalogItem[]>;
  findActiveItemById(
    clubId: string,
    itemId: string
  ): Promise<CatalogItem | undefined>;
  insertCustomItem(clubId: string, item: CatalogItem): Promise<CatalogItem>;
  updateItemStock(
    clubId: string,
    itemId: string,
    stock: number | null
  ): Promise<CatalogItem | null>;
  removeItem(clubId: string, itemId: string): Promise<boolean>;
  resetClubItems(clubId: string, defaultItems: CatalogItem[]): Promise<void>;
}

interface ClubRow {
  id: string;
  club_name: string;
  short_name: string;
  stadium_name: string;
  city: string;
  sport_type: string | null;
  venue_type: string | null;
  event_name: string;
  event_date: string;
  emblem: string;
  logo_url: string | null;
  primary_color: string;
  accent_color: string;
  tagline: string;
  stadium_address: string | null;
  support_email: string | null;
  website_url: string | null;
  social_handle: string | null;
  is_preset: boolean;
  is_active: boolean;
  sort_order: number;
}

interface VenueEventRow {
  id: string;
  club_id: string;
  name: string;
  event_date: string;
  status: string;
  is_featured: boolean;
  sort_order: number;
}

interface CatalogItemRow {
  club_id: string;
  id: string;
  order_type: OrderType;
  section: CatalogSection;
  name: string;
  description: string;
  price: string; // NUMERIC(10, 2) returned as string by pg
  currency: 'MXN';
  category: string;
  badge: string | null;
  stock: number | null;
  meta: Record<string, string> | null;
  is_default: boolean;
  is_active: boolean;
  sort_order: number;
}

const SCHEMA_SEED_LOCK_ID = 842901731;

function normalizeSportType(value: string | null | undefined): SportType {
  if (value && (SPORT_TYPES as readonly string[]).includes(value)) {
    return value as SportType;
  }
  return 'FUTBOL';
}

function normalizeVenueType(value: string | null | undefined): VenueType {
  if (value && (VENUE_TYPES as readonly string[]).includes(value)) {
    return value as VenueType;
  }
  return 'ESTADIO';
}

function mapClubRow(row: ClubRow): ClubProfile {
  return {
    id: row.id,
    clubName: row.club_name,
    shortName: row.short_name,
    stadiumName: row.stadium_name,
    city: row.city,
    sportType: normalizeSportType(row.sport_type),
    venueType: normalizeVenueType(row.venue_type),
    eventName: row.event_name,
    eventDate: row.event_date,
    emblem: row.emblem,
    logoUrl: row.logo_url ?? null,
    primaryColor: row.primary_color,
    accentColor: row.accent_color,
    tagline: row.tagline,
    stadiumAddress: row.stadium_address ?? null,
    supportEmail: row.support_email ?? null,
    websiteUrl: row.website_url ?? null,
    socialHandle: row.social_handle ?? null,
  };
}

function mapCatalogItemRow(row: CatalogItemRow): CatalogItem {
  return {
    id: row.id,
    orderType: row.order_type,
    section: row.section,
    name: row.name,
    description: row.description,
    price: Number(row.price),
    currency: row.currency,
    category: row.category,
    ...(row.badge ? { badge: row.badge } : {}),
    ...(row.stock !== null ? { stock: row.stock } : {}),
    ...(row.meta && Object.keys(row.meta).length > 0 ? { meta: row.meta } : {}),
  };
}

function normalizeEventStatus(value: string | null | undefined): EventStatus {
  if (value && (EVENT_STATUSES as readonly string[]).includes(value)) {
    return value as EventStatus;
  }
  return 'UPCOMING';
}

function mapEventRow(row: VenueEventRow): VenueEvent {
  return {
    id: row.id,
    clubId: row.club_id,
    name: row.name,
    eventDate: row.event_date,
    status: normalizeEventStatus(row.status),
    isFeatured: row.is_featured,
  };
}

async function insertDefaultEventsForClub(
  client: PoolClient,
  club: ClubProfile
): Promise<void> {
  const defaultEvents = buildDefaultEvents(club);
  for (let index = 0; index < defaultEvents.length; index += 1) {
    const evt = defaultEvents[index];
    await client.query(
      `INSERT INTO events (
          id,
          club_id,
          name,
          event_date,
          status,
          is_featured,
          sort_order
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (id) DO NOTHING`,
      [
        evt.id,
        evt.clubId,
        evt.name,
        evt.eventDate,
        evt.status,
        evt.isFeatured,
        index,
      ]
    );
  }
}

async function insertDefaultItemsForClub(
  client: PoolClient,
  clubId: string,
  items: CatalogItem[]
): Promise<void> {
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    await client.query(
      `INSERT INTO catalog_items (
          club_id,
          id,
          order_type,
          section,
          name,
          description,
          price,
          currency,
          category,
          badge,
          stock,
          meta,
          is_default,
          is_active,
          sort_order
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, TRUE, TRUE, $13
        )
        ON CONFLICT (club_id, id) DO NOTHING`,
      [
        clubId,
        item.id,
        item.orderType,
        item.section,
        item.name,
        item.description,
        item.price.toFixed(2),
        item.currency,
        item.category,
        item.badge ?? null,
        item.stock ?? null,
        item.meta ? JSON.stringify(item.meta) : null,
        index,
      ]
    );
  }
}

export class PostgresCatalogRepository implements CatalogRepository {
  private readyPromise: Promise<void> | null = null;
  private readonly isProduction: boolean;

  constructor(options?: { isProduction?: boolean }) {
    this.isProduction = options?.isProduction ?? env.isProduction;
  }

  public async ensureReady(): Promise<void> {
    if (!this.readyPromise) {
      this.readyPromise = this.initialize().catch((error) => {
        this.readyPromise = null;
        throw error;
      });
    }
    return this.readyPromise;
  }

  private async initialize(): Promise<void> {
    await withTransaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock($1)`, [
        SCHEMA_SEED_LOCK_ID,
      ]);

      await applySchemaMigrations(client);

      for (let index = 0; index < CLUB_PRESETS.length; index += 1) {
        const preset = CLUB_PRESETS[index];
        await client.query(
          `INSERT INTO clubs (
              id,
              club_name,
              short_name,
              stadium_name,
              city,
              sport_type,
              venue_type,
              event_name,
              event_date,
              emblem,
              logo_url,
              primary_color,
              accent_color,
              tagline,
              stadium_address,
              support_email,
              website_url,
              social_handle,
              is_preset,
              is_active,
              sort_order
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, TRUE, FALSE, $19
            )
            ON CONFLICT (id) DO NOTHING`,
          [
            preset.id,
            preset.clubName,
            preset.shortName,
            preset.stadiumName,
            preset.city,
            preset.sportType,
            preset.venueType,
            preset.eventName,
            preset.eventDate,
            preset.emblem,
            preset.logoUrl ?? null,
            preset.primaryColor,
            preset.accentColor,
            preset.tagline,
            preset.stadiumAddress ?? null,
            preset.supportEmail ?? null,
            preset.websiteUrl ?? null,
            preset.socialHandle ?? null,
            index,
          ]
        );
      }

      const activeCheck = await client.query<{ id: string }>(
        `SELECT id FROM clubs WHERE is_active = TRUE LIMIT 1`
      );
      if (activeCheck.rows.length === 0) {
        await client.query(
          `UPDATE clubs
           SET is_active = TRUE, updated_at = NOW()
           WHERE id = $1`,
          [CLUB_PRESETS[0].id]
        );
      }

      const clubsResult = await client.query<ClubRow>(
        `SELECT * FROM clubs ORDER BY sort_order ASC, created_at ASC`
      );

      for (const clubRow of clubsResult.rows) {
        const mappedClub = mapClubRow(clubRow);
        const countResult = await client.query<{ total: string }>(
          `SELECT COUNT(*)::text AS total FROM catalog_items WHERE club_id = $1`,
          [clubRow.id]
        );
        if (Number(countResult.rows[0]?.total ?? 0) === 0) {
          const defaults = buildDefaultItems(mappedClub, {
            isProduction: this.isProduction,
          });
          await insertDefaultItemsForClub(client, clubRow.id, defaults);
        }

        const eventCountRes = await client.query<{ total: string }>(
          `SELECT COUNT(*)::text AS total FROM events WHERE club_id = $1`,
          [clubRow.id]
        );
        if (Number(eventCountRes.rows[0]?.total ?? 0) === 0) {
          await insertDefaultEventsForClub(client, mappedClub);
        }
      }
    });
  }

  public async getActiveClub(): Promise<ClubProfile> {
    await this.ensureReady();
    const res = await query<ClubRow>(
      `SELECT * FROM clubs WHERE is_active = TRUE LIMIT 1`
    );
    if (res.rows.length > 0) {
      return mapClubRow(res.rows[0]);
    }

    const fallback = await query<ClubRow>(
      `SELECT * FROM clubs ORDER BY sort_order ASC, created_at ASC LIMIT 1`
    );
    if (fallback.rows.length === 0) {
      return { ...CLUB_PRESETS[0] };
    }
    return mapClubRow(fallback.rows[0]);
  }

  public async getClubById(clubId: string): Promise<ClubProfile | null> {
    await this.ensureReady();
    const res = await query<ClubRow>(
      `SELECT * FROM clubs WHERE id = $1 LIMIT 1`,
      [clubId]
    );
    if (res.rows.length === 0) return null;
    return mapClubRow(res.rows[0]);
  }

  public async listClubs(): Promise<ClubProfile[]> {
    await this.ensureReady();
    const res = await query<ClubRow>(
      `SELECT * FROM clubs ORDER BY sort_order ASC, created_at ASC`
    );
    return res.rows.map(mapClubRow);
  }

  public async updateClub(
    patch: ClubProfilePatch
  ): Promise<ClubProfile | null> {
    await this.ensureReady();

    return withTransaction(async (client) => {
      let targetRow: ClubRow | undefined;

      if (patch.presetId) {
        const found = await client.query<ClubRow>(
          `SELECT * FROM clubs WHERE id = $1 FOR UPDATE`,
          [patch.presetId]
        );
        if (found.rows.length === 0) {
          return null;
        }
        targetRow = found.rows[0];

        await client.query(
          `UPDATE clubs
           SET is_active = FALSE, updated_at = NOW()
           WHERE is_active = TRUE AND id <> $1`,
          [targetRow.id]
        );

        const activated = await client.query<ClubRow>(
          `UPDATE clubs
           SET is_active = TRUE, updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [targetRow.id]
        );
        targetRow = activated.rows[0];
      } else {
        const active = await client.query<ClubRow>(
          `SELECT * FROM clubs WHERE is_active = TRUE LIMIT 1 FOR UPDATE`
        );
        targetRow = active.rows[0];
        if (!targetRow) {
          return null;
        }
      }

      const nextProfile: ClubProfile = {
        ...mapClubRow(targetRow),
        ...(patch.clubName !== undefined ? { clubName: patch.clubName } : {}),
        ...(patch.shortName !== undefined
          ? { shortName: patch.shortName }
          : {}),
        ...(patch.stadiumName !== undefined
          ? { stadiumName: patch.stadiumName }
          : {}),
        ...(patch.city !== undefined ? { city: patch.city } : {}),
        ...(patch.sportType !== undefined
          ? { sportType: patch.sportType }
          : {}),
        ...(patch.venueType !== undefined
          ? { venueType: patch.venueType }
          : {}),
        ...(patch.eventName !== undefined
          ? { eventName: patch.eventName }
          : {}),
        ...(patch.eventDate !== undefined
          ? { eventDate: patch.eventDate }
          : {}),
        ...(patch.emblem !== undefined ? { emblem: patch.emblem } : {}),
        ...(patch.logoUrl !== undefined ? { logoUrl: patch.logoUrl } : {}),
        ...(patch.primaryColor !== undefined
          ? { primaryColor: patch.primaryColor }
          : {}),
        ...(patch.accentColor !== undefined
          ? { accentColor: patch.accentColor }
          : {}),
        ...(patch.tagline !== undefined ? { tagline: patch.tagline } : {}),
        ...(patch.stadiumAddress !== undefined
          ? { stadiumAddress: patch.stadiumAddress }
          : {}),
        ...(patch.supportEmail !== undefined
          ? { supportEmail: patch.supportEmail }
          : {}),
        ...(patch.websiteUrl !== undefined
          ? { websiteUrl: patch.websiteUrl }
          : {}),
        ...(patch.socialHandle !== undefined
          ? { socialHandle: patch.socialHandle }
          : {}),
      };

      const updated = await client.query<ClubRow>(
        `UPDATE clubs
         SET club_name = $2,
             short_name = $3,
             stadium_name = $4,
             city = $5,
             sport_type = $6,
             venue_type = $7,
             event_name = $8,
             event_date = $9,
             emblem = $10,
             logo_url = $11,
             primary_color = $12,
             accent_color = $13,
             tagline = $14,
             stadium_address = $15,
             support_email = $16,
             website_url = $17,
             social_handle = $18,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          nextProfile.id,
          nextProfile.clubName,
          nextProfile.shortName,
          nextProfile.stadiumName,
          nextProfile.city,
          nextProfile.sportType,
          nextProfile.venueType,
          nextProfile.eventName,
          nextProfile.eventDate,
          nextProfile.emblem,
          nextProfile.logoUrl ?? null,
          nextProfile.primaryColor,
          nextProfile.accentColor,
          nextProfile.tagline,
          nextProfile.stadiumAddress ?? null,
          nextProfile.supportEmail ?? null,
          nextProfile.websiteUrl ?? null,
          nextProfile.socialHandle ?? null,
        ]
      );

      if (patch.eventName !== undefined || patch.eventDate !== undefined) {
        await client.query(
          `UPDATE events
           SET name = $2,
               event_date = $3,
               updated_at = NOW()
           WHERE club_id = $1 AND is_featured = TRUE`,
          [nextProfile.id, nextProfile.eventName, nextProfile.eventDate]
        );
      }

      return mapClubRow(updated.rows[0]);
    });
  }

  public async createClub(
    profile: ClubProfile,
    defaultItems: CatalogItem[]
  ): Promise<ClubProfile> {
    await this.ensureReady();
    return withTransaction(async (client) => {
      await client.query(
        `UPDATE clubs SET is_active = FALSE, updated_at = NOW() WHERE is_active = TRUE`
      );

      const maxOrderRes = await client.query<{ next_order: number }>(
        `SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order FROM clubs`
      );
      const sortOrder = maxOrderRes.rows[0]?.next_order ?? 10;

      const inserted = await client.query<ClubRow>(
        `INSERT INTO clubs (
            id,
            club_name,
            short_name,
            stadium_name,
            city,
            sport_type,
            venue_type,
            event_name,
            event_date,
            emblem,
            logo_url,
            primary_color,
            accent_color,
            tagline,
            stadium_address,
            support_email,
            website_url,
            social_handle,
            is_preset,
            is_active,
            sort_order
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, FALSE, TRUE, $19
          )
          RETURNING *`,
        [
          profile.id,
          profile.clubName,
          profile.shortName,
          profile.stadiumName,
          profile.city,
          profile.sportType,
          profile.venueType,
          profile.eventName,
          profile.eventDate,
          profile.emblem,
          profile.logoUrl ?? null,
          profile.primaryColor,
          profile.accentColor,
          profile.tagline,
          profile.stadiumAddress ?? null,
          profile.supportEmail ?? null,
          profile.websiteUrl ?? null,
          profile.socialHandle ?? null,
          sortOrder,
        ]
      );

      await insertDefaultItemsForClub(client, profile.id, defaultItems);
      await insertDefaultEventsForClub(client, profile);
      return mapClubRow(inserted.rows[0]);
    });
  }

  public async listEvents(clubId: string): Promise<VenueEvent[]> {
    await this.ensureReady();
    const res = await query<VenueEventRow>(
      `SELECT *
       FROM events
       WHERE club_id = $1
       ORDER BY is_featured DESC, sort_order ASC, created_at ASC`,
      [clubId]
    );
    return res.rows.map(mapEventRow);
  }

  public async findEventById(
    clubId: string,
    eventId: string
  ): Promise<VenueEvent | null> {
    await this.ensureReady();
    const res = await query<VenueEventRow>(
      `SELECT *
       FROM events
       WHERE club_id = $1 AND id = $2
       LIMIT 1`,
      [clubId, eventId]
    );
    if (res.rows.length === 0) return null;
    return mapEventRow(res.rows[0]);
  }

  public async createEvent(event: VenueEvent): Promise<VenueEvent> {
    await this.ensureReady();
    return withTransaction(async (client) => {
      if (event.isFeatured) {
        await client.query(
          `UPDATE events
           SET is_featured = FALSE, updated_at = NOW()
           WHERE club_id = $1 AND is_featured = TRUE`,
          [event.clubId]
        );
      }

      const maxOrderRes = await client.query<{ next_order: number }>(
        `SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order
         FROM events
         WHERE club_id = $1`,
        [event.clubId]
      );
      const sortOrder = maxOrderRes.rows[0]?.next_order ?? 1;

      const inserted = await client.query<VenueEventRow>(
        `INSERT INTO events (
            id,
            club_id,
            name,
            event_date,
            status,
            is_featured,
            sort_order
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          RETURNING *`,
        [
          event.id,
          event.clubId,
          event.name,
          event.eventDate,
          event.status,
          event.isFeatured,
          sortOrder,
        ]
      );

      if (event.isFeatured) {
        await client.query(
          `UPDATE clubs
           SET event_name = $2, event_date = $3, updated_at = NOW()
           WHERE id = $1`,
          [event.clubId, event.name, event.eventDate]
        );
      }

      return mapEventRow(inserted.rows[0]);
    });
  }

  public async updateEvent(
    clubId: string,
    eventId: string,
    patch: VenueEventPatch
  ): Promise<VenueEvent | null> {
    await this.ensureReady();
    return withTransaction(async (client) => {
      const existingRes = await client.query<VenueEventRow>(
        `SELECT * FROM events WHERE club_id = $1 AND id = $2 FOR UPDATE`,
        [clubId, eventId]
      );
      if (existingRes.rows.length === 0) return null;

      const current = mapEventRow(existingRes.rows[0]);
      const nextIsFeatured =
        patch.isFeatured !== undefined ? patch.isFeatured : current.isFeatured;

      if (patch.isFeatured === true && !current.isFeatured) {
        await client.query(
          `UPDATE events
           SET is_featured = FALSE, updated_at = NOW()
           WHERE club_id = $1 AND is_featured = TRUE AND id <> $2`,
          [clubId, eventId]
        );
      }

      const nextName = patch.name !== undefined ? patch.name : current.name;
      const nextDate =
        patch.eventDate !== undefined ? patch.eventDate : current.eventDate;
      const nextStatus =
        patch.status !== undefined ? patch.status : current.status;

      const updated = await client.query<VenueEventRow>(
        `UPDATE events
         SET name = $3,
             event_date = $4,
             status = $5,
             is_featured = $6,
             updated_at = NOW()
         WHERE club_id = $1 AND id = $2
         RETURNING *`,
        [clubId, eventId, nextName, nextDate, nextStatus, nextIsFeatured]
      );

      if (nextIsFeatured) {
        await client.query(
          `UPDATE clubs
           SET event_name = $2, event_date = $3, updated_at = NOW()
           WHERE id = $1`,
          [clubId, nextName, nextDate]
        );
      }

      return mapEventRow(updated.rows[0]);
    });
  }

  public async deleteEvent(
    clubId: string,
    eventId: string
  ): Promise<'deleted' | 'not_found' | 'last_event'> {
    await this.ensureReady();
    return withTransaction(async (client) => {
      const allRes = await client.query<VenueEventRow>(
        `SELECT * FROM events WHERE club_id = $1 ORDER BY is_featured DESC, sort_order ASC, created_at ASC FOR UPDATE`,
        [clubId]
      );
      const target = allRes.rows.find((row) => row.id === eventId);
      if (!target) return 'not_found';
      if (allRes.rows.length <= 1) return 'last_event';

      await client.query(`DELETE FROM events WHERE club_id = $1 AND id = $2`, [
        clubId,
        eventId,
      ]);

      if (target.is_featured) {
        const replacement = allRes.rows.find((row) => row.id !== eventId);
        if (replacement) {
          await client.query(
            `UPDATE events SET is_featured = TRUE, updated_at = NOW() WHERE id = $1`,
            [replacement.id]
          );
          await client.query(
            `UPDATE clubs SET event_name = $2, event_date = $3, updated_at = NOW() WHERE id = $1`,
            [clubId, replacement.name, replacement.event_date]
          );
        }
      }

      return 'deleted';
    });
  }

  public async listActiveItems(clubId: string): Promise<CatalogItem[]> {
    await this.ensureReady();
    const res = await query<CatalogItemRow>(
      `SELECT *
       FROM catalog_items
       WHERE club_id = $1
         AND is_active = TRUE
       ORDER BY is_default DESC, sort_order ASC, created_at DESC`,
      [clubId]
    );

    const mapped = res.rows.map(mapCatalogItemRow);
    if (this.isProduction) {
      return mapped.filter((item) => item.id !== DEV_TEST_ITEM_ID);
    }
    return mapped;
  }

  public async findActiveItemById(
    clubId: string,
    itemId: string
  ): Promise<CatalogItem | undefined> {
    await this.ensureReady();
    if (this.isProduction && itemId === DEV_TEST_ITEM_ID) {
      return undefined;
    }

    const res = await query<CatalogItemRow>(
      `SELECT *
       FROM catalog_items
       WHERE club_id = $1
         AND id = $2
         AND is_active = TRUE
       LIMIT 1`,
      [clubId, itemId]
    );
    if (res.rows.length === 0) return undefined;
    return mapCatalogItemRow(res.rows[0]);
  }

  public async insertCustomItem(
    clubId: string,
    item: CatalogItem
  ): Promise<CatalogItem> {
    await this.ensureReady();
    const res = await query<CatalogItemRow>(
      `INSERT INTO catalog_items (
          club_id,
          id,
          order_type,
          section,
          name,
          description,
          price,
          currency,
          category,
          badge,
          stock,
          meta,
          is_default,
          is_active,
          sort_order
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, FALSE, TRUE, 0
        )
        RETURNING *`,
      [
        clubId,
        item.id,
        item.orderType,
        item.section,
        item.name,
        item.description,
        item.price.toFixed(2),
        item.currency,
        item.category,
        item.badge ?? null,
        item.stock ?? null,
        item.meta ? JSON.stringify(item.meta) : null,
      ]
    );

    return mapCatalogItemRow(res.rows[0]);
  }

  public async updateItemStock(
    clubId: string,
    itemId: string,
    stock: number | null
  ): Promise<CatalogItem | null> {
    await this.ensureReady();
    const res = await query<CatalogItemRow>(
      `UPDATE catalog_items
       SET stock = $3,
           updated_at = NOW()
       WHERE club_id = $1
         AND id = $2
         AND is_active = TRUE
       RETURNING *`,
      [clubId, itemId, stock]
    );
    if (res.rows.length === 0) return null;
    return mapCatalogItemRow(res.rows[0]);
  }

  public async removeItem(clubId: string, itemId: string): Promise<boolean> {
    await this.ensureReady();
    return withTransaction(async (client) => {
      const existing = await client.query<{
        is_default: boolean;
        is_active: boolean;
      }>(
        `SELECT is_default, is_active
         FROM catalog_items
         WHERE club_id = $1 AND id = $2
         FOR UPDATE`,
        [clubId, itemId]
      );

      if (existing.rows.length === 0 || !existing.rows[0].is_active) {
        return false;
      }

      if (existing.rows[0].is_default) {
        await client.query(
          `UPDATE catalog_items
           SET is_active = FALSE, updated_at = NOW()
           WHERE club_id = $1 AND id = $2`,
          [clubId, itemId]
        );
      } else {
        await client.query(
          `DELETE FROM catalog_items
           WHERE club_id = $1 AND id = $2`,
          [clubId, itemId]
        );
      }

      return true;
    });
  }

  public async resetClubItems(
    clubId: string,
    defaultItems: CatalogItem[]
  ): Promise<void> {
    await this.ensureReady();
    await withTransaction(async (client) => {
      await client.query(`DELETE FROM catalog_items WHERE club_id = $1`, [
        clubId,
      ]);
      await insertDefaultItemsForClub(client, clubId, defaultItems);
    });
  }
}

export const defaultCatalogRepository = new PostgresCatalogRepository();
