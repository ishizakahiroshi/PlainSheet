export type EdgeKey = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

export type EdgeState = {
  lastRow: number;
  lastCol: number;
  cell: { row: number; col: number };
  range: { startRow: number; startCol: number; endRow: number; endCol: number };
};

export type EdgeMove = {
  cell: { row: number; col: number };
  range: EdgeState["range"] | null;
  scrollTo: { row: number; col: number } | null;
};

function collapseSingle(range: EdgeState["range"]): EdgeState["range"] | null {
  return range.startRow === range.endRow && range.startCol === range.endCol ? null : range;
}

function ordered(a: number, b: number): [number, number] {
  return a <= b ? [a, b] : [b, a];
}

export function dataEdgeMove(key: EdgeKey, state: EdgeState): EdgeMove | null {
  if (key.altKey) {
    return null;
  }
  const primary = key.ctrlKey || key.metaKey;
  const lower = key.key.toLowerCase();

  const isLastRow = primary && !key.shiftKey && key.key === "ArrowDown";
  const isLastCol =
    (primary && !key.shiftKey && key.key === "ArrowRight") ||
    (!primary && !key.shiftKey && key.key === "End");
  const isLastCell = primary && !key.shiftKey && key.key === "End";
  const isSelectLastRow = primary && key.shiftKey && key.key === "ArrowDown";
  const isSelectLastCol = primary && key.shiftKey && key.key === "ArrowRight";
  const isSelectLastCell = primary && key.shiftKey && key.key === "End";
  const isSelectAll = primary && !key.shiftKey && lower === "a";

  if (
    !isLastRow &&
    !isLastCol &&
    !isLastCell &&
    !isSelectLastRow &&
    !isSelectLastCol &&
    !isSelectLastCell &&
    !isSelectAll
  ) {
    return null;
  }

  if (state.lastRow < 0 || state.lastCol < 0) {
    return {
      cell: state.cell,
      range: collapseSingle(state.range),
      scrollTo: null,
    };
  }

  if (isLastRow) {
    return {
      cell: {
        row: state.cell.row >= state.lastRow ? state.cell.row : state.lastRow,
        col: state.cell.col,
      },
      range: null,
      scrollTo: null,
    };
  }

  if (isLastCol) {
    return {
      cell: {
        row: state.cell.row,
        col: state.cell.col >= state.lastCol ? state.cell.col : state.lastCol,
      },
      range: null,
      scrollTo: null,
    };
  }

  if (isLastCell) {
    return {
      cell: { row: state.lastRow, col: state.lastCol },
      range: null,
      scrollTo: null,
    };
  }

  if (isSelectLastRow) {
    const [startRow, endRow] = ordered(state.cell.row, state.lastRow);
    const nextRange = {
      startRow,
      startCol: state.range.startCol,
      endRow,
      endCol: state.range.endCol,
    };
    return {
      cell: state.cell,
      range: collapseSingle(nextRange),
      scrollTo: { row: state.lastRow, col: nextRange.endCol },
    };
  }

  if (isSelectLastCol) {
    const [startCol, endCol] = ordered(state.cell.col, state.lastCol);
    const nextRange = {
      startRow: state.range.startRow,
      startCol,
      endRow: state.range.endRow,
      endCol,
    };
    return {
      cell: state.cell,
      range: collapseSingle(nextRange),
      scrollTo: { row: nextRange.endRow, col: state.lastCol },
    };
  }

  if (isSelectLastCell) {
    const [startRow, endRow] = ordered(state.cell.row, state.lastRow);
    const [startCol, endCol] = ordered(state.cell.col, state.lastCol);
    const nextRange = { startRow, startCol, endRow, endCol };
    return {
      cell: state.cell,
      range: collapseSingle(nextRange),
      scrollTo: { row: state.lastRow, col: state.lastCol },
    };
  }

  const outside = state.cell.row > state.lastRow || state.cell.col > state.lastCol;
  return {
    cell: outside ? { row: 0, col: 0 } : state.cell,
    range: collapseSingle({
      startRow: 0,
      startCol: 0,
      endRow: state.lastRow,
      endCol: state.lastCol,
    }),
    scrollTo: null,
  };
}
