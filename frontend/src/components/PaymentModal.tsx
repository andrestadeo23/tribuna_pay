import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import {
  fetchOrderStatus,
  simulatePeyWebhook,
} from '../services/apiClient';
import {
  inferOrderSection,
  type ClubProfile,
  type OrderDTO,
  type SimulateWebhookResult,
} from '../types/api';
import { QrCodeImage } from './QrCodeImage';

interface PaymentModalProps {
  order: OrderDTO;
  club: ClubProfile;
  replayedFromRedis: boolean;
  onOrderUpdated: (order: OrderDTO) => void;
  onRetrySameKey: () => Promise<void>;
  onOpenPasses: () => void;
  onClose: () => void;
}

export function PaymentModal({
  order,
  club,
  replayedFromRedis,
  onOrderUpdated,
  onRetrySameKey,
  onOpenPasses,
  onClose,
}: PaymentModalProps) {
  const { tx, sectionLabel } = useI18n();
  const [simulating, setSimulating] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [simFeedback, setSimFeedback] = useState<string | null>(null);
  const [simDetails, setSimDetails] = useState<SimulateWebhookResult | null>(null);

  const section = inferOrderSection(order);
  const sectionMeta = sectionLabel(section);

  // Polling suave mientras esté pendiente de pago
  useEffect(() => {
    if (order.status !== 'PENDING_PAYMENT') return;

    const timer = window.setInterval(() => {
      void fetchOrderStatus(order.id)
        .then((latest) => {
          if (latest.status !== order.status) {
            onOrderUpdated(latest);
          }
        })
        .catch(() => undefined);
    }, 3000);

    return () => window.clearInterval(timer);
  }, [order.id, order.status, onOrderUpdated]);

  const handleSimulate = async (
    outcome: 'approved' | 'rejected' | 'expired',
    simulateDuplicate = false
  ) => {
    setSimulating(true);
    setSimFeedback(null);
    try {
      const result = await simulatePeyWebhook({
        orderId: order.id,
        outcome,
        simulateDuplicate,
      });
      setSimDetails(result);
      if (result.firstDelivery.order) {
        onOrderUpdated(result.firstDelivery.order);
      }
      if (simulateDuplicate && result.duplicateDelivery) {
        setSimFeedback(
          `Webhook firmado (${result.firstDelivery.providerEventId}): 1ra entrega duplicate=${String(result.firstDelivery.duplicate)}, 2da entrega duplicate=${String(result.duplicateDelivery.duplicate)} (ignorado de forma segura).`
        );
      } else {
        setSimFeedback(
          `Webhook Pey simulado: ${outcome.toUpperCase()} (firma HMAC verificada: ${result.signatureVerified ? 'OK' : 'FAIL'}).`
        );
      }
    } catch (error) {
      setSimFeedback(
        error instanceof Error ? error.message : 'Error al simular webhook.'
      );
    } finally {
      setSimulating(false);
    }
  };

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await onRetrySameKey();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <div className="item-meta-row">
              <span className="category-pill">
                {sectionMeta.icon} {sectionMeta.label}
              </span>
              <span className={`status-badge status-${order.status.toLowerCase()}`}>
                {order.status}
              </span>
            </div>
            <h3>
              {club.shortName} — ${order.totalAmount.toFixed(2)} MXN
            </h3>
            <p className="muted" style={{ fontSize: '0.82rem', marginTop: '0.2rem' }}>
              {order.items.map((item) => `${item.quantity}x ${item.name}`).join(' · ')}
            </p>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Cerrar"
          >
            ✕
          </button>
        </div>

        {replayedFromRedis ? (
          <div className="alert-info">
            🛡️ <strong>{tx('Idempotencia Redis verificada:', 'Redis idempotency verified:')}</strong>{' '}
            {tx(
              'respuesta devuelta desde caché (X-Idempotency-Replayed: true) sin volver a invocar la API de Pey ni duplicar el cobro.',
              'response replayed from cache (X-Idempotency-Replayed: true) without calling Pey again or duplicating the charge.'
            )}
          </div>
        ) : null}

        {order.status === 'PENDING_PAYMENT' && order.codiPayload ? (
          <div className="qr-stage">
            <QrCodeImage
              value={order.codiPayload}
              size={215}
              label={tx(
                `Escanea con tu app bancaria CoDi para pagar a ${club.clubName}`,
                `Scan with your CoDi banking app to pay ${club.clubName}`
              )}
            />
          </div>
        ) : null}

        {order.status === 'PAID' && order.redemptionToken ? (
          <div className="paid-banner">
            <div className="alert-success">
              ✅ <strong>{tx('¡Pago CoDi confirmado!', 'CoDi payment confirmed!')}</strong>{' '}
              {tx(
                `Tu pase QR firmado ya está guardado en caché local para mostrarse en ${club.stadiumName} incluso sin internet.`,
                `Your signed QR pass is saved in local cache for ${club.stadiumName}, ready even offline.`
              )}
            </div>
            <QrCodeImage
              value={order.redemptionToken}
              size={200}
              label={tx('Pase Digital Firmado (Offline-Ready)', 'Signed Digital Pass (Offline-Ready)')}
            />
            <button type="button" className="btn-primary" onClick={onOpenPasses}>
              {tx('Ver en Mis Pases Offline', 'View in My Offline Passes')}
            </button>
          </div>
        ) : null}

        <details className="demo-drawer">
          <summary>
            🧪{' '}
            {tx(
              'Modo Demo y Diagnóstico Técnico (Idempotencia + Simulador Webhook Pey)',
              'Demo Mode & Technical Diagnostics (Idempotency + Pey Webhook Simulator)'
            )}
          </summary>
          <div className="demo-drawer-body">
            <div className="order-meta-grid">
              <div>
                <span className="meta-label">Order ID</span>
                <code>{order.id}</code>
              </div>
              <div>
                <span className="meta-label">Pey Charge ID</span>
                <code>{order.peyChargeId ?? '—'}</code>
              </div>
              <div>
                <span className="meta-label">Idempotency-Key</span>
                <code>{order.idempotencyKey}</code>
              </div>
            </div>

            <div className="demo-actions">
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={retrying}
                onClick={handleRetry}
              >
                {retrying
                  ? 'Reenviando...'
                  : '🔁 Probar Doble Clic (misma Idempotency-Key)'}
              </button>
              <button
                type="button"
                className="btn-success btn-sm"
                disabled={simulating}
                onClick={() => void handleSimulate('approved', false)}
              >
                ✅ Simular Pago Aprobado
              </button>
              <button
                type="button"
                className="btn-success-outline btn-sm"
                disabled={simulating}
                onClick={() => void handleSimulate('approved', true)}
              >
                ⚡ Aprobar + Webhook Duplicado
              </button>
              <button
                type="button"
                className="btn-danger-outline btn-sm"
                disabled={simulating || order.status === 'PAID'}
                onClick={() => void handleSimulate('rejected', false)}
              >
                ❌ Simular Rechazo
              </button>
            </div>
            {simFeedback ? <p className="sim-feedback">{simFeedback}</p> : null}
            {simDetails ? (
              <details className="sim-json">
                <summary>Ver respuesta del simulador HMAC</summary>
                <pre>{JSON.stringify(simDetails, null, 2)}</pre>
              </details>
            ) : null}
          </div>
        </details>
      </div>
    </div>
  );
}
