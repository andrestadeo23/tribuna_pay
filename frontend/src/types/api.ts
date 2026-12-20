export type OrderType = 'TICKET' | 'CONCESSION';

export type CatalogSection = 'TICKET' | 'FOOD_DRINK' | 'SOUVENIR';

export type OperatorRole = 'ADMIN' | 'STAFF';

export interface AuthSession {
  token: string;
  user: {
    sub: string;
    role: OperatorRole;
    name: string;
  };
  expiresAt: string;
}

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

export interface SportOptionMeta {
  id: SportType;
  icon: string;
  label: string;
  defaultVenueType: VenueType;
  orgPlaceholder: string;
  venuePlaceholder: string;
  eventPlaceholder: string;
}

export interface VenueOptionMeta {
  id: VenueType;
  icon: string;
  label: string;
}

export const SPORT_OPTIONS: SportOptionMeta[] = [
  {
    id: 'FUTBOL',
    icon: '⚽',
    label: 'Fútbol',
    defaultVenueType: 'ESTADIO',
    orgPlaceholder: 'Ej. Club Atlético Metropolitano',
    venuePlaceholder: 'Ej. Estadio Metropolitano',
    eventPlaceholder: 'Ej. Jornada 14 · Local vs. Visitante',
  },
  {
    id: 'BEISBOL',
    icon: '⚾',
    label: 'Béisbol',
    defaultVenueType: 'PARQUE_BEISBOL',
    orgPlaceholder: 'Ej. Bravos del Diamante',
    venuePlaceholder: 'Ej. Parque del Diamante',
    eventPlaceholder: 'Ej. Serie de Campeonato · Juego 5',
  },
  {
    id: 'BASQUETBOL',
    icon: '🏀',
    label: 'Basquetbol',
    defaultVenueType: 'ARENA',
    orgPlaceholder: 'Ej. Halcones de la Duela',
    venuePlaceholder: 'Ej. Arena Metropolitana',
    eventPlaceholder: 'Ej. Playoffs Conferencia · Juego 3',
  },
  {
    id: 'BOX_MMA',
    icon: '🥊',
    label: 'Box / MMA',
    defaultVenueType: 'ARENA',
    orgPlaceholder: 'Ej. Noche de Campeones Boxing',
    venuePlaceholder: 'Ej. Arena Ciudad Capital',
    eventPlaceholder: 'Ej. Cartelera Estelar · Título Peso Welter',
  },
  {
    id: 'LUCHA_LIBRE',
    icon: '🤼',
    label: 'Lucha Libre',
    defaultVenueType: 'ARENA',
    orgPlaceholder: 'Ej. Arena de Leyendas',
    venuePlaceholder: 'Ej. Arena Coliseo Central',
    eventPlaceholder: 'Ej. Función de Aniversario · Máscara vs. Cabellera',
  },
  {
    id: 'TENIS_PADEL',
    icon: '🎾',
    label: 'Tenis / Pádel',
    defaultVenueType: 'CLUB_DEPORTIVO',
    orgPlaceholder: 'Ej. Abierto del Sol',
    venuePlaceholder: 'Ej. Club Raqueta del Pacífico',
    eventPlaceholder: 'Ej. Semifinales Open 500 · Cancha Central',
  },
  {
    id: 'AMERICANO',
    icon: '🏈',
    label: 'Fútbol Americano',
    defaultVenueType: 'ESTADIO',
    orgPlaceholder: 'Ej. Águilas del Emparrillado',
    venuePlaceholder: 'Ej. Estadio Olímpico del Valle',
    eventPlaceholder: 'Ej. Tazón de Campeonato · Final',
  },
  {
    id: 'ATLETISMO_CARRERAS',
    icon: '🏃',
    label: 'Atletismo / Carreras',
    defaultVenueType: 'RUTA_EXTERIOR',
    orgPlaceholder: 'Ej. Circuito RunMX 21K',
    venuePlaceholder: 'Ej. Circuito Paseo Reforma',
    eventPlaceholder: 'Ej. Medio Maratón Urbano 21K · 10K · 5K',
  },
  {
    id: 'MOTOR',
    icon: '🏎️',
    label: 'Automovilismo / Motor',
    defaultVenueType: 'AUTODROMO',
    orgPlaceholder: 'Ej. Gran Premio Nacional GT',
    venuePlaceholder: 'Ej. Autódromo del Sur',
    eventPlaceholder: 'Ej. Fecha Final Campeonato GT · Carrera Principal',
  },
  {
    id: 'OTRO',
    icon: '🏟️',
    label: 'Otro Deporte / Arena',
    defaultVenueType: 'FORO_MULTIUSOS',
    orgPlaceholder: 'Ej. Liga Nacional Multideporte',
    venuePlaceholder: 'Ej. Foro Deportivo Central',
    eventPlaceholder: 'Ej. Torneo Nacional · Jornada Estelar',
  },
];

export const VENUE_OPTIONS: VenueOptionMeta[] = [
  { id: 'ESTADIO', icon: '🏟️', label: 'Estadio' },
  { id: 'PARQUE_BEISBOL', icon: '⚾', label: 'Parque de Béisbol' },
  { id: 'ARENA', icon: '🏛️', label: 'Arena / Gimnasio' },
  { id: 'CLUB_DEPORTIVO', icon: '🎾', label: 'Club Deportivo / Canchas' },
  { id: 'AUTODROMO', icon: '🏁', label: 'Autódromo / Circuito' },
  { id: 'RUTA_EXTERIOR', icon: '🗺️', label: 'Ruta / Circuito Exterior' },
  { id: 'FORO_MULTIUSOS', icon: '🎟️', label: 'Foro / Recinto Multiusos' },
];

