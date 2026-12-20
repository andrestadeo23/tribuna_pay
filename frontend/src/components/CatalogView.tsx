import { useEffect, useMemo, useRef, useState } from 'react';
import type { CatalogItem, CatalogSection, ClubProfile } from '../types/api';

interface CatalogViewProps {
  section: CatalogSection;
  club: ClubProfile;
  items: CatalogItem[];
  activeIdempotencyKey: string;
  submitting: boolean;
  onRotateIdempotencyKey: () => void;
  onCheckout: (input: {
    customerName: string;
    items: Array<{ catalogItemId: string; quantity: number }>;
  }) => void;
}

export function CatalogView({
  section,
  club,
  items,
  activeIdempotencyKey,
  submitting,
  onRotateIdempotencyKey,
  onCheckout,
}: CatalogViewProps) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [customerName, setCustomerName] = useState('Aficionado');
  const checkoutFormRef = useRef<HTMLFormElement | null>(null);

  // Al cambiar de sección (Entradas / Alimentos / Souvenirs) limpiamos selección y filtro
  useEffect(() => {
    setQuantities({});
    setSelectedCategory('ALL');
  }, [section]);

  // Si cambia el stock tras una compra o actualización, ajustamos cantidades seleccionadas
  useEffect(() => {
    setQuantities((prev) => {
      let changed = false;
      const next: Record<string, number> = {};
      for (const [id, qty] of Object.entries(prev)) {
        const found = items.find((i) => i.id === id);
        if (!found) {
          changed = true;
          continue;
        }
        const maxQty =
          typeof found.stock === 'number' ? Math.min(10, found.stock) : 10;
        const clamped = Math.max(0, Math.min(maxQty, qty));
        if (clamped !== qty) changed = true;
        if (clamped > 0) next[id] = clamped;
      }
      return changed ? next : prev;
    });
  }, [items]);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(items.map((item) => item.category)));
    return unique;
  }, [items]);

  const visibleItems = useMemo(() => {
    if (selectedCategory === 'ALL') return items;
    return items.filter((item) => item.category === selectedCategory);
  }, [items, selectedCategory]);

  const updateQty = (item: CatalogItem, delta: number) => {
    const maxQty =
      typeof item.stock === 'number' ? Math.min(10, item.stock) : 10;
    setQuantities((prev) => {
      const next = Math.max(0, Math.min(maxQty, (prev[item.id] ?? 0) + delta));
      const copy = { ...prev };
      if (next === 0) {
        delete copy[item.id];
      } else {
        copy[item.id] = next;
      }
      return copy;
    });
  };

  const selectedItems = useMemo(() => {
    return items
      .filter((item) => (quantities[item.id] ?? 0) > 0)
      .map((item) => ({
        item,
        quantity: quantities[item.id] ?? 0,
      }));
  }, [items, quantities]);

  const totalCount = useMemo(
    () => selectedItems.reduce((sum, entry) => sum + entry.quantity, 0),
    [selectedItems]
  );

  const total = useMemo(
    () =>
      selectedItems.reduce(
        (sum, entry) => sum + entry.item.price * entry.quantity,
        0
      ),
    [selectedItems]
  );

  const sectionCopy =
    section === 'TICKET'
      ? {
          title: `🎟️ Entradas Oficiales — ${club.stadiumName}`,
          subtitle: `Compra tus boletos de ${club.clubName} con CoDi 0% comisión y guarda tu pase QR offline.`,
          cta: 'Comprar Entradas con CoDi',
        }
      : section === 'SOUVENIR'
        ? {
            title: `🧣 Tienda Oficial de Souvenirs — ${club.clubName}`,
            subtitle:
              'Indumentaria, accesorios y coleccionables oficiales del evento. Paga con CoDi y recoge sin fila con tu QR.',
            cta: 'Pagar Souvenirs con CoDi',
          }
        : {
            title: `🍺 Alimentos y Bebidas — Barra Express`,
            subtitle:
              'Pide desde tu lugar sin perderte la acción; cobro idempotente a prueba de señal débil.',
            cta: 'Ordenar con CoDi',
          };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedItems.length === 0 || !customerName.trim()) return;

    onCheckout({
      customerName: customerName.trim(),
      items: selectedItems.map((entry) => ({
        catalogItemId: entry.item.id,
        quantity: entry.quantity,
      })),
    });
  };

  return (
    <div className="catalog-section">
      <div className="section-header">
        <div>
          <h2>{sectionCopy.title}</h2>
          <p className="muted">{sectionCopy.subtitle}</p>
        </div>
      </div>

      {categories.length > 1 ? (
        <div className="filter-pills" role="group" aria-label="Filtrar por categoría">
          <button
            type="button"
            className={`filter-pill ${selectedCategory === 'ALL' ? 'active' : ''}`}
            onClick={() => setSelectedCategory('ALL')}
          >
            Todas ({items.length})
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`filter-pill ${selectedCategory === cat ? 'active' : ''}`}
              onClick={() => setSelectedCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      ) : null}

      {visibleItems.length === 0 ? (
        <div className="empty-state">
          <p>No hay artículos publicados en esta sección todavía.</p>
          <p className="muted">
            Puedes agregar productos en cualquier momento desde el Panel del Club.
          </p>
        </div>
      ) : (
        <div className="cards-grid">
          {visibleItems.map((item) => {
            const qty = quantities[item.id] ?? 0;
            const isSoldOut = typeof item.stock === 'number' && item.stock <= 0;
            const maxQty =
              typeof item.stock === 'number' ? Math.min(10, item.stock) : 10;
            return (
              <article
                key={item.id}
                className={`item-card ${qty > 0 ? 'selected' : ''} ${isSoldOut ? 'sold-out' : ''}`}
              >
                <div className="item-card-top">
                  <span className="category-pill">{item.category}</span>
                  {isSoldOut ? (
                    <span className="badge-soldout">Agotado</span>
                  ) : item.badge ? (
                    <span className="badge-accent">{item.badge}</span>
                  ) : null}
                </div>
                <h3>{item.name}</h3>
                <p className="item-desc">{item.description}</p>

                <div className="item-meta-row">
                  {item.meta?.gate ? (
                    <span className="meta-chip">🚪 {item.meta.gate}</span>
                  ) : null}
                  {item.meta?.pickup ? (
                    <span className="meta-chip">📍 {item.meta.pickup}</span>
                  ) : null}
                  {item.meta?.prepTime ? (
                    <span className="meta-chip">⏱️ {item.meta.prepTime}</span>
                  ) : null}
                  {item.meta?.sizes ? (
                    <span className="meta-chip">👕 {item.meta.sizes}</span>
                  ) : null}
                  {typeof item.stock === 'number' ? (
                    <span
                      className={`meta-chip ${isSoldOut ? 'meta-chip-soldout' : ''}`}
                    >
                      {isSoldOut ? 'Sin existencias' : `Disponibles: ${item.stock}`}
                    </span>
                  ) : null}
                </div>

                <div className="item-footer">
                  <strong className="price">${item.price.toFixed(2)} MXN</strong>
                  <div className="qty-controls">
                    <button
                      type="button"
                      className="btn-icon"
                      onClick={() => updateQty(item, -1)}
                      disabled={qty === 0}
                      aria-label={`Quitar ${item.name}`}
                    >
                      −
                    </button>
                    <span className="qty-value">{qty}</span>
                    <button
                      type="button"
                      className="btn-icon"
                      onClick={() => updateQty(item, 1)}
                      disabled={isSoldOut || qty >= maxQty}
                      aria-label={`Agregar ${item.name}`}
                    >
                      +
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {totalCount > 0 ? (
        <button
          type="button"
          className="mobile-cart-fab"
          onClick={() =>
            checkoutFormRef.current?.scrollIntoView({
              behavior: 'smooth',
              block: 'center',
            })
          }
        >
          <span>
            🛒 {totalCount} {totalCount === 1 ? 'artículo' : 'artículos'}
          </span>
          <strong>${total.toFixed(2)} MXN · Pagar ↓</strong>
        </button>
      ) : null}

      <form ref={checkoutFormRef} className="checkout-bar" onSubmit={handleSubmit}>
        <div className="checkout-row">
          <label className="field">
            <span>Nombre del titular / aficionado</span>
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Ej. Andrea López"
              required
              minLength={2}
            />
          </label>

          <div className="checkout-summary-action">
            <div>
              <span className="muted">
                {totalCount > 0
                  ? `${totalCount} ${totalCount === 1 ? 'artículo' : 'artículos'} · CoDi 0% comisión`
                  : 'Selecciona artículos para pagar'}
              </span>
              <div className="total-amount">${total.toFixed(2)} MXN</div>
            </div>
            <button
              type="submit"
              className="btn-primary"
              disabled={selectedItems.length === 0 || submitting}
            >
              {submitting ? 'Generando cobro CoDi...' : sectionCopy.cta}
            </button>
          </div>
        </div>

        <details className="tech-details">
          <summary>
            🛡️ Protección anti-duplicados (Idempotency-Key activa)
          </summary>
          <div className="idemp-box">
            <div>
              <span className="idemp-label">
                Llave UUID v4 enviada en cada reintento de compra
              </span>
              <code className="idemp-code">{activeIdempotencyKey}</code>
            </div>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={onRotateIdempotencyKey}
              title="Generar nueva intención de compra"
            >
              Rotar llave
            </button>
          </div>
        </details>
      </form>
    </div>
  );
}
