import { describe, expect, it } from "vitest";
import { dataEdgeMove, type EdgeKey, type EdgeState } from "../lib/dataEdgeKeys";

function key(
  name: string,
  mods: Partial<Pick<EdgeKey, "ctrlKey" | "metaKey" | "shiftKey" | "altKey">> = {},
): EdgeKey {
  return {
    key: name,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  };
}

describe("dataEdgeMove", () => {
  const baseState: EdgeState = {
    lastRow: 2,
    lastCol: 1,
    cell: { row: 0, col: 0 },
    range: { startRow: 0, startCol: 0, endRow: 0, endCol: 0 },
  };

  it("goes to the last data row and column", () => {
    expect(dataEdgeMove(key("ArrowDown", { ctrlKey: true }), baseState)?.cell).toEqual({
      row: 2,
      col: 0,
    });
    expect(dataEdgeMove(key("End"), baseState)?.cell).toEqual({ row: 0, col: 1 });
    expect(dataEdgeMove(key("End", { ctrlKey: true }), baseState)?.cell).toEqual({
      row: 2,
      col: 1,
    });
  });

  it("stays when already past the data", () => {
    const pastState: EdgeState = {
      ...baseState,
      cell: { row: 5, col: 0 },
      range: { startRow: 5, startCol: 0, endRow: 5, endCol: 0 },
    };
    expect(dataEdgeMove(key("ArrowDown", { ctrlKey: true }), pastState)?.cell).toEqual({
      row: 5,
      col: 0,
    });
  });

  it("extends to the data edge", () => {
    const state: EdgeState = {
      lastRow: 2,
      lastCol: 1,
      cell: { row: 1, col: 0 },
      range: { startRow: 1, startCol: 0, endRow: 1, endCol: 1 },
    };
    expect(
      dataEdgeMove(key("ArrowDown", { ctrlKey: true, shiftKey: true }), state),
    ).toEqual({
      cell: { row: 1, col: 0 },
      range: { startRow: 1, startCol: 0, endRow: 2, endCol: 1 },
      scrollTo: { row: 2, col: 1 },
    });
  });

  it("selects the data only", () => {
    const inside: EdgeState = {
      lastRow: 2,
      lastCol: 1,
      cell: { row: 1, col: 1 },
      range: { startRow: 1, startCol: 1, endRow: 1, endCol: 1 },
    };
    expect(dataEdgeMove(key("a", { ctrlKey: true }), inside)).toEqual({
      cell: { row: 1, col: 1 },
      range: { startRow: 0, startCol: 0, endRow: 2, endCol: 1 },
      scrollTo: null,
    });

    const outside: EdgeState = {
      lastRow: 2,
      lastCol: 1,
      cell: { row: 5, col: 0 },
      range: { startRow: 5, startCol: 0, endRow: 5, endCol: 0 },
    };
    expect(dataEdgeMove(key("A", { ctrlKey: true }), outside)).toEqual({
      cell: { row: 0, col: 0 },
      range: { startRow: 0, startCol: 0, endRow: 2, endCol: 1 },
      scrollTo: null,
    });
  });

  it("ignores other keys and Alt", () => {
    expect(dataEdgeMove(key("ArrowDown"), baseState)).toBeNull();
    expect(dataEdgeMove(key("ArrowDown", { ctrlKey: true, altKey: true }), baseState)).toBeNull();
  });
});
