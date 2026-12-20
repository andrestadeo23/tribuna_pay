import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import {
  ApiClientError,
  createCatalogItem,
  createClubProfile,
  createVenueEvent,
  deleteCatalogItem,
  deleteVenueEvent,
  fetchOrdersDashboard,
  resetClubCatalog,
  updateCatalogItemStock,
  updateClubProfile,
  updateVenueEvent,
} from '../services/apiClient';
import {
  EVENT_STATUSES,
  SPORT_OPTIONS,
  VENUE_OPTIONS,
  getEventStatusMeta,
  getSectionLabel,
  getSportMeta,
  getVenueMeta,
  inferOrderSection,
  type CatalogItem,
  type CatalogResponse,
  type CatalogSection,
  type EventStatus,
  type OrdersDashboardSummary,
  type SportType,
  type VenueEvent,
  type VenueType,
} from '../types/api';
import { processClubLogoFile } from '../utils/logoProcessor';
import { ClubLogo } from './ClubLogo';

type AdminTab = 'overview' | 'events' | 'catalog' | 'branding';

interface ClubAdminViewProps {
  catalog: CatalogResponse;
  onCatalogUpdated: (nextCatalog: CatalogResponse) => void;
  onOpenStorefront: (section?: 'tickets' | 'concessions' | 'souvenirs') => void;
}

