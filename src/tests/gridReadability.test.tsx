import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CompactSelection,
  GridCellKind,
  type DataEditorProps,
  type GridColumn,
} from "@glideapps/glide-data-grid";
import App from "../App";
import { GRID_PALETTES } from "../lib/gridTheme";
import { setLocale } from "../lib/i18n";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
  outside: 0,
}));

vi.mock("@glideapps/glide-data-grid", async (original) => {
  const actual = await original<typeof import("@glideapps/glide-data-grid")>();
  return {
    ...actual,
    DataEditor: React.forwardRef((props: DataEditorProps, ref) => {
      harness.grid = props;
      const current = props.gridSelection?.current;
      if (
        current &&
        (current.cell[1] >= props.rows || current.cell[0] >= props.columns.length)
      ) {
        harness.outside += 1;
      }
      React.useImperativeHandle(ref, () => ({
        scrollTo: vi.fn(),
        getBounds: () => ({ x: 30, y: 30, width: 120, height: 28 }),
        focus: vi.fn(),
      }));
      return <button data-testid="canvas-boundary">Test canvas boundary</button>;
    }),
  };
});

function makeCsvHandle(csv: string, name = "rows.csv") {
  const bytes = new TextEncoder().encode(csv);
  const file = {
    name,
    size: bytes.length,
    slice: (start = 0, end = bytes.length) => {
      const part = bytes.slice(start, end);
      return {
        size: part.length,
        text: async () => new TextDecoder("utf-8").decode(part),
        arrayBuffer: async () => part.slice().buffer,
      };
    },
    text: async () => csv,
    arrayBuffer: async () => bytes.slice().buffer,
  } as unknown as File;
  return { name, getFile: async () => file, createWritable: vi.fn() };
}

const grid = () => harness.grid!;

async function openCsv(
  csv: string,
  options: { useHeaderRow?: boolean; theme?: "light" | "dark" } = {},
) {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({
      ...DEFAULT_SETTINGS,
      locale: "en",
      useHeaderRow: options.useHeaderRow ?? true,
      theme: options.theme ?? "light",
    }),
  );
  const handle = makeCsvHandle(csv);
  Object.defineProperty(window, "showOpenFilePicker", {
    configurable: true,
    value: vi.fn(async () => [handle]),
  });
  const view = render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await waitFor(() => expect(harness.grid).not.toBeNull());
  return view;
}

function jumpTo(refText: string) {
  const nameBox = screen.getByRole("textbox", { name: "Name box" });
  act(() => nameBox.focus());
  fireEvent.change(nameBox, { target: { value: refText } });
  fireEvent.keyDown(nameBox, { key: "Enter" });
}

function selectCell(col: number, row: number) {
  act(() =>
    grid().onGridSelectionChange!({
      rows: CompactSelection.empty(),
      columns: CompactSelection.empty(),
      current: { cell: [col, row], range: { x: col, y: row, width: 1, height: 1 }, rangeStack: [] },
    }),
  );
}

function selectRange(x: number, y: number, width: number, height: number) {
  act(() =>
    grid().onGridSelectionChange!({
      rows: CompactSelection.empty(),
      columns: CompactSelection.empty(),
      current: { cell: [x, y], range: { x, y, width, height }, rangeStack: [] },
    }),
  );
}

function selectRows(indexes: number[]) {
  act(() => {
    let rows = CompactSelection.empty();
    for (const index of indexes) rows = rows.add(index);
    grid().onGridSelectionChange!({
      rows,
      columns: CompactSelection.empty(),
    });
  });
}

function selectColumns(indexes: number[]) {
  act(() => {
    let columns = CompactSelection.empty();
    for (const index of indexes) columns = columns.add(index);
    grid().onGridSelectionChange!({
      rows: CompactSelection.empty(),
      columns,
    });
  });
}

function emitViewport(y = 0, height = 8, ty = 0) {
  act(() =>
    grid().onVisibleRegionChanged!({ x: 0, y, width: 4, height }, 0, ty, {}),
  );
}

beforeEach(() => {
  harness.grid = null;
  harness.outside = 0;
  localStorage.clear();
  setLocale("en");
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: vi.fn().mockResolvedValue(undefined),
      readText: vi.fn().mockResolvedValue("paste"),
    },
  });
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).showOpenFilePicker;
  vi.restoreAllMocks();
});

