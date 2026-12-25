import { useCallback, useMemo, useState } from "react";
import type { CellValue } from "../types/sheet";

export type FilterMap = Map<number, Set<string>>;

export type VisibleRow = {
  /** Index into the original rows array. */
  sourceIndex: number;
  values: CellValue[];
};

export type FilterOptions = {
  headerRow?: boolean;
  keptRows?: readonly number[];
};

export function rowMatchesFilters(
  values: readonly CellValue[],
  sourceIndex: number,
  filters: FilterMap,
  options?: FilterOptions,
): boolean {
  if (options?.headerRow && sourceIndex === 0) {
    return true;
  }
  for (const [col, allowed] of filters) {
    if (allowed.size === 0) {
      return false;
    }
    const cell = values[col] ?? "";
    if (!allowed.has(cell)) {
      return false;
    }
  }
  return true;
}

export function applyFilters(
  rows: CellValue[][],
  filters: FilterMap,
  options?: FilterOptions,
): VisibleRow[] {
  if (filters.size === 0) {
    return rows.map((values, sourceIndex) => ({ sourceIndex, values }));
  }

  const kept = options?.keptRows?.length ? new Set(options.keptRows) : null;
  return rows
    .map((values, sourceIndex) => ({ sourceIndex, values }))
    .filter(
      ({ sourceIndex, values }) =>
        rowMatchesFilters(values, sourceIndex, filters, options) ||
        (kept?.has(sourceIndex) ?? false),
    );
}

export function uniqueColumnValues(
  rows: CellValue[][],
  colIndex: number,
  options?: FilterOptions,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const startIndex = options?.headerRow && rows.length > 1 ? 1 : 0;
  for (let rowIndex = startIndex; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex]!;
    const value = row[colIndex] ?? "";
    if (seen.has(value)) {
      continue;
    }
    seen.add(value);
    result.push(value);
  }
  return result;
}

export function useFilter(options?: FilterOptions) {
  const [filters, setFilters] = useState<FilterMap>(() => new Map());
  const headerRow = options?.headerRow ?? false;
  const keptRows = options?.keptRows;

  const setColumnFilter = useCallback((colIndex: number, allowed: Set<string> | null) => {
    setFilters((current) => {
      const next = new Map(current);
      if (allowed === null) {
        next.delete(colIndex);
      } else {
        next.set(colIndex, new Set(allowed));
      }
      return next;
    });
  }, []);

  const clearAll = useCallback(() => {
    setFilters(new Map());
  }, []);

  const restore = useCallback(
    (entries: [number, string[]][]) =>
      setFilters(new Map(entries.map(([c, values]) => [c, new Set(values)]))),
    [],
  );

  const hasFilters = filters.size > 0;

  const matchesFilters = useCallback(
    (values: readonly CellValue[], sourceIndex: number) =>
      rowMatchesFilters(values, sourceIndex, filters, { headerRow }),
    [filters, headerRow],
  );

  const getVisibleRows = useCallback(
    (rows: CellValue[][]) => applyFilters(rows, filters, { headerRow, keptRows }),
    [filters, headerRow, keptRows],
  );

  return useMemo(
    () => ({
      filters,
      hasFilters,
      setColumnFilter,
      clearAll,
      restore,
      getVisibleRows,
      matchesFilters,
    }),
    [filters, hasFilters, setColumnFilter, clearAll, getVisibleRows, matchesFilters, restore],
  );
}
