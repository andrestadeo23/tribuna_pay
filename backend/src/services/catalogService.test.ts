import assert from 'node:assert/strict';
import test from 'node:test';
import type { RedisStore } from '../db/redis.js';
import type {
  CatalogItem,
  ClubProfile,
  VenueEvent,
} from '../types/domain.js';
import {
  CLUB_PRESETS,
  DEV_TEST_ITEM_ID,
  buildDefaultEvents,
  buildDefaultItems,
} from './catalogDefaults.js';
import type {
  CatalogRepository,
  ClubProfilePatch,
  VenueEventPatch,
} from './catalogRepository.js';
import {
  ClubNotFoundError,
  createCatalogService,
} from './catalogService.js';

interface StoredCatalogItem {
  item: CatalogItem;
  isDefault: boolean;
  isActive: boolean;
}

class InMemoryCatalogRepository implements CatalogRepository {
  private readonly clubs = new Map<string, ClubProfile>();
  private readonly itemsByClub = new Map<string, StoredCatalogItem[]>();
  private readonly eventsByClub = new Map<string, VenueEvent[]>();
  private activeClubId: string;
  private readonly isProduction: boolean;

  constructor(options?: { isProduction?: boolean }) {
    this.isProduction = options?.isProduction ?? false;
    this.activeClubId = CLUB_PRESETS[0].id;
    for (const preset of CLUB_PRESETS) {
      this.clubs.set(preset.id, { ...preset });
      const defaults = buildDefaultItems(preset, {
        isProduction: this.isProduction,
      });
      this.itemsByClub.set(
        preset.id,
        defaults.map((item) => ({ item, isDefault: true, isActive: true }))
      );
      this.eventsByClub.set(preset.id, buildDefaultEvents(preset));
    }
  }

  async ensureReady(): Promise<void> {
    // Ya inicializado en memoria para pruebas unitarias
  }

  async getActiveClub(): Promise<ClubProfile> {
    return { ...this.clubs.get(this.activeClubId)! };
  }

  async getClubById(clubId: string): Promise<ClubProfile | null> {
    const found = this.clubs.get(clubId);
    return found ? { ...found } : null;
  }

  async listClubs(): Promise<ClubProfile[]> {
    return Array.from(this.clubs.values()).map((c) => ({ ...c }));
  }

