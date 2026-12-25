export type KeptRowChange = {
  row: number;
  matches: boolean;
};

export function updateKeptRows(
  kept: readonly number[] | undefined,
  changes: readonly KeptRowChange[],
): number[] {
  const set = new Set<number>(kept ?? []);
  for (const change of changes) {
    if (change.matches) {
      set.delete(change.row);
    } else {
      set.add(change.row);
    }
  }
  return [...set].sort((a, b) => a - b);
}

export function nearestVisibleRow(
  row: number,
  visibleRows: readonly number[],
  rowCount: number,
  headerRow: boolean,
): number {
  for (const candidate of visibleRows) {
    if (candidate > row) {
      return candidate;
    }
  }
  for (let index = visibleRows.length - 1; index >= 0; index -= 1) {
    const candidate = visibleRows[index]!;
    if (candidate < row && !(headerRow && candidate === 0)) {
      return candidate;
    }
  }
  return rowCount;
}
