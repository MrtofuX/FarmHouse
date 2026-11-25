const HK_TIMEZONE = "Asia/Hong_Kong";

/**
 * Returns YYYY-MM-DD in Hong Kong time (UTC+8), optionally shifted by `daysAgo`.
 * Ensures client forms, dashboard headers, and server ledger entries always agree
 * on Hong Kong business dates regardless of the user's device timezone.
 */
export function offsetDateIsoHK(daysAgo = 0, baseDate: Date = new Date()): string {
  const shifted = new Date(baseDate.getTime() - daysAgo * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: HK_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(shifted);

  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export function todayIsoHK(now: Date = new Date()): string {
  return offsetDateIsoHK(0, now);
}

/** Formats current Hong Kong business date as `YYYY年M月D日`. */
export function formatTodayDateHK(now: Date = new Date()): string {
  const iso = todayIsoHK(now);
  const [y, m, d] = iso.split("-").map(Number);
  return `${y}年${m}月${d}日`;
}