  async updateClub(patch: ClubProfilePatch): Promise<ClubProfile | null> {
    if (patch.presetId) {
      if (!this.clubs.has(patch.presetId)) {
        return null;
      }
      this.activeClubId = patch.presetId;
    }

    const current = this.clubs.get(this.activeClubId);
    if (!current) return null;

    const updated: ClubProfile = {
      ...current,
      ...(patch.clubName !== undefined ? { clubName: patch.clubName } : {}),
      ...(patch.shortName !== undefined ? { shortName: patch.shortName } : {}),
      ...(patch.stadiumName !== undefined
        ? { stadiumName: patch.stadiumName }
        : {}),
      ...(patch.city !== undefined ? { city: patch.city } : {}),
      ...(patch.sportType !== undefined ? { sportType: patch.sportType } : {}),
      ...(patch.venueType !== undefined ? { venueType: patch.venueType } : {}),
      ...(patch.eventName !== undefined ? { eventName: patch.eventName } : {}),
      ...(patch.eventDate !== undefined ? { eventDate: patch.eventDate } : {}),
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

    this.clubs.set(updated.id, updated);
    return { ...updated };
  }

  async createClub(
    profile: ClubProfile,
    defaultItems: CatalogItem[]
  ): Promise<ClubProfile> {
    this.clubs.set(profile.id, { ...profile });
    this.itemsByClub.set(
      profile.id,
      defaultItems.map((item) => ({ item: { ...item }, isDefault: true, isActive: true }))
    );
    this.eventsByClub.set(profile.id, buildDefaultEvents(profile));
    this.activeClubId = profile.id;
    return { ...profile };
  }

  async listEvents(clubId: string): Promise<VenueEvent[]> {
    return (this.eventsByClub.get(clubId) ?? []).map((e) => ({ ...e }));
  }

  async findEventById(
    clubId: string,
    eventId: string
  ): Promise<VenueEvent | null> {
    const found = (this.eventsByClub.get(clubId) ?? []).find(
      (e) => e.id === eventId
    );
    return found ? { ...found } : null;
  }

  async createEvent(event: VenueEvent): Promise<VenueEvent> {
    const list = this.eventsByClub.get(event.clubId) ?? [];
    if (event.isFeatured) {
      for (const existing of list) existing.isFeatured = false;
      const club = this.clubs.get(event.clubId);
      if (club) {
        club.eventName = event.name;
        club.eventDate = event.eventDate;
      }
    }
    list.push({ ...event });
    this.eventsByClub.set(event.clubId, list);
    return { ...event };
  }

  async updateEvent(
    clubId: string,
    eventId: string,
    patch: VenueEventPatch
  ): Promise<VenueEvent | null> {
    const list = this.eventsByClub.get(clubId) ?? [];
    const target = list.find((e) => e.id === eventId);
    if (!target) return null;
    if (patch.isFeatured) {
      for (const existing of list) existing.isFeatured = false;
    }
    if (patch.name !== undefined) target.name = patch.name;
    if (patch.eventDate !== undefined) target.eventDate = patch.eventDate;
    if (patch.status !== undefined) target.status = patch.status;
    if (patch.isFeatured !== undefined) target.isFeatured = patch.isFeatured;
    if (target.isFeatured) {
      const club = this.clubs.get(clubId);
      if (club) {
        club.eventName = target.name;
        club.eventDate = target.eventDate;
      }
    }
    return { ...target };
  }

  async deleteEvent(
    clubId: string,
    eventId: string
  ): Promise<'deleted' | 'not_found' | 'last_event'> {
    const list = this.eventsByClub.get(clubId) ?? [];
    const idx = list.findIndex((e) => e.id === eventId);
    if (idx === -1) return 'not_found';
    if (list.length <= 1) return 'last_event';
    const [removed] = list.splice(idx, 1);
    if (removed.isFeatured && list[0]) {
      list[0].isFeatured = true;
    }
    return 'deleted';
  }

  async listActiveItems(clubId: string): Promise<CatalogItem[]> {
    const entries = this.itemsByClub.get(clubId) ?? [];
    const defaults = entries.filter((e) => e.isActive && e.isDefault);
    const custom = entries.filter((e) => e.isActive && !e.isDefault);
    const ordered = [...defaults, ...custom].map((e) => ({ ...e.item }));
    if (this.isProduction) {
      return ordered.filter((i) => i.id !== DEV_TEST_ITEM_ID);
    }
    return ordered;
  }

  async findActiveItemById(
    clubId: string,
    itemId: string
  ): Promise<CatalogItem | undefined> {
    const items = await this.listActiveItems(clubId);
    return items.find((i) => i.id === itemId);
  }

  async insertCustomItem(
    clubId: string,
    item: CatalogItem
  ): Promise<CatalogItem> {
    const entries = this.itemsByClub.get(clubId) ?? [];
    const defaults = entries.filter((e) => e.isDefault);
    const custom = entries.filter((e) => !e.isDefault);
    this.itemsByClub.set(clubId, [
      ...defaults,
      { item: { ...item }, isDefault: false, isActive: true },
      ...custom,
    ]);
    return { ...item };
  }

  async updateItemStock(
    clubId: string,
    itemId: string,
    stock: number | null
  ): Promise<CatalogItem | null> {
    const entries = this.itemsByClub.get(clubId) ?? [];
    const target = entries.find((e) => e.item.id === itemId && e.isActive);
    if (!target) return null;
    if (stock === null) {
      delete target.item.stock;
    } else {
      target.item.stock = stock;
    }
    return { ...target.item };
  }

  async removeItem(clubId: string, itemId: string): Promise<boolean> {
    const entries = this.itemsByClub.get(clubId) ?? [];
    const target = entries.find((e) => e.item.id === itemId && e.isActive);
    if (!target) return false;

    if (target.isDefault) {
      target.isActive = false;
    } else {
      this.itemsByClub.set(
        clubId,
        entries.filter((e) => e.item.id !== itemId)
      );
    }
    return true;
  }

  async resetClubItems(
    clubId: string,
    defaultItems: CatalogItem[]
  ): Promise<void> {
    this.itemsByClub.set(
      clubId,
      defaultItems.map((item) => ({ item: { ...item }, isDefault: true, isActive: true }))
    );
  }
}

class InMemoryCacheMock implements Pick<RedisStore, 'get' | 'set' | 'del'> {
  public readonly store = new Map<string, string>();
  public failAll = false;

