import { isLowStock, stockValue } from "./calc.ts";
import type { AccountId, Category, Sku } from "./schemas.ts";

export type InventoryStatusFilter = "all" | "unpriced" | "in_stock" | "low_stock";
export type InventorySortField =
  | "itemCode"
  | "name"
  | "category"
  | "theoreticalQty"
  | "unitPrice"
  | "totalValue";
export type SortDirection = "asc" | "desc";

export interface InventoryFilterOptions {
  search: string;
  accountId: "all" | AccountId;
  category: "all" | Category;
  status: InventoryStatusFilter;
  sortField: InventorySortField;
  sortDir: SortDirection;
}

export function filterAndSortSkus(
  skus: Sku[],
  opts: InventoryFilterOptions
): Sku[] {
  const q = opts.search.trim().toLowerCase();

  const filtered = skus.filter((sku) => {
    if (opts.accountId !== "all" && sku.accountId !== opts.accountId) {
      return false;
    }
    if (opts.category !== "all" && sku.category !== opts.category) {
      return false;
    }
    if (opts.status === "unpriced" && sku.unitPrice > 0) {
      return false;
    }
    if (opts.status === "in_stock" && sku.theoreticalQty <= 0) {
      return false;
    }
    if (opts.status === "low_stock" && !isLowStock(sku)) {
      return false;
    }
    if (q) {
      const haystack = [
        sku.itemCode,
        sku.name,
        sku.category,
        sku.typeNameEn,
        sku.summaryType,
        sku.accountId,
        sku.accountDescription,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const dir = opts.sortDir === "asc" ? 1 : -1;
  return [...filtered].sort((a, b) => {
    switch (opts.sortField) {
      case "itemCode":
        return a.itemCode.localeCompare(b.itemCode, "zh-HK", { numeric: true }) * dir;
      case "name":
        return a.name.localeCompare(b.name, "zh-HK") * dir;
      case "category":
        return (
          a.category.localeCompare(b.category, "zh-HK") * dir ||
          a.itemCode.localeCompare(b.itemCode, "zh-HK", { numeric: true })
        );
      case "theoreticalQty":
        return (a.theoreticalQty - b.theoreticalQty) * dir;
      case "unitPrice":
        return (a.unitPrice - b.unitPrice) * dir;
      case "totalValue":
        return (stockValue(a) - stockValue(b)) * dir;
    }
  });
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * Escapes a single CSV cell per RFC-4180 and neutralizes spreadsheet formula injection.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const raw = String(value);
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

const CSV_HEADERS = [
  "Item ID",
  "種類名稱",
  "Type Name",
  "Summary Type種類",
  "Account ID",
  "Account Description",
  "Item Description",
  "Unit",
  "Qty on Hand",
  "Unit Price",
  "Total Amount",
] as const;

/**
 * Serializes SKUs to UTF-8 BOM CSV aligned with Farm House Restaurant's accounting columns.
 */
export function serializeSkusToCsv(skus: Sku[]): string {
  const headerLine = CSV_HEADERS.map(escapeCsvCell).join(",");
  const rows = skus.map((sku) =>
    [
      sku.itemCode,
      sku.category,
      sku.typeNameEn,
      sku.summaryType,
      sku.accountId,
      sku.accountDescription,
      sku.name,
      sku.unit,
      sku.theoreticalQty,
      sku.unitPrice,
      stockValue(sku),
    ]
      .map(escapeCsvCell)
      .join(",")
  );
  return `\uFEFF${[headerLine, ...rows].join("\r\n")}\r\n`;
}
