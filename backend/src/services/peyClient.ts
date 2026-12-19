import crypto from 'node:crypto';
import { env } from '../config/env.js';
import type { OrderType } from '../types/domain.js';

export interface CreateCodiChargeInput {
  orderId: string;
  idempotencyKey: string;
  amount: number;
  concept: string;
  customerName: string;
  orderType: OrderType;
  expiresInSeconds: number;
  customerPhone?: string;
}

export interface CreateCodiChargeResult {
  peyChargeId: string;
  folioCodi: string;
  codiPayload: string;
  status: 'PENDING_PAYMENT';
  expiresAt: string;
  mode: 'live' | 'mock';
}

export interface PeyChargeStatusResult {
  peyChargeId: string;
  status: 'PENDING_PAYMENT' | 'PAID' | 'FAILED' | 'EXPIRED';
  folioCodi?: string;
  paidAt?: string;
}

export interface StandardWebhookHeaders {
  webhookId?: string;
  webhookTimestamp?: string;
  webhookSignature?: string;
  legacySignature?: string;
}

export class PeyClientError extends Error {
  public readonly statusCode: number;
  public readonly providerBody?: unknown;

  constructor(message: string, statusCode = 502, providerBody?: unknown) {
    super(message);
    this.name = 'PeyClientError';
    this.statusCode = statusCode;
    this.providerBody = providerBody;
  }
}

export interface PeyClientConfig {
  baseUrl: string;
  apiKey: string;
  webhookSecret: string;
  mockMode: boolean;
  timeoutMs?: number;
  webhookMaxSkewSeconds?: number;
}

/**
 * Sanitiza concepto para CoDi/Banxico (máximo 40 caracteres alfanuméricos/espacios).
 */
function sanitizeCodiConcept(raw: string): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 #\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'Compra TribunaPay').slice(0, 40);
}

/**
 * Genera una referencia numérica de 7 dígitos (estándar SPEI/CoDi `numRef`).
 */
function generateNumericRef(orderId: string): string {
  const hex = crypto
    .createHash('sha256')
    .update(orderId)
    .digest('hex')
    .slice(0, 8);
  const num = (Number.parseInt(hex, 16) % 9_000_000) + 1_000_000;
  return String(num);
}

/**
 * Decodifica el secreto de Standard Webhooks (`whsec_<base64>`) o usa UTF-8 en desarrollo.
 */
function decodeWebhookSecret(secret: string): Buffer {
  const trimmed = secret.trim();
  if (trimmed.startsWith('whsec_')) {
    return Buffer.from(trimmed.slice('whsec_'.length), 'base64');
  }
  return Buffer.from(trimmed, 'utf8');
}

/**
 * Cliente oficial para la API CoDi de Pey (`https://api.pey.mx`).
 * - Crea cobros QR en `POST /codi/qr` con `Authorization: Bearer <PEY_API_KEY>`.
 * - Valida firmas bajo la especificación **Standard Webhooks** (`webhook-id`, `webhook-timestamp`,
 *   `webhook-signature` con secreto `whsec_...`) y mantiene compatibilidad con `X-Pey-Signature` en dev.
 * - Soporta `mockMode` para pruebas sin credenciales activas.
 */
