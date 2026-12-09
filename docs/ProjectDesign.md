# ProjectDesign.md — System Architecture & Design

> Architecture and design reference for **農圃飯店 FARM HOUSE RESTAURANT — 智能庫存管理系統**.

---

## 1. Design Philosophy

The system is architected around four core principles:

1. **Data Structures First**: Every operational workflow—invoice OCR, manual intake, dry-goods soaking, physical stock counting, CSV export, and AI Q&A—operates on a single canonical set of strongly typed entities (`Sku`, `Intake`, `SoakBatch`, `StockCount`) shared between client and server (`src/lib/schemas.ts`).
2. **Clean Zero-Baseline Accounting**: The catalog starts from the restaurant's real 59-item accounting list across 11 core categories (`CORE_STOCK_CATEGORIES`) with zeroed quantities and unit prices, eliminating misleading synthetic balances while guiding staff to populate opening stock via inline editing or physical stock count.
3. **Atomic Consistency Across Workflows**: Receiving stock updates theoretical quantity, latest unit price (except `$0` monthly unpriced deliveries), and the latest stock count baseline inside one atomic operation so day-to-day deliveries never fabricate phantom stock-count losses.
4. **Graceful Degradation**: Every external dependency (PostgreSQL, BytePlus ModelArk Vision/Chat API, network connectivity) degrades cleanly—falling back to an in-memory seed repository, real December 2026 demo invoices, or live-context local Cantonese answers without breaking staff workflows.

---

