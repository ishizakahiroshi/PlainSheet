import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CompactSelection,
  GridCellKind,
  type SizedGridColumn,
  type DataEditorProps,
} from "@glideapps/glide-data-grid";
import App from "../App";
import { parseCsv, serializeCsv } from "../lib/csv";
import { GRID_PALETTES } from "../lib/gridTheme";
import { setLocale } from "../lib/i18n";
import { findSearchHits, replaceInRows } from "../lib/search";
import type { ReplaceRequest, SearchRequest } from "../lib/search.worker";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";
import type { CellValue } from "../types/sheet";

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
  fixture: [] as CellValue[][],
  saved: [] as CellValue[][],
  bounds: { x: 30, y: 30, width: 120, height: 28 },
}));
vi.mock("@glideapps/glide-data-grid", async (original) => {
  const actual = await original<typeof import("@glideapps/glide-data-grid")>();
  return {
    ...actual,
    DataEditor: React.forwardRef((_props: DataEditorProps, ref) => {
      harness.grid = _props;
      React.useImperativeHandle(ref, () => ({
        scrollTo: vi.fn(),
        getBounds: () => harness.bounds,
        focus: vi.fn(),
      }));
      return <button data-testid="canvas-boundary">Test canvas boundary</button>;
    }),
  };
});
vi.mock("../hooks/useFile", () => ({
  isTauriRuntime: () => false,
  useFile: (options: {
    loadData: (rows: CellValue[][], meta: object) => void;
    getRows: () => CellValue[][];
  }) => ({
    loadSample: () => options.loadData(harness.fixture, { fileName: "synthetic.csv" }),
    openFile: () => options.loadData(harness.fixture, { fileName: "another.csv" }),
    saveFile: () => {
      harness.saved = options.getRows().map((row) => [...row]);
    },
    saveAs: vi.fn(),
    loadPath: vi.fn(),
  }),
}));

const originalRows = () =>
  Array.from({ length: 8 }, (_, i) => [
    `R${i + 1}`,
    `B${i + 1}`,
    `C${i + 1}`,
    `D${i + 1}`,
    `E${i + 1}`,
    `F${i + 1}`,
  ]);
const grid = () => harness.grid!;
const cell = (col: number, row: number) => {
  const value = grid().getCellContent([col, row]);
  return value.kind === GridCellKind.Text ? value.data : "";
};
const data = (height: number, width = 6) =>
  Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => cell(c, r)));
const selection = (axis: "row" | "column", indexes: number[]) =>
  act(() => {
    let selected = CompactSelection.empty();
    indexes.forEach((i) => {
      selected = selected.add(i);
    });
    grid().onGridSelectionChange!({
      rows: axis === "row" ? selected : CompactSelection.empty(),
      columns: axis === "column" ? selected : CompactSelection.empty(),
    });
  });
const rectangle = (x: number, y: number, width = 1, height = 1) =>
  act(() =>
    grid().onGridSelectionChange!({
      rows: CompactSelection.empty(),
      columns: CompactSelection.empty(),
      current: { cell: [x, y], range: { x, y, width, height }, rangeStack: [] },
    }),
  );
