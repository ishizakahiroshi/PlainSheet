import type { CellValue } from "../types/sheet";

// Which line of the sheet a row array is, so a JSON / YAML save can write each
// row with the record it was read from even after rows were sorted, moved,
// inserted, deleted or edited. Every change copies the rows (React state is not
// mutated), and a copy made with copyRow keeps the id. A row made fresh (an
// inserted, duplicated or pasted-in row) has no id until one is asked for.
//
// The id is a hidden (non-enumerable symbol) property of the array: cells,
// JSON.stringify and equality checks do not see it, and copying it costs far
// less than a WeakMap entry per copied row. Only rows of a JSON / YAML sheet
// are given ids, so copies of other sheets pay a single property read per row.
const ROW_ID = Symbol("rowId");
let nextId = 1;

type Tagged = readonly CellValue[] & { [ROW_ID]?: number };

function setId(row: readonly CellValue[], id: number): void {
  Object.defineProperty(row, ROW_ID, { value: id, writable: true });
}

/** The row's id, given to it now if it has none. */
export function rowId(row: readonly CellValue[]): number {
  let id = (row as Tagged)[ROW_ID];
  if (id === undefined) {
    id = nextId++;
    setId(row, id);
  }
  return id;
}

/** The row's id, or undefined when it has never been given one. */
export function knownRowId(row: readonly CellValue[]): number | undefined {
  return (row as Tagged)[ROW_ID];
}

/** Gives `to` the id of `from`, for a row rebuilt from another. Returns `to`. */
export function keepRowId<T extends CellValue[]>(from: readonly CellValue[], to: T): T {
  const id = (from as Tagged)[ROW_ID];
  if (id !== undefined) {
    setId(to, id);
  }
  return to;
}

/** Makes `row` the line that had `id` (a row cut and pasted elsewhere). */
export function giveRowId(row: readonly CellValue[], id: number): void {
  setId(row, id);
}

/** Makes `row` a new line of the sheet (the line a row was cut from). */
export function renewRowId(row: readonly CellValue[]): void {
  setId(row, nextId++);
}

/** A copy of the row that is the same line of the sheet. */
export function copyRow(row: readonly CellValue[]): CellValue[] {
  return keepRowId(row, [...row]);
}
