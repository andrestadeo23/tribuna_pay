import crypto from 'node:crypto';
import { env } from '../config/env.js';
import type { OrderType, RedemptionTokenPayload } from '../types/domain.js';

const TOKEN_PREFIX = 'TP1';

export interface SignPassInput {
  orderId: string;
  orderType: OrderType;
  customerName: string;
  itemsSummary: string;
  ttlSeconds?: number;
}

export interface VerifyPassResult {
  valid: boolean;
  payload?: RedemptionTokenPayload;
  reason?: 'INVALID_FORMAT' | 'INVALID_SIGNATURE' | 'TOKEN_EXPIRED' | 'INVALID_PAYLOAD';
}

function signData(data: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

/**
 * Firma un token compacto de redención QR (HMAC-SHA256) apto para almacenamiento offline en el dispositivo.
 * Formato: `TP1.<payload_base64url>.<signature_base64url>`
 */
export function signRedemptionToken(
  input: SignPassInput,
  secret: string = env.qrSigningSecret
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = input.ttlSeconds ?? 60 * 60 * 12; // 12 horas por defecto (duración del evento)

  const payload: RedemptionTokenPayload = {
    order_id: input.orderId,
    type: input.orderType,
    customer_name: input.customerName,
    items_summary: input.itemsSummary,
    nonce: crypto.randomBytes(8).toString('hex'),
    iat: nowSec,
    exp: nowSec + ttl,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const signingInput = `${TOKEN_PREFIX}.${encodedPayload}`;
  const signature = signData(signingInput, secret);

  return `${signingInput}.${signature}`;
}

/**
 * Verifica integridad criptográfica (HMAC-SHA256 timing-safe) y expiración del token QR.
 */
export function verifyRedemptionToken(
  token: string,
  secret: string = env.qrSigningSecret
): VerifyPassResult {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'INVALID_FORMAT' };
  }

  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) {
    return { valid: false, reason: 'INVALID_FORMAT' };
  }

  const [prefix, encodedPayload, providedSig] = parts;
  const expectedSig = signData(`${prefix}.${encodedPayload}`, secret);

  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const providedBuf = Buffer.from(providedSig, 'utf8');

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  let parsed: RedemptionTokenPayload;
  try {
    const rawJson = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    parsed = JSON.parse(rawJson) as RedemptionTokenPayload;
  } catch {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }

  if (!parsed.order_id || !parsed.type || !parsed.nonce || !parsed.exp) {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (parsed.exp < nowSec) {
    return { valid: false, payload: parsed, reason: 'TOKEN_EXPIRED' };
  }

  return { valid: true, payload: parsed };
}
