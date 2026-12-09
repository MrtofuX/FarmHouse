import { isPriceSpike, priceChange, round2 } from "../calc.ts";
import { CATEGORY_META, UNITS } from "../schemas.ts";
import type {
  Category,
  OcrReviewLine,
  OcrReviewPayload,
  PricingStatus,
  Sku,
  Unit,
} from "../schemas.ts";

/**
 * Real December 2026 delivery invoices for Farm House Restaurant (農圃飯店),
 * sourced directly from Nong_Po_Restaurant_Invoices_Dec_2026_seed_data.csv.
 * 5 real suppliers · 14 line items.
 */
export interface DemoOcrInvoiceOption {
  id: string;
  invoiceNo: string;
  receivedDate: string;
  supplierNameZh: string;
  supplierNameEn: string;
  department: string | null;
  categorySummary: string;
  lineCount: number;
  statedTotal: number | null;
  computedTotal: number;
  hasUnpricedMonthly: boolean;
  hasMathDiscrepancy: boolean;
  payload: OcrReviewPayload;
}

interface RawDecLine {
  line: number;
  supplierSku: string | null;
  itemNameZh: string;
  itemNameEn: string;
  suggestedCategory: Category;
  department: string | null;
  unit: string;
  packSpec: string;
  quantity: number;
  unitCostHkd: number | null;
  lineCostHkd: number | null;
  pricingStatus: PricingStatus;
}

function buildDemoLine(raw: RawDecLine): OcrReviewLine {
  const isUnpriced = raw.pricingStatus === "unpriced_monthly";
  const expectedSub =
    raw.unitCostHkd !== null ? round2(raw.quantity * raw.unitCostHkd) : null;
  const lineMathOk =
    isUnpriced ||
    expectedSub === null ||
    raw.lineCostHkd === null ||
    Math.abs(expectedSub - raw.lineCostHkd) <= 0.01;

  const priceConfidence = isUnpriced ? 0.65 : lineMathOk ? 0.96 : 0.72;

  return {
    line: raw.line,
    skuId: null,
    matchConfidence: 0,
    rawName: raw.itemNameZh,
    normalizedName: raw.itemNameZh,
    itemNameEn: raw.itemNameEn,
    supplierSku: raw.supplierSku,
    department: raw.department,
    packSpec: raw.packSpec,
    pricingStatus: raw.pricingStatus,
    suggestedCategory: raw.suggestedCategory,
    category: raw.suggestedCategory,
    spec: raw.packSpec,
    rawQty: raw.quantity,
    rawUnit: raw.unit,
    rawUnitPrice: raw.unitCostHkd,
    rawSubtotal: raw.lineCostHkd,
    qty: raw.quantity,
    unit: raw.unit,
    unitPrice: raw.unitCostHkd,
    subtotal: expectedSub,
    unitConverted: false,
    conversionWarning: null,
    fieldConfidence: {
      name: 0.97,
      qty: 0.97,
      unitPrice: priceConfidence,
      subtotal: lineMathOk ? 0.96 : 0.7,
    },
    confidence: Math.min(0.97, priceConfidence),
    previousUnitPrice: null,
    priceDiffRatio: null,
    isPriceSpike: false,
    lineMathOk,
  };
}