describe("column headers and alignment", () => {
  it("shows names in the column titles", async () => {
    await openCsv("品名,数量\nノート,3");
    const cols = grid().columns as GridColumn[];
    expect(cols[0]?.title).toBe("A 品名");
    expect(cols[1]?.title).toBe("B 数量");
    expect(cols[2]?.title).toBe("C");
    expect(grid().headerHeight).toBe(44);
  });

  it("updates the name when row 1 is edited", async () => {
    await openCsv("品名,数量\nノート,3");
    act(() =>
      grid().onCellEdited!([1, 0], {
        kind: GridCellKind.Text,
        data: "個数",
        displayData: "個数",
        allowOverlay: true,
      }),
    );
    expect((grid().columns as GridColumn[])[1]?.title).toBe("B 個数");
  });

  it("keeps the plain header without a header row", async () => {
    await openCsv("品名,数量\nノート,3", { useHeaderRow: false });
    expect((grid().columns as GridColumn[])[1]?.title).toBe("B");
    expect(grid().headerHeight).toBe(32);
  });

  it("leaves Ctrl clicks outside the arrow to the grid", async () => {
    await openCsv("品名,数量\nノート,3");
    const canvas = screen.getByTestId("canvas-boundary");
    const makeHeaderEvent = (localEventY: number) =>
      ({
        kind: "header",
        location: [0, -1] as const,
        bounds: { x: 0, y: 0, width: 120, height: 44 },
        group: "",
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        isTouch: false,
        isEdge: false,
        button: 0,
        buttons: 0,
        scrollEdge: [0, 0] as const,
        localEventX: 115,
        localEventY,
      }) as Parameters<NonNullable<DataEditorProps["onMouseMove"]>>[0];

    act(() => grid().onMouseMove!(makeHeaderEvent(3)));
    fireEvent.mouseDown(canvas, { button: 0, ctrlKey: true });
    expect([...grid().gridSelection!.columns]).toEqual([]);

    act(() => grid().onMouseMove!(makeHeaderEvent(22)));
    fireEvent.mouseDown(canvas, { button: 0, ctrlKey: true });
    expect([...grid().gridSelection!.columns]).toEqual([0]);
  });

  it("leaves Ctrl clicks on an empty column to the grid", async () => {
    await openCsv("品名,数量\nノート,3");
    const canvas = screen.getByTestId("canvas-boundary");
    act(() =>
      grid().onMouseMove!({
        kind: "header",
        location: [3, -1] as const,
        bounds: { x: 360, y: 0, width: 120, height: 44 },
        group: "",
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        isTouch: false,
        isEdge: false,
        button: 0,
        buttons: 0,
        scrollEdge: [0, 0] as const,
        localEventX: 115,
        localEventY: 22,
      } as Parameters<NonNullable<DataEditorProps["onMouseMove"]>>[0]),
    );
    fireEvent.mouseDown(canvas, { button: 0, ctrlKey: true });
    expect([...grid().gridSelection!.columns]).toEqual([]);
  });

  it("aligns numbers right in the grid", async () => {
    await openCsv("品名,数量\nノート,3\nペン,12");
    expect(grid().getCellContent([1, 1]).contentAlign).toBe("right");
    expect(grid().getCellContent([0, 1]).contentAlign).toBeUndefined();
  });
});

