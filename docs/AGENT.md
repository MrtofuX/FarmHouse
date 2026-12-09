# AGENT.md — Engineering & Coding Agent Guide

> Repository operating manual for **農圃飯店 FARM HOUSE RESTAURANT — 智能庫存管理系統** (Farm House Intelligent Inventory Management System).

---

## 1. Project Snapshot

| Dimension | Implementation |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS 4 (`@tailwindcss/vite`), Zustand 5 (with `localStorage` cache), Recharts 3, Lucide icons |
| **Backend** | Express 4 running on Node.js 22 native TypeScript (`server.ts` for local/Cloud Run; `api/index.ts` for Vercel serverless) |
| **Persistence** | Dual-mode `InventoryRepository`: PostgreSQL (`pg`, e.g., Supabase Pooler) when `DATABASE_URL` is configured; 59-SKU in-memory seed store (`InMemorySeedRepository`) otherwise |
| **AI Services** | Server-side BytePlus ModelArk OpenAI-compatible Chat Completions API (`ARK_API_KEY`, `ARK_MODEL`, `ARK_BASE_URL`) for Vision Invoice OCR and streaming Cantonese Chat, with deterministic fallbacks |
| **Validation** | Shared Zod 4 schemas in `src/lib/schemas.ts` enforced across API boundaries |
| **Tests** | Node built-in test runner (`node:test`) executed via `tsx --test` across 9 test files (53 tests) |

---

## 2. Repository Structure

```text
/
├── server.ts                   # Main HTTP entry point (Express API + Vite middleware in dev / dist static in prod)
├── api/index.ts                # Vercel serverless wrapper exporting createApiApp()
├── vite.config.ts              # Vite 8 config (React, Tailwind, src/assets copy, DISABLE_HMR watch rules)
├── vercel.json                 # Vercel rewrites (/api/* -> /api/index, SPA fallback) & prompts/** bundling
├── index.html                  # SPA HTML entry point (Traditional Chinese HK title/meta)
├── metadata.json               # App manifest (camera permission, name, description)
├── .env.example                # Documented server-side environment variables
├── prompts/
│   ├── ocr.md                  # Vision OCR extraction system prompt (strict JSON output)
│   └── chat.md                 # Cantonese inventory assistant prompt (supports <chart> JSON blocks)
├── mocks/
│   ├── ocr-sample.json         # Real December 2026 sample invoice (#88241 偉達行貿易有限公司)
│   └── chat-fallback.json      # Starter Cantonese chat suggestions
├── public/assets/aistudio/     # Uploaded December 2026 invoice CSV seed reference
├── server/
│   ├── app.ts                  # createApiApp(): JSON parser, no-store headers, routers, unified error handler
│   ├── config.ts               # Env config & resolvePort() (CLI --port > prod PORT > dev 3000)
│   ├── auth.ts                 # Scrypt/constant-time verification, HMAC-SHA256 signed cookies, first-run claim
│   ├── middleware.ts           # requireAuth, requireRole, verifyCsrfRequest, rate limiters, apiErrorHandler
│   ├── db.ts                   # pg Pool + idempotent CREATE TABLE & 59-SKU bootstrap (ensureDatabaseReady)
│   ├── repository.ts           # InventoryRepository interface, InMemorySeedRepository, PostgresInventoryRepository
│   ├── llm.ts                  # BytePlus ModelArk Vision OCR & streaming Chat + defensive JSON extractor
│   ├── ocr-mapper.ts           # Raw OCR JSON -> OcrReviewPayload (HK unit conversion, SKU matching, math audit)
│   ├── units.ts                # Hong Kong weight conversion (1 斤 = 16 兩 = 600g) & unit alias normalization
│   ├── context-builder.ts      # Server-authoritative inventory context serializer for chat prompt injection
│   ├── routes/
│   │   ├── auth.ts             # /api/auth/{me,login,setup,logout}
│   │   ├── inventory.ts        # /api/{health,inventory,skus,intakes,soaks,counts,demo/reset}
│   │   └── ai.ts               # /api/{ocr,chat}
│   └── *.test.ts               # 7 backend test suites (auth, context-builder, llm, middleware, ocr-mapper, repository, units)
├── src/
│   ├── main.tsx                # React 19 root mount
│   ├── App.tsx                 # Auth gate + client route switch (7 routes)
│   ├── index.css               # Tailwind v4 @import + Farm House theme tokens + mobile input sizing
│   ├── lib/
│   │   ├── schemas.ts          # Canonical types, 15 categories, 14 P&L GL accounts, 12 units, Zod schemas
│   │   ├── calc.ts             # Pure math (stockValue, yieldRate, variance, priceSpike, round2, HKD/weight formatters)
│   │   ├── router.ts           # Lightweight History API router (7 valid AppRoutes)
│   │   ├── store.ts            # Zustand store, 8s polling sync, mutationEpoch race guard, localStorage cache
│   │   ├── api.ts              # Client AI wrappers (/api/ocr, /api/chat), December demo picker data, chat fallback
│   │   ├── inventory-csv.ts    # Table filter/sort + formula-injection-safe UTF-8 BOM CSV serializer
│   │   ├── chart-parser.ts     # Extracts validated <chart> JSON blocks from streamed chat markdown
│   │   ├── image.ts            # Client-side canvas image compression (<= 1600px long edge) for OCR uploads
│   │   ├── date.ts             # Asia/Hong_Kong ISO date formatting helpers
│   │   ├── data/
│   │   │   ├── repository.ts   # Typed HTTP client for /api/* with X-Requested-With CSRF header
│   │   │   ├── seed.ts         # 59 zero-baseline Farm House SKUs + 5 real December suppliers + internal transfer
│   │   │   └── december-invoices.ts # 5 real Dec 2026 invoices (14 lines) + live SKU matching helpers
│   │   └── *.test.ts           # 2 frontend logic test suites (calc.test.ts, chart-parser.test.ts)
│   └── components/
│       ├── layout/AppShell.tsx # Desktop sidebar + mobile 48px header + 5-tab mobile bottom bar + account sheet
│       ├── auth/LoginPage.tsx  # Login and first-run preview credential setup UI
│       ├── dashboard/DashboardPage.tsx
│       ├── inventory/InventoryTablePage.tsx
│       ├── intake/OcrIntakePage.tsx
│       ├── manual-intake/ManualIntakePage.tsx
│       ├── count/StockCountPage.tsx
│       ├── soak/SoakPage.tsx
│       ├── assistant/AssistantPage.tsx
│       └── ui/                 # Shared PageHeader, SectionLabel
└── docs/
    ├── AGENT.md                # This file
    ├── ProjectDesign.md        # System architecture, data structures, and design system
    └── spec.md                 # Functional, domain, and REST API specification
```

