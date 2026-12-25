import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompactSelection, type DataEditorProps } from "@glideapps/glide-data-grid";
import App from "../App";
import { SearchPanel } from "../components/SearchPanel";
import { GRID_PALETTES } from "../lib/gridTheme";
import { setLocale } from "../lib/i18n";
import { firstHitFrom } from "../lib/search";
import type { SearchRequest } from "../lib/search.worker";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";
import type { CellValue } from "../types/sheet";

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
  fixture: [] as CellValue[][],
  scrollTo: vi.fn(),
}));

vi.mock("@glideapps/glide-data-grid", async (original) => {
  const actual = await original<typeof import("@glideapps/glide-data-grid")>();
  return {
    ...actual,
    DataEditor: React.forwardRef((props: DataEditorProps, ref) => {
      harness.grid = props;
      React.useImperativeHandle(ref, () => ({
        scrollTo: harness.scrollTo,
        getBounds: () => ({ x: 30, y: 30, width: 120, height: 28 }),
        focus: vi.fn(),
      }));
      return <button data-testid="canvas-boundary">Test canvas boundary</button>;
    }),
  };
});

vi.mock("../hooks/useFile", () => ({
  isTauriRuntime: () => false,
  useFile: (options: { loadData: (rows: CellValue[][], meta: object) => void }) => ({
    loadSample: () => options.loadData(harness.fixture, { fileName: "cities.csv" }),
    openFile: vi.fn(),
    saveFile: vi.fn(),
    saveAs: vi.fn(),
    loadPath: vi.fn(),
  }),
}));

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  messages: SearchRequest[] = [];
  terminated = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(message: SearchRequest) {
    this.messages.push(message);
  }
  terminate() {
    this.terminated = true;
  }
}

const sampleRows = (): CellValue[][] => [
  ["1", "東京"],
  ["2", "大阪"],
  ["3", "東京"],
  ["4", "大阪"],
  ["5", "東京"],
  ["6", "大阪"],
];

const grid = () => harness.grid!;

function selectCell(col: number, row: number) {
  act(() =>
    grid().onGridSelectionChange!({
      rows: CompactSelection.empty(),
      columns: CompactSelection.empty(),
      current: { cell: [col, row], range: { x: col, y: row, width: 1, height: 1 }, rangeStack: [] },
    }),
  );
}

async function startApp() {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({ ...DEFAULT_SETTINGS, locale: "en", useHeaderRow: false }),
  );
  harness.fixture = sampleRows();
  render(<App />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open sample" })));
}