const context = async (col: number, row: number, header = false, x = 25, y = 25) => {
  await act(async () => {
    const event = { preventDefault: vi.fn(), bounds: { x, y, width: 120, height: 28 } };
    if (header)
      grid().onHeaderContextMenu!(
        col,
        event as unknown as Parameters<NonNullable<DataEditorProps["onHeaderContextMenu"]>>[1],
      );
    else
      grid().onCellContextMenu!(
        [col, row],
        event as unknown as Parameters<NonNullable<DataEditorProps["onCellContextMenu"]>>[1],
      );
    // Glide performs this after its public context callback for an outside target.
    if (!header)
      grid().onGridSelectionChange!({
        rows: CompactSelection.empty(),
        columns: CompactSelection.empty(),
        current: {
          cell: [Math.max(0, col), row],
          range: { x: Math.max(0, col), y: row, width: 1, height: 1 },
          rangeStack: [],
        },
      });
  });
};
const action = async (name: RegExp) => {
  await act(async () =>
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name })),
  );
};
const start = async (fixture = originalRows()) => {
  harness.fixture = fixture;
  render(<App />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open sample" })));
};
const undo = () => fireEvent.click(screen.getByRole("button", { name: "Undo" }));
const redo = () => fireEvent.click(screen.getByRole("button", { name: "Redo" }));

beforeEach(() => {
  harness.grid = null;
  harness.saved = [];
  harness.bounds = { x: 30, y: 30, width: 120, height: 28 };
  localStorage.clear();
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({ ...DEFAULT_SETTINGS, locale: "en", useHeaderRow: false }),
  );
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
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("real App + GlideSheet public context paths", () => {
  it("keeps all eight blank padding rows selected when opening and closing their context menu", async () => {
    await start([[""]]);
    const indexes = [1, 2, 3, 4, 5, 6, 7, 8];
    selection("row", indexes);
    expect([...grid().gridSelection!.rows]).toEqual(indexes);
    await context(-1, 4);
    expect([...grid().gridSelection!.rows]).toEqual(indexes);
    expect(screen.getByRole("menu")).toHaveAccessibleName("8 rows selected");
    expect(screen.getByRole("menu")).toHaveTextContent("2–9");
    expect(
      within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Delete row/ }),
    ).toBeDisabled();
    expect(
      within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Copy/ }),
    ).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect([...grid().gridSelection!.rows]).toEqual(indexes);
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    await context(0, 4);
    expect([...grid().gridSelection!.rows]).toEqual(indexes);
    expect(screen.getByRole("menu")).toHaveAccessibleName("8 rows selected");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "F10", shiftKey: true });
    expect(screen.getByRole("menu")).toHaveAccessibleName("8 rows selected");
    expect([...grid().gridSelection!.rows]).toEqual(indexes);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(harness.saved).toEqual([[""]]);
  });
  it("keeps mixed data and padding row selection while copying only the stored rows", async () => {
    await start(originalRows().slice(0, 2));
    const indexes = [0, 1, 2, 3, 4, 5, 6, 7];
    selection("row", indexes);
    await context(-1, 6);
    expect([...grid().gridSelection!.rows]).toEqual(indexes);
    expect(screen.getByRole("menu")).toHaveAccessibleName("8 rows selected");
    expect(
      within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Delete row/ }),
    ).toHaveTextContent("Delete rows 1–2");
    await action(/^Copy/);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      originalRows()
        .slice(0, 2)
        .map((row) => row.join("\t"))
        .join("\n"),
    );
    expect([...grid().gridSelection!.rows]).toEqual(indexes);
  });
  it("keeps noncontiguous padding columns selected without creating stored columns", async () => {
    await start([[""]]);
    const indexes = [2, 4, 6];
    selection("column", indexes);
    await context(4, 0, true);
    expect([...grid().gridSelection!.columns]).toEqual(indexes);
    expect(screen.getByRole("menu")).toHaveAccessibleName("3 columns selected");
    expect(
      within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Delete column/ }),
    ).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect([...grid().gridSelection!.columns]).toEqual(indexes);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(harness.saved).toEqual([[""]]);
  });
  it("replaces the old selection with one outside padding row without materializing it", async () => {
    const stored = originalRows().slice(0, 2);
    await start(stored);
    selection("row", [0, 1, 2, 3]);
    await context(-1, 6);
    expect([...grid().gridSelection!.rows]).toEqual([6]);
    expect(screen.getByRole("menu")).toHaveAccessibleName("1 rows selected");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(harness.saved).toEqual(stored);
  });
  it("deletes only stored rows in a mixed padding selection and restores the full selection on undo", async () => {
    const stored = originalRows().slice(0, 2);
    await start(stored);
    const indexes = [0, 1, 2, 3, 4, 5, 6, 7];
    selection("row", indexes);
    await context(-1, 6);
    await action(/^Delete row/);
    expect(screen.getByRole("dialog")).toHaveTextContent("Delete 2 targets: 1–2");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(harness.saved).toEqual([Array(6).fill("")]);
    undo();
    expect([...grid().gridSelection!.rows]).toEqual(indexes);
    await context(-1, 6);
    expect(screen.getByRole("menu")).toHaveAccessibleName("8 rows selected");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(harness.saved).toEqual(stored);
  });
  it("preserves five whole rows through selected cell and row-marker context, replacing outside", async () => {
    await start();
    selection("row", [1, 2, 3, 4, 5]);
    await context(2, 3);
    expect(screen.getByRole("menu")).toHaveAccessibleName("5 rows selected");
    expect([...grid().gridSelection!.rows]).toEqual([1, 2, 3, 4, 5]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await context(-1, 4);
    expect(screen.getByRole("menu")).toHaveAccessibleName("5 rows selected");
    await action(/^Copy/);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      originalRows()
        .slice(1, 6)
        .map((r) => r.join("\t"))
        .join("\n"),
    );
    await context(-1, 7);
    expect(screen.getByRole("menu")).toHaveAccessibleName("1 rows selected");
    expect([...grid().gridSelection!.rows]).toEqual([7]);
  });
  it("preserves selected columns from cell and header context and copies discontiguous columns", async () => {
    await start();
    selection("column", [1, 3, 5]);
    await context(3, 4);
    expect(screen.getByRole("menu")).toHaveAccessibleName("3 columns selected");
    expect(
      within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Paste/ }),
    ).toBeDisabled();
    await action(/^Copy/);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      originalRows()
        .map((r) => [r[1], r[3], r[5]].join("\t"))
        .join("\n"),
    );
    await context(1, 0, true);
    expect(screen.getByRole("menu")).toHaveAccessibleName("3 columns selected");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await context(0, 0, true);
    expect(screen.getByRole("menu")).toHaveAccessibleName("1 columns selected");
  });
  it("deletes only selected rows with count/ranges, cancellation no-op and one undo/redo", async () => {
    await start();
    selection("row", [1, 3, 5]);
    await context(-1, 3);
    await action(/^Delete row/);
    expect(screen.getByRole("dialog")).toHaveTextContent("Delete 3 targets: 2, 4, 6");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(data(8)).toEqual(originalRows());
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    await context(-1, 3);
    await action(/^Delete row/);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(data(5).map((r) => r[0])).toEqual(["R1", "R3", "R5", "R7", "R8"]);
    undo();
    expect(data(8)).toEqual(originalRows());
    expect([...grid().gridSelection!.rows]).toEqual([1, 3, 5]);
    redo();
    expect(data(5).map((r) => r[0])).toEqual(["R1", "R3", "R5", "R7", "R8"]);
  });
  it("inserts below the maximum selected row and duplicates in original order", async () => {
    await start();
    selection("row", [1, 2, 3, 4, 5]);
    await context(-1, 3);
    await action(/below/i);
    expect(data(14).map((r) => r[0])).toEqual([
      "R1",
      "R2",
      "R3",
      "R4",
      "R5",
      "R6",
      "",
      "",
      "",
      "",
      "",
      "R7",
      "R8",
      "",
    ]);
    undo();
    selection("row", [1, 3, 5]);
    await context(-1, 3);
    await action(/^Duplicate/);
    expect(data(11).map((r) => r[0])).toEqual([
      "R1",
      "R2",
      "R3",
      "R4",
      "R5",
      "R6",
      "R2",
      "R4",
      "R6",
      "R7",
      "R8",
    ]);
  });
  it("clears trailing discontiguous rows without deleting positions and failed cut never clears", async () => {
    await start();
    selection("row", [1, 3, 7]);
    await context(-1, 3);
    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(
      new Error("synthetic clipboard failure"),
    );
    await action(/^Cut/);
    expect(data(8)).toEqual(originalRows());
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    await context(-1, 3);
    await action(/^Clear/);
    expect(data(8)[7]).toEqual(Array(6).fill(""));
    expect(data(8)[2]).toEqual(originalRows()[2]);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(harness.saved).toHaveLength(8);
    undo();
    expect(data(8)).toEqual(originalRows());
  });
  it("supports column delete/insert-right/duplicate and all-target editability", async () => {
    await start();
    selection("column", [1, 3, 5]);
    await context(3, 0, true);
    await action(/^Duplicate/);
    expect(data(1, 9)[0]).toEqual(["R1", "B1", "C1", "D1", "E1", "F1", "B1", "D1", "F1"]);
    undo();
    await context(3, 0, true);
    await action(/right/i);
    expect(data(1, 9)[0]).toEqual(["R1", "B1", "C1", "D1", "E1", "F1", "", "", ""]);
    undo();
    selection("column", [0, 1, 2, 3, 4, 5]);
    await context(3, 0, true);
    await action(/^Delete col/);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(cell(0, 0)).toBe("");
    expect(screen.getByTestId("canvas-boundary")).toBeInTheDocument();
    undo();
    expect(data(8)).toEqual(originalRows());
  });
  it("keeps virtual operations bounded and disables destructive actions", async () => {
    await start();
    await context(-1, 99999);
    expect(screen.getByRole("menu")).toHaveAccessibleName("1 rows selected");
    expect(
      within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Delete row/ }),
    ).toBeDisabled();
    await action(/below/i);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(harness.saved).toHaveLength(9);
  });
});

