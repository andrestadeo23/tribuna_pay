# 🏟️ TribunaPay — Plataforma Marca Blanca para Eventos y Recintos Deportivos con CoDi vía Pey

> **Tagline:** Compra boletos, pide alimentos y bebidas desde tu asiento y adquiere souvenirs oficiales del club pagando al instante con CoDi vía Pey (0% comisión), con persistencia en PostgreSQL, pases QR offline y control atómico de inventario y accesos.

---

## ✨ Capacidades Principales

- **Plataforma Marca Blanca Multi-Club:** Presets configurables por club/estadio (`Atlético Metropolitano`, `Rayos del Norte FC`, `Deportivo Pacífico FC`), colores dinámicos, emblema y evento activos persistidos en PostgreSQL.
- **3 Canales de Venta Unificados:** **Entradas** (`TICKET`), **Alimentos y Bebidas** (`FOOD_DRINK`) y **Souvenirs Oficiales** (`SOUVENIR`) sobre el mismo motor transaccional (`PENDING_PAYMENT` → `PAID` → `REDEEMED` | `EXPIRED` | `FAILED`).
- **Idempotencia en 4 Capas:** `Idempotency-Key` en cliente, lock atómico en Redis, tabla `payment_events` con `UNIQUE(provider_event_id)` (Standard Webhooks de Pey) y redención atómica de un solo uso en PostgreSQL.
- **Control Real de Inventario:** Validación previa al checkout (`409 INSUFFICIENT_STOCK`), descuento atómico dentro de la transacción de pago aprobado (`FOR UPDATE`, sin doble descuento ante webhooks duplicados) y reabastecimiento rápido desde el Panel Admin.
- **Autenticación y Roles (RBAC):** Tokens firmados HMAC-SHA256 (`TPA1...`) con roles `ADMIN` (Panel del Club, branding, catálogo, inventario y tablero de ventas) y `STAFF` (Escáner Operativo de puertas/barra/tienda), manteniendo la Tienda del Aficionado 100% pública.
- **Resiliencia Offline en Estadio:** Catálogo Cache-First (`Redis` + `ETag 304` + `localStorage`) y pases QR firmados (`TP1...`) guardados localmente en el dispositivo del aficionado.

---

## 🏗️ Arquitectura del Sistema

```text
[PWA Aficionado / Panel Admin / Escáner Staff (React + Vite)]
        │
        ├── 1. GET  /api/v1/catalog             (PostgreSQL -> Redis + ETag 304 + Cache-First)
        ├── 2. POST /api/v1/orders              (Header: Idempotency-Key + validación de stock)
        │          │
        │          ▼
        │   [Backend API] ──► [Redis: Lock idemp:{key} + Rate Limiters]
        │          │
        │          ├──► Crea Order (PENDING_PAYMENT, club_id) en PostgreSQL
        │          └──► Llama API de Pey -> Genera Cobro CoDi (QR / Push)
        │
        ├── 3. POST /api/v1/webhooks/pey        (Standard Webhooks HMAC + idempotencia)
        │          │
        │          ├──► Transacción atómica -> Order pasa a PAID
        │          ├──► Descuenta stock de catalog_items + invalida caché Redis
        │          └──► Firma Token de Redención QR (HMAC-SHA256)
        │
        ├── 4. GET  /api/v1/orders/:id/pass     (Guarda QR firmado offline en el dispositivo)
        ├── 5. POST /api/v1/auth/login          (Emite Bearer token HMAC para ADMIN o STAFF)
        ├── 6. Panel Admin (Rol ADMIN)          (Branding, CRUD catálogo, PATCH stock, GET orders)
        └── 7. Escáner Staff (Rol STAFF|ADMIN)  ──► POST /api/v1/redeem (PAID -> REDEEMED atómico)
```

---

## 🗄️ Modelo de Datos (PostgreSQL)

El esquema base vive en [`backend/db/init.sql`](backend/db/init.sql) y además se aplica/siembra automáticamente de forma idempotente al arrancar el backend mediante [`backend/src/db/schema.ts`](backend/src/db/schema.ts):

- **`clubs`**: perfiles marca blanca de clubes y estadios (`club_name`, `stadium_name`, `primary_color`, `accent_color`, `is_active` con índice único parcial para garantizar un único club activo).
- **`catalog_items`**: productos aislados por club (`PRIMARY KEY (club_id, id)`), sección (`TICKET`, `FOOD_DRINK`, `SOUVENIR`), precio, `stock` (nullable para ilimitado, `CHECK (stock >= 0)`), metadatos y soft-delete de defaults.
- **`orders`**: órdenes con `idempotency_key` único, `club_id`, snapshot JSONB de artículos, monto total, `pey_charge_id`, `codi_payload`, `redemption_token` y timestamps de ciclo de vida.
- **`payment_events`**: bitácora idempotente de webhooks de Pey con `UNIQUE(provider_event_id)`.

