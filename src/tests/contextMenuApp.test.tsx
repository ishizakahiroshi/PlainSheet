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
  bounds: { x: 30, y: 30, width: 120, height: 28 },
  getBounds: vi.fn<
    (col: number, row: number) => { x: number; y: number; width: number; height: number }
  >(() => ({ x: 30, y: 30, width: 120, height: 28 })),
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
        getBounds: (col: number, row: number) => harness.getBounds(col, row),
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
    loadSample: () => options.loadData(harness.fixture, { fileName: "synthetic.csv" }),
    openFile: vi.fn(),
    saveFile: vi.fn(),
    saveAs: vi.fn(),
    loadPath: vi.fn(),
  }),
}));

const sampleRows = (): CellValue[][] => [
  ["品名", "分類", "数量"],
  ["ノート", "文具", "30"],
  ["封筒", "紙", "20"],
  ["ペン", "文具", "10"],
  ["のり", "文具", "15"],
  ["付箋", "紙", "25"],
];

const grid = () => harness.grid!;

const cell = (col: number, row: number) => {
  const value = grid().getCellContent([col, row]);
  return value.kind === GridCellKind.Text ? value.data : "";
};

const rectangle = (x: number, y: number, width = 1, height = 1) =>
  act(() =>
    grid().onGridSelectionChange!({
      rows: CompactSelection.empty(),
      columns: CompactSelection.empty(),
      current: { cell: [x, y], range: { x, y, width, height }, rangeStack: [] },
    }),
  );

const selectAxis = (axis: "row" | "column", indexes: number[]) =>
  act(() => {
    let selected = CompactSelection.empty();
    for (const index of indexes) selected = selected.add(index);
    grid().onGridSelectionChange!({
      rows: axis === "row" ? selected : CompactSelection.empty(),
      columns: axis === "column" ? selected : CompactSelection.empty(),
    });
  });

const context = async (col: number, row: number, header = false, x = 25, y = 25, height = 28) => {
  await act(async () => {
    const event = { preventDefault: vi.fn(), bounds: { x, y, width: 120, height } };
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
  });
};

const start = async () => {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({ ...DEFAULT_SETTINGS, locale: "en", useHeaderRow: true }),
  );
  harness.fixture = sampleRows();
  render(<App />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open sample" })));
};

