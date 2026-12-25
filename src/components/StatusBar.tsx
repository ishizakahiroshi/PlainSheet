import { useMemo } from "react";
import { t } from "../lib/i18n";
import { normalizeRange } from "../lib/clipboard";
import { columnTitle } from "../lib/headerNames";
import type { CellValue, Range, Selection, SheetMeta } from "../types/sheet";

const EMPTY_NAMES: readonly string[] = [];

type StatusBarProps = {
  rows: CellValue[][];
  columnCount: number;
  selection: Selection;
  range: Range;
  selectedRowIndexes?: readonly number[];
  selectedColumnIndexes?: readonly number[];
  visibleRowCount?: number;
  filteredColumns?: readonly number[];
  columnNames?: readonly string[];
  onClearFilters?: () => void;
  keptRowCount?: number;
  onRefilter?: () => void;
  meta: SheetMeta;
  zoom?: number;
  // Rows and columns shown on screen. A selection spans hidden and filtered-out
  // rows between its ends; the totals count only what the user can see.
  isRowVisible?: (row: number) => boolean;
  isColumnVisible?: (col: number) => boolean;
};

export type VisibilityFilter = {
  isRowVisible?: (row: number) => boolean;
  isColumnVisible?: (col: number) => boolean;
};

export type SelectionStats = {
  count: number;
  numericCount: number;
  total: string | null;
  average: string | null;
  max: string | null;
  min: string | null;
};

export function StatusBar({
  rows,
  columnCount,
  selection,
  range,
  selectedRowIndexes,
  selectedColumnIndexes,
  visibleRowCount,
  filteredColumns,
  columnNames = EMPTY_NAMES,
  onClearFilters,
  keptRowCount,
  onRefilter,
  meta,
  zoom,
  isRowVisible,
  isColumnVisible,
}: StatusBarProps) {
  const selectedRowSummary = useMemo(
    () => summarizeAxisSelection(selectedRowIndexes),
    [selectedRowIndexes],
  );
  const selectedColumnSummary = useMemo(
    () => summarizeAxisSelection(selectedColumnIndexes),
    [selectedColumnIndexes],
  );

  let selectedRange: Exclude<Range, null>;
  let visibility: VisibilityFilter;
  let selectedRows: number;
  let selectedCols: number;

  if (selectedRowSummary) {
    selectedRange = {
      startRow: selectedRowSummary.min,
      startCol: 0,
      endRow: selectedRowSummary.max,
      endCol: Math.max(0, columnCount - 1),
    };
    visibility = {
      isRowVisible: (row) => (!isRowVisible || isRowVisible(row)) && selectedRowSummary.set.has(row),
      isColumnVisible,
    };
    selectedRows = countVisibleInSet(selectedRowSummary.set, isRowVisible);
    selectedCols = countVisible(0, columnCount - 1, isColumnVisible);
  } else if (selectedColumnSummary) {
    selectedRange = {
      startRow: 0,
      startCol: selectedColumnSummary.min,
      endRow: Math.max(0, rows.length - 1),
      endCol: selectedColumnSummary.max,
    };
    visibility = {
      isRowVisible,
      isColumnVisible: (col) =>
        (!isColumnVisible || isColumnVisible(col)) && selectedColumnSummary.set.has(col),
    };
    selectedRows = countVisible(0, rows.length - 1, isRowVisible);
    selectedCols = countVisibleInSet(selectedColumnSummary.set, isColumnVisible);
  } else {
    selectedRange =
      range ??
      ({
        startRow: selection.row,
        startCol: selection.col,
        endRow: selection.row,
        endCol: selection.col,
      } as const);
    const normalized = normalizeRange(selectedRange);
    visibility = { isRowVisible, isColumnVisible };
    // Rows past the data are always shown; count them without visiting each.
    const lastDataRow = Math.min(normalized.endRow, rows.length - 1);
    selectedRows =
      countVisible(normalized.startRow, lastDataRow, isRowVisible) +
      Math.max(0, normalized.endRow - Math.max(normalized.startRow, rows.length) + 1);
    selectedCols = countVisible(normalized.startCol, normalized.endCol, isColumnVisible);
  }
  const stats = calculateSelectionStats(rows, selectedRange, visibility);
  const zoomPercent = zoom !== undefined ? Math.round(zoom * 100) : null;
  const formatBadge =
    meta.format === "json" || meta.format === "yaml" || meta.format === "markdown"
      ? meta.format.toUpperCase()
      : t("csvLabel", { delimiter: meta.delimiter === "\t" ? "TSV" : meta.delimiter });
  const filteredLabel = filteredColumns?.length
    ? t("filteredColumns", {
        columns: filteredColumns.map((col) => columnTitle(col, columnNames)).join(", "),
      })
    : null;

  return (
    <footer className="statusBar">
      <span>
        {visibleRowCount === undefined
          ? t("rowsCols", { rows: rows.length, cols: columnCount })
          : t("visibleRows", { visible: visibleRowCount, total: rows.length, cols: columnCount })}
      </span>
      {filteredLabel ? (
        <button
          className="statusBar__filter"
          type="button"
          aria-label={`${t("filterAll")} (${filteredLabel})`}
          title={t("filterAll")}
          onClick={onClearFilters}
        >
          {filteredLabel} ×
        </button>
      ) : null}
      {keptRowCount && keptRowCount > 0 ? (
        <button
          className="statusBar__filter"
          type="button"
          title={t("refilter")}
          onClick={onRefilter}
        >
          {`${t("keptRows", { count: keptRowCount })} / ${t("refilter")}`}
        </button>
      ) : null}
      <span>{t("selectedRange", { rows: selectedRows, cols: selectedCols })}</span>
      <span>{meta.encoding.toUpperCase()}</span>
      <span>{meta.newline}</span>
      <span>{formatBadge}</span>
      <span>{meta.dirty ? t("unsaved") : t("saved")}</span>
      {zoomPercent !== null ? <span>{t("zoomLabel", { percent: zoomPercent })}</span> : null}
      <span className="statusBar__stats">{formatStats(stats)}</span>
    </footer>
  );
}