---

## 🔌 Contratos de API

| Método   | Endpoint                              | Acceso            | Descripción                                               |
| :------- | :------------------------------------ | :---------------- | :-------------------------------------------------------- |
| `GET`    | `/health`                             | Público           | Estado del servicio y dependencias (`postgres`, `redis`)  |
| `GET`    | `/api/v1/catalog`                     | Público           | Club activo, presets, entradas, alimentos y souvenirs     |
| `POST`   | `/api/v1/orders`                      | Público           | Crea orden idempotente, valida stock y genera cobro CoDi  |
| `GET`    | `/api/v1/orders/:id`                  | Público           | Consulta estado de pago y token QR de la orden            |
| `GET`    | `/api/v1/orders/:id/pass`             | Público           | Obtiene el pase digital offline-ready firmado             |
| `POST`   | `/api/v1/webhooks/pey`                | Standard Webhooks | Procesa confirmación de pago, descuenta stock y firma QR  |
| `POST`   | `/api/v1/dev/simulate-pey-webhook`    | Solo dev          | Simula pago aprobado/rechazado/expirado y reenvío doble   |
| `POST`   | `/api/v1/auth/login`                  | Público (RL)      | Autentica operador (`ADMIN` o `STAFF`) y emite Bearer JWT |
| `GET`    | `/api/v1/auth/me`                     | `STAFF` / `ADMIN` | Verifica sesión Bearer activa                             |
| `POST`   | `/api/v1/redeem`                      | `STAFF` / `ADMIN` | Valida y quema el QR atómicamente (`PAID → REDEEMED`)     |
| `GET`    | `/api/v1/orders`                      | `ADMIN`           | Tablero de ventas y órdenes recientes (opcional `?clubId`) |
| `POST`   | `/api/v1/catalog/club`                | `ADMIN`           | Cambia de preset o edita branding del club activo         |
| `POST`   | `/api/v1/catalog/items`               | `ADMIN`           | Publica entrada, alimento/bebida o souvenir               |
| `PATCH`  | `/api/v1/catalog/items/:id/stock`     | `ADMIN`           | Ajusta o reabastece stock (`number >= 0` o `null`)        |
| `DELETE` | `/api/v1/catalog/items/:id`           | `ADMIN`           | Retira un artículo del catálogo del club activo           |
| `POST`   | `/api/v1/catalog/reset`               | `ADMIN`           | Restaura los artículos base del club activo               |

---

## 🚀 Arranque Local

1. **Levantar PostgreSQL y Redis con Docker:**
   ```bash
   npm run docker:up
   ```
2. **Configurar variables de entorno:** copia `.env.example` a `.env` y ajusta tus llaves de Pey (`PEY_MOCK_MODE=true` permite pruebas locales sin llamadas bancarias reales).
   - Claves operativas por defecto en desarrollo (`NODE_ENV=development`):
     - **Admin:** `admin-codi-2026`
     - **Staff:** `staff-codi-2026`
   - En `NODE_ENV=production`, el backend valida fail-fast que todos los secretos (`QR_SIGNING_SECRET`, `AUTH_TOKEN_SECRET`, `PEY_WEBHOOK_SECRET`, `PEY_API_KEY`, `ADMIN_PASSCODE`, `STAFF_PASSCODE`) sean fuertes y no usen valores por defecto.
3. **Instalar dependencias e iniciar backend y frontend:**
   ```bash
   npm install
   npm run dev:backend
   npm run dev:frontend
   ```
4. **Pruebas y verificación:**
   ```bash
   npm --workspace backend run test
   npm run typecheck
   npm run build
   ```

---

## 🎬 Flujo de Demo End-to-End

1. **Tienda del Aficionado (Pública):** Selecciona entradas, alimentos o souvenirs, genera el cobro CoDi vía Pey (con `Idempotency-Key` visible) y confirma el pago. Al aprobarse, el stock se descuenta automáticamente y el pase QR queda guardado offline.
2. **Resiliencia Offline:** Activa modo sin conexión en el navegador y muestra el pase QR desde **Mis Pases**.
3. **Escáner Staff (Rol `STAFF` o `ADMIN`):** Inicia sesión en **Escáner Staff**, valida el QR (`PAID → REDEEMED`) y vuelve a escanear para demostrar el bloqueo instantáneo (`409 ALREADY_REDEEMED`).
4. **Panel del Club (Rol `ADMIN`):** Inicia sesión como administrador para ver métricas de ventas y ahorro de comisión vs. tarjeta, reabastecer stock (`+10` o cantidad exacta), publicar nuevos productos o cambiar de club/branding en vivo con persistencia en PostgreSQL.
