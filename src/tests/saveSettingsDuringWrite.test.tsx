// A save setting changed while the file is still being written (#14). The
// write carries the settings the save started with, so a change made in the
// meantime is not on disk: the tab must stay unsaved and keep the new value,
// and the next save writes it. The file writes are held by the mock below so
// the settings can change between the start of a save and its completion.
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { GridCellKind, type DataEditorProps } from "@glideapps/glide-data-grid";
import App from "../App";
import { setLocale } from "../lib/i18n";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
  files: new Map<string, string>(),
  openQueue: [] as string[],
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
      const content = harness.files.get(args.path as string);
      if (content === undefined) throw new Error("missing file");
      return { content, encoding: "utf-8" };
    }
    if (command === "write_file") {
      // The bytes are fixed when the write starts; they land when it ends.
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
const showTab = (name: RegExp) =>
  act(async () => fireEvent.click(screen.getByRole("tab", { name })));
const tabNames = () => screen.getAllByRole("tab").map((tab) => tab.textContent);
const select = (name: string) => screen.getByRole("combobox", { name }) as HTMLSelectElement;
const choose = (name: string, value: string) =>
  act(async () => fireEvent.change(select(name), { target: { value } }));
// Starts a save whose write stays pending until finishWrites().
const startHeldSave = async () => {
  harness.hold = true;
  await clickButton("Save");
  expect(harness.pending).toHaveLength(1);
};
const finishWrites = () =>
  act(async () => {
    harness.hold = false;
    for (const finish of harness.pending.splice(0)) finish();
  });
const openSettings = async () => {
  if (!screen.queryByRole("combobox", { name: "Newline" })) await clickButton("Settings");
};

beforeEach(() => {
  harness.grid = null;
  harness.files = new Map([
    [A, "id,name\n1,orig-a\n"],
    [B, "id,name\n2,orig-b\n"],
  ]);
  harness.openQueue = [];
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

describe("a save setting changed while the file is being written (#14)", () => {
  it("keeps a newline changed during the write unsaved and writes it on the next save", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "EDITED");
    await startHeldSave();
    await openSettings();
    await choose("Newline", "CRLF");
    await finishWrites();

    // The first write carries LF, the newline the save started with.
    expect(harness.files.get(A)).toBe("id,name\n1,EDITED\n");
    expect(tabNames()).toEqual(["● a.csv"]);
    expect(select("Newline").value).toBe("CRLF");

    await clickButton("Save");
    expect(harness.files.get(A)).toBe("id,name\r\n1,EDITED\r\n");
    expect(tabNames()).toEqual(["a.csv"]);
  });

  it("keeps the change when the save finishes after switching to another tab", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "EDITED");
    await openPath(B);
    await showTab(/a\.csv/);
    await startHeldSave();
    await openSettings();
    await choose("Newline", "CRLF");
    await showTab(/b\.csv/);
    await finishWrites();

    expect(harness.files.get(A)).toBe("id,name\n1,EDITED\n");
    expect(tabNames()).toEqual(["● a.csv", "b.csv"]);

    await showTab(/a\.csv/);
    await openSettings();
    expect(select("Newline").value).toBe("CRLF");
    await clickButton("Save");
    expect(harness.files.get(A)).toBe("id,name\r\n1,EDITED\r\n");
    expect(tabNames()).toEqual(["a.csv", "b.csv"]);
  });

  it("keeps an encoding chosen during the write instead of restoring the written one", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "EDITED");
    await startHeldSave();
    await openSettings();
    await choose("Encoding", "cp932");
    await clickButton("Save as Shift_JIS from now on");
    await finishWrites();

    expect(harness.writes.map((write) => write.encoding)).toEqual(["utf-8"]);
    await openSettings();
    expect(select("Encoding").value).toBe("cp932");
    expect(tabNames()).toEqual(["● a.csv"]);

    await clickButton("Save");
    expect(harness.writes.map((write) => write.encoding)).toEqual(["utf-8", "cp932"]);
    expect(tabNames()).toEqual(["a.csv"]);
  });

  it("keeps a save guard switched on during the write unsaved", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "=1+1");
    await startHeldSave();
    await openSettings();
    await act(async () =>
      fireEvent.click(screen.getByRole("checkbox", { name: "Formula-injection guard (CSV/TSV)" })),
    );
    await finishWrites();

    expect(harness.files.get(A)).toBe("id,name\n1,=1+1\n");
    expect(tabNames()).toEqual(["● a.csv"]);

    await clickButton("Save");
    expect(harness.files.get(A)).toBe("id,name\n1,'=1+1\n");
    expect(tabNames()).toEqual(["a.csv"]);
  });

  it("is saved when a setting changed during the write is changed back", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "EDITED");
    await startHeldSave();
    await openSettings();
    await choose("Newline", "CRLF");
    await choose("Newline", "LF");
    await finishWrites();

    expect(harness.files.get(A)).toBe("id,name\n1,EDITED\n");
    expect(tabNames()).toEqual(["a.csv"]);
  });

  it("still marks a save without setting changes saved", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "EDITED");
    await startHeldSave();
    await finishWrites();

    expect(harness.files.get(A)).toBe("id,name\n1,EDITED\n");
    expect(tabNames()).toEqual(["a.csv"]);
  });

  it("still keeps an edit made during the write unsaved", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "FIRST");
    await startHeldSave();
    await edit(1, 1, "SECOND");
    await finishWrites();

    expect(harness.files.get(A)).toBe("id,name\n1,FIRST\n");
    expect(tabNames()).toEqual(["● a.csv"]);
  });

  it("does the same in the browser build, writing through the file handle", async () => {
    const browserWindow = window as unknown as Record<string, unknown>;
    delete browserWindow.__TAURI_INTERNALS__;
    const bytes = new TextEncoder().encode("id,name\n1,orig-a\n");
    const file = {
      name: "a.csv",
      size: bytes.length,
      slice: (start?: number, end?: number) => {
        const part = bytes.slice(start, end);
        return {
          size: part.length,
          text: async () => new TextDecoder("utf-8").decode(part),
          arrayBuffer: async () => part.slice().buffer,
        };
      },
      text: async () => new TextDecoder("utf-8").decode(bytes),
      arrayBuffer: async () => bytes.slice().buffer,
    } as unknown as File;
    const written: string[] = [];
    const handle = {
      name: "a.csv",
      getFile: async () => file,
      createWritable: async () => {
        let data = "";
        return {
          write: async (chunk: string) => {
            data = chunk;
          },
          close: () => {
            if (!harness.hold) {
              written.push(data);
              return Promise.resolve();
            }
            return new Promise<void>((resolve) => {
              harness.pending.push(() => {
                written.push(data);
                resolve();
              });
            });
          },
        };
      },
    };
    browserWindow.showOpenFilePicker = vi.fn().mockResolvedValue([handle]);
    try {
      render(<App />);
      await clickButton("Open");
      await edit(1, 1, "EDITED");
      await startHeldSave();
      await openSettings();
      await choose("Newline", "CRLF");
      await finishWrites();

      expect(written).toEqual(["id,name\n1,EDITED\n"]);
      expect(tabNames()).toEqual(["● a.csv"]);
      expect(select("Newline").value).toBe("CRLF");

      await clickButton("Save");
      expect(written).toEqual(["id,name\n1,EDITED\n", "id,name\r\n1,EDITED\r\n"]);
      expect(tabNames()).toEqual(["a.csv"]);
    } finally {
      delete browserWindow.showOpenFilePicker;
    }
  });

  it("writes a newline changed before the save and then marks it saved", async () => {
    render(<App />);
    await openPath(A);
    await openSettings();
    await choose("Newline", "CRLF");
    expect(tabNames()).toEqual(["● a.csv"]);
    await startHeldSave();
    await finishWrites();

    expect(harness.files.get(A)).toBe("id,name\r\n1,orig-a\r\n");
    expect(tabNames()).toEqual(["a.csv"]);
  });
});
