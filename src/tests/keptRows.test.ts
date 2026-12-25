import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useDocuments, type ActiveDocumentLive } from "../hooks/useDocuments";
import { applyFilters } from "../hooks/useFilter";
import { cloneHistoryEntry } from "../hooks/useHistory";
import { nearestVisibleRow, updateKeptRows } from "../lib/keptRows";
import { DEFAULT_META, emptyView, type HistoryEntry } from "../types/sheet";

describe("kept rows helpers", () => {
  it("adds and removes kept rows in order", () => {
    expect(updateKeptRows([3], [{ row: 1, matches: false }])).toEqual([1, 3]);
    expect(updateKeptRows([1, 3], [{ row: 3, matches: true }])).toEqual([1]);
    expect(updateKeptRows([1], [{ row: 1, matches: false }])).toEqual([1]);
    expect(updateKeptRows([10], [{ row: 9, matches: false }])).toEqual([9, 10]);
    expect(updateKeptRows(undefined, [])).toEqual([]);
  });

  it("picks the next visible row, never the header", () => {
    expect(nearestVisibleRow(1, [0, 3, 4], 5, true)).toBe(3);
    expect(nearestVisibleRow(4, [0, 1, 3], 5, true)).toBe(3);
    expect(nearestVisibleRow(4, [0], 5, true)).toBe(5);
    expect(nearestVisibleRow(1, [0], 2, false)).toBe(0);
    expect(nearestVisibleRow(2, [], 3, true)).toBe(3);
  });

  it("shows kept rows beside the matching ones", () => {
    const rows = [["a"], ["b"], ["a"], ["c"]];
    const filters = new Map([[0, new Set(["a"])]]);
    expect(
      applyFilters(rows, filters, { keptRows: [1] }).map((row) => row.sourceIndex),
    ).toEqual([0, 1, 2]);
  });

  it("ignores kept rows when nothing is filtered", () => {
    const rows = [["a"], ["b"], ["a"], ["c"]];
    const filters = new Map<number, Set<string>>();
    expect(
      applyFilters(rows, filters, { keptRows: [1] }).map((row) => row.sourceIndex),
    ).toEqual([0, 1, 2, 3]);
  });

  it("copies kept rows into the history entry", () => {
    const keptRows = [1];
    const entry: HistoryEntry = {
      rows: [["a"]],
      selection: { row: 0, col: 0 },
      view: { ...emptyView(), keptRows },
    };
    const copy = cloneHistoryEntry(entry);
    keptRows.push(2);
    expect(copy.view?.keptRows).toEqual([1]);
  });

  it("keeps kept rows of each tab apart", () => {
    const { result } = renderHook(() => useDocuments());
    const tabAId = result.current.activeId;
    const liveA: ActiveDocumentLive = {
      rows: [["a"], ["b"]],
      meta: { ...DEFAULT_META, fileName: "a.csv" },
      colWidths: {},
      selection: { row: 0, col: 0 },
      range: null,
      selectedRows: [],
      selectedColumns: [],
      view: { ...emptyView(), keptRows: [1] },
      history: { undo: [], redo: [] },
    };

    let tabBSnapshot;
    act(() => {
      tabBSnapshot = result.current.openDocument(
        [["x"]],
        { ...DEFAULT_META, fileName: "b.csv" },
        liveA,
      );
    });
    expect(tabBSnapshot!.view?.keptRows).toEqual([]);

    const liveB: ActiveDocumentLive = {
      rows: tabBSnapshot!.rows,
      meta: tabBSnapshot!.meta,
      colWidths: tabBSnapshot!.colWidths,
      selection: tabBSnapshot!.selection,
      range: tabBSnapshot!.range,
      selectedRows: tabBSnapshot!.selectedRows,
      selectedColumns: tabBSnapshot!.selectedColumns,
      view: tabBSnapshot!.view,
      history: tabBSnapshot!.history,
    };

    let backToA;
    act(() => {
      backToA = result.current.switchTo(tabAId, liveB);
    });
    expect(backToA!.view?.keptRows).toEqual([1]);
  });
});
