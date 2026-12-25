import { useMemo, useRef, useState } from "react";
import { calculateColumnWidths } from "../lib/columnWidth";
import type { CellValue, ColumnWidthMap, CutMemo, CutRow, Range, SheetMeta } from "../types/sheet";
import { DEFAULT_META, MAX_GRID_COLS, MAX_GRID_ROWS } from "../types/sheet";
import { normalizeRange } from "../lib/clipboard";
import { copyRow, giveRowId, keepRowId, knownRowId, renewRowId } from "../lib/rowIdentity";

export function useSheet() {
  const [rows, setRowsState] = useState<CellValue[][]>([]);
  const [meta, setMetaState] = useState<SheetMeta>(DEFAULT_META);
  const [colWidths, setColWidths] = useState<ColumnWidthMap>({});
  // The rows the last cut emptied. It belongs to the sheet as it is now: undo
  // and redo put back the memo recorded with the state they restore.
  const lastCut = useRef<CutMemo | null>(null);

  const columnCount = useMemo(() => getColumnCount(rows), [rows]);

  function setRows(nextRows: CellValue[][], dirty = true): void {
    setRowsState(cloneRows(nextRows));
    if (dirty) {
      setMetaState((current) => ({ ...current, dirty: true }));
    }
  }

  function setMeta(nextMeta: Partial<SheetMeta>): void {
    setMetaState((current) => ({ ...current, ...nextMeta }));
  }

  function loadData(nextRows: CellValue[][], nextMeta: Partial<SheetMeta>): void {
    const cloned = cloneRows(nextRows);
    lastCut.current = null;
    setRowsState(cloned);
    setMetaState({ ...DEFAULT_META, ...nextMeta, dirty: false });
    setColWidths(calculateColumnWidths(cloned));
  }

  function updateCell(rowIndex: number, colIndex: number, value: CellValue): void {
    if (
      rowIndex < 0 ||
      colIndex < 0 ||
      rowIndex >= MAX_GRID_ROWS ||
      colIndex >= MAX_GRID_COLS
    ) {
      return;
    }
    setRowsState((currentRows) => {
      if (rowIndex >= currentRows.length && value === "") {
        return currentRows;
      }
      const next = ensureSize(currentRows, rowIndex + 1, colIndex + 1, rowIndex);
      next[rowIndex][colIndex] = value;
      return next;
    });
    setMetaState((current) => ({ ...current, dirty: true }));
  }

  function replaceRows(nextRows: CellValue[][], dirty = true, recalcWidths = true): void {
    setRows(nextRows, dirty);
    // History restore keeps the user's manual column widths; only structural
    // edits (insert/delete/paste) re-fit them.
    if (recalcWidths) {
      setColWidths(calculateColumnWidths(nextRows));
    }
  }

  function insertRows(index: number, count = 1): void {
    const n = Math.max(1, Math.floor(count));
    const boundedIndex = Math.max(0, Math.min(index, rows.length));
    const next = cloneRows(rows);
    const blank = () => Array.from({ length: Math.max(columnCount, 1) }, () => "");
    next.splice(boundedIndex, 0, ...Array.from({ length: n }, blank));
    replaceRows(next, true, false);
  }

  function insertRow(index: number): void {
    insertRows(index, 1);
  }

  function deleteRows(indexes: number[]): void {
    const unique = [...new Set(indexes.filter((i) => i >= 0 && i < rows.length))].sort(
      (a, b) => b - a,
    );
    if (unique.length === 0) {
      return;
    }
    const next = cloneRows(rows);
    for (const index of unique) {
      next.splice(index, 1);
    }
    // Never collapse to [] — that switches the UI to EmptyState mid-edit.
    // Keep a single blank row so the grid (and undo) stay available.
    if (next.length === 0) {
      next.push(Array.from({ length: Math.max(columnCount, 1) }, () => ""));
    }
    replaceRows(next, true, false);
  }

  function deleteRow(index: number): void {
    deleteRows([index]);
  }

  function insertColumns(index: number, count = 1): void {
    const n = Math.max(1, Math.floor(count));
    const target = Math.max(0, Math.min(index, Math.max(columnCount, 1)));
    const baseRows = rows.length > 0 ? rows : [[""]];
    const next = baseRows.map((row) => {
      const copy = copyRow(row);
      while (copy.length < target) {
        copy.push("");
      }
      copy.splice(target, 0, ...Array.from({ length: n }, () => ""));
      return copy;
    });
    setColWidths((current) =>
      Object.fromEntries(
        Object.entries(current).map(([key, width]) => [
          Number(key) >= target ? Number(key) + n : Number(key),
          width,
        ]),
      ),
    );
    setRows(next, true);
  }

  function insertColumn(index: number): void {
    insertColumns(index, 1);
  }

  function deleteColumns(indexes: number[]): void {
    const unique = new Set(indexes.filter((i) => i >= 0 && i < columnCount));
    if (unique.size === 0) {
      return;
    }
    const next = rows.map((row) =>
      keepRowId(
        row,
        row.filter((_, colIndex) => !unique.has(colIndex)),
      ),
    );
    // Drop widths for deleted columns and shift remaining ones so resize history
    // does not stick to the wrong column after a multi-delete.
    setColWidths((current) => {
      const remapped: ColumnWidthMap = {};
      let dest = 0;
      const maxCol = Object.keys(current).reduce(
        (max, key) => Math.max(max, Number(key)),
        Math.max(columnCount - 1, 0),
      );
      for (let src = 0; src <= maxCol; src += 1) {
        if (unique.has(src)) {
          continue;
        }
        if (current[src] !== undefined) {
          remapped[dest] = current[src]!;
        }
        dest += 1;
      }
      return remapped;
    });
    setRows(
      next.map((row) => (row.length ? row : keepRowId(row, [""]))),
      true,
    );
  }

  function deleteColumn(index: number): void {
    deleteColumns([index]);
  }

  // A restored state (undo, redo, another tab) gets the cut memo recorded with
  // it, or none: a cut that was undone must not turn a later paste into a move.
  function restoreState(
    nextRows: CellValue[][],
    nextMeta: SheetMeta,
    nextColWidths: ColumnWidthMap,
    cut: CutMemo | null = null,
  ): void {
    lastCut.current = cut && cut.length > 0 ? cut : null;
    setRowsState(cloneRows(nextRows));
    setMetaState({ ...nextMeta });
    setColWidths({ ...nextColWidths });
  }

  function clearRange(range: Range): void {
    if (range === null) {
      return;
    }
    const normalized = normalizeRange(range);
    // Only touch cells that already exist in the data model. Expanding into the
    // virtual buffer just to write "" would dirty the sheet and push a no-op
    // undo entry for an empty clear.
    let changed = false;
    const next = cloneRows(rows);
    for (let rowIndex = normalized.startRow; rowIndex <= normalized.endRow; rowIndex += 1) {
      if (rowIndex >= next.length) {
        continue;
      }
      for (let colIndex = normalized.startCol; colIndex <= normalized.endCol; colIndex += 1) {
        if (colIndex >= next[rowIndex].length) {
          continue;
        }
        if (next[rowIndex][colIndex] !== "") {
          next[rowIndex][colIndex] = "";
          changed = true;
        }
      }
    }
    if (!changed) {
      return;
    }
    replaceRows(next, true, false);
  }

  function pasteGrid(
    startRow: number,
    startCol: number,
    grid: CellValue[][],
    targetRows?: readonly number[],
  ): Exclude<Range, null> {
    const rowCount = Math.max(grid.length, 1);
    // reduce instead of Math.max(...spread): a huge pasted grid would exceed
    // the engine's call-argument limit and throw mid-paste.
    const colCount = grid.reduce((max, row) => Math.max(max, row.length), 1);
    if (targetRows && targetRows.length > 0) {
      const next = cloneRows(rows);
      const maxRow = targetRows.reduce((max, index) => Math.max(max, index), 0);
      while (next.length <= maxRow) {
        next.push([]);
      }
      for (let rowOffset = 0; rowOffset < grid.length; rowOffset += 1) {
        const destRow = targetRows[rowOffset];
        if (destRow === undefined) continue;
        const line = next[destRow]!;
        const neededCols = startCol + grid[rowOffset]!.length;
        while (line.length < neededCols) {
          line.push("");
        }
        for (let colOffset = 0; colOffset < grid[rowOffset]!.length; colOffset += 1) {
          line[startCol + colOffset] = grid[rowOffset]![colOffset]!;
        }
      }
      carryCutRows(next, (index) => targetRows[index], grid);
      replaceRows(next, true, false);
      return {
        startRow: targetRows[0]!,
        startCol,
        endRow: targetRows[targetRows.length - 1]!,
        endCol: startCol + colCount - 1,
      };
    }
    const next = ensureSize(rows, startRow + rowCount, startCol + colCount, startRow);
    for (let rowOffset = 0; rowOffset < grid.length; rowOffset += 1) {
      for (let colOffset = 0; colOffset < grid[rowOffset].length; colOffset += 1) {
        next[startRow + rowOffset][startCol + colOffset] = grid[rowOffset][colOffset];
      }
    }
    carryCutRows(next, (index) => startRow + index, grid);
    replaceRows(next, true, false);
    return {
      startRow,
      startCol,
      endRow: startRow + rowCount - 1,
      endCol: startCol + colCount - 1,
    };
  }

  function clearTargets(rowIndexes: number[], columns: number[]): void {
    const next = cloneRows(rows);
    let changed = false;
    for (const r of rowIndexes)
      for (const c of columns) {
        if (next[r]?.[c] !== undefined && next[r][c] !== "") {
          next[r][c] = "";
          changed = true;
        }
      }
    if (changed) setRows(next);
  }

  // A cut is a clear that remembers the whole rows it emptied, so a paste of
  // the same cells can take each row's file record with it (see carryCutRows).
  // A row cut only in part keeps its record: it is the same line, edited.
  function cutTargets(rowIndexes: number[], columns: number[]): void {
    const cutColumns = new Set(columns);
    const cut: CutRow[] = [];
    rowIndexes.forEach((rowIndex, gridRow) => {
      const row = rows[rowIndex];
      const id = row ? knownRowId(row) : undefined;
      if (!row || id === undefined || row.every((cell) => cell === "")) return;
      if (row.some((cell, colIndex) => cell !== "" && !cutColumns.has(colIndex))) return;
      cut.push({ gridRow, id, row: [...row], cells: columns.map((c) => row[c] ?? "") });
    });
    lastCut.current = cut.length > 0 ? cut : null;
    clearTargets(rowIndexes, columns);
  }

  // When a paste puts the cut cells back as whole rows, each pasted row becomes
  // the line that was cut (it takes the identity, and so the file record), and
  // the line it was cut from becomes a new row. Nothing moves when the pasted
  // cells are not the cut cells (the clipboard was changed outside the app),
  // when the cut line shows its cells again, after the cut was undone (the
  // restored state has no memo: a paste is a copy), or after one paste has
  // moved the rows (undoing that paste brings the memo back).
  function carryCutRows(
    next: CellValue[][],
    rowAt: (gridRow: number) => number | undefined,
    grid: CellValue[][],
  ): void {
    const cut = lastCut.current;
    if (!cut) return;
    const lineOf = new Map<number, number>();
    next.forEach((row, index) => {
      const id = knownRowId(row);
      if (id !== undefined && !lineOf.has(id)) lineOf.set(id, index);
    });
    const moves: { from: number; to: number; id: number }[] = [];
    for (const entry of cut) {
      const from = lineOf.get(entry.id);
      const to = rowAt(entry.gridRow);
      const pasted = grid[entry.gridRow];
      if (from === undefined || to === undefined || !pasted || to >= next.length) continue;
      if (!sameCells(pasted, entry.cells) || !sameCells(next[to]!, entry.row)) continue;
      if (sameCells(next[from]!, entry.row)) continue;
      moves.push({ from, to, id: entry.id });
    }
    if (moves.length === 0) return;
    const pastedLines = new Set(moves.map((move) => move.to));
    for (const move of moves) {
      if (!pastedLines.has(move.from)) renewRowId(next[move.from]!);
    }
    for (const move of moves) giveRowId(next[move.to]!, move.id);
    lastCut.current = null;
  }

  function duplicateTargets(axis: "row" | "column", indexes: number[]): void {
    if (!indexes.length) return;
    const anchor = indexes[indexes.length - 1]! + 1;
    if (axis === "row") {
      const next = cloneRows(rows);
      // The copies are new lines of the sheet, not the rows they copy.
      next.splice(anchor, 0, ...indexes.map((i) => [...rows[i]!]));
      setRows(next);
    } else {
      setRows(
        rows.map((row) => {
          const next = copyRow(row);
          while (next.length < anchor) next.push("");
          next.splice(anchor, 0, ...indexes.map((i) => row[i] ?? ""));
          return next;
        }),
      );
      const widths: ColumnWidthMap = {};
      for (const [key, width] of Object.entries(colWidths))
        widths[Number(key) >= anchor ? Number(key) + indexes.length : Number(key)] = width;
      indexes.forEach((index, offset) => {
        if (colWidths[index] !== undefined) widths[anchor + offset] = colWidths[index]!;
      });
      setColWidths(widths);
    }
  }

  function moveTargets(axis: "row" | "column", indexes: number[], delta: -1 | 1): void {
    if (!indexes.length) return;
    const size = axis === "row" ? rows.length : columnCount;
    const first = indexes[0]!,
      last = indexes[indexes.length - 1]!;
    if (first + delta < 0 || last + delta >= size || indexes.some((v, i) => v !== first + i))
      return;
    const order = Array.from({ length: size }, (_, i) => i);
    const block = order.splice(first, indexes.length);
    order.splice(first + delta, 0, ...block);
    if (axis === "row") setRows(order.map((i) => copyRow(rows[i]!)));
    else {
      setRows(
        rows.map((row) =>
          keepRowId(
            row,
            order.map((i) => row[i] ?? ""),
          ),
        ),
      );
      const widths: ColumnWidthMap = { ...colWidths };
      order.forEach((old, index) => {
        delete widths[index];
        if (colWidths[old] !== undefined) widths[index] = colWidths[old]!;
      });
      setColWidths(widths);
    }
  }

  function autoFitColumns(): void {
    setColWidths(calculateColumnWidths(rows));
  }

  function autoFitColumn(colIndex: number): void {
    if (colIndex < 0) {
      return;
    }
    const fitted = calculateColumnWidths(rows);
    setColWidths((current) => ({
      ...current,
      [colIndex]: fitted[colIndex] ?? 120,
    }));
  }

  function setColumnWidth(colIndex: number, width: number): void {
    setColWidths((current) => ({
      ...current,
      [colIndex]: Math.max(48, Math.min(720, Math.round(width))),
    }));
  }

  return {
    rows,
    meta,
    colWidths,
    columnCount,
    setRows,
    setMeta,
    loadData,
    updateCell,
    replaceRows,
    insertRow,
    insertRows,
    deleteRow,
    deleteRows,
    insertColumn,
    insertColumns,
    deleteColumn,
    deleteColumns,
    clearRange,
    pasteGrid,
    autoFitColumns,
    autoFitColumn,
    setColumnWidth,
    restoreState,
    cutMemo: () => lastCut.current,
    setColWidths,
    clearTargets,
    cutTargets,
    duplicateTargets,
    moveTargets,
  };
}

