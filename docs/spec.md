# spec.md — Product, Domain & API Specification

> Functional and technical specification for **農圃飯店 FARM HOUSE RESTAURANT — 智能庫存管理系統** (v1.0).

---

## 1. Product Overview & Scope

An operational inventory management web application built for **農圃飯店 (Farm House Restaurant)** in Hong Kong. It tracks high-value dried seafood (燕窩、鮑魚、魚翅、花膠、海參、石斛、海味), fresh seafood, tea, wine, cured meats, and day-to-day operational supplies (poultry/meat, dry goods/noodles, dim sum supplies, consumables) from supplier delivery through soaking yield control, physical stock counting, accounting export, and Cantonese natural-language reporting.

- **Primary UI Language**: Hong Kong Traditional Chinese (繁體中文 / 廣東話) with English accounting descriptions and bilingual supplier/item metadata.
- **Supported Viewports**: Mobile-first (`390×844` kitchen/stockroom handheld use) and Desktop (`1440×900` office/accounting review).

---

## 2. Domain Rules & Formulas

All core calculations are implemented as pure deterministic functions in `src/lib/calc.ts` and `server/units.ts`.

### 2.1 Inventory Valuation & Thresholds

| Metric | Formula / Rule | Notes |
| --- | --- | --- |
| **Rounding (`round2`)** | `Math.round(v * 100) / 100` | Used for quantities, unit prices, line subtotals, and totals. |
| **Item Stock Value** | `round2(theoreticalQty × unitPrice)` | Preserves fractional HKD (e.g., `HK$57.20`). |
| **Total Stock Value** | `round2(Σ stockValue(sku))` | Sum across all catalog SKUs. |
| **Low Stock Alert** | `minQty > 0 && theoreticalQty < minQty` | Items with `minQty === 0` (zero baseline) never trigger false alerts. |
| **Soak Yield Rate** | `wetWeight / dryWeight` | Returns `null` while `wetWeight === null` or `dryWeight <= 0`. |
| **Abnormal Yield** | `yieldRate < yieldStd × 0.9` | Strictly below 90% of SKU's standard yield multiplier (`YIELD_ABNORMAL_RATIO = 0.9`). |
| **Count Variance Qty** | `round2(actualQty - theoreticalQty)` | Negative = shrinkage (盤虧); positive = surplus (盤盈). |
| **Count Variance Value** | `Math.round(varianceQty × unitPrice)` | Signed HKD monetary variance. |
| **Price Spike Alert** | `(newPrice - oldPrice) / oldPrice > 0.01` | Triggers strictly above `+1.0%` (`PRICE_SPIKE_THRESHOLD = 0.01`); `0` when `oldPrice <= 0`. |
| **Low OCR Confidence** | `confidence < 0.8` | Highlights fields/rows in amber until manually edited (`LOW_CONFIDENCE_THRESHOLD = 0.8`). |

### 2.2 Formatting Rules
- **HKD Currency (`formatHKD`, `formatSignedHKD`)**: Whole-dollar amounts render without cents (`HK$85,000`, `HK$901`); fractional amounts render with exactly 2 decimal places (`HK$57.20`, `HK$6.60`, `+HK$57.20`).
- **Weights (`formatWeight`, `formatSignedWeight`)**: Default 1 decimal place (`12.5`, `5.0`), automatically expanding to 2 decimal places when hundredths are non-zero (`0.25`, `+0.25`).

### 2.3 Hong Kong Weight Unit Conversion (`server/units.ts`)
- Conversion base: `1 斤 (catty) = 16 兩 (tael) = 600 g`; `1 kg = 1000 g`.
- Recognizes handwritten and bilingual aliases (`司馬斤`/`catty` → `斤`, `両`/`两`/`tael` → `兩`, `公斤` → `kg`, `公克`/`gm` → `克`, `只`/`pcs` → `隻`, `瓶`/`支` → `樽`, `袋`/`bag` → `包`, etc.).
- When converting between compatible weight units, both quantity (`qty × ratio`, 3 decimals) and unit price (`Math.round(unitPrice / ratio)`) convert together.
- Incompatible units (e.g., count `隻` vs weight `斤`) are never guessed; `compatible: false` and a Chinese review warning are returned.

