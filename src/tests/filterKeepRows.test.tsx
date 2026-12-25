import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CompactSelection,
  GridCellKind,
  type DataEditorProps,
} from "@glideapps/glide-data-grid";
import App from "../App";
import { GRID_PALETTES } from "../lib/gridTheme";
import { setLocale } from "../lib/i18n";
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
    DataEditor: React.forwardRef((props: DataEditorProps, ref) => {
      harness.grid = props;
      const canvas = React.useRef<HTMLButtonElement>(null);
      React.useImperativeHandle(ref, () => ({
        scrollTo: vi.fn(),
        getBounds: () => harness.bounds,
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

const sampleRows = (): CellValue[][] => [
  ["品名", "分類", "数量"],
  ["ノート", "文具", "30"],
  ["封筒", "紙", "20"],
  ["ペン", "文具", "10"],
  ["のり", "文具", "15"],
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

const edit = (target: [number, number], value: string) =>
  act(() =>
    grid().onCellEdited!(target, {
      kind: GridCellKind.Text,
      data: value,
      displayData: value,
      allowOverlay: true,
    }),
  );

const start = async (theme: "light" | "dark" = "light") => {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({ ...DEFAULT_SETTINGS, locale: "en", useHeaderRow: true, theme }),
  );
  harness.fixture = sampleRows();
  render(<App />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open sample" })));
};

const filterOutPaper = async () => {
  await context(1, 0, true);
  await action(/^Filter by B/);
  fireEvent.click(screen.getByRole("checkbox", { name: "紙" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
};

beforeEach(() => {
  harness.grid = null;
  harness.saved = [];
  harness.bounds = { x: 30, y: 30, width: 120, height: 28 };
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

describe("rows edited while a filter is on", () => {
  it("keeps the row and the selection in place", async () => {
    await start();
    await filterOutPaper();
    rectangle(1, 1);
    edit([1, 1], "雑貨");
    expect(cell(0, 1)).toBe("ノート");
    expect(cell(1, 1)).toBe("雑貨");
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("B2");
  });

  it("keeps rows typed below the filtered rows", async () => {
    await start();
    await filterOutPaper();
    edit([0, 5], "クリップ");
    expect(cell(0, 5)).toBe("クリップ");
    expect(screen.getByRole("contentinfo")).toHaveTextContent("6/7 rows shown × 3 cols");
  });

  it("goes back and forth with undo and redo", async () => {
    await start();
    await filterOutPaper();
    edit([1, 1], "雑貨");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(cell(1, 1)).toBe("文具");
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(cell(0, 1)).toBe("ノート");
    expect(cell(1, 1)).toBe("雑貨");
  });

  it("stays with its tab", async () => {
    await start();
    await filterOutPaper();
    edit([1, 1], "雑貨");
    fireEvent.click(screen.getByRole("button", { name: "New sheet" }));
    const tabs = within(screen.getByRole("tablist")).getAllByRole("tab");
    fireEvent.click(tabs[0]!);
    expect(cell(0, 1)).toBe("ノート");
  });

  it("follows a sort", async () => {
    await start();
    await filterOutPaper();
    edit([1, 1], "雑貨");
    await context(2, 0, true);
    await action(/^Sort by C 数量$/);
    await act(async () =>
      fireEvent.click(screen.getByRole("menuitem", { name: /^Sort ascending/ })),
    );
    expect([cell(0, 0), cell(0, 1), cell(0, 2), cell(0, 3)]).toEqual([
      "品名",
      "ペン",
      "のり",
      "ノート",
    ]);
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("C3");
  });

  it("keeps a row changed by Replace", async () => {
    await start();
    await filterOutPaper();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), {
      target: { value: "文具" },
    });
    fireEvent.change(searchControls.getByRole("textbox", { name: "Replace" }), {
      target: { value: "雑貨" },
    });
    fireEvent.click(searchControls.getByRole("button", { name: "Replace" }));
    expect(cell(0, 3)).toBe("のり");
    expect(cell(1, 3)).toBe("雑貨");
  });

  it("lets the row go when the filter is applied again", async () => {
    await start();
    await filterOutPaper();
    edit([1, 1], "雑貨");
    await context(1, 0, true);
    await action(/^Edit the filter on B/);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(cell(0, 1)).toBe("ペン");
  });

  it("saves every row whatever is kept", async () => {
    await start();
    await filterOutPaper();
    edit([1, 1], "雑貨");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(harness.saved).toHaveLength(5);
    expect(harness.saved[2]).toEqual(["封筒", "紙", "20"]);
  });
});

describe("how a kept row looks", () => {
  it("dims the text of a kept row in the light theme", async () => {
    await start("light");
    await filterOutPaper();
    edit([1, 1], "雑貨");
    expect(grid().getRowThemeOverride!(1)?.textDark).toBe(GRID_PALETTES.light.textMuted);
    expect(grid().getRowThemeOverride!(2)).toBeUndefined();
  });

  it("dims the text of a kept row in the dark theme", async () => {
    await start("dark");
    await filterOutPaper();
    edit([1, 1], "雑貨");
    expect(grid().getRowThemeOverride!(1)?.textDark).toBe(GRID_PALETTES.dark.textMuted);
  });

  it("goes back to normal when the value matches again", async () => {
    await start("light");
    await filterOutPaper();
    edit([1, 1], "雑貨");
    edit([1, 1], "文具");
    const override = grid().getRowThemeOverride!(1);
    expect(override?.textDark).toBeUndefined();
    expect(override?.bgCell).toBe(GRID_PALETTES.light.zebra);
  });
});

describe("filtering again from the status bar", () => {
  const setupKeptRow = async () => {
    await start();
    await filterOutPaper();
    rectangle(1, 1);
    edit([1, 1], "雑貨");
  };

  it("hides the kept row and comes back with one undo", async () => {
    await setupKeptRow();
    const button = screen.getByRole("button", {
      name: "1 rows no longer match the filter / Filter again",
    });
    fireEvent.click(button);
    expect(cell(0, 1)).toBe("ペン");
    expect(screen.queryByRole("button", { name: /Filter again/ })).toBeNull();
    expect(screen.getByTestId("canvas-boundary")).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(cell(0, 1)).toBe("ノート");
    expect(
      screen.getByRole("button", {
        name: "1 rows no longer match the filter / Filter again",
      }),
    ).toBeInTheDocument();
  });

  it("moves to the next data row, not to the header", async () => {
    await setupKeptRow();
    fireEvent.click(
      screen.getByRole("button", {
        name: "1 rows no longer match the filter / Filter again",
      }),
    );
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("B4");
  });

  it("takes the button away when the value matches again", async () => {
    await setupKeptRow();
    edit([1, 1], "文具");
    expect(screen.queryByRole("button", { name: /Filter again/ })).toBeNull();
    expect(cell(0, 1)).toBe("ノート");
  });

  it("does not count a kept row the user hid", async () => {
    await setupKeptRow();
    await context(-1, 1);
    await action(/^Hide/);
    expect(screen.queryByRole("button", { name: /Filter again/ })).toBeNull();
  });

  it("does not land on the header when a filter hides the selected row", async () => {
    await start();
    await context(2, 0, true);
    await action(/^Filter by C/);
    fireEvent.click(screen.getByRole("checkbox", { name: "15" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("C4");
  });

  it("collapses a range that includes a kept row instead of clamping onto the header", async () => {
    await setupKeptRow();
    // Visible rows are [0 (header), 1 (kept B2), 3 (ペン B4), 4 (のり B5)].
    // Drag upward from C4 (visible [2, 2]) to B2 (visible [1, 1]): active cell is matching row 3, range starts on kept row 1.
    act(() =>
      grid().onGridSelectionChange!({
        rows: CompactSelection.empty(),
        columns: CompactSelection.empty(),
        current: {
          cell: [2, 2],
          range: { x: 1, y: 1, width: 2, height: 2 },
          rangeStack: [],
        },
      }),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "1 rows no longer match the filter / Filter again",
      }),
    );
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("C4");
    expect(grid().gridSelection?.current?.range).toEqual({ x: 2, y: 1, width: 1, height: 1 });
  });
});
