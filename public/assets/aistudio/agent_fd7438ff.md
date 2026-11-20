# agent.md — Coding Agent 工作指引

> 呢份文件畀本地 coding agent（例如 Claude Code、Cursor、Codex 等）讀取。開始任何工作前，先讀 `spec.md` 同 `projectDesign.md`。

## 1. 專案一句話
「農圃飯店 FARM HOUSE RESTAURANT — 智能庫存管理系統」：香港中菜館鮑參翅肚庫存管理 Demo。Next.js 前端 + Vercel API Route 呼叫多模態 LLM，支援影相入貨、手動入貨同 AI 助手。

## 2. 技術棧（唔好自行更換）
- Next.js（App Router）+ TypeScript（strict）
- Tailwind CSS + shadcn/ui
- Zustand（state，配 `persist` middleware 存 localStorage）
- Recharts（圖表）
- Zod（schema驗證）
- Vercel AI SDK（`ai` package）處理LLM呼叫同串流；provider 由 `LLM_PROVIDER` 決定
- lucide-react（icon）
- 套件管理：pnpm

> 版本號以安裝當日穩定版為準；如有 breaking change，先問 Samuel。

## 3. 指令
```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm lint
pnpm typecheck    # tsc --noEmit
pnpm build
```
每完成一個任務，必須 `pnpm lint && pnpm typecheck && pnpm build` 全部通過先算完成。

## 4. 資料夾結構
```
/app
  /(app)/layout.tsx             # AppShell：Sidebar(PC) + BottomNav(手機 6 Tab)
  /(app)/page.tsx               # 總覽
  /(app)/intake/page.tsx        # 影相入貨
  /(app)/manual-intake/page.tsx # 手動入貨
  /(app)/soak/page.tsx          # 浸發
  /(app)/count/page.tsx         # 盤點
  /(app)/assistant/page.tsx     # AI助手
  /api/ocr/route.ts
  /api/chat/route.ts
/components
  /ui                           # shadcn 生成，唔好手改
  /layout                       # AppShell, Sidebar, BottomNav, PageHeader
  /dashboard /intake /manual-intake /soak /count /assistant
/lib
  /data/seed.ts                 # 示範數據（唯一數據來源）
  /data/repository.ts           # 數據存取介面（將來換真API）
  /store.ts                     # Zustand store
  /schemas.ts                   # Zod schemas（同 spec.md §4 一致）
  /calc.ts                      # 出成率、差異、庫存值等純函數
  /llm.ts                       # provider 選擇（伺服器端專用）
  /image.ts                     # 前端圖片壓縮
/mocks
  ocr-sample.json
  chat-fallback.json
/prompts
  ocr.md
  chat.md
```

## 5. 必守規則
1. **API key 只可以喺 `/app/api/**` 同 `/lib/llm.ts` 讀取**。`lib/llm.ts` 頂部加 `import "server-only"`。永遠唔好用 `NEXT_PUBLIC_` 前綴放 key。
2. **所有數據經 `lib/data/repository.ts`**。Component 唔可以直接 import `seed.ts`。
3. **業務計算放 `lib/calc.ts`**，用純函數，並寫單元測試（Vitest）。
4. **LLM輸出一定經 Zod 驗證**，失敗就回 422，前端退回 mock。
5. **UI文字一律繁體中文（香港用語）**，所有面向用戶嘅介面、標籤同 AI 回覆統一用「**品項**」（唔好顯示英文「SKU」）；code、變數名（如 `skuId`）、commit message 用英文。
6. **金額**：HKD，用 `Intl.NumberFormat("zh-HK", { style: "currency", currency: "HKD", maximumFractionDigits: 0 })`；數字欄位加 `tabular-nums`。
7. **輸入框**：用原生 `input` / `textarea`（或 shadcn 包裝），font-size ≥ 16px；唔好做阻擋系統鍵盤嘅自訂輸入（保留手機語音輸入）。
8. **響應式**：mobile-first；breakpoint `md`（768px）切換 Sidebar / BottomNav（手機 6 格導航）。
9. **設計 token** 跟 `projectDesign.md`：暖米白底色（`#f8f6f0`）、品牌墨綠主色／主按鈕／盤點正數差異（`#253b33`）、標題與區塊點綴色（`#ab8c5c`）、異常及負數警示色（`red-800`）；維持直角（`rounded-sm`）、冇陰影、冇漸變、冇 emoji。
10. 唔好加 spec 冇講嘅功能；有疑問就喺 PR / 回覆中列出問題。
11. 唔好捏造真實供應商、價錢或客戶資料；示範數據要標明係示範。

## 6. 任務順序（跟 spec.md 里程碑）
- [ ] M1：`create-next-app`、shadcn init、AppShell、6個空頁（含手動入貨）、seed + store + repository
- [ ] M2：總覽（KPI + 2圖 + 跟進清單）、手動入貨、浸發、盤點，連 `calc.ts` 測試
- [ ] M3：`lib/image.ts` 壓縮 → `/api/ocr` → 核對表 → 確認入貨更新 store
- [ ] M4：`/api/chat` 串流 + 助手UI + 建議問題
- [ ] M5：mock fallback、Demo密碼、rate limit、Vercel部署、README

## 7. Prompt 檔
- `prompts/ocr.md`：角色為香港海味行送貨單讀取員；輸入現有品項清單（`id` + `name`）；只輸出符合 schema 嘅 JSON；品名保留單據原文到 `rawName`；唔肯定就降低 `confidence`，`skuId` 填 null。
- `prompts/chat.md`：角色為餐廳庫存助理；用繁體中文、可用廣東話口語（介面用語用「品項」）；只根據提供嘅 context；數據冇就直接講冇；金額用 HKD；答案簡短，必要時列點。

## 8. 完成定義（Definition of Done）
- 功能符合 `spec.md` 驗收標準
- lint / typecheck / build / test 全通過
- 喺 375px（iPhone）同 1440px（PC）寬度檢查過版面
- 冇 console error；冇 API key 出現喺 client bundle（`pnpm build` 後搜尋 `.next/static`）

## 9. Commit 規範
Conventional Commits：`feat:`、`fix:`、`chore:`、`docs:`、`test:`。每個里程碑一個 branch，例如 `feat/m3-ocr`。