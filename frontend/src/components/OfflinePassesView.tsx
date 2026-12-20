import { useI18n } from '../i18n';
import {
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
  const { tx, sectionLabel } = useI18n();
  return (
    <div className="passes-section">
      <div className="section-header">
        <div>
          <h2>
            📱 {tx('Mis Pases Digitales', 'My Digital Passes')} — {club.stadiumName}
          </h2>
          <p className="muted">
            {tx(
              'Tus boletos, pedidos de barra y compras de souvenirs firmados (HMAC-SHA256) viven en este dispositivo. Activa modo avión y seguirán listos en puerta, barra o tienda oficial.',
              'Your cryptographically signed tickets, concessions, and merch passes (HMAC-SHA256) are stored locally on this device. Even in airplane mode, they remain ready at the gate, bar, or store.'
            )}
          </p>
        </div>
        <span className={`connectivity-pill ${isOnline ? 'online' : 'offline'}`}>
          {isOnline
            ? `🟢 ${tx('En línea', 'Online')}`
            : `✈️ ${tx('Modo Offline (caché local activa)', 'Offline Mode (local cache active)')}`}
        </span>
      </div>

      {passes.length === 0 ? (
        <div className="empty-state">
          <p>
            {tx(
              'Aún no tienes pases pagados guardados en este dispositivo.',
              'You do not have any paid passes saved on this device yet.'
            )}
          </p>
          <p className="muted">
            {tx(
              'Compra entradas, alimentos y bebidas o souvenirs con CoDi para generar tu pase QR offline.',
              'Buy tickets, food & drinks, or merch with CoDi to generate your offline QR pass.'
            )}
          </p>
        </div>
      ) : (
        <div className="passes-grid">
          {passes.map((pass) => {
            const section = inferOrderSection(pass);
            const secMeta = sectionLabel(section);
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
                    {tx('Validar en Escáner →', 'Validate in Scanner →')}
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
