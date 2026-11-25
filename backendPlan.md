# backendPlan.md — 後端架構與 API 升級規劃（示範數據階段）

> 狀態：已完成（v0.3 Backend Update，B1–B4 已落地驗證）  
> 數據來源：沿用現有 `src/lib/data/seed.ts` 示範數據（暫不接外部資料庫）  
> 前置對齊：已對齊新版 `/prompts/ocr.md` 與 `/prompts/chat.md`

---

## 1. 本階段目標與背景

完成前端 MVP 實測並更新 `prompts/ocr.md`、`prompts/chat.md` 後，現有架構有三個明確缺口需要由後端統一解決：

1. **多裝置狀態同步（會議實測必需）**：現時庫存、入貨、浸發與盤點僅存在各瀏覽器 `localStorage`，老闆與經理在會議上用各自手機操作時無法即時看到對方更新。本階段將狀態收歸伺服器端 **In-Memory Repository**（沿用同一套 `seed.ts` 示範數據），提供一鍵還原，確保多部手機與 PC 共享同一份即時狀態。
2. **對齊新版 OCR Prompt 契約（`prompts/ocr.md`）**：新版 OCR 輸出改為欄位級信心分數、支援 `is_invoice` 判別、允許模糊欄位為 `null`、保留單據原始單位並明確要求「**單位換算與品項對應由系統負責**」，同時輸出驗算結果 `checks` 與 `warnings`。
3. **對齊新版 Chat Prompt 契約（`prompts/chat.md`）**：新版對話 Prompt 使用 `{{TODAY}}` 與 `{{CONTEXT}}` 模板注入、需要完整 `intakes` 入貨紀錄作單價趨勢比對，並改由 LLM 按需要輸出 `<chart>...</chart>` 動態圖表 JSON。

> **設計原則**：以數據結構與不變量（invariants）為核心，保持後端精簡穩定；前端操作體驗與現有頁面流程維持零破壞，日後接入正式資料庫時只需替換 Repository 實作。

---

## 2. 核心數據結構與關係

### 2.1 伺服器端單一真相來源（`InventoryState`）

```ts
export interface InventoryState {
  version: number;               // 單調遞增版本號，供多裝置輕量輪詢同步
  updatedAt: string;             // ISO timestamp
  skus: Sku[];                   // 乾貨品項主檔（id 唯一）
  intakes: Intake[];             // 入貨帳本（最新在前，不可修改歷史行）
  soaks: SoakBatch[];            // 浸發批次（外鍵 skuId -> skus.id）
  counts: StockCount[];          // 實物盤點紀錄（最新在前，items[].skuId -> skus.id）
  monthlyUsage: MonthlyUsagePoint[];
  suppliers: string[];
}
```

### 2.2 核心數據不變量（Invariants）

所有寫入動作集中於伺服器端 Repository 執行，確保跨裝置數據一致：

| 操作 | 數據關係與不變量 |
|---|---|
| **確認入貨（`addIntake`）** | 1. 驗證每個 `line.skuId` 存在、`qty > 0`、`unitPrice >= 0`。<br>2. 同步增加對應 `sku.theoreticalQty += qty`（小數點後兩位）及更新 `sku.unitPrice`（若新單價 > 0）。<br>3. 同步遞增最新一期 `counts[0]` 內對應品項的 `actualQty += qty`，避免新到貨被誤計為盤虧。<br>4. 寫入 `intakes` 陣列頂部並 `version++`。 |
| **新增品項（`createSku`）** | 1. 拒絕重複空名稱與非法單位/分類。<br>2. 寫入 `skus` 並於最新 `counts[0]` 補齊對應項目（`actualQty = initialQty`）。 |
| **開始浸發（`startSoak`）** | 1. 驗證 `skuId` 存在且 `dryWeight > 0`。<br>2. 伺服器統一生成當日流水批次號（`AB/SC/FN/FM-MMDD[-N]`）。 |
| **記發後重（`finishSoak`）** | 1. 驗證批次存在且 `wetWeight > 0`。<br>2. 寫入 `wetWeight` 與 `finishedAt`，並由純函數 `calc.ts` 即時回傳 `yieldRate` 與 `isAbnormal`（`< yieldStd * 0.9`）。 |
| **提交盤點（`submitStockCount`）** | 1. 過濾不存在的 `skuId` 與負數實盤量。<br>2. 新增 `StockCount` 快照至 `counts[0]` 並 `version++`。 |
| **重設示範數據（`reset`）** | 深拷貝 `seed.ts` 覆寫記憶體狀態並 `version++`，供開會前 1 秒還原。 |

