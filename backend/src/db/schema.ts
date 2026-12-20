import type { PoolClient } from 'pg';

/**
 * DDL idempotente para asegurar que bases de datos existentes (por ejemplo volúmenes
 * Docker ya inicializados antes de añadir `clubs` y `catalog_items`) reciban las tablas,
 * columnas e índices necesarios automáticamente al iniciar el backend.
 */
export async function applySchemaMigrations(client: PoolClient): Promise<void> {
  await client.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto;`);

  await client.query(`
    CREATE TABLE IF NOT EXISTS clubs (
      id VARCHAR(64) PRIMARY KEY,
      club_name VARCHAR(80) NOT NULL,
      short_name VARCHAR(32) NOT NULL,
      stadium_name VARCHAR(80) NOT NULL,
      city VARCHAR(60) NOT NULL,
      sport_type VARCHAR(32) NOT NULL DEFAULT 'FUTBOL',
      venue_type VARCHAR(32) NOT NULL DEFAULT 'ESTADIO',
      event_name VARCHAR(120) NOT NULL,
      event_date VARCHAR(60) NOT NULL,
      emblem VARCHAR(8) NOT NULL,
      logo_url TEXT,
      primary_color VARCHAR(7) NOT NULL,
      accent_color VARCHAR(7) NOT NULL,
      tagline VARCHAR(160) NOT NULL,
      stadium_address VARCHAR(160),
      support_email VARCHAR(120),
      website_url VARCHAR(180),
      social_handle VARCHAR(60),
      is_preset BOOLEAN NOT NULL DEFAULT FALSE,
      is_active BOOLEAN NOT NULL DEFAULT FALSE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await client.query(`
    ALTER TABLE clubs
      ADD COLUMN IF NOT EXISTS logo_url TEXT,
      ADD COLUMN IF NOT EXISTS sport_type VARCHAR(32) NOT NULL DEFAULT 'FUTBOL',
      ADD COLUMN IF NOT EXISTS venue_type VARCHAR(32) NOT NULL DEFAULT 'ESTADIO',
      ADD COLUMN IF NOT EXISTS stadium_address VARCHAR(160),
      ADD COLUMN IF NOT EXISTS support_email VARCHAR(120),
      ADD COLUMN IF NOT EXISTS website_url VARCHAR(180),
      ADD COLUMN IF NOT EXISTS social_handle VARCHAR(60);
  `);

  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_clubs_single_active
      ON clubs (is_active)
      WHERE is_active = TRUE;
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS events (
      id VARCHAR(80) PRIMARY KEY,
      club_id VARCHAR(64) NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      name VARCHAR(120) NOT NULL,
      event_date VARCHAR(60) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'UPCOMING'
        CHECK (status IN ('UPCOMING', 'LIVE', 'FINISHED', 'CANCELLED')),
      is_featured BOOLEAN NOT NULL DEFAULT FALSE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_events_single_featured_per_club
      ON events (club_id)
      WHERE is_featured = TRUE;
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS catalog_items (
      club_id VARCHAR(64) NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      id VARCHAR(80) NOT NULL,
      order_type VARCHAR(20) NOT NULL CHECK (order_type IN ('TICKET', 'CONCESSION')),
      section VARCHAR(20) NOT NULL CHECK (section IN ('TICKET', 'FOOD_DRINK', 'SOUVENIR')),
      name VARCHAR(120) NOT NULL,
      description VARCHAR(300) NOT NULL,
      price NUMERIC(10, 2) NOT NULL CHECK (price > 0),
      currency VARCHAR(3) NOT NULL DEFAULT 'MXN',
      category VARCHAR(60) NOT NULL,
      badge VARCHAR(40),
      stock INTEGER CHECK (stock IS NULL OR stock >= 0),
      meta JSONB,
      is_default BOOLEAN NOT NULL DEFAULT FALSE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (club_id, id)
    );
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      idempotency_key VARCHAR(64) UNIQUE NOT NULL,
      club_id VARCHAR(64) REFERENCES clubs(id) ON DELETE SET NULL,
      event_id VARCHAR(80) REFERENCES events(id) ON DELETE SET NULL,
      event_name VARCHAR(120),
      order_type VARCHAR(20) NOT NULL CHECK (order_type IN ('TICKET', 'CONCESSION')),
      customer_name VARCHAR(120) NOT NULL,
      items JSONB NOT NULL,
      total_amount NUMERIC(10, 2) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'PENDING_PAYMENT'
        CHECK (status IN ('PENDING_PAYMENT', 'PAID', 'REDEEMED', 'EXPIRED', 'FAILED')),
      pey_charge_id VARCHAR(120) UNIQUE,
      codi_payload TEXT,
      redemption_token TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      paid_at TIMESTAMPTZ,
      redeemed_at TIMESTAMPTZ,
      expires_at TIMESTAMPTZ NOT NULL
    );
  `);

  await client.query(`
    ALTER TABLE orders
      ADD COLUMN IF NOT EXISTS club_id VARCHAR(64) REFERENCES clubs(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS event_id VARCHAR(80) REFERENCES events(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS event_name VARCHAR(120);
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS payment_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      provider_event_id VARCHAR(120) UNIQUE NOT NULL,
      pey_charge_id VARCHAR(120) NOT NULL,
      event_type VARCHAR(50) NOT NULL,
      raw_payload JSONB NOT NULL,
      processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_catalog_items_club_active
      ON catalog_items (club_id, is_active, is_default DESC, sort_order ASC, created_at DESC);
  `);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_events_club_id ON events (club_id, is_featured DESC, sort_order ASC, created_at ASC);`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_orders_club_id ON orders (club_id);`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_orders_event_id ON orders (event_id);`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status);`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_orders_pey_charge_id ON orders (pey_charge_id);`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at DESC);`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_payment_events_pey_charge_id ON payment_events (pey_charge_id);`);
}
