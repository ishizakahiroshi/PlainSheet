import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CompactSelection,
  GridCellKind,
  type DataEditorProps,
} from "@glideapps/glide-data-grid";
import App from "../App";
import { useSheet } from "../hooks/useSheet";
import { parseTableDocument, serializeTableText } from "../lib/formats";
import { setLocale } from "../lib/i18n";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";
import type { CellValue } from "../types/sheet";

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
  fixture: [] as CellValue[][],
  saved: [] as CellValue[][],
  clipboardText: "",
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

const selectCell = (x: number, y: number) =>
  act(() =>
    grid().onGridSelectionChange!({
      rows: CompactSelection.empty(),
      columns: CompactSelection.empty(),
      current: { cell: [x, y], range: { x, y, width: 1, height: 1 }, rangeStack: [] },
    }),
  );

const selectColumn = (col: number) =>
  act(() =>
    grid().onGridSelectionChange!({
      rows: CompactSelection.empty(),
      columns: CompactSelection.fromSingleSelection(col),
      current: undefined,
    }),
  );

const selectRows = (start: number, endExclusive: number) =>
  act(() =>
    grid().onGridSelectionChange!({
      rows: CompactSelection.fromSingleSelection([start, endExclusive]),
      columns: CompactSelection.empty(),
      current: undefined,
    }),
  );

const edit = (target: [number, number], value: string) =>
  act(() =>
    grid().onCellEdited!(target, {
      kind: GridCellKind.Text,
      data: value,
      displayData: value,
      allowOverlay: true,
    }),
  );

const saveSheet = () => {
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  return harness.saved;
};

const startFiltered = async (rows = sampleRows()) => {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({ ...DEFAULT_SETTINGS, locale: "en", useHeaderRow: true }),
  );
  harness.fixture = rows;
  render(<App />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open sample" })));
  await act(async () => {
    grid().onHeaderMenuClick!(1, { x: 10, y: 10, width: 120, height: 44 });
  });
  fireEvent.click(screen.getByRole("checkbox", { name: "紙" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
};

const triggerRowDeleteFromToolbar = () => {
  fireEvent.click(screen.getByRole("button", { name: "Row menu" }));
  fireEvent.click(
    within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Delete selected rows/ }),
  );
};

beforeEach(() => {
  harness.grid = null;
  harness.saved = [];
  harness.clipboardText = "";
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
      readText: vi.fn(async () => harness.clipboardText),
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("clear, cut, and delete on filtered rows", () => {
  it("clears a filtered column and keeps its header", async () => {
    await startFiltered();
    selectColumn(2);
    await act(async () =>
      fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "Delete" }),
    );
    const saved = saveSheet();
    expect(saved.map((row) => row[2])).toEqual(["数量", "", "20", "", ""]);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Shown rows cleared: 3. Hidden rows unchanged: 1.",
    );
  });

  it("keeps cleared rows on screen", async () => {
    await startFiltered();
    selectColumn(1);
    await act(async () =>
      fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "Delete" }),
    );
    expect([cell(0, 0), cell(0, 1), cell(0, 2), cell(0, 3)]).toEqual([
      "品名",
      "ノート",
      "ペン",
      "のり",
    ]);
    expect(screen.getByRole("contentinfo")).toHaveTextContent("4/5 rows shown");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect([cell(1, 1), cell(1, 2), cell(1, 3)]).toEqual(["文具", "文具", "文具"]);
  });

  it("deletes only the shown rows", async () => {
    await startFiltered();
    selectRows(1, 3);
    triggerRowDeleteFromToolbar();
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Delete 2 shown rows: 2, 4. Hidden rows kept: 1.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    const saved = saveSheet();
    expect(saved.map((row) => row[0])).toEqual(["品名", "封筒", "のり"]);
  });

  it("undoes from the notice", async () => {
    await startFiltered();
    selectRows(1, 3);
    triggerRowDeleteFromToolbar();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo this change" }));
    const saved = saveSheet();
    expect(saved).toHaveLength(5);
    expect(screen.getByRole("contentinfo")).toHaveTextContent("4/5 rows shown");
  });

  it("the notice button does nothing after another edit", async () => {
    await startFiltered();
    selectRows(1, 3);
    triggerRowDeleteFromToolbar();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    edit([0, 1], "テープ");
    fireEvent.click(screen.getByRole("button", { name: "Undo this change" }));
    expect(cell(0, 1)).toBe("テープ");
    expect(screen.getByRole("status")).toHaveTextContent("The sheet has changed since then");
  });

  it("never moves to the header after deleting every shown row", async () => {
    await startFiltered();
    await act(async () =>
      fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "a", ctrlKey: true }),
    );
    triggerRowDeleteFromToolbar();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    const saved = saveSheet();
    expect(saved.map((row) => row[0])).toEqual(["品名", "封筒"]);
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("A3");
  });

  it("keeps the types of the hidden records", () => {
    const json =
      '[{"item":"ノート","cat":"文具","qty":30},{"item":"封筒","cat":"紙","qty":"20"},{"item":"ペン","cat":"文具","qty":10}]';
    const parsed = parseTableDocument(json, "json", ",");
    const { result } = renderHook(useSheet);
    act(() => result.current.loadData(parsed.rows, parsed.meta));
    act(() => result.current.deleteRows([1, 3]));
    const out = JSON.parse(
      serializeTableText(result.current.rows, "json", ",", "LF", {
        structured: parsed.meta.structured,
      }),
    ) as Array<{ item: string; cat: string; qty: unknown }>;
    expect(out).toEqual([{ item: "封筒", cat: "紙", qty: "20" }]);
    expect(typeof out[0]?.qty).toBe("string");
  });
});