---

## 3. 新版 Prompt 與後端處理管線

### 3.1 OCR 管線（對齊 `/prompts/ocr.md`）

新版 `prompts/ocr.md` 將「看圖讀字」與「業務系統換算／對品項」清晰解耦。後端分為三步：

```
相片 (multipart/form-data, ≤2MB)
  │
  ▼ 1. Gemini Vision（讀取 prompts/ocr.md，structured JSON）
OcrRawOutput（嚴格 Zod 驗證）
  │  - is_invoice: boolean
  │  - supplier / invoice_no / date: { value, confidence }
  │  - items[]: { line, name_raw, name_normalized, category, spec, qty, unit, unit_price, subtotal, confidence }
  │  - total: { value, confidence }
  │  - checks: { line_math_ok, sum_matches_total }
  │  - warnings: string[]
  │
  ▼ 2. 伺服器端業務處理（server/units.ts + server/ocr-mapper.ts）
  │  - 若 is_invoice === false → 直接回傳 200（{ isInvoice: false, warnings }），不回 422
  │  - 獨立覆核每行 qty × unit_price ≈ subtotal 與總額，對不上時追加 warnings
  │  - 單位正規化與換算（見 §3.2）
  │  - 依 category + name_normalized + spec 比對現有 skus 建議 skuId（唔肯定保持 null）
  │  - 比對歷史 sku.unitPrice 計算單價升幅（> 1% 標記）
  │
  ▼ 3. 回傳 OcrReviewPayload 予前端核對表
```

#### 新版 OCR Schema 差異對照

| 項目 | 舊版（v0.2） | 新版（對齊 `prompts/ocr.md`） |
|---|---|---|
| 非單據相片 | 沒有判別，易觸發 422 | `is_invoice: false` + 空 `items`，前端友善提示重拍 |
| 信心分數 | 每行單一 `confidence` | 供應商／單號／日期／合計及每行 `name / qty / unit_price / subtotal` 各自評分 |
| 模糊欄位 | 強制數字，迫使模型猜測 | 允許 `qty / unit_price / subtotal` 為 `null` 並附 `warnings` 說明原因 |
| 單位與規格 | 模型直接套用系統單位 | 模型照單據原文輸出 `unit`（含 `両`、`kg`、`g` 等）與 `spec`（如 `20頭`），由後端換算 |
| 數學覆核 | 無 | 模型提供 `checks` + 後端二次驗算 |

### 3.2 香港海味單位換算規則（`server/units.ts`）

嚴格依照 `prompts/ocr.md` 與香港海味行標準（**1 斤 = 16 兩 = 600 克**）：

| 原始單位（正規化別名） | 換算基準（克 / g） | 備註 |
|---|---|---|
| `斤`、`catty` | `600` | 香港司馬斤 |
| `兩`、`両`、`tael` | `37.5`（`600 / 16`） | 兼容手寫「両」 |
| `kg`、`公斤`、`千克` | `1000` | 公制重量，可與斤兩互轉 |
| `g`、`克` | `1` | 公制重量，可與斤兩互轉 |
| `隻`、`件`、`罐`、`包` | 非重量計數單位 | 不自動轉成重量；若目標品項單位不同，保留原數並加入 `warning` 提示人工確認 |