### 2.4 Intake Accounting Semantics
- Every confirmed intake atomically:
  1. Adds `qty` to `sku.theoreticalQty`.
  2. Updates `sku.unitPrice` **only when `line.unitPrice > 0`** (preserving any previously recorded price when confirming a `$0` `unpriced_monthly` delivery).
  3. Adds `qty` to `actualQty` for the corresponding SKU inside the latest `StockCount` (if one exists) so new deliveries do not create artificial negative stock-count variances.

### 2.5 General Ledger Accounts (Exact 14-Account P&L Order)

| Order | Account ID | Short Label | Account Description |
| --- | --- | --- | --- |
| 1 | `52000` | 52000 期初存貨 - PNL | `Opening Stock - PNL` |
| 2 | `50000` | 50000 肉類採購 | `COGS - Meat 肉類採購` |
| 3 | `50010` | 50010 蔬菜採購 | `COGS - Vegetable 蔬菜採購` |
| 4 | `50015` | 50015 凍貨採購 | `COGS - Frozen Food 凍貨採購` |
| 5 | `50020` | 50020 雜貨採購 | `COGS - Grocery 雜貨採購` |
| 6 | `50021` | 50021 海味乾貨 | `Grocery dry seafood (海味)` |
| 7 | `50022` | 50022 海鮮採購 | `COGS - Seafood 海鮮採購` |
| 8 | `50050` | 50050 飲品茶酒 | `COGS - Beverage 飲品採購` |
| 9 | `50150` | 50150 雪榚採購 | `COGS - Ice Cream 雪榚採購` |
| 10 | `50550` | 50550 折扣收入 | `COGS - Discount Rec'd折扣收入` |
| 11 | `55050` | 55050 平台? | `COGS - Commission-Platform Sales平台?` |
| 12 | `50200` | 50200 點心 | `COGS-Dim Sum 點心` |
| 13 | `80110` | 80110 消耗品費用 | `Consumable Exp  消耗品費用` |
| 14 | `53000` | 53000 期末存貨 - PNL | `Closing Stock - PNL` |

---

## 3. Functional Specification by Page

### 3.1 Authentication & First-Run Setup (`LoginPage`)
- On app load, calls `GET /api/auth/me`.
- If unauthenticated and `needsSetup === true` (no `DEMO_USERNAME`/`DEMO_PASSWORD` or `STAFF_ACCOUNTS` configured), renders a one-time setup form (`POST /api/auth/setup`) enforcing password length `>= 8`.
- Otherwise renders username/password login (`POST /api/auth/login`) with show/hide password toggle.
- Signed-in users can sign out (`POST /api/auth/logout`) from the desktop sidebar footer or mobile header account sheet; managers additionally see a two-step confirmed reset (`重設初始清單`).

### 3.2 Today's Dashboard (`/`)
- **Zero-Baseline Guidance Banner**: Shown when `totalStockValue === 0`, offering direct buttons to `/inventory` and `/count`.
- **4 KPI Cards** (2×2 mobile, 1×4 desktop), each clickable to its detail page:
  1. `庫存總值` (HKD + priced item count) → `/inventory`
  2. `最新盤點差異` (signed HKD + status label) → `/count`
  3. `低於安全存量` (count) → `/manual-intake`
  4. `出成率異常` (abnormal batch count) → `/soak`
- **2 Charts** (stacked mobile, side-by-side desktop):
  1. Horizontal Bar Chart: switches automatically from item counts (`各類品項分佈（項）`) at zero baseline to HKD value (`各類庫存值（HKD）`) once prices/quantities exist. Displays the 11 core categories plus any populated operational categories.
  2. Monthly Usage Line Chart (`每月用量成本（HKD）`): renders empty-state guidance until monthly data accumulates.
- **Follow-up List (`需要跟進`)**: Lists low-stock SKUs and abnormal soak batches with one-tap navigation.

