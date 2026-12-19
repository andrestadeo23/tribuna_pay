import crypto from 'node:crypto';
import { env } from '../config/env.js';

export type OperatorRole = 'ADMIN' | 'STAFF';

export interface AuthTokenPayload {
  sub: string;
  role: OperatorRole;
  name: string;
  iat: number;
  exp: number;
}

export interface AuthSessionResult {
  token: string;
  user: {
    sub: string;
    role: OperatorRole;
    name: string;
  };
  expiresAt: string;
}

export interface VerifyAuthTokenResult {
  valid: boolean;
  payload?: AuthTokenPayload;
  reason?:
    | 'INVALID_FORMAT'
    | 'INVALID_SIGNATURE'
    | 'TOKEN_EXPIRED'
    | 'INVALID_PAYLOAD';
}

export interface AuthCredentialsConfig {
  authTokenSecret: string;
  adminPasscode: string;
  staffPasscode: string;
  authTokenTtlSeconds: number;
}

const AUTH_TOKEN_PREFIX = 'TPA1';

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function timingSafeStringEqual(a: string, b: string): boolean {
  // Hashear ambas cadenas fija la longitud a 32 bytes para evitar fugas por longitud
  return crypto.timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

function signAuthData(data: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

export function signAuthToken(
  input: {
    role: OperatorRole;
    name: string;
    ttlSeconds?: number;
  },
  secret: string = env.authTokenSecret
): AuthSessionResult {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = input.ttlSeconds ?? env.authTokenTtlSeconds;
  const sub = `${input.role.toLowerCase()}_${crypto.randomBytes(6).toString('hex')}`;

  const payload: AuthTokenPayload = {
    sub,
    role: input.role,
    name: input.name.trim(),
    iat: nowSec,
    exp: nowSec + ttl,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const signingInput = `${AUTH_TOKEN_PREFIX}.${encodedPayload}`;
  const signature = signAuthData(signingInput, secret);

  return {
    token: `${signingInput}.${signature}`,
    user: {
      sub: payload.sub,
      role: payload.role,
      name: payload.name,
    },
    expiresAt: new Date(payload.exp * 1000).toISOString(),
  };
}

export function verifyAuthToken(
  token: string,
  secret: string = env.authTokenSecret
): VerifyAuthTokenResult {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'INVALID_FORMAT' };
  }

  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== AUTH_TOKEN_PREFIX) {
    return { valid: false, reason: 'INVALID_FORMAT' };
  }

  const [prefix, encodedPayload, providedSig] = parts;
  const expectedSig = signAuthData(`${prefix}.${encodedPayload}`, secret);

  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const providedBuf = Buffer.from(providedSig, 'utf8');

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  let parsed: AuthTokenPayload;
  try {
    const raw = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    parsed = JSON.parse(raw) as AuthTokenPayload;
  } catch {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }

  if (
    !parsed.sub ||
    (parsed.role !== 'ADMIN' && parsed.role !== 'STAFF') ||
    !parsed.name ||
    typeof parsed.exp !== 'number'
  ) {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (parsed.exp < nowSec) {
    return { valid: false, payload: parsed, reason: 'TOKEN_EXPIRED' };
  }

  return { valid: true, payload: parsed };
}

export function authenticateOperator(
  input: {
    role: OperatorRole;
    passcode: string;
    operatorName?: string;
  },
  config: AuthCredentialsConfig = {
    authTokenSecret: env.authTokenSecret,
    adminPasscode: env.adminPasscode,
    staffPasscode: env.staffPasscode,
    authTokenTtlSeconds: env.authTokenTtlSeconds,
  }
): AuthSessionResult | null {
  const expectedPasscode =
    input.role === 'ADMIN' ? config.adminPasscode : config.staffPasscode;

  if (!timingSafeStringEqual(input.passcode, expectedPasscode)) {
    return null;
  }

  const defaultName =
    input.role === 'ADMIN' ? 'Administrador del Club' : 'Operador de Escáner';
  const name = input.operatorName?.trim() || defaultName;

  return signAuthToken(
    {
      role: input.role,
      name,
      ttlSeconds: config.authTokenTtlSeconds,
    },
    config.authTokenSecret
  );
}
