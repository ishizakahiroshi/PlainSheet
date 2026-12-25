import { describe, expect, it } from "vitest";
import { gridSize, nextReach } from "../lib/gridExtent";
import { MAX_GRID_ROWS } from "../types/sheet";

describe("gridExtent", () => {
  it("leaves 50 rows and 10 columns after the data", () => {
    expect(
      gridSize({
        dataRows: 60,
        dataCols: 5,
        viewWidth: 0,
        viewHeight: 0,
        rowHeight: 28,
        columnWidth: 120,
        reach: { row: -1, col: -1 },
      }),
    ).toEqual({ rows: 110, cols: 15 });
  });

  it("fills a tall window", () => {
    expect(
      gridSize({
        dataRows: 60,
        dataCols: 5,
        viewWidth: 3840,
        viewHeight: 2160,
        rowHeight: 28,
        columnWidth: 120,
        reach: { row: -1, col: -1 },
      }),
    ).toEqual({ rows: 138, cols: 37 });
  });

  it("grows to a far cell and shrinks back in the data", () => {
    const first = nextReach({ row: -1, col: -1 }, { row: 4999, col: 0 }, 60, 5);
    expect(first.row).toBe(4999);
    const second = nextReach(first, { row: 4990, col: 0 }, 60, 5);
    expect(second.row).toBe(4999);
    const third = nextReach(second, { row: 10, col: 0 }, 60, 5);
    expect(third.row).toBe(-1);
  });

  it("caps the reach", () => {
    expect(nextReach({ row: -1, col: -1 }, { row: 99999, col: 0 }, 60, 5).row).toBe(10060);
  });

  it("never passes the format limit", () => {
    expect(
      gridSize({
        dataRows: MAX_GRID_ROWS,
        dataCols: 5,
        viewWidth: 0,
        viewHeight: 0,
        rowHeight: 28,
        columnWidth: 120,
        reach: { row: -1, col: -1 },
      }).rows,
    ).toBe(MAX_GRID_ROWS);
  });
});
