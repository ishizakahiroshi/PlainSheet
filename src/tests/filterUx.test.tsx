import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompactSelection, GridCellKind, type DataEditorProps } from "@glideapps/glide-data-grid";
import App from "../App";
import { setLocale, t } from "../lib/i18n";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
}));

vi.mock("@glideapps/glide-data-grid", async (original) => {
  const actual = await original<typeof import("@glideapps/glide-data-grid")>();
  return {
    ...actual,
    DataEditor: React.forwardRef((props: DataEditorProps, ref) => {
      harness.grid = props;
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

beforeEach(() => {
  harness.grid = null;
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
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).showOpenFilePicker;
  vi.restoreAllMocks();
});

async function openFilteredSheet() {
  const handle = makeCsvHandle("keep,one\nhide,two\nkeep,three");
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText, readText: vi.fn(async () => "x\ny") },
  });
  (window as unknown as Record<string, unknown>).showOpenFilePicker = vi
    .fn()
    .mockResolvedValue([handle]);

  render(<App />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));
  await waitFor(() => expect(harness.grid).not.toBeNull());

  await act(async () => {
    harness.grid!.onHeaderContextMenu!(0, {
      preventDefault: vi.fn(),
      bounds: { x: 16, y: 16, width: 120, height: 28 },
    } as never);
  });
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Filter by A/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: "hide" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  return { writeText };
}

function readCell(col: number, row: number) {
  const value = harness.grid!.getCellContent([col, row]);
  return value.kind === GridCellKind.Text ? value.data : "";
}

describe("filter visibility, status, and editing UX", () => {
  it("shows visible/total count, column filter badge, and status bar clear button with undo", async () => {
    await openFilteredSheet();

    expect(
      screen.getByText(t("visibleRows", { visible: 2, total: 3, cols: 2 })),
    ).toBeInTheDocument();
    expect(harness.grid!.columns[0]?.title).toBe("A ●");
    expect(harness.grid!.columns[1]?.title).toBe("B");

    const filterLabel = t("filteredColumns", { columns: "A" });
    const clearAllButton = screen.getByRole("button", {
      name: `${t("filterAll")} (${filterLabel})`,
    });
    expect(clearAllButton).toBeInTheDocument();

    fireEvent.click(clearAllButton);
    expect(screen.getByText(t("rowsCols", { rows: 3, cols: 2 }))).toBeInTheDocument();
    expect(harness.grid!.columns[0]?.title).toBe("A");
    expect(readCell(1, 1)).toBe("two");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(
      screen.getByText(t("visibleRows", { visible: 2, total: 3, cols: 2 })),
    ).toBeInTheDocument();
    expect(harness.grid!.columns[0]?.title).toBe("A ●");
  });

  it("lets users edit an active filter without clearing it first and recover from a zero-row filter", async () => {
    await openFilteredSheet();

    await act(async () => {
      harness.grid!.onHeaderContextMenu!(0, {
        preventDefault: vi.fn(),
        bounds: { x: 16, y: 16, width: 120, height: 28 },
      } as never);
    });
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Remove the filter on A" })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Edit the filter on A…" }));

    expect(screen.getByRole("checkbox", { name: "keep" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "hide" })).not.toBeChecked();

    fireEvent.click(screen.getByRole("checkbox", { name: "keep" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    expect(
      screen.getByText(t("visibleRows", { visible: 0, total: 3, cols: 2 })),
    ).toBeInTheDocument();

    const filterLabel = t("filteredColumns", { columns: "A" });
    fireEvent.click(screen.getByRole("button", { name: `${t("filterAll")} (${filterLabel})` }));
    expect(screen.getByText(t("rowsCols", { rows: 3, cols: 2 }))).toBeInTheDocument();
    expect([readCell(1, 0), readCell(1, 1), readCell(1, 2)]).toEqual(["one", "two", "three"]);
  });

  it("preserves hidden rows when copying, cutting, deleting, or pasting across a filtered selection", async () => {
    const { writeText } = await openFilteredSheet();

    act(() => {
      harness.grid!.onGridSelectionChange!({
        rows: CompactSelection.empty(),
        columns: CompactSelection.empty(),
        current: { cell: [1, 1], range: { x: 1, y: 0, width: 1, height: 2 }, rangeStack: [] },
      });
    });

    await act(async () =>
      fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "c", ctrlKey: true }),
    );
    expect(writeText).toHaveBeenLastCalledWith("one\nthree");

    await act(async () =>
      fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "x", ctrlKey: true }),
    );
    await act(async () =>
      fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "Delete" }),
    );
    await act(async () =>
      fireEvent.keyDown(screen.getByTestId("canvas-boundary"), { key: "v", ctrlKey: true }),
    );

    const filterLabel = t("filteredColumns", { columns: "A" });
    fireEvent.click(screen.getByRole("button", { name: `${t("filterAll")} (${filterLabel})` }));
    expect([readCell(1, 0), readCell(1, 1), readCell(1, 2)]).toEqual(["x", "two", "y"]);
  });
});