---

## 3. Commands & Workflows

| Task | Command | Notes |
| --- | --- | --- |
| **Start dev server** | `npm run dev` | Runs `tsx server.ts` with Vite middleware on port `3000` (honors `--port`). |
| **Start production** | `npm start` | Runs `node server.ts` natively on Node.js 22 (serves `dist/` + `/api/*`, honors `PORT`). |
| **Build frontend** | `npm run build` | Runs `vite build` into `dist/` and copies `src/assets/` if present. |
| **Typecheck / Lint** | `npm run lint` | Runs `tsc --noEmit` across client and server TypeScript. |
| **Run all unit tests** | `npx --yes tsx --test server/*.test.ts src/lib/*.test.ts` | Executes all 9 suites (53 tests). No `npm test` script is defined in `package.json`. |
| **Clean build output** | `npm run clean` | Removes `dist` and `server.js`. |

---

## 4. Non-Negotiable Technical Invariants

Follow these rules strictly when editing this codebase:

### 4.1 Node.js 22 Native TypeScript ESM Compatibility
- Production deployment runs `node server.ts` directly (no server build step).
- **Every relative import** inside `server.ts`, `api/index.ts`, `server/**/*.ts`, and any `src/lib/**/*.ts` module transitively imported by the server (`schemas.ts`, `calc.ts`, `data/seed.ts`, `data/december-invoices.ts`) **MUST include explicit `.ts` extensions** (e.g., `import { round2 } from "./calc.ts";`).
- Omitting `.ts` breaks Cloud Run startup with `ERR_MODULE_NOT_FOUND`.
- Never use CommonJS globals (`__dirname`, `require`) in ESM modules; use `import.meta.dirname` or `fileURLToPath(import.meta.url)`.

### 4.2 Dev Server & Container Port Rules
- In AI Studio dev containers, `nginx` listens on `0.0.0.0:8080` and proxies to the dev server on `3000`, while `PORT=8080` may be inherited in the environment.
- Keep `resolvePort()` in `server/config.ts`: CLI `--port` wins first; in `NODE_ENV=production`, `process.env.PORT` (e.g., `8080` on Cloud Run) is honored; in development, inherited `PORT=8080` falls back to `3000`.
- Keep `DISABLE_HMR=true` handling in `server.ts` (`hmr: false, ws: false`) so Vite does not bind port `24678` and fail restarts, and never alter the `hmr`/`watch` block in `vite.config.ts`.

