import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CompactSelection,
  GridCellKind,
  type DataEditorProps,
} from "@glideapps/glide-data-grid";
import App from "../App";
import { setLocale } from "../lib/i18n";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";
import type { CellValue } from "../types/sheet";

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
  fixture: [] as CellValue[][],
}));

vi.mock("@glideapps/glide-data-grid", async (original) => {
  const actual = await original<typeof import("@glideapps/glide-data-grid")>();
  return {
    ...actual,
    DataEditor: React.forwardRef((props: DataEditorProps, ref) => {
      harness.grid = props;
      const canvas = React.useRef<HTMLButtonElement>(null);
      React.useImperativeHandle(ref, () => ({
        scrollTo: vi.fn(),
        getBounds: () => ({ x: 30, y: 30, width: 120, height: 28 }),
        focus: () => canvas.current?.focus(),
      }));
      return (
        <button ref={canvas} data-testid="canvas-boundary">
          Test canvas boundary
        </button>
      );
    }),
  };
});

vi.mock("../hooks/useFile", () => ({
  isTauriRuntime: () => false,
  useFile: (options: { loadData: (rows: CellValue[][], meta: object) => void }) => ({
    loadSample: () => options.loadData(harness.fixture, { fileName: "items.csv" }),
    openFile: vi.fn(),
    saveFile: vi.fn(),
    saveAs: vi.fn(),
    loadPath: vi.fn(),
  }),
}));

const sampleRows = (): CellValue[][] => [
  ["品名", "数量"],
  ["ノート", "30"],
  ["ペン", "5"],
];

const grid = () => harness.grid!;

const cell = (col: number, row: number) => {
  const value = grid().getCellContent([col, row]);
  return value.kind === GridCellKind.Text ? value.data : "";
};

const selectCell = (col: number, row: number) =>
  act(() =>
    grid().onGridSelectionChange!({
      rows: CompactSelection.empty(),
      columns: CompactSelection.empty(),
      current: { cell: [col, row], range: { x: col, y: row, width: 1, height: 1 }, rangeStack: [] },
    }),
  );

const selectRange = (x: number, y: number, width: number, height: number) =>
  act(() =>
    grid().onGridSelectionChange!({
      rows: CompactSelection.empty(),
      columns: CompactSelection.empty(),
      current: { cell: [x, y], range: { x, y, width, height }, rangeStack: [] },
    }),
  );

const selectWholeRows = (indexes: number[]) =>
  act(() => {
    let rows = CompactSelection.empty();
    for (const index of indexes) rows = rows.add(index);
    grid().onGridSelectionChange!({
      rows,
      columns: CompactSelection.empty(),
    });
  });

const start = async () => {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({ ...DEFAULT_SETTINGS, locale: "en", useHeaderRow: true }),
  );
  harness.fixture = sampleRows();
  render(<App />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open sample" })));
};

beforeEach(() => {
  harness.grid = null;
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
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("toolbar data tools", () => {
  it("sorts by the selected column", async () => {
    await start();
    selectCell(1, 1);
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Sort ascending/ }));
    expect([cell(0, 1), cell(1, 1)]).toEqual(["ペン", "5"]);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect([cell(0, 1), cell(1, 1)]).toEqual(["ノート", "30"]);
  });

  it("names the column it will sort", async () => {
    await start();
    selectCell(1, 1);
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    expect(screen.getByRole("menu")).toHaveTextContent("Column B 数量");
  });

  it("names the rows and columns in the toolbar menus", async () => {
    await start();
    selectRange(0, 1, 2, 2);
    fireEvent.click(screen.getByRole("button", { name: "Row menu" }));
    const rowMenu = screen.getByRole("menu");
    expect(within(rowMenu).getByRole("menuitem", { name: "Insert 2 rows above" })).toBeInTheDocument();
    expect(within(rowMenu).getByRole("menuitem", { name: "Delete rows 2–3" })).toBeInTheDocument();
    fireEvent.keyDown(rowMenu, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: "Column menu" }));
    const colMenu = screen.getByRole("menu");
    expect(
      within(colMenu).getByRole("menuitem", { name: "Insert 2 columns to the left" }),
    ).toBeInTheDocument();
    expect(within(colMenu).getByRole("menuitem", { name: "Delete columns A–B" })).toBeInTheDocument();
  });

  it("opens the filter for the selected column and closes it with the same button", async () => {
    await start();
    selectCell(1, 1);
    const filterButton = screen.getByRole("button", { name: "Filter" });
    fireEvent.click(filterButton);
    expect(screen.getByRole("checkbox", { name: "30" })).toBeInTheDocument();

    fireEvent.pointerDown(filterButton);
    fireEvent.click(filterButton);
    expect(screen.queryByRole("dialog", { name: "Filter" })).toBeNull();
  });

  it("freezes up to the selection and unfreezes", async () => {
    await start();
    selectRange(0, 0, 2, 2);
    const freeze = screen.getByRole("button", { name: "Freeze" });
    fireEvent.click(freeze);
    expect(grid().freezeColumns).toBe(2);
    expect(freeze).toHaveAttribute("aria-pressed", "true");
    expect(document.title.startsWith("●")).toBe(false);

    fireEvent.click(freeze);
    expect(grid().freezeColumns).toBe(0);
    expect(freeze).toHaveAttribute("aria-pressed", "false");
  });

  it("uses the first column for whole rows", async () => {
    await start();
    selectWholeRows([1]);
    fireEvent.click(screen.getByRole("button", { name: "Freeze" }));
    expect(grid().freezeColumns).toBe(1);
  });

  it("says why outside the data", async () => {
    await start();
    selectCell(3, 1);
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    expect(screen.getByRole("status")).toHaveTextContent("Select existing data");
    expect(screen.queryByRole("dialog", { name: "Filter" })).toBeNull();
  });
});

