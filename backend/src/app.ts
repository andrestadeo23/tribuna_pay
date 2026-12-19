import crypto from 'node:crypto';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { checkDatabaseHealth } from './db/pool.js';
import { checkRedisHealth } from './db/redis.js';
import { createRateLimitMiddleware } from './middleware/rateLimit.js';
import { authRouter } from './routes/auth.js';
import { catalogRouter } from './routes/catalog.js';
import { devSimulatorRouter } from './routes/devSimulator.js';
import { ordersRouter } from './routes/orders.js';
import { redeemRouter } from './routes/redeem.js';
import { webhooksRouter, type RawBodyRequest } from './routes/webhooks.js';
import { ClubNotFoundError } from './services/catalogService.js';
import { DomainError } from './services/orderService.js';
import { PeyClientError, peyClient } from './services/peyClient.js';

export function createApp() {
  const app = express();

  // Oculta cabecera X-Powered-By y respeta X-Forwarded-For detrás de proxy/balanceador
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Cabeceras HTTP de seguridad (HSTS, X-Content-Type-Options, X-Frame-Options, CSP API, etc.)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
    })
  );

  // Trazabilidad por solicitud (Request ID)
  app.use((req, res, next) => {
    const requestId = req.header('X-Request-Id')?.trim() || crypto.randomUUID();
    res.setHeader('X-Request-Id', requestId);
    next();
  });

  app.use(
    cors({
      origin:
        env.corsOrigin === '*'
          ? true
          : env.corsOrigin.split(',').map((s) => s.trim()),
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Authorization',
        'Content-Type',
        'Idempotency-Key',
        'If-None-Match',
        'X-Pey-Signature',
        'X-Pey-Timestamp',
        'webhook-id',
        'webhook-timestamp',
        'webhook-signature',
        'X-Request-Id',
      ],
      exposedHeaders: [
        'ETag',
        'X-Cache',
        'X-Idempotency-Key',
        'X-Idempotency-Replayed',
        'X-Request-Id',
        'RateLimit-Limit',
        'RateLimit-Remaining',
        'Retry-After',
      ],
    })
  );

  // Límite de payload (256 KB para soportar logos de club optimizados) y captura de rawBody para HMAC
  app.use(
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = buf;
      },
    })
  );

  // Rate limiters distribuidos en Redis por perfil de riesgo
  const globalLimiter = createRateLimitMiddleware({
    keyPrefix: 'global',
    windowSeconds: 60,
    maxRequests: 240,
  });
  const ordersLimiter = createRateLimitMiddleware({
    keyPrefix: 'orders',
    windowSeconds: 60,
    maxRequests: 40,
  });
  const redeemLimiter = createRateLimitMiddleware({
    keyPrefix: 'redeem',
    windowSeconds: 60,
    maxRequests: 90,
  });
  const webhookLimiter = createRateLimitMiddleware({
    keyPrefix: 'webhooks',
    windowSeconds: 60,
    maxRequests: 180,
  });
  const authLimiter = createRateLimitMiddleware({
    keyPrefix: 'auth',
    windowSeconds: 60,
    maxRequests: 25,
  });

  app.use('/api', globalLimiter);

  app.get('/health', async (_req, res) => {
    const [dbOk, redisOk] = await Promise.all([
      checkDatabaseHealth(),
      checkRedisHealth(),
    ]);

    const status = dbOk && redisOk ? 'ok' : 'degraded';
    res.status(status === 'ok' ? 200 : 503).json({
      status,
      service: 'tribuna-pay-backend',
      environment: env.nodeEnv,
      peyMode: peyClient.isMockMode() ? 'mock' : 'live',
      dependencies: {
        postgres: dbOk ? 'up' : 'down',
        redis: redisOk ? 'up' : 'down',
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/v1/auth', authLimiter, authRouter);
  app.use('/api/v1/catalog', catalogRouter);
  app.use('/api/v1/orders', ordersLimiter, ordersRouter);
  app.use('/api/v1/webhooks', webhookLimiter, webhooksRouter);
  app.use('/api/v1/redeem', redeemLimiter, redeemRouter);

  if (!env.isProduction) {
    app.use('/api/v1/dev', devSimulatorRouter);
  }

  app.use((_req, res) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: 'Ruta no encontrada en TribunaPay API.',
    });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    // Error de JSON malformado en express.json()
    if (err instanceof SyntaxError && 'status' in err) {
      res.status(400).json({
        error: 'INVALID_JSON',
        message: 'El cuerpo de la solicitud no contiene JSON válido.',
      });
      return;
    }

    if (err instanceof ClubNotFoundError) {
      res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
      });
      return;
    }

    if (err instanceof DomainError) {
      res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      });
      return;
    }

    if (err instanceof PeyClientError) {
      res.status(err.statusCode).json({
        error: 'PEY_PROVIDER_ERROR',
        message: err.message,
      });
      return;
    }

    console.error('[API Error]', err);
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Error interno al procesar la solicitud.',
    });
  });

  return app;
}
