import { CATEGORY_META } from "../schemas.ts";
import type {
  Category,
  Intake,
  MonthlyUsagePoint,
  Sku,
  SoakBatch,
  StockCount,
  Unit,
} from "../schemas.ts";

/**
 * Farm House Restaurant (農圃飯店) real stock catalog imported from
 * Stock_list_for_AI_Company.csv — 59 active items across 11 stock types and 3 GL accounts.
 * All quantities and unit prices start cleanly at 0 ready for real entry.
 */
interface RawCatalogEntry {
  id: string;
  itemCode: string;
  category: Category;
  name: string;
  unit: Unit;
  yieldStd?: number;
  headCount?: number;
}

const RAW_REAL_CATALOG: RawCatalogEntry[] = [
  // 1. 燕窩 (Edible bird's nest · EBN · 50021) — 2 items
  {
    id: "sku-001",
    itemCode: "003-YW-WHITE",
    category: "燕窩",
    name: "GUAN YAN 官燕",
    unit: "兩",
    yieldStd: 6.0,
  },
  {
    id: "sku-002",
    itemCode: "005-YW-CAO",
    category: "燕窩",
    name: "Cao Yan-草燕",
    unit: "兩",
    yieldStd: 6.0,
  },

  // 2. 鮑魚 (Abalone · ABL · 50021) — 8 items
  {
    id: "sku-003",
    itemCode: "011-1-RBB-18TOUWANG",
    category: "鮑魚",
    name: "18 TOU WANG BAO 18頭網鮑(只)",
    unit: "隻",
    yieldStd: 2.2,
    headCount: 18,
  },
  {
    id: "sku-004",
    itemCode: "015-3-22-24TOU-南非",
    category: "鮑魚",
    name: "28頭南非吉品(斤)",
    unit: "斤",
    yieldStd: 2.2,
    headCount: 28,
  },
  {
    id: "sku-005",
    itemCode: "015-3-24TOU-南非",
    category: "鮑魚",
    name: "24頭南非吉品(斤)",
    unit: "斤",
    yieldStd: 2.2,
    headCount: 24,
  },
  {
    id: "sku-006",
    itemCode: "016-1-GTB-10TOU-YIGA",
    category: "鮑魚",
    name: "皇帝牌清湯鮑(罐)30頭",
    unit: "罐",
    yieldStd: 1.0,
    headCount: 30,
  },
  {
    id: "sku-007",
    itemCode: "016-3-GTB-4-5TOU",
    category: "鮑魚",
    name: "4-5頭鮑魚罐頭(罐)-盆菜用",
    unit: "罐",
    yieldStd: 1.0,
    headCount: 4,
  },
  {
    id: "sku-008",
    itemCode: "019-GTB-NONGPU",
    category: "鮑魚",
    name: "農圃罐皇冠鮑- 8 頭",
    unit: "罐",
    yieldStd: 1.0,
    headCount: 8,
  },
  {
    id: "sku-009",
    itemCode: "024-1 -KIT-4 TOU",
    category: "鮑魚",
    name: "十頭南非餐用-只-廚",
    unit: "隻",
    yieldStd: 2.2,
    headCount: 10,
  },
  {
    id: "sku-010",
    itemCode: "026-KIT-BY-22TOU",
    category: "鮑魚",
    name: "22頭-日本吉品鮑(只)",
    unit: "隻",
    yieldStd: 2.2,
    headCount: 22,
  },

  // 3. 魚翅 (Shark Fin · SF · 50021) — 4 items
  {
    id: "sku-011",
    itemCode: "032-KIT-HAUHUCHI-WET",
    category: "魚翅",
    name: "Hai Hu Chi-(Shi)海虎翅",
    unit: "斤",
    yieldStd: 3.5,
  },
  {
    id: "sku-012",
    itemCode: "033-QPC-TIANHUA",
    category: "魚翅",
    name: "Qing Pian Chi-青片翅",
    unit: "斤",
    yieldStd: 3.5,
  },
  {
    id: "sku-013",
    itemCode: "036-KIT-YADONG-WET",
    category: "魚翅",
    name: "Ya Dong-(Shi)牙棟",
    unit: "斤",
    yieldStd: 3.5,
  },
  {
    id: "sku-014",
    itemCode: "037-1- Chi",
    category: "魚翅",
    name: "Hai Hu Chi-(Shi)海虎翅(只)-飾",
    unit: "隻",
    yieldStd: 3.5,
  },

  // 4. 花膠 (Dried fish maw · DFM · 50021) — 4 items
  {
    id: "sku-015",
    itemCode: "038-1-HJ-2TOU",
    category: "花膠",
    name: "2 Tou Hua Diao 2頭花膠(只)",
    unit: "隻",
    yieldStd: 3.5,
    headCount: 2,
  },
  {
    id: "sku-016",
    itemCode: "038-9-花膠(斤)",
    category: "花膠",
    name: "6-7頭NZ花膠(斤)",
    unit: "斤",
    yieldStd: 3.5,
    headCount: 6,
  },
  {
    id: "sku-017",
    itemCode: "039-4-KIT-HJ-6TOU",
    category: "花膠",
    name: "厚花膠(斤)廚",
    unit: "斤",
    yieldStd: 3.5,
    headCount: 6,
  },
  {
    id: "sku-018",
    itemCode: "040-2-HUAJIAO",
    category: "花膠",
    name: "鱈魚膠 (1斤)",
    unit: "斤",
    yieldStd: 4.0,
  },

  // 5. 海參 (Dried sea cucumber · DSC · 50021) — 4 items
  {
    id: "sku-019",
    itemCode: "042-1-GUANZHONGLIA",
    category: "海參",
    name: "中東遼參(干)",
    unit: "斤",
    yieldStd: 5.5,
  },
  {
    id: "sku-020",
    itemCode: "042-2-GUANZHONGLIA",
    category: "海參",
    name: "120-130支關東遼參(干)-飾櫃",
    unit: "斤",
    yieldStd: 5.5,
  },
  {
    id: "sku-021",
    itemCode: "042-OUT-GUANZHONGLIA",
    category: "海參",
    name: "關東遼參73-75-1盒,斤600克",
    unit: "盒",
    yieldStd: 5.5,
  },
  {
    id: "sku-022",
    itemCode: "047-3-KIT-遼參",
    category: "海參",
    name: "關東遼參(濕) -條",
    unit: "條",
    yieldStd: 1.0,
  },

  // 6. 石斛 (Shi Hu · SH · 50021) — 1 item
  {
    id: "sku-023",
    itemCode: "051-OUT-SHIHU",
    category: "石斛",
    name: "Shi Hu石斛(斤)",
    unit: "斤",
    yieldStd: 1.0,
  },

  // 7. 海味 (Dry sea food · DSF · 50021) — 7 items
  {
    id: "sku-024",
    itemCode: "052-OUT-DAYUANBEI",
    category: "海味",
    name: "Da Yuan Bei大元貝(斤)",
    unit: "斤",
    yieldStd: 1.5,
  },
  {
    id: "sku-025",
    itemCode: "053-OUT-DAHUAGU",
    category: "海味",
    name: "Da Hua Gu大花菇(斤)",
    unit: "斤",
    yieldStd: 2.5,
  },
  {
    id: "sku-026",
    itemCode: "054-OUT-XIEFEN",
    category: "海味",
    name: "Xie Fen蟹 粉(樽)",
    unit: "樽",
    yieldStd: 1.0,
  },
  {
    id: "sku-027",
    itemCode: "055-1-OUT-SPICY",
    category: "海味",
    name: "勁辣皇",
    unit: "樽",
    yieldStd: 1.0,
  },
  {
    id: "sku-028",
    itemCode: "055-OUT-XOJIANG",
    category: "海味",
    name: "XO JiangXO 醬",
    unit: "樽",
    yieldStd: 1.0,
  },
  {
    id: "sku-029",
    itemCode: "067-蠔皇(17-18隻)",
    category: "海味",
    name: "蠔皇(17-18隻)-斤",
    unit: "斤",
    yieldStd: 1.5,
  },
  {
    id: "sku-030",
    itemCode: "068 蠔 (22-24隻)",
    category: "海味",
    name: "蠔皇(22-24隻)-斤",
    unit: "斤",
    yieldStd: 1.5,
  },

  // 8. 海鮮 (Seafood · SF · 50022) — 7 items
  {
    id: "sku-031",
    itemCode: "072-KIT-HONGGUAZI",
    category: "海鮮",
    name: "Hong Gua Zi/Jin 紅瓜子",
    unit: "斤",
    yieldStd: 1.0,
  },
  {
    id: "sku-032",
    itemCode: "075-1-KIT-DONGXI",
    category: "海鮮",
    name: "DONGXING 東 星/條",
    unit: "條",
    yieldStd: 1.0,
  },
  {
    id: "sku-033",
    itemCode: "079-KIT-QINGYI",
    category: "海鮮",
    name: "海青衣",
    unit: "斤",
    yieldStd: 1.0,
  },
  {
    id: "sku-034",
    itemCode: "080-KIT-ROUXIE",
    category: "海鮮",
    name: "Rou Xie/ Jing 肉蟹(斤)",
    unit: "斤",
    yieldStd: 1.0,
  },
  {
    id: "sku-035",
    itemCode: "083-1-KIT-LONGXIA",
    category: "海鮮",
    name: "Long Xia 龍蝦",
    unit: "斤",
    yieldStd: 1.0,
  },
  {
    id: "sku-036",
    itemCode: "083-2-KIT-XIA",
    category: "海鮮",
    name: "尿蝦",
    unit: "斤",
    yieldStd: 1.0,
  },
  {
    id: "sku-037",
    itemCode: "083-KIT-CHUNG HA",
    category: "海鮮",
    name: "Chung Ha 中蝦",
    unit: "斤",
    yieldStd: 1.0,
  },

  // 9. 茶葉 (Tea · TEA · 50050) — 8 items
  {
    id: "sku-038",
    itemCode: "093-CY-HP",
    category: "茶葉",
    name: "CY-香片",
    unit: "斤",
    yieldStd: 1.0,
  },
  {
    id: "sku-039",
    itemCode: "094-CY-DF",
    category: "茶葉",
    name: "CY-菊花",
    unit: "斤",
    yieldStd: 1.0,
  },
  {
    id: "sku-040",
    itemCode: "095-1-CY QI ZI BING",
    category: "茶葉",
    name: "QI ZI BING 七子餅(禮盒)",
    unit: "盒",
    yieldStd: 1.0,
  },
  {
    id: "sku-041",
    itemCode: "096-CY PUER",
    category: "茶葉",
    name: "PUER CHA 普洱",
    unit: "斤",
    yieldStd: 1.0,
  },
  {
    id: "sku-042",
    itemCode: "097-CY TIEGUANYIN",
    category: "茶葉",
    name: "Tieguanyin 鐵觀音",
    unit: "斤",
    yieldStd: 1.0,
  },
  {
    id: "sku-043",
    itemCode: "098-1 CY Nong Xiang",
    category: "茶葉",
    name: "濃香鐵觀音",
    unit: "斤",
    yieldStd: 1.0,
  },
  {
    id: "sku-044",
    itemCode: "099-CY Shou Mei",
    category: "茶葉",
    name: "Shou Mei 壽眉",
    unit: "斤",
    yieldStd: 1.0,
  },
  {
    id: "sku-045",
    itemCode: "100-CY LONG JING",
    category: "茶葉",
    name: "Long Jing 龍井",
    unit: "斤",
    yieldStd: 1.0,
  },

  // 10. 酒類 (Wine · WIN · 50050) — 10 items
  {
    id: "sku-046",
    itemCode: "121-1-WINE-Hennessy",
    category: "酒類",
    name: "Hennessy X O (細)",
    unit: "樽",
    yieldStd: 1.0,
  },
  {
    id: "sku-047",
    itemCode: "122-WINE-GORDENBLUE-",
    category: "酒類",
    name: "BLUE LABEL",
    unit: "樽",
    yieldStd: 1.0,
  },
  {
    id: "sku-048",
    itemCode: "123-WINE-GORDENBLUE",
    category: "酒類",
    name: "Martell Gorden Blue(細)",
    unit: "樽",
    yieldStd: 1.0,
  },
  {
    id: "sku-049",
    itemCode: "125-WINE-BLACKLABEL",
    category: "酒類",
    name: "Black Label",
    unit: "樽",
    yieldStd: 1.0,
  },
  {
    id: "sku-050",
    itemCode: "126-WINE-CHIVAS21YR",
    category: "酒類",
    name: "Chivas Regal(21)",
    unit: "樽",
    yieldStd: 1.0,
  },
  {
    id: "sku-051",
    itemCode: "127-WINE-XO",
    category: "酒類",
    name: "REMY MARTIN LOUIS XIII",
    unit: "樽",
    yieldStd: 1.0,
  },
  {
    id: "sku-052",
    itemCode: "132-WINE-MAOTAI",
    category: "酒類",
    name: "貴州茅台/芧台-飛天牌500ML",
    unit: "樽",
    yieldStd: 1.0,
  },
  {
    id: "sku-053",
    itemCode: "137-WINE-BU JIU",
    category: "酒類",
    name: "Bu Jiu 補酒",
    unit: "樽",
    yieldStd: 1.0,
  },
  {
    id: "sku-054",
    itemCode: "140-WINE-GZ",
    category: "酒類",
    name: "貴州芧台鴨溪窖-500ML",
    unit: "樽",
    yieldStd: 1.0,
  },
  {
    id: "sku-055",
    itemCode: "145-清酒",
    category: "酒類",
    name: "清酒-久保田",
    unit: "樽",
    yieldStd: 1.0,
  },

  // 11. 臘味 (Cured meat · CM · 50021) — 4 items
  {
    id: "sku-056",
    itemCode: "151",
    category: "臘味",
    name: "Xian Chang 鮮腸(500克)",
    unit: "包",
    yieldStd: 1.0,
  },
  {
    id: "sku-057",
    itemCode: "151-LW-LC",
    category: "臘味",
    name: "La Chang 腊腸(500克)",
    unit: "包",
    yieldStd: 1.0,
  },
  {
    id: "sku-058",
    itemCode: "153-LW-YYC",
    category: "臘味",
    name: "Yuan Yang Chang 鴛鴦腸(500克)",
    unit: "包",
    yieldStd: 1.0,
  },
  {
    id: "sku-059",
    itemCode: "154-LW- 臘肉",
    category: "臘味",
    name: "臘肉",
    unit: "斤",
    yieldStd: 1.0,
  },
];