### 3.3 Inventory Master Table (`/inventory`)
- **Filtering & Sorting**: Full-text search (item code, name, category), 14-account P&L GL dropdown (`全部會計科目`), dynamic category filter bar, status filter (`全部` / `低於安全存量` / `待錄單價` / `有存貨`), and sortable columns (`itemCode`, `category`, `theoreticalQty`, `unitPrice`, `totalValue`).
- **Inline Editing**: Edit `unit`, `theoreticalQty`, `unitPrice` (supports decimals), and `minQty` directly per row (`PATCH /api/skus/:id`).
- **Add New SKU Modal**: Create new SKUs (`POST /api/skus`) in any of the 15 categories with auto-derived GL account metadata and optional custom `itemCode`.
- **CSV Export**: Downloads UTF-8 BOM CSV with accounting columns (`Item ID,種類名稱,Type Name,Summary Type種類,Account ID,Account Description,Item Description,Unit,Qty on Hand,Unit Price,Total Amount`) and formula-injection escaping (`escapeCsvCell`).

### 3.4 Photo / OCR Intake (`/intake`)
- **Idle Stage**: Stacked actions: `影相 / 上載送貨單` (camera/file picker), `手動入貨` (navigates to `/manual-intake`), and `使用示範送貨單體驗` (opens the 5-invoice December picker).
- **5-Invoice Real December 2026 Demo Picker** (`src/lib/data/december-invoices.ts`, sourced from `Nong_Po_Restaurant_Invoices_Dec_2026_seed_data.csv`):

| # | Supplier (ZH / EN) | Invoice No. | Date | Lines | Suggested Category / GL | Total / Special Behavior |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 偉達行貿易有限公司 (`WAI DA HONG TRADING LTD.`) | `88241` | `2026-12-03` | 5 | 消耗品 (`80110`) | `HK$901` (`40磅` drums, `打裝` gloves, `包`) |
| 2 | 新記糧油有限公司 (`SUN KEE STORE LIMITED`) | `C0225736` | `2026-12-02` | 3 | 點心原料 (`50200`) | `HK$821` · Dept `點心 (Dim Sum)` · Supplier SKUs `3110001`, `4255019`, `1310003` |
| 3 | 錦興粉麵廠 (`KAM HING NOODLE FACTORY`) | `2612000044` | `2026-12-01` | 2 | 糧油雜貨 (`50020`) | `HK$57.20` (2-decimal pricing `HK$6.60`, `HK$24.20`) · SKUs `AHF1-1`, `DLP1-1` |
| 4 | 香港坤泰雞鴨 (`HONG KONG KWAN TAI POULTRY`) | `286263` | `2026-12-02` | 1 | 肉類禽畜 (`50000`) | `月結待填價` (`鮮雞`, 4 隻 / 13 catties total, defaults to `HK$0` confirmable for later pricing) |
| 5 | 多寶鮮魚 (`To Po Fresh Fish`) | `07424` | `2026-12-01` | 3 | 海鮮 (`50022`) | Stated `HK$860` vs computed `HK$856` (`烏頭` 6 斤 × `$46` = `$276` vs stated `$280`; triggers math discrepancy alert) |

- **Review Stage**:
  - Editable header (`供應商` with quiet English subtitle, `送貨單號`, `入貨日期`), `切換其他示範單據` button in demo mode, warning & math discrepancy banners.
  - Per-line review with bilingual name, supplier SKU, department, pack spec, HK unit conversion caption, price spike alert (`> 1%`), decimal-enabled numeric inputs, and SKU mapping dropdown.
  - **One-Click SKU Creation**: Unmapped lines display a category selector (pre-filled with `suggestedCategory`) and `一鍵建立品項` button; when `> 1` lines are unmapped, a batch `一鍵建立全部未對應品項（N 項）` bar appears. Re-opening a demo invoice after creating SKUs auto-binds them via `matchOcrLinesToLiveSkus` (by `supplierSku === itemCode` or exact name) without duplicate prompts.
- **Confirmed Stage & Recent History**: Confirms intake total (2-decimal HKD), links to next photo or other December demo invoices, and lists the latest 5 intakes.

### 3.5 Manual Intake (`/manual-intake`)
- Pre-populated supplier dropdown using the 5 real December 2026 suppliers plus `店內廚房內部調撥` and custom supplier entry (`其他供應商（手動輸入）`).
- Supports staging multiple lines with decimal unit prices (`min="0.01"`), inline new-SKU creation, and atomic submission (`POST /api/intakes`, `source: "manual"`).