## 2. System Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Client Browser SPA (React 19 + Vite 8 + Tailwind CSS 4)                 │
│                                                                         │
│  App.tsx (Auth Gate + 7-Route History Router)                           │
│    └─ AppShell (Desktop Sidebar / Mobile 5-Tab Bar + 8s Sync Poller)    │
│         ├─ Dashboard (/)           ├─ Inventory Table (/inventory)      │
│         ├─ OCR Intake (/intake)    ├─ Manual Intake (/manual-intake)    │
│         ├─ Stock Count (/count)    ├─ Soak Management (/soak)           │
│         └─ AI Assistant (/assistant)                                    │
│                                                                         │
│  Zustand Store (src/lib/store.ts)                                       │
│    ├─ Optimistic/authoritative state synced via version polling         │
│    ├─ mutationEpoch guard against stale GET /api/inventory overwrites   │
│    └─ localStorage cache (cleared immediately on logout / 401)          │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ HTTPS / Same-Origin JSON & Multipart
                                │ Cookie: farmhouse_session (HttpOnly)
                                │ Header: X-Requested-With: fetch
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Express API Server (server/app.ts)                                      │
│  Entrypoints: server.ts (Node 22 / Cloud Run) | api/index.ts (Vercel)   │
│                                                                         │
│  Middleware Pipeline:                                                   │
│   ├─ Cache-Control: no-store on /api/*                                  │
│   ├─ requireAuth (HMAC-SHA256 stateless cookie verification)            │
│   ├─ verifyCsrfRequest (X-Requested-With or same-host Origin)           │
│   ├─ requireRole("manager") on privileged reset                         │
│   ├─ Rate Limiters (10/15m IP login; 30/hr session AI guard)            │
│   └─ Zod request validation + unified apiErrorHandler                   │
│                                                                         │
│  Routes:                                                                │
│   ├─ /api/auth/*     -> server/routes/auth.ts  + server/auth.ts         │
│   ├─ /api/inventory  -> server/routes/inventory.ts                      │
│   ├─ /api/{skus,intakes,soaks,counts,demo/reset}                        │
│   └─ /api/{ocr,chat} -> server/routes/ai.ts + server/llm.ts             │
└──────────────┬───────────────────────────────────────┬──────────────────┘
               │                                       │
               ▼                                       ▼
┌────────────────────────────────────┐   ┌────────────────────────────────┐
│ InventoryRepository                │   │ BytePlus ModelArk API          │
│ (server/repository.ts)             │   │ (server/llm.ts)                │
│                                    │   │                                │
│ • PostgresInventoryRepository      │   │ • Vision OCR (prompts/ocr.md)  │
│   (when DATABASE_URL is valid;     │   │   -> extractJsonObject         │
│    lazy DDL + 59-SKU seed via      │   │   -> mapOcrRawToReview         │
│    server/db.ts)                   │   │      (HK units + math checks)  │
│ • InMemorySeedRepository           │   │ • Streaming Chat               │
│   (default preview fallback;       │   │   (prompts/chat.md + live DB   │
│    deep-cloned state snapshots)    │   │    context -> UTF-8 stream +   │
│                                    │   │    <chart> JSON blocks)        │
└────────────────────────────────────┘   └────────────────────────────────┘
```

---

## 3. Core Data Model & Relationships

### 3.1 Domain Entities (`src/lib/schemas.ts`)

```text
Sku (1) ──────────< IntakeLine (N) >────────── (1) Intake
 │
 ├────────────────< SoakBatch (N)
 │
 └────────────────< StockCountItem (N) >────── (1) StockCount

InventoryState (versioned aggregate snapshot)
 ├── version: number (strictly monotonic on every mutation)
 ├── storage: "postgres" | "memory-seed"
 ├── skus: Sku[]
 ├── intakes: Intake[]
 ├── soaks: SoakBatch[]
 ├── counts: StockCount[]
 ├── monthlyUsage: MonthlyUsagePoint[]
 └── suppliers: string[]
```

| Entity | Primary Key | Key Fields & Relationships |
| --- | --- | --- |
| **`Sku`** | `id` (`sku-001`…) | `itemCode` (unique accounting/supplier code), `name`, `category` (15 types), `typeNameEn`, `summaryType`, `accountId` (14 P&L GL codes), `accountDescription`, `unit` (12 units), `unitPrice` (2-decimal HKD), `theoreticalQty`, `minQty`, `yieldStd`, optional `headCount` |
| **`Intake`** | `id` | `supplier`, optional `invoiceNo`, `date` (`YYYY-MM-DD` HKT), `source` (`"ocr" \| "manual"`), `lines: IntakeLine[]`, `total` (2-decimal HKD) |
| **`IntakeLine`** | composite | `skuId` (`Sku.id`), `rawName`, `qty`, `unit`, `unitPrice` (2-decimal HKD, `>= 0`), `confidence` (`0..1`) |
| **`SoakBatch`** | `id` | `skuId` (`Sku.id`), `batchNo` (unique prefix + MMDD, e.g. `FM-1208`), `dryWeight`, `wetWeight` (`null` while in progress), `startedAt`, optional `finishedAt` |
| **`StockCount`** | `id` | `date`, `items: { skuId, actualQty }[]` |
| **`OcrReviewPayload`** | ephemeral | `isInvoice`, `supplier`, optional `supplierNameEn`, `invoiceNo`, `date`, `lines: OcrReviewLine[]`, `total` (stated), `computedTotal`, `checks: { lineMathOk, sumMatchesTotal }`, `warnings[]`, per-field confidence scores, and CSV metadata (`supplierSku`, `department`, `packSpec`, `pricingStatus`, `suggestedCategory`) |

### 3.2 Category, Unit & P&L GL Account Taxonomy

The system maintains **14 P&L General Ledger accounts** in exact financial statement order (`52000` Opening Stock at top through `53000` Closing Stock at bottom) and **15 stock categories** split into two tiers:

- **11 Core Stock Categories (`CORE_STOCK_CATEGORIES`)** — always visible in dashboard charts, stock count groups, and filters:
  - Dried Seafood (`50021`, soakable where applicable): `燕窩`, `鮑魚`, `魚翅`, `花膠`, `海參`, `石斛`, `海味`, plus `臘味` (`50021`, non-soakable)
  - Fresh Seafood (`50022`): `海鮮`
  - Beverage (`50050`): `茶葉`, `酒類`
- **4 Operational Invoice Categories (`OPERATIONAL_CATEGORIES`)** — supported in schemas, OCR one-click SKU creation, and manual add, and automatically surfaced in dashboard charts and filters once items exist in them:
  - `肉類禽畜` → `50000` (`COGS - Meat 肉類採購`)
  - `糧油雜貨` → `50020` (`COGS - Grocery 雜貨採購`)
  - `點心原料` → `50200` (`COGS-Dim Sum 點心`)
  - `消耗品` → `80110` (`Consumable Exp  消耗品費用`)
- **12 Canonical Units (`UNITS`)**: `斤`, `兩`, `隻`, `克`, `罐`, `樽`, `條`, `盒`, `包`, `箱`, `打裝`, `40磅`.

### 3.3 Relational Persistence (`server/db.ts`)

When `DATABASE_URL` starts with `postgres://` or `postgresql://`, `PostgresInventoryRepository` runs lazy, single-flight idempotent bootstrapping (`ensureDatabaseReady`) inside a transaction:

- Creates 7 tables: `inventory_meta`, `skus`, `intakes`, `intake_lines`, `soaks`, `stock_counts`, `stock_count_items`.
- Uses `DOUBLE PRECISION` for all quantities and prices (`unit_price`, `theoretical_qty`, `total`, `qty`) so fractional decimals (`6.6`, `24.2`, `57.2`) persist losslessly.
- Seeds the 59 `SEED_SKUS` only when `SELECT COUNT(*) FROM skus` equals `0`.
- Configures SSL automatically for remote hosts (such as Supabase Transaction/Session Pooler) while disabling SSL for `localhost`/`127.0.0.1` or `sslmode=disable`.

---

## 4. State Synchronization & Concurrency Design

Client state lives in a single Zustand store (`src/lib/store.ts`) backed by `localStorage` (`farmhouse-inventory-v3`):

1. **Monotonic Versioning**: Every server write increments `version` (`inventory_meta.version` in Postgres, integer counter in memory).
2. **Lightweight Polling**: `AppShell` polls `GET /api/inventory?sinceVersion=<version>` every 8 seconds (only while `document.visibilityState === "visible"`), plus on window focus and tab visibility restore. If unchanged, the server returns `{ unchanged: true, version }` without serializing the full snapshot.
3. **Race Prevention (`mutationEpoch`)**: A client-side epoch counter increments on every login, logout, and mutation. Any in-flight poll that started before a mutation finishes is silently discarded so slow polls never clobber fresh user edits.
4. **Cold-Start Recovery (`skuSnapshot`)**: When submitting an intake, the client attaches a lightweight `skuSnapshot` for each referenced SKU. If an in-memory serverless instance recycled between SKU creation and intake confirmation, `InMemorySeedRepository.addIntake` transparently restores the missing SKU before applying the intake.

---

## 5. AI Pipeline Architecture

### 5.1 Vision Invoice OCR (`POST /api/ocr`)
1. **Client Compression (`src/lib/image.ts`)**: Resizes uploaded/camera photos to `<= 1600px` on the longest edge and compresses to JPEG under the `2 MB` server multer cap.
2. **Server Vision Inference (`server/llm.ts`)**: Sends the base64 image with `prompts/ocr.md` to BytePlus ModelArk (`temperature: 0.1`, `json_object` response format). Client disconnects abort the upstream fetch via `AbortController`.
3. **Deterministic Post-Processing (`server/ocr-mapper.ts` & `server/units.ts`)**:
   - Extracts JSON defensively (`extractJsonObject`) and validates against `ocrRawResponseSchema`.
   - Normalizes Hong Kong handwritten/bilingual units (`両`/`两` → `兩`, `司馬斤`/`catty` → `斤`, `kg`, `g`) and converts compatible weight units using `1 斤 = 16 兩 = 600g` with linked unit-price conversion.
   - Matches lines against live catalog SKUs, checks line arithmetic (`qty × unitPrice ≈ rawSubtotal`) and invoice totals, and flags price increases strictly `> 1%`.
4. **Real December 2026 Demo Mode (`src/lib/data/december-invoices.ts`)**: Exposes all 5 real December 2026 Farm House invoices (14 line items) with deterministic `matchOcrLinesToLiveSkus` auto-binding so previously created SKUs bind automatically without duplicate prompts.

### 5.2 Cantonese AI Inventory Assistant (`POST /api/chat`)
1. **Server-Authoritative Context (`server/context-builder.ts`)**: Clients send only `messages` (thin payload). The server fetches the authoritative `InventoryState` from `InventoryRepository` and renders `prompts/chat.md` with live KPIs, SKU values, soak yields, and latest stock-count variances.
2. **Streaming & Inline Charts (`src/lib/chart-parser.ts`)**: Responses stream as chunked UTF-8 text. Embedded `<chart>{...}</chart>` blocks are hidden while incomplete during streaming, validated via `chatChartSchema` once closed, and rendered inline as responsive Recharts bar/line charts.
3. **Offline/Quota Fallback (`src/lib/api.ts`)**: On timeout (`20s`), `429`, or `502`/`503`, `buildContextAwareFallback` answers directly from live Zustand store data (including valid `<chart>` JSON blocks) and surfaces a dismissible notice banner.

---

## 6. Security Architecture

- **Authentication (`server/auth.ts`)**: Supports single demo credentials (`DEMO_USERNAME` + `DEMO_PASSWORD`), multi-user JSON (`STAFF_ACCOUNTS` with `role: "staff" | "manager"`), or one-time first-run preview credential claiming (hashed with per-user random salt `scrypt`). Password checks use constant-time `crypto.timingSafeEqual` with a dummy comparison on unknown usernames to prevent timing leaks.
- **Session Transport**: Stateless HMAC-SHA256 signed payload stored in cookie `farmhouse_session` (`Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=None; Partitioned` — compatible with cross-site iframe previews).
- **CSRF Protection (`verifyCsrfRequest`)**: All non-GET/HEAD/OPTIONS routes require either an explicit `X-Requested-With` header or an `Origin` header matching `X-Forwarded-Host` / `Host`.
- **Rate Limiting**: In-memory sliding window limiters with bounded bucket eviction (`MAX_BUCKETS = 2000`): 10 login/setup attempts per IP per 15 minutes; `RATE_LIMIT_PER_SESSION` (default 30) AI requests per user/session per hour.

---

## 7. Frontend Information Architecture & Visual Design

### 7.1 Navigation Hierarchy
The app provides 7 client routes organized cleanly into **5 primary navigation slots** on both desktop sidebar and mobile bottom bar (`AppShell.tsx`):

| Primary Nav Tab | Route | Embedded Sub-Route | Rationale |
| --- | --- | --- | --- |
| **總覽** (Dashboard) | `/` | — | Immediate KPIs, charts, and follow-up exceptions |
| **總表** (Inventory) | `/inventory` | — | Full 59+ SKU accounting ledger, 14 GL filters, inline edit, CSV export |
| **入貨** (Intake) | `/intake` | `/manual-intake` | Single receiving hub: camera/upload OCR, manual entry button, 5-invoice real demo picker |
| **盤點** (Stock Count) | `/count` | `/soak` | Single stock control hub: physical count by category + direct entry to soak yield management |
| **AI** (Assistant) | `/assistant` | — | Direct 1-tap access to Cantonese AI query & charting |

### 7.2 Visual Design System
- **Palette**: Warm parchment canvas `#f8f6f0`, pure white cards `#ffffff`, deep heritage green `#253b33` (hover `#1b2c26`) for primary chrome and CTAs, muted gold `#ab8c5c` / `#d6be96` for section labels and accents, crimson `#991b1b` (`text-red-800`) exclusively for losses/low stock/math alerts, and warm amber for low-confidence OCR or `月結待填價`.
- **Typography**: `Plus Jakarta Sans` + `PingFang HK` / `Noto Sans HK` sans stack; `IBM Plex Mono` monospace; `.tabular-nums` on every numeric column.
- **Surface Discipline**: Single-elevation cards (`border border-stone-200 rounded-sm`), hairline `divide-y` lists, zero decorative status pills, compact 48px mobile sticky header, `>= 44px` touch targets, and `>= 16px` native input font size.

---

## 8. Deployment Topology

| Target | Entry Point | Static Assets | Port Handling |
| --- | --- | --- | --- |
| **Local / AI Studio Dev** | `npm run dev` (`tsx server.ts`) | Vite middleware (`DISABLE_HMR=true` disables WS/watch) | CLI `--port` or `3000` (avoids dev container nginx `8080`) |
| **Cloud Run Production** | `npm start` (`node server.ts`, `NODE_ENV=production`) | Express serves compiled `dist/` + SPA fallback | Honors `process.env.PORT` (default `8080` on Cloud Run) |
| **Vercel Serverless** | `api/index.ts` via `vercel.json` | Vercel CDN serves `dist/` (`includeFiles: "prompts/**"`, `maxDuration: 30`) | Managed by Vercel runtime |