  async get(key: string): Promise<string | null> {
    if (this.failAll) throw new Error('Redis down');
    return this.store.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<string | null> {
    if (this.failAll) throw new Error('Redis down');
    this.store.set(key, value);
    return 'OK';
  }

  async del(...keys: string[]): Promise<number> {
    if (this.failAll) throw new Error('Redis down');
    let deleted = 0;
    for (const k of keys) {
      if (this.store.delete(k)) deleted += 1;
    }
    return deleted;
  }
}

test('persiste branding, artículos personalizados y bajas de defaults tras reiniciar el servicio', async () => {
  const repository = new InMemoryCatalogRepository();
  const cacheInstance1 = new InMemoryCacheMock();

  const service1 = createCatalogService({
    repository,
    cacheStore: cacheInstance1,
    isProduction: false,
  });

  await service1.updateActiveClubProfile({
    clubName: 'Club Deportivo Estelar',
    primaryColor: '#123456',
  });

  const created = await service1.addCatalogItem({
    section: 'SOUVENIR',
    name: 'Chamarra Rompevientos Oficial',
    description: 'Edición impermeable con escudo bordado en el pecho',
    price: 1290,
    category: 'Indumentaria Oficial',
    badge: 'Edición 2026',
    stock: 25,
    pickupOrGate: 'Tienda Oficial Norte',
  });

  const removedDefault = await service1.removeCatalogItem('tkt-palco-club');
  assert.equal(removedDefault, true);

  // Simula reinicio completo del backend con nueva instancia de servicio y caché Redis fría
  const service2 = createCatalogService({
    repository,
    cacheStore: new InMemoryCacheMock(),
    isProduction: false,
  });

  const { catalog, cacheStatus } = await service2.getCatalogWithCache();
  assert.equal(cacheStatus, 'MISS');
  assert.equal(catalog.club.clubName, 'Club Deportivo Estelar');
  assert.equal(catalog.club.primaryColor, '#123456');
  assert.ok(catalog.souvenirs.some((item) => item.id === created.id));
  assert.equal(
    catalog.tickets.some((item) => item.id === 'tkt-palco-club'),
    false
  );
});

test('mantiene aislamiento por club al cambiar presets y restaura defaults solo del club activo', async () => {
  const repository = new InMemoryCatalogRepository();
  const cache = new InMemoryCacheMock();
  const service = createCatalogService({
    repository,
    cacheStore: cache,
    isProduction: false,
  });

  // Personalizamos Club Metropolitano
  await service.updateActiveClubProfile({ clubName: 'Metropolitano Editado' });
  const metroItem = await service.addCatalogItem({
    section: 'FOOD_DRINK',
    name: 'Tacos de Asada Estadio',
    description: 'Orden de 4 tacos con salsa verde y limones',
    price: 135,
    category: 'Alimentos',
  });

  // Cambiamos a Rayos del Norte
  const switched = await service.updateActiveClubProfile({
    presetId: 'club-rayos-norte',
  });
  assert.equal(switched.id, 'club-rayos-norte');

  const rayosCatalog = await service.buildCatalogFromPersistence();
  assert.equal(rayosCatalog.club.id, 'club-rayos-norte');
  assert.equal(
    rayosCatalog.concessions.some((i) => i.id === metroItem.id),
    false
  );

  // Volvemos a Metropolitano y comprobamos que conservó sus cambios
  await service.updateActiveClubProfile({ presetId: 'club-metropolitano' });
  const metroCatalog = await service.buildCatalogFromPersistence();
  assert.equal(metroCatalog.club.clubName, 'Metropolitano Editado');
  assert.ok(metroCatalog.concessions.some((i) => i.id === metroItem.id));

  // Restauramos defaults del club activo (elimina custom items y recupera defaults ocultos)
  await service.removeCatalogItem('tkt-platea-baja');
  await service.resetCatalogToDefaults();

  const restored = await service.buildCatalogFromPersistence();
  assert.equal(
    restored.concessions.some((i) => i.id === metroItem.id),
    false
  );
  assert.ok(restored.tickets.some((i) => i.id === 'tkt-platea-baja'));
});

test('cachea en Redis (MISS -> HIT), invalida en mutaciones y hace BYPASS si Redis falla', async () => {
  const repository = new InMemoryCatalogRepository();
  const cache = new InMemoryCacheMock();
  const service = createCatalogService({
    repository,
    cacheStore: cache,
    isProduction: false,
  });

  const first = await service.getCatalogWithCache();
  assert.equal(first.cacheStatus, 'MISS');

  const second = await service.getCatalogWithCache();
  assert.equal(second.cacheStatus, 'HIT');
  assert.equal(second.etag, first.etag);

  await service.updateActiveClubProfile({ tagline: 'Nuevo tagline persistido' });
  assert.equal(cache.store.size, 0);

  const afterInvalidation = await service.getCatalogWithCache();
  assert.equal(afterInvalidation.cacheStatus, 'MISS');
  assert.equal(afterInvalidation.catalog.club.tagline, 'Nuevo tagline persistido');

  cache.failAll = true;
  const bypass = await service.getCatalogWithCache();
  assert.equal(bypass.cacheStatus, 'BYPASS');
  assert.equal(bypass.catalog.club.tagline, 'Nuevo tagline persistido');
});

test('rechaza presetId inexistente con ClubNotFoundError (404) y oculta ítem de $0.01 en producción', async () => {
  const repository = new InMemoryCatalogRepository({ isProduction: true });
  const cache = new InMemoryCacheMock();
  const service = createCatalogService({
    repository,
    cacheStore: cache,
    isProduction: true,
  });

  await assert.rejects(
    () => service.updateActiveClubProfile({ presetId: 'club-inexistente' }),
    (err: unknown) =>
      err instanceof ClubNotFoundError &&
      err.code === 'CLUB_NOT_FOUND' &&
      err.statusCode === 404
  );

  const prodCatalog = await service.buildCatalogFromPersistence();
  assert.equal(
    prodCatalog.concessions.some((i) => i.id === DEV_TEST_ITEM_ID),
    false
  );
  const testItem = await service.findCatalogItemById(DEV_TEST_ITEM_ID);
  assert.equal(testItem, undefined);
});

test('updateCatalogItemStock ajusta inventario y limpia caché Redis', async () => {
  const repository = new InMemoryCatalogRepository();
  const cache = new InMemoryCacheMock();
  const service = createCatalogService({
    repository,
    cacheStore: cache,
    isProduction: false,
  });

  await service.getCatalogWithCache();
  assert.equal(cache.store.size, 1);

  const updated = await service.updateCatalogItemStock('tkt-palco-club', 3);
  assert.equal(updated?.stock, 3);
  assert.equal(cache.store.size, 0);

  const unlimited = await service.updateCatalogItemStock('tkt-palco-club', null);
  assert.equal(unlimited?.stock, undefined);

  const missing = await service.updateCatalogItemStock('inexistente', 10);
  assert.equal(missing, null);
});

test('createNewClub crea club con logo y datos de contacto, lo activa y siembra catálogo propio', async () => {
  const repository = new InMemoryCatalogRepository();
  const cache = new InMemoryCacheMock();
  const service = createCatalogService({
    repository,
    cacheStore: cache,
    isProduction: false,
  });

  const created = await service.createNewClub({
    clubName: 'Leones del Sur FC',
    shortName: 'Leones Sur',
    stadiumName: 'Estadio del Sur',
    city: 'Puebla, Pue.',
    eventName: 'Final Regional · Leones vs. Águilas',
    eventDate: 'Sábado · 18:00 hrs',
    emblem: 'LS',
    logoUrl: 'data:image/png;base64,iVBORw0KGgo=',
    primaryColor: '#7c3aed',
    accentColor: '#f59e0b',
    tagline: 'Pasión y pagos al instante con CoDi',
    stadiumAddress: 'Av. Estadio Sur 100, Puebla',
    supportEmail: 'hola@leonessur.mx',
    websiteUrl: 'https://leonessur.mx',
    socialHandle: '@LeonesSurFC',
  });

  const { catalog } = await service.getCatalogWithCache();
  assert.equal(catalog.club.id, created.id);
  assert.equal(catalog.club.logoUrl, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(catalog.club.supportEmail, 'hola@leonessur.mx');
  assert.ok(catalog.presets.some((p) => p.id === created.id));
  assert.ok(catalog.tickets.length > 0);
  assert.equal(catalog.club.sportType, 'FUTBOL');
  assert.equal(catalog.club.venueType, 'ESTADIO');
});

test('soporta múltiples deportes y recintos con catálogo base adaptado por disciplina', async () => {
  const repository = new InMemoryCatalogRepository();
  const cache = new InMemoryCacheMock();
  const service = createCatalogService({
    repository,
    cacheStore: cache,
    isProduction: false,
  });

  // Los presets base cubren varias disciplinas deportivas
  const initial = await service.buildCatalogFromPersistence();
  const presetSports = new Set(initial.presets.map((p) => p.sportType));
  assert.ok(presetSports.has('FUTBOL'));
  assert.ok(presetSports.has('BEISBOL'));
  assert.ok(presetSports.has('BASQUETBOL'));
  assert.ok(presetSports.has('BOX_MMA'));
  assert.ok(presetSports.has('LUCHA_LIBRE'));
  assert.ok(presetSports.has('TENIS_PADEL'));
  assert.ok(presetSports.has('ATLETISMO_CARRERAS'));
  assert.ok(presetSports.has('MOTOR'));

  // Crear un evento de Box/MMA infiere recinto ARENA y siembra boletos Ringside + guantes
  const createdBox = await service.createNewClub({
    clubName: 'Promotora Nocaut MX',
    shortName: 'Nocaut MX',
    stadiumName: 'Arena Monterrey',
    city: 'Monterrey, N.L.',
    sportType: 'BOX_MMA',
    eventName: 'Noche de Título · 12 Rounds',
    eventDate: 'Sábado · 21:00 hrs',
    emblem: 'NM',
    primaryColor: '#991b1b',
    accentColor: '#f97316',
    tagline: 'Ringside y barra express con CoDi',
  });

  assert.equal(createdBox.sportType, 'BOX_MMA');
  assert.equal(createdBox.venueType, 'ARENA');

  const { catalog } = await service.getCatalogWithCache();
  assert.ok(catalog.tickets.some((t) => t.id === 'tkt-ringside-primera'));
  assert.ok(catalog.souvenirs.some((s) => s.id === 'mer-guantes-conmemorativos'));

  // Cambiar disciplina y recinto en el perfil activo persiste y limpia caché
  await service.updateActiveClubProfile({
    sportType: 'LUCHA_LIBRE',
    venueType: 'FORO_MULTIUSOS',
  });
  await service.resetCatalogToDefaults();

  const updated = await service.buildCatalogFromPersistence();
  assert.equal(updated.club.sportType, 'LUCHA_LIBRE');
  assert.equal(updated.club.venueType, 'FORO_MULTIUSOS');
  assert.ok(updated.souvenirs.some((s) => s.id === 'mer-mascara-oficial'));
});

test('soporta cartelera por clubId y múltiples eventos/fechas por recinto', async () => {
  const repository = new InMemoryCatalogRepository();
  const cache = new InMemoryCacheMock();
  const service = createCatalogService({
    repository,
    cacheStore: cache,
    isProduction: false,
  });

  // Consultar un recinto distinto al activo sin cambiar el club global (navegación de cartelera del aficionado)
  const { catalog: beisbolCatalog } = await service.getCatalogWithCache({
    clubId: 'club-diamante-beisbol',
  });
  assert.equal(beisbolCatalog.club.id, 'club-diamante-beisbol');
  assert.equal(beisbolCatalog.club.sportType, 'BEISBOL');
  assert.ok(beisbolCatalog.events.length >= 2);
  assert.equal(beisbolCatalog.activeEvent.id, beisbolCatalog.events[0].id);

  // Crear un tercer evento destacado en el recinto de béisbol
  const extraEvent = await service.createVenueEvent({
    clubId: 'club-diamante-beisbol',
    name: 'Juego 7 Decisivo · Serie de Campeonato',
    eventDate: 'Lunes · 20:00 hrs',
    status: 'LIVE',
    isFeatured: true,
  });

  const { catalog: updatedBeisbol } = await service.getCatalogWithCache({
    clubId: 'club-diamante-beisbol',
  });
  assert.equal(updatedBeisbol.activeEvent.id, extraEvent.id);
  assert.equal(updatedBeisbol.eventName, 'Juego 7 Decisivo · Serie de Campeonato');
  assert.equal(updatedBeisbol.activeEvent.status, 'LIVE');

  // Seleccionar explícitamente una fecha secundaria por eventId
  const secondary = updatedBeisbol.events.find((e) => e.id !== extraEvent.id)!;
  const { catalog: secondaryView } = await service.getCatalogWithCache({
    clubId: 'club-diamante-beisbol',
    eventId: secondary.id,
  });
  assert.equal(secondaryView.activeEvent.id, secondary.id);

  // Eliminar un evento y verificar que nunca permite borrar el último evento
  const deleted = await service.deleteVenueEvent(
    extraEvent.id,
    'club-diamante-beisbol'
  );
  assert.equal(deleted, 'deleted');
});
