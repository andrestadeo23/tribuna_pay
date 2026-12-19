import { createApp } from './app.js';
import { assertSecurityConfig, env } from './config/env.js';
import { pool } from './db/pool.js';
import { redis } from './db/redis.js';
import { ensureCatalogPersistenceReady } from './services/catalogService.js';
import { peyClient } from './services/peyClient.js';

// Fail-fast si faltan secretos seguros en producción
assertSecurityConfig(env);

const app = createApp();

// Inicializa esquema y presets en PostgreSQL de forma idempotente (si BD aún arranca, se reintenta al primer request)
void ensureCatalogPersistenceReady()
  .then(() => {
    console.log('🗄️  Persistencia PostgreSQL lista (clubs + catalog_items).');
  })
  .catch((error: unknown) => {
    const errObj = error as { message?: string; code?: string };
    const msg =
      errObj?.message?.trim() ||
      errObj?.code ||
      String(error);
    console.warn(
      `[DB Init] No se pudo inicializar esquema al arranque (${msg}). Se reintentará automáticamente al recibir tráfico.`
    );
  });

const server = app.listen(env.port, '0.0.0.0', () => {
  console.log(`🏟️  TribunaPay Backend escuchando en http://0.0.0.0:${env.port}`);
  console.log(
    `   Entorno: ${env.nodeEnv} | Pey Mode: ${peyClient.isMockMode() ? 'MOCK' : 'LIVE'} | Simulador Webhook: ${env.isProduction ? 'OFF' : 'ON'}`
  );
});

async function shutdown(signal: string) {
  console.log(`\n[Server] Señal ${signal} recibida, cerrando conexiones...`);
  server.close(async () => {
    await Promise.allSettled([pool.end(), redis.quit()]);
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