describe("grid extent and far jumps", () => {
  it("opens with 50 blank rows and 10 blank columns", async () => {
    const csv = Array.from({ length: 60 }, (_, r) => `a${r},b${r},c${r},d${r},e${r}`).join("\n");
    await openCsv(csv);
    expect(grid().rows).toBe(110);
    expect(grid().columns).toHaveLength(15);
  });

  it("selects the blank cell that was clicked", async () => {
    await openCsv("a,b\n1,2\n3,4");
    selectCell(0, 40);
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("A41");
    expect(grid().gridSelection?.current?.cell).toEqual([0, 40]);
  });

  it("the corner selects data rows only", async () => {
    await openCsv("a,b\n1,2\n3,4");
    act(() =>
      grid().onMouseMove!({
        kind: "header",
        location: [-1, -1] as const,
        bounds: { x: 0, y: 0, width: 48, height: 44 },
        group: "",
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        isTouch: false,
        isEdge: false,
        button: 0,
        buttons: 0,
        scrollEdge: [0, 0] as const,
        localEventX: 10,
        localEventY: 10,
      } as Parameters<NonNullable<DataEditorProps["onMouseMove"]>>[0]),
    );
    let allRows = CompactSelection.empty();
    for (let i = 0; i < grid().rows; i += 1) {
      allRows = allRows.add(i);
    }
    act(() =>
      grid().onGridSelectionChange!({
        rows: allRows,
        columns: CompactSelection.empty(),
      }),
    );
    expect([...grid().gridSelection!.rows]).toEqual([0, 1, 2]);

    act(() =>
      grid().onGridSelectionChange!({
        rows: allRows,
        columns: CompactSelection.empty(),
      }),
    );
    expect([...grid().gridSelection!.rows]).toEqual([]);
  });

  it("keeps the row selection of the tab it returns to", async () => {
    await openCsv("a,b\n1,2\n3,4");
    selectRows([1]);
    fireEvent.click(screen.getByRole("button", { name: "New sheet" }));
    jumpTo("A5000");
    const tabs = within(screen.getByRole("tablist")).getAllByRole("tab");
    fireEvent.click(tabs[0]!);
    expect([...grid().gridSelection!.rows]).toEqual([1]);
    expect(harness.outside).toBe(0);
  });

  it("jumps far below the data and types there", async () => {
    await openCsv("a,b\n1,2\n3,4");
    jumpTo("A5000");
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("A5000");
    expect(grid().rows).toBe(5050);

    act(() =>
      grid().onCellEdited!([0, 4999], {
        kind: GridCellKind.Text,
        data: "遠い",
        displayData: "遠い",
        allowOverlay: true,
      }),
    );
    const cell = grid().getCellContent([0, 4999]);
    expect(cell.kind === GridCellKind.Text ? cell.data : "").toBe("遠い");
    expect(screen.getByRole("contentinfo")).toHaveTextContent("5000 rows × 2 cols");
  });

  it("refuses a jump past the typing limit", async () => {
    await openCsv("a,b\n1,2\n3,4");
    jumpTo("A20000");
    expect(screen.getByRole("status")).toHaveTextContent(/too far/i);
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("A1");
    expect(grid().rows).toBe(53);
  });
});

describe("data edge keys in App", () => {
  it("Ctrl+A in the app selects the data", async () => {
    await openCsv("a,b\n1,2\n3,4");
    fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "a", ctrlKey: true });
    expect(grid().gridSelection?.current?.range).toEqual({ x: 0, y: 0, width: 2, height: 3 });
  });

  it("Ctrl+End in the app goes to the last cell", async () => {
    await openCsv("a,b\n1,2\n3,4");
    fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "End", ctrlKey: true });
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("B3");
  });

  it("ignores Ctrl+A while composing", async () => {
    await openCsv("a,b\n1,2\n3,4");
    fireEvent.keyDown(screen.getByTestId("canvas-boundary"), {
      key: "a",
      ctrlKey: true,
      isComposing: true,
    });
    expect(grid().gridSelection?.current?.range).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it("Ctrl+Down stops at the last visible row while rows are hidden", async () => {
    await openCsv("a,b\n1,2\n3,4");
    selectRows([2]);
    await act(async () => {
      grid().onCellContextMenu!(
        [-1, 2],
        { preventDefault: vi.fn(), bounds: { x: 20, y: 60, width: 48, height: 28 } } as unknown as Parameters<
          NonNullable<DataEditorProps["onCellContextMenu"]>
        >[1],
      );
    });
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Hide/ }));
    selectCell(0, 0);
    fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "ArrowDown", ctrlKey: true });
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("A2");
  });
});

