import React from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataEditorProps, GridColumn } from "@glideapps/glide-data-grid";
import { GlideSheet } from "../components/GlideSheet";
import { GRID_PALETTES } from "../lib/gridTheme";
import type { CellValue } from "../types/sheet";

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
}));

vi.mock("@glideapps/glide-data-grid", async (original) => {
  const actual = await original<typeof import("@glideapps/glide-data-grid")>();
  return {
    ...actual,
    DataEditor: React.forwardRef((props: DataEditorProps, ref) => {
      harness.grid = props;
      React.useImperativeHandle(ref, () => ({
        scrollTo: vi.fn(),
        getBounds: () => ({ x: 0, y: 0, width: 120, height: 28 }),
        focus: vi.fn(),
      }));
      return <div data-testid="mock-editor" />;
    }),
  };
});

const sampleRows: CellValue[][] = [
  ["Header", "Value"],
  ["Row 1", "10"],
  ["Row 2", "20"],
];

function renderSheet(overrides: Partial<React.ComponentProps<typeof GlideSheet>> = {}) {
  const props: React.ComponentProps<typeof GlideSheet> = {
    rows: sampleRows,
    columnCount: 2,
    colWidths: {},
    selection: { row: 0, col: 0 },
    range: null,
    searchHits: new Set(),
    activeSearchHit: null,
    scrollNonce: 0,
    theme: "light",
    zebra: true,
    headerHighlight: true,
    zoom: 1,
    onEdit: vi.fn(),
    onColumnResize: vi.fn(),
    onSelectionChange: vi.fn(),
    onPasteGrid: vi.fn(),
    onOpenContextMenu: vi.fn(),
    ...overrides,
  };
  render(<GlideSheet {...props} />);
  return props;
}

beforeEach(() => {
  harness.grid = null;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("GlideSheet appearance", () => {
  it("gives the grid the dark palette", () => {
    renderSheet({ theme: "dark" });
    expect(harness.grid?.theme?.bgCell).toBe(GRID_PALETTES.dark.paper);
    expect(harness.grid?.theme?.textHeaderSelected).toBe(GRID_PALETTES.dark.onAccent);
  });

  it("colours the header row and the stripes", () => {
    renderSheet({ theme: "light", zebra: true, headerHighlight: true });
    expect(harness.grid?.getRowThemeOverride?.(0)).toEqual({
      bgCell: GRID_PALETTES.light.headerRow,
    });
    expect(harness.grid?.getRowThemeOverride?.(1)).toEqual({
      bgCell: GRID_PALETTES.light.zebra,
    });
    expect(harness.grid?.getRowThemeOverride?.(2)).toBeUndefined();
  });

  it("leaves the rows plain when both settings are off", () => {
    renderSheet({ zebra: false, headerHighlight: false });
    expect(harness.grid?.getRowThemeOverride?.(0)).toBeUndefined();
    expect(harness.grid?.getRowThemeOverride?.(1)).toBeUndefined();
  });

  it("marks only the active cell", () => {
    renderSheet({ selection: { row: 1, col: 1 } });
    const drawCell = harness.grid!.drawCell!;
    const drawContentB2 = vi.fn();
    const ctxB2 = {
      save: vi.fn(),
      restore: vi.fn(),
      fillRect: vi.fn(),
      setLineDash: vi.fn(),
      strokeRect: vi.fn(),
      lineWidth: 0,
      fillStyle: "",
      strokeStyle: "",
    };
    drawCell(
      {
        ctx: ctxB2 as unknown as CanvasRenderingContext2D,
        col: 1,
        row: 1,
        rect: { x: 120, y: 28, width: 120, height: 28 },
      } as Parameters<typeof drawCell>[0],
      drawContentB2,
    );

    const drawContentA1 = vi.fn();
    const ctxA1 = {
      save: vi.fn(),
      restore: vi.fn(),
      fillRect: vi.fn(),
      setLineDash: vi.fn(),
      strokeRect: vi.fn(),
      lineWidth: 0,
      fillStyle: "",
      strokeStyle: "",
    };
    drawCell(
      {
        ctx: ctxA1 as unknown as CanvasRenderingContext2D,
        col: 0,
        row: 0,
        rect: { x: 0, y: 0, width: 120, height: 28 },
      } as Parameters<typeof drawCell>[0],
      drawContentA1,
    );

    expect(drawContentB2).toHaveBeenCalledTimes(1);
    expect(drawContentA1).toHaveBeenCalledTimes(1);
    expect(ctxB2.strokeRect).toHaveBeenCalledTimes(1);
    expect(ctxA1.strokeRect).not.toHaveBeenCalled();
  });

  it("fills the hits and the current hit", () => {
    renderSheet({
      theme: "light",
      searchHits: new Set(["0:0", "1:1"]),
      activeSearchHit: "1:1",
    });
    expect(harness.grid?.highlightRegions).toEqual([
      {
        color: GRID_PALETTES.light.hit,
        range: { x: 0, y: 0, width: 1, height: 1 },
        style: "no-outline",
      },
      {
        color: GRID_PALETTES.light.hitCurrent,
        range: { x: 1, y: 1, width: 1, height: 1 },
        style: "no-outline",
      },
    ]);
    expect(harness.grid?.getCellContent([1, 1]).themeOverride).toEqual({
      textDark: GRID_PALETTES.light.onHitCurrent,
      bgCell: GRID_PALETTES.light.hitCurrent,
    });
    expect(harness.grid?.getCellContent([0, 0]).themeOverride).toBeUndefined();
  });

  it("scales the columns and the row numbers with the zoom", () => {
    renderSheet({ zoom: 1.6, colWidths: { 0: 100 } });
    const cols = harness.grid!.columns as (GridColumn & { width?: number })[];
    expect(cols[0]?.width).toBe(160);
    expect(cols[1]?.width).toBe(192);
    expect(harness.grid?.rowMarkerWidth).toBe(77);
    expect(harness.grid?.minColumnWidth).toBe(77);
    expect(harness.grid?.maxColumnWidth).toBe(1152);
  });

  it("reports a dragged width at 100%", () => {
    const onColumnResize = vi.fn();
    renderSheet({ zoom: 1.6, colWidths: { 0: 100 }, onColumnResize });
    harness.grid?.onColumnResize?.(harness.grid.columns[0]!, 320, 0, 320);
    expect(onColumnResize).toHaveBeenCalledWith(0, 200);
  });
});