const filterByStationery = async () => {
  await act(async () => {
    grid().onHeaderMenuClick!(1, { x: 10, y: 10, width: 120, height: 44 });
  });
  fireEvent.click(screen.getByRole("checkbox", { name: "紙" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
};

beforeEach(() => {
  harness.grid = null;
  harness.bounds = { x: 30, y: 30, width: 120, height: 28 };
  harness.getBounds = vi.fn(() => harness.bounds);
  localStorage.clear();
  setLocale("en");
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1200 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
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

describe("three-section context menu", () => {
  it("names the rows and columns it acts on", async () => {
    await start();
    rectangle(1, 1, 2, 3);
    await context(1, 2);
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Duplicate rows 2–4" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Insert 3 rows above" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Delete rows 2–4" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Columns B–C" })).toBeInTheDocument();
    expect(within(menu).getAllByRole("separator")).toHaveLength(2);
  });

  it("lists separate rows", async () => {
    await start();
    selectAxis("row", [1, 3, 5]);
    await context(-1, 3);
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Hide rows 2, 4, 6" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Delete rows 2, 4, 6" })).toBeInTheDocument();
  });

  it("acts on the columns from a cell", async () => {
    await start();
    rectangle(1, 1, 2, 3);
    await context(1, 2);
    fireEvent.click(screen.getByRole("menuitem", { name: "Columns B–C" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Hide columns B–C" }));
    expect(grid().columns.slice(0, 2).map((column) => column.title)).toEqual(["A 品名", "D"]);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(grid().columns.slice(0, 3).map((column) => column.title)).toEqual([
      "A 品名",
      "B 分類",
      "C 数量",
    ]);
  });

  it("sorts and filters from a cell", async () => {
    await start();
    await context(2, 2);
    fireEvent.click(screen.getByRole("menuitem", { name: "Sort by C 数量" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Sort ascending/ }));
    expect(cell(0, 1)).toBe("ペン");

    await context(2, 2);
    fireEvent.click(screen.getByRole("menuitem", { name: "Filter by C 数量…" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: "30" })).toBeInTheDocument();
  });

  it("shows the keys on the right", async () => {
    await start();
    await context(1, 1);
    const cut = screen.getByRole("menuitem", { name: /^Cut/ });
    expect(cut).toHaveTextContent("Ctrl+X");
    expect(cut).toHaveAttribute("aria-keyshortcuts", "Control+X");
  });

  it("says once that a filter is on", async () => {
    await start();
    await filterByStationery();
    await context(0, 1);
    const menu = screen.getByRole("menu");
    const matches = menu.textContent?.match(/Filter on\. Only shown rows are affected: 1\./g) ?? [];
    expect(matches).toHaveLength(1);
    const dup = within(menu).getByRole("menuitem", { name: /^Duplicate row 2/ });
    expect(dup).toBeDisabled();
    expect(dup).toHaveTextContent("Not while filtered");
    expect(within(menu).getByRole("menuitem", { name: /^Clear contents/ })).toBeEnabled();
  });

  it("offers only what works outside the data", async () => {
    await start();
    await context(4, 19);
    const menu = screen.getByRole("menu");
    expect(menu).toHaveTextContent(
      "Outside the data: you can only insert, or paste right next to the data.",
    );
    expect(within(menu).getByRole("menuitem", { name: "Insert 1 row above" })).toBeEnabled();
    const del = within(menu).getByRole("menuitem", { name: /^Delete row 20/ });
    expect(del).toBeDisabled();
    expect(del).toHaveTextContent("No data here");
    const paste = within(menu).getByRole("menuitem", { name: /^Paste/ });
    expect(paste).toBeDisabled();
    expect(paste.querySelector(".menu__reason")?.textContent).toMatch(/^Paste into existing data/);
  });

  it("removes the filter of the clicked column", async () => {
    await start();
    await filterByStationery();
    await context(1, 0, true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove the filter on B 分類" }));
    expect(screen.getByRole("contentinfo")).toHaveTextContent("6 rows × 3 cols");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("contentinfo")).toHaveTextContent("4/6 rows shown × 3 cols");
  });

  it("freezes up to the clicked column", async () => {
    await start();
    await context(1, 0, true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Freeze columns A–B" }));
    expect(grid().freezeColumns).toBe(2);

    await context(1, 0, true);
    expect(screen.getByRole("menuitem", { name: "Unfreeze" })).toBeInTheDocument();
  });
});

describe("small viewports and keyboard navigation", () => {
  it("fits a window of 760 by 520", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 760 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 520 });
    const originalRect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.getAttribute("role") === "menu") {
        if (this.closest(".menu__submenu")) {
          return {
            left: 0,
            top: 0,
            right: 220,
            bottom: 200,
            width: 220,
            height: 200,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          } as DOMRect;
        }
        return {
          left: 0,
          top: 0,
          right: 300,
          bottom: 480,
          width: 300,
          height: 480,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (this.getAttribute("aria-haspopup") === "menu") {
        return {
          left: 448,
          right: 740,
          top: 300,
          bottom: 328,
          width: 292,
          height: 28,
          x: 448,
          y: 300,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return originalRect.call(this);
    });

    await start();
    await context(1, 2, false, 700, 500, 0);
    const parentMenu = screen.getByRole("menu");
    expect(parentMenu.style.left).toBe("400px");
    expect(parentMenu.style.top).toBe("20px");

    fireEvent.click(screen.getByRole("menuitem", { name: /^Column/ }));
    const menus = screen.getAllByRole("menu");
    expect(menus).toHaveLength(2);
    expect(menus[1]!.style.left).toBe("228px");
    expect(menus[1]!.style.top).toBe("300px");
  });

  it("reaches the last item with the keyboard", async () => {
    await start();
    await context(1, 1);
    const menu = screen.getByRole("menu");
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(within(menu).getByRole("menuitem", { name: /^Filter by/ })).toHaveFocus();

    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(within(menu).getByRole("menuitem", { name: /^Copy/ })).toHaveFocus();
  });
});

describe("keyboard open position and focus return", () => {
  it("opens beside what is selected", async () => {
    await start();
    const canvas = screen.getByTestId("canvas-boundary");

    rectangle(2, 3);
    harness.getBounds.mockClear();
    fireEvent.keyDown(canvas, { key: "F10", shiftKey: true });
    expect(harness.getBounds).toHaveBeenCalledWith(2, 3);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    selectAxis("row", [3, 4]);
    harness.getBounds.mockClear();
    fireEvent.keyDown(canvas, { key: "F10", shiftKey: true });
    expect(harness.getBounds).toHaveBeenCalledWith(0, 3);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    selectAxis("column", [1]);
    harness.getBounds.mockClear();
    fireEvent.keyDown(canvas, { key: "F10", shiftKey: true });
    expect(harness.getBounds).toHaveBeenCalledWith(1, -1);
  });

  it("stays over the grid when the cell is scrolled away", async () => {
    const originalRect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains("glideSheet")) {
        return {
          left: 0,
          top: 100,
          right: 600,
          bottom: 500,
          width: 600,
          height: 400,
          x: 0,
          y: 100,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return originalRect.call(this);
    });
    harness.bounds = { x: 30, y: -400, width: 120, height: 28 };

    await start();
    fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "F10", shiftKey: true });
    const menu = screen.getByRole("menu");
    expect(menu.style.top).toBe("144px");
    expect(menu.style.left).toBe("30px");
  });

  it("keeps the browser menu away", async () => {
    await start();
    await context(1, 1);
    expect(fireEvent.contextMenu(screen.getByRole("menu"))).toBe(false);
  });

  it("gives the keyboard back after Escape and after an action", async () => {
    await start();
    const canvas = screen.getByTestId("canvas-boundary");
    rectangle(2, 3);
    act(() => canvas.focus());
    fireEvent.keyDown(canvas, { key: "F10", shiftKey: true });
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(canvas).toHaveFocus();

    fireEvent.keyDown(canvas, { key: "F10", shiftKey: true });
    fireEvent.click(screen.getByRole("menuitem", { name: "Hide row 4" }));
    expect(canvas).toHaveFocus();
  });

  it("gives the keyboard to the grid when it came from the filter window", async () => {
    await start();
    const canvas = screen.getByTestId("canvas-boundary");
    await act(async () => {
      grid().onHeaderMenuClick!(1, { x: 10, y: 10, width: 120, height: 44 });
    });
    fireEvent.click(screen.getByRole("button", { name: "Open the column menu" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(canvas).toHaveFocus();
  });
});