describe("outside shading and data edge border", () => {
  it("colors the outside of the data", async () => {
    await openCsv("a,b\n1,2\n3,4", { theme: "light" });
    expect(grid().getRowThemeOverride!(3)?.bgCell).toBe(GRID_PALETTES.light.outside);
    expect(grid().getCellContent([2, 1]).themeOverride?.bgCell).toBe(GRID_PALETTES.light.outside);
    expect(grid().getCellContent([1, 1]).themeOverride).toBeUndefined();
    cleanup();

    await openCsv("a,b\n1,2\n3,4", { theme: "dark" });
    expect(grid().getRowThemeOverride!(3)?.bgCell).toBe(GRID_PALETTES.dark.outside);
    expect(grid().getCellContent([2, 1]).themeOverride?.bgCell).toBe(GRID_PALETTES.dark.outside);
  });

  it("draws the edge under the last row and right of the last column", async () => {
    await openCsv("a,b\n1,2\n3,4");
    const drawCell = grid().drawCell!;
    const makeCtx = () => ({
      save: vi.fn(),
      restore: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      setLineDash: vi.fn(),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 0,
    });

    const ctxCorner = makeCtx();
    const contentCorner = vi.fn();
    drawCell(
      {
        ctx: ctxCorner as unknown as CanvasRenderingContext2D,
        col: 1,
        row: 2,
        rect: { x: 120, y: 56, width: 120, height: 28 },
      } as Parameters<typeof drawCell>[0],
      contentCorner,
    );
    expect(contentCorner).toHaveBeenCalledTimes(1);
    expect(ctxCorner.fillRect).toHaveBeenCalledTimes(2);
    expect(ctxCorner.save).toHaveBeenCalledTimes(ctxCorner.restore.mock.calls.length);

    const ctxInside = makeCtx();
    const contentInside = vi.fn();
    drawCell(
      {
        ctx: ctxInside as unknown as CanvasRenderingContext2D,
        col: 0,
        row: 0,
        rect: { x: 0, y: 0, width: 120, height: 28 },
      } as Parameters<typeof drawCell>[0],
      contentInside,
    );
    expect(contentInside).toHaveBeenCalledTimes(1);
    expect(ctxInside.fillRect).toHaveBeenCalledTimes(0);
    expect(ctxInside.save).toHaveBeenCalledTimes(ctxInside.restore.mock.calls.length);
  });

  it("keeps a new sheet plain", () => {
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, locale: "en", useHeaderRow: true, theme: "light" }),
    );
    render(<App />);
    fireEvent.click(screen.getAllByRole("button", { name: "New sheet" })[0]!);
    expect(grid().getRowThemeOverride!(3)?.bgCell).not.toBe(GRID_PALETTES.light.outside);

    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      setLineDash: vi.fn(),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 0,
    };
    grid().drawCell!(
      {
        ctx: ctx as unknown as CanvasRenderingContext2D,
        col: 0,
        row: 0,
        rect: { x: 0, y: 0, width: 120, height: 28 },
      } as Parameters<NonNullable<DataEditorProps["drawCell"]>>[0],
      vi.fn(),
    );
    expect(ctx.fillRect).toHaveBeenCalledTimes(0);
  });
});

