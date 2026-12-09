import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronRight,
  ClipboardPlus,
  FileText,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import {
  getDemoOcrSample,
  getDemoOcrSamples,
  requestInvoiceOcr,
} from "../../lib/api";
import {
  formatHKD,
  formatPercent,
  isPriceSpike,
  LOW_CONFIDENCE_THRESHOLD,
  priceChange,
  round2,
} from "../../lib/calc";
import { resolveUnitForNewSku } from "../../lib/data/december-invoices";
import { todayIsoHK } from "../../lib/date";
import { compressInvoiceImage } from "../../lib/image";
import type { AppRoute } from "../../lib/router";
import {
  CATEGORIES,
  CATEGORY_META,
  type Category,
  type OcrReviewLine,
  type OcrReviewPayload,
  type Sku,
} from "../../lib/schemas";
import { useInventoryStore } from "../../lib/store";
import { PageHeader } from "../ui/PageHeader";
import { SectionLabel } from "../ui/SectionLabel";

type OcrStage =
  | "idle"
  | "picker"
  | "compressing"
  | "uploading"
  | "not_invoice"
  | "review"
  | "confirmed";

interface EditableOcrLine extends OcrReviewLine {
  localId: string;
  userEdited: boolean;
  qtyStr: string;
  priceStr: string;
  createCategory: Category;
}

