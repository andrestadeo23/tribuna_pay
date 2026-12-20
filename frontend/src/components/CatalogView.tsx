import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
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
  const { tx } = useI18n();
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [customerName, setCustomerName] = useState(() => tx('Aficionado', 'Fan'));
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
          title: `🎟️ ${tx('Entradas Oficiales', 'Official Tickets')} — ${club.stadiumName}`,
          subtitle: tx(
            `Compra tus boletos de ${club.clubName} con CoDi 0% comisión y guarda tu pase QR offline.`,
            `Buy your ${club.clubName} tickets with 0% fee via CoDi and save your QR pass offline.`
          ),
          cta: tx('Comprar Entradas con CoDi', 'Buy Tickets with CoDi'),
        }
      : section === 'SOUVENIR'
        ? {
            title: `🧣 ${tx('Tienda Oficial de Souvenirs', 'Official Merch Store')} — ${club.clubName}`,
            subtitle: tx(
              'Indumentaria, accesorios y coleccionables oficiales del evento. Paga con CoDi y recoge sin fila con tu QR.',
              'Official event apparel, gear, and collectibles. Pay with CoDi and skip the line with your QR pass.'
            ),
            cta: tx('Pagar Souvenirs con CoDi', 'Pay Merch with CoDi'),
          }
        : {
            title: `🍺 ${tx('Alimentos y Bebidas — Barra Express', 'Food & Drinks — Express Bar')}`,
            subtitle: tx(
              'Pide desde tu lugar sin perderte la acción; cobro idempotente a prueba de señal débil.',
              'Order from your seat without missing the action; idempotent checkout built for weak venue signal.'
            ),
            cta: tx('Ordenar con CoDi', 'Order with CoDi'),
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
        <div className="filter-pills" role="group" aria-label={tx('Filtrar por categoría', 'Filter by category')}>
          <button
            type="button"
            className={`filter-pill ${selectedCategory === 'ALL' ? 'active' : ''}`}
            onClick={() => setSelectedCategory('ALL')}
          >
            {tx('Todas', 'All')} ({items.length})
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
          <p>{tx('No hay artículos publicados en esta sección todavía.', 'No items published in this section yet.')}</p>
          <p className="muted">
            {tx(
              'Puedes agregar productos en cualquier momento desde el Panel Organizador.',
              'You can add items anytime from the Organizer Panel.'
            )}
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
                    <span className="badge-soldout">{tx('Agotado', 'Sold out')}</span>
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
                      {isSoldOut
                        ? tx('Sin existencias', 'Out of stock')
                        : `${tx('Disponibles', 'Available')}: ${item.stock}`}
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
            🛒 {totalCount}{' '}
            {totalCount === 1
              ? tx('artículo', 'item')
              : tx('artículos', 'items')}
          </span>
          <strong>
            ${total.toFixed(2)} MXN · {tx('Pagar', 'Checkout')} ↓
          </strong>
        </button>
      ) : null}

      <form ref={checkoutFormRef} className="checkout-bar" onSubmit={handleSubmit}>
        <div className="checkout-row">
          <label className="field">
            <span>{tx('Nombre del titular / aficionado', 'Pass holder / fan name')}</span>
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={tx('Ej. Andrea López', 'e.g. Alex Rivera')}
              required
              minLength={2}
            />
          </label>

          <div className="checkout-summary-action">
            <div>
              <span className="muted">
                {totalCount > 0
                  ? `${totalCount} ${totalCount === 1 ? tx('artículo', 'item') : tx('artículos', 'items')} · ${tx('CoDi 0% comisión', 'CoDi 0% fee')}`
                  : tx('Selecciona artículos para pagar', 'Select items to checkout')}
              </span>
              <div className="total-amount">${total.toFixed(2)} MXN</div>
            </div>
            <button
              type="submit"
              className="btn-primary"
              disabled={selectedItems.length === 0 || submitting}
            >
              {submitting
                ? tx('Generando cobro CoDi...', 'Creating CoDi charge...')
                : sectionCopy.cta}
            </button>
          </div>
        </div>

        <details className="tech-details">
          <summary>
            🛡️ {tx('Protección anti-duplicados (Idempotency-Key activa)', 'Duplicate-charge protection (Active Idempotency-Key)')}
          </summary>
          <div className="idemp-box">
            <div>
              <span className="idemp-label">
                {tx(
                  'Llave UUID v4 enviada en cada reintento de compra',
                  'UUID v4 key sent on every checkout retry'
                )}
              </span>
              <code className="idemp-code">{activeIdempotencyKey}</code>
            </div>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={onRotateIdempotencyKey}
              title={tx('Generar nueva intención de compra', 'Generate new purchase intent')}
            >
              {tx('Rotar llave', 'Rotate key')}
            </button>
          </div>
        </details>
      </form>
    </div>
  );
}