- **單價聯動換算**：若將 `8 兩 @ $250/兩` 換算為 `0.5 斤`，對應單價同步換算為 `$4,000/斤`（`subtotal` 維持 `$2,000` 不變），同時保留 `rawQty`、`rawUnit`、`rawUnitPrice` 在 UI 顯示原文方便經理核對。

### 3.3 AI 助手管線（對齊 `/prompts/chat.md`）

1. **伺服器端直接取數**：`POST /api/chat` 不再依賴前端上傳整份庫存 JSON，改由伺服器直接從 `repository.getSnapshot()` 讀取最新數據（包含 `skus`、`intakes`、`soaks`、`counts`、`monthlyUsage`），避免資料過期或被篡改。
2. **模板注入**：讀取 `/prompts/chat.md` 後，由伺服器替換：
   - `{{TODAY}}` → 香港時區（`Asia/Hong_Kong`）當日 `YYYY-MM-DD`
   - `{{CONTEXT}}` → 精簡且具完整計算欄位的 JSON（包含各品項現存值、最近一次入貨日期與單價、各浸發批次出成率與是否異常、最新盤點差異明細、近期入貨紀錄及每月用量）。
3. **動態 `<chart>` 輸出解析**：
   - 模型在有趨勢或比較時於回覆尾端輸出 `<chart>{ "type": "bar" | "line", "title": "...", "x": [...], "series": [{ "name": "...", "data": [...] }] }</chart>`。
   - 新增純函數解析器（Zod 驗證 `chartBlockSchema`）：串流期間若偵測到未閉合 `<chart>` 標籤先隱藏原始 JSON 並顯示「正在繪製圖表…」，閉合並通過驗證後即渲染對應 Recharts Bar / Line 圖表；驗證失敗則安全忽略圖表區塊，不影響文字顯示。
   - 取代現有前端以關鍵字寫死的 `detectChartHint()`。

---

## 4. API 規格總覽

所有 API 統一掛載於 Express（`server.ts`），請求與回應皆使用 JSON（`/api/ocr` 為 `multipart/form-data`，`/api/chat` 為 `text/plain` 串流）。

### 4.1 系統與庫存 API（共 8 支）

| Method & Path | 用途 | Request / 驗證 | Response |
|---|---|---|---|
| `GET /api/health` | 健康檢查與設定狀態 | — | `{ ok: true, storage: "memory-seed", version, llmConfigured }` |
| `GET /api/inventory` | 取得完整即時庫存快照 | Query `?sinceVersion=N`（可選，無變更回 `304` 或 `{ unchanged: true, version }`） | `InventoryState` |
| `POST /api/skus` | 新增乾貨品項 | `newSkuInputSchema` + `unitPrice`, `initialQty?` | `201` `{ sku, version }` |
| `POST /api/intakes` | 確認入貨（OCR 或手動） | `createIntakeSchema` | `201` `{ intake, skus, counts, version }` |
| `POST /api/soaks` | 開始新浸發批次 | `{ skuId, dryWeight }` | `201` `{ batch, version }` |
| `PATCH /api/soaks/:id` | 記錄發後重量 | `{ wetWeight }` | `200` `{ batch, yieldRate, isAbnormal, version }` |
| `POST /api/counts` | 提交實物盤點 | `{ date?, items: [{ skuId, actualQty }] }` | `201` `{ count, totalVariance, version }` |
| `POST /api/demo/reset` | 還原示範數據 | Header `x-demo-passcode`（若已設） | `200` `InventoryState` |

### 4.2 AI API（共 2 支，沿用路徑並升級契約）

| Method & Path | 保護機制 | 行為說明 |
|---|---|---|
| `POST /api/ocr` | Passcode（選配）+ Session Rate Limit + 2MB 檔案上限 | 讀取 `prompts/ocr.md` → Gemini Vision → Zod 驗證 `ocrRawSchema` → 單位換算與品項比對 → 回傳 `OcrReviewResponse`。格式不符回 `422`，上游失敗回 `502`/`503`。 |
| `POST /api/chat` | Passcode（選配）+ Session Rate Limit | 讀取 `prompts/chat.md` → 注入 `{{TODAY}}` 與伺服器即時 `{{CONTEXT}}` → 串流回覆（支援 `<chart>` block）。 |