describe("view, keyboard, and asynchronous integration", () => {
  it("changes selected widths only, undoes width and does not dirty CSV", async () => {
    await start();
    act(() => grid().onColumnResize!({ title: "D", width: 120 }, 333, 3, 333));
    const before = grid().columns.map((c) => (c as SizedGridColumn).width);
    selection("column", [1, 3, 5]);
    await context(3, 0, true);
    await action(/^Width of columns B, D, F$/);
    await act(async () =>
      fireEvent.click(screen.getByRole("menuitem", { name: /^Set width to 333/ })),
    );
    expect((grid().columns[1] as SizedGridColumn).width).toBe(333);
    expect((grid().columns[5] as SizedGridColumn).width).toBe(333);
    expect((grid().columns[2] as SizedGridColumn).width).toBe(before[2]);
    expect(document.title.startsWith("●")).toBe(false);
    undo();
    expect(grid().columns.map((c) => (c as SizedGridColumn).width)).toEqual(before);
  });
  it("hides gaps, edits correct sources, saves all data and retains view through tabs", async () => {
    await start();
    selection("row", [1, 3]);
    await context(-1, 1);
    await action(/^Hide/);
    expect(cell(0, 1)).toBe("R3");
    expect(screen.getByRole("button", { name: "Reveal hidden rows 2" })).toBeInTheDocument();
    act(() =>
      grid().onCellEdited!([0, 1], {
        kind: GridCellKind.Text,
        data: "edited R3",
        displayData: "edited R3",
        allowOverlay: true,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(harness.saved[2][0]).toBe("edited R3");
    expect(harness.saved[1][0]).toBe("R2");
    fireEvent.click(screen.getByRole("button", { name: "New sheet" }));
    const tabs = screen.getAllByRole("tab");
    fireEvent.click(tabs[0]);
    expect(cell(0, 1)).toBe("edited R3");
    expect(screen.getByRole("button", { name: "Show all" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(cell(0, 1)).toBe("R2");
  });
  it("keeps Show all reachable with every row and column hidden, and undo restores visibility", async () => {
    await start();
    selection("row", [0, 1, 2, 3, 4, 5, 6, 7]);
    await context(-1, 2);
    await action(/^Hide/);
    expect(cell(0, 0)).toBe("");
    expect(screen.getByRole("button", { name: "Show all" })).toBeVisible();
    undo();
    expect(data(8)).toEqual(originalRows());
    selection("column", [0, 1, 2, 3, 4, 5]);
    await context(2, 0, true);
    await action(/^Hide/);
    expect(grid().columns[0].title).toBe("G");
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(cell(0, 0)).toBe("R1");
  });
  it("moves selected blocks and width state, while discontiguous and boundary moves explain disabled state", async () => {
    await start();
    selection("row", [1, 2]);
    await context(-1, 1);
    await action(/^Move rows 2–3$/);
    await act(async () =>
      fireEvent.click(screen.getByRole("menuitem", { name: "Move down one row" })),
    );
    expect(data(4).map((r) => r[0])).toEqual(["R1", "R4", "R2", "R3"]);
    undo();
    selection("row", [1, 3]);
    await context(-1, 1);
    expect(
      within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Move rows 2, 4/ }),
    ).toHaveTextContent("Select a contiguous range first");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    selection("row", [0]);
    await context(-1, 0);
    await action(/^Move row 1$/);
    expect(screen.getByRole("menuitem", { name: /^Move up one row/ })).toHaveTextContent(
      "sheet boundary",
    );
  });
  it("opens the same menu by keyboard with arrows, Enter, Escape focus return and IME guards", async () => {
    await start();
    selection("row", [1, 2, 3, 4, 5]);
    const canvas = screen.getByTestId("canvas-boundary");
    canvas.focus();
    fireEvent.keyDown(canvas, { key: "F10", shiftKey: true, isComposing: true });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.keyDown(canvas, { key: "F10", shiftKey: true });
    expect(screen.getByRole("menu")).toHaveAccessibleName("5 rows selected");
    const menu = screen.getByRole("menu");
    const first = within(menu).getAllByRole("menuitem")[0];
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(within(menu).getByRole("menuitem", { name: /^Cut/ })).toHaveFocus();
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(canvas).toHaveFocus();
    expect([...grid().gridSelection!.rows]).toEqual([1, 2, 3, 4, 5]);
  });
  it("ignores async cut completion after changing document", async () => {
    await start();
    let finish!: () => void;
    vi.mocked(navigator.clipboard.writeText).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    selection("row", [1]);
    await context(-1, 1);
    await action(/^Cut/);
    fireEvent.click(screen.getByRole("button", { name: "New sheet" }));
    await act(async () => finish());
    fireEvent.click(screen.getAllByRole("tab")[0]);
    expect(data(8)).toEqual(originalRows());
  });
  it("uses source-aware copy under filters and blocks filtered mutations", async () => {
    await start([
      ["keep", "A"],
      ["drop", "B"],
      ["keep", "C"],
    ]);
    await context(0, 0, true);
    await action(/^Filter by A/);
    // FilterPopover exposes real checkboxes for unique synthetic values.
    fireEvent.click(screen.getByRole("checkbox", { name: "drop" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(cell(1, 1)).toBe("C");
    selection("column", [1]);
    await context(1, 0, true);
    expect(screen.getByRole("menu")).toHaveTextContent("Only shown rows are affected: 2");
    expect(
      within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Clear/ }),
    ).toBeEnabled();
    expect(
      within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Duplicate/ }),
    ).toBeDisabled();
    await action(/^Copy/);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("A\nC");
  });
  it("preserves rectangular selection and bounds the menu at narrow viewport edges", async () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(320);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(240);
    await start();
    rectangle(1, 1, 2, 2);
    await context(2, 2, false, 900, 900);
    expect(screen.getByRole("menu")).toHaveAccessibleName("2 rows × 2 columns selected");
    expect(Number.parseInt(screen.getByRole("menu").style.left)).toBeLessThanOrEqual(316);
    expect(Number.parseInt(screen.getByRole("menu").style.top)).toBeLessThanOrEqual(236);
    await action(/^Copy/);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("B2\tC2\nB3\tC3");
  });
});

describe("consolidated review regressions: source targets and persisted shape", () => {
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const key = async (key: string, ctrlKey = false) => {
    await act(async () =>
      fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key, ctrlKey }),
    );
  };
  const jump = (reference: string) => {
    const input = screen.getByRole("textbox", { name: "Name box" });
    act(() => input.focus());
    fireEvent.change(input, { target: { value: reference } });
    fireEvent.keyDown(input, { key: "Enter" });
  };
  it.each(["row", "column"] as const)(
    "aligns every immediate edit target after hiding the first %s",
    async (axis) => {
      await start();
      selection(axis, [0]);
      await context(axis === "row" ? -1 : 0, 0, axis === "column");
      await action(/^Hide/);
      const sourceRow = axis === "row" ? 1 : 0,
        sourceCol = axis === "column" ? 1 : 0;
      expect(grid().gridSelection?.current?.cell).toEqual([0, 0]);
      expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue(
        axis === "row" ? "A2" : "B1",
      );
      expect(screen.getByRole("textbox", { name: "Cell content" })).toHaveValue(
        originalRows()[sourceRow][sourceCol],
      );
      await key("c", true);
      expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith(
        originalRows()[sourceRow][sourceCol],
      );
      const formula = screen.getByRole("textbox", { name: "Cell content" });
      act(() => formula.focus());
      fireEvent.change(formula, { target: { value: "visible edit" } });
      fireEvent.keyDown(formula, { key: "Enter" });
      save();
      expect(harness.saved[sourceRow][sourceCol]).toBe("visible edit");
      expect(harness.saved[0][0]).toBe("R1");
      await key("Delete");
      save();
      expect(harness.saved[sourceRow][sourceCol]).toBe("");
      expect(harness.saved[0][0]).toBe("R1");
      await key("v", true);
      save();
      expect(harness.saved[sourceRow][sourceCol]).toBe("paste");
      expect(harness.saved[0][0]).toBe("R1");
    },
  );
  it.each(["row", "column"] as const)(
    "keeps fallback selection visible after deleting beside a hidden %s",
    async (axis) => {
      await start();
      selection(axis, [0]);
      await context(axis === "row" ? -1 : 0, 0, axis === "column");
      await action(/^Hide/);
      selection(axis, [0]);
      await context(axis === "row" ? -1 : 0, 0, axis === "column");
      await action(axis === "row" ? /^Delete row/ : /^Delete col/);
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue(
        axis === "row" ? "A2" : "B1",
      );
      await key("Delete");
      save();
      expect(harness.saved[0][0]).toBe("R1");
      expect(axis === "row" ? harness.saved[1][0] : harness.saved[0][1]).toBe("");
    },
  );
  it.each(["row", "column"] as const)(
    "uses an explicit blank append target with all %ss hidden",
    async (axis) => {
      await start();
      selection(
        axis,
        Array.from({ length: axis === "row" ? 8 : 6 }, (_, i) => i),
      );
      await context(axis === "row" ? -1 : 0, 0, axis === "column");
      await action(/^Hide/);
      expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue(
        axis === "row" ? "A9" : "G1",
      );
      expect(screen.getByRole("textbox", { name: "Cell content" })).toHaveValue("");
      await key("Delete");
      save();
      expect(harness.saved).toEqual(originalRows());
      await key("v", true);
      save();
      expect(axis === "row" ? harness.saved[8][0] : harness.saved[0][6]).toBe("paste");
      expect(harness.saved.slice(0, 8).map((r) => r.slice(0, 6))).toEqual(originalRows());
      undo();
      save();
      expect(harness.saved).toEqual(originalRows());
    },
  );
  it.each(["row", "column"] as const)(
    "replaces old whole-%s targets for Name box cells and rectangles",
    async (axis) => {
      await start();
      selection(axis, [1, 3]);
      jump("B3");
      expect([...grid().gridSelection!.rows]).toEqual([]);
      expect([...grid().gridSelection!.columns]).toEqual([]);
      expect(grid().gridSelection?.current?.cell).toEqual([1, 2]);
      await key("c", true);
      expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith("B3");
      await key("Delete");
      expect(cell(1, 2)).toBe("");
      expect(cell(1, 1)).toBe("B2");
      selection(axis, [1, 3]);
      jump("C5:D6");
      expect(grid().gridSelection?.current?.range).toEqual({ x: 2, y: 4, width: 2, height: 2 });
      await key("c", true);
      expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith("C5\tD5\nC6\tD6");
    },
  );
  it.each(["row", "column"] as const)(
    "replaces whole-%s targets on search navigation and reveals hidden hits",
    async (axis) => {
      await start();
      selection("row", [6]);
      await context(-1, 6);
      await action(/^Hide/);
      selection(axis, [1, 3]);
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
      fireEvent.change(screen.getByRole("textbox", { name: "Find" }), { target: { value: "B7" } });
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("B7");
      expect(grid().gridSelection?.current?.cell).toEqual([1, 6]);
      expect([...grid().gridSelection!.rows]).toEqual([]);
      expect([...grid().gridSelection!.columns]).toEqual([]);
      await key("c", true);
      expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith("B7");
    },
  );
  it("refuses filtered Name box ranges with an excluded endpoint or interior row", async () => {
    await start([
      ["keep", "A"],
      ["drop", "B"],
      ["keep", "C"],
    ]);
    await context(0, 0, true);
    await action(/^Filter by A/);
    fireEvent.click(screen.getByRole("checkbox", { name: "drop" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    rectangle(0, 0);
    for (const reference of ["A1:A2", "A1:A3", "B3:A1"]) {
      jump(reference);
      expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("A1");
      expect(screen.getByRole("textbox", { name: "Cell content" })).toHaveValue("keep");
      expect(grid().gridSelection?.current?.cell).toEqual([0, 0]);
      expect(screen.getByRole("status")).toHaveTextContent("That row is hidden by the filter");
    }
    const formula = screen.getByRole("textbox", { name: "Cell content" });
    act(() => formula.focus());
    fireEvent.change(formula, { target: { value: "visible" } });
    fireEvent.keyDown(formula, { key: "Enter" });
    save();
    expect(harness.saved[1]).toEqual(["drop", "B"]);
    expect(harness.saved[0][0]).toBe("visible");
  });
  it.each([
    ["right", [0, 0], [3, 0], { x: 0, y: 0, width: 4, height: 1 }],
    ["down", [0, 0], [0, 4], { x: 0, y: 0, width: 1, height: 5 }],
    ["diagonally up-left", [3, 4], [1, 1], { x: 1, y: 1, width: 3, height: 4 }],
  ] as const)(
    "keeps the drag anchor so a %s drag grows past two cells",
    async (_dir, anchor, pointer, expected) => {
      await start();
      // Emulate Glide's drag: each pointer move rebuilds the range from the
      // gridSelection.current.cell it was last handed back.
      const [ax, ay] = anchor;
      rectangle(ax, ay);
      const [tx, ty] = pointer;
      const steps = Math.max(Math.abs(tx - ax), Math.abs(ty - ay));
      for (let i = 1; i <= steps; i++) {
        const px = ax + Math.round(((tx - ax) * i) / steps);
        const py = ay + Math.round(((ty - ay) * i) / steps);
        const [cx, cy] = grid().gridSelection!.current!.cell;
        act(() =>
          grid().onGridSelectionChange!({
            rows: CompactSelection.empty(),
            columns: CompactSelection.empty(),
            current: {
              cell: [cx, cy],
              range: {
                x: Math.min(cx, px),
                y: Math.min(cy, py),
                width: Math.abs(px - cx) + 1,
                height: Math.abs(py - cy) + 1,
              },
              rangeStack: [],
            },
          }),
        );
      }
      expect(grid().gridSelection?.current?.cell).toEqual([ax, ay]);
      expect(grid().gridSelection?.current?.range).toEqual(expected);
    },
  );
  it("normalizes reversed Name box ranges before revealing hidden rows and columns", async () => {
    await start();
    selection("row", [1]);
    await context(-1, 1);
    await action(/^Hide/);
    selection("column", [1]);
    await context(1, 0, true);
    await action(/^Hide/);
    jump("C3:A1");
    expect(grid().gridSelection?.current?.range).toEqual({ x: 0, y: 0, width: 3, height: 3 });
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("A1:C3");
    expect(screen.getByRole("textbox", { name: "Cell content" })).toHaveValue("C3");
    await key("c", true);
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith(
      "R1\tB1\tC1\nR2\tB2\tC2\nR3\tB3\tC3",
    );
    undo();
    expect(screen.getByRole("button", { name: "Reveal hidden rows 2" })).toBeInTheDocument();
    redo();
    expect(grid().gridSelection?.current?.range).toEqual({ x: 0, y: 0, width: 3, height: 3 });
  });
  it.each([false, true])(
    "normalizes filtered active source after apply and new column context (%s)",
    async (reopenColumn) => {
      await start([
        ["keep", "A"],
        ["drop", "B"],
      ]);
      await context(0, 0, true);
      await action(/^Filter by A/);
      fireEvent.click(screen.getByRole("checkbox", { name: "drop" }));
      fireEvent.click(screen.getByRole("button", { name: "Apply" }));
      if (reopenColumn) {
        await context(1, 0, true);
        fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      }
      expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue(
        reopenColumn ? "B1" : "A1",
      );
      const formula = screen.getByRole("textbox", { name: "Cell content" });
      expect(formula).toHaveValue(reopenColumn ? "A" : "keep");
      act(() => formula.focus());
      fireEvent.change(formula, { target: { value: "visible" } });
      fireEvent.keyDown(formula, { key: "Enter" });
      save();
      expect(harness.saved[1]).toEqual(["drop", "B"]);
      expect(harness.saved[0][reopenColumn ? 1 : 0]).toBe("visible");
      undo();
      save();
      expect(harness.saved).toEqual([
        ["keep", "A"],
        ["drop", "B"],
      ]);
      redo();
      save();
      expect(harness.saved[1]).toEqual(["drop", "B"]);
      expect(harness.saved[0][reopenColumn ? 1 : 0]).toBe("visible");
    },
  );
  it("rejects distant virtual paste through menu, shortcut and native adapter without history", async () => {
    await start();
    await context(-1, 99999);
    expect(
      within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Paste/ }),
    ).toBeDisabled();
    expect(screen.getByRole("menu")).toHaveTextContent("immediate next row/column");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await key("v", true);
    act(() => {
      const paste = grid().onPaste;
      if (typeof paste !== "function") throw new Error("App paste callback missing");
      paste([0, 99999], [["far"]]);
    });
    save();
    expect(harness.saved).toEqual(originalRows());
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(document.title.startsWith("●")).toBe(false);
    expect(navigator.clipboard.readText).not.toHaveBeenCalled();
  });
  it("pastes as text only through Shift+Insert and the browser's paste command (U4-S1)", async () => {
    await start();
    // The grid's own paste reads the clipboard's HTML: it must stay off.
    expect(grid().keybindings?.paste).toBe(false);
    rectangle(0, 0);
    vi.mocked(navigator.clipboard.readText).mockResolvedValueOnce("menu");
    const pasteEvent = new Event("paste", { bubbles: true, cancelable: true });
    await act(async () => {
      screen.getByTestId("canvas-boundary").dispatchEvent(pasteEvent);
    });
    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(cell(0, 0)).toBe("menu");
    rectangle(1, 0);
    vi.mocked(navigator.clipboard.readText).mockResolvedValueOnce("insert");
    await act(async () =>
      fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "Insert", shiftKey: true }),
    );
    expect(cell(1, 0)).toBe("insert");
    expect(navigator.clipboard.readText).toHaveBeenCalledTimes(2);
  });
  it("takes the browser's paste command text from the paste event, never its HTML (U4-S1)", async () => {
    await start();
    rectangle(0, 0);
    const pasteEvent = new Event("paste", { bubbles: true, cancelable: true });
    const getData = vi.fn((type: string) =>
      type === "text/plain" ? "plain\tnext" : "<b>synthetic</b>",
    );
    Object.defineProperty(pasteEvent, "clipboardData", { value: { getData } });
    await act(async () => {
      screen.getByTestId("canvas-boundary").dispatchEvent(pasteEvent);
    });
    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(cell(0, 0)).toBe("plain");
    expect(cell(1, 0)).toBe("next");
    expect(getData).toHaveBeenCalledWith("text/plain");
    expect(getData).not.toHaveBeenCalledWith("text/html");
    // The event already holds the text: no clipboard permission is asked for.
    expect(navigator.clipboard.readText).not.toHaveBeenCalled();
  });
  it("preserves all-empty clipboard dimensions, raw values and real CSV/TSV reopen shapes", async () => {
    await start([[""]]);
    rectangle(0, 0);
    vi.mocked(navigator.clipboard.readText).mockResolvedValueOnce('""\n""\n""');
    await key("v", true);
    save();
    expect(harness.saved).toEqual([[""], [""], [""]]);
    expect(parseCsv(serializeCsv(harness.saved))).toEqual(harness.saved);
    undo();
    save();
    expect(harness.saved).toEqual([[""]]);
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    rectangle(0, 0);
    vi.mocked(navigator.clipboard.readText).mockResolvedValueOnce('""\t""\t""');
    await key("v", true);
    save();
    expect(harness.saved).toEqual([["", "", ""]]);
    expect(parseCsv(serializeCsv(harness.saved, "\t"), "\t")).toEqual(harness.saved);
    undo();
    vi.mocked(navigator.clipboard.readText).mockResolvedValueOnce('""');
    await key("v", true);
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });
  it("retains cleared trailing single-column records through save serialization", async () => {
    await start([["00123"], ["日本語"], ["900719925474099312345"], ["last"]]);
    selection("row", [3]);
    await context(-1, 3);
    await action(/^Clear/);
    save();
    for (const delimiter of [",", "\t"] as const)
      expect(parseCsv(serializeCsv(harness.saved, delimiter, "CRLF"), delimiter)).toEqual([
        ["00123"],
        ["日本語"],
        ["900719925474099312345"],
        [""],
      ]);
    undo();
    expect(cell(0, 3)).toBe("last");
  });
  it("groups selected-column resize callbacks into one view-only undo, including a no-op drag", async () => {
    await start();
    selection("column", [1, 3]);
    const before = grid().columns.map((c) => (c as SizedGridColumn).width);
    const resize = (
      phase: "onColumnResizeStart" | "onColumnResize" | "onColumnResizeEnd",
      col: number,
      width: number,
    ) => grid()[phase]!({ title: String(col), width }, width, col, width);
    act(() => resize("onColumnResizeStart", 1, before[1]));
    act(() => resize("onColumnResize", 1, 200));
    act(() => resize("onColumnResize", 1, 250));
    await act(async () => {
      resize("onColumnResize", 3, 250);
      resize("onColumnResizeEnd", 1, 250);
      resize("onColumnResizeEnd", 3, 250);
    });
    expect((grid().columns[1] as SizedGridColumn).width).toBe(250);
    expect((grid().columns[3] as SizedGridColumn).width).toBe(250);
    expect(document.title.startsWith("●")).toBe(false);
    undo();
    expect(grid().columns.map((c) => (c as SizedGridColumn).width)).toEqual(before);
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    redo();
    expect((grid().columns[1] as SizedGridColumn).width).toBe(250);
    undo();
    await act(async () => {
      resize("onColumnResizeStart", 1, before[1]);
      resize("onColumnResize", 1, 200);
      resize("onColumnResizeEnd", 1, before[1]);
    });
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });
  it("repositions gap controls on smooth-scroll offsets, widths and viewport resize", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({
      x: 0,
      y: 0,
      width: 600,
      height: 400,
      top: 0,
      left: 0,
      bottom: 400,
      right: 600,
      toJSON: () => ({}),
    }));
    await start();
    selection("row", [1]);
    await context(-1, 1);
    harness.bounds = { x: 30, y: 80, width: 120, height: 28 };
    await action(/^Hide/);
    const gap = () =>
      screen
        .getAllByRole("button", { name: "Reveal hidden rows 2" })
        .find((button) => button.classList.contains("glideSheet__gap"))!;
    expect(gap().style.top).toBe("80px");
    act(() => grid().onVisibleRegionChanged!({ x: 0, y: 0, width: 4, height: 8 }, 0, 0, {}));
    harness.bounds = { ...harness.bounds, y: 70 };
    act(() => grid().onVisibleRegionChanged!({ x: 0, y: 0, width: 4, height: 8 }, 0, -10, {}));
    expect(gap().style.top).toBe("70px");
    harness.bounds = { ...harness.bounds, y: 60 };
    act(() => grid().onColumnResize!({ title: "A", width: 120 }, 150, 0, 150));
    expect(gap().style.top).toBe("60px");
    harness.bounds = { ...harness.bounds, y: 50 };
    fireEvent(window, new Event("resize"));
    expect(gap().style.top).toBe("50px");
  });
  it("executes keyboard Enter once and ignores composing Enter in the formula bar", async () => {
    await start();
    rectangle(0, 0);
    const canvas = screen.getByTestId("canvas-boundary");
    canvas.focus();
    fireEvent.keyDown(canvas, { key: "ContextMenu" });
    await act(async () => fireEvent.keyDown(document.activeElement!, { key: "Enter" }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
    const formula = screen.getByRole("textbox", { name: "Cell content" });
    act(() => formula.focus());
    fireEvent.change(formula, { target: { value: "composing" } });
    fireEvent.keyDown(formula, { key: "Enter", isComposing: true });
    save();
    expect(harness.saved[0][0]).toBe("R1");
  });
  it("keeps duplicate-row visibility identity while sorting a representative medium table", async () => {
    const fixture = Array.from({ length: 4000 }, (_, i) => [String(3999 - i), "00123", "日本語"]);
    fixture[2] = [...fixture[1]];
    await start(fixture);
    selection("row", [1]);
    await context(-1, 1);
    await action(/^Hide/);
    await context(0, 0, true);
    await action(/^Sort by A$/);
    await act(async () =>
      fireEvent.click(screen.getByRole("menuitem", { name: /^Sort ascending/ })),
    );
    save();
    expect(harness.saved).toHaveLength(4000);
    expect(harness.saved[3997]).toEqual(fixture[1]);
    expect(harness.saved[3998]).toEqual(fixture[2]);
    expect(screen.getByRole("button", { name: "Reveal hidden rows 3998" })).toBeInTheDocument();
    undo();
    save();
    expect(harness.saved).toEqual(fixture);
    expect(screen.getByRole("button", { name: "Reveal hidden rows 2" })).toBeInTheDocument();
  });

  it("supports drag-selecting and Shift/Ctrl-clicking multiple column and row headers", async () => {
    await start();
    const canvas = screen.getByTestId("canvas-boundary");
    const headerEvent = (col: number, buttons = 0, localEventX = 40) =>
      ({
        kind: "header",
        location: [col, -1] as const,
        bounds: { x: 0, y: 0, width: 120, height: 32 },
        group: "",
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        isTouch: false,
        isEdge: false,
        button: 0,
        buttons,
        scrollEdge: [0, 0] as const,
        localEventX,
        localEventY: 16,
      }) as Parameters<NonNullable<DataEditorProps["onMouseMove"]>>[0];
    const rowMarkerEvent = (row: number, buttons = 0) =>
      ({
        kind: "cell",
        location: [-1, row] as const,
        bounds: { x: 0, y: 0, width: 48, height: 28 },
        isFillHandle: false,
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        isTouch: false,
        isEdge: false,
        button: 0,
        buttons,
        scrollEdge: [0, 0] as const,
        localEventX: 20,
        localEventY: 14,
      }) as Parameters<NonNullable<DataEditorProps["onMouseMove"]>>[0];

    // Drag across column headers B -> C -> D
    act(() => grid().onMouseMove!(headerEvent(1, 0)));
    fireEvent.mouseDown(canvas, { button: 0 });
    selection("column", [1]);
    act(() => grid().onMouseMove!(headerEvent(2, 1)));
    act(() => grid().onMouseMove!(headerEvent(3, 1)));
    fireEvent.mouseUp(window, { button: 0 });
    expect([...grid().gridSelection!.columns]).toEqual([1, 2, 3]);

    // Shift+Click column header F on the right-side menu zone extends B..F without opening filter menu
    act(() => grid().onMouseMove!(headerEvent(5, 0, 105)));
    fireEvent.mouseDown(canvas, { button: 0, shiftKey: true });
    expect([...grid().gridSelection!.columns]).toEqual([1, 2, 3, 4, 5]);
    act(() => grid().onHeaderMenuClick!(5, { x: 0, y: 0, width: 120, height: 32 }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.mouseUp(window, { button: 0 });

    // Drag across row headers 2 -> 3 -> 4 (index 1 -> 2 -> 3)
    act(() => grid().onMouseMove!(rowMarkerEvent(1, 0)));
    fireEvent.mouseDown(canvas, { button: 0 });
    selection("row", [1]);
    act(() => grid().onMouseMove!(rowMarkerEvent(2, 1)));
    act(() => grid().onMouseMove!(rowMarkerEvent(3, 1)));
    fireEvent.mouseUp(window, { button: 0 });
    expect([...grid().gridSelection!.rows]).toEqual([1, 2, 3]);
  });
});

describe("replace the current search hit", () => {
  it("shows the next target before replacement and undoes each replacement separately", async () => {
    const original = [
      ["A1", "B1", "C1"],
      ["A2", "B2", "needle"],
      ["A3", "B3", "needle"],
    ];
    await start(original);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), { target: { value: "needle" } });
    fireEvent.change(searchControls.getByRole("textbox", { name: "Replace" }), {
      target: { value: "replacement" },
    });
    fireEvent.click(searchControls.getByRole("button", { name: "Next" }));
    expect(grid().gridSelection?.current?.cell).toEqual([2, 2]);
    expect(screen.getByDisplayValue("C3")).toBeInTheDocument();
    fireEvent.click(searchControls.getByRole("button", { name: "Replace" }));
    expect(grid().gridSelection?.current?.cell).toEqual([2, 1]);
    expect(screen.getByDisplayValue("C2")).toBeInTheDocument();
    expect(searchControls.getByText(/1\s*\/\s*1/)).toBeInTheDocument();
    expect(grid().highlightRegions).toContainEqual(
      expect.objectContaining({
        range: { x: 2, y: 1, width: 1, height: 1 },
        color: GRID_PALETTES.light.hitCurrent,
      }),
    );
    expect(data(3, 3)).toEqual([original[0], original[1], ["A3", "B3", "replacement"]]);
    fireEvent.click(searchControls.getByRole("button", { name: "Replace" }));
    expect(data(3, 3)).toEqual([original[0], ["A2", "B2", "replacement"], ["A3", "B3", "replacement"]]);
    undo();
    expect(data(3, 3)).toEqual([original[0], original[1], ["A3", "B3", "replacement"]]);
    undo();
    expect(data(3, 3)).toEqual(original);
  });

  it("moves past its own text when the replacement contains the search word", async () => {
    await start([
      ["A1", "B1", "C1"],
      ["A2", "B2", "foo foo"],
      ["A3", "B3", "foo"],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), { target: { value: "foo" } });
    fireEvent.change(searchControls.getByRole("textbox", { name: "Replace" }), {
      target: { value: "foobar" },
    });
    const replace = searchControls.getByRole("button", { name: "Replace" });
    fireEvent.click(replace);
    expect(cell(2, 1)).toBe("foobar foo");
    expect(grid().gridSelection?.current?.cell).toEqual([2, 1]);
    fireEvent.click(replace);
    expect(cell(2, 1)).toBe("foobar foobar");
    expect(grid().gridSelection?.current?.cell).toEqual([2, 2]);
    fireEvent.click(replace);
    expect(cell(2, 2)).toBe("foobar");
    expect(cell(2, 1)).toBe("foobar foobar");
  });

  it("waits for fresh regex hits rather than replacing against an old worker result", async () => {
    const requests: SearchRequest[] = [];
    const workers: SearchWorker[] = [];
    class SearchWorker {
      onmessage?: (event: MessageEvent) => void;
      constructor() {
        workers.push(this);
      }
      postMessage(request: SearchRequest) {
        requests.push(request);
      }
      terminate() {}
    }
    const finishSearch = async (index: number) => {
      await vi.waitFor(() => expect(requests).toHaveLength(index + 1));
      const { id, rows, query, options, allowedRows } = requests[index]!;
      const hits = findSearchHits(rows, query, options, allowedRows ? new Set(allowedRows) : null);
      await act(async () => workers.at(-1)!.onmessage?.({ data: { id, hits } } as MessageEvent));
    };
    vi.stubGlobal("Worker", SearchWorker);
    try {
      await start([["A", "B", "C"], ["A", "B", "needle"], ["A", "B", "needle needle"]]);
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
      const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
      fireEvent.click(searchControls.getByRole("checkbox", { name: "Regex" }));
      fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), { target: { value: "needl[e]" } });
      fireEvent.change(searchControls.getByRole("textbox", { name: "Replace" }), { target: { value: "swap" } });
      await finishSearch(0);
      fireEvent.click(searchControls.getByRole("button", { name: "Next" }));
      const replace = searchControls.getByRole("button", { name: "Replace" });
      fireEvent.click(replace);
      expect(cell(2, 2)).toBe("swap needle");
      fireEvent.click(replace);
      expect(cell(2, 2)).toBe("swap needle");
      await finishSearch(1);
      expect(grid().gridSelection?.current?.cell).toEqual([2, 2]);
      fireEvent.click(replace);
      expect(cell(2, 2)).toBe("swap swap");
      await finishSearch(2);
      expect(grid().gridSelection?.current?.cell).toEqual([2, 1]);
      expect(screen.getByDisplayValue("C2")).toBeInTheDocument();
    } finally {
      cleanup();
      vi.unstubAllGlobals();
    }
  });
});