export const SEED_SKUS: Sku[] = RAW_REAL_CATALOG.map((entry) => {
  const meta = CATEGORY_META[entry.category];
  return {
    id: entry.id,
    itemCode: entry.itemCode,
    name: entry.name,
    category: entry.category,
    typeNameEn: meta.typeNameEn,
    summaryType: meta.summaryType,
    accountId: meta.accountId,
    accountDescription: meta.accountDescription,
    unit: entry.unit,
    unitPrice: 0,
    theoreticalQty: 0,
    minQty: 0,
    yieldStd: entry.yieldStd ?? meta.defaultYieldStd,
    ...(entry.headCount !== undefined ? { headCount: entry.headCount } : {}),
  };
});

/** Clean zero-baseline operational ledgers ready for real entries */
export const SEED_SOAKS: SoakBatch[] = [];

export const SEED_COUNTS: StockCount[] = [];

export const SEED_INTAKES: Intake[] = [];

export const SEED_MONTHLY_USAGE: MonthlyUsagePoint[] = [];

export const DEMO_SUPPLIERS: string[] = [
  "偉達行貿易有限公司",
  "新記糧油有限公司",
  "錦興粉麵廠",
  "香港坤泰雞鴨",
  "多寶鮮魚",
  "店內廚房內部調撥",
];