### 4.3 錯誤碼統一規範

| HTTP Status | 意義 | 前端行為 |
|---|---|---|
| `400` | 請求欄位驗證失敗（Zod） | 顯示具體繁體中文欄位錯誤，不重設表單 |
| `401` | `DEMO_PASSCODE` 錯誤 | 彈出 Demo 密碼輸入視窗 |
| `404` | 找不到指定品項或浸發批次 | Toast 提示並重新同步快照 |
| `413` | 送貨單相片超過 2MB | 提示重新壓縮或重拍 |
| `422` | OCR LLM 輸出不合 Schema | 提示重拍或切換示範結果 |
| `429` | 超出本時段 AI 呼叫上限 | 提示並自動切換示範結果 |
| `502` / `503` | 上游 LLM 逾時或未配置 | 保留現有 20 秒逾時自動降級至示範結果機制 |

---

## 5. 後端資料夾結構規劃

在現有 `server.ts` + `server/llm.ts` 基礎上拆分為職責單一的小模組：

```text
/server.ts                   # Express 啟動入口、掛載 /api/* 路由與 Vite/dist 靜態服務
/server
  config.ts                  # 集中讀取環境變數（PORT, GEMINI_API_KEY, DEMO_PASSCODE, RATE_LIMIT）
  middleware.ts              # demoPasscodeGuard、sessionRateLimiter、統一錯誤處理
  repository.ts              # InventoryRepository 介面 + InMemorySeedRepository（讀 seed.ts）
  units.ts                   # 香港海味單位正規化與換算純函數（1斤 = 16兩 = 600g）
  ocr-mapper.ts              # 新版 ocr.md Zod schema、數學覆核、品項匹配與單價比對
  context-builder.ts         # 產生注入 prompts/chat.md 的精簡 context JSON
  llm.ts                     # Gemini SDK 封裝（讀取 prompts/ocr.md 與 prompts/chat.md）
  routes
    inventory.ts             # /api/health, /api/inventory, /api/skus, /api/intakes, /api/soaks, /api/counts, /api/demo/reset
    ai.ts                    # /api/ocr, /api/chat
/src/lib
  schemas.ts                 # 前後端共用 Domain + OcrReview + ChatChart Zod schemas
  chart-parser.ts            # 解析 AI 回覆中的 <chart>...</chart> 純函數
  data/repository.ts         # 改為呼叫 /api/*（取代直接回傳本機 seed）
```

---

## 6. 前端對接調整（不破壞現有體驗）

1. **狀態同步（`src/lib/store.ts`）**：
   - 應用啟動時呼叫 `GET /api/inventory` 載入伺服器端示範數據；保留 `localStorage` 作為離線冷啟動快取，避免白屏閃爍。
   - 視窗回到前景（`visibilitychange` / `focus`）及背景每 8 秒以 `?sinceVersion=` 輕量檢查，有更新才刷新 store，確保開會時多部手機自動同步。
   - 所有寫入（入貨、浸發、盤點、重設）改為呼叫對應 REST API，成功後以伺服器回傳的新狀態與 `version` 更新 store。
2. **影相入貨頁（`OcrIntakePage.tsx`）**：
   - 支援顯示 `is_invoice === false` 友善提示頁（「呢張相似乎唔係送貨單或發票，請重新拍攝」）。
   - 頂部顯示 `warnings[]` 清單（例如手寫模糊、加總對不上、單位無法自動換算）。
   - 逐行展示欄位級低信心底色（`< 0.8` 黃底）、原文規格 `spec`、以及單位換算對照（例如「單據：8 兩 @ $250 → 系統：0.5 斤 @ $4,000」）。
   - 更新 `/mocks/ocr-sample.json` 為新版 schema 格式，確保離線示範結果與真實 OCR 完全同構。