### 3.6 Physical Stock Count (`/count`)
- Header includes a direct navigation button to **浸發管理** (`/soak`) showing active in-progress batch count.
- Displays SKUs grouped by GL account and category (11 core categories + populated operational categories), with search, category filter, `僅顯示差異` toggle, sort by variance, and collapsible category sections.
- Supports optional `同步更新帳面庫存` (`syncTheoretical`) checkbox before submitting (`POST /api/counts`).

### 3.7 Soak Management (`/soak`)
- Header includes a `返回實物盤點` back button to `/count`.
- **Start Batch**: Defaults to soakable dried-seafood SKUs (with toggle for all SKUs), accepts `dryWeight > 0`, and generates a unique `batchNo` (`POST /api/soaks`).
- **Finish Batch**: Inline drawer accepts `wetWeight > 0` (`PATCH /api/soaks/:id`), computes `yieldRate`, and flags batches `< 90%` of `yieldStd` in crimson.

### 3.8 Cantonese AI Assistant (`/assistant`)
- Starter Cantonese question buttons, streaming text responses (`POST /api/chat`), inline Recharts `<chart>` rendering (`bar` / `line`), and automatic live-context fallback when the LLM is unconfigured, offline, or rate-limited.

---

## 4. REST API Specification

All `/api/*` responses include `Cache-Control: no-store`. Validation errors return `400 { error: string }`; auth failures return `401`; CSRF/role failures return `403`; missing resources return `404`.

### 4.1 Authentication (`/api/auth/*`)

| Method & Path | Auth / CSRF / Limit | Request Body | Success Response |
| --- | --- | --- | --- |
| `GET /api/auth/me` | Public | — | `200 { authenticated, user, needsSetup }` |
| `POST /api/auth/login` | CSRF + 10/15m IP | `{ username, password }` | `200 { user }` + `Set-Cookie: farmhouse_session` |
| `POST /api/auth/setup` | CSRF + 10/15m IP | `{ username, password (>=8) }` | `201 { user }` + `Set-Cookie` (only when `needsSetup: true`; else `403`) |
| `POST /api/auth/logout` | CSRF | — | `200 { ok: true }` + cleared cookie |

### 4.2 Health & Inventory Domain (`/api/*`)

| Method & Path | Auth / CSRF / Role | Request Body / Query | Success Response |
| --- | --- | --- | --- |
| `GET /api/health` | Public | — | `200 { ok: true, storage, version, llmConfigured }` |
| `GET /api/inventory` | `requireAuth` | `?sinceVersion=N` (optional) | `200 { unchanged: true, version }` or full `InventoryState` |
| `POST /api/skus` | `requireAuth` + CSRF | `CreateSkuRequest` (`itemCode?`, `name`, `category`, `unit`, `minQty`, `yieldStd`, `unitPrice`, `initialQty?`, `headCount?`) | `201 { sku, version }` |
| `PATCH /api/skus/:id` | `requireAuth` + CSRF | `UpdateSkuRequest` (at least 1 field: `itemCode`, `name`, `category`, `unit`, `unitPrice`, `theoreticalQty`, `minQty`, `yieldStd`, `headCount`) | `200 { sku, version }` |
| `POST /api/intakes` | `requireAuth` + CSRF | `CreateIntakeRequest` (`supplier`, `invoiceNo?`, `date?`, `source`, `lines[]` with optional `skuSnapshot`) | `201 { intake, skus, counts, version }` |
| `POST /api/soaks` | `requireAuth` + CSRF | `{ skuId, dryWeight (>0) }` | `201 { batch, version }` |
| `PATCH /api/soaks/:id` | `requireAuth` + CSRF | `{ wetWeight (>0) }` | `200 { batch, yieldRate, isAbnormal, version }` |
| `POST /api/counts` | `requireAuth` + CSRF | `{ items: [{ skuId, actualQty }], date?, syncTheoretical? }` | `201 { count, totalVariance, skus, version }` |
| `POST /api/demo/reset` | `requireAuth` + CSRF + `manager` | `{ confirmLiveReset?: boolean }` (required `true` for Postgres) | `200 InventoryState` |

### 4.3 AI Endpoints (`/api/ocr`, `/api/chat`)

