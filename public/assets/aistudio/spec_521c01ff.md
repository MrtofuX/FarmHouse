# spec.md — 農圃飯店智能庫存管理系統 MVP 規格書

> 版本：v0.2（Demo階段）｜狀態：草稿｜Owner：Samuel
> 範圍：前端 + Vercel Serverless API Route（真AI，方案B）。暫時唔接資料庫，用示範數據。

## 1. 背景與目標
- 客戶：**農圃飯店 FARM HOUSE RESTAURANT**（香港中菜館，智能庫存管理系統 Demo）。
- 痛點：鮑參翅肚等高價乾貨入貨、浸發（出成率）、盤點差異難追蹤，主要靠人手同紙本記錄。
- Demo目標：喺會議上俾**老闆同經理**用自己手機（iPhone / Android）同PC試用，睇到：
  1. 影相入貨，AI自動讀取送貨單；以及店內員工用「手動入貨」下拉選單快速登記
  2. 庫存總值同盤點正負差異金額
  3. 出成率異常警示
  4. 用廣東話（鍵盤語音輸入）問AI助手

## 2. 用戶角色
| 角色 | 關注點 | Demo中主要頁面 |
|---|---|---|
| 老闆 | 成本、防損、總覽 | 總覽、AI助手 |
| 經理 | 入貨核對、盤點、浸發 | 影相入貨、手動入貨、浸發、盤點 |
| 廚房員工 | 快速輸入 | 手動入貨、浸發、盤點 |

## 3. 功能範圍

### 3.1 In Scope（v0.2）
| ID | 功能 | 驗收標準 |
|---|---|---|
| F1 | 總覽儀表板 | 4個KPI：庫存總值、本月盤點差異（正數 `#253b33`／負數 `red-800`）、低於安全存量數、出成率異常批數；2個圖表（各類庫存值 Bar、每月用量成本 Line）；「需要跟進」清單，撳項目會跳去對應頁 |
| F2 | 影相入貨（AI OCR） | 手機可直接開相機；前端壓縮圖片到長邊約1600px；呼叫 `/api/ocr` 回傳結構化JSON；信心度<0.8嘅欄位用黃色標示；單價比上次高>1%出紅字；用戶可對應系統品項及修改後「確認入貨」，庫存即時更新 |
| F2b | 手動入貨 | 店內同事可透過下拉選單選擇入貨日期（今日／昨日／前日／自訂日期）、供應商／來源、類別及現有品項（或即場建立全新品項）；輸入入貨庫存數量（支援常用數量快捷鍵）與單價（高於上次 > 1% 出紅字提醒）；支援單項確認或加入清單批量入庫，確認後庫存與單價即時更新 |
| F3 | 浸發登記 | 新增批次（品項、乾重）；之後輸入發後重量；自動計出成率 = 發後重 ÷ 乾重；低於標準×0.9 標紅 |
| F4 | 盤點 | 分類segmented control（全部／鮑魚／海參／魚翅／花膠）；輸入實數，即時顯示差異量與差異金額 =（實數−理論）×單價（正數顯示品牌墨綠 `#253b33`，負數顯示警示紅 `red-800`）；提交盤點 |
| F5 | AI助手 | 對話介面；串流回覆；3個建議問題；輸入框為標準 `textarea`，支援手機鍵盤語音輸入；呼叫 `/api/chat`，以示範數據做context（介面用語統一為「品項」） |
| F6 | 響應式設計 | 手機：底部 6 Tab（總覽、入貨、手動、浸發、盤點、AI）；PC（≥768px）：左側Sidebar；表格喺PC顯示為table、手機顯示為列表 |
| F7 | 開會備用模式 | API失敗或超時（>20秒）時，自動用預錄結果（`/mocks`），UI標示「示範結果」 |
| F8 | 防濫用 | Demo密碼（env `DEMO_PASSCODE`）+ 每個session API次數上限 |

### 3.2 Out of Scope（之後先做）
- 真資料庫、登入系統、多用戶權限
- POS對接、供應商系統對接
- Text-to-SQL、真實報表匯出（PDF/Excel）
- 自建語音辨識（Web Speech API 待實機測試後再評估）