describe("replace all with a regular expression (U3-S1, U3-B5)", () => {
  type Message = SearchRequest | ReplaceRequest;
  class FakeWorker {
    static all: FakeWorker[] = [];
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: (() => void) | null = null;
    messages: Message[] = [];
    terminated = false;
    constructor() {
      FakeWorker.all.push(this);
    }
    postMessage(message: Message) {
      this.messages.push(message);
    }
    terminate() {
      this.terminated = true;
    }
  }
  const isReplace = (message: Message): message is ReplaceRequest => "type" in message;
  const answer = async (worker: FakeWorker, message: Message) => {
    if (isReplace(message)) {
      const { rows, query, options, replacement, hiddenRows, hiddenColumns } = message;
      const result = replaceInRows(rows, query, options, replacement, hiddenRows, hiddenColumns);
      await act(async () => worker.onmessage?.({ data: { result } } as MessageEvent));
      return;
    }
    const { id, rows, query, options, allowedRows } = message;
    const hits = findSearchHits(rows, query, options, allowedRows ? new Set(allowedRows) : null);
    await act(async () => worker.onmessage?.({ data: { id, hits } } as MessageEvent));
  };
  const replacers = () =>
    FakeWorker.all.filter((worker) => worker.messages.some((message) => isReplace(message)));
  const openRegexSearch = async (query: string, replacement: string) => {
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const controls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.click(controls.getByRole("checkbox", { name: "Regex" }));
    fireEvent.change(controls.getByRole("textbox", { name: "Find" }), { target: { value: query } });
    fireEvent.change(controls.getByRole("textbox", { name: "Replace" }), {
      target: { value: replacement },
    });
    await vi.waitFor(() => expect(FakeWorker.all.length).toBeGreaterThan(0));
    const searcher = FakeWorker.all[0]!;
    await vi.waitFor(() => expect(searcher.messages.length).toBeGreaterThan(0));
    await answer(searcher, searcher.messages.at(-1)!);
    return controls;
  };

  it("replaces in a worker and applies its result", async () => {
    FakeWorker.all = [];
    vi.stubGlobal("Worker", FakeWorker);
    try {
      await start([["A", "B"], ["x1", "y"], ["x2", "x3"]]);
      const controls = await openRegexSearch("x\\d", "z");
      fireEvent.click(controls.getByRole("button", { name: "Replace all" }));
      await vi.waitFor(() => expect(replacers()).toHaveLength(1));
      // Nothing is replaced on the main thread while the worker runs.
      expect(data(3, 2)).toEqual([["A", "B"], ["x1", "y"], ["x2", "x3"]]);
      const replacer = replacers()[0]!;
      await answer(replacer, replacer.messages[0]!);
      expect(data(3, 2)).toEqual([["A", "B"], ["z", "y"], ["z", "z"]]);
      expect(replacer.terminated).toBe(true);
    } finally {
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it("drops a worker result for rows that changed meanwhile", async () => {
    FakeWorker.all = [];
    vi.stubGlobal("Worker", FakeWorker);
    try {
      await start([["A", "B"], ["x1", "y"]]);
      const controls = await openRegexSearch("x\\d", "first");
      fireEvent.click(controls.getByRole("button", { name: "Replace all" }));
      await vi.waitFor(() => expect(replacers()).toHaveLength(1));
      // The sheet changes while the worker runs.
      act(() =>
        grid().onCellEdited!([1, 1], {
          kind: GridCellKind.Text,
          data: "edited",
          displayData: "edited",
          allowOverlay: true,
        }),
      );
      const [replacer] = replacers();
      await answer(replacer!, replacer!.messages[0]!);
      expect(cell(0, 1)).toBe("x1");
      // The dropped result is reported, not silently ignored.
      expect(screen.getByRole("status")).toHaveTextContent(
        "The sheet changed while replacing, so nothing was replaced",
      );
    } finally {
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it("applies only the newest of two Replace all presses, without a false notice", async () => {
    FakeWorker.all = [];
    vi.stubGlobal("Worker", FakeWorker);
    try {
      await start([["A", "B"], ["x1", "y"]]);
      // Not idempotent: a press repeated after a false "nothing was replaced"
      // notice would turn "xx1" into "xxxx1".
      const controls = await openRegexSearch("x", "xx");
      fireEvent.click(controls.getByRole("button", { name: "Replace all" }));
      fireEvent.click(controls.getByRole("button", { name: "Replace all" }));
      await vi.waitFor(() => expect(replacers()).toHaveLength(2));
      const [first, second] = replacers();
      // The older press was overtaken by the newer one: its result is dropped quietly.
      await answer(first!, first!.messages[0]!);
      expect(cell(0, 1)).toBe("x1");
      await answer(second!, second!.messages[0]!);
      expect(cell(0, 1)).toBe("xx1");
      expect(screen.queryByText(/nothing was replaced/)).toBeNull();
    } finally {
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it("reports a dropped Replace all result when a press in another tab came after it", async () => {
    FakeWorker.all = [];
    vi.stubGlobal("Worker", FakeWorker);
    try {
      await start([["A", "B"], ["x1", "y"]]);
      const controls = await openRegexSearch("x", "xx");
      fireEvent.click(controls.getByRole("button", { name: "Replace all" }));
      await vi.waitFor(() => expect(replacers()).toHaveLength(1));
      // Another tab, and Replace all there while the first tab's worker runs.
      fireEvent.click(screen.getByRole("button", { name: "New sheet" }));
      const searcher = FakeWorker.all[0]!;
      const asked = searcher.messages.length;
      await vi.waitFor(() => expect(searcher.messages.length).toBeGreaterThan(asked));
      await answer(searcher, searcher.messages.at(-1)!);
      fireEvent.click(controls.getByRole("button", { name: "Replace all" }));
      await vi.waitFor(() => expect(replacers()).toHaveLength(2));
      const [first] = replacers();
      await answer(first!, first!.messages[0]!);
      // The first tab's result is not applied, and the user is told so.
      expect(screen.getByRole("status")).toHaveTextContent(
        "The sheet changed while replacing, so nothing was replaced",
      );
    } finally {
      cleanup();
      vi.unstubAllGlobals();
    }
  });
});
