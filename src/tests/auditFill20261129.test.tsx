// Regression tests for the 2026-11-29 audit of the fill handle: trailing
// numbers in long digit runs (U3-S2), numbers beyond the safe integers
// (U3-B4), and short rows of a ragged CSV (U3-B2).
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataEditorProps } from "@glideapps/glide-data-grid";
import App from "../App";
import { fillSeries } from "../lib/autofill";
import { setLocale } from "../lib/i18n";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
  files: new Map<string, string>(),
  openQueue: [] as string[],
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
  ask: async () => false,
}));

const A = "C:\\work\\ragged.csv";

beforeEach(() => {
  harness.grid = null;
  harness.files = new Map();
  harness.openQueue = [];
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
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  vi.restoreAllMocks();
});

describe("trailing numbers in long digit runs (U3-S2)", () => {
  it("returns quickly for a long run of digits that does not end the value", () => {
    const value = `${"1".repeat(100_000)}x`;
    const started = performance.now();
    expect(fillSeries([value], 2)).toEqual([value, value]);
    expect(performance.now() - started).toBeLessThan(250);
  });

  it("keeps the results of the former pattern", () => {
    expect(fillSeries(["item-1"], 2)).toEqual(["item-2", "item-3"]);
    expect(fillSeries(["A09"], 2)).toEqual(["A10", "A11"]);
    expect(fillSeries(["x 7", "x 9"], 2)).toEqual(["x 11", "x 13"]);
    // "." in /^(.*?)(\d+)$/ did not cross a line break, so these were copied.
    expect(fillSeries(["a\n1"], 2)).toEqual(["a\n1", "a\n1"]);
    expect(fillSeries(["a\r\nb2"], 1)).toEqual(["a\r\nb2"]);
    expect(fillSeries(["1\n2"], 1)).toEqual(["1\n2"]);
    const lineSeparated = `a${String.fromCharCode(0x2028)}1`;
    expect(fillSeries([lineSeparated], 1)).toEqual([lineSeparated]);
    const paragraphSeparated = `a${String.fromCharCode(0x2029)}1`;
    expect(fillSeries([paragraphSeparated], 1)).toEqual([paragraphSeparated]);
  });
});

describe("numbers beyond the safe integers (U3-B4)", () => {
  it("copies long numbers instead of writing rounded or exponent values", () => {
    expect(fillSeries(["4900000000000000001"], 2)).toEqual([
      "4900000000000000001",
      "4900000000000000001",
    ]);
    expect(fillSeries(["9007199254740993"], 1)).toEqual(["9007199254740993"]);
    expect(fillSeries(["123456789012345678901234"], 1)).toEqual(["123456789012345678901234"]);
    expect(fillSeries(["item12345678901234567890"], 1)).toEqual(["item12345678901234567890"]);
  });

  it("copies when the series would leave the safe integers", () => {
    expect(fillSeries(["9007199254740990"], 3)).toEqual([
      "9007199254740990",
      "9007199254740990",
      "9007199254740990",
    ]);
    expect(fillSeries(["id9007199254740990"], 2)).toEqual([
      "id9007199254740990",
      "id9007199254740990",
    ]);
  });

  it("still counts within the safe integers", () => {
    expect(fillSeries(["9007199254740989"], 2)).toEqual(["9007199254740990", "9007199254740991"]);
    expect(fillSeries(["order900719925474098"], 1)).toEqual(["order900719925474099"]);
    expect(fillSeries(["1.5", "2.0"], 2)).toEqual(["2.5", "3.0"]);
  });
});

describe("fill handle on a ragged CSV (U3-B2)", () => {
  it("does not add delimiters to short rows the fill did not reach", async () => {
    harness.files.set(A, "a,b,c\nd\ne,f,g\n");
    render(<App />);
    harness.openQueue.push(A);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));
    // Fill the first column of the first two rows only.
    await act(async () => {
      harness.grid!.onFillPattern!({
        patternSource: { x: 0, y: 0, width: 1, height: 1 },
        fillDestination: { x: 0, y: 0, width: 1, height: 2 },
        preventDefault: vi.fn(),
      });
    });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(harness.files.get(A)).toBe("a,b,c\na\ne,f,g\n");
  });

  it("widens a row the fill writes past its end", async () => {
    harness.files.set(A, "a,b,c\nd\ne,f,g\n");
    render(<App />);
    harness.openQueue.push(A);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));
    await act(async () => {
      harness.grid!.onFillPattern!({
        patternSource: { x: 2, y: 0, width: 1, height: 1 },
        fillDestination: { x: 2, y: 0, width: 1, height: 2 },
        preventDefault: vi.fn(),
      });
    });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(harness.files.get(A)).toBe("a,b,c\nd,,c\ne,f,g\n");
  });
});