### 4.3 Domain & Data Integrity Invariants
- **59 Zero-Baseline Catalog**: `SEED_SKUS` in `src/lib/data/seed.ts` holds 59 real Farm House SKUs across `11` `CORE_STOCK_CATEGORIES` initialized with `theoreticalQty: 0`, `unitPrice: 0`, `minQty: 0`. Do not inject fake stock balances into the baseline.
- **15 Categories & 14 GL Accounts**: `CATEGORIES` combines 11 `CORE_STOCK_CATEGORIES` + 4 `OPERATIONAL_CATEGORIES` (`肉類禽畜`, `糧油雜貨`, `點心原料`, `消耗品`). `ACCOUNT_IDS` preserves the exact 14-item P&L sequence (`52000` first, `53000` last), including the intentional `COGS - Commission-Platform Sales平台?` label for `55050`.
- **2-Decimal Monetary Precision**: Always use `round2()` from `src/lib/calc.ts` (never `Math.round()`) for intake line unit prices, subtotals, intake totals, and SKU unit prices so fractional prices like `HK$6.60`, `HK$24.20`, and `HK$57.20` stay exact.
- **Monthly Unpriced Intake (`$0`)**: When an intake line has `unitPrice === 0` (e.g., `香港坤泰雞鴨 — 鮮雞`, `pricingStatus: "unpriced_monthly"`), increment `theoreticalQty` atomically and do **not** overwrite an existing positive `sku.unitPrice`.
- **No Artificial Stock-Count Variance**: Recording an intake must adjust both `sku.theoreticalQty` and the latest `StockCount`'s `actualQty` for affected SKUs so receiving goods never creates false inventory shrinkage.
- **Cold-Start SKU Recovery**: `POST /api/intakes` supports optional `skuSnapshot` per line so serverless memory resets can recreate newly created SKUs atomically before recording an intake.

### 4.4 Security Invariants
- Never expose `ARK_API_KEY`, `DATABASE_URL`, `AUTH_SECRET`, `DEMO_PASSWORD`, or `STAFF_ACCOUNTS` to client bundles or API responses.
- Every state-changing API endpoint (`POST`, `PATCH`) must keep `verifyCsrfRequest` (accepts explicit `X-Requested-With` header or same-host `Origin`).
- Every domain/AI route except `/api/health` and `/api/auth/*` must enforce `requireAuth`.
- `POST /api/demo/reset` must remain `requireRole("manager")` and require `{ confirmLiveReset: true }` when backed by PostgreSQL.
- Preserve CSV formula-injection neutralization (`escapeCsvCell` prefixing leading `=`, `+`, `-`, `@`) in `src/lib/inventory-csv.ts`.
- Never use `window.alert`, `window.confirm`, or `window.open` (breaks in iframe environments).

### 4.5 Visual & Mobile UX Invariants
- Preserve the **Farm House Editorial** visual language: `#f8f6f0` warm parchment canvas, `#253b33` deep heritage green primary, `#ab8c5c` muted gold accents, `#991b1b` (`text-red-800`) crimson alert text, sharp `rounded-sm` single-elevation surfaces, and hairline `border-stone-200` dividers.
- Avoid decorative status pills; prefer quiet inline metadata separated by `·`.
- Apply `tabular-nums` to all financial figures, weights, item codes, and dates.
- Keep form inputs `>= 16px` (`src/index.css`) to prevent iOS Safari auto-zoom, touch targets `>= 44px`, and zero horizontal overflow at `390px` viewport width.
- Maintain the 5-tab mobile bottom navigation (`總覽`, `總表`, `入貨`, `盤點`, `AI`): `手動入貨` is reached from `/intake`, and `浸發管理` is reached from `/count`.

---

## 5. Pre-Completion Verification Checklist

Before concluding any non-trivial change:
1. Run `npm run lint` (`tsc --noEmit`) — must pass with 0 errors.
2. Run `npm run build` (`vite build`) — must succeed cleanly.
3. Run `npx --yes tsx --test server/*.test.ts src/lib/*.test.ts` — all tests must pass (add tests for new pure logic or repository behavior).
4. If touching `server.ts`, `server/**/*.ts`, or server-imported `src/lib/*.ts`, verify `NODE_ENV=production node server.ts` starts cleanly without `ERR_MODULE_NOT_FOUND`.
5. If touching UI/layout, verify both desktop (`1440×900`) and mobile (`390×844`) viewports for zero console errors and zero horizontal overflow.
