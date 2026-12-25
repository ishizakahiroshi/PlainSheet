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
  scrollTo: vi.fn(),
  bounds: { x: 30, y: 30, width: 120, height: 28 },
}));

vi.mock("@glideapps/glide-data-grid", async (original) => {
  const actual = await original<typeof import("@glideapps/glide-data-grid")>();
  return {
    ...actual,
    DataEditor: React.forwardRef((props: DataEditorProps, ref) => {
      harness.grid = props;
      React.useImperativeHandle(ref, () => ({
        scrollTo: harness.scrollTo,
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
    saveFile: vi.fn(),
    saveAs: vi.fn(),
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

const edit = (target: [number, number], value: string) =>
  act(() =>
    grid().onCellEdited!(target, {
      kind: GridCellKind.Text,
      data: value,
      displayData: value,
      allowOverlay: true,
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

const jumpTo = (address: string) => {
  const nameBox = screen.getByRole("textbox", { name: "Name box" });
  fireEvent.change(nameBox, { target: { value: address } });
  fireEvent.keyDown(nameBox, { key: "Enter" });
};

const start = async (fixture = originalRows()) => {
  harness.fixture = fixture;
  render(<App />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open sample" })));
  harness.scrollTo.mockClear();
};

beforeEach(() => {
  harness.grid = null;
  harness.scrollTo.mockClear();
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

describe("the view moves only on a search or a jump", () => {
  it("scrolls once for a jump and stays while rows are added", async () => {
    await start();
    jumpTo("B2");
    expect(harness.scrollTo).toHaveBeenCalledTimes(1);
    expect(harness.scrollTo).toHaveBeenLastCalledWith(1, 1);

    edit([0, 8], "x");
    expect(harness.scrollTo).toHaveBeenCalledTimes(1);
  });

  it("stays after undo", async () => {
    await start();
    jumpTo("B2");
    edit([0, 8], "x");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(harness.scrollTo).toHaveBeenCalledTimes(1);
  });

  it("scrolls again for the same address", async () => {
    await start();
    jumpTo("B2");
    jumpTo("B2");
    expect(harness.scrollTo).toHaveBeenCalledTimes(2);
  });

  it("stays when a column is hidden or a tab changes", async () => {
    await start();
    jumpTo("B2");
    await context(3, 0, true);
    await action(/^Hide/);
    fireEvent.click(screen.getByRole("button", { name: "New sheet" }));
    const tabs = within(screen.getByRole("tablist")).getAllByRole("tab");
    fireEvent.click(tabs[0]!);
    expect(harness.scrollTo).toHaveBeenCalledTimes(1);
  });

  it("scrolls to a match and stays while rows are added", async () => {
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), {
      target: { value: "B3" },
    });
    const count = harness.scrollTo.mock.calls.length;
    expect(count).toBeGreaterThan(0);
    expect(harness.scrollTo).toHaveBeenLastCalledWith(1, 2);

    edit([0, 8], "x");
    fireEvent.click(searchControls.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(harness.scrollTo).toHaveBeenCalledTimes(count);
  });

  it("stays when an edit removes the current match", async () => {
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), {
      target: { value: "B" },
    });
    fireEvent.click(searchControls.getByRole("button", { name: "Previous" }));
    const count = harness.scrollTo.mock.calls.length;

    edit([1, 7], "x");
    expect(harness.scrollTo).toHaveBeenCalledTimes(count);
    expect(searchControls.getByText(/1\s*\/\s*7/)).toBeInTheDocument();
  });

  it("reveals a hidden row and scrolls to it once", async () => {
    await start();
    await context(-1, 1);
    await action(/^Hide/);
    const count = harness.scrollTo.mock.calls.length;

    jumpTo("A2");
    expect(harness.scrollTo).toHaveBeenCalledTimes(count + 1);
    expect(harness.scrollTo).toHaveBeenLastCalledWith(0, 1);
  });
});