export function getSportMeta(sportType?: SportType | null): SportOptionMeta {
  return (
    SPORT_OPTIONS.find((option) => option.id === sportType) ?? SPORT_OPTIONS[0]
  );
}

export function getVenueMeta(venueType?: VenueType | null): VenueOptionMeta {
  return (
    VENUE_OPTIONS.find((option) => option.id === venueType) ?? VENUE_OPTIONS[0]
  );
}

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

export function getEventStatusMeta(status?: EventStatus | null): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'LIVE':
      return { label: '🔴 En vivo', badgeClass: 'event-status-live' };
    case 'FINISHED':
      return { label: 'Finalizado', badgeClass: 'event-status-finished' };
    case 'CANCELLED':
      return { label: 'Cancelado', badgeClass: 'event-status-cancelled' };
    case 'UPCOMING':
    default:
      return { label: 'Próximo', badgeClass: 'event-status-upcoming' };
  }
}

export interface ClubProfile {
  id: string;
  clubName: string;
  shortName: string;
  stadiumName: string;
  city: string;
  sportType?: SportType;
  venueType?: VenueType;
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
  activeEvent?: VenueEvent;
  events?: VenueEvent[];
  presets: ClubProfile[];
  tickets: CatalogItem[];
  concessions: CatalogItem[];
  souvenirs: CatalogItem[];
}

export interface OrderItemSnapshot {
  catalogItemId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
  meta?: Record<string, string>;
}

export interface OrderDTO {
  id: string;
  idempotencyKey: string;
  clubId?: string | null;
  eventId?: string | null;
  eventName?: string | null;
  orderType: OrderType;
  customerName: string;
  items: OrderItemSnapshot[];
  totalAmount: number;
  status: OrderStatus;
  peyChargeId: string | null;
  codiPayload: string | null;
  redemptionToken: string | null;
  createdAt: string;
  paidAt: string | null;
  redeemedAt: string | null;
  expiresAt: string;
}

export interface OfflinePassRecord {
  orderId: string;
  eventName?: string | null;
  orderType: OrderType;
  customerName: string;
  items: OrderItemSnapshot[];
  totalAmount: number;
  status: OrderStatus;
  paidAt: string | null;
  redeemedAt: string | null;
  redemptionToken: string;
  savedAt: string;
}

export interface CreateOrderResult {
  order: OrderDTO;
  idempotencyKey: string;
  reusedExistingOrder: boolean;
  replayedFromRedis: boolean;
}

export interface SimulateWebhookResult {
  simulated: boolean;
  outcome: 'approved' | 'rejected' | 'expired';
  signatureHeader: string;
  signatureVerified: boolean;
  firstDelivery: {
    received: true;
    duplicate: boolean;
    providerEventId: string;
    order: OrderDTO | null;
  };
  duplicateDelivery?: {
    received: true;
    duplicate: boolean;
    providerEventId: string;
    order: OrderDTO | null;
  };
}

export interface RedeemResponse {
  redeemed: true;
  order: OrderDTO;
  verifiedClaims: {
    orderId: string;
    orderType: OrderType;
    itemsSummary: string;
    nonce: string;
  };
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
  orders: OrderDTO[];
}

export interface UpdateClubProfileInput {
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

export interface CreateClubProfileInput {
  clubName: string;
  shortName: string;
  stadiumName: string;
  city: string;
  sportType?: SportType;
  venueType?: VenueType;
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

export interface CreateCatalogItemInput {
  section: CatalogSection;
  name: string;
  description: string;
  price: number;
  category: string;
  badge?: string;
  stock?: number;
  pickupOrGate?: string;
}

export interface CreateVenueEventInput {
  clubId?: string;
  name: string;
  eventDate: string;
  status?: EventStatus;
  isFeatured?: boolean;
}

export interface UpdateVenueEventInput {
  clubId?: string;
  name?: string;
  eventDate?: string;
  status?: EventStatus;
  isFeatured?: boolean;
}

export function inferOrderSection(input: {
  orderType: OrderType;
  items: OrderItemSnapshot[];
}): CatalogSection {
  if (input.orderType === 'TICKET') return 'TICKET';
  const hasSouvenir = input.items.some(
    (item) =>
      item.meta?.section === 'SOUVENIR' || item.catalogItemId.startsWith('mer-')
  );
  return hasSouvenir ? 'SOUVENIR' : 'FOOD_DRINK';
}

export function getSectionLabel(section: CatalogSection): {
  icon: string;
  label: string;
  shortLabel: string;
} {
  if (section === 'TICKET') {
    return { icon: '🎟️', label: 'Entradas', shortLabel: 'ENTRADA' };
  }
  if (section === 'SOUVENIR') {
    return { icon: '🧣', label: 'Souvenirs', shortLabel: 'SOUVENIR' };
  }
  return { icon: '🍺', label: 'Alimentos y Bebidas', shortLabel: 'ALIMENTOS' };
}