export class PeyClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly webhookSecret: string;
  private readonly mockMode: boolean;
  private readonly timeoutMs: number;
  private readonly webhookMaxSkewSeconds: number;

  constructor(config?: Partial<PeyClientConfig>) {
    this.baseUrl = (config?.baseUrl ?? env.peyApiBaseUrl).replace(/\/+$/, '');
    this.apiKey = config?.apiKey ?? env.peyApiKey;
    this.webhookSecret = config?.webhookSecret ?? env.peyWebhookSecret;
    this.mockMode = config?.mockMode ?? env.peyMockMode;
    this.timeoutMs = config?.timeoutMs ?? 10_000;
    this.webhookMaxSkewSeconds =
      config?.webhookMaxSkewSeconds ?? env.webhookMaxSkewSeconds;
  }

  public isMockMode(): boolean {
    return this.mockMode;
  }

  /**
   * Crea un código QR dinámico CoDi mediante `POST https://api.pey.mx/codi/qr`.
   */
  public async createCodiCharge(
    input: CreateCodiChargeInput
  ): Promise<CreateCodiChargeResult> {
    if (this.mockMode) {
      return this.createMockCodiCharge(input);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const numRef = generateNumericRef(input.orderId);
    const concept = sanitizeCodiConcept(input.concept);
    // Pey exige expiration = 0 o al menos 360 segundos (6 minutos)
    const peyExpiration =
      input.expiresInSeconds <= 0 ? 0 : Math.max(360, input.expiresInSeconds);

    try {
      const response = await fetch(`${this.baseUrl}/codi/qr`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          'Idempotency-Key': input.idempotencyKey,
        },
        body: JSON.stringify({
          amount: Number(input.amount.toFixed(2)),
          concept,
          expiration: peyExpiration,
          numRef,
        }),
        signal: controller.signal,
      });

      const body = (await response.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;

      if (!response.ok) {
        if (!env.isProduction) {
          console.warn(
            `[PeyClient] POST /codi/qr respondió HTTP ${response.status}:`,
            JSON.stringify(body)
          );
        }
        const nestedErr =
          body.error && typeof body.error === 'object'
            ? (body.error as Record<string, unknown>)
            : null;
        const providerMsg =
          typeof nestedErr?.message === 'string'
            ? `: ${nestedErr.message}`
            : typeof body.message === 'string'
              ? `: ${body.message}`
              : typeof body.error === 'string'
                ? `: ${body.error}`
                : !env.isProduction && Object.keys(body).length > 0
                  ? `: ${JSON.stringify(body)}`
                  : '';
        throw new PeyClientError(
          `Pey API rechazó la creación del QR CoDi (HTTP ${response.status})${providerMsg}`,
          response.status >= 500 ? 502 : response.status,
          body
        );
      }

      const nestedData =
        body.data && typeof body.data === 'object'
          ? (body.data as Record<string, unknown>)
          : body;

      const peyChargeId = String(
        nestedData.codiQrId ??
          nestedData.id ??
          nestedData.charge_id ??
          body.codiQrId ??
          body.id ??
          ''
      );

      // Pey puede devolver el texto/JSON CoDi del QR en `qr`, `qrCode`, `qrString`, `codiPayload` o `payload`
      const rawQr =
        nestedData.qr ??
        nestedData.qrCode ??
        nestedData.qrString ??
        nestedData.codiPayload ??
        nestedData.codi_payload ??
        nestedData.payload ??
        body.qr ??
        body.qrCode;

      const codiPayload =
        typeof rawQr === 'string'
          ? rawQr
          : rawQr && typeof rawQr === 'object'
            ? JSON.stringify(rawQr)
            : '';

      const folioCodi = String(
        nestedData.numRef ?? nestedData.folio_codi ?? numRef
      );

      const rawExp = nestedData.expiration ?? nestedData.expiresAt ?? nestedData.expires_at;
      const expiresAt =
        typeof rawExp === 'string' && !Number.isNaN(Date.parse(rawExp))
          ? rawExp
          : typeof rawExp === 'number' && rawExp > 1_000_000_000
            ? new Date(rawExp * 1000).toISOString()
            : new Date(Date.now() + input.expiresInSeconds * 1000).toISOString();

      if (!peyChargeId || !codiPayload) {
        console.warn('[PeyClient] Respuesta inesperada de POST /codi/qr:', body);
        throw new PeyClientError(
          'Respuesta incompleta de Pey API: falta codiQrId o contenido QR.',
          502,
          body
        );
      }

      return {
        peyChargeId,
        folioCodi,
        codiPayload,
        status: 'PENDING_PAYMENT',
        expiresAt,
        mode: 'live',
      };
    } catch (error) {
      if (error instanceof PeyClientError) {
        throw error;
      }
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? `Timeout al conectar con Pey API (${this.timeoutMs}ms)`
          : `Error de red al invocar Pey API: ${error instanceof Error ? error.message : String(error)}`;
      throw new PeyClientError(message, 504);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Consulta el estado de un QR CoDi en Pey (`GET /codi/qr/:id`).
   */
  public async getChargeStatus(
    peyChargeId: string
  ): Promise<PeyChargeStatusResult> {
    if (this.mockMode) {
      return {
        peyChargeId,
        status: 'PENDING_PAYMENT',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(
        `${this.baseUrl}/codi/qr/${encodeURIComponent(peyChargeId)}`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          signal: controller.signal,
        }
      );

      const body = (await response.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;

      if (!response.ok) {
        throw new PeyClientError(
          `Pey API error al consultar QR ${peyChargeId} (HTTP ${response.status})`,
          response.status >= 500 ? 502 : response.status,
          body
        );
      }

      const rawStatus = String(body.status ?? 'PENDING_PAYMENT').toUpperCase();
      const normalizedStatus: PeyChargeStatusResult['status'] =
        rawStatus === 'PAID' || rawStatus === 'APPROVED' || rawStatus === 'COMPLETED'
          ? 'PAID'
          : rawStatus === 'EXPIRED'
            ? 'EXPIRED'
            : rawStatus === 'FAILED' || rawStatus === 'REJECTED' || rawStatus === 'CANCELLED'
              ? 'FAILED'
              : 'PENDING_PAYMENT';

      return {
        peyChargeId,
        status: normalizedStatus,
        folioCodi: typeof body.numRef === 'string' ? body.numRef : undefined,
        paidAt:
          typeof body.datePaid === 'number'
            ? new Date(body.datePaid * 1000).toISOString()
            : typeof body.paidAt === 'string'
              ? body.paidAt
              : undefined,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Firma un webhook bajo el estándar **Standard Webhooks** (`v1,<base64>`).
   * Mensaje firmado: `${webhookId}.${webhookTimestamp}.${rawPayload}`.
   */
  public signStandardWebhook(
    webhookId: string,
    webhookTimestamp: string,
    rawPayload: string | Buffer
  ): string {
    const key = decodeWebhookSecret(this.webhookSecret);
    const payloadStr = Buffer.isBuffer(rawPayload)
      ? rawPayload.toString('utf8')
      : rawPayload;
    const toSign = `${webhookId}.${webhookTimestamp}.${payloadStr}`;
    const digest = crypto
      .createHmac('sha256', key)
      .update(toSign, 'utf8')
      .digest('base64');
    return `v1,${digest}`;
  }

  /**
   * Verifica un webhook de Pey bajo **Standard Webhooks** (`webhook-id`, `webhook-timestamp`,
   * `webhook-signature`), con respaldo para `X-Pey-Signature` (`sha256=<hex>`) en pruebas locales.
   */
  public verifyStandardWebhook(
    rawPayload: string | Buffer,
    headers: StandardWebhookHeaders
  ): { valid: boolean; reason?: string; scheme?: 'standard-webhooks' | 'legacy-hmac' } {
    if (headers.webhookId && headers.webhookTimestamp && headers.webhookSignature) {
      const ts = Number(headers.webhookTimestamp);
      const nowSec = Math.floor(Date.now() / 1000);
      if (
        !Number.isFinite(ts) ||
        Math.abs(nowSec - ts) > this.webhookMaxSkewSeconds
      ) {
        return { valid: false, reason: 'STALE_WEBHOOK_TIMESTAMP' };
      }

      const expectedSig = this.signStandardWebhook(
        headers.webhookId,
        headers.webhookTimestamp,
        rawPayload
      );
      const expectedBuf = Buffer.from(expectedSig, 'utf8');

      // Standard Webhooks permite múltiples firmas separadas por espacio (rotación de secretos)
      const candidates = headers.webhookSignature.trim().split(/\s+/);
      for (const candidate of candidates) {
        const providedBuf = Buffer.from(candidate, 'utf8');
        if (
          providedBuf.length === expectedBuf.length &&
          crypto.timingSafeEqual(expectedBuf, providedBuf)
        ) {
          return { valid: true, scheme: 'standard-webhooks' };
        }
      }

      return { valid: false, reason: 'INVALID_STANDARD_WEBHOOK_SIGNATURE' };
    }

    if (headers.legacySignature) {
      const ok = this.verifyWebhookSignature(rawPayload, headers.legacySignature);
      return ok
        ? { valid: true, scheme: 'legacy-hmac' }
        : { valid: false, reason: 'INVALID_LEGACY_SIGNATURE' };
    }

    return { valid: false, reason: 'MISSING_WEBHOOK_SIGNATURE' };
  }

  /**
   * Firma HMAC-SHA256 simple (`sha256=<hex>`) mantenida por compatibilidad con tests/simulador.
   */
  public signWebhookPayload(rawPayload: string | Buffer): string {
    const digest = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(rawPayload)
      .digest('hex');
    return `sha256=${digest}`;
  }

  public verifyWebhookSignature(
    rawPayload: string | Buffer,
    signatureHeader: string | undefined
  ): boolean {
    if (!signatureHeader || typeof signatureHeader !== 'string') {
      return false;
    }

    const expected = this.signWebhookPayload(rawPayload);
    const provided = signatureHeader.trim();

    const expectedBuf = Buffer.from(expected, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');

    if (expectedBuf.length !== providedBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuf, providedBuf);
  }

  private createMockCodiCharge(
    input: CreateCodiChargeInput
  ): CreateCodiChargeResult {
    const suffix = crypto.randomBytes(6).toString('hex');
    const peyChargeId = `pey_qr_${suffix}`;
    const folioCodi = generateNumericRef(input.orderId);
    const expiresAt = new Date(
      Date.now() + input.expiresInSeconds * 1000
    ).toISOString();

    const codiQrObject = {
      TYP: 20,
      v: { DEV: 'TRIBUNAPAY-VENUE/PEY' },
      ic: {
        IDC: peyChargeId,
        SER: folioCodi,
        ENC: 'TRIBUNAPAY',
        AMO: Number(input.amount.toFixed(2)),
        CON: sanitizeCodiConcept(input.concept),
        REF: folioCodi,
        EXP: Math.floor(new Date(expiresAt).getTime() / 1000),
      },
    };

    return {
      peyChargeId,
      folioCodi,
      codiPayload: JSON.stringify(codiQrObject),
      status: 'PENDING_PAYMENT',
      expiresAt,
      mode: 'mock',
    };
  }
}

export const peyClient = new PeyClient();