beforeEach(() => {
  harness.grid = null;
  harness.scrollTo = vi.fn();
  FakeWorker.all = [];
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("search start position and closing behavior", () => {
  it("firstHitFrom", () => {
    const hits = [
      { row: 0, col: 1 },
      { row: 2, col: 1 },
      { row: 4, col: 1 },
    ];
    expect(firstHitFrom(hits, { row: 2, col: 1 })).toBe(1);
    expect(firstHitFrom(hits, { row: 2, col: 2 })).toBe(2);
    expect(firstHitFrom(hits, { row: 5, col: 0 })).toBe(0);
    expect(firstHitFrom([], { row: 0, col: 0 })).toBe(0);
  });

  it("starts from the selected cell", async () => {
    await startApp();
    selectCell(0, 3);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), {
      target: { value: "東京" },
    });

    expect(searchControls.getByText("3 / 3")).toBeInTheDocument();
    const currentRegions = (grid().highlightRegions ?? []).filter(
      (region) => region.color === GRID_PALETTES.light.hitCurrent,
    );
    expect(currentRegions).toHaveLength(1);
    expect(currentRegions[0]?.range).toEqual({ x: 1, y: 4, width: 1, height: 1 });
  });

  it("starts over from here when the word changes", async () => {
    await startApp();
    selectCell(0, 3);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    const findInput = searchControls.getByRole("textbox", { name: "Find" });
    fireEvent.change(findInput, { target: { value: "東京" } });
    expect(searchControls.getByText("3 / 3")).toBeInTheDocument();

    fireEvent.change(findInput, { target: { value: "大阪" } });
    expect(searchControls.getByText("2 / 3")).toBeInTheDocument();
  });

  it("wraps to the first match", async () => {
    await startApp();
    selectCell(0, 5);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), {
      target: { value: "東京" },
    });
    expect(searchControls.getByText("1 / 3")).toBeInTheDocument();
  });

  it("closing clears the marks and keeps the word", async () => {
    await startApp();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), {
      target: { value: "東京" },
    });
    expect(grid().highlightRegions).toHaveLength(3);

    fireEvent.click(searchControls.getByRole("button", { name: "Close" }));
    expect(grid().highlightRegions).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const reopened = within(screen.getByRole("complementary", { name: "Search" }));
    expect(reopened.getByRole("textbox", { name: "Find" })).toHaveValue("東京");
    expect(grid().highlightRegions).toHaveLength(3);
  });

  it("waits for the regular expression answer", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Worker", FakeWorker);
    await startApp();
    selectCell(0, 3);
    harness.scrollTo.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.click(searchControls.getByRole("checkbox", { name: "Regex" }));
    fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), {
      target: { value: "東." },
    });

    expect(harness.scrollTo).toHaveBeenCalledTimes(0);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(FakeWorker.all).toHaveLength(1);
    expect(harness.scrollTo).toHaveBeenCalledTimes(0);

    const request = FakeWorker.all[0]!.messages[0]!;
    act(() => {
      FakeWorker.all[0]!.onmessage?.({
        data: {
          id: request.id,
          hits: [
            { row: 0, col: 1 },
            { row: 2, col: 1 },
            { row: 4, col: 1 },
          ],
        },
      } as MessageEvent);
    });

    expect(searchControls.getByText("3 / 3")).toBeInTheDocument();
    expect(harness.scrollTo).toHaveBeenCalledTimes(1);
  });

  it("stays put when the tab changes", async () => {
    await startApp();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), {
      target: { value: "東京" },
    });
    const beforeCount = harness.scrollTo.mock.calls.length;

    fireEvent.click(screen.getByRole("button", { name: "New sheet" }));
    const tabs = within(screen.getByRole("tablist")).getAllByRole("tab");
    fireEvent.click(tabs[0]!);
    expect(harness.scrollTo).toHaveBeenCalledTimes(beforeCount);
  });
});

describe("SearchPanel input handling", () => {
  function renderSearchBar(overrides: Partial<React.ComponentProps<typeof SearchPanel>> = {}) {
    const props: React.ComponentProps<typeof SearchPanel> = {
      open: true,
      query: "",
      replacement: "",
      options: { regex: false, caseSensitive: false },
      current: 0,
      total: 0,
      onQueryChange: vi.fn(),
      onReplacementChange: vi.fn(),
      onOptionsChange: vi.fn(),
      onNext: vi.fn(),
      onPrevious: vi.fn(),
      onReplace: vi.fn(),
      onReplaceAll: vi.fn(),
      onClose: vi.fn(),
      ...overrides,
    };
    render(<SearchPanel {...props} />);
    return props;
  }

  it("waits until the conversion ends", () => {
    const props = renderSearchBar();
    const input = screen.getByRole("textbox", { name: "Find" });
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: "と" } });
    fireEvent.change(input, { target: { value: "とう" } });
    expect(props.onQueryChange).not.toHaveBeenCalled();
    expect(input).toHaveValue("とう");

    fireEvent.compositionEnd(input, { target: { value: "東京" } });
    expect(props.onQueryChange).toHaveBeenCalledTimes(1);
    expect(props.onQueryChange).toHaveBeenCalledWith("東京");
  });

  it("says nothing for an empty box", () => {
    renderSearchBar({ query: "", total: 0 });
    expect(document.querySelector(".searchPanel__count")?.textContent).toBe("");
  });

  it("says when nothing matches", () => {
    renderSearchBar({ query: "無い", total: 0 });
    expect(document.querySelector(".searchPanel__count")?.textContent).toBe("No matches");
  });

  it("Enter and Escape work in the replace box", () => {
    const props = renderSearchBar({ query: "a", replacement: "b", total: 1 });
    const replaceInput = screen.getByRole("textbox", { name: "Replace" });
    fireEvent.keyDown(replaceInput, { key: "Enter", isComposing: true });
    expect(props.onReplace).not.toHaveBeenCalled();

    fireEvent.keyDown(replaceInput, { key: "Enter" });
    expect(props.onReplace).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(replaceInput, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});
