export type OrderType = 'TICKET' | 'CONCESSION';

export type CatalogSection = 'TICKET' | 'FOOD_DRINK' | 'SOUVENIR';

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'REDEEMED'
  | 'EXPIRED'
  | 'FAILED';

export const SPORT_TYPES = [
  'FUTBOL',
  'BEISBOL',
  'BASQUETBOL',
  'BOX_MMA',
  'LUCHA_LIBRE',
  'TENIS_PADEL',
  'AMERICANO',
  'ATLETISMO_CARRERAS',
  'MOTOR',
  'OTRO',
] as const;

export type SportType = (typeof SPORT_TYPES)[number];

export const VENUE_TYPES = [
  'ESTADIO',
  'PARQUE_BEISBOL',
  'ARENA',
  'CLUB_DEPORTIVO',
  'AUTODROMO',
  'RUTA_EXTERIOR',
  'FORO_MULTIUSOS',
] as const;

export type VenueType = (typeof VENUE_TYPES)[number];

export const EVENT_STATUSES = [
  'UPCOMING',
  'LIVE',
  'FINISHED',
  'CANCELLED',
] as const;

export type EventStatus = (typeof EVENT_STATUSES)[number];

export interface VenueEvent {
  id: string;
  clubId: string;
  name: string;
  eventDate: string;
  status: EventStatus;
  isFeatured: boolean;
}

export interface ClubProfile {
  id: string;
  clubName: string;
  shortName: string;
  stadiumName: string;
  city: string;
  sportType: SportType;
  venueType: VenueType;
  eventName: string;
  eventDate: string;
  emblem: string;
  logoUrl?: string | null;
  primaryColor: string;
  accentColor: string;
  tagline: string;
  stadiumAddress?: string | null;
  supportEmail?: string | null;
  websiteUrl?: string | null;
  socialHandle?: string | null;
}

export interface OrderItemInput {
  catalogItemId: string;
  quantity: number;
}

export interface OrderItemSnapshot {
  catalogItemId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
  meta?: Record<string, string>;
}

export interface OrderRecord {
  id: string;
  idempotency_key: string;
  club_id: string | null;
  event_id: string | null;
  event_name: string | null;
  order_type: OrderType;
  customer_name: string;
  items: OrderItemSnapshot[];
  total_amount: string; // NUMERIC(10, 2) returned as string by pg
  status: OrderStatus;
  pey_charge_id: string | null;
  codi_payload: string | null;
  redemption_token: string | null;
  created_at: string;
  paid_at: string | null;
  redeemed_at: string | null;
  expires_at: string;
}

export interface CatalogItem {
  id: string;
  orderType: OrderType;
  section: CatalogSection;
  name: string;
  description: string;
  price: number;
  currency: 'MXN';
  category: string;
  badge?: string;
  stock?: number;
  meta?: Record<string, string>;
}

export interface CatalogResponse {
  eventId: string;
  eventName: string;
  stadium: string;
  updatedAt: string;
  club: ClubProfile;
  activeEvent: VenueEvent;
  events: VenueEvent[];
  presets: ClubProfile[];
  tickets: CatalogItem[];
  concessions: CatalogItem[];
  souvenirs: CatalogItem[];
}

export interface RedemptionTokenPayload {
  order_id: string;
  type: OrderType;
  customer_name: string;
  items_summary: string;
  nonce: string;
  iat: number;
  exp: number;
}

export type PeyWebhookEventType =
  | 'payment.approved'
  | 'payment.rejected'
  | 'payment.expired';

export interface PeyWebhookPayload {
  event_id: string;
  event_type: PeyWebhookEventType;
  charge_id: string;
  order_id?: string;
  folio_codi: string;
  amount: number;
  currency: 'MXN';
  paid_at?: string;
  reason?: string;
  simulated?: boolean;
  raw_provider_type?: string;
}