function countVisible(start: number, end: number, isVisible?: (index: number) => boolean): number {
  if (!isVisible) {
    return Math.max(0, end - start + 1);
  }
  let count = 0;
  for (let index = start; index <= end; index += 1) {
    if (isVisible(index)) {
      count += 1;
    }
  }
  return count;
}

type AxisSelectionSummary = {
  set: Set<number>;
  min: number;
  max: number;
};

function summarizeAxisSelection(indexes?: readonly number[]): AxisSelectionSummary | null {
  if (!indexes || indexes.length === 0) {
    return null;
  }
  const set = new Set<number>();
  let min = Infinity;
  let max = -Infinity;
  for (const index of indexes) {
    set.add(index);
    if (index < min) min = index;
    if (index > max) max = index;
  }
  return { set, min, max };
}

function countVisibleInSet(
  indexes: ReadonlySet<number>,
  isVisible?: (index: number) => boolean,
): number {
  if (!isVisible) {
    return indexes.size;
  }
  let count = 0;
  for (const index of indexes) {
    if (isVisible(index)) {
      count += 1;
    }
  }
  return count;
}

export function calculateSelectionStats(
  rows: CellValue[][],
  range: Exclude<Range, null>,
  { isRowVisible, isColumnVisible }: VisibilityFilter = {},
): SelectionStats | null {
  const normalized = normalizeRange(range);
  const endRow = Math.min(normalized.endRow, rows.length - 1);
  let count = 0;
  let numericCount = 0;
  let total = 0;
  let max = -Infinity;
  let min = Infinity;

  for (let rowIndex = Math.max(0, normalized.startRow); rowIndex <= endRow; rowIndex += 1) {
    const row = rows[rowIndex];
    if (!row || (isRowVisible && !isRowVisible(rowIndex))) {
      continue;
    }
    const endCol = Math.min(normalized.endCol, row.length - 1);
    for (let colIndex = Math.max(0, normalized.startCol); colIndex <= endCol; colIndex += 1) {
      if (isColumnVisible && !isColumnVisible(colIndex)) {
        continue;
      }
      const value = row[colIndex] ?? "";
      const trimmed = value.trim();
      if (trimmed === "") {
        continue;
      }
      count += 1;
      const parsed = Number(trimmed.replace(/,/g, ""));
      if (Number.isFinite(parsed)) {
        numericCount += 1;
        total += parsed;
        if (parsed > max) {
          max = parsed;
        }
        if (parsed < min) {
          min = parsed;
        }
      }
    }
  }

  if (count === 0) {
    return null;
  }

  if (numericCount === 0) {
    return {
      count,
      numericCount: 0,
      total: null,
      average: null,
      max: null,
      min: null,
    };
  }

  const average = total / numericCount;
  return {
    count,
    numericCount,
    total: formatNumber(total),
    average: formatNumber(average),
    max: formatNumber(max),
    min: formatNumber(min),
  };
}

function formatStats(stats: SelectionStats | null): string {
  if (!stats) {
    return "";
  }
  if (stats.numericCount === 0) {
    return t("statsCountOnly", { count: stats.count });
  }
  return t("statsFull", {
    total: stats.total ?? "",
    average: stats.average ?? "",
    count: stats.count,
    max: stats.max ?? "",
    min: stats.min ?? "",
  });
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}
