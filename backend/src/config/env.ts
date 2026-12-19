import dotenv from 'dotenv';
import path from 'node:path';

// Carga .env desde backend/ o desde la raíz del monorepo
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const parseIntEnv = (value: string | undefined, fallback: number): number => {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parseBoolEnv = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined) return fallback;
  return value.toLowerCase() === 'true' || value === '1';
};

export interface EnvConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  databaseUrl: string;
  redisUrl: string;
  qrSigningSecret: string;
  authTokenSecret: string;
  adminPasscode: string;
  staffPasscode: string;
  authTokenTtlSeconds: number;
  peyApiBaseUrl: string;
  peyApiKey: string;
  peyWebhookSecret: string;
  peyMockMode: boolean;
  orderExpirationSeconds: number;
  idempotencyTtlSeconds: number;
  corsOrigin: string;
  webhookMaxSkewSeconds: number;
}

const DEFAULT_QR_SECRET = 'dev_tribunapay_hmac_256_secret_change_in_production';
const DEFAULT_AUTH_TOKEN_SECRET = 'dev_tribunapay_auth_hmac_256_secret_change_in_prod';
const DEFAULT_ADMIN_PASSCODE = 'admin-codi-2026';
const DEFAULT_STAFF_PASSCODE = 'staff-codi-2026';
const DEFAULT_PEY_WEBHOOK_SECRET = 'dev_pey_webhook_secret_key';
const DEFAULT_PEY_API_KEY = 'dev_pey_sandbox_api_key';

const PLACEHOLDER_PATTERNS = [
  /^dev_/i,
  /^cambia_este_/i,
  /^tu_/i,
  /^changeme/i,
  /^secret/i,
];

function isWeakOrPlaceholderSecret(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 32) return true;
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export const env: EnvConfig = {
  port: parseIntEnv(process.env.PORT, 3000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isProduction: process.env.NODE_ENV === 'production',

  databaseUrl:
    process.env.DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5432/tribunapay',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',

  qrSigningSecret: process.env.QR_SIGNING_SECRET ?? DEFAULT_QR_SECRET,
  authTokenSecret: process.env.AUTH_TOKEN_SECRET ?? DEFAULT_AUTH_TOKEN_SECRET,
  adminPasscode: process.env.ADMIN_PASSCODE ?? DEFAULT_ADMIN_PASSCODE,
  staffPasscode: process.env.STAFF_PASSCODE ?? DEFAULT_STAFF_PASSCODE,
  authTokenTtlSeconds: parseIntEnv(process.env.AUTH_TOKEN_TTL_SECONDS, 28_800),

  peyApiBaseUrl: (
    process.env.PEY_API_BASE_URL ?? 'https://api.pey.mx'
  ).replace(/\/+$/, ''),
  peyApiKey: process.env.PEY_API_KEY ?? DEFAULT_PEY_API_KEY,
  peyWebhookSecret:
    process.env.PEY_WEBHOOK_SECRET ?? DEFAULT_PEY_WEBHOOK_SECRET,
  peyMockMode: parseBoolEnv(
    process.env.PEY_MOCK_MODE,
    process.env.NODE_ENV !== 'production'
  ),

  orderExpirationSeconds: parseIntEnv(
    process.env.ORDER_EXPIRATION_SECONDS,
    600
  ),
  idempotencyTtlSeconds: parseIntEnv(process.env.IDEMPOTENCY_TTL_SECONDS, 300),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  webhookMaxSkewSeconds: parseIntEnv(process.env.WEBHOOK_MAX_SKEW_SECONDS, 300),
};

export interface SecurityValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Validación fail-fast de configuración de seguridad.
 * En producción aborta el arranque si hay secretos débiles, placeholders o modo mock activo.
 */
export function validateSecurityConfig(
  config: EnvConfig = env
): SecurityValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (isWeakOrPlaceholderSecret(config.qrSigningSecret)) {
    const msg =
      'QR_SIGNING_SECRET debe tener al menos 32 caracteres aleatorios y no usar valores por defecto.';
    if (config.isProduction) errors.push(msg);
    else warnings.push(msg);
  }

  if (isWeakOrPlaceholderSecret(config.authTokenSecret)) {
    const msg =
      'AUTH_TOKEN_SECRET debe tener al menos 32 caracteres aleatorios y no usar valores por defecto.';
    if (config.isProduction) errors.push(msg);
    else warnings.push(msg);
  }

  if (isWeakOrPlaceholderSecret(config.peyWebhookSecret)) {
    const msg =
      'PEY_WEBHOOK_SECRET debe tener al menos 32 caracteres aleatorios y no usar valores por defecto.';
    if (config.isProduction) errors.push(msg);
    else warnings.push(msg);
  }

  if (config.isProduction) {
    if (
      config.adminPasscode.trim().length < 10 ||
      config.adminPasscode === DEFAULT_ADMIN_PASSCODE
    ) {
      errors.push(
        'ADMIN_PASSCODE debe configurarse en producción con al menos 10 caracteres distintos al valor por defecto.'
      );
    }
    if (
      config.staffPasscode.trim().length < 8 ||
      config.staffPasscode === DEFAULT_STAFF_PASSCODE
    ) {
      errors.push(
        'STAFF_PASSCODE debe configurarse en producción con al menos 8 caracteres distintos al valor por defecto.'
      );
    }
    if (config.adminPasscode === config.staffPasscode) {
      errors.push('ADMIN_PASSCODE y STAFF_PASSCODE deben ser distintos en producción.');
    }
    if (config.peyMockMode) {
      errors.push('PEY_MOCK_MODE no puede estar activo en NODE_ENV=production.');
    }
    if (isWeakOrPlaceholderSecret(config.peyApiKey)) {
      errors.push('PEY_API_KEY inválida o con valor placeholder en producción.');
    }
    if (config.corsOrigin.trim() === '*') {
      errors.push('CORS_ORIGIN="*" no está permitido en producción.');
    }
    if (!config.peyApiBaseUrl.startsWith('https://')) {
      errors.push('PEY_API_BASE_URL debe usar HTTPS en producción.');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function assertSecurityConfig(config: EnvConfig = env): void {
  const result = validateSecurityConfig(config);
  for (const warning of result.warnings) {
    console.warn(`[Security Warning] ${warning}`);
  }
  if (!result.valid) {
    throw new Error(
      `Configuración insegura detectada en producción:\n - ${result.errors.join('\n - ')}`
    );
  }
}
