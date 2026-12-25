import type { SearchOptions } from "../components/SearchPanel";
import type { CellValue } from "../types/sheet";

export type SearchHit = {
  row: number;
  col: number;
};

export const SEARCH_HIT_CAP = 5000;
const MAX_QUERY_LENGTH = 2000;

export function firstHitFrom(
  hits: readonly SearchHit[],
  from: { row: number; col: number },
): number {
  const index = hits.findIndex(
    (hit) => hit.row > from.row || (hit.row === from.row && hit.col >= from.col),
  );
  return index < 0 ? 0 : index;
}

export function findSearchHits(
  rows: readonly (readonly CellValue[])[],
  query: string,
  options: SearchOptions,
  allowedRows?: ReadonlySet<number> | null,
): SearchHit[] {
  const matcher = buildMatcher(query, options);
  if (!matcher) {
    return [];
  }

  const hits: SearchHit[] = [];
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    if (allowedRows && !allowedRows.has(rowIndex)) {
      continue;
    }
    const row = rows[rowIndex]!;
    for (let colIndex = 0; colIndex < row.length; colIndex += 1) {
      matcher.lastIndex = 0;
      if (matcher.test(row[colIndex]!)) {
        hits.push({ row: rowIndex, col: colIndex });
        if (hits.length >= SEARCH_HIT_CAP) {
          return hits;
        }
      }
    }
  }
  return hits;
}

// One replaced cell: row, column and its new text.
export type ReplaceChange = [row: number, col: number, value: string];
export type ReplaceResult = { changes: ReplaceChange[]; count: number };

/**
 * Replaces every match in the cells that are not hidden. Returns the changed
 * cells and the number of matches, or null when the query is not usable.
 */
export function replaceInRows(
  rows: readonly (readonly CellValue[])[],
  query: string,
  options: SearchOptions,
  replacement: string,
  hiddenRows: readonly number[],
  hiddenColumns: readonly number[],
): ReplaceResult | null {
  const matcher = buildMatcher(query, options);
  if (!matcher) {
    return null;
  }
  const hiddenRowSet = new Set(hiddenRows);
  const hiddenColSet = new Set(hiddenColumns);
  const changes: ReplaceChange[] = [];
  let count = 0;
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    if (hiddenRowSet.has(rowIndex)) {
      continue;
    }
    const row = rows[rowIndex]!;
    for (let colIndex = 0; colIndex < row.length; colIndex += 1) {
      if (hiddenColSet.has(colIndex)) {
        continue;
      }
      let matches = 0;
      const value = row[colIndex]!.replace(matcher, () => {
        matches += 1;
        return replacement;
      });
      if (matches > 0) {
        count += matches;
        changes.push([rowIndex, colIndex, value]);
      }
    }
  }
  return { changes, count };
}

export function buildMatcher(query: string, options: SearchOptions): RegExp | null {
  if (query === "" || query.length > MAX_QUERY_LENGTH) {
    return null;
  }

  const flags = `${options.caseSensitive ? "" : "i"}g`;
  try {
    return options.regex ? new RegExp(query, flags) : new RegExp(escapeRegExp(query), flags);
  } catch {
    return null;
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
