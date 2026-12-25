import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CompactSelection,
  getDefaultTheme,
  GridCellKind,
  type DataEditorProps,
  type GridCell,
  type TextCell,
} from "@glideapps/glide-data-grid";
import App from "../App";
import { StatusBar } from "../components/StatusBar";
import { TextEditorAtEnd } from "../components/TextEditorAtEnd";
import { setLocale } from "../lib/i18n";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";
import { DEFAULT_META, type CellValue } from "../types/sheet";

type SaveRecord = {
  kind: "save" | "saveAs";
  rows: CellValue[][];
};

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
  fixture: [] as CellValue[][],
  saves: [] as SaveRecord[],
  bounds: { x: 30, y: 30, width: 120, height: 28 },
}));

vi.mock("@glideapps/glide-data-grid", async (original) => {
  const actual = await original<typeof import("@glideapps/glide-data-grid")>();
  return {
    ...actual,
    DataEditor: React.forwardRef((props: DataEditorProps, ref) => {
      harness.grid = props;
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
      harness.saves.push({
        kind: "save",
        rows: options.getRows().map((row) => [...row]),
      });
    },
    saveAs: () => {
      harness.saves.push({
        kind: "saveAs",
        rows: options.getRows().map((row) => [...row]),
      });
    },
    loadPath: vi.fn(),
  }),
}));

const originalRows = (): CellValue[][] =>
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
    if (header) {
      grid().onHeaderContextMenu!(
        col,
        event as unknown as Parameters<NonNullable<DataEditorProps["onHeaderContextMenu"]>>[1],
      );
    } else {
      grid().onCellContextMenu!(
        [col, row],
        event as unknown as Parameters<NonNullable<DataEditorProps["onCellContextMenu"]>>[1],
      );
    }
    if (!header) {
      grid().onGridSelectionChange!({
        rows: CompactSelection.empty(),
        columns: CompactSelection.empty(),
        current: {
          cell: [Math.max(0, col), row],
          range: { x: Math.max(0, col), y: row, width: 1, height: 1 },
          rangeStack: [],
        },
      });
    }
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

const textCell = (value: string): TextCell => ({
  kind: GridCellKind.Text,
  data: value,
  displayData: value,
  allowOverlay: true,
});