function buildInvoiceOption(params: {
  id: string;
  invoiceNo: string;
  receivedDate: string;
  supplierNameZh: string;
  supplierNameEn: string;
  department: string | null;
  categorySummary: string;
  lines: RawDecLine[];
  warnings?: string[];
}): DemoOcrInvoiceOption {
  const builtLines = params.lines.map(buildDemoLine);
  const hasUnpricedMonthly = builtLines.some(
    (l) => l.pricingStatus === "unpriced_monthly"
  );
  const allStatedPresent = builtLines.every((l) => l.rawSubtotal !== null);
  const statedTotal = allStatedPresent
    ? round2(builtLines.reduce((sum, l) => sum + (l.rawSubtotal ?? 0), 0))
    : null;
  const computedTotal = round2(
    builtLines.reduce((sum, l) => sum + (l.qty ?? 0) * (l.unitPrice ?? 0), 0)
  );
  const lineMathOk = builtLines.every((l) => l.lineMathOk);
  const sumMatchesTotal =
    statedTotal === null || Math.abs(statedTotal - computedTotal) <= 0.01;
  const hasMathDiscrepancy = !lineMathOk || !sumMatchesTotal;

  const payload: OcrReviewPayload = {
    demoId: params.id,
    isInvoice: true,
    supplier: params.supplierNameZh,
    supplierNameEn: params.supplierNameEn,
    supplierConfidence: 0.98,
    invoiceNo: params.invoiceNo,
    invoiceNoConfidence: 0.97,
    date: params.receivedDate,
    dateConfidence: 0.99,
    lines: builtLines,
    total: statedTotal,
    totalConfidence: hasMathDiscrepancy ? 0.74 : 0.97,
    computedTotal,
    checks: {
      lineMathOk,
      sumMatchesTotal,
    },
    warnings: params.warnings ?? [],
  };

  return {
    id: params.id,
    invoiceNo: params.invoiceNo,
    receivedDate: params.receivedDate,
    supplierNameZh: params.supplierNameZh,
    supplierNameEn: params.supplierNameEn,
    department: params.department,
    categorySummary: params.categorySummary,
    lineCount: builtLines.length,
    statedTotal,
    computedTotal,
    hasUnpricedMonthly,
    hasMathDiscrepancy,
    payload,
  };
}

