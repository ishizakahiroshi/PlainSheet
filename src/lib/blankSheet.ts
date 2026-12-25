import type { CellValue } from "../types/sheet";

export function isBlankRows(rows: readonly (readonly CellValue[])[]): boolean {
  return (
    rows.length === 0 ||
    (rows.length === 1 && (rows[0]?.length ?? 0) <= 1 && (rows[0]?.[0] ?? "") === "")
  );
}
