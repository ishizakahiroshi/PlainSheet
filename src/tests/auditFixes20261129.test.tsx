// Regression tests for the 2026-11-29 audit: undo past a save (U3-B1), the
// formula bar after the selection moves while it has focus (U4-B1).
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { GridCellKind, type DataEditorProps } from "@glideapps/glide-data-grid";
import App from "../App";
import { FormulaBar } from "../components/FormulaBar";
import { setLocale } from "../lib/i18n";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
  files: new Map<string, string>(),
  openQueue: [] as string[],
  writes: [] as { path: string; content: string }[],
  ask: null as unknown as Mock<(...args: unknown[]) => Promise<boolean>>,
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

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (command: string, args: Record<string, unknown> = {}) => {
    if (command === "take_pending_files") return [];
    if (command === "open_file_dialog") {
      const path = harness.openQueue.shift();
      return path ? [path] : null;
    }
    if (command === "read_file") {
      const content = harness.files.get(args.path as string);
      if (content === undefined) throw new Error("missing file");
      return { content, encoding: "utf-8" };
    }
    if (command === "write_file") {
      harness.writes.push({ path: args.path as string, content: args.content as string });
      harness.files.set(args.path as string, args.content as string);
      return null;
    }
    throw new Error(`unexpected command ${command}`);
  },
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: () => Promise.resolve(() => undefined),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onCloseRequested: () => Promise.resolve(() => undefined),
    close: vi.fn(),
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
  }),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  ask: (...args: unknown[]) => harness.ask(...args),
}));

const A = "C:\\work\\a.csv";
const B = "C:\\work\\b.csv";
const grid = () => harness.grid!;
const edit = (col: number, row: number, data: string) =>
  act(() => {
    grid().onCellEdited!([col, row], {
      kind: GridCellKind.Text,
      data,
      displayData: data,
      allowOverlay: true,
    });
  });
const openPath = async (path: string) => {
  harness.openQueue.push(path);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));
};
const clickButton = (name: string) =>
  act(async () => fireEvent.click(screen.getByRole("button", { name })));
const tabNames = () => screen.getAllByRole("tab").map((tab) => tab.textContent);

beforeEach(() => {
  harness.grid = null;
  harness.files = new Map([
    [A, "id,name\n1,orig-a\n"],
    [B, "id,name\n2,orig-b\n"],
  ]);
  harness.openQueue = [];
  harness.writes = [];
  harness.ask = vi.fn().mockResolvedValue(false);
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
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  window.confirm = (async () => false) as unknown as typeof window.confirm;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  vi.restoreAllMocks();
});

describe("undo past a save (U3-B1)", () => {
  it("stays unsaved when undo goes back past the saved state", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "FIRST");
    await edit(1, 1, "SECOND");
    await clickButton("Save");
    expect(harness.files.get(A)).toBe("id,name\n1,SECOND\n");
    expect(tabNames()).toEqual(["a.csv"]);

    await clickButton("Undo");
    expect(tabNames()).toEqual(["● a.csv"]);
    // The sheet now holds the original text, which is not what is on disk.
    await clickButton("Undo");
    expect(tabNames()).toEqual(["● a.csv"]);

    // Redo back to the saved content is saved again.
    await clickButton("Redo");
    await clickButton("Redo");
    expect(tabNames()).toEqual(["a.csv"]);
  });

  it("keeps the unsaved mark for a changed save setting after undo", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "EDITED");
    await clickButton("Settings");
    await act(async () =>
      fireEvent.change(screen.getByRole("combobox", { name: "Newline" }), {
        target: { value: "CRLF" },
      }),
    );
    await clickButton("Undo");
    expect(tabNames()).toEqual(["● a.csv"]);
  });

  it("is saved again when undo returns to the content read from disk", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "EDITED");
    expect(tabNames()).toEqual(["● a.csv"]);
    await clickButton("Undo");
    expect(tabNames()).toEqual(["a.csv"]);
  });

  it("keeps the saved content per tab across tab switches", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "FIRST");
    await edit(1, 1, "SECOND");
    await clickButton("Save");
    await openPath(B);
    await act(async () => fireEvent.click(screen.getByRole("tab", { name: /a\.csv/ })));
    await clickButton("Undo");
    await clickButton("Undo");
    expect(tabNames()).toEqual(["● a.csv", "b.csv"]);
  });
});

describe("formula bar after the selection moves while it has focus (U4-B1)", () => {
  const bar = (row: number, col: number, reference: string, value: string, onCommit: Mock) => (
    <FormulaBar row={row} col={col} reference={reference} value={value} onCommit={onCommit} />
  );

  it("shows the new cell's value after the blur and does not write the old text there", () => {
    const onCommit = vi.fn();
    const { rerender } = render(bar(0, 0, "A1", "apple", onCommit));
    const input = screen.getByRole("textbox", { name: "Cell content" }) as HTMLTextAreaElement;

    fireEvent.focus(input);
    // A click on another cell moves the selection before the textarea loses focus.
    rerender(bar(1, 1, "B2", "banana", onCommit));
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenLastCalledWith(0, 0, "apple", false);
    expect(input.value).toBe("banana");

    // Focusing the bar again and leaving it keeps B2 as it was.
    fireEvent.focus(input);
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenLastCalledWith(1, 1, "banana", false);
  });

  it("still writes text typed before the selection moved to the cell it was typed for", () => {
    const onCommit = vi.fn();
    const { rerender } = render(bar(0, 0, "A1", "apple", onCommit));
    const input = screen.getByRole("textbox", { name: "Cell content" }) as HTMLTextAreaElement;

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "apricot" } });
    rerender(bar(1, 1, "B2", "banana", onCommit));
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenLastCalledWith(0, 0, "apricot", false);
    expect(input.value).toBe("banana");
  });
});