## 4. 數據模型（TypeScript）
```ts
export type Category = "鮑魚" | "海參" | "魚翅" | "花膠";

export interface Sku {
  id: string;
  name: string;          // 例："南非乾鮑 20頭"
  category: Category;
  unit: "斤" | "兩" | "隻" | "克";
  unitPrice: number;     // HKD / unit（最近一次入貨價）
  theoreticalQty: number;// 系統理論庫存
  minQty: number;        // 安全存量
  yieldStd: number;      // 標準出成率（倍）
  headCount?: number;    // 頭數（鮑魚用）
}

export interface IntakeLine {
  skuId: string | null;  // 對唔到品項時為 null，要用戶揀
  rawName: string;       // 單據上原文或手動輸入品名
  qty: number;
  unit: string;
  unitPrice: number;
  confidence: number;    // 0–1
}

export interface Intake {
  id: string;
  supplier: string;
  invoiceNo?: string;
  date: string;          // ISO
  source?: "ocr" | "manual"; // 區分影相單據識別或店內手動登記
  lines: IntakeLine[];
  total: number;
}

export interface SoakBatch {
  id: string;
  skuId: string;
  batchNo: string;
  dryWeight: number;
  wetWeight: number | null;
  startedAt: string;
  finishedAt?: string;
}

export interface StockCount {
  id: string;
  date: string;
  items: { skuId: string; actualQty: number }[];
}
```
> 所有示範數字（價錢、出成率標準）係**假設值**，要等客戶提供真數據後替換。

## 5. API 規格

### 5.1 `POST /api/ocr`
- Request：`multipart/form-data`，欄位 `image`（JPEG，≤ 2MB）
- Header：`x-demo-passcode`
- Response 200：
```json
{
  "supplier": "string",
  "invoiceNo": "string | null",
  "date": "YYYY-MM-DD | null",
  "lines": [
    { "rawName": "string", "skuId": "string | null", "qty": 0, "unit": "斤", "unitPrice": 0, "confidence": 0.0 }
  ],
  "total": 0
}
```
- 伺服器端用 Zod 驗證LLM輸出；驗證失敗回 422。
- Prompt要求：只輸出JSON；繁體中文品名；數量單位照單據；唔肯定時降低 confidence，唔好亂估。
- 品項對應：將現有品項清單（id + name）放入prompt，請LLM揀最接近嘅 `skuId`，唔肯定就填 null。

### 5.2 `POST /api/chat`
- Request：`{ messages: {role, content}[], context: { skus, soaks, counts } }`
- Response：text stream
- System prompt要求：用繁體中文（廣東話口語可以）回答，介面用語統一講「品項」；只根據context數據；數據冇嘅就講「示範數據入面冇呢項資料」；金額用 HKD。

### 5.3 錯誤處理
| 狀態 | 情況 | 前端處理 |
|---|---|---|
| 401 | 密碼錯 | 彈出密碼輸入 |
| 422 | LLM輸出唔合schema | 提示重影，或用mock |
| 429 | 超出次數 | 提示並切換mock |
| 5xx / timeout | API失敗 | 自動用mock，標示「示範結果」 |

## 6. 非功能需求
- 支援：iOS Safari 16+、Android Chrome 最新版、桌面 Chrome / Edge / Safari。
- 效能：首頁 LCP < 2.5秒（4G）；OCR回應目標 < 10秒。
- 無障礙：所有輸入有 label；可鍵盤操作；focus-visible outline。
- 輸入框 font-size ≥ 16px（防止 iOS 自動放大）。
- 語音：唔用會阻擋系統鍵盤嘅自訂輸入元件。
- 私隱：API key 只存喺 Vercel Environment Variables，前端永不接觸。

## 7. 環境變數
| 名稱 | 用途 |
|---|---|
| `LLM_API_KEY` | LLM供應商 API key（伺服器端） |
| `LLM_PROVIDER` | 例：`openai` / `anthropic` / `google` |
| `LLM_MODEL_VISION` | OCR用模型名稱 |
| `LLM_MODEL_CHAT` | AI助手用模型名稱 |
| `DEMO_PASSCODE` | Demo密碼 |
| `RATE_LIMIT_PER_SESSION` | 每session上限，預設 30 |

## 8. 里程碑
| 階段 | 內容 | 完成條件 |
|---|---|---|
| M1 | 專案骨架、Layout、6頁導航、示範數據、Zustand store | 6頁可切換，手機/PC版面與品牌配色正確 |
| M2 | 總覽、手動入貨、浸發、盤點（純前端） | F1、F2b、F3、F4 驗收通過 |
| M3 | `/api/ocr` + 影相入貨 | 實機iPhone/Android影單成功 |
| M4 | `/api/chat` + AI助手串流 | 廣東話語音提問可答 |
| M5 | 備用模式、防濫用、部署Vercel、QR code | 會議前全流程彩排一次 |

## 9. 待客戶確認問題
1. 入貨單據形式：紙本／Excel／WhatsApp相／供應商系統？
2. 鮑參翅肚用斤兩、隻數，定兩樣都記？
3. 浸發有冇記錄乾重同發後重？邊個負責？
4. 盤點頻率同方法？
5. 用緊邊個POS？可否匯出銷售數據？
6. 有冇固定菜式配方（每碟用量）？
7. 除咗供應商送貨單影相入貨之外，店內同事日常補貨或內部調撥，係咪需要保留「手動入貨」同即場建立新品項嘅權限？