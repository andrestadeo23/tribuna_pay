import crypto from 'node:crypto';
import { env } from '../config/env.js';

interface CliOptions {
  url: string;
  mode: 'all' | 'bank' | 'qr' | 'tampered' | 'stale';
  chargeId?: string;
  amount: number;
  eventType: string;
  webhookId?: string;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    url: `http://localhost:${env.port}/api/v1/webhooks/pey`,
    mode: 'all',
    amount: 0.01,
    eventType: 'bank_account.status_updated',
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--url' && next) {
      opts.url = next;
      i++;
    } else if (arg === '--mode' && next) {
      if (['all', 'bank', 'qr', 'tampered', 'stale'].includes(next)) {
        opts.mode = next as CliOptions['mode'];
      }
      i++;
    } else if (arg === '--charge-id' && next) {
      opts.chargeId = next;
      i++;
    } else if (arg === '--amount' && next) {
      const parsed = Number(next);
      if (Number.isFinite(parsed) && parsed > 0) opts.amount = parsed;
      i++;
    } else if (arg === '--event-type' && next) {
      opts.eventType = next;
      i++;
    } else if (arg === '--webhook-id' && next) {
      opts.webhookId = next;
      i++;
    } else if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else if (/^https?:\/\//i.test(arg)) {
      opts.url = arg;
    }
  }

  return opts;
}

function printUsage(): void {
  console.log(`
Uso: npm --workspace backend run test:webhook -- [opciones]

Opciones:
  --url <url>             URL destino (default: http://localhost:${env.port}/api/v1/webhooks/pey)
                          Ej: https://<tu-tunel>.trycloudflare.com/api/v1/webhooks/pey
  --mode <modo>           all | bank | qr | tampered | stale (default: all)
  --charge-id <codiQrId>  Si se pasa, también prueba codi.qr.payment_received (+ reenvío idempotente)
  --amount <monto>        Monto para prueba QR (default: 0.01)
  --event-type <tipo>     Tipo de evento no-QR (default: bank_account.status_updated)
  --webhook-id <id>       ID fijo para probar deduplicación manual

Usa PEY_WEBHOOK_SECRET del archivo .env sin imprimirlo en consola.
`);
}

/**
 * Implementación independiente de la especificación Standard Webhooks
 * (https://www.standardwebhooks.com/) para validar 1:1 contra el backend:
 * - Secreto `whsec_<base64>` decodificado a bytes.
 * - Mensaje firmado: `${webhookId}.${webhookTimestamp}.${rawBody}`.
 * - Header `webhook-signature`: `v1,<HMAC-SHA256-base64>`.
 */
function signStandardWebhookSpec(
  secret: string,
  webhookId: string,
  webhookTimestamp: string,
  rawBody: string
): string {
  const trimmed = secret.trim();
  const key = trimmed.startsWith('whsec_')
    ? Buffer.from(trimmed.slice('whsec_'.length), 'base64')
    : Buffer.from(trimmed, 'utf8');

  const toSign = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const signature = crypto
    .createHmac('sha256', key)
    .update(toSign, 'utf8')
    .digest('base64');
  return `v1,${signature}`;
}

interface ProbeResult {
  name: string;
  passed: boolean;
  status: number;
  expected: string;
  body: unknown;
}