3. **AI 助手頁（`AssistantPage.tsx`）**：
   - 改用 `chart-parser.ts` 動態解析串流尾端的 `<chart>...</chart>` 區塊渲染 Bar / Line 圖表。
   - 請求體精簡為 `{ messages }`（由伺服器組裝權威 Context），減少手機上載流量。

---

## 7. 實作順序與里程碑

| 階段 | 範圍 | 完成標準 |
|---|---|---|
| **B1：共用 Schema 與純邏輯** | 實作 `server/units.ts`、`server/ocr-mapper.ts`、`src/lib/chart-parser.ts` 及對應單元測試 | 所有單位換算（含蘇州碼/両別名）、OCR 驗算、品項匹配與 `<chart>` 解析單元測試全數通過 |
| **B2：伺服器端 In-Memory Repository 與 CRUD API** | 實作 `server/repository.ts`（沿用 `seed.ts`）、`server/routes/inventory.ts` 及 `GET /api/health` | 涵蓋入貨、建新品項、浸發、盤點、重設全套 API，單元測試驗證所有數據不變量 |
| **B3：升級 `/api/ocr` 與 `/api/chat`** | 更新 `server/llm.ts` 與 `server/routes/ai.ts` 完整接軌新版 `prompts/ocr.md` 與 `prompts/chat.md`（含 `{{TODAY}}` / `{{CONTEXT}}`） | `/api/ocr` 輸出經 Zod 驗證與單位換算；`/api/chat` 串流輸出含完整入貨紀錄推算與 `<chart>` |
| **B4：前端對接與多裝置同步** | 更新 `src/lib/data/repository.ts`、`store.ts`、`OcrIntakePage.tsx`、`AssistantPage.tsx` 與新版 `mocks/ocr-sample.json` | 兩個瀏覽器分頁同時開啟時，一邊入貨或記發後重，另一邊自動同步更新；`tsc` + `build` + 實機檢視全通過 |

---

## 8. 驗證與測試清單

1. **單元測試（`npx --yes tsx --test`）**：
   - `units.test.ts`：斤／兩／両／kg／g 精準換算與單價聯動、非重量單位不強行換算並出 warning。
   - `ocr-mapper.test.ts`：`is_invoice: false` 處理、模糊欄位 `null` 容錯、單行與總額數學驗算、品項自動匹配。
   - `repository.test.ts`：入貨同步更新理論庫存與最新盤點基準、浸發批次號遞增、重設還原初始值。
   - `chart-parser.test.ts`：合法 `<chart>` 提取、串流未閉合標籤遮蔽、壞 JSON 安全降級。
2. **API 整合測試**：以 `curl` 或測試腳本驗證 400 / 401 / 404 / 413 / 422 / 429 與正常 200/201 流程。
3. **跨分頁同步實測**：兩個瀏覽器視窗同步操作入貨、浸發、盤點及一鍵重設。

---

## 9. 未來接入真實資料庫的擴展接口

`server/repository.ts` 將定義清晰的 async 介面（`Promise<...>`）：

```ts
export interface InventoryRepository {
  getSnapshot(): Promise<InventoryState>;
  getVersion(): Promise<number>;
  createSku(input: CreateSkuInput): Promise<{ sku: Sku; version: number }>;
  addIntake(input: CreateIntakeInput): Promise<{ intake: Intake; state: InventoryState }>;
  startSoak(skuId: string, dryWeight: number): Promise<{ batch: SoakBatch; version: number }>;
  finishSoak(batchId: string, wetWeight: number): Promise<{ batch: SoakBatch; version: number }>;
  submitStockCount(items: StockCountItem[], date?: string): Promise<{ count: StockCount; version: number }>;
  resetDemoData(): Promise<InventoryState>;
}
```

- **現階段**：使用 `InMemorySeedRepository`（零外部依賴、沿用 `seed.ts` 假數據、會議示範可秒速還原）。
- **正式上線**：新增 `PostgresInventoryRepository` 或 `FirestoreInventoryRepository` 實作同一介面，路由層、OCR/Chat 管線與前端完全無需改寫。
