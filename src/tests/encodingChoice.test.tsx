import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { GridCellKind, type DataEditorProps } from "@glideapps/glide-data-grid";
import App from "../App";
import { setLocale, t } from "../lib/i18n";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
  files: new Map<string, string>(),
  openQueue: [] as string[],
  reads: [] as { path: string; encoding?: string }[],
  writes: [] as { path: string; content: string; encoding: string }[],
  hold: false,
  pending: [] as (() => void)[],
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
      const path = args.path as string;
      const encoding = args.encoding as string | undefined;
      harness.reads.push({ path, encoding });
      const content = harness.files.get(path);
      if (content === undefined) throw new Error("missing file");
      return { content, encoding: encoding ?? "utf-8" };
    }
    if (command === "write_file") {
      const write = {
        path: args.path as string,
        content: args.content as string,
        encoding: args.encoding as string,
      };
      const finish = () => {
        harness.writes.push(write);
        harness.files.set(write.path, write.content);
      };
      if (!harness.hold) {
        finish();
        return null;
      }
      return new Promise((resolve) => {
        harness.pending.push(() => {
          finish();
          resolve(null);
        });
      });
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
const grid = () => harness.grid!;
const cell = (col: number, row: number) => {
  const value = grid().getCellContent([col, row]);
  return value.kind === GridCellKind.Text ? value.data : "";
};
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
const select = (name: string) => screen.getByRole("combobox", { name }) as HTMLSelectElement;
const choose = (name: string, value: string) =>
  act(async () => fireEvent.change(select(name), { target: { value } }));
const openSettings = async () => {
  if (!screen.queryByRole("combobox", { name: "Encoding" })) await clickButton("Settings");
};

beforeEach(() => {
  harness.grid = null;
  harness.files = new Map([[A, "id,name\n1,orig-a\n"]]);
  harness.openQueue = [];
  harness.reads = [];
  harness.writes = [];
  harness.hold = false;
  harness.pending = [];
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

describe("encoding change choice", () => {
  it("asks what to do for a file opened from disk", async () => {
    render(<App />);
    await openPath(A);
    await openSettings();
    await choose("Encoding", "cp932");

    const dialogs = screen.getAllByRole("dialog");
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0]).toHaveAccessibleName("Change the encoding to Shift_JIS");
    expect(tabNames()).toEqual(["a.csv"]);
  });

  it("reads the file again in the chosen encoding", async () => {
    render(<App />);
    await openPath(A);
    await openSettings();
    await choose("Encoding", "cp932");
    await clickButton("Fix garbled text (read again as Shift_JIS)");

    expect(harness.reads).toEqual([
      { path: A, encoding: undefined },
      { path: A, encoding: "cp932" },
    ]);
    expect(harness.writes).toHaveLength(0);
  });

  it("asks before it drops edits", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "EDITED");
    await openSettings();
    await choose("Encoding", "cp932");
    await clickButton("Fix garbled text (read again as Shift_JIS)");

    expect(harness.ask).toHaveBeenCalledTimes(1);
    expect(harness.reads).toHaveLength(1);
    expect(cell(1, 1)).toBe("EDITED");
  });

  it("does not ask about edits after only a column width change", async () => {
    render(<App />);
    await openPath(A);
    await act(async () => {
      grid().onColumnResizeStart?.({ title: "A", id: "0", width: 120 }, 120, 0, 120);
      grid().onColumnResize?.({ title: "A", id: "0", width: 120 }, 180, 0, 180);
      grid().onColumnResizeEnd?.({ title: "A", id: "0", width: 180 }, 180, 0, 180);
    });
    await openSettings();
    await choose("Encoding", "cp932");
    await clickButton("Fix garbled text (read again as Shift_JIS)");

    expect(harness.ask).not.toHaveBeenCalled();
    expect(harness.reads).toHaveLength(2);
  });

  it("changes only how the file is saved", async () => {
    render(<App />);
    await openPath(A);
    await openSettings();
    await choose("Encoding", "cp932");
    await clickButton("Save as Shift_JIS from now on");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(tabNames()).toEqual(["● a.csv"]);
    await clickButton("Save");
    expect(harness.writes).toHaveLength(1);
    expect(harness.writes[0]?.encoding).toBe("cp932");
  });

  it("leaves everything as it was on Cancel", async () => {
    render(<App />);
    await openPath(A);
    await openSettings();
    await choose("Encoding", "cp932");
    await clickButton("Cancel");

    expect(tabNames()).toEqual(["a.csv"]);
    await openSettings();
    expect(select("Encoding").value).toBe("utf-8");
  });

  it("switches between UTF-8 and UTF-8 BOM without asking", async () => {
    render(<App />);
    await openPath(A);
    await openSettings();
    await choose("Encoding", "utf-8-bom");

    const dialogs = screen.getAllByRole("dialog");
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0]).toHaveAccessibleName("Settings");
    expect(tabNames()).toEqual(["● a.csv"]);
  });

  it("does not ask for a sheet that has no file", async () => {
    render(<App />);
    await act(async () => fireEvent.click(screen.getAllByRole("button", { name: "New sheet" })[0]!));
    await openSettings();
    await choose("Encoding", "cp932");

    const dialogs = screen.getAllByRole("dialog");
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0]).toHaveAccessibleName("Settings");
  });

  it("does not read the file while it is being saved", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "EDITED");
    harness.hold = true;
    await clickButton("Save");
    expect(harness.pending).toHaveLength(1);

    await openSettings();
    await choose("Encoding", "cp932");
    await clickButton("Fix garbled text (read again as Shift_JIS)");

    expect(harness.reads).toHaveLength(1);
    expect(screen.getByText(t("toastSaveInProgress"))).toBeInTheDocument();
  });
});
