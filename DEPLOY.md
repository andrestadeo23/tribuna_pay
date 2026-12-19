# 🚀 Guía de Despliegue Económico — Opción A (Railway + Vercel)

Esta guía despliega **TribunaPay** en producción con HTTPS real (requerido por los webhooks de **Pey**):

- **Frontend (PWA React + Vite):** **Vercel** (\$0 USD/mes)
- **Backend (Node/Express) + PostgreSQL + Redis:** **Railway** (~\$5 USD/mes plan Hobby)

---

## Paso 1 — Subir los commits a GitHub

```bash
git push origin main
```

---

## Paso 2 — Generar secretos seguros de producción

Ejecuta en PowerShell / terminal local para generar valores aleatorios de 64 caracteres hexadecimales:

```bash
node -e "console.log('QR_SIGNING_SECRET=' + require('crypto').randomBytes(32).toString('hex')); console.log('AUTH_TOKEN_SECRET=' + require('crypto').randomBytes(32).toString('hex'));"
```

---

## Paso 3 — Desplegar Backend + PostgreSQL + Redis en Railway

1. Entra a [railway.com](https://railway.com) → **New Project** → **Deploy from GitHub Repo** → selecciona `tribuna_pay`.
   - Railway detectará automáticamente [`railway.json`](railway.json) y construirá [`backend/Dockerfile`](backend/Dockerfile).
2. En el mismo proyecto de Railway, haz clic en **+ New → Database → Add PostgreSQL** y **+ New → Database → Add Redis**.
3. En el servicio del **Backend** → pestaña **Variables**, agrega:
   - `NODE_ENV=production`
   - `DATABASE_URL=${{Postgres.DATABASE_URL}}`
   - `REDIS_URL=${{Redis.REDIS_URL}}`
   - `QR_SIGNING_SECRET=<secreto_aleatorio_64_chars>`
   - `AUTH_TOKEN_SECRET=<otro_secreto_aleatorio_64_chars>`
   - `ADMIN_PASSCODE=<tu_clave_admin_min_10_chars>`
   - `STAFF_PASSCODE=<tu_clave_staff_min_8_chars_distinta>`
   - `PEY_API_BASE_URL=https://api.pey.mx`
   - `PEY_API_KEY=<tu_api_key_real_de_pey>`
   - `PEY_WEBHOOK_SECRET=<whsec_generado_en_portal_pey>`
   - `PEY_MOCK_MODE=false`
   - `CORS_ORIGIN=https://<tu-proyecto>.vercel.app` *(lo actualizas en cuanto Vercel te dé la URL)*
4. En el servicio del Backend → **Settings → Networking → Generate Domain** para obtener tu URL HTTPS (ej. `https://tribuna-pay-production.up.railway.app`).
5. Verifica salud en:
   ```text
   https://<tu-backend>.up.railway.app/health
   ```
   Debe responder `200 OK` con `postgres: "up"` y `redis: "up"` (las tablas `clubs`, `catalog_items`, `orders` y `payment_events` se crean y siembran automáticamente).

---

## Paso 4 — Desplegar Frontend PWA en Vercel (\$0/mes)

1. Entra a [vercel.com](https://vercel.com) → **Add New… → Project** → importa tu repo `tribuna_pay`.
2. **MUY IMPORTANTE:** en **Root Directory**, selecciona **`frontend`** (usará [`frontend/vercel.json`](frontend/vercel.json)).
3. En **Environment Variables**, agrega:
   - `VITE_API_BASE_URL=https://<tu-backend>.up.railway.app` *(sin diagonal final)*
4. Haz clic en **Deploy**.
5. Copia la URL final de Vercel (`https://<tu-proyecto>.vercel.app`) y pégala en la variable `CORS_ORIGIN` del Backend en Railway (para que acepte peticiones desde tu frontend).

---

## Paso 5 — Conectar Webhook real en el portal de Pey

1. En [portal.pey.mx](https://portal.pey.mx) → **Webhooks** → registra:
   ```text
   https://<tu-backend>.up.railway.app/api/v1/webhooks/pey
   ```
2. Copia el secreto de firma (`whsec_...`) a la variable `PEY_WEBHOOK_SECRET` en Railway y redeploya el backend.
3. ¡Listo! Prueba en tu URL de Vercel creando una orden, accediendo al **Panel del Club** con tu `ADMIN_PASSCODE` y al **Escáner Staff** con tu `STAFF_PASSCODE`.