describe("source row numbers and append hint", () => {
  it("shows source row numbers while rows are hidden", async () => {
    const csv = Array.from({ length: 8 }, (_, i) => `r${i + 1},v${i + 1}`).join("\n");
    const { container } = await openCsv(csv);
    selectRows([1, 3]);
    await act(async () => {
      grid().onCellContextMenu!(
        [-1, 1],
        { preventDefault: vi.fn(), bounds: { x: 20, y: 40, width: 48, height: 28 } } as unknown as Parameters<
          NonNullable<DataEditorProps["onCellContextMenu"]>
        >[1],
      );
    });
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Hide/ }));
    emitViewport(0, 8, 0);

    const numbers = Array.from(container.querySelectorAll(".glideSheet__rowNumber")).map(
      (el) => el.textContent,
    );
    expect(numbers).toEqual(["1", "3", "5", "6", "7", "8", "9", "10"]);
  });

  it("shows source row numbers under a filter", async () => {
    const { container } = await openCsv("keep,one\nhide,two\nkeep,three", { useHeaderRow: false });
    await act(async () => {
      grid().onHeaderContextMenu!(
        0,
        { preventDefault: vi.fn(), bounds: { x: 40, y: 0, width: 120, height: 32 } } as unknown as Parameters<
          NonNullable<DataEditorProps["onHeaderContextMenu"]>
        >[1],
      );
    });
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Filter by A/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "hide" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    selectCell(0, 1);
    emitViewport(0, 4, 0);

    const numbers = Array.from(container.querySelectorAll(".glideSheet__rowNumber")).map(
      (el) => el.textContent,
    );
    expect(numbers).toEqual(["1", "3", "4", "5"]);
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("A3");
    const current = Array.from(container.querySelectorAll(".glideSheet__rowNumber--current")).map(
      (el) => el.textContent,
    );
    expect(current).toEqual(["3"]);
  });

  it("moves the numbers with the scroll offset", async () => {
    const csv = Array.from({ length: 8 }, (_, i) => `r${i + 1},v${i + 1}`).join("\n");
    const { container } = await openCsv(csv);
    emitViewport(2, 6, -10);

    const first = container.querySelector(".glideSheet__rowNumber") as HTMLElement | null;
    expect(first?.textContent).toBe("3");
    expect(first?.style.top).toBe("-10px");
  });

  it("marks the current rows", async () => {
    const csv = Array.from({ length: 6 }, (_, i) => `r${i + 1},v${i + 1}`).join("\n");
    const { container } = await openCsv(csv);
    emitViewport(0, 6, 0);

    selectRange(0, 1, 1, 2);
    expect(
      Array.from(container.querySelectorAll(".glideSheet__rowNumber--current")).map(
        (el) => el.textContent,
      ),
    ).toEqual(["2", "3"]);

    selectRows([1, 4]);
    expect(
      Array.from(container.querySelectorAll(".glideSheet__rowNumber--current")).map(
        (el) => el.textContent,
      ),
    ).toEqual(["2", "5"]);

    selectColumns([1]);
    expect(container.querySelectorAll(".glideSheet__rowNumber--current")).toHaveLength(0);
  });

  it("hides the numbers the grid draws", async () => {
    await openCsv("a,b\n1,2");
    expect(grid().rowMarkers).toBe("clickable-number");
    expect(grid().rowMarkerTheme?.textLight).toBe("transparent");
  });

  it("shows where a new row goes", async () => {
    await openCsv("a,b\n1,2\n3,4");
    emitViewport(0, 6, 0);
    expect(screen.getAllByText("Type here to add row 4")).toHaveLength(1);
  });

  it("shows the file's next row under a filter", async () => {
    await openCsv("keep,one\nhide,two\nkeep,three", { useHeaderRow: false });
    await act(async () => {
      grid().onHeaderContextMenu!(
        0,
        { preventDefault: vi.fn(), bounds: { x: 40, y: 0, width: 120, height: 32 } } as unknown as Parameters<
          NonNullable<DataEditorProps["onHeaderContextMenu"]>
        >[1],
      );
    });
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Filter by A/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "hide" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    emitViewport(0, 6, 0);
    expect(screen.getByText("Type here to add row 4")).toBeInTheDocument();
  });

  it("steps aside while the cell below the data is selected", async () => {
    await openCsv("a,b\n1,2\n3,4");
    emitViewport(0, 6, 0);
    expect(screen.getByText("Type here to add row 4")).toBeInTheDocument();
    selectCell(0, 3);
    expect(screen.queryByText("Type here to add row 4")).toBeNull();
  });

  it("stays quiet on a new sheet", () => {
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, locale: "en", useHeaderRow: true }),
    );
    render(<App />);
    fireEvent.click(screen.getAllByRole("button", { name: "New sheet" })[0]!);
    emitViewport(0, 6, 0);
    expect(screen.queryByText(/Type here to add row/)).toBeNull();
  });
});

describe("FormulaBar column name", () => {
  it("shows the column name beside the cell reference", async () => {
    const { container } = await openCsv("品名,数量\nノート,3");
    selectCell(1, 1);
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("B2");
    expect(container.querySelector(".formulaBar__columnName")?.textContent).toBe("数量");
  });

  it("hides the column name for a range", async () => {
    const { container } = await openCsv("品名,数量\nノート,3");
    selectRange(0, 0, 2, 2);
    expect(container.querySelectorAll(".formulaBar__columnName")).toHaveLength(0);
  });
});