describe("toolbar focus return and typing after insert", () => {
  it("selects the new row's first cell so typing works", async () => {
    await start();
    selectCell(1, 1);
    const insertRow = screen.getByRole("button", { name: "Insert row" });
    insertRow.focus();
    fireEvent.click(insertRow);

    expect(grid().gridSelection?.current?.cell).toEqual([0, 2]);
    expect([...grid().gridSelection!.rows]).toEqual([]);
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("A3");
    expect(screen.getByTestId("canvas-boundary")).toHaveFocus();
  });

  it("keeps the row when a column is added", async () => {
    await start();
    selectCell(1, 1);
    const insertCol = screen.getByRole("button", { name: "Insert column" });
    insertCol.focus();
    fireEvent.click(insertCol);

    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("C2");
    expect(screen.getByTestId("canvas-boundary")).toHaveFocus();
  });

  it("gives the keyboard back after undo, sort, freeze and copy", async () => {
    await start();
    selectCell(1, 1);
    const canvas = screen.getByTestId("canvas-boundary");

    const sortButton = screen.getByRole("button", { name: "Sort" });
    sortButton.focus();
    fireEvent.click(sortButton);
    fireEvent.click(screen.getByRole("menuitem", { name: /^Sort ascending/ }));
    expect(canvas).toHaveFocus();

    const undoButton = screen.getByRole("button", { name: "Undo" });
    undoButton.focus();
    fireEvent.click(undoButton);
    expect(canvas).toHaveFocus();

    const freezeButton = screen.getByRole("button", { name: "Freeze" });
    freezeButton.focus();
    fireEvent.click(freezeButton);
    expect(canvas).toHaveFocus();

    const copyButton = screen.getByRole("button", { name: "AI copy" });
    copyButton.focus();
    await act(async () => {
      fireEvent.click(copyButton);
    });
    expect(canvas).toHaveFocus();
  });

  it("gives the keyboard back after a delete but not after Cancel", async () => {
    await start();
    selectCell(1, 1);
    const rowMenuButton = screen.getByRole("button", { name: "Row menu" });
    rowMenuButton.focus();
    fireEvent.click(rowMenuButton);
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete row/ }));

    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(rowMenuButton).toHaveFocus();

    fireEvent.click(rowMenuButton);
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete row/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(screen.getByTestId("canvas-boundary")).toHaveFocus();
  });

  it("gives the keyboard back when a filter is applied", async () => {
    await start();
    selectCell(1, 1);
    const filterButton = screen.getByRole("button", { name: "Filter" });
    filterButton.focus();
    fireEvent.click(filterButton);
    fireEvent.keyDown(screen.getByRole("searchbox", { name: "Search values" }), { key: "Escape" });
    expect(filterButton).toHaveFocus();

    fireEvent.click(filterButton);
    fireEvent.click(screen.getByRole("checkbox", { name: "30" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByTestId("canvas-boundary")).toHaveFocus();
  });
});
