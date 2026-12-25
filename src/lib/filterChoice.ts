import type { CellValue } from "../types/sheet";

export type FilterValue = {
  value: string;
  count: number;
};

export type FilterChoice = {
  checked: ReadonlySet<string>;
  term: string;
  excluded: ReadonlySet<string>;
  addToCurrent: boolean;
};

export function columnValueCounts(
  rows: CellValue[][],
  colIndex: number,
  options: { headerRow?: boolean } = {},
): FilterValue[] {
  const start = options.headerRow && rows.length > 1 ? 1 : 0;
  const counts = new Map<string, number>();
  for (let rowIndex = start; rowIndex < rows.length; rowIndex += 1) {
    const value = rows[rowIndex]?.[colIndex] ?? "";
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return Array.from(counts, ([value, count]) => ({ value, count }));
}

export function isBlankValue(value: string): boolean {
  return value.trim() === "";
}

export function matchFilterValues(
  values: readonly FilterValue[],
  term: string,
  blankLabel: string,
): FilterValue[] {
  const needle = term.trim().toLowerCase();
  if (needle === "") {
    return [...values];
  }
  return values.filter((entry) => {
    const target = entry.value === "" ? blankLabel : entry.value;
    return target.toLowerCase().includes(needle);
  });
}

export function allowedValues(
  values: readonly FilterValue[],
  matching: readonly FilterValue[],
  choice: FilterChoice,
  current: ReadonlySet<string> | null,
): Set<string> | null {
  const hasTerm = choice.term.trim() !== "";
  let allowed: Set<string>;
  if (!hasTerm) {
    allowed = new Set(choice.checked);
  } else {
    allowed = new Set<string>();
    for (const entry of matching) {
      if (!choice.excluded.has(entry.value)) {
        allowed.add(entry.value);
      }
    }
    if (choice.addToCurrent && current) {
      for (const value of current) {
        allowed.add(value);
      }
    }
  }
  if (values.every((entry) => allowed.has(entry.value))) {
    return null;
  }
  return allowed;
}

export function blankFilter(
  values: readonly FilterValue[],
  blanks: "only" | "without",
): Set<string> | null {
  const allowed = new Set<string>();
  for (const entry of values) {
    const blank = isBlankValue(entry.value);
    if ((blanks === "only" && blank) || (blanks === "without" && !blank)) {
      allowed.add(entry.value);
    }
  }
  return allowed.size === 0 ? null : allowed;
}

export function shortText(text: string, max = 12): string {
  const normalized = text.replace(/[\r\n\t]+/g, " ");
  const chars = Array.from(normalized);
  if (chars.length <= max) {
    return normalized;
  }
  return `${chars.slice(0, max).join("")}…`;
}
