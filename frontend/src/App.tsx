import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { AuthGate } from './components/AuthGate';
import { CatalogView } from './components/CatalogView';
import { ClubAdminView } from './components/ClubAdminView';
import { ClubLogo } from './components/ClubLogo';
import { EventDirectoryBar } from './components/EventDirectoryBar';
import { OfflinePassesView } from './components/OfflinePassesView';
import { PaymentModal } from './components/PaymentModal';
import { StaffScannerView } from './components/StaffScannerView';
import { useI18n } from './i18n';
import {
  ApiClientError,
  createOrderWithIdempotency,
  fetchCatalogCacheFirst,
  fetchCurrentSession,
  updateClubProfile,
} from './services/apiClient';
import { clearAuthSession, loadAuthSession } from './services/authStorage';
import {
  generateIdempotencyKey,
  loadOfflinePasses,
  markOfflinePassRedeemed,
  saveOfflinePassFromOrder,
} from './services/offlineStorage';
import {
  getEventStatusMeta,
  getSportMeta,
  type AuthSession,
  type CatalogResponse,
  type ClubProfile,
  type OfflinePassRecord,
  type OrderDTO,
  type OrderType,
} from './types/api';

type AppMode = 'storefront' | 'admin' | 'staff';
type StorefrontTab = 'tickets' | 'concessions' | 'souvenirs' | 'passes';
type ThemeMode = 'dark' | 'light';

const THEME_STORAGE_KEY = 'tribunapay:theme:v1';

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: light)').matches
    ) {
      return 'light';
    }
  } catch {
    // Ignore storage errors
  }
  return 'dark';
}

interface LastCheckoutRequest {
  idempotencyKey: string;
  clubId?: string;
  eventId?: string;
  orderType: OrderType;
  customerName: string;
  items: Array<{ catalogItemId: string; quantity: number }>;
}

function readInitialUrlSelection(): { clubId?: string; eventId?: string } {
  try {
    const params = new URLSearchParams(window.location.search);
    const clubId = params.get('venue')?.trim() || undefined;
    const eventId = params.get('event')?.trim() || undefined;
    return { clubId, eventId };
  } catch {
    return {};
  }
}

function syncUrlSelection(clubId?: string, eventId?: string): void {
  try {
    const url = new URL(window.location.href);
    if (clubId) url.searchParams.set('venue', clubId);
    else url.searchParams.delete('venue');
    if (eventId) url.searchParams.set('event', eventId);
    else url.searchParams.delete('event');
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore history errors
  }
}

const FALLBACK_CLUB: ClubProfile = {
  id: 'club-metropolitano',
  clubName: 'Club Atlético Metropolitano',
  shortName: 'Metropolitano',
  stadiumName: 'Estadio Metropolitano',
  city: 'Ciudad de México',
  sportType: 'FUTBOL',
  venueType: 'ESTADIO',
  eventName: 'Taquilla Oficial, Barra Express y Tienda del Recinto',
  eventDate: 'Día de evento',
  emblem: 'TP',
  primaryColor: '#0f766e',
  accentColor: '#10b981',
  tagline: 'Plataforma de ventas en recintos deportivos con CoDi vía Pey (0% comisión)',
};

