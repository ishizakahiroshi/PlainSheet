import { columnName } from "./columns";
import type { CellValue } from "../types/sheet";

export function headerNames(
  rows: readonly (readonly CellValue[])[],
  headerRow: boolean,
): string[] {
  if (!headerRow || rows.length === 0) {
    return [];
  }
  return rows[0]!.map((cell) => cell.replace(/\s+/g, " ").trim());
}

export function columnTitle(col: number, names: readonly string[]): string {
  const letter = columnName(col);
  const name = names[col];
  return name ? `${letter} ${name}` : letter;
}
