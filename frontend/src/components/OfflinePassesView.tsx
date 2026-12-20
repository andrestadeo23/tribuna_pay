import {
  getSectionLabel,
  inferOrderSection,
  type ClubProfile,
  type OfflinePassRecord,
} from '../types/api';
import { QrCodeImage } from './QrCodeImage';

interface OfflinePassesViewProps {
  club: ClubProfile;
  passes: OfflinePassRecord[];
  isOnline: boolean;
  onSendToScanner: (token: string) => void;
}

export function OfflinePassesView({
  club,
  passes,
  isOnline,
  onSendToScanner,
}: OfflinePassesViewProps) {
  return (
    <div className="passes-section">
      <div className="section-header">
        <div>
          <h2>📱 Mis Pases Digitales — {club.stadiumName}</h2>
          <p className="muted">
            Tus boletos, pedidos de barra y compras de souvenirs firmados (HMAC-SHA256) viven en
            este dispositivo. Activa modo avión y seguirán listos en puerta, barra o tienda oficial.
          </p>
        </div>
        <span className={`connectivity-pill ${isOnline ? 'online' : 'offline'}`}>
          {isOnline ? '🟢 En línea' : '✈️ Modo Offline (caché local activa)'}
        </span>
      </div>

      {passes.length === 0 ? (
        <div className="empty-state">
          <p>Aún no tienes pases pagados guardados en este dispositivo.</p>
          <p className="muted">
            Compra entradas, alimentos y bebidas o souvenirs del club con CoDi para generar tu pase
            QR offline.
          </p>
        </div>
      ) : (
        <div className="passes-grid">
          {passes.map((pass) => {
            const section = inferOrderSection(pass);
            const secMeta = getSectionLabel(section);
            return (
              <article key={pass.orderId} className="pass-card">
                <div className="pass-card-header">
                  <span className="category-pill">
                    {secMeta.icon} {secMeta.shortLabel}
                  </span>
                  <span className={`status-badge status-${pass.status.toLowerCase()}`}>
                    {pass.status}
                  </span>
                </div>

                <h3>{pass.customerName}</h3>
                {pass.eventName ? (
                  <p className="muted" style={{ fontSize: '0.8rem', marginBottom: '0.4rem' }}>
                    📅 {pass.eventName}
                  </p>
                ) : null}
                <ul className="pass-items">
                  {pass.items.map((item) => (
                    <li key={item.catalogItemId}>
                      {item.quantity}x {item.name}
                    </li>
                  ))}
                </ul>

                <QrCodeImage
                  value={pass.redemptionToken}
                  size={190}
                  label={`Orden ${pass.orderId.slice(0, 8).toUpperCase()}`}
                />

                <div className="pass-footer">
                  <strong className="price">${pass.totalAmount.toFixed(2)} MXN</strong>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => onSendToScanner(pass.redemptionToken)}
                  >
                    Validar en Escáner →
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