async function sendSignedWebhook(
  url: string,
  rawBody: string,
  headers: Record<string, string>
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: rawBody,
  });

  const text = await response.text();
  try {
    return { status: response.status, body: JSON.parse(text) };
  } catch {
    return { status: response.status, body: text };
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const secret = env.peyWebhookSecret;
  const isWhsec = secret.trim().startsWith('whsec_');

  console.log('=== Validación Standard Webhooks (Pey) ===');
  console.log(`Destino: ${opts.url}`);
  console.log(
    `Secreto: ${isWhsec ? 'whsec_*** (formato oficial Pey)' : 'UTF-8 dev'} (${secret.trim().length} chars)`
  );
  console.log('');

  const results: ProbeResult[] = [];
  const nowSec = Math.floor(Date.now() / 1000);
  const runBank = opts.mode === 'all' || opts.mode === 'bank';
  const runTampered = opts.mode === 'all' || opts.mode === 'tampered';
  const runStale = opts.mode === 'all' || opts.mode === 'stale';
  const runQr =
    opts.mode === 'qr' || (opts.mode === 'all' && Boolean(opts.chargeId));

  // 1. Evento real no-QR (ej. activación de cuenta bancaria ante Banxico)
  if (runBank) {
    const webhookId =
      opts.webhookId ?? `msg_test_bank_${crypto.randomBytes(6).toString('hex')}`;
    const ts = String(nowSec);
    const rawBody = JSON.stringify({
      type: opts.eventType,
      bankAccountId: '01JBAVWE4NS5TGXHWGMX3KH23Q',
      status: 'ACTIVE',
      apiKeyId: '01M3QMMR6X9CBVDY1SF3G8QBJW',
    });
    const sig = signStandardWebhookSpec(secret, webhookId, ts, rawBody);

    const res = await sendSignedWebhook(opts.url, rawBody, {
      'webhook-id': webhookId,
      'webhook-timestamp': ts,
      'webhook-signature': sig,
    });
    const obj = (res.body ?? {}) as Record<string, unknown>;
    const passed =
      res.status === 200 &&
      obj.received === true &&
      obj.ignored === true &&
      obj.signatureScheme === 'standard-webhooks';

    results.push({
      name: `1) Evento oficial no-QR (${opts.eventType}) con firma válida`,
      passed,
      status: res.status,
      expected: '200 OK (received=true, ignored=true, standard-webhooks)',
      body: res.body,
    });
  }

  // 2. Cuerpo alterado en 1 byte -> debe rechazar con 401
  if (runTampered) {
    const webhookId = `msg_test_tamper_${crypto.randomBytes(6).toString('hex')}`;
    const ts = String(nowSec);
    const rawBody = JSON.stringify({
      type: opts.eventType,
      status: 'ACTIVE',
    });
    const sig = signStandardWebhookSpec(secret, webhookId, ts, rawBody);

    const res = await sendSignedWebhook(opts.url, `${rawBody} `, {
      'webhook-id': webhookId,
      'webhook-timestamp': ts,
      'webhook-signature': sig,
    });

    results.push({
      name: '2) Integridad rawBody (1 byte alterado tras firmar)',
      passed: res.status === 401,
      status: res.status,
      expected: '401 Unauthorized',
      body: res.body,
    });
  }

  // 3. Anti-replay: timestamp fuera de ventana (> 5 min) -> debe rechazar con 401
  if (runStale) {
    const webhookId = `msg_test_stale_${crypto.randomBytes(6).toString('hex')}`;
    const staleTs = String(nowSec - Math.max(env.webhookMaxSkewSeconds + 120, 600));
    const rawBody = JSON.stringify({
      type: opts.eventType,
      status: 'ACTIVE',
    });
    const sig = signStandardWebhookSpec(secret, webhookId, staleTs, rawBody);

    const res = await sendSignedWebhook(opts.url, rawBody, {
      'webhook-id': webhookId,
      'webhook-timestamp': staleTs,
      'webhook-signature': sig,
    });
    const obj = (res.body ?? {}) as Record<string, unknown>;

    results.push({
      name: '3) Protección anti-replay (timestamp expirado)',
      passed: res.status === 401 && obj.error === 'STALE_WEBHOOK_TIMESTAMP',
      status: res.status,
      expected: '401 STALE_WEBHOOK_TIMESTAMP',
      body: res.body,
    });
  }

  // 4. Evento oficial de pago QR + reenvío duplicado con el mismo webhook-id
  if (runQr) {
    if (!opts.chargeId) {
      console.error(
        'Error: para --mode qr debes especificar --charge-id <codiQrId> de una orden PENDING_PAYMENT.'
      );
      process.exit(1);
    }

    const webhookId =
      opts.webhookId ?? `msg_test_qr_${crypto.randomBytes(6).toString('hex')}`;
    const ts = String(nowSec);
    const rawBody = JSON.stringify({
      type: 'codi.qr.payment_received',
      codiQrId: opts.chargeId,
      transactionId: `txn_${crypto.randomBytes(6).toString('hex')}`,
      amount: opts.amount,
      concept: 'Prueba Webhook TribunaPay',
      numRef: '1234567',
      datePaid: nowSec,
    });
    const sig = signStandardWebhookSpec(secret, webhookId, ts, rawBody);

    const first = await sendSignedWebhook(opts.url, rawBody, {
      'webhook-id': webhookId,
      'webhook-timestamp': ts,
      'webhook-signature': sig,
    });
    const firstObj = (first.body ?? {}) as Record<string, unknown>;
    results.push({
      name: `4a) Pago QR codi.qr.payment_received (${opts.chargeId})`,
      passed: first.status === 200 && firstObj.received === true,
      status: first.status,
      expected: '200 OK (received=true)',
      body: first.body,
    });

    const dup = await sendSignedWebhook(opts.url, rawBody, {
      'webhook-id': webhookId,
      'webhook-timestamp': ts,
      'webhook-signature': sig,
    });
    const dupObj = (dup.body ?? {}) as Record<string, unknown>;
    results.push({
      name: `4b) Reenvío idempotente mismo webhook-id (${webhookId})`,
      passed: dup.status === 200 && dupObj.duplicate === true,
      status: dup.status,
      expected: '200 OK (duplicate=true)',
      body: dup.body,
    });
  }

  let allPassed = true;
  for (const r of results) {
    const icon = r.passed ? '[OK]' : '[FAIL]';
    console.log(`${icon} ${r.name}`);
    console.log(`     HTTP ${r.status} (esperado: ${r.expected})`);
    console.log(`     Body: ${JSON.stringify(r.body)}`);
    if (!r.passed) allPassed = false;
  }

  console.log('');
  if (!allPassed) {
    console.error('Algunas validaciones fallaron.');
    process.exit(1);
  }
  console.log('Todas las validaciones Standard Webhooks pasaron correctamente.');
}

main().catch((err) => {
  console.error(
    'No se pudo conectar al endpoint de webhooks. ¿Está corriendo el backend (`npm run dev:backend`) o el túnel HTTPS?'
  );
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