// Copies keep each row's identity (see lib/rowIdentity), so a JSON / YAML save
// still knows which record of the file a row came from.
export function cloneRows(rows: readonly (readonly CellValue[])[]): CellValue[][] {
  return rows.map(copyRow);
}

export function sameRows(
  a: readonly (readonly CellValue[])[],
  b: readonly (readonly CellValue[])[],
): boolean {
  if (a === b) {
    return true;
  }
  if (a.length !== b.length) {
    return false;
  }
  return a.every((row, rowIndex) => {
    const other = b[rowIndex]!;
    return row.length === other.length && row.every((cell, colIndex) => cell === other[colIndex]);
  });
}

// The same cells, ignoring empty cells at the end of either row.
function sameCells(a: readonly CellValue[], b: readonly CellValue[]): boolean {
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    if ((a[index] ?? "") !== (b[index] ?? "")) return false;
  }
  return true;
}

export function getColumnCount(rows: readonly (readonly CellValue[])[]): number {
  return rows.reduce((max, row) => Math.max(max, row.length), 0);
}

// Grows the sheet to at least minRows rows, and widens the rows from fromRow
// on to minCols cells. Rows above fromRow keep their length: padding every row
// added a delimiter to short rows of a ragged CSV that were never edited.
export function ensureSize(
  rows: readonly (readonly CellValue[])[],
  minRows: number,
  minCols: number,
  fromRow = 0,
): CellValue[][] {
  const next = cloneRows(rows);
  while (next.length < minRows) {
    next.push([]);
  }
  for (let rowIndex = fromRow; rowIndex < minRows; rowIndex += 1) {
    const row = next[rowIndex]!;
    while (row.length < minCols) {
      row.push("");
    }
  }
  return next;
}

export function trimTrailingEmptyRows(rows: CellValue[][]): CellValue[][] {
  const next = cloneRows(rows);
  // Keep at least one row so clearing the final cell does not collapse the
  // whole sheet back to the empty state mid-edit.
  while (next.length > 1 && next[next.length - 1].every((cell) => cell === "")) {
    next.pop();
  }
  return next;
}