export function ClubAdminView({
  catalog,
  onCatalogUpdated,
  onOpenStorefront,
}: ClubAdminViewProps) {
  const { tx, sportLabel, venueLabel, eventStatusLabel, sectionLabel } =
    useI18n();
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [summary, setSummary] = useState<OrdersDashboardSummary | null>(null);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Catalog form state
  const [catalogFilter, setCatalogFilter] = useState<'ALL' | CatalogSection>('ALL');
  const [newSection, setNewSection] = useState<CatalogSection>('SOUVENIR');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('Indumentaria Oficial');
  const [newPrice, setNewPrice] = useState('450');
  const [newDescription, setNewDescription] = useState('');
  const [newPickupOrGate, setNewPickupOrGate] = useState('Tienda Oficial Explanada');
  const [newBadge, setNewBadge] = useState('');
  const [newStock, setNewStock] = useState('50');
  const [savingItem, setSavingItem] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});

  // Multi-event schedule management state
  const [newEventName, setNewEventName] = useState('');
  const [newEventDate, setNewEventDate] = useState('');
  const [newEventStatus, setNewEventStatus] = useState<EventStatus>('UPCOMING');
  const [newEventFeatured, setNewEventFeatured] = useState(false);
  const [savingEvent, setSavingEvent] = useState(false);
  const [busyEventId, setBusyEventId] = useState<string | null>(null);

  // Club configuration form state (supports editing active org/venue or creating a new one)
  const [sportFilter, setSportFilter] = useState<'ALL' | SportType>('ALL');
  const [clubFormMode, setClubFormMode] = useState<'edit' | 'create'>('edit');
  const [clubForm, setClubForm] = useState({
    clubName: catalog.club.clubName,
    shortName: catalog.club.shortName,
    stadiumName: catalog.club.stadiumName,
    city: catalog.club.city,
    sportType: (catalog.club.sportType ?? 'FUTBOL') as SportType,
    venueType: (catalog.club.venueType ?? 'ESTADIO') as VenueType,
    eventName: catalog.club.eventName,
    eventDate: catalog.club.eventDate,
    emblem: catalog.club.emblem,
    logoUrl: catalog.club.logoUrl ?? '',
    primaryColor: catalog.club.primaryColor,
    accentColor: catalog.club.accentColor,
    tagline: catalog.club.tagline,
    stadiumAddress: catalog.club.stadiumAddress ?? '',
    supportEmail: catalog.club.supportEmail ?? '',
    websiteUrl: catalog.club.websiteUrl ?? '',
    socialHandle: catalog.club.socialHandle ?? '',
  });
  const [savingBranding, setSavingBranding] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [dragOverLogo, setDragOverLogo] = useState(false);
  const [logoStatus, setLogoStatus] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const syncFormToActiveClub = useCallback(() => {
    setClubForm({
      clubName: catalog.club.clubName,
      shortName: catalog.club.shortName,
      stadiumName: catalog.club.stadiumName,
      city: catalog.club.city,
      sportType: catalog.club.sportType ?? 'FUTBOL',
      venueType: catalog.club.venueType ?? 'ESTADIO',
      eventName: catalog.club.eventName,
      eventDate: catalog.club.eventDate,
      emblem: catalog.club.emblem,
      logoUrl: catalog.club.logoUrl ?? '',
      primaryColor: catalog.club.primaryColor,
      accentColor: catalog.club.accentColor,
      tagline: catalog.club.tagline,
      stadiumAddress: catalog.club.stadiumAddress ?? '',
      supportEmail: catalog.club.supportEmail ?? '',
      websiteUrl: catalog.club.websiteUrl ?? '',
      socialHandle: catalog.club.socialHandle ?? '',
    });
  }, [catalog.club]);

  useEffect(() => {
    if (clubFormMode === 'edit') {
      syncFormToActiveClub();
    }
  }, [clubFormMode, syncFormToActiveClub]);

  const loadOrders = useCallback(async () => {
    setLoadingOrders(true);
    setOrdersError(null);
    try {
      const data = await fetchOrdersDashboard(30);
      setSummary(data);
    } catch (error) {
      setOrdersError(
        error instanceof ApiClientError
          ? error.message
          : 'No se pudieron consultar las órdenes (verifica que PostgreSQL y el backend estén activos).'
      );
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const allItems: CatalogItem[] = useMemo(
    () => [...catalog.tickets, ...catalog.concessions, ...catalog.souvenirs],
    [catalog.tickets, catalog.concessions, catalog.souvenirs]
  );

  const filteredItems = useMemo(() => {
    if (catalogFilter === 'ALL') return allItems;
    return allItems.filter((item) => item.section === catalogFilter);
  }, [allItems, catalogFilter]);

  const handleSectionPresetChange = (section: CatalogSection) => {
    setNewSection(section);
    if (section === 'TICKET') {
      setNewCategory('Localidades Preferentes');
      setNewPickupOrGate('Puerta 4 · Acceso QR');
    } else if (section === 'FOOD_DRINK') {
      setNewCategory('Combos Express');
      setNewPickupOrGate('Barra Express Norte');
    } else {
      setNewCategory('Indumentaria Oficial');
      setNewPickupOrGate('Tienda Oficial Explanada');
    }
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingItem(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const priceNum = Number(newPrice);
      const stockNum = newStock.trim() ? Number(newStock) : undefined;
      const { item, catalog: updated } = await createCatalogItem({
        section: newSection,
        name: newName,
        category: newCategory,
        price: priceNum,
        description: newDescription,
        pickupOrGate: newPickupOrGate || undefined,
        badge: newBadge || undefined,
        stock: stockNum && Number.isFinite(stockNum) ? stockNum : undefined,
      });
      onCatalogUpdated(updated);
      setNewName('');
      setNewDescription('');
      setNewBadge('');
      setFeedback(`Producto "${item.name}" publicado y listo para cobrar con CoDi.`);
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No se pudo agregar el producto.'
      );
    } finally {
      setSavingItem(false);
    }
  };

  const handleUpdateStock = async (item: CatalogItem, nextStock: number | null) => {
    setBusyItemId(item.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const { catalog: updated } = await updateCatalogItemStock(item.id, nextStock);
      onCatalogUpdated(updated);
      setStockDrafts((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
      setFeedback(
        nextStock === null
          ? `Stock de "${item.name}" configurado como ilimitado.`
          : `Inventario de "${item.name}" actualizado a ${nextStock} unidades.`
      );
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : 'No se pudo actualizar el inventario del artículo.'
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDeleteItem = async (item: CatalogItem) => {
    setBusyItemId(item.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const updated = await deleteCatalogItem(item.id);
      onCatalogUpdated(updated);
      setFeedback(`"${item.name}" retirado del catálogo activo.`);
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No se pudo retirar el producto.'
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleResetCatalog = async () => {
    setFeedback(null);
    setErrorMsg(null);
    try {
      const updated = await resetClubCatalog();
      onCatalogUpdated(updated);
      setFeedback('Catálogo restaurado a los artículos base del deporte.');
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No se pudo restaurar el catálogo.'
      );
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEventName.trim() || !newEventDate.trim()) return;
    setSavingEvent(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const { event, catalog: updated } = await createVenueEvent({
        clubId: catalog.club.id,
        name: newEventName.trim(),
        eventDate: newEventDate.trim(),
        status: newEventStatus,
        isFeatured: newEventFeatured,
      });
      onCatalogUpdated(updated);
      setNewEventName('');
      setNewEventDate('');
      setNewEventStatus('UPCOMING');
      setNewEventFeatured(false);
      setFeedback(`Evento "${event.name}" agregado a la cartelera de ${catalog.club.stadiumName}.`);
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No se pudo agregar el evento.'
      );
    } finally {
      setSavingEvent(false);
    }
  };

  const handleUpdateEvent = async (
    evt: VenueEvent,
    patch: { status?: EventStatus; isFeatured?: boolean }
  ) => {
    setBusyEventId(evt.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const { catalog: updated } = await updateVenueEvent(evt.id, {
        clubId: catalog.club.id,
        ...patch,
      });
      onCatalogUpdated(updated);
      setFeedback(
        patch.isFeatured
          ? `"${evt.name}" fijado como evento principal del recinto.`
          : `Estado de "${evt.name}" actualizado.`
      );
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No se pudo actualizar el evento.'
      );
    } finally {
      setBusyEventId(null);
    }
  };

  const handleDeleteEvent = async (evt: VenueEvent) => {
    setBusyEventId(evt.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const updated = await deleteVenueEvent(evt.id, catalog.club.id);
      onCatalogUpdated(updated);
      setFeedback(`Evento "${evt.name}" eliminado de la cartelera.`);
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No se pudo eliminar el evento.'
      );
    } finally {
      setBusyEventId(null);
    }
  };

  const handleApplyPreset = async (presetId: string) => {
    setSavingBranding(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const updated = await updateClubProfile({ presetId });
      onCatalogUpdated(updated);
      setFeedback(`Identidad aplicada: ${updated.club.clubName} (${updated.club.stadiumName}).`);
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No se pudo cambiar el club.'
      );
    } finally {
      setSavingBranding(false);
    }
  };

  const handleStartNewClub = () => {
    setClubFormMode('create');
    setFeedback(null);
    setErrorMsg(null);
    const defaultSport: SportType =
      sportFilter !== 'ALL' ? sportFilter : 'FUTBOL';
    const sportMeta = getSportMeta(defaultSport);
    setClubForm({
      clubName: '',
      shortName: '',
      stadiumName: '',
      city: '',
      sportType: defaultSport,
      venueType: sportMeta.defaultVenueType,
      eventName: '',
      eventDate: 'Sábado · 20:00 hrs',
      emblem: 'TP',
      logoUrl: '',
      primaryColor: '#0f766e',
      accentColor: '#10b981',
      tagline: 'Boletos QR, alimentos sin filas y tienda oficial con CoDi 0% comisión',
      stadiumAddress: '',
      supportEmail: '',
      websiteUrl: '',
      socialHandle: '',
    });
  };

  const handleLogoFile = async (file: File) => {
    setUploadingLogo(true);
    setErrorMsg(null);
    setLogoStatus(null);
    try {
      const processedDataUrl = await processClubLogoFile(file);
      const origMb = (file.size / (1024 * 1024)).toFixed(1);
      const outKb = Math.max(1, Math.round((processedDataUrl.length * 0.75) / 1024));
      setClubForm((prev) => ({ ...prev, logoUrl: processedDataUrl }));
      const okText = `Logo "${file.name}" optimizado (${origMb} MB → ${outKb} KB) y cargado en la vista previa. Haz clic en «Guardar configuración del club» abajo para aplicarlo.`;
      setLogoStatus({ type: 'ok', text: okText });
      setFeedback(okText);
    } catch (error) {
      const errText =
        error instanceof Error ? error.message : 'No se pudo procesar el logo.';
      setLogoStatus({ type: 'err', text: errText });
      setErrorMsg(errText);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleLogoFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      await handleLogoFile(file);
    } finally {
      input.value = '';
    }
  };

  const handleLogoDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOverLogo(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleLogoFile(file);
    }
  };

  const handleLogoPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleLogoFile(file);
          return;
        }
      }
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBranding(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const previousSport = catalog.club.sportType ?? 'FUTBOL';
      const payload = {
        clubName: clubForm.clubName.trim(),
        shortName: clubForm.shortName.trim(),
        stadiumName: clubForm.stadiumName.trim(),
        city: clubForm.city.trim(),
        sportType: clubForm.sportType,
        venueType: clubForm.venueType,
        eventName: clubForm.eventName.trim(),
        eventDate: clubForm.eventDate.trim(),
        emblem: clubForm.emblem.trim().toUpperCase(),
        logoUrl: clubForm.logoUrl.trim() || null,
        primaryColor: clubForm.primaryColor,
        accentColor: clubForm.accentColor,
        tagline: clubForm.tagline.trim(),
        stadiumAddress: clubForm.stadiumAddress.trim() || null,
        supportEmail: clubForm.supportEmail.trim() || null,
        websiteUrl: clubForm.websiteUrl.trim() || null,
        socialHandle: clubForm.socialHandle.trim() || null,
      };

      if (clubFormMode === 'create') {
        const { club: createdClub, catalog: updated } =
          await createClubProfile(payload);
        setClubFormMode('edit');
        onCatalogUpdated(updated);
        const sportMeta = getSportMeta(createdClub.sportType);
        setFeedback(
          `Nuevo recinto "${createdClub.clubName}" (${sportMeta.icon} ${sportMeta.label}) registrado en PostgreSQL y activado con su catálogo base.`
        );
      } else {
        const updated = await updateClubProfile(payload);
        onCatalogUpdated(updated);
        const sportChanged = previousSport !== clubForm.sportType;
        setFeedback(
          sportChanged
            ? `Configuración guardada para ${updated.club.clubName}. Si quieres cargar el catálogo base de ${getSportMeta(clubForm.sportType).label}, usa «Restaurar catálogo base» en la pestaña Catálogo.`
            : `Configuración guardada para ${updated.club.clubName}. Ya es visible en la Tienda del Aficionado.`
        );
      }
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : 'No se pudo guardar la configuración del club.'
      );
    } finally {
      setSavingBranding(false);
    }
  };

  const totalRevenue = summary?.paidRevenueMxn ?? 0;
  const ticketsShare =
    totalRevenue > 0 ? ((summary?.revenueBySection.tickets ?? 0) / totalRevenue) * 100 : 0;
  const concessionsShare =
    totalRevenue > 0
      ? ((summary?.revenueBySection.concessions ?? 0) / totalRevenue) * 100
      : 0;
  const souvenirsShare =
    totalRevenue > 0
      ? ((summary?.revenueBySection.souvenirs ?? 0) / totalRevenue) * 100
      : 0;

  const activeSportMeta = getSportMeta(catalog.club.sportType);
  const formSportMeta = getSportMeta(clubForm.sportType);
  const formVenueMeta = getVenueMeta(clubForm.venueType);

  const availablePresetSports = useMemo(() => {
    const present = new Set(
      catalog.presets.map((preset) => preset.sportType ?? 'FUTBOL')
    );
    return SPORT_OPTIONS.filter((option) => present.has(option.id));
  }, [catalog.presets]);

  const visiblePresets = useMemo(() => {
    if (sportFilter === 'ALL') return catalog.presets;
    return catalog.presets.filter(
      (preset) => (preset.sportType ?? 'FUTBOL') === sportFilter
    );
  }, [catalog.presets, sportFilter]);

  return (
    <div className="admin-shell">
      <div className="admin-header-card">
        <div>
          <h2>
            ⚙️ {tx('Panel Organizador', 'Organizer Panel')} — {catalog.club.clubName}
          </h2>
          <p className="muted">
            {activeSportMeta.icon} {sportLabel(catalog.club.sportType)} ·{' '}
            {venueLabel(catalog.club.venueType)} ·{' '}
            <strong>{catalog.club.stadiumName}</strong> —{' '}
            {tx(
              'administra entradas, barra express, souvenirs e identidad visual con liquidación inmediata CoDi vía Pey.',
              'manage tickets, express concessions, merch, and white-label branding with instant CoDi settlement via Pey.'
            )}
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => onOpenStorefront('tickets')}
        >
          {tx('Ver Tienda del Aficionado →', 'Open Fan Store →')}
        </button>
      </div>

      <div className="tabs" role="tablist" aria-label={tx('Secciones del panel organizador', 'Organizer panel sections')}>
        <button
          type="button"
          className={`tab ${adminTab === 'overview' ? 'active' : ''}`}
          onClick={() => setAdminTab('overview')}
        >
          📊 {tx('Ventas y KPIs', 'Sales & KPIs')}
        </button>
        <button
          type="button"
          className={`tab ${adminTab === 'events' ? 'active' : ''}`}
          onClick={() => setAdminTab('events')}
        >
          📅 {tx('Eventos', 'Events')} ({catalog.events?.length ?? 1})
        </button>
        <button
          type="button"
          className={`tab ${adminTab === 'catalog' ? 'active' : ''}`}
          onClick={() => setAdminTab('catalog')}
        >
          📦 {tx('Catálogo', 'Catalog')} ({allItems.length})
        </button>
        <button
          type="button"
          className={`tab ${adminTab === 'branding' ? 'active' : ''}`}
          onClick={() => setAdminTab('branding')}
        >
          🏟️ {tx('Deportes y Recintos', 'Sports & Venues')}
        </button>
      </div>

      {feedback ? <div className="alert-success">✅ {feedback}</div> : null}
      {errorMsg ? <div className="alert-error">⚠️ {errorMsg}</div> : null}

      {adminTab === 'overview' && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">Ingresos CoDi cobrados</span>
              <span className="kpi-value accent">
                ${(summary?.paidRevenueMxn ?? 0).toLocaleString('es-MX', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                MXN
              </span>
              <span className="kpi-hint">Liquidación directa en cuenta del club</span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">Ahorro estimado vs. tarjeta</span>
              <span className="kpi-value">
                ${(summary?.estimatedCardFeeSavingsMxn ?? 0).toLocaleString('es-MX', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                MXN
              </span>
              <span className="kpi-hint">Calculado sobre 3.5% de comisión bancaria</span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">Órdenes pagadas / canjeadas</span>
              <span className="kpi-value">
                {summary?.paidOrRedeemedCount ?? 0} / {summary?.redeemedCount ?? 0}
              </span>
              <span className="kpi-hint">
                {summary?.pendingCount ?? 0} pendientes de pago en ventana CoDi
              </span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">Catálogo publicado</span>
              <span className="kpi-value">{allItems.length} artículos</span>
              <span className="kpi-hint">
                {catalog.tickets.length} entradas · {catalog.concessions.length} alimentos ·{' '}
                {catalog.souvenirs.length} souvenirs
              </span>
            </div>
          </div>

          <div className="panel-card">
            <div className="section-header" style={{ marginBottom: '0.5rem' }}>
              <div>
                <h3>Desglose de ingresos por canal del estadio</h3>
                <p className="muted">
                  Motor transaccional unificado para taquilla, barra express y tienda oficial.
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => void loadOrders()}
                disabled={loadingOrders}
              >
                {loadingOrders ? 'Actualizando...' : '↻ Actualizar métricas'}
              </button>
            </div>

            <div className="channel-breakdown">
              <div>
                <div className="item-card-top">
                  <strong>🎟️ Entradas</strong>
                  <span>${(summary?.revenueBySection.tickets ?? 0).toFixed(2)} MXN</span>
                </div>
                <div className="channel-bar-track">
                  <div
                    className="channel-bar-fill"
                    style={{ width: `${Math.max(ticketsShare, 2)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="item-card-top">
                  <strong>🍺 Alimentos y Bebidas</strong>
                  <span>${(summary?.revenueBySection.concessions ?? 0).toFixed(2)} MXN</span>
                </div>
                <div className="channel-bar-track">
                  <div
                    className="channel-bar-fill"
                    style={{ width: `${Math.max(concessionsShare, 2)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="item-card-top">
                  <strong>🧣 Souvenirs del Equipo</strong>
                  <span>${(summary?.revenueBySection.souvenirs ?? 0).toFixed(2)} MXN</span>
                </div>
                <div className="channel-bar-track">
                  <div
                    className="channel-bar-fill"
                    style={{ width: `${Math.max(souvenirsShare, 2)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="panel-card">
            <div className="section-header" style={{ marginBottom: '0.5rem' }}>
              <div>
                <h3>Últimas transacciones CoDi</h3>
                <p className="muted">Historial en tiempo real registrado en PostgreSQL.</p>
              </div>
            </div>

            {ordersError ? (
              <div className="alert-info">{ordersError}</div>
            ) : !summary || summary.orders.length === 0 ? (
              <div className="empty-state">
                <p>Todavía no hay órdenes registradas en este evento.</p>
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => onOpenStorefront('souvenirs')}
                >
                  Hacer primera venta de prueba en la Tienda
                </button>
              </div>
            ) : (
              <div className="orders-table-wrap">
                <table className="orders-table">
                  <thead>
                    <tr>
                      <th>Orden</th>
                      <th>Aficionado</th>
                      <th>Canal</th>
                      <th>Artículos</th>
                      <th>Monto</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.orders.slice(0, 15).map((order) => {
                      const section = inferOrderSection(order);
                      const secMeta = sectionLabel(section);
                      return (
                        <tr key={order.id}>
                          <td>
                            <code>{order.id.slice(0, 8).toUpperCase()}</code>
                          </td>
                          <td>
                            <div>{order.customerName}</div>
                            {order.eventName ? (
                              <div className="muted" style={{ fontSize: '0.74rem' }}>
                                📅 {order.eventName}
                              </div>
                            ) : null}
                          </td>
                          <td>
                            <span className="category-pill">
                              {secMeta.icon} {secMeta.shortLabel}
                            </span>
                          </td>
                          <td>
                            {order.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')}
                          </td>
                          <td>
                            <strong>${order.totalAmount.toFixed(2)}</strong>
                          </td>
                          <td>
                            <span
                              className={`status-badge status-${order.status.toLowerCase()}`}
                            >
                              {order.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {adminTab === 'events' && (
        <>
          <form className="panel-card" onSubmit={handleCreateEvent}>
            <div className="section-header" style={{ marginBottom: '0.35rem' }}>
              <div>
                <h3>
                  📅 {tx('Programar nueva fecha / evento', 'Schedule new date / event')} —{' '}
                  {catalog.club.stadiumName}
                </h3>
                <p className="muted">
                  {tx(
                    'Agrega múltiples jornadas, funciones o carreras en este recinto para que los aficionados elijan su fecha desde la cartelera.',
                    'Add multiple matchdays, fight cards, or races at this venue so fans can pick their date from the schedule.'
                  )}
                </p>
              </div>
            </div>

            <div className="admin-form-grid">
              <label className="field">
                <span>{tx('Nombre del evento / partido / función', 'Event / match / fight card name')}</span>
                <input
                  type="text"
                  value={newEventName}
                  onChange={(e) => setNewEventName(e.target.value)}
                  placeholder={activeSportMeta.eventPlaceholder}
                  required
                />
              </label>

              <label className="field">
                <span>{tx('Fecha y hora', 'Date & time')}</span>
                <input
                  type="text"
                  value={newEventDate}
                  onChange={(e) => setNewEventDate(e.target.value)}
                  placeholder={tx('Ej. Sábado 26 Dic · 20:00 hrs', 'e.g. Sat Dec 26 · 8:00 PM')}
                  required
                />
              </label>

              <label className="field">
                <span>{tx('Estado del evento', 'Event status')}</span>
                <select
                  value={newEventStatus}
                  onChange={(e) => setNewEventStatus(e.target.value as EventStatus)}
                >
                  {EVENT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {eventStatusLabel(st)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field" style={{ justifyContent: 'flex-end' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={newEventFeatured}
                    onChange={(e) => setNewEventFeatured(e.target.checked)}
                    style={{ width: 'auto' }}
                  />
                  {tx('Fijar como evento principal del recinto', 'Set as featured venue event')}
                </span>
              </label>
            </div>

            <div className="checkout-summary-action" style={{ justifyContent: 'flex-end' }}>
              <button type="submit" className="btn-primary" disabled={savingEvent}>
                {savingEvent
                  ? tx('Guardando evento...', 'Saving event...')
                  : `➕ ${tx('Agregar fecha a la cartelera', 'Add date to schedule')}`}
              </button>
            </div>
          </form>

          <div className="panel-card">
            <div className="section-header" style={{ marginBottom: '0.5rem' }}>
              <div>
                <h3>
                  🗓️ Calendario de {catalog.club.clubName} ({catalog.events?.length ?? 0})
                </h3>
                <p className="muted">
                  Controla qué evento aparece como principal, marca eventos en vivo o retira fechas
                  pasadas.
                </p>
              </div>
            </div>

            <div className="catalog-admin-list">
              {(catalog.events ?? []).map((evt) => {
                const statusMeta = getEventStatusMeta(evt.status);
                const isBusy = busyEventId === evt.id;
                const canDelete = (catalog.events?.length ?? 0) > 1;
                return (
                  <div key={evt.id} className="catalog-admin-row">
                    <div>
                      <div className="item-meta-row" style={{ marginBottom: '0.3rem' }}>
                        {evt.isFeatured ? (
                          <span className="badge-accent">★ Principal</span>
                        ) : null}
                        <span className={`meta-chip ${statusMeta.badgeClass}`}>
                          {statusMeta.label}
                        </span>
                        <span className="meta-chip">🕒 {evt.eventDate}</span>
                      </div>
                      <strong>{evt.name}</strong>
                    </div>

                    <div className="admin-item-actions">
                      <select
                        className="event-status-select"
                        aria-label={`Estado de ${evt.name}`}
                        value={evt.status}
                        disabled={isBusy}
                        onChange={(e) =>
                          void handleUpdateEvent(evt, {
                            status: e.target.value as EventStatus,
                          })
                        }
                      >
                        {EVENT_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {getEventStatusMeta(st).label}
                          </option>
                        ))}
                      </select>

                      {!evt.isFeatured ? (
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          disabled={isBusy}
                          onClick={() =>
                            void handleUpdateEvent(evt, { isFeatured: true })
                          }
                        >
                          ★ Hacer principal
                        </button>
                      ) : null}

                      <button
                        type="button"
                        className="btn-danger-outline btn-sm"
                        disabled={isBusy || !canDelete}
                        title={
                          canDelete
                            ? 'Eliminar esta fecha de la cartelera'
                            : 'Cada recinto debe mantener al menos una fecha activa'
                        }
                        onClick={() => void handleDeleteEvent(evt)}
                      >
                        {isBusy ? 'Procesando...' : 'Eliminar'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {adminTab === 'catalog' && (
        <>
          <form className="panel-card" onSubmit={handleAddItem}>
            <div className="section-header" style={{ marginBottom: '0.25rem' }}>
              <div>
                <h3>➕ Publicar nuevo producto del club</h3>
                <p className="muted">
                  Se refleja al instante en la Tienda del Aficionado y queda disponible para cobro
                  CoDi vía Pey.
                </p>
              </div>
            </div>

            <div className="admin-form-grid">
              <label className="field">
                <span>Sección</span>
                <select
                  value={newSection}
                  onChange={(e) =>
                    handleSectionPresetChange(e.target.value as CatalogSection)
                  }
                >
                  <option value="TICKET">🎟️ Entradas / Boletos</option>
                  <option value="FOOD_DRINK">🍺 Alimentos y Bebidas</option>
                  <option value="SOUVENIR">🧣 Souvenirs del Equipo</option>
                </select>
              </label>

              <label className="field">
                <span>Nombre del producto</span>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej. Chamarra Oficial Himno 2026"
                  required
                  minLength={2}
                />
              </label>

              <label className="field">
                <span>Categoría</span>
                <input
                  type="text"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  placeholder="Ej. Indumentaria Oficial"
                  required
                />
              </label>

              <label className="field">
                <span>Precio (MXN)</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  required
                />
              </label>

              <label className="field">
                <span>{newSection === 'TICKET' ? 'Puerta / Zona' : 'Punto de entrega'}</span>
                <input
                  type="text"
                  value={newPickupOrGate}
                  onChange={(e) => setNewPickupOrGate(e.target.value)}
                  placeholder="Ej. Tienda Oficial Explanada"
                />
              </label>

              <label className="field">
                <span>Etiqueta destacada (opcional)</span>
                <input
                  type="text"
                  value={newBadge}
                  onChange={(e) => setNewBadge(e.target.value)}
                  placeholder="Ej. Edición Especial"
                />
              </label>

              <label className="field">
                <span>Stock disponible (opcional)</span>
                <input
                  type="number"
                  min="1"
                  value={newStock}
                  onChange={(e) => setNewStock(e.target.value)}
                />
              </label>

              <label className="field admin-form-full">
                <span>Descripción breve</span>
                <input
                  type="text"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Detalle del asiento, combo o souvenir oficial del equipo..."
                  required
                  minLength={4}
                />
              </label>
            </div>

            <div className="checkout-summary-action" style={{ justifyContent: 'flex-end' }}>
              <button type="submit" className="btn-primary" disabled={savingItem}>
                {savingItem ? 'Publicando...' : 'Publicar en Tienda'}
              </button>
            </div>
          </form>

          <div className="panel-card">
            <div className="section-header" style={{ marginBottom: '0.25rem' }}>
              <div>
                <h3>Inventario activo ({filteredItems.length})</h3>
                <p className="muted">
                  Filtra por canal o retira artículos que ya no desees ofrecer en este partido.
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => void handleResetCatalog()}
              >
                Restaurar catálogo base
              </button>
            </div>

            <div className="filter-pills">
              {(
                [
                  ['ALL', 'Todos'],
                  ['TICKET', '🎟️ Entradas'],
                  ['FOOD_DRINK', '🍺 Alimentos y Bebidas'],
                  ['SOUVENIR', '🧣 Souvenirs'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`filter-pill ${catalogFilter === key ? 'active' : ''}`}
                  onClick={() => setCatalogFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="catalog-admin-list">
              {filteredItems.map((item) => {
                const secMeta = getSectionLabel(item.section);
                const isSoldOut = typeof item.stock === 'number' && item.stock <= 0;
                const draftVal =
                  stockDrafts[item.id] ??
                  (typeof item.stock === 'number' ? String(item.stock) : '');
                const isBusy = busyItemId === item.id;
                return (
                  <div key={item.id} className="catalog-admin-row">
                    <div>
                      <div className="item-meta-row" style={{ marginBottom: '0.3rem' }}>
                        <span className="category-pill">
                          {secMeta.icon} {secMeta.shortLabel}
                        </span>
                        <span className="meta-chip">{item.category}</span>
                        {item.badge ? (
                          <span className="badge-accent">{item.badge}</span>
                        ) : null}
                        <span
                          className={`meta-chip ${isSoldOut ? 'meta-chip-soldout' : ''}`}
                        >
                          {typeof item.stock === 'number'
                            ? isSoldOut
                              ? 'Agotado (0)'
                              : `Stock: ${item.stock}`
                            : 'Stock: ∞'}
                        </span>
                      </div>
                      <strong>{item.name}</strong>
                      <p className="muted" style={{ fontSize: '0.82rem' }}>
                        {item.description}
                      </p>
                    </div>
                    <div className="admin-item-actions">
                      <strong className="price">${item.price.toFixed(2)} MXN</strong>
                      <div className="stock-quick-control" aria-label={`Reabastecer ${item.name}`}>
                        <input
                          type="number"
                          min="0"
                          max="100000"
                          className="stock-input"
                          value={draftVal}
                          placeholder="∞"
                          disabled={isBusy}
                          aria-label={`Stock de ${item.name}`}
                          onChange={(e) =>
                            setStockDrafts((prev) => ({
                              ...prev,
                              [item.id]: e.target.value,
                            }))
                          }
                        />
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          disabled={isBusy}
                          title="Guardar stock exacto (vacío = ilimitado)"
                          onClick={() => {
                            const trimmed = draftVal.trim();
                            if (trimmed === '') {
                              void handleUpdateStock(item, null);
                              return;
                            }
                            const parsed = Number.parseInt(trimmed, 10);
                            if (Number.isFinite(parsed) && parsed >= 0) {
                              void handleUpdateStock(item, parsed);
                            }
                          }}
                        >
                          Guardar
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          disabled={isBusy}
                          title="Sumar 10 unidades al inventario"
                          onClick={() =>
                            void handleUpdateStock(
                              item,
                              (typeof item.stock === 'number' ? item.stock : 0) + 10
                            )
                          }
                        >
                          +10
                        </button>
                      </div>
                      <button
                        type="button"
                        className="btn-danger-outline btn-sm"
                        disabled={isBusy}
                        onClick={() => void handleDeleteItem(item)}
                      >
                        {isBusy ? 'Procesando...' : 'Retirar'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {adminTab === 'branding' && (
        <>
          <div className="panel-card">
            <div className="section-header" style={{ marginBottom: '0.25rem' }}>
              <div>
                <h3>🏟️ Deportes, Organizaciones y Recintos ({catalog.presets.length})</h3>
                <p className="muted">
                  Filtra por disciplina, selecciona un recinto activo o registra una nueva
                  organización con su propio logo, colores y catálogo base adaptado a su deporte.
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => {
                  if (clubFormMode === 'create') {
                    setClubFormMode('edit');
                    syncFormToActiveClub();
                  } else {
                    handleStartNewClub();
                  }
                }}
              >
                {clubFormMode === 'create'
                  ? '← Editar recinto activo'
                  : '➕ Registrar nuevo recinto'}
              </button>
            </div>

            {availablePresetSports.length > 1 ? (
              <div
                className="filter-pills"
                role="group"
                aria-label="Filtrar recintos por deporte"
                style={{ marginBottom: '0.85rem' }}
              >
                <button
                  type="button"
                  className={`filter-pill ${sportFilter === 'ALL' ? 'active' : ''}`}
                  onClick={() => setSportFilter('ALL')}
                >
                  Todos ({catalog.presets.length})
                </button>
                {availablePresetSports.map((sport) => {
                  const count = catalog.presets.filter(
                    (p) => (p.sportType ?? 'FUTBOL') === sport.id
                  ).length;
                  return (
                    <button
                      key={sport.id}
                      type="button"
                      className={`filter-pill ${sportFilter === sport.id ? 'active' : ''}`}
                      onClick={() => setSportFilter(sport.id)}
                    >
                      {sport.icon} {sport.label} ({count})
                    </button>
                  );
                })}
              </div>
            ) : null}

            <div className="preset-grid">
              {visiblePresets.map((preset) => {
                const presetSport = getSportMeta(preset.sportType);
                const presetVenue = getVenueMeta(preset.venueType);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={savingBranding}
                    className={`preset-card ${clubFormMode === 'edit' && catalog.club.id === preset.id ? 'active' : ''}`}
                    onClick={() => {
                      setClubFormMode('edit');
                      void handleApplyPreset(preset.id);
                    }}
                  >
                    <span
                      className="preset-swatch"
                      style={{
                        background: `linear-gradient(135deg, ${preset.primaryColor}, ${preset.accentColor})`,
                      }}
                    >
                      {preset.logoUrl ? (
                        <img
                          src={preset.logoUrl}
                          alt={`Logo de ${preset.clubName}`}
                          className="club-emblem-img"
                        />
                      ) : (
                        preset.emblem
                      )}
                    </span>
                    <div>
                      <strong>{preset.clubName}</strong>
                      <div className="muted" style={{ fontSize: '0.78rem', marginTop: '0.15rem' }}>
                        {presetSport.icon} {presetSport.label} · {presetVenue.label}
                      </div>
                      <div className="muted" style={{ fontSize: '0.78rem' }}>
                        {preset.stadiumName} · {preset.city}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <form className="panel-card" onSubmit={handleSaveBranding}>
            <div className="section-header" style={{ marginBottom: '0.35rem' }}>
              <div>
                <h3>
                  {clubFormMode === 'create'
                    ? '✨ Registrar nueva organización / recinto deportivo'
                    : `⚙️ Configuración de ${catalog.club.clubName}`}
                </h3>
                <p className="muted">
                  Configura deporte, tipo de recinto, logo oficial, colores, evento activo y
                  contacto; se guarda en PostgreSQL y se actualiza en toda la plataforma.
                </p>
              </div>
            </div>

            {/* Vista previa en vivo del encabezado del recinto */}
            <div
              className="club-live-preview"
              style={{
                background: `linear-gradient(125deg, ${clubForm.primaryColor} 0%, color-mix(in srgb, ${clubForm.primaryColor} 68%, #0d1628) 62%, ${clubForm.accentColor} 100%)`,
              }}
            >
              <span className="preview-tag">Vista previa en vivo</span>
              <div className="hero-identity">
                <ClubLogo
                  logoUrl={clubForm.logoUrl || null}
                  emblem={clubForm.emblem || 'TP'}
                  clubName={clubForm.clubName || 'Nuevo Recinto'}
                  size="lg"
                />
                <div>
                  <p className="hero-kicker" style={{ color: 'rgba(255,255,255,0.9)' }}>
                    {formSportMeta.icon} {formSportMeta.label} · {formVenueMeta.label} ·{' '}
                    {clubForm.stadiumName || 'Nombre del Recinto'} ·{' '}
                    {clubForm.city || 'Ciudad'}
                  </p>
                  <h4 className="preview-club-title">
                    {clubForm.clubName || 'Nombre Oficial de la Organización'}
                  </h4>
                  <p className="preview-club-sub">
                    {clubForm.eventName || 'Evento / Partido / Función'} ·{' '}
                    {clubForm.eventDate || 'Fecha y hora'}
                  </p>
                  {clubForm.stadiumAddress || clubForm.socialHandle ? (
                    <p className="preview-club-contact">
                      {[clubForm.stadiumAddress, clubForm.socialHandle]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Bloque de gestión de Logo Oficial */}
            <div
              className={`logo-uploader-card ${dragOverLogo ? 'drag-over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverLogo(true);
              }}
              onDragLeave={() => setDragOverLogo(false)}
              onDrop={handleLogoDrop}
              onPaste={handleLogoPaste}
            >
              <div className="logo-uploader-left">
                <ClubLogo
                  logoUrl={clubForm.logoUrl || null}
                  emblem={clubForm.emblem || 'TP'}
                  clubName={clubForm.clubName || 'Recinto'}
                  size="lg"
                />
                <div>
                  <strong>Logo / Escudo oficial de la organización o evento</strong>
                  <p className="muted" style={{ fontSize: '0.8rem' }}>
                    Selecciona, arrastra aquí o pega con <code>Ctrl+V</code> una imagen (PNG, JPG,
                    WEBP o SVG · auto-optimizada a 240×240 px), o pega una URL pública HTTPS.
                  </p>
                </div>
              </div>

              <div className="logo-uploader-controls">
                <label className="btn-secondary btn-sm file-upload-trigger">
                  <span>
                    {uploadingLogo
                      ? 'Procesando imagen...'
                      : '📤 Elegir archivo de logo'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="file-input-overlay"
                    disabled={uploadingLogo}
                    onChange={(e) => void handleLogoFileSelected(e)}
                  />
                </label>
                {clubForm.logoUrl ? (
                  <button
                    type="button"
                    className="btn-danger-outline btn-sm"
                    onClick={() => {
                      setClubForm((prev) => ({ ...prev, logoUrl: '' }));
                      setLogoStatus({
                        type: 'ok',
                        text: 'Logo retirado en la vista previa (se usarán las siglas al guardar).',
                      });
                    }}
                  >
                    Quitar logo (usar siglas)
                  </button>
                ) : null}
              </div>

              {logoStatus ? (
                <div
                  className={
                    logoStatus.type === 'ok' ? 'alert-success' : 'alert-error'
                  }
                >
                  {logoStatus.type === 'ok' ? '✅ ' : '⚠️ '}
                  {logoStatus.text}
                </div>
              ) : null}

              <label className="field admin-form-full">
                <span>URL del logo (opcional — o sube/arrastra un archivo arriba)</span>
                <input
                  type="text"
                  value={
                    clubForm.logoUrl.startsWith('data:image/')
                      ? ''
                      : clubForm.logoUrl
                  }
                  onChange={(e) => {
                    setLogoStatus(null);
                    setClubForm((prev) => ({ ...prev, logoUrl: e.target.value }));
                  }}
                  placeholder={
                    clubForm.logoUrl.startsWith('data:image/')
                      ? 'Imagen subida localmente (lista para guardar) — pega una URL aquí si prefieres reemplazarla'
                      : 'https://tuclub.mx/escudo.png'
                  }
                />
              </label>
            </div>

            <div className="admin-form-grid">
              <label className="field">
                <span>Deporte / Disciplina</span>
                <select
                  value={clubForm.sportType}
                  onChange={(e) => {
                    const nextSport = e.target.value as SportType;
                    const nextMeta = getSportMeta(nextSport);
                    setClubForm((prev) => ({
                      ...prev,
                      sportType: nextSport,
                      venueType:
                        clubFormMode === 'create'
                          ? nextMeta.defaultVenueType
                          : prev.venueType,
                    }));
                  }}
                >
                  {SPORT_OPTIONS.map((sport) => (
                    <option key={sport.id} value={sport.id}>
                      {sport.icon} {sportLabel(sport.id)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>{tx('Tipo de Recinto', 'Venue Type')}</span>
                <select
                  value={clubForm.venueType}
                  onChange={(e) =>
                    setClubForm((prev) => ({
                      ...prev,
                      venueType: e.target.value as VenueType,
                    }))
                  }
                >
                  {VENUE_OPTIONS.map((venue) => (
                    <option key={venue.id} value={venue.id}>
                      {venue.icon} {venueLabel(venue.id)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Organización / Club / Promotora</span>
                <input
                  type="text"
                  value={clubForm.clubName}
                  onChange={(e) =>
                    setClubForm((prev) => ({ ...prev, clubName: e.target.value }))
                  }
                  placeholder={formSportMeta.orgPlaceholder}
                  required
                />
              </label>

              <label className="field">
                <span>Nombre corto (concepto CoDi y productos)</span>
                <input
                  type="text"
                  value={clubForm.shortName}
                  onChange={(e) =>
                    setClubForm((prev) => ({ ...prev, shortName: e.target.value }))
                  }
                  placeholder="Ej. Diamante / Arena Norte"
                  required
                />
              </label>

              <label className="field">
                <span>Siglas de respaldo (1–4 chars)</span>
                <input
                  type="text"
                  maxLength={4}
                  value={clubForm.emblem}
                  onChange={(e) =>
                    setClubForm((prev) => ({
                      ...prev,
                      emblem: e.target.value.toUpperCase(),
                    }))
                  }
                  required
                />
              </label>

              <label className="field">
                <span>Nombre del Recinto</span>
                <input
                  type="text"
                  value={clubForm.stadiumName}
                  onChange={(e) =>
                    setClubForm((prev) => ({ ...prev, stadiumName: e.target.value }))
                  }
                  placeholder={formSportMeta.venuePlaceholder}
                  required
                />
              </label>

              <label className="field">
                <span>Ciudad</span>
                <input
                  type="text"
                  value={clubForm.city}
                  onChange={(e) =>
                    setClubForm((prev) => ({ ...prev, city: e.target.value }))
                  }
                  placeholder="Ej. Ciudad de México"
                  required
                />
              </label>

              <label className="field">
                <span>Dirección del recinto (opcional)</span>
                <input
                  type="text"
                  value={clubForm.stadiumAddress}
                  onChange={(e) =>
                    setClubForm((prev) => ({
                      ...prev,
                      stadiumAddress: e.target.value,
                    }))
                  }
                  placeholder="Ej. Av. Estadio Olímpico 450, CDMX"
                />
              </label>

              <label className="field">
                <span>Evento / Partido / Función activa</span>
                <input
                  type="text"
                  value={clubForm.eventName}
                  onChange={(e) =>
                    setClubForm((prev) => ({ ...prev, eventName: e.target.value }))
                  }
                  placeholder={formSportMeta.eventPlaceholder}
                  required
                />
              </label>

              <label className="field">
                <span>Fecha y hora</span>
                <input
                  type="text"
                  value={clubForm.eventDate}
                  onChange={(e) =>
                    setClubForm((prev) => ({ ...prev, eventDate: e.target.value }))
                  }
                  required
                />
              </label>

              <label className="field">
                <span>Color primario ({clubForm.primaryColor})</span>
                <input
                  type="color"
                  value={clubForm.primaryColor}
                  onChange={(e) =>
                    setClubForm((prev) => ({ ...prev, primaryColor: e.target.value }))
                  }
                />
              </label>

              <label className="field">
                <span>Color de acento ({clubForm.accentColor})</span>
                <input
                  type="color"
                  value={clubForm.accentColor}
                  onChange={(e) =>
                    setClubForm((prev) => ({ ...prev, accentColor: e.target.value }))
                  }
                />
              </label>

              <label className="field">
                <span>Correo de soporte / taquilla (opcional)</span>
                <input
                  type="email"
                  value={clubForm.supportEmail}
                  onChange={(e) =>
                    setClubForm((prev) => ({
                      ...prev,
                      supportEmail: e.target.value,
                    }))
                  }
                  placeholder="taquilla@tuclub.mx"
                />
              </label>

              <label className="field">
                <span>Sitio web oficial (opcional)</span>
                <input
                  type="url"
                  value={clubForm.websiteUrl}
                  onChange={(e) =>
                    setClubForm((prev) => ({
                      ...prev,
                      websiteUrl: e.target.value,
                    }))
                  }
                  placeholder="https://tuclub.mx"
                />
              </label>

              <label className="field">
                <span>Red social del club (opcional)</span>
                <input
                  type="text"
                  value={clubForm.socialHandle}
                  onChange={(e) =>
                    setClubForm((prev) => ({
                      ...prev,
                      socialHandle: e.target.value,
                    }))
                  }
                  placeholder="@TuClubFC"
                />
              </label>

              <label className="field admin-form-full">
                <span>Eslogan de la tienda del recinto</span>
                <input
                  type="text"
                  value={clubForm.tagline}
                  onChange={(e) =>
                    setClubForm((prev) => ({ ...prev, tagline: e.target.value }))
                  }
                  required
                />
              </label>
            </div>

            <div className="checkout-summary-action" style={{ justifyContent: 'flex-end' }}>
              {clubFormMode === 'create' ? (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setClubFormMode('edit');
                    syncFormToActiveClub();
                  }}
                >
                  Cancelar
                </button>
              ) : null}
              <button
                type="submit"
                className="btn-primary"
                disabled={savingBranding || uploadingLogo}
              >
                {savingBranding
                  ? 'Guardando...'
                  : clubFormMode === 'create'
                    ? 'Registrar y activar recinto'
                    : 'Guardar configuración'}
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
