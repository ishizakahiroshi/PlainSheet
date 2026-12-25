import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CompactSelection,
  GridCellKind,
  type DataEditorProps,
} from "@glideapps/glide-data-grid";
import App from "../App";
import { FilterPopover } from "../components/FilterPopover";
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
    loadSample: () => options.loadData(harness.fixture, { fileName: "synthetic.csv" }),
    openFile: vi.fn(),
    saveFile: vi.fn(),
    saveAs: vi.fn(),
    loadPath: vi.fn(),
  }),
}));

const popoverRows: CellValue[][] = [
  ["品名", "分類"],
  ["ノート", "文具"],
  ["封筒", "紙"],
  ["ペン", "文具"],
  ["のり", ""],
];

const appRows = (): CellValue[][] => [
  ["品名", "分類", "数量"],
  ["ノート", "文具", "30"],
  ["封筒", "紙", "20"],
  ["ペン", "文具", "10"],
  ["のり", "文具", "15"],
];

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
  setLocale("ja");
  vi.restoreAllMocks();
});

describe("FilterPopover standalone", () => {
  function renderPopover(overrides: Partial<React.ComponentProps<typeof FilterPopover>> = {}) {
    const onApply = vi.fn();
    const onClose = vi.fn();
    render(
      <FilterPopover
        state={{ col: 1, x: 20, y: 20 }}
        rows={popoverRows}
        selected={null}
        headerRow={true}
        columnNames={["品名", "分類"]}
        onApply={onApply}
        onClose={onClose}
        {...overrides}
      />,
    );
    return { onApply, onClose };
  }

  it("Enter filters by the typed value", () => {
    const { onApply, onClose } = renderPopover();
    const input = screen.getByRole("searchbox", { name: "Search values" });
    fireEvent.change(input, { target: { value: "文具" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onApply).toHaveBeenCalledWith(1, new Set(["文具"]));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("the button names what it filters by", () => {
    renderPopover();
    expect(screen.getByRole("button", { name: "Apply" })).toBeInTheDocument();
    const input = screen.getByRole("searchbox", { name: "Search values" });
    fireEvent.change(input, { target: { value: "文具" } });
    expect(screen.getByRole("button", { name: "Filter by “文具”" })).toBeInTheDocument();
  });

  it("shows how many rows hold each value", () => {
    renderPopover();
    const checkbox = screen.getByRole("checkbox", { name: "文具" });
    const row = checkbox.closest("label");
    expect(row?.querySelector(".filterPopover__count")?.textContent).toBe("2");
  });

  it("blanks have shortcuts", () => {
    const first = renderPopover();
    fireEvent.click(screen.getByRole("button", { name: "Without blanks" }));
    expect(first.onApply).toHaveBeenCalledWith(1, new Set(["文具", "紙"]));
    cleanup();

    const second = renderPopover();
    fireEvent.click(screen.getByRole("button", { name: "Blanks only" }));
    expect(second.onApply).toHaveBeenCalledWith(1, new Set([""]));
  });

  it("does not filter while composing", () => {
    setLocale("ja");
    const { onApply } = renderPopover();
    const input = screen.getByRole("searchbox", { name: "値を検索" });
    fireEvent.change(input, { target: { value: "文具" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onApply).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("nothing matches", () => {
    const { onApply } = renderPopover();
    const input = screen.getByRole("searchbox", { name: "Search values" });
    fireEvent.change(input, { target: { value: "無い値" } });
    const apply = screen.getByRole("button", { name: "Apply" });
    expect(apply).toBeDisabled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onApply).not.toHaveBeenCalled();
  });

  it("adds to the current filter", () => {
    const { onApply } = renderPopover({ selected: new Set(["文具"]) });
    const input = screen.getByRole("searchbox", { name: "Search values" });
    fireEvent.change(input, { target: { value: "紙" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Add to the current filter" }));
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onApply).toHaveBeenCalledWith(1, new Set(["文具", "紙"]));
  });
});

describe("FilterPopover and blocked-action notices in App", () => {
  const grid = () => harness.grid!;

  const cell = (col: number, row: number) => {
    const value = grid().getCellContent([col, row]);
    return value.kind === GridCellKind.Text ? value.data : "";
  };

  async function startApp() {
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, locale: "en", useHeaderRow: true }),
    );
    harness.fixture = appRows();
    render(<App />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open sample" })));
  }

  it("the header arrow opens the filter of that column", async () => {
    await startApp();
    act(() => grid().onHeaderMenuClick!(1, { x: 10, y: 10, width: 120, height: 44 }));
    const dialogs = screen.getAllByRole("dialog", { name: "Filter" });
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0]).toHaveTextContent("Filter by B 分類");
  });

  it("the toolbar opens the filter of the current column", async () => {
    await startApp();
    act(() =>
      grid().onGridSelectionChange!({
        rows: CompactSelection.empty(),
        columns: CompactSelection.empty(),
        current: { cell: [2, 1], range: { x: 2, y: 1, width: 1, height: 1 }, rangeStack: [] },
      }),
    );
    const filterButton = screen.getByRole("button", { name: "Filter" });
    fireEvent.click(filterButton);
    expect(screen.getByRole("dialog", { name: "Filter" })).toHaveTextContent("Filter by C 数量");

    fireEvent.pointerDown(filterButton);
    fireEvent.click(filterButton);
    expect(screen.queryAllByRole("dialog", { name: "Filter" })).toHaveLength(0);
  });

  it("sorts from the filter window", async () => {
    await startApp();
    act(() => grid().onHeaderMenuClick!(2, { x: 10, y: 10, width: 120, height: 44 }));
    fireEvent.click(screen.getByRole("button", { name: /^Sort ascending/ }));
    expect(screen.queryByRole("dialog", { name: "Filter" })).toBeNull();
    expect(cell(0, 1)).toBe("ペン");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(cell(0, 1)).toBe("ノート");
  });

  it("reaches the column menu", async () => {
    await startApp();
    act(() => grid().onHeaderMenuClick!(1, { x: 10, y: 10, width: 120, height: 44 }));
    fireEvent.click(screen.getByRole("button", { name: "Open the column menu" }));
    expect(screen.queryAllByRole("dialog", { name: "Filter" })).toHaveLength(0);
    expect(screen.getAllByRole("menu")).toHaveLength(1);
  });

  it("names the filtered column in the status bar", async () => {
    await startApp();
    act(() => grid().onHeaderMenuClick!(1, { x: 10, y: 10, width: 120, height: 44 }));
    const input = screen.getByRole("searchbox", { name: "Search values" });
    fireEvent.change(input, { target: { value: "文具" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const statusBar = screen.getByRole("contentinfo");
    expect(within(statusBar).getByRole("button", { name: /B 分類/ })).toBeInTheDocument();
  });

  it("says why a row cannot be added and offers to clear the filter", async () => {
    await startApp();
    act(() => grid().onHeaderMenuClick!(1, { x: 10, y: 10, width: 120, height: 44 }));
    const input = screen.getByRole("searchbox", { name: "Search values" });
    fireEvent.change(input, { target: { value: "文具" } });
    fireEvent.keyDown(input, { key: "Enter" });

    fireEvent.click(screen.getByRole("button", { name: "Insert row" }));
    const toast = screen.getByRole("status");
    expect(toast).toHaveTextContent(
      "Rows can't be added, duplicated or moved while a filter is on. Clear the filter first.",
    );
    expect(within(toast).getByRole("button", { name: "Clear all filters" })).toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toHaveTextContent("4/5 rows shown × 3 cols");
  });

  it("clears the filter from the notice", async () => {
    await startApp();
    act(() => grid().onHeaderMenuClick!(1, { x: 10, y: 10, width: 120, height: 44 }));
    const input = screen.getByRole("searchbox", { name: "Search values" });
    fireEvent.change(input, { target: { value: "文具" } });
    fireEvent.keyDown(input, { key: "Enter" });

    fireEvent.click(screen.getByRole("button", { name: "Insert row" }));
    const toast = screen.getByRole("status");
    fireEvent.click(within(toast).getByRole("button", { name: "Clear all filters" }));
    expect(screen.getByRole("contentinfo")).toHaveTextContent("5 rows × 3 cols");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("contentinfo")).toHaveTextContent("4/5 rows shown × 3 cols");
  });
});
