import { MAX_GRID_COLS, MAX_GRID_ROWS } from "../types/sheet";

export const BLANK_ROWS = 50;
export const BLANK_COLS = 10;
export const TYPE_GAP_ROWS = 10_000;
export const TYPE_GAP_COLS = 1_000;

export type GridReach = { row: number; col: number };

export function nextReach(
  previous: GridReach,
  needed: { row: number; col: number },
  dataRows: number,
  dataCols: number,
): GridReach {
  const row =
    needed.row < dataRows
      ? -1
      : Math.min(Math.max(previous.row, needed.row), dataRows + TYPE_GAP_ROWS);
  const col =
    needed.col < dataCols
      ? -1
      : Math.min(Math.max(previous.col, needed.col), dataCols + TYPE_GAP_COLS);
  return { row, col };
}

export function gridSize(input: {
  dataRows: number;
  dataCols: number;
  viewWidth: number;
  viewHeight: number;
  rowHeight: number;
  columnWidth: number;
  reach: GridReach;
}): { rows: number; cols: number } {
  const safeRowHeight = Math.max(1, input.rowHeight);
  const safeColWidth = Math.max(1, input.columnWidth);

  const rowsForViewport =
    input.dataRows + Math.max(BLANK_ROWS, Math.ceil(input.viewHeight / safeRowHeight));
  const rowsForReach = input.reach.row >= 0 ? input.reach.row + 1 + BLANK_ROWS : 0;
  const rows = Math.min(MAX_GRID_ROWS, Math.max(rowsForViewport, rowsForReach));

  const colsForViewport =
    input.dataCols + Math.max(BLANK_COLS, Math.ceil(input.viewWidth / safeColWidth));
  const colsForReach = input.reach.col >= 0 ? input.reach.col + 1 + BLANK_COLS : 0;
  const cols = Math.min(MAX_GRID_COLS, Math.max(colsForViewport, colsForReach));

  return { rows, cols };
}