export const DECEMBER_DEMO_INVOICES: DemoOcrInvoiceOption[] = [
  // 1. 偉達行貿易有限公司 (#88241 · 2026-12-03 · 5 lines · HK$901)
  buildInvoiceOption({
    id: "dec-88241",
    invoiceNo: "88241",
    receivedDate: "2026-12-03",
    supplierNameZh: "偉達行貿易有限公司",
    supplierNameEn: "WAI DA HONG TRADING LTD.",
    department: null,
    categorySummary: "清潔及廚房用品 · 科目 80110",
    lines: [
      {
        line: 1,
        supplierSku: null,
        itemNameZh: "洗潔精",
        itemNameEn: "Dishwashing Detergent",
        suggestedCategory: "消耗品",
        department: null,
        unit: "40磅",
        packSpec: "40 lb drum",
        quantity: 7,
        unitCostHkd: 54.0,
        lineCostHkd: 378.0,
        pricingStatus: "priced",
      },
      {
        line: 2,
        supplierSku: null,
        itemNameZh: "漂白水",
        itemNameEn: "Bleach",
        suggestedCategory: "消耗品",
        department: null,
        unit: "40磅",
        packSpec: "40 lb drum",
        quantity: 5,
        unitCostHkd: 54.0,
        lineCostHkd: 270.0,
        pricingStatus: "priced",
      },
      {
        line: 3,
        supplierSku: null,
        itemNameZh: "梳打",
        itemNameEn: "Baking Soda",
        suggestedCategory: "消耗品",
        department: null,
        unit: "包",
        packSpec: "1 pack",
        quantity: 2,
        unitCostHkd: 35.0,
        lineCostHkd: 70.0,
        pricingStatus: "priced",
      },
      {
        line: 4,
        supplierSku: null,
        itemNameZh: "雙一紅手套",
        itemNameEn: "Red Gloves",
        suggestedCategory: "消耗品",
        department: null,
        unit: "打裝",
        packSpec: "12 pairs / dozen",
        quantity: 2,
        unitCostHkd: 80.0,
        lineCostHkd: 160.0,
        pricingStatus: "priced",
      },
      {
        line: 5,
        supplierSku: null,
        itemNameZh: "紅邊勞工手套",
        itemNameEn: "Red-trimmed Labor Gloves",
        suggestedCategory: "消耗品",
        department: null,
        unit: "打裝",
        packSpec: "12 pairs / dozen",
        quantity: 1,
        unitCostHkd: 23.0,
        lineCostHkd: 23.0,
        pricingStatus: "priced",
      },
    ],
  }),

  // 2. 新記糧油有限公司 (#C0225736 · 2026-12-02 · 3 lines · Dim Sum · HK$821)
  buildInvoiceOption({
    id: "dec-C0225736",
    invoiceNo: "C0225736",
    receivedDate: "2026-12-02",
    supplierNameZh: "新記糧油有限公司",
    supplierNameEn: "SUN KEE STORE LIMITED",
    department: "點心 (Dim Sum)",
    categorySummary: "點心部糧油及粉麵 · 科目 50200",
    lines: [
      {
        line: 1,
        supplierSku: "3110001",
        itemNameZh: "韓國幼砂糖",
        itemNameEn: "Korean Fine Granulated Sugar",
        suggestedCategory: "點心原料",
        department: "點心 (Dim Sum)",
        unit: "包",
        packSpec: "30 kg / bag",
        quantity: 2,
        unitCostHkd: 268.0,
        lineCostHkd: 536.0,
        pricingStatus: "priced",
      },
      {
        line: 2,
        supplierSku: "4255019",
        itemNameZh: "億萬牌罐裝涼粉",
        itemNameEn: "Canned Grass Jelly",
        suggestedCategory: "點心原料",
        department: "點心 (Dim Sum)",
        unit: "箱",
        packSpec: "540g x 24 / box",
        quantity: 1,
        unitCostHkd: 185.0,
        lineCostHkd: 185.0,
        pricingStatus: "priced",
      },
      {
        line: 3,
        supplierSku: "1310003",
        itemNameZh: "雙筋油麵",
        itemNameEn: "Double-tendon Oil Noodles",
        suggestedCategory: "點心原料",
        department: "點心 (Dim Sum)",
        unit: "斤",
        packSpec: "1 catty",
        quantity: 5,
        unitCostHkd: 20.0,
        lineCostHkd: 100.0,
        pricingStatus: "priced",
      },
    ],
  }),

  // 3. 錦興粉麵廠 (#2612000044 · 2026-12-01 · 2 lines · HK$57.20)
  buildInvoiceOption({
    id: "dec-2612000044",
    invoiceNo: "2612000044",
    receivedDate: "2026-12-01",
    supplierNameZh: "錦興粉麵廠",
    supplierNameEn: "KAM HING NOODLE FACTORY",
    department: null,
    categorySummary: "新鮮粉麵及雲吞皮 · 科目 50020",
    lines: [
      {
        line: 1,
        supplierSku: "AHF1-1",
        itemNameZh: "炒河粉",
        itemNameEn: "Stir-fry Flat Rice Noodles",
        suggestedCategory: "糧油雜貨",
        department: null,
        unit: "斤",
        packSpec: "1 catty",
        quantity: 5,
        unitCostHkd: 6.6,
        lineCostHkd: 33.0,
        pricingStatus: "priced",
      },
      {
        line: 2,
        supplierSku: "DLP1-1",
        itemNameZh: "錦鹵皮(方)",
        itemNameEn: "Square Wonton Skins",
        suggestedCategory: "糧油雜貨",
        department: null,
        unit: "包",
        packSpec: "1 catty / pack",
        quantity: 1,
        unitCostHkd: 24.2,
        lineCostHkd: 24.2,
        pricingStatus: "priced",
      },
    ],
  }),

  // 4. 香港坤泰雞鴨 (#286263 · 2026-12-02 · 1 line · unpriced_monthly)
  buildInvoiceOption({
    id: "dec-286263",
    invoiceNo: "286263",
    receivedDate: "2026-12-02",
    supplierNameZh: "香港坤泰雞鴨",
    supplierNameEn: "HONG KONG KWAN TAI POULTRY",
    department: null,
    categorySummary: "家禽肉類 · 科目 50000",
    lines: [
      {
        line: 1,
        supplierSku: null,
        itemNameZh: "鮮雞",
        itemNameEn: "Fresh Chicken",
        suggestedCategory: "肉類禽畜",
        department: null,
        unit: "隻",
        packSpec: "13 catties total (4 birds)",
        quantity: 4,
        unitCostHkd: null,
        lineCostHkd: null,
        pricingStatus: "unpriced_monthly",
      },
    ],
    warnings: [
      "本單屬於月結送貨單（月結待填價），可先以 HK$0 確認入庫登記數量（4 隻 · 共 13 斤），月結後再於「庫存總表」補填單價。",
    ],
  }),

  // 5. 多寶鮮魚 (#07424 · 2026-12-01 · 3 lines · stated HK$860 vs computed HK$856)
  buildInvoiceOption({
    id: "dec-07424",
    invoiceNo: "07424",
    receivedDate: "2026-12-01",
    supplierNameZh: "多寶鮮魚",
    supplierNameEn: "To Po Fresh Fish",
    department: null,
    categorySummary: "新鮮海產 · 科目 50022",
    lines: [
      {
        line: 1,
        supplierSku: null,
        itemNameZh: "鯇 / 斑",
        itemNameEn: "Grass Carp / Grouper",
        suggestedCategory: "海鮮",
        department: null,
        unit: "斤",
        packSpec: "1 catty",
        quantity: 5,
        unitCostHkd: 46.0,
        lineCostHkd: 230.0,
        pricingStatus: "priced",
      },
      {
        line: 2,
        supplierSku: null,
        itemNameZh: "烏頭",
        itemNameEn: "Grey Mullet",
        suggestedCategory: "海鮮",
        department: null,
        unit: "斤",
        packSpec: "1 catty",
        quantity: 6,
        unitCostHkd: 46.0,
        lineCostHkd: 280.0,
        pricingStatus: "priced",
      },
      {
        line: 3,
        supplierSku: null,
        itemNameZh: "白立 / 白鱲",
        itemNameEn: "White Seabream",
        suggestedCategory: "海鮮",
        department: null,
        unit: "斤",
        packSpec: "1 catty",
        quantity: 7,
        unitCostHkd: 50.0,
        lineCostHkd: 350.0,
        pricingStatus: "priced",
      },
    ],
    warnings: [
      "第2行「烏頭」單據原列小計 HK$280，與 6 斤 × HK$46 = HK$276 相差 HK$4，請覆核手寫送貨單金額。",
    ],
  }),
];

