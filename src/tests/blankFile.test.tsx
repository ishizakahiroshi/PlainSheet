import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { GridCellKind, type DataEditorProps } from "@glideapps/glide-data-grid";
import App from "../App";
import { setLocale, t } from "../lib/i18n";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";

type CloseEvent = { preventDefault: () => void };

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
  files: new Map<string, string>(),
  openQueue: [] as string[],
  writes: [] as { path: string; content: string }[],
  writeGate: null as Promise<void> | null,
  closeHandler: null as ((event: CloseEvent) => Promise<void> | void) | null,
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
      return path ? path.split("|") : null;
    }
    if (command === "read_file") {
      const content = harness.files.get(args.path as string);
      if (content === undefined) throw new Error("missing file");
      return { content, encoding: "utf-8" };
    }
    if (command === "write_file") {
      if (harness.writeGate) await harness.writeGate;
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
    onCloseRequested: (handler: (event: CloseEvent) => Promise<void> | void) => {
      harness.closeHandler = handler;
      return Promise.resolve(() => {
        harness.closeHandler = null;
      });
    },
    close: vi.fn(),
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
  }),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  ask: (...args: unknown[]) => harness.ask(...args),
}));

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
const save = () => act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
const tabNames = () => screen.getAllByRole("tab").map((tab) => tab.textContent);

beforeEach(() => {
  harness.grid = null;
  harness.files = new Map([
    ["C:\\work\\空.csv", ""],
    ["C:\\work\\空.json", "[]\n"],
    ["C:\\work\\空.yaml", "# 在庫\n"],
    ["C:\\work\\ノート.md", "# ノート\n\n本文\n"],
    ["C:\\work\\b.csv", "a,b\n1,2\n"],
  ]);
  harness.openQueue = [];
  harness.writes = [];
  harness.writeGate = null;
  harness.closeHandler = null;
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
  delete (window as unknown as Record<string, unknown>).showOpenFilePicker;
  vi.restoreAllMocks();
});

describe("opening blank files", () => {
  it.each<[string, string, string]>([
    ["C:\\work\\空.csv", "空.csv", ""],
    ["C:\\work\\空.json", "空.json", "[]\n"],
    ["C:\\work\\空.yaml", "空.yaml", "# 在庫\n"],
    ["C:\\work\\ノート.md", "ノート.md", "# ノート\n\n本文\n"],
  ])("writes an untouched blank file back unchanged (%s)", async (path, name, content) => {
    render(<App />);
    await openPath(path);
    expect(harness.grid).not.toBeNull();
    expect(tabNames()).toEqual([name]);
    await save();
    expect(harness.writes).toEqual([{ path, content }]);
  });

  it.each<[string, string]>([
    ["C:\\work\\空.csv", "品名"],
    ["C:\\work\\空.json", '[\n  {\n    "品名": ""\n  }\n]\n'],
    ["C:\\work\\ノート.md", "# ノート\n\n本文\n\n| 品名 |\n| --- |\n"],
  ])("writes typed cells to the same file (%s)", async (path, expected) => {
    render(<App />);
    await openPath(path);
    await edit(0, 0, "品名");
    await save();
    expect(harness.writes).toEqual([{ path, content: expected }]);
  });

  it("is clean again when undo empties the sheet", async () => {
    render(<App />);
    await openPath("C:\\work\\空.csv");
    await edit(0, 0, "品名");
    expect(tabNames()).toEqual(["● 空.csv"]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(tabNames()).toEqual(["空.csv"]);
  });

  it("goes back to the original text when everything is cleared after a save", async () => {
    render(<App />);
    await openPath("C:\\work\\空.json");
    await edit(0, 0, "品名");
    await save();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await save();
    expect(harness.writes).toHaveLength(2);
    expect(harness.writes[1]?.content).toBe("[]\n");
  });

  it("says when a Markdown document has no table", async () => {
    render(<App />);
    await openPath("C:\\work\\ノート.md");
    const region = screen.getByRole("region", { name: "Notices" });
    expect(within(region).getByText(t("toastLoadedNoTable"))).toBeInTheDocument();
  });

  it("opens the next file in its own tab", async () => {
    render(<App />);
    await openPath("C:\\work\\空.csv");
    await openPath("C:\\work\\b.csv");
    expect(tabNames()).toEqual(["空.csv", "b.csv"]);
  });

  it("does the same in the browser build", async () => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    const written: string[] = [];
    const bytes = new Uint8Array(0);
    const file = {
      name: "空.csv",
      size: 0,
      slice: () => new Blob([]),
      text: async () => "",
      arrayBuffer: async () => bytes.buffer,
    } as unknown as File;
    const handle = {
      name: "空.csv",
      getFile: async () => file,
      createWritable: async () => ({
        write: async (data: string) => void written.push(data),
        close: async () => undefined,
      }),
    };
    (window as unknown as Record<string, unknown>).showOpenFilePicker = vi
      .fn()
      .mockResolvedValue([handle]);

    render(<App />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));
    expect(harness.grid).not.toBeNull();
    await save();
    expect(written).toHaveLength(1);
    expect(written[0]!.length).toBe(0);
  });
});