describe("paste on filtered rows", () => {
  it("pastes down the shown rows", async () => {
    await startFiltered();
    harness.clipboardText = "1\n2\n3";
    selectCell(2, 1);
    await act(async () =>
      fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "v", ctrlKey: true }),
    );
    const saved = saveSheet();
    expect(saved.map((row) => row[2])).toEqual(["数量", "1", "20", "2", "3"]);
  });

  it("refuses more rows than are shown", async () => {
    await startFiltered();
    harness.clipboardText = "1\n2\n3";
    selectCell(2, 2);
    await act(async () =>
      fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "v", ctrlKey: true }),
    );
    const saved = saveSheet();
    expect(saved.map((row) => row[2])).toEqual(["数量", "30", "20", "10", "15"]);
    expect(screen.getByRole("status")).toHaveTextContent("Not enough shown rows");
  });

  it("leaves the length of hidden rows alone", () => {
    const { result } = renderHook(useSheet);
    act(() =>
      result.current.loadData(
        [
          ["品名", "分類", "数量"],
          ["ノート", "文具"],
          ["封筒"],
          ["ペン", "文具"],
        ],
        { fileName: "synthetic.csv" },
      ),
    );
    act(() => result.current.pasteGrid(1, 2, [["1"], ["2"]], [1, 3]));
    expect(result.current.rows[2]).toEqual(["封筒"]);
    expect(result.current.rows[2]).toHaveLength(1);
    expect(result.current.rows[1]?.[2]).toBe("1");
    expect(result.current.rows[3]?.[2]).toBe("2");
  });

  it("keeps the record of a cut row pasted into another shown row", () => {
    const json =
      '[{"item":"ノート","qty":30},{"item":"封筒","qty":"20"},{"item":"ペン","qty":"10"}]';
    const parsed = parseTableDocument(json, "json", ",");
    const { result } = renderHook(useSheet);
    act(() => result.current.loadData(parsed.rows, parsed.meta));
    act(() => result.current.cutTargets([1], [0, 1]));
    act(() => result.current.pasteGrid(3, 0, [["ノート", "30"]], [3]));
    const out = JSON.parse(
      serializeTableText(result.current.rows, "json", ",", "LF", {
        structured: parsed.meta.structured,
      }),
    ) as Array<{ item: string; qty: unknown }>;
    expect(out[2]).toEqual({ item: "ノート", qty: 30 });
    expect(typeof out[2]?.qty).toBe("number");
    expect(out[1]).toEqual({ item: "封筒", qty: "20" });
  });

  it("selects what was pasted", async () => {
    await startFiltered();
    harness.clipboardText = "1\n2\n3";
    selectCell(2, 1);
    await act(async () =>
      fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "v", ctrlKey: true }),
    );
    expect(screen.getByRole("textbox", { name: "Name box" })).toHaveValue("C2:C5");
  });
});

describe("replace all and fill on filtered rows", () => {
  it("replaces in the shown rows only", async () => {
    const rows: CellValue[][] = [
      ["品名", "分類", "数量"],
      ["ノート", "文具", "30"],
      ["封筒1", "紙", "20"],
      ["ペン", "文具", "10"],
      ["のり", "文具", "15"],
    ];
    await startFiltered(rows);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), {
      target: { value: "1" },
    });
    fireEvent.change(searchControls.getByRole("textbox", { name: "Replace" }), {
      target: { value: "9" },
    });
    fireEvent.click(searchControls.getByRole("button", { name: "Replace all" }));
    const saved = saveSheet();
    expect(saved[3]?.[2]).toBe("90");
    expect(saved[4]?.[2]).toBe("95");
    expect(saved[2]?.[0]).toBe("封筒1");
    expect(screen.getByRole("status")).toHaveTextContent("Matches replaced in shown rows: 2.");
  });

  it("keeps rows that no longer match after Replace all", async () => {
    await startFiltered();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const searchControls = within(screen.getByRole("complementary", { name: "Search" }));
    fireEvent.change(searchControls.getByRole("textbox", { name: "Find" }), {
      target: { value: "文具" },
    });
    fireEvent.change(searchControls.getByRole("textbox", { name: "Replace" }), {
      target: { value: "雑貨" },
    });
    fireEvent.click(searchControls.getByRole("button", { name: "Replace all" }));
    expect([cell(0, 0), cell(0, 1), cell(0, 2), cell(0, 3)]).toEqual([
      "品名",
      "ノート",
      "ペン",
      "のり",
    ]);
    expect(screen.getByRole("contentinfo")).toHaveTextContent(
      "3 rows no longer match the filter",
    );
  });

  it("fills down the shown rows", async () => {
    await startFiltered();
    await act(async () => {
      grid().onFillPattern!({
        patternSource: { x: 2, y: 1, width: 1, height: 1 },
        fillDestination: { x: 2, y: 1, width: 1, height: 3 },
        preventDefault: vi.fn(),
      });
    });
    const saved = saveSheet();
    expect(saved.map((row) => row[2])).toEqual(["数量", "30", "20", "31", "32"]);
  });

  it("drops what falls below the shown rows", async () => {
    await startFiltered();
    await act(async () => {
      grid().onFillPattern!({
        patternSource: { x: 2, y: 1, width: 1, height: 1 },
        fillDestination: { x: 2, y: 1, width: 1, height: 5 },
        preventDefault: vi.fn(),
      });
    });
    const saved = saveSheet();
    expect(saved).toHaveLength(5);
    expect(saved.map((row) => row[2])).toEqual(["数量", "30", "20", "31", "32"]);
  });
});