const UNIT_SET = new Set<string>(UNITS);

/**
 * Maps an invoice unit string safely to a canonical catalog Unit.
 */
export function resolveUnitForNewSku(
  rawUnit: string | null | undefined,
  category: Category
): Unit {
  const trimmed = (rawUnit ?? "").trim();
  if (trimmed === "両") return "兩";
  if (UNIT_SET.has(trimmed)) return trimmed as Unit;
  return CATEGORY_META[category].defaultUnit;
}

/**
 * Clones an OCR review payload and deterministically matches lines against
 * current live catalog SKUs by supplierSku (itemCode) or exact item name so
 * previously created SKUs auto-bind without prompting duplicates.
 */
export function matchOcrLinesToLiveSkus(
  payload: OcrReviewPayload,
  skus: Sku[]
): OcrReviewPayload {
  const byCode = new Map<string, Sku>();
  const byName = new Map<string, Sku>();
  for (const sku of skus) {
    byCode.set(sku.itemCode.trim().toLowerCase(), sku);
    byName.set(sku.name.trim().toLowerCase(), sku);
  }

  const matchedLines = payload.lines.map((line) => {
    const skuFromCode = line.supplierSku
      ? byCode.get(line.supplierSku.trim().toLowerCase())
      : undefined;
    const skuFromName =
      byName.get(line.rawName.trim().toLowerCase()) ??
      byName.get(line.normalizedName.trim().toLowerCase());
    const matched = skuFromCode ?? skuFromName;

    const unitPrice = line.unitPrice;
    const prevPrice = matched && matched.unitPrice > 0 ? matched.unitPrice : null;
    const diffRatio =
      prevPrice !== null && unitPrice !== null ? priceChange(unitPrice, prevPrice) : null;
    const spike =
      prevPrice !== null && unitPrice !== null ? isPriceSpike(unitPrice, prevPrice) : false;

    return {
      ...line,
      skuId: matched ? matched.id : line.skuId,
      matchConfidence: matched ? 0.99 : line.matchConfidence,
      previousUnitPrice: prevPrice,
      priceDiffRatio: diffRatio,
      isPriceSpike: spike,
      fieldConfidence: { ...line.fieldConfidence },
    };
  });

  return {
    ...payload,
    lines: matchedLines,
    checks: { ...payload.checks },
    warnings: [...payload.warnings],
  };
}