function parsePositiveNumber(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseNonNegativeNumber(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function resolveDefaultCreateCategory(line: OcrReviewLine): Category {
  if (line.suggestedCategory && line.suggestedCategory in CATEGORY_META) {
    return line.suggestedCategory;
  }
  if (line.category && line.category in CATEGORY_META) {
    return line.category as Category;
  }
  return "糧油雜貨";
}

interface OcrIntakePageProps {
  onNavigate: (route: AppRoute) => void;
}

export function OcrIntakePage({ onNavigate }: OcrIntakePageProps) {
  const skus = useInventoryStore((s) => s.skus);
  const intakes = useInventoryStore((s) => s.intakes);
  const addIntake = useInventoryStore((s) => s.addIntake);
  const createSku = useInventoryStore((s) => s.createSku);
  const handleSessionExpired = useInventoryStore((s) => s.handleSessionExpired);
  const showToast = useInventoryStore((s) => s.showToast);
  const setFallbackNotice = useInventoryStore((s) => s.setFallbackNotice);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const demoInvoices = getDemoOcrSamples();

  const [stage, setStage] = useState<OcrStage>("idle");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isFallbackResult, setIsFallbackResult] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [creatingLineId, setCreatingLineId] = useState<string | null>(null);
  const [isCreatingAll, setIsCreatingAll] = useState(false);

  const [supplier, setSupplier] = useState("");
  const [supplierNameEn, setSupplierNameEn] = useState<string | null>(null);
  const [supplierConfidence, setSupplierConfidence] = useState(1);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [invoiceNoConfidence, setInvoiceNoConfidence] = useState(1);
  const [invoiceDate, setInvoiceDate] = useState(() => todayIsoHK());
  const [dateConfidence, setDateConfidence] = useState(1);
  const [headerEdited, setHeaderEdited] = useState({
    supplier: false,
    invoiceNo: false,
    date: false,
  });

  const [lines, setLines] = useState<EditableOcrLine[]>([]);
  const [ocrWarnings, setOcrWarnings] = useState<string[]>([]);
  const [ocrChecks, setOcrChecks] = useState({
    lineMathOk: true,
    sumMatchesTotal: true,
  });
  const [invoiceStatedTotal, setInvoiceStatedTotal] = useState<number | null>(null);
  const [confirmedTotal, setConfirmedTotal] = useState<number>(0);

  const skuMap = new Map(skus.map((s) => [s.id, s]));

  // Revoke object URL cleanly when preview changes or page unmounts
  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const cleanupPreview = () => {
    setPreviewUrl(null);
  };

  const populateReview = (data: OcrReviewPayload, fallback: boolean) => {
    setIsFallbackResult(fallback);
    setOcrWarnings(data.warnings ?? []);
    setOcrChecks(data.checks ?? { lineMathOk: true, sumMatchesTotal: true });
    setInvoiceStatedTotal(data.total);

    if (!data.isInvoice) {
      setLines([]);
      setSupplierNameEn(null);
      setStage("not_invoice");
      return;
    }

    setSupplier(data.supplier);
    setSupplierNameEn(data.supplierNameEn ?? null);
    setSupplierConfidence(data.supplierConfidence);
    setInvoiceNo(data.invoiceNo ?? "");
    setInvoiceNoConfidence(data.invoiceNoConfidence);
    setInvoiceDate(data.date ?? todayIsoHK());
    setDateConfidence(data.dateConfidence);
    setHeaderEdited({ supplier: false, invoiceNo: false, date: false });
    setLines(
      data.lines.map((line, idx) => ({
        ...line,
        localId: `line-${Date.now()}-${idx}`,
        userEdited: false,
        qtyStr: line.qty !== null ? String(line.qty) : "",
        priceStr:
          line.unitPrice !== null
            ? String(line.unitPrice)
            : line.pricingStatus === "unpriced_monthly"
            ? "0"
            : "",
        createCategory: resolveDefaultCreateCategory(line),
      }))
    );
    setStage("review");
  };

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setErrorMsg(null);
    cleanupPreview();
    setStage("compressing");

    try {
      const compressed = await compressInvoiceImage(file);
      setPreviewUrl(compressed.previewUrl);
      setStage("uploading");

      const outcome = await requestInvoiceOcr({
        imageBlob: compressed.blob,
      });

      if (!outcome.ok) {
        setStage("idle");
        handleSessionExpired(outcome.message);
        return;
      }

      if (outcome.isFallback) {
        setFallbackNotice(outcome.reason);
      } else {
        setFallbackNotice(null);
      }
      populateReview(outcome.data, outcome.isFallback);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "處理相片失敗，請重試");
      setStage("idle");
    }
  };

  const handleOpenDemoPicker = () => {
    setErrorMsg(null);
    cleanupPreview();
    setStage("picker");
  };

  const handleSelectDemoInvoice = (demoId: string) => {
    setErrorMsg(null);
    cleanupPreview();
    const liveSkus = useInventoryStore.getState().skus;
    const demo = getDemoOcrSample(demoId, liveSkus);
    const invoiceTag = demo.invoiceNo ? ` #${demo.invoiceNo}` : "";
    setFallbackNotice(
      `現正檢視十二月真實送貨單示範（${demo.supplier}${invoiceTag}）`
    );
    populateReview(demo, true);
  };

  const updateLine = (localId: string, patch: Partial<EditableOcrLine>) => {
    setLines((prev) =>
      prev.map((line) =>
        line.localId === localId
          ? {
              ...line,
              ...patch,
              conversionWarning: null,
              confidence: 1,
              fieldConfidence: {
                name: 1,
                qty: 1,
                unitPrice: 1,
                subtotal: 1,
              },
              userEdited: true,
            }
          : line
      )
    );
  };

  const updateLineCreateCategory = (localId: string, createCategory: Category) => {
    setLines((prev) =>
      prev.map((line) =>
        line.localId === localId ? { ...line, createCategory } : line
      )
    );
  };

  const bindLineToSku = (localId: string, sku: Sku) => {
    setLines((prev) =>
      prev.map((line) =>
        line.localId === localId
          ? {
              ...line,
              skuId: sku.id,
              unit: sku.unit,
              matchConfidence: 1,
            }
          : line
      )
    );
  };

  const findOrCreateSkuForLine = async (line: EditableOcrLine): Promise<Sku> => {
    const currentSkus = useInventoryStore.getState().skus;
    const trimmedCode = line.supplierSku?.trim().toLowerCase();
    const trimmedName = line.rawName.trim().toLowerCase();
    const existing = currentSkus.find(
      (s) =>
        (trimmedCode && s.itemCode.trim().toLowerCase() === trimmedCode) ||
        s.name.trim().toLowerCase() === trimmedName
    );
    if (existing) {
      return existing;
    }

    const category = line.createCategory;
    const unit = resolveUnitForNewSku(line.unit, category);
    const parsedPrice = parseNonNegativeNumber(line.priceStr) ?? 0;

    return createSku({
      itemCode: line.supplierSku?.trim() || undefined,
      name: line.rawName.trim(),
      category,
      unit,
      minQty: 0,
      yieldStd: CATEGORY_META[category].defaultYieldStd,
      unitPrice: round2(parsedPrice),
      initialQty: 0,
    });
  };

  const handleQuickCreateSku = async (line: EditableOcrLine) => {
    if (creatingLineId !== null || isCreatingAll) return;
    setErrorMsg(null);
    setCreatingLineId(line.localId);
    try {
      const sku = await findOrCreateSkuForLine(line);
      bindLineToSku(line.localId, sku);
      showToast(`已建立並對應品項：${sku.itemCode} ${sku.name}（${sku.category}）`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "建立品項失敗，請稍後再試");
    } finally {
      setCreatingLineId(null);
    }
  };

  const handleQuickCreateAllUnmapped = async () => {
    if (creatingLineId !== null || isCreatingAll) return;
    const targets = lines.filter((l) => !l.skuId);
    if (targets.length === 0) return;

    setErrorMsg(null);
    setIsCreatingAll(true);
    let createdCount = 0;
    try {
      for (const line of targets) {
        const sku = await findOrCreateSkuForLine(line);
        bindLineToSku(line.localId, sku);
        createdCount += 1;
      }
      showToast(`已一鍵建立並對應 ${createdCount} 個品項，現可直接確認入貨`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `已處理 ${createdCount} 個品項，其餘建立失敗，請重試`
      );
    } finally {
      setIsCreatingAll(false);
    }
  };

  const removeLine = (localId: string) => {
    setLines((prev) => prev.filter((line) => line.localId !== localId));
  };

  const handleCancel = () => {
    cleanupPreview();
    setStage("idle");
    setLines([]);
    setSupplierNameEn(null);
    setOcrWarnings([]);
    setOcrChecks({ lineMathOk: true, sumMatchesTotal: true });
    setInvoiceStatedTotal(null);
    setErrorMsg(null);
    setIsFallbackResult(false);
    setFallbackNotice(null);
  };

  const unmappedCount = lines.filter((l) => !l.skuId).length;
  const hasUnmappedLine = unmappedCount > 0;
  const hasInvalidNumbers = lines.some(
    (l) =>
      parsePositiveNumber(l.qtyStr) === null ||
      parseNonNegativeNumber(l.priceStr) === null
  );
  const calculatedTotal = round2(
    lines.reduce((sum, line) => {
      const q = parsePositiveNumber(line.qtyStr) ?? 0;
      const p = parseNonNegativeNumber(line.priceStr) ?? 0;
      return sum + q * p;
    }, 0)
  );
  const canConfirm =
    !isSubmitting &&
    creatingLineId === null &&
    !isCreatingAll &&
    lines.length > 0 &&
    !hasUnmappedLine &&
    !hasInvalidNumbers;

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      const commitLines = lines.map((line) => {
        const qty = parsePositiveNumber(line.qtyStr)!;
        const unitPrice = parseNonNegativeNumber(line.priceStr)!;
        return {
          skuId: line.skuId,
          rawName: line.rawName,
          qty: round2(qty),
          unit: line.unit,
          unitPrice: round2(unitPrice),
          confidence: line.confidence,
        };
      });

      const saved = await addIntake({
        supplier: supplier.trim() || "未知供應商",
        invoiceNo: invoiceNo.trim() || undefined,
        date: invoiceDate || todayIsoHK(),
        source: "ocr",
        lines: commitLines,
      });

      setConfirmedTotal(saved.total);
      cleanupPreview();
      setFallbackNotice(null);
      setStage("confirmed");
      showToast(
        `已確認入貨，共 ${saved.lines.length} 個品項（${formatHKD(saved.total)}）`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "寫入入貨紀錄失敗，請稍後再試");
    } finally {
      setIsSubmitting(false);
    }
  };

  const recentOcrIntakes = intakes.slice(0, 5);

  const showSupplierLow =
    !headerEdited.supplier && supplierConfidence < LOW_CONFIDENCE_THRESHOLD;
  const showInvoiceNoLow =
    !headerEdited.invoiceNo && invoiceNoConfidence < LOW_CONFIDENCE_THRESHOLD;
  const showDateLow = !headerEdited.date && dateConfidence < LOW_CONFIDENCE_THRESHOLD;

  return (
    <div className="space-y-6">
      <PageHeader
        title="影相入貨"
        subtitle="拍攝或上載供應商送貨單，AI 自動讀取品項、數量與單價，自動換算單位並比對歷史入貨價"
      />

      {errorMsg && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-sm px-4 py-3 text-sm text-red-800 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* IDLE STAGE */}
      {stage === "idle" && (
        <section className="space-y-4">
          <div className="bg-white border border-dashed border-stone-300 rounded-sm p-6 md:p-10 text-center space-y-4">
            <div className="mx-auto w-12 h-12 rounded-sm bg-[#253b33] text-white flex items-center justify-center">
              <Camera className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-stone-900">影相或上載送貨單</h2>
              <p className="text-sm text-stone-500 max-w-md mx-auto">
                支援手機即時開機拍攝，系統會自動壓縮圖片至長邊 1600px 以內並識別各品項明細。
              </p>
            </div>

            <input
              ref={fileInputRef}
              id="invoice-photo-input"
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileSelected}
              className="sr-only"
            />

            <div className="max-w-xs mx-auto flex flex-col items-stretch gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] text-white rounded-sm transition-colors whitespace-nowrap"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>影相 / 上載送貨單</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate("/manual-intake")}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium bg-white hover:bg-stone-100 text-[#253b33] border border-[#253b33] rounded-sm transition-colors whitespace-nowrap"
              >
                <ClipboardPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>手動入貨</span>
              </button>

              <button
                type="button"
                onClick={handleOpenDemoPicker}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium bg-stone-100 hover:bg-stone-200 text-stone-700 border border-stone-300 rounded-sm transition-colors whitespace-nowrap"
              >
                <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>使用示範送貨單體驗</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 5-INVOICE DECEMBER DEMO PICKER STAGE */}
      {stage === "picker" && (
        <section className="bg-white border border-stone-200 rounded-sm">
          <div className="px-4 md:px-5 py-3.5 border-b border-stone-200 flex items-center justify-between gap-3">
            <div>
              <SectionLabel>十二月真實示範送貨單（{demoInvoices.length} 間供應商）</SectionLabel>
              <p className="text-xs text-stone-500 mt-1">
                點選以下 2026 年 12 月農圃飯店真實供應商單據，體驗核對、一鍵建品項及入庫流程。
              </p>
            </div>
            <button
              type="button"
              onClick={handleCancel}
              className="min-h-[40px] px-3 py-2 text-xs font-medium text-stone-700 bg-white hover:bg-stone-100 border border-stone-300 rounded-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>返回</span>
            </button>
          </div>

          <div className="divide-y divide-stone-200">
            {demoInvoices.map((inv) => (
              <button
                key={inv.id}
                type="button"
                onClick={() => handleSelectDemoInvoice(inv.id)}
                className="w-full text-left px-4 md:px-5 py-3.5 min-h-[60px] hover:bg-[#f8f6f0] transition-colors flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-stone-900">
                      {inv.supplierNameZh}
                    </span>
                    <span className="text-xs text-stone-500 truncate">
                      {inv.supplierNameEn}
                    </span>
                  </div>
                  <div className="text-xs text-stone-500 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                    <span>單號 {inv.invoiceNo}</span>
                    <span>·</span>
                    <span>{inv.receivedDate}</span>
                    <span>·</span>
                    <span>{inv.lineCount} 項</span>
                    <span>·</span>
                    <span>{inv.categorySummary}</span>
                    {inv.department && (
                      <>
                        <span>·</span>
                        <span className="text-[#253b33] font-medium">
                          {inv.department}
                        </span>
                      </>
                    )}
                    {inv.hasMathDiscrepancy && (
                      <>
                        <span>·</span>
                        <span className="text-red-800 font-medium">含核數差異</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-2">
                  {inv.hasUnpricedMonthly ? (
                    <span className="text-xs font-medium text-amber-800 whitespace-nowrap">
                      月結待填價
                    </span>
                  ) : (
                    <span className="text-sm font-semibold text-stone-900 tabular-nums whitespace-nowrap">
                      {formatHKD(inv.statedTotal ?? inv.computedTotal)}
                    </span>
                  )}
                  <ChevronRight
                    className="w-4 h-4 text-stone-400 shrink-0"
                    aria-hidden="true"
                  />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* COMPRESSING / UPLOADING STAGE */}
      {(stage === "compressing" || stage === "uploading") && (
        <section
          aria-live="polite"
          className="bg-white border border-stone-200 rounded-sm p-6 md:p-8 flex flex-col items-center text-center space-y-4"
        >
          {previewUrl && (
            <img
              src={previewUrl}
              alt="送貨單預覽縮圖"
              referrerPolicy="no-referrer"
              className="max-h-56 w-auto rounded-sm border border-stone-200 object-contain"
            />
          )}
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#253b33]">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>
              {stage === "compressing" ? "正在壓縮送貨單相片…" : "AI 讀取緊單據明細…"}
            </span>
          </div>
          <p className="text-xs text-stone-500">
            一般需時 3 至 8 秒；若網絡不穩超過 20 秒將自動切換示範結果。
          </p>
        </section>
      )}

      {/* NOT INVOICE STAGE */}
      {stage === "not_invoice" && (
        <section className="bg-white border border-stone-200 rounded-sm p-6 md:p-8 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-sm bg-amber-50 border border-amber-200 text-amber-800 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6" aria-hidden="true" />
          </div>
          {previewUrl && (
            <img
              src={previewUrl}
              alt="已上載相片縮圖"
              referrerPolicy="no-referrer"
              className="mx-auto max-h-44 w-auto rounded-sm border border-stone-200 object-contain"
            />
          )}
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-base font-semibold text-stone-900">
              呢張相似乎唔係送貨單或發票
            </h2>
            <p className="text-sm text-stone-600">
              請對準供應商送貨單或手寫單據重新拍攝，確保光線充足及字跡清晰。
            </p>
            {ocrWarnings.length > 0 && (
              <ul className="mt-2 text-left text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-sm px-3 py-2 space-y-1">
                {ocrWarnings.map((w, idx) => (
                  <li key={idx}>· {w}</li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleCancel}
              className="w-full sm:w-auto px-5 py-2.5 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] text-white rounded-sm transition-colors"
            >
              重新拍攝 / 上載
            </button>
            <button
              type="button"
              onClick={handleOpenDemoPicker}
              className="w-full sm:w-auto px-5 py-2.5 text-sm font-medium bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300 rounded-sm transition-colors"
            >
              使用示範送貨單體驗
            </button>
          </div>
        </section>
      )}

      {/* REVIEW STAGE */}
      {stage === "review" && (
        <section className="space-y-4">
          <div className="bg-white border border-stone-200 rounded-sm p-4 md:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-200">
              <div className="space-y-0.5">
                <SectionLabel>
                  送貨單核對表{isFallbackResult ? " · 十二月示範單據" : ""}
                </SectionLabel>
                <div className="text-xs text-stone-500">
                  黃底代表識別信心低於 80% 或月結待填價，修改後即視為 100% 已核對
                </div>
              </div>
              {isFallbackResult && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setStage("picker");
                  }}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-[#253b33] bg-[#f8f6f0] hover:bg-stone-200 border border-stone-300 rounded-sm inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>切換其他示範單據</span>
                </button>
              )}
            </div>

            {ocrWarnings.length > 0 && (
              <div
                role="status"
                className="bg-amber-50 border border-amber-200 rounded-sm px-3.5 py-2.5 space-y-1"
              >
                <div className="text-xs font-medium text-amber-800">
                  單據核對提醒（{ocrWarnings.length} 項）
                </div>
                <ul className="text-xs text-amber-800 space-y-0.5">
                  {ocrWarnings.map((warning, idx) => (
                    <li key={idx}>· {warning}</li>
                  ))}
                </ul>
              </div>
            )}

            {(!ocrChecks.lineMathOk || !ocrChecks.sumMatchesTotal) && (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 rounded-sm px-3.5 py-2.5 text-xs text-red-800 tabular-nums"
              >
                單據原列金額與系統核數存在差異
                {invoiceStatedTotal !== null
                  ? `（單據列明合計 ${formatHKD(invoiceStatedTotal)}，現計算合計 ${formatHKD(
                      calculatedTotal
                    )}）`
                  : ""}
                ，請逐行覆核數量與單價。
              </div>
            )}

            {previewUrl && (
              <div className="flex items-center gap-4 pb-2">
                <img
                  src={previewUrl}
                  alt="已上載送貨單縮圖"
                  referrerPolicy="no-referrer"
                  className="h-20 w-auto rounded-sm border border-stone-200 object-contain"
                />
                <div className="text-xs text-stone-500">
                  已壓縮相片並完成識別，請逐行核對品項、數量與單價。
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label htmlFor="ocr-supplier" className="block text-xs text-stone-600 mb-1">
                  供應商
                  {showSupplierLow && (
                    <span className="text-amber-700 ml-1">（請覆核）</span>
                  )}
                </label>
                <input
                  id="ocr-supplier"
                  type="text"
                  value={supplier}
                  onChange={(e) => {
                    setSupplier(e.target.value);
                    setHeaderEdited((prev) => ({ ...prev, supplier: true }));
                  }}
                  className={`w-full px-3 py-2 border rounded-sm text-stone-900 ${
                    showSupplierLow
                      ? "bg-amber-50 border-amber-400"
                      : "bg-white border-stone-300"
                  }`}
                />
                {supplierNameEn && (
                  <div className="text-xs text-stone-500 mt-1 truncate">
                    {supplierNameEn}
                  </div>
                )}
              </div>
              <div>
                <label htmlFor="ocr-invoice-no" className="block text-xs text-stone-600 mb-1">
                  送貨單號
                  {showInvoiceNoLow && (
                    <span className="text-amber-700 ml-1">（請覆核）</span>
                  )}
                </label>
                <input
                  id="ocr-invoice-no"
                  type="text"
                  value={invoiceNo}
                  onChange={(e) => {
                    setInvoiceNo(e.target.value);
                    setHeaderEdited((prev) => ({ ...prev, invoiceNo: true }));
                  }}
                  placeholder="選填"
                  className={`w-full px-3 py-2 border rounded-sm text-stone-900 tabular-nums ${
                    showInvoiceNoLow
                      ? "bg-amber-50 border-amber-400"
                      : "bg-white border-stone-300"
                  }`}
                />
              </div>
              <div>
                <label htmlFor="ocr-date" className="block text-xs text-stone-600 mb-1">
                  入貨日期
                  {showDateLow && <span className="text-amber-700 ml-1">（請覆核）</span>}
                </label>
                <input
                  id="ocr-date"
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => {
                    setInvoiceDate(e.target.value);
                    setHeaderEdited((prev) => ({ ...prev, date: true }));
                  }}
                  className={`w-full px-3 py-2 border rounded-sm text-stone-900 tabular-nums ${
                    showDateLow
                      ? "bg-amber-50 border-amber-400"
                      : "bg-white border-stone-300"
                  }`}
                />
              </div>
            </div>

            {/* Batch One-Click Create Bar for multiple unmapped lines */}
            {unmappedCount > 1 && (
              <div className="bg-[#f8f6f0] border border-stone-200 rounded-sm px-3.5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <div className="text-xs text-stone-700">
                  此單據有 {unmappedCount} 個新貨品尚未加入庫存目錄，可按下方建議種類一次過建立並自動對應。
                </div>
                <button
                  type="button"
                  disabled={isCreatingAll || creatingLineId !== null}
                  onClick={() => void handleQuickCreateAllUnmapped()}
                  className="min-h-[40px] px-3.5 py-2 text-xs font-medium bg-[#253b33] hover:bg-[#1b2c26] disabled:opacity-50 text-white rounded-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {isCreatingAll
                      ? "建立中…"
                      : `一鍵建立全部未對應品項（${unmappedCount} 項）`}
                  </span>
                </button>
              </div>
            )}

            {/* Line Items */}
            <div className="divide-y divide-stone-200 border-t border-stone-200">
              {lines.length === 0 && (
                <div className="py-6 text-center text-sm text-stone-500">
                  已清空全部項目，請取消並重新拍攝。
                </div>
              )}

              {lines.map((line) => {
                const qtyVal = parsePositiveNumber(line.qtyStr);
                const priceVal = parseNonNegativeNumber(line.priceStr);
                const isQtyMissing = qtyVal === null;
                const isPriceMissing = priceVal === null;
                const isUnpricedMonthly = line.pricingStatus === "unpriced_monthly";

                const isNameLow =
                  !line.userEdited && line.fieldConfidence.name < LOW_CONFIDENCE_THRESHOLD;
                const isQtyLow =
                  !line.userEdited &&
                  (isQtyMissing || line.fieldConfidence.qty < LOW_CONFIDENCE_THRESHOLD);
                const isPriceLow =
                  !line.userEdited &&
                  (isPriceMissing ||
                    isUnpricedMonthly ||
                    line.fieldConfidence.unitPrice < LOW_CONFIDENCE_THRESHOLD);

                const isLowConf =
                  (!line.userEdited && line.confidence < LOW_CONFIDENCE_THRESHOLD) ||
                  isQtyMissing ||
                  isPriceMissing ||
                  (isUnpricedMonthly && !line.userEdited);

                const matchedSku = line.skuId ? skuMap.get(line.skuId) : undefined;
                const spike =
                  matchedSku !== undefined &&
                  priceVal !== null &&
                  isPriceSpike(priceVal, matchedSku.unitPrice);
                const pctDiff =
                  matchedSku !== undefined && priceVal !== null
                    ? priceChange(priceVal, matchedSku.unitPrice)
                    : 0;
                const subtotal = round2((qtyVal ?? 0) * (priceVal ?? 0));
                const displaySpec = line.packSpec ?? line.spec;

                return (
                  <div
                    key={line.localId}
                    className={`py-4 px-3 -mx-3 space-y-3 ${
                      isLowConf ? "bg-amber-50/70" : "bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-stone-900 flex flex-wrap items-baseline gap-x-2">
                          <span>{line.rawName}</span>
                          {line.itemNameEn && (
                            <span className="text-xs font-normal text-stone-500">
                              {line.itemNameEn}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-stone-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span
                            className={
                              isLowConf ? "text-amber-800 font-medium" : "text-stone-500"
                            }
                          >
                            {line.userEdited
                              ? "已手動核對 · 信心 100%"
                              : isUnpricedMonthly
                              ? "月結待填價"
                              : `信心 ${Math.round(line.confidence * 100)}%${
                                  isLowConf ? "（請覆核）" : ""
                                }`}
                          </span>
                          {line.supplierSku && (
                            <>
                              <span>·</span>
                              <span className="tabular-nums">貨號 {line.supplierSku}</span>
                            </>
                          )}
                          {line.department && (
                            <>
                              <span>·</span>
                              <span className="text-[#253b33]">{line.department}</span>
                            </>
                          )}
                          {displaySpec && (
                            <>
                              <span>·</span>
                              <span>規格 {displaySpec}</span>
                            </>
                          )}
                          {isNameLow && (
                            <span className="text-amber-800">· 品名字跡待確認</span>
                          )}
                          <span>·</span>
                          <span className="tabular-nums">小計 {formatHKD(subtotal)}</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeLine(line.localId)}
                        aria-label={`移除 ${line.rawName}`}
                        className="p-2 text-stone-400 hover:text-red-800 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>

                    {/* Monthly unpriced guidance */}
                    {isUnpricedMonthly && (
                      <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-sm px-2.5 py-1.5">
                        月結待填價 · 本項暫未列明單價，可先以 HK$0 確認入庫登記數量，月結後可於「庫存總表」補填單價。
                      </div>
                    )}

                    {/* HK Unit Conversion Caption or Warning */}
                    {line.unitConverted &&
                      line.rawQty !== null &&
                      line.rawUnit !== null && (
                        <div className="text-xs text-[#253b33] bg-[#f8f6f0] border border-stone-200 rounded-sm px-2.5 py-1.5 tabular-nums">
                          單據原文：{line.rawQty} {line.rawUnit}
                          {line.rawUnitPrice !== null
                            ? ` @ ${formatHKD(line.rawUnitPrice)}`
                            : ""}{" "}
                          → 已換算：{line.qty !== null ? line.qty : "—"} {line.unit}
                          {line.unitPrice !== null
                            ? ` @ ${formatHKD(line.unitPrice)}`
                            : ""}
                        </div>
                      )}

                    {line.conversionWarning && (
                      <div className="text-xs text-amber-800 bg-amber-100/60 border border-amber-300 rounded-sm px-2.5 py-1.5">
                        {line.conversionWarning}
                      </div>
                    )}

                    {!line.lineMathOk && !line.userEdited && (
                      <div className="text-xs text-red-800 font-medium tabular-nums">
                        注意：單據本行原列小計{" "}
                        {line.rawSubtotal !== null ? formatHKD(line.rawSubtotal) : "—"}，與「數量 ×
                        單價 = {formatHKD(subtotal)}」不符，請覆核數字。
                      </div>
                    )}

                    {/* System Item Mapping + One-Click Create SKU */}
                    <div>
                      <label
                        htmlFor={`map-${line.localId}`}
                        className={`block text-xs mb-1 ${
                          !line.skuId ? "text-red-800 font-medium" : "text-stone-600"
                        }`}
                      >
                        對應系統品項{!line.skuId ? "（請揀選現有品項，或於下方一鍵建立）" : ""}
                      </label>
                      <select
                        id={`map-${line.localId}`}
                        value={line.skuId ?? ""}
                        onChange={(e) => {
                          const nextId = e.target.value || null;
                          const nextSku = nextId ? skuMap.get(nextId) : undefined;
                          updateLine(line.localId, {
                            skuId: nextId,
                            unit: nextSku ? nextSku.unit : line.unit,
                          });
                        }}
                        className={`w-full px-3 py-2 bg-white border rounded-sm text-stone-900 ${
                          !line.skuId ? "border-red-800" : "border-stone-300"
                        }`}
                      >
                        <option value="">— 請揀選對應系統品項 —</option>
                        {skus.map((sku) => (
                          <option key={sku.id} value={sku.id}>
                            [{sku.category}] {sku.itemCode} {sku.name}（現存{" "}
                            {sku.theoreticalQty.toFixed(1)} {sku.unit}）
                          </option>
                        ))}
                      </select>

                      {!line.skuId && (
                        <div className="mt-2 bg-[#f8f6f0] border border-stone-200 rounded-sm p-2.5 flex flex-col sm:flex-row sm:items-center gap-2">
                          <select
                            aria-label={`新增 ${line.rawName} 的貨品種類`}
                            value={line.createCategory}
                            onChange={(e) =>
                              updateLineCreateCategory(
                                line.localId,
                                e.target.value as Category
                              )
                            }
                            className="flex-1 min-w-0 px-2.5 py-2 text-xs bg-white border border-stone-300 rounded-sm text-stone-900"
                          >
                            {CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}（{CATEGORY_META[cat].accountId}）
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={creatingLineId !== null || isCreatingAll}
                            onClick={() => void handleQuickCreateSku(line)}
                            className="min-h-[40px] px-3.5 py-2 text-xs font-medium bg-[#253b33] hover:bg-[#1b2c26] disabled:opacity-50 text-white rounded-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {creatingLineId === line.localId
                                ? "建立中…"
                                : "一鍵建立品項"}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Quantity & Unit Price */}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor={`qty-${line.localId}`}
                          className={`block text-xs mb-1 ${
                            isQtyMissing
                              ? "text-red-800 font-medium"
                              : isQtyLow
                              ? "text-amber-700 font-medium"
                              : "text-stone-600"
                          }`}
                        >
                          數量（{line.unit}）
                          {isQtyMissing
                            ? "（必填）"
                            : isQtyLow
                            ? `（信心 ${Math.round(line.fieldConfidence.qty * 100)}%）`
                            : ""}
                        </label>
                        <input
                          id={`qty-${line.localId}`}
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0.01"
                          placeholder="請輸入數量"
                          value={line.qtyStr}
                          onChange={(e) =>
                            updateLine(line.localId, {
                              qtyStr: e.target.value,
                            })
                          }
                          className={`w-full px-3 py-2 bg-white border rounded-sm text-stone-900 tabular-nums ${
                            isQtyMissing
                              ? "border-red-800"
                              : isQtyLow
                              ? "border-amber-500"
                              : "border-stone-300"
                          }`}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`price-${line.localId}`}
                          className={`block text-xs mb-1 ${
                            isPriceMissing
                              ? "text-red-800 font-medium"
                              : isPriceLow
                              ? "text-amber-700 font-medium"
                              : "text-stone-600"
                          }`}
                        >
                          單價（HKD／{line.unit}）
                          {isPriceMissing
                            ? "（必填）"
                            : isUnpricedMonthly && !line.userEdited
                            ? "（月結待填價）"
                            : isPriceLow
                            ? `（信心 ${Math.round(line.fieldConfidence.unitPrice * 100)}%）`
                            : ""}
                        </label>
                        <input
                          id={`price-${line.localId}`}
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          placeholder="請輸入單價"
                          value={line.priceStr}
                          onChange={(e) =>
                            updateLine(line.localId, {
                              priceStr: e.target.value,
                            })
                          }
                          className={`w-full px-3 py-2 bg-white border rounded-sm text-stone-900 tabular-nums ${
                            isPriceMissing
                              ? "border-red-800"
                              : isPriceLow
                              ? "border-amber-500"
                              : "border-stone-300"
                          }`}
                        />
                      </div>
                    </div>

                    {spike && matchedSku && (
                      <div className="text-xs font-medium text-red-800 tabular-nums">
                        單價比上次（{formatHKD(matchedSku.unitPrice)}）高{" "}
                        {formatPercent(pctDiff)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Footer Totals & Submit */}
            <div className="pt-4 border-t border-stone-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-baseline justify-between sm:justify-start sm:gap-4">
                <span className="text-sm text-stone-600">單據合計</span>
                <span className="text-xl font-semibold text-stone-900 tabular-nums">
                  {formatHKD(calculatedTotal)}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleCancel}
                  className="flex-1 sm:flex-none min-h-[44px] px-4 py-2.5 text-sm font-medium text-stone-700 bg-white hover:bg-stone-100 border border-stone-300 rounded-sm transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={!canConfirm}
                  onClick={() => void handleConfirm()}
                  className="flex-1 sm:flex-none min-h-[44px] px-5 py-2.5 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] disabled:bg-stone-300 disabled:text-stone-500 text-white rounded-sm transition-colors whitespace-nowrap"
                >
                  {isSubmitting ? "入庫中…" : "確認入貨"}
                </button>
              </div>
            </div>

            {hasUnmappedLine && (
              <p className="text-xs text-red-800">
                尚有 {unmappedCount} 個未對應系統品項的項目，請先揀選現有品項、點按「一鍵建立品項」，或移除該行。
              </p>
            )}
            {!hasUnmappedLine && hasInvalidNumbers && (
              <p className="text-xs text-red-800">
                尚有項目缺少有效數量或單價，請補填紅框欄位後再確認入貨。
              </p>
            )}
          </div>
        </section>
      )}

      {/* CONFIRMED STAGE */}
      {stage === "confirmed" && (
        <section className="bg-white border border-stone-200 rounded-sm p-6 md:p-8 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-sm bg-[#253b33] text-white flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-stone-900">送貨單已成功入庫</h2>
            <p className="text-sm text-stone-600 tabular-nums">
              供應商：{supplier} · 入貨總額 {formatHKD(confirmedTotal)}，系統庫存及最新單價已即時更新。
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={handleCancel}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] text-white rounded-sm transition-colors whitespace-nowrap"
            >
              繼續拍攝下一張單據
            </button>
            <button
              type="button"
              onClick={handleOpenDemoPicker}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-sm font-medium bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300 rounded-sm transition-colors whitespace-nowrap"
            >
              檢視其他十二月示範單據
            </button>
          </div>
        </section>
      )}

      {/* Recent Intakes Reference List */}
      <section className="bg-white border border-stone-200 rounded-sm">
        <div className="px-4 md:px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
          <SectionLabel>最近入貨紀錄</SectionLabel>
          <span className="text-xs text-stone-500 tabular-nums">
            顯示最近 {recentOcrIntakes.length} 筆
          </span>
        </div>
        {recentOcrIntakes.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-stone-500">
            未有入貨紀錄，可於上方拍攝送貨單或使用手動入貨登記。
          </div>
        ) : (
          <ul className="divide-y divide-stone-200">
            {recentOcrIntakes.map((item) => (
              <li
                key={item.id}
                className="px-4 md:px-5 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-stone-900 truncate">
                    {item.supplier}
                  </div>
                  <div className="text-xs text-stone-500 mt-0.5 tabular-nums">
                    {item.date} · {item.source === "ocr" ? "影相入貨" : "手動入貨"} ·{" "}
                    {item.lines.length} 個品項
                    {item.invoiceNo ? ` · ${item.invoiceNo}` : ""}
                  </div>
                </div>
                <div className="text-sm font-semibold text-stone-900 tabular-nums shrink-0">
                  {formatHKD(item.total)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
