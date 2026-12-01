// Undo and redo in the app keep the cut that a paste can move in step with the
// sheet (audit 2026-11-29, U2-B4): a cut that was undone does not move a record
// later, and a paste that was undone moves it again. All values are synthetic.
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompactSelection, GridCellKind, type DataEditorProps } from "@glideapps/glide-data-grid";
import App from "../App";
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
  ask: () => Promise.resolve(false),
}));

const Y = "C:\\work\\records.yaml";
const grid = () => harness.grid!;
const select = (x: number, y: number, width = 1) =>
  act(() =>
    grid().onGridSelectionChange!({
      rows: CompactSelection.empty(),
      columns: CompactSelection.empty(),
      current: { cell: [x, y], range: { x, y, width, height: 1 }, rangeStack: [] },
    }),
  );
const key = (init: { key: string; ctrlKey?: boolean }) =>
  act(async () => {
    fireEvent.keyDown(screen.getByTestId("canvas-boundary"), init);
  });
const edit = (col: number, row: number, data: string) =>
  act(() => {
    grid().onCellEdited!([col, row], {
      kind: GridCellKind.Text,
      data,
      displayData: data,
      allowOverlay: true,
    });
  });
const click = (name: string) =>
  act(async () => fireEvent.click(screen.getByRole("button", { name })));
const open = async () => {
  render(<App />);
  harness.openQueue.push(Y);
  await click("Open");
};
const cutRow1 = async () => {
  select(0, 1, 2);
  await key({ key: "x", ctrlKey: true });
};
const pasteAtRow3 = async () => {
  select(0, 3);
  await key({ key: "v", ctrlKey: true });
};
const saved = async () => {
  await click("Save");
  return harness.files.get(Y)!;
};

beforeEach(() => {
  harness.grid = null;
  harness.files = new Map([[Y, "- name: b # keep-b\n  code: '42'\n- name: a\n  code: 7\n"]]);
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
  let clip = "";
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: vi.fn(async (text: string) => {
        clip = text;
      }),
      readText: vi.fn(async () => clip),
    },
  });
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  window.confirm = (async () => false) as unknown as typeof window.confirm;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  vi.restoreAllMocks();
});

describe("undo and redo with a cut that a paste can move (U2-B4)", () => {
  it("moves the record when the cut row is pasted", async () => {
    await open();
    await cutRow1();
    await pasteAtRow3();
    await edit(0, 1, "q");
    expect(await saved()).toBe(
      "- name: q\n- name: a\n  code: 7\n- name: b # keep-b\n  code: '42'\n",
    );
  });

  it("copies, not moves, after the cut was undone and the row edited", async () => {
    await open();
    await cutRow1();
    await click("Undo");
    await edit(0, 1, "bb");
    await pasteAtRow3();
    const out = await saved();
    expect(out.startsWith("- name: bb # keep-b\n  code: '42'\n")).toBe(true);
    expect(out.match(/keep-b/g)).toHaveLength(1);
  });

  it("moves the record again when the paste is undone and pasted again", async () => {
    await open();
    await cutRow1();
    await pasteAtRow3();
    await click("Undo");
    await pasteAtRow3();
    await edit(0, 1, "q");
    expect(await saved()).toBe(
      "- name: q\n- name: a\n  code: 7\n- name: b # keep-b\n  code: '42'\n",
    );
  });

  it("keeps the move when the paste is undone and redone", async () => {
    await open();
    await cutRow1();
    await pasteAtRow3();
    await click("Undo");
    await click("Redo");
    await edit(0, 1, "q");
    expect(await saved()).toBe(
      "- name: q\n- name: a\n  code: 7\n- name: b # keep-b\n  code: '42'\n",
    );
  });
});
