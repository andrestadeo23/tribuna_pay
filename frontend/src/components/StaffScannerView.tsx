import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { ApiClientError, redeemPassToken } from '../services/apiClient';
import {
  inferOrderSection,
  type ClubProfile,
  type OfflinePassRecord,
  type RedeemResponse,
} from '../types/api';

interface StaffScannerViewProps {
  club: ClubProfile;
  initialToken: string;
  savedPasses: OfflinePassRecord[];
  onRedeemed: (orderId: string, redeemedAt: string | null) => void;
}

export function StaffScannerView({
  club,
  initialToken,
  savedPasses,
  onRedeemed,
}: StaffScannerViewProps) {
  const { tx, sectionLabel } = useI18n();
  const [token, setToken] = useState(initialToken);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState<RedeemResponse | null>(null);
  const [errorState, setErrorState] = useState<{
    code: string;
    message: string;
    status: number;
  } | null>(null);

  useEffect(() => {
    if (initialToken) {
      setToken(initialToken);
      setSuccess(null);
      setErrorState(null);
    }
  }, [initialToken]);

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;

    setLoading(true);
    setSuccess(null);
    setErrorState(null);

    try {
      const result = await redeemPassToken(token.trim());
      setSuccess(result);
      onRedeemed(result.order.id, result.order.redeemedAt);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorState({
          code: error.code,
          message: error.message,
          status: error.status,
        });
      } else {
        setErrorState({
          code: 'NETWORK_ERROR',
          message: 'No se pudo conectar con el backend para validar el pase.',
          status: 0,
        });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="scanner-section">
      <div className="section-header">
        <div>
          <h2>
            🛡️ {tx('Escáner Operativo', 'Staff QR Scanner')} — {club.stadiumName}
          </h2>
          <p className="muted">
            {tx(
              'Control atómico de acceso y entrega para Puertas, Barra Express y Tienda de Souvenirs (PAID → REDEEMED). Cualquier segundo escaneo es bloqueado al instante con 409 ALREADY_REDEEMED.',
              'Atomic access & fulfillment validation for Gates, Express Bar, and Merch Store (PAID → REDEEMED). Any duplicate scan is blocked immediately with 409 ALREADY_REDEEMED.'
            )}
          </p>
        </div>
      </div>

      {savedPasses.length > 0 ? (
        <div className="quick-picks">
          <span className="muted">
            {tx(
              'Cargar QR desde pases guardados en este dispositivo:',
              'Load QR from passes saved on this device:'
            )}
          </span>
          <div className="quick-pick-list">
            {savedPasses.map((pass) => {
              const secMeta = sectionLabel(inferOrderSection(pass));
              return (
                <button
                  key={pass.orderId}
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => {
                    setToken(pass.redemptionToken);
                    setSuccess(null);
                    setErrorState(null);
                  }}
                >
                  {secMeta.icon} {pass.orderId.slice(0, 8).toUpperCase()} ({pass.status})
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <form className="scanner-form" onSubmit={handleRedeem}>
        <label className="field">
          <span>{tx('Token QR firmado (TP1....)', 'Signed QR Token (TP1....)')}</span>
          <textarea
            rows={4}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={tx(
              'Pega aquí el token QR escaneado en puerta, barra o tienda oficial...',
              'Paste the QR token scanned at the gate, bar, or merch store...'
            )}
            required
          />
        </label>
        <button type="submit" className="btn-primary" disabled={loading || !token.trim()}>
          {loading
            ? tx('Validando atómicamente...', 'Validating atomically...')
            : tx('Validar y Canjear QR', 'Validate & Redeem QR')}
        </button>
      </form>

      {success ? (
        <div className="redeem-result redeem-ok">
          <h3>
            ✅{' '}
            {tx(
              'ACCESO / ENTREGA AUTORIZADA (PAID → REDEEMED)',
              'ACCESS / FULFILLMENT APPROVED (PAID → REDEEMED)'
            )}
          </h3>
          <p>
            <strong>{tx('Recinto', 'Venue')}:</strong> {club.stadiumName} ({club.clubName})
          </p>
          <p>
            <strong>{tx('Titular', 'Holder')}:</strong> {success.order.customerName}
          </p>
          <p>
            <strong>{tx('Contenido', 'Items')}:</strong> {success.verifiedClaims.itemsSummary}
          </p>
          <p>
            <strong>{tx('Canjeado a las', 'Redeemed at')}:</strong>{' '}
            {success.order.redeemedAt
              ? new Date(success.order.redeemedAt).toLocaleTimeString()
              : tx('Ahora', 'Now')}
          </p>
          <p className="muted">
            {tx(
              'Vuelve a presionar «Validar y Canjear QR» para demostrar el bloqueo instantáneo contra reutilización.',
              'Click "Validate & Redeem QR" again to demonstrate instant replay protection.'
            )}
          </p>
        </div>
      ) : null}

      {errorState ? (
        <div className="redeem-result redeem-blocked">
          <h3>
            🚫 {tx('RECHAZADO', 'REJECTED')} ({errorState.status || 'ERR'} — {errorState.code})
          </h3>
          <p>{errorState.message}</p>
        </div>
      ) : null}
    </div>
  );
}