export function App() {
  const { locale, toggleLocale, tx, sportLabel, venueLabel, eventStatusLabel } =
    useI18n();
  const [appMode, setAppMode] = useState<AppMode>('storefront');
  const [storeTab, setStoreTab] = useState<StorefrontTab>('tickets');
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [catalogSource, setCatalogSource] = useState<string>('cargando...');
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [switchingClub, setSwitchingClub] = useState(false);
  const [selectedClubId, setSelectedClubId] = useState<string | undefined>(
    () => readInitialUrlSelection().clubId
  );
  const [selectedEventId, setSelectedEventId] = useState<string | undefined>(
    () => readInitialUrlSelection().eventId
  );

  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generateIdempotencyKey()
  );
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const [activeOrder, setActiveOrder] = useState<OrderDTO | null>(null);
  const [replayedFromRedis, setReplayedFromRedis] = useState(false);
  const [lastCheckoutReq, setLastCheckoutReq] =
    useState<LastCheckoutRequest | null>(null);

  const [passes, setPasses] = useState<OfflinePassRecord[]>(() =>
    loadOfflinePasses()
  );
  const [scannerToken, setScannerToken] = useState('');
  const [authSession, setAuthSession] = useState<AuthSession | null>(() =>
    loadAuthSession()
  );
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'light' ? '#f1f5f9' : '#080e1a');
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const isAdminAuthenticated = authSession?.user.role === 'ADMIN';
  const isStaffAuthenticated =
    authSession?.user.role === 'STAFF' || authSession?.user.role === 'ADMIN';

  const handleLogout = useCallback(() => {
    clearAuthSession();
    setAuthSession(null);
  }, []);

  useEffect(() => {
    const onExpired = () => {
      clearAuthSession();
      setAuthSession(null);
    };
    window.addEventListener('tribunapay:auth-expired', onExpired);
    return () => {
      window.removeEventListener('tribunapay:auth-expired', onExpired);
    };
  }, []);

  useEffect(() => {
    if (!authSession || !isOnline) return;
    void fetchCurrentSession().catch(() => {
      // Si el token expiró o fue rechazado, apiClient emite tribunapay:auth-expired
    });
  }, [authSession?.token, isOnline]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const loadCatalog = useCallback(
    async (
      forceNetwork = false,
      overrideTarget?: { clubId?: string; eventId?: string }
    ) => {
      setCatalogError(null);
      const targetClubId = overrideTarget ? overrideTarget.clubId : selectedClubId;
      const targetEventId = overrideTarget ? overrideTarget.eventId : selectedEventId;
      try {
        const result = await fetchCatalogCacheFirst({
          forceNetwork,
          clubId: targetClubId,
          eventId: targetEventId,
        });
        setCatalog(result.catalog);
        const sourceLabel =
          result.source === 'offline-cache'
            ? 'Caché Local (Offline)'
            : result.source === 'etag-cache'
              ? `ETag 304 · Redis (${result.redisCacheHeader ?? 'HIT'})`
              : `API · Redis (${result.redisCacheHeader ?? 'LIVE'})`;
        setCatalogSource(sourceLabel);
      } catch (error) {
        setCatalogError(
          error instanceof Error
            ? error.message
            : 'No se pudo cargar el catálogo. Verifica que el backend esté activo.'
        );
        setCatalogSource('sin conexión');
      }
    },
    [selectedClubId, selectedEventId]
  );

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const activeClub = catalog?.club ?? FALLBACK_CLUB;

  const handleBrowseVenue = async (clubId: string, eventId?: string) => {
    if (!clubId) return;
    setSwitchingClub(true);
    setSelectedClubId(clubId);
    setSelectedEventId(eventId);
    syncUrlSelection(clubId, eventId);
    try {
      await loadCatalog(true, { clubId, eventId });
      setIdempotencyKey(generateIdempotencyKey());
    } finally {
      setSwitchingClub(false);
    }
  };

  const handleQuickClubSwitch = async (presetId: string) => {
    if (!presetId) return;
    setSwitchingClub(true);
    try {
      const updated = await updateClubProfile({ presetId });
      setSelectedClubId(undefined);
      setSelectedEventId(undefined);
      syncUrlSelection(undefined, undefined);
      setCatalog(updated);
      setCatalogSource('Actualizado (Recinto)');
      setIdempotencyKey(generateIdempotencyKey());
    } catch {
      // Si está offline, conservamos catálogo actual
    } finally {
      setSwitchingClub(false);
    }
  };

  const handleCheckout = async (
    orderType: OrderType,
    payload: {
      customerName: string;
      items: Array<{ catalogItemId: string; quantity: number }>;
    }
  ) => {
    setSubmitting(true);
    setCheckoutError(null);

    const requestData: LastCheckoutRequest = {
      idempotencyKey,
      clubId: catalog?.club.id,
      eventId: catalog?.activeEvent?.id ?? catalog?.eventId,
      orderType,
      customerName: payload.customerName,
      items: payload.items,
    };
    setLastCheckoutReq(requestData);

    try {
      const res = await createOrderWithIdempotency(requestData);
      setActiveOrder(res.order);
      setReplayedFromRedis(res.replayedFromRedis);
      if (res.order.status === 'PAID' && res.order.redemptionToken) {
        setPasses(saveOfflinePassFromOrder(res.order));
      }
    } catch (error) {
      if (error instanceof ApiClientError) {
        setCheckoutError(`[${error.code}] ${error.message}`);
        if (error.code === 'INSUFFICIENT_STOCK') {
          void loadCatalog(true);
        }
      } else {
        setCheckoutError(
          'No se pudo crear la orden. La Idempotency-Key se conservó para reintentar sin duplicar cobros.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetrySameKey = async () => {
    if (!lastCheckoutReq) return;
    const res = await createOrderWithIdempotency(lastCheckoutReq);
    setActiveOrder(res.order);
    setReplayedFromRedis(res.replayedFromRedis);
  };

  const handleOrderUpdated = useCallback(
    (updated: OrderDTO) => {
      setActiveOrder(updated);
      if (updated.status === 'PAID' && updated.redemptionToken) {
        setPasses(saveOfflinePassFromOrder(updated));
        void loadCatalog(true);
      }
    },
    [loadCatalog]
  );

  const handleCloseModal = () => {
    if (activeOrder && activeOrder.status !== 'PENDING_PAYMENT') {
      setIdempotencyKey(generateIdempotencyKey());
    }
    setActiveOrder(null);
    setReplayedFromRedis(false);
  };

  const themeVars = {
    '--club-primary': activeClub.primaryColor,
    '--club-accent': activeClub.accentColor,
  } as CSSProperties;

  return (
    <div className="app-shell" style={themeVars}>
      <div className="app-container">
        <header className="workspace-bar">
          <div className="platform-brand">
            <ClubLogo
              logoUrl={activeClub.logoUrl}
              emblem={activeClub.emblem}
              clubName={activeClub.clubName}
              size="md"
            />
            <div>
              <div className="platform-title-row">
                <span className="platform-name">TribunaPay</span>
                <span className="platform-chip">
                  {tx('Eventos Deportivos', 'Sports Events')}
                </span>
              </div>
              {isAdminAuthenticated && catalog && catalog.presets.length > 0 ? (
                <select
                  className="club-switcher-select"
                  aria-label="Cambiar organización o recinto activo"
                  value={
                    catalog.presets.some((p) => p.id === activeClub.id)
                      ? activeClub.id
                      : catalog.presets[0].id
                  }
                  disabled={switchingClub || !isOnline}
                  onChange={(e) => void handleQuickClubSwitch(e.target.value)}
                >
                  {catalog.presets.map((preset) => {
                    const presetSport = getSportMeta(preset.sportType);
                    return (
                      <option key={preset.id} value={preset.id}>
                        {presetSport.icon} {preset.clubName} · {preset.stadiumName}
                      </option>
                    );
                  })}
                </select>
              ) : (
                <div className="muted" style={{ fontSize: '0.8rem' }}>
                  {getSportMeta(activeClub.sportType).icon} {activeClub.clubName} ·{' '}
                  {activeClub.stadiumName}
                </div>
              )}
            </div>
          </div>

          <nav className="mode-switcher" aria-label={tx('Modo de la plataforma', 'Platform mode')}>
            <button
              type="button"
              className={`mode-btn ${appMode === 'storefront' ? 'active' : ''}`}
              onClick={() => setAppMode('storefront')}
            >
              🏟️ {tx('Tienda Aficionado', 'Fan Store')}
            </button>
            <button
              type="button"
              className={`mode-btn ${appMode === 'admin' ? 'active' : ''}`}
              onClick={() => setAppMode('admin')}
            >
              ⚙️ {tx('Panel Organizador', 'Organizer Panel')}
            </button>
            <button
              type="button"
              className={`mode-btn ${appMode === 'staff' ? 'active' : ''}`}
              onClick={() => setAppMode('staff')}
            >
              🛡️ {tx('Escáner Staff', 'Staff Scanner')}
            </button>
          </nav>

          <div className="topbar-meta">
            <button
              type="button"
              className="theme-toggle-btn"
              onClick={toggleLocale}
              aria-label={tx('Switch language to English', 'Cambiar idioma a Español')}
              title={tx('Cambiar a Inglés (EN)', 'Switch to Spanish (ES)')}
            >
              🌐 {locale === 'es' ? 'EN' : 'ES'}
            </button>
            <button
              type="button"
              className="theme-toggle-btn"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark'
                  ? tx('Cambiar a modo Día', 'Switch to Day mode')
                  : tx('Cambiar a modo Noche', 'Switch to Night mode')
              }
              title={
                theme === 'dark'
                  ? tx(
                      'Cambiar a modo Día (ideal para eventos bajo el sol)',
                      'Switch to Day mode (ideal for daytime outdoor events)'
                    )
                  : tx(
                      'Cambiar a modo Noche (ideal para eventos nocturnos)',
                      'Switch to Night mode (ideal for night events)'
                    )
              }
            >
              {theme === 'dark'
                ? `☀️ ${tx('Día', 'Day')}`
                : `🌙 ${tx('Noche', 'Night')}`}
            </button>
            {authSession ? (
              <div className="session-pill" title={`${tx('Operador', 'Operator')}: ${authSession.user.name}`}>
                <span>
                  {authSession.user.role === 'ADMIN' ? '👑 Admin' : '🛡️ Staff'}
                </span>
                <button
                  type="button"
                  className="session-logout-btn"
                  onClick={handleLogout}
                >
                  {tx('Salir', 'Sign out')}
                </button>
              </div>
            ) : null}
            <span className="cache-pill" title={tx('Origen del catálogo Cache-First', 'Cache-First catalog source')}>
              ⚡ {catalogSource}
            </span>
            <span className={`connectivity-pill ${isOnline ? 'online' : 'offline'}`}>
              {isOnline ? '🟢 Online' : '✈️ Offline'}
            </span>
          </div>
        </header>

        <main className="main-content">
          {checkoutError ? (
            <div className="alert-error" style={{ marginBottom: '1rem' }}>
              <strong>Error en checkout:</strong> {checkoutError}
            </div>
          ) : null}

          {appMode === 'storefront' && (
            <>
              {catalog && catalog.presets.length > 1 ? (
                <EventDirectoryBar
                  presets={catalog.presets}
                  activeClubId={activeClub.id}
                  switching={switchingClub}
                  isOnline={isOnline}
                  onSelectVenue={(clubId) => void handleBrowseVenue(clubId)}
                />
              ) : null}

              <section className="stadium-hero" aria-label="Información del evento y recinto deportivo">
                <div className="hero-top">
                  <div className="hero-identity">
                    <ClubLogo
                      logoUrl={activeClub.logoUrl}
                      emblem={activeClub.emblem}
                      clubName={activeClub.clubName}
                      size="lg"
                    />
                    <div>
                      <p className="hero-kicker">
                        {getSportMeta(activeClub.sportType).icon}{' '}
                        {sportLabel(activeClub.sportType)} ·{' '}
                        {venueLabel(activeClub.venueType)} · {activeClub.stadiumName} ·{' '}
                        {activeClub.city}
                      </p>
                      <h1>{activeClub.clubName}</h1>
                      <p className="hero-event">
                        {activeClub.eventName} · {activeClub.eventDate}
                      </p>
                      <p className="hero-tagline">{activeClub.tagline}</p>
                      {(activeClub.stadiumAddress ||
                        activeClub.socialHandle ||
                        activeClub.supportEmail) ? (
                        <div className="hero-contact-row">
                          {activeClub.stadiumAddress ? (
                            <span>📍 {activeClub.stadiumAddress}</span>
                          ) : null}
                          {activeClub.socialHandle ? (
                            <span>📣 {activeClub.socialHandle}</span>
                          ) : null}
                          {activeClub.supportEmail ? (
                            <span>✉️ {activeClub.supportEmail}</span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="hero-pills">
                  <span className="hero-pill">
                    ⚡ {tx('0% comisión con CoDi vía Pey', '0% fee with CoDi via Pey')}
                  </span>
                  <span className="hero-pill">
                    🎟️ {tx('Entradas · 🍺 Barra · 🧣 Souvenirs', 'Tickets · 🍺 Concessions · 🧣 Merch')}
                  </span>
                  <span className="hero-pill">
                    ✈️ {tx('Pases QR listos sin internet', 'Offline-ready QR passes')}
                  </span>
                </div>

                {catalog?.events && catalog.events.length > 1 ? (
                  <div className="hero-events-strip" aria-label={tx('Fechas y eventos de este recinto', 'Dates and events at this venue')}>
                    <span className="hero-events-label">
                      📅 {tx('Fechas en este recinto:', 'Dates at this venue:')}
                    </span>
                    <div className="hero-events-list">
                      {catalog.events.map((evt) => {
                        const isSelected =
                          evt.id === (catalog.activeEvent?.id ?? catalog.eventId);
                        const statusMeta = getEventStatusMeta(evt.status);
                        return (
                          <button
                            key={evt.id}
                            type="button"
                            disabled={switchingClub || (!isOnline && !isSelected)}
                            className={`hero-event-chip ${isSelected ? 'active' : ''}`}
                            onClick={() => void handleBrowseVenue(activeClub.id, evt.id)}
                          >
                            <span className="hero-event-chip-name">{evt.name}</span>
                            <span className="hero-event-chip-meta">
                              {evt.eventDate} ·{' '}
                              <span className={statusMeta.badgeClass}>
                                {eventStatusLabel(evt.status)}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </section>

              <nav
                className="tabs storefront-tabs"
                aria-label={tx('Canales de venta del recinto', 'Venue sales channels')}
              >
                <button
                  type="button"
                  className={`tab ${storeTab === 'tickets' ? 'active' : ''}`}
                  onClick={() => setStoreTab('tickets')}
                >
                  🎟️ {tx('Entradas', 'Tickets')}
                  {catalog ? (
                    <span className="tab-count">{catalog.tickets.length}</span>
                  ) : null}
                </button>
                <button
                  type="button"
                  className={`tab ${storeTab === 'concessions' ? 'active' : ''}`}
                  onClick={() => setStoreTab('concessions')}
                >
                  🍺 {tx('Alimentos y Bebidas', 'Food & Drinks')}
                  {catalog ? (
                    <span className="tab-count">{catalog.concessions.length}</span>
                  ) : null}
                </button>
                <button
                  type="button"
                  className={`tab ${storeTab === 'souvenirs' ? 'active' : ''}`}
                  onClick={() => setStoreTab('souvenirs')}
                >
                  🧣 {tx('Souvenirs', 'Merch')}
                  {catalog ? (
                    <span className="tab-count">{catalog.souvenirs.length}</span>
                  ) : null}
                </button>
                <button
                  type="button"
                  className={`tab ${storeTab === 'passes' ? 'active' : ''}`}
                  onClick={() => setStoreTab('passes')}
                >
                  📱 {tx('Mis Pases', 'My Passes')}
                  <span className="tab-count">{passes.length}</span>
                </button>
              </nav>

              {(storeTab === 'tickets' ||
                storeTab === 'concessions' ||
                storeTab === 'souvenirs') && (
                <>
                  {catalogError && !catalog ? (
                    <div className="empty-state">
                      <p>{catalogError}</p>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => void loadCatalog(true)}
                      >
                        {tx('Reintentar carga de catálogo', 'Retry loading catalog')}
                      </button>
                    </div>
                  ) : catalog ? (
                    <CatalogView
                      section={
                        storeTab === 'tickets'
                          ? 'TICKET'
                          : storeTab === 'souvenirs'
                            ? 'SOUVENIR'
                            : 'FOOD_DRINK'
                      }
                      club={activeClub}
                      items={
                        storeTab === 'tickets'
                          ? catalog.tickets
                          : storeTab === 'souvenirs'
                            ? catalog.souvenirs
                            : catalog.concessions
                      }
                      activeIdempotencyKey={idempotencyKey}
                      submitting={submitting}
                      onRotateIdempotencyKey={() =>
                        setIdempotencyKey(generateIdempotencyKey())
                      }
                      onCheckout={(payload) =>
                        void handleCheckout(
                          storeTab === 'tickets' ? 'TICKET' : 'CONCESSION',
                          payload
                        )
                      }
                    />
                  ) : (
                    <div className="empty-state">
                      {tx('Cargando tienda del recinto...', 'Loading venue store...')}
                    </div>
                  )}
                </>
              )}

              {storeTab === 'passes' && (
                <OfflinePassesView
                  club={activeClub}
                  passes={passes}
                  isOnline={isOnline}
                  onSendToScanner={(token) => {
                    setScannerToken(token);
                    setAppMode('staff');
                  }}
                />
              )}
            </>
          )}

          {appMode === 'admin' && (
            <>
              {!isAdminAuthenticated ? (
                <AuthGate
                  requiredRole="ADMIN"
                  currentSession={authSession}
                  club={activeClub}
                  onAuthenticated={(session) => setAuthSession(session)}
                  onBackToStorefront={() => setAppMode('storefront')}
                />
              ) : catalog ? (
                <ClubAdminView
                  catalog={catalog}
                  onCatalogUpdated={(updated) => {
                    setCatalog(updated);
                    setCatalogSource('Actualizado (Admin)');
                  }}
                  onOpenStorefront={(section) => {
                    if (section) setStoreTab(section);
                    setAppMode('storefront');
                  }}
                />
              ) : (
                <div className="empty-state">
                  <p>{tx('Cargando panel de administración...', 'Loading organizer panel...')}</p>
                  {catalogError ? (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => void loadCatalog(true)}
                    >
                      {tx('Reintentar conexión', 'Retry connection')}
                    </button>
                  ) : null}
                </div>
              )}
            </>
          )}

          {appMode === 'staff' && (
            <>
              {!isStaffAuthenticated ? (
                <AuthGate
                  requiredRole="STAFF"
                  currentSession={authSession}
                  club={activeClub}
                  onAuthenticated={(session) => setAuthSession(session)}
                  onBackToStorefront={() => setAppMode('storefront')}
                />
              ) : (
                <StaffScannerView
                  club={activeClub}
                  initialToken={scannerToken}
                  savedPasses={passes}
                  onRedeemed={(orderId, redeemedAt) => {
                    setPasses(markOfflinePassRedeemed(orderId, redeemedAt));
                  }}
                />
              )}
            </>
          )}
        </main>

        {appMode === 'storefront' ? (
          <nav
            className="mobile-bottom-nav"
            aria-label="Navegación móvil del aficionado"
          >
            <button
              type="button"
              className={`mobile-nav-item ${storeTab === 'tickets' ? 'active' : ''}`}
              onClick={() => setStoreTab('tickets')}
            >
              <span className="mobile-nav-icon" aria-hidden="true">🎟️</span>
              <span>{tx('Entradas', 'Tickets')}</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-item ${storeTab === 'concessions' ? 'active' : ''}`}
              onClick={() => setStoreTab('concessions')}
            >
              <span className="mobile-nav-icon" aria-hidden="true">🍺</span>
              <span>{tx('Barra', 'Drinks')}</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-item ${storeTab === 'souvenirs' ? 'active' : ''}`}
              onClick={() => setStoreTab('souvenirs')}
            >
              <span className="mobile-nav-icon" aria-hidden="true">🧣</span>
              <span>{tx('Tienda', 'Merch')}</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-item ${storeTab === 'passes' ? 'active' : ''}`}
              onClick={() => setStoreTab('passes')}
            >
              <span className="mobile-nav-icon" aria-hidden="true">📱</span>
              <span>{tx('Pases', 'Passes')}</span>
              {passes.length > 0 ? (
                <span className="mobile-nav-badge">{passes.length}</span>
              ) : null}
            </button>
          </nav>
        ) : null}

        {activeOrder ? (
          <PaymentModal
            order={activeOrder}
            club={activeClub}
            replayedFromRedis={replayedFromRedis}
            onOrderUpdated={handleOrderUpdated}
            onRetrySameKey={handleRetrySameKey}
            onOpenPasses={() => {
              handleCloseModal();
              setAppMode('storefront');
              setStoreTab('passes');
            }}
            onClose={handleCloseModal}
          />
        ) : null}
      </div>
    </div>
  );
}

export default App;
