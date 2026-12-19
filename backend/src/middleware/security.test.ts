import assert from 'node:assert/strict';
import test from 'node:test';
import type { NextFunction, Request, Response } from 'express';
import { validateSecurityConfig, type EnvConfig } from '../config/env.js';
import type { RedisStore } from '../db/redis.js';
import {
  amountsMatchInCents,
  centsToAmount,
  centsToDecimalString,
  multiplyCents,
  sumCents,
  toCents,
} from '../utils/money.js';
import { createRateLimitMiddleware } from './rateLimit.js';

class RateLimitRedisMock implements RedisStore {
  private readonly counters = new Map<string, number>();

  async get(key: string): Promise<string | null> {
    const val = this.counters.get(key);
    return val !== undefined ? String(val) : null;
  }

  async set(): Promise<string | null> {
    return 'OK';
  }

  async del(...keys: string[]): Promise<number> {
    let n = 0;
    for (const k of keys) if (this.counters.delete(k)) n++;
    return n;
  }

  async incr(key: string): Promise<number> {
    const next = (this.counters.get(key) ?? 0) + 1;
    this.counters.set(key, next);
    return next;
  }

  async expire(): Promise<number> {
    return 1;
  }

  async ping(): Promise<string> {
    return 'PONG';
  }
}

test('money utils operan en centavos enteros sin drift IEEE-754', () => {
  const sum = sumCents([toCents(0.1), toCents(0.2)]);
  assert.equal(sum, 30);
  assert.equal(centsToDecimalString(sum), '0.30');
  assert.equal(centsToAmount(sum), 0.3);

  const subtotal = multiplyCents(toCents('19.99'), 3);
  assert.equal(centsToDecimalString(subtotal), '59.97');

  assert.equal(amountsMatchInCents('290.00', 290), true);
  assert.equal(amountsMatchInCents('290.00', 289.99), false);
});

test('validateSecurityConfig rechaza configuraciones inseguras en producción y acepta secretos fuertes', () => {
  const insecureProd: EnvConfig = {
    port: 3000,
    nodeEnv: 'production',
    isProduction: true,
    databaseUrl: 'postgresql://u:p@db:5432/tribunapay',
    redisUrl: 'redis://redis:6379',
    qrSigningSecret: 'dev_short_secret',
    authTokenSecret: 'dev_short_auth',
    adminPasscode: 'admin-codi-2026',
    staffPasscode: 'staff-codi-2026',
    authTokenTtlSeconds: 28800,
    peyApiBaseUrl: 'http://api.sandbox.pey.mx/v1',
    peyApiKey: 'tu_api_key',
    peyWebhookSecret: 'cambia_este_secreto_12345678901234567890',
    peyMockMode: true,
    orderExpirationSeconds: 300,
    idempotencyTtlSeconds: 300,
    corsOrigin: '*',
    webhookMaxSkewSeconds: 300,
  };

  const badResult = validateSecurityConfig(insecureProd);
  assert.equal(badResult.valid, false);
  assert.ok(badResult.errors.length >= 5);

  const hardenedProd: EnvConfig = {
    ...insecureProd,
    qrSigningSecret: 'a9f3e7b1c4d8029a5e6f1b2c3d4e5f60718293a4b5c6d7e8',
    authTokenSecret: 'b8e2d6a0c3f7194b5e6d8a2c4f0192837465a1b2c3d4e5f6',
    adminPasscode: 'AdminEstadio#2026!Prod',
    staffPasscode: 'StaffPuerta#2026!',
    peyWebhookSecret: '9911aa22bb33cc44dd55ee66ff77889900aabbccddeeff11',
    peyApiKey: 'pey_live_8f7a6d5c4b3a291807f6e5d4c3b2a190',
    peyApiBaseUrl: 'https://api.pey.mx/v1',
    peyMockMode: false,
    corsOrigin: 'https://app.tribunapay.mx',
  };

  const goodResult = validateSecurityConfig(hardenedProd);
  assert.equal(goodResult.valid, true);
  assert.equal(goodResult.errors.length, 0);
});

test('rateLimitMiddleware bloquea con 429 al superar el límite por ventana', async () => {
  const store = new RateLimitRedisMock();
  const limiter = createRateLimitMiddleware(
    {
      keyPrefix: 'orders-test',
      windowSeconds: 60,
      maxRequests: 2,
    },
    store
  );

  const runOnce = async () => {
    const headers: Record<string, string> = {};
    let body: unknown;
    let nextCalled = false;

    const req = {
      ip: '203.0.113.42',
      header: () => undefined,
      socket: { remoteAddress: '203.0.113.42' },
    } as unknown as Request;

    const res = {
      statusCode: 200,
      setHeader(name: string, val: string) {
        headers[name.toLowerCase()] = val;
      },
      status(code: number) {
        res.statusCode = code;
        return res;
      },
      json(payload: unknown) {
        body = payload;
        return res;
      },
    } as unknown as Response;

    const next: NextFunction = () => {
      nextCalled = true;
    };

    await limiter(req, res, next);
    return { statusCode: res.statusCode, headers, body, nextCalled };
  };

  const r1 = await runOnce();
  assert.equal(r1.nextCalled, true);
  assert.equal(r1.headers['ratelimit-remaining'], '1');

  const r2 = await runOnce();
  assert.equal(r2.nextCalled, true);
  assert.equal(r2.headers['ratelimit-remaining'], '0');

  const r3 = await runOnce();
  assert.equal(r3.nextCalled, false);
  assert.equal(r3.statusCode, 429);
  assert.equal((r3.body as { error: string }).error, 'RATE_LIMIT_EXCEEDED');
  assert.ok(Number(r3.headers['retry-after']) >= 1);
});