beforeEach(() => {
  harness.grid = null;
  harness.saves = [];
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

describe("Ctrl+Shift+S", () => {
  it("opens Save As from the grid", async () => {
    await start();
    fireEvent.keyDown(screen.getByTestId("canvas-boundary"), {
      key: "S",
      ctrlKey: true,
      shiftKey: true,
    });
    expect(harness.saves).toHaveLength(1);
    expect(harness.saves[0]?.kind).toBe("saveAs");
  });

  it("still saves over the file with Ctrl+S", async () => {
    await start();
    fireEvent.keyDown(screen.getByTestId("canvas-boundary"), {
      key: "s",
      ctrlKey: true,
    });
    expect(harness.saves).toHaveLength(1);
    expect(harness.saves[0]?.kind).toBe("save");
  });

  it("commits the text being typed before Save As", async () => {
    await start();
    const bar = screen.getByRole("textbox", { name: "Cell content" });
    act(() => bar.focus());
    fireEvent.change(bar, { target: { value: "ノート" } });
    fireEvent.keyDown(bar, { key: "S", ctrlKey: true, shiftKey: true });
    expect(harness.saves).toHaveLength(1);
    expect(harness.saves[0]?.kind).toBe("saveAs");
    expect(harness.saves[0]?.rows[0]?.[0]).toBe("ノート");
  });

  it("ignores the key while composing", async () => {
    await start();
    fireEvent.keyDown(screen.getByTestId("canvas-boundary"), {
      key: "S",
      ctrlKey: true,
      shiftKey: true,
      isComposing: true,
    });
    expect(harness.saves).toHaveLength(0);
  });

  it("shows the key on the Save As button", async () => {
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Save menu" }));
    const saveAs = screen.getByRole("menuitem", { name: "Save As" });
    expect(saveAs).toHaveTextContent("Ctrl+Shift+S");
    expect(saveAs).toHaveAttribute("aria-keyshortcuts", "Control+Shift+S");
  });

  it("lists the key in Help", async () => {
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    const dialog = screen.getByRole("dialog");
    const rows = within(dialog).getAllByRole("row");
    const index = rows.findIndex(
      (row) => row.querySelector("th")?.textContent === "Ctrl+Shift+S",
    );
    expect(index).toBeGreaterThan(0);
    expect(rows[index]?.querySelector("td")?.textContent).toBe("Save As");
    expect(rows[index - 1]?.querySelector("th")?.textContent).toBe("Ctrl+S");
  });
});

describe("row and column actions on a cell range", () => {
  it("deletes every row of the range from the menu", async () => {
    await start();
    rectangle(1, 1, 2, 3);
    await context(1, 2);
    const menu = screen.getByRole("menu");
    expect(menu).toHaveAccessibleName("3 rows × 2 columns selected");
    expect(within(menu).getByRole("menuitem", { name: /^Delete row/ })).toHaveTextContent(
      "Delete rows 2–4",
    );
    await action(/^Delete row/);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Delete 3 targets: 2–4");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(data(5).map((row) => row[0])).toEqual(["R1", "R5", "R6", "R7", "R8"]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(data(8).map((row) => row[0])).toEqual(["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8"]);
  });

  it("deletes every row of the range from the toolbar", async () => {
    await start();
    rectangle(1, 1, 2, 3);
    fireEvent.click(screen.getByRole("button", { name: "Row menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete row/ }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Delete 3 targets: 2–4");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(data(5).map((row) => row[0])).toEqual(["R1", "R5", "R6", "R7", "R8"]);
  });

  it("inserts as many rows as the range holds", async () => {
    await start();
    rectangle(1, 1, 2, 3);
    fireEvent.click(screen.getByRole("button", { name: "Insert row" }));
    const rows = data(11);
    expect(rows.map((row) => row[0])).toEqual([
      "R1",
      "R2",
      "R3",
      "R4",
      "",
      "",
      "",
      "R5",
      "R6",
      "R7",
      "R8",
    ]);
    expect(rows[4]).toEqual(["", "", "", "", "", ""]);
    expect(rows[5]).toEqual(["", "", "", "", "", ""]);
    expect(rows[6]).toEqual(["", "", "", "", "", ""]);
  });

  it("duplicates, moves and hides every row of the range", async () => {
    await start();
    rectangle(1, 1, 2, 3);
    await context(1, 2);
    await action(/^Duplicate/);
    expect(data(11).map((row) => row[0])).toEqual([
      "R1",
      "R2",
      "R3",
      "R4",
      "R2",
      "R3",
      "R4",
      "R5",
      "R6",
      "R7",
      "R8",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    await context(1, 2);
    await action(/^Move rows 2–4$/);
    await act(async () =>
      fireEvent.click(screen.getByRole("menuitem", { name: "Move down one row" })),
    );
    expect(data(8).map((row) => row[0])).toEqual(["R1", "R5", "R2", "R3", "R4", "R6", "R7", "R8"]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    await context(1, 2);
    await action(/^Hide/);
    expect(screen.getByRole("button", { name: "Reveal hidden rows 2–4" })).toBeInTheDocument();
  });

  it("deletes every column of the range from the toolbar", async () => {
    await start();
    rectangle(1, 1, 2, 3);
    fireEvent.click(screen.getByRole("button", { name: "Column menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete columns B–C/ }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Delete 2 targets: B–C");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(data(1, 4)[0]).toEqual(["R1", "D1", "E1", "F1"]);
  });

  it("limits the target to stored rows", async () => {
    await start();
    rectangle(0, 6, 1, 4);
    fireEvent.click(screen.getByRole("button", { name: "Row menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete row/ }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Delete 2 targets: 7–8");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(data(7).map((row) => row[0])).toEqual(["R1", "R2", "R3", "R4", "R5", "R6", ""]);
  });

  it("leaves hidden rows inside the range alone", async () => {
    await start();
    selection("row", [2]);
    await context(-1, 2);
    await action(/^Hide/);
    // Visible rows 1..3 correspond to source rows 1, 3, 4 (A2..A5 with row 3 hidden).
    rectangle(0, 1, 1, 3);
    fireEvent.click(screen.getByRole("button", { name: "Row menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete row/ }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Delete 3 targets: 2, 4–5");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(data(5).map((row) => row[0])).toEqual(["R1", "R3", "R6", "R7", "R8"]);
  });

  it("still targets one row for a single cell", async () => {
    await start();
    rectangle(1, 4, 1, 1);
    fireEvent.click(screen.getByRole("button", { name: "Row menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete row/ }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Delete 1 targets: 5");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(data(7).map((row) => row[0])).toEqual(["R1", "R2", "R3", "R4", "R6", "R7", "R8"]);
  });

  it("does not offer to delete the other axis of a whole selection", async () => {
    await start();
    selection("column", [1]);
    fireEvent.click(screen.getByRole("button", { name: "Row menu" }));
    const rowDelete = screen.getByRole("menuitem", { name: /^Delete row/ });
    expect(rowDelete).toBeDisabled();
    expect(rowDelete).toHaveTextContent("Select rows first");
    fireEvent.keyDown(rowDelete, { key: "Escape" });

    selection("row", [2]);
    fireEvent.click(screen.getByRole("button", { name: "Column menu" }));
    const colDelete = screen.getByRole("menuitem", { name: /^Delete column/ });
    expect(colDelete).toBeDisabled();
    expect(colDelete).toHaveTextContent("Select columns first");
  });
});

describe("plain click on a row number", () => {
  it("asks the grid to replace the selection", async () => {
    await start();
    expect(grid().rowSelectionMode).toBe("auto");
  });

  it("keeps the row when the same number is pressed again", async () => {
    await start();
    const canvas = screen.getByTestId("canvas-boundary");
    act(() => grid().onMouseMove!(rowMarkerEvent(4, 0)));
    fireEvent.mouseDown(canvas, { button: 0 });
    selection("row", [4]);
    fireEvent.mouseUp(window, { button: 0 });

    act(() => grid().onMouseMove!(rowMarkerEvent(4, 0)));
    fireEvent.mouseDown(canvas, { button: 0 });
    selection("row", []);
    fireEvent.mouseUp(window, { button: 0 });
    expect([...grid().gridSelection!.rows]).toEqual([4]);
  });

  it("adds and removes rows with Ctrl", async () => {
    await start();
    const canvas = screen.getByTestId("canvas-boundary");
    act(() => grid().onMouseMove!(rowMarkerEvent(4, 0)));
    fireEvent.mouseDown(canvas, { button: 0 });
    selection("row", [4]);
    fireEvent.mouseUp(window, { button: 0 });

    act(() => grid().onMouseMove!(rowMarkerEvent(8, 0)));
    fireEvent.mouseDown(canvas, { button: 0, ctrlKey: true });
    selection("row", [4, 8]);
    fireEvent.mouseUp(window, { button: 0 });
    expect([...grid().gridSelection!.rows]).toEqual([4, 8]);

    act(() => grid().onMouseMove!(rowMarkerEvent(4, 0)));
    fireEvent.mouseDown(canvas, { button: 0, ctrlKey: true });
    selection("row", [8]);
    fireEvent.mouseUp(window, { button: 0 });
    expect([...grid().gridSelection!.rows]).toEqual([8]);
  });
});

describe("status bar totals of whole rows and columns", () => {
  const numericRows = (): CellValue[][] => [
    ["10", "1", "5"],
    ["20", "2", "5"],
    ["30", "3", "5"],
    ["40", "4", "5"],
  ];

  it("sums only the selected rows", async () => {
    await start(numericRows());
    selection("row", [0, 2]);
    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveTextContent("2×3 selected");
    expect(footer).toHaveTextContent("Total 54 / Avg 9 / Count 6 / Max 30 / Min 1");
  });

  it("sums only the selected columns", async () => {
    await start(numericRows());
    selection("column", [0, 2]);
    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveTextContent("4×2 selected");
    expect(footer).toHaveTextContent("Total 120 / Avg 15 / Count 8 / Max 40 / Min 5");
  });

  it("keeps the totals of adjacent rows", async () => {
    await start(numericRows());
    selection("row", [0, 1]);
    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveTextContent("2×3 selected");
    expect(footer.querySelector(".statusBar__stats")?.textContent).toMatch(/^Total 43/);
  });

  it("counts empty rows past the data", async () => {
    await start(numericRows());
    selection("row", [3, 4, 5]);
    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveTextContent("3×3 selected");
    expect(footer.querySelector(".statusBar__stats")?.textContent).toMatch(/^Total 49/);
  });

  it("counts the rows an insert selected", async () => {
    await start(numericRows());
    selection("row", [0, 1]);
    await context(-1, 1);
    await action(/below$/);
    expect(screen.getByRole("contentinfo")).toHaveTextContent("2×3 selected");
  });

  it("shows zero count on empty rows or columns for whole-axis selection", () => {
    const { rerender } = render(
      <StatusBar
        rows={[]}
        columnCount={1}
        selection={{ row: 0, col: 0 }}
        range={null}
        selectedColumnIndexes={[0]}
        meta={DEFAULT_META}
        isRowVisible={(row) => row >= 0}
      />,
    );
    expect(screen.getByRole("contentinfo")).toHaveTextContent("0×1 selected");

    rerender(
      <StatusBar
        rows={[[]]}
        columnCount={0}
        selection={{ row: 0, col: 0 }}
        range={null}
        selectedRowIndexes={[0]}
        meta={DEFAULT_META}
        isColumnVisible={() => true}
      />,
    );
    expect(screen.getByRole("contentinfo")).toHaveTextContent("1×0 selected");
  });

  it("handles unsorted and duplicate axis indexes in StatusBar", () => {
    render(
      <StatusBar
        rows={numericRows()}
        columnCount={3}
        selection={{ row: 0, col: 0 }}
        range={null}
        selectedRowIndexes={[2, 0, 2]}
        meta={DEFAULT_META}
      />,
    );
    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveTextContent("2×3 selected");
    expect(footer).toHaveTextContent("Total 54 / Avg 9 / Count 6 / Max 30 / Min 1");
  });
});

describe("F2 opens the cell at the end of its text", () => {
  it("lets the grid open a cell with F2", async () => {
    await start();
    expect(grid().keybindings).toMatchObject({
      paste: false,
      activateCell: " |Enter|shift+Enter|F2",
    });
  });

  it("gives its own editor after F2 only", async () => {
    await start();
    const canvas = screen.getByTestId("canvas-boundary");
    fireEvent.keyDown(canvas, { key: "F2" });
    expect(grid().provideEditor!(textCell("hello"))).toEqual({ editor: TextEditorAtEnd });
    fireEvent.keyDown(canvas, { key: "Enter" });
    expect(grid().provideEditor!(textCell("hello"))).toBeUndefined();
  });

  it("goes back to the grid's editor after a mouse press", async () => {
    await start();
    const canvas = screen.getByTestId("canvas-boundary");
    fireEvent.keyDown(canvas, { key: "F2" });
    fireEvent.mouseDown(canvas, { button: 0 });
    expect(grid().provideEditor!(textCell("hello"))).toBeUndefined();
  });

  it("goes back to the grid's editor after editing finishes", async () => {
    await start();
    const canvas = screen.getByTestId("canvas-boundary");
    fireEvent.keyDown(canvas, { key: "F2" });
    expect(grid().provideEditor!(textCell("hello"))).toEqual({ editor: TextEditorAtEnd });
    act(() => grid().onFinishedEditing?.(undefined, [0, 0]));
    expect(grid().provideEditor!(textCell("hello"))).toBeUndefined();
  });

  it("puts the caret after the last character", () => {
    render(
      <TextEditorAtEnd
        value={textCell("封筒 長3") as GridCell}
        onChange={vi.fn()}
        onFinishedEditing={vi.fn()}
        isHighlighted={true}
        target={{ x: 0, y: 0, width: 120, height: 28 }}
        forceEditMode={false}
        theme={getDefaultTheme()}
      />,
    );
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(input.selectionStart).toBe(5);
    expect(input.selectionEnd).toBe(5);
  });

  it("reports what was typed", () => {
    const onChange = vi.fn();
    render(
      <TextEditorAtEnd
        value={textCell("封筒 長3") as GridCell}
        onChange={onChange}
        onFinishedEditing={vi.fn()}
        isHighlighted={true}
        target={{ x: 0, y: 0, width: 120, height: 28 }}
        forceEditMode={false}
        theme={getDefaultTheme()}
      />,
    );
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "封筒 長4" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: GridCellKind.Text,
        data: "封筒 長4",
      }),
    );
  });
});
