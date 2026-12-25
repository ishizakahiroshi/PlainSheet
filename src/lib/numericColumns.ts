import type { CellValue } from "../types/sheet";

export const NUMERIC_SCAN_ROWS = 1000;

const GROUPED_NUMBER = /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;
const LEADING_DOT_DECIMAL = /^\.\d+$/;
const PLAIN_NUMBER = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;

export function isNumberText(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === "") {
    return false;
  }
  const unsigned =
    trimmed.startsWith("+") || trimmed.startsWith("-") ? trimmed.slice(1) : trimmed;
  const core = unsigned.endsWith("%") ? unsigned.slice(0, -1) : unsigned;
  if (core === "") {
    return false;
  }
  if (GROUPED_NUMBER.test(core) || LEADING_DOT_DECIMAL.test(core)) {
    return true;
  }
  if (!PLAIN_NUMBER.test(core)) {
    return false;
  }
  // Treat 12+ digit ungrouped integers as codes/identifiers (e.g. barcodes), not quantities.
  if (!core.includes(".") && core.length >= 12) {
    return false;
  }
  return true;
}

export function numericColumns(
  rows: readonly (readonly CellValue[])[],
  columnCount: number,
  headerRow: boolean,
): ReadonlySet<number> {
  const result = new Set<number>();
  const startRow = headerRow ? 1 : 0;
  const endRow = Math.min(rows.length, startRow + NUMERIC_SCAN_ROWS);

  for (let col = 0; col < columnCount; col += 1) {
    let seenNumber = false;
    let valid = true;
    for (let row = startRow; row < endRow; row += 1) {
      const raw = rows[row]?.[col] ?? "";
      if (raw.trim() === "") {
        continue;
      }
      if (!isNumberText(raw)) {
        valid = false;
        break;
      }
      seenNumber = true;
    }
    if (valid && seenNumber) {
      result.add(col);
    }
  }

  return result;
}