| Method & Path | Guard | Request | Responses |
| --- | --- | --- | --- |
| `POST /api/ocr` | `aiGuard` (Auth + CSRF + Session Rate Limit) | `multipart/form-data` field `image` (`image/*`, max `2 MB`) | `200 OcrReviewPayload`; `400` invalid file; `413` `> 2MB`; `422` malformed LLM output; `429` rate limit; `503` unconfigured; `502` upstream failure |
| `POST /api/chat` | `aiGuard` (Auth + CSRF + Session Rate Limit) | `{ messages: [{ role, content }] }` (1–20 messages) | `200 text/plain; charset=utf-8` chunked stream; `400`, `429`, `503`, `502` |

---

## 5. Environment Variables

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | No | `""` | PostgreSQL connection string (Supabase Pooler). Empty uses 59-SKU in-memory store. |
| `DEMO_USERNAME` | Recommended | `""` | Primary demo manager login username. |
| `DEMO_PASSWORD` | Recommended | `""` | Primary demo manager password (plaintext or `scrypt:<salt>:<hash>`). |
| `STAFF_ACCOUNTS` | No | `""` | Optional JSON array of multi-user accounts (`username`, `password`, `name`, `role`). |
| `AUTH_SECRET` | Prod recommended | Ephemeral 32B hex | HMAC-SHA256 signing key for `farmhouse_session` cookies across restarts/cold starts. |
| `ARK_API_KEY` | For live AI | `""` | BytePlus ModelArk API key (server-side only). |
| `ARK_MODEL` | For live AI | `""` | BytePlus ModelArk model/endpoint ID shared by OCR and Chat. |
| `ARK_BASE_URL` | No | `https://ark.ap-southeast.bytepluses.com/api/v3/chat/completions` | Optional ModelArk endpoint override. |
| `RATE_LIMIT_PER_SESSION` | No | `30` | Max AI requests per user/session per 1-hour window. |
| `PORT` | Prod | `3000` (dev) | HTTP listen port (`NODE_ENV=production` honors Cloud Run `8080`). |
| `DISABLE_HMR` | AI Studio | unset | When `"true"`, disables Vite HMR, file watching, and standalone WS server. |

---

## 6. Automated Test Coverage

Run via `npx --yes tsx --test server/*.test.ts src/lib/*.test.ts` (9 files, 53 tests):

| Test File | Scope Verified |
| --- | --- |
| `server/auth.test.ts` | Scrypt hashing, constant-time password checks, `STAFF_ACCOUNTS` parsing, HMAC cookie sign/verify/expiry, first-run credential claim |
| `server/middleware.test.ts` | Auth enforcement, manager RBAC, CSRF Origin/`X-Requested-With` checks, rate-limiter throttling, error handler status mapping |
| `server/repository.test.ts` | 59-SKU hydration, deep-clone isolation, SKU CRUD & GL derivation, atomic intake + count baseline sync, cold-start `skuSnapshot` recovery, 2-decimal HKD totals (`57.2`), `$0` `unpriced_monthly` confirmation, soak yield detection, stock count sync, demo reset |
| `server/units.test.ts` | HK unit normalization (`兩`/`両` → `斤`, `kg`/`g` → `斤`), linked quantity/price conversion, incompatible unit warnings |
| `server/ocr-mapper.test.ts` | Raw OCR JSON mapping, SKU fuzzy matching, HK unit conversion, price spike alerts, blurry null handling, arithmetic audits |
| `server/llm.test.ts` | Defensive `extractJsonObject` across plain JSON, markdown fences, and prose wrappers |
| `server/context-builder.test.ts` | Authoritative inventory prompt rendering for Cantonese chat |
| `src/lib/calc.test.ts` | 59-SKU baseline, valuation, yield threshold (`0.9x`), variance, low stock, price spike (`>1%`), 11 core / 15 total categories, 14 P&L GL accounts, whole & 2-decimal HKD formatting, 5 December invoices / 14 lines & live SKU matching, CSV filter/sort/formula-injection protection, Zod schemas |
| `src/lib/chart-parser.test.ts` | `<chart>` extraction, streaming partial hiding, markdown fence tolerance, malformed JSON fallback |
