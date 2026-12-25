import React from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataEditorProps } from "@glideapps/glide-data-grid";
import App from "../App";
import { useFile, type LoadResult } from "../hooks/useFile";
import { STREAM_PARSE_THRESHOLD } from "../lib/csv";
import { setLocale, t } from "../lib/i18n";
import { loadToast } from "../lib/notices";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";
import type { SheetMeta } from "../types/sheet";

type ReadEntry =
  | { content: string; encoding?: string; warning?: string | null; gate?: Promise<void> }
  | { error: unknown };

const harness = vi.hoisted(() => ({
  files: new Map<string, ReadEntry>(),
  openQueue: [] as string[][],
  pendingFiles: [] as string[],
  openFileListeners: [] as (() => void)[],
  reads: [] as string[],
}));

vi.mock("@glideapps/glide-data-grid", async (original) => {
  const actual = await original<typeof import("@glideapps/glide-data-grid")>();
  return {
    ...actual,
    DataEditor: React.forwardRef((_props: DataEditorProps, ref) => {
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
    if (command === "take_pending_files") {
      return harness.pendingFiles.splice(0);
    }
    if (command === "open_file_dialog") {
      return harness.openQueue.shift() ?? null;
    }
    if (command === "read_file") {
      const path = args.path as string;
      harness.reads.push(path);
      const entry = harness.files.get(path);
      if (!entry) {
        throw "not-found";
      }
      if ("error" in entry) {
        throw entry.error;
      }
      if (entry.gate) {
        await entry.gate;
      }
      return {
        content: entry.content,
        encoding: entry.encoding ?? "utf-8",
        warning: entry.warning ?? null,
        path,
      };
    }
    throw new Error(`unexpected command ${command}`);
  },
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: (event: string, handler: () => void) => {
    if (event === "plainsheet://open-file") {
      harness.openFileListeners.push(handler);
    }
    return Promise.resolve(() => undefined);
  },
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
  ask: vi.fn().mockResolvedValue(false),
}));

const makeBrowserFile = (name: string, bytes: Uint8Array) =>
  ({
    name,
    size: bytes.length,
    slice: (start?: number, end?: number) => new Blob([bytes.slice(start, end)]),
    text: async () => new TextDecoder("utf-8").decode(bytes),
    arrayBuffer: async () => bytes.slice().buffer,
  }) as unknown as File;

beforeEach(() => {
  harness.files = new Map();
  harness.openQueue = [];
  harness.pendingFiles = [];
  harness.openFileListeners = [];
  harness.reads = [];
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
  delete (window as unknown as Record<string, unknown>).showOpenFilePicker;
  vi.restoreAllMocks();
});

describe("per-file load results and notices", () => {
  it("returns one result per file", async () => {
    const a = "C:\\work\\a.csv";
    const missing = "C:\\work\\missing.csv";
    const bad = "C:\\work\\bad.csv";
    harness.files.set(a, { content: "x\n1\n" });
    harness.files.set(missing, { error: "not-found" });
    harness.files.set(bad, { content: "x\n1\n", warning: "invalid-utf8:3" });
    harness.openQueue.push([a, missing, bad]);

    const onLoadResults = vi.fn();
    const { result } = renderHook(() =>
      useFile({
        loadData: () => true,
        completeSave: vi.fn(),
        getRows: () => [],
        getMeta: () => ({ dirty: false }) as SheetMeta,
        onToast: vi.fn(),
        onLoadResults,
        confirmDiscard: () => true,
      }),
    );

    let results: LoadResult[] = [];
    await act(async () => {
      results = await result.current.openFile();
    });

    expect(results).toEqual([
      { name: "a.csv", status: "loaded", message: null, warning: undefined, documentId: "default" },
      { name: "missing.csv", status: "failed", message: t("toastLoadNotFound") },
      {
        name: "bad.csv",
        status: "loaded",
        message: null,
        warning: t("toastLoadedInvalidUtf8", { count: 3 }),
        documentId: "default",
      },
    ]);
    expect(onLoadResults).toHaveBeenCalledTimes(1);
    expect(onLoadResults).toHaveBeenCalledWith(results);
  });

  it("reports a declined reload as cancelled", async () => {
    const a = "C:\\work\\a.csv";
    harness.files.set(a, { content: "x\n1\n" });
    const loadData = vi.fn();
    const onLoadResults = vi.fn();
    const { result } = renderHook(() =>
      useFile({
        loadData,
        completeSave: vi.fn(),
        getRows: () => [],
        getMeta: () => ({ dirty: true, filePath: a }) as SheetMeta,
        onToast: vi.fn(),
        onLoadResults,
        confirmDiscard: () => false,
      }),
    );

    let results: LoadResult[] = [];
    await act(async () => {
      results = await result.current.loadPath(a);
    });
    expect(results).toEqual([{ name: "a.csv", status: "cancelled", message: null }]);
    expect(loadData).not.toHaveBeenCalled();
  });

  it("reports each of two overlapping loads", async () => {
    const first = "C:\\work\\first.csv";
    const second = "C:\\work\\second.csv";
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    harness.files.set(first, { content: "a\n1\n", gate });
    harness.files.set(second, { content: "b\n2\n" });

    const onLoadResults = vi.fn();
    const { result } = renderHook(() =>
      useFile({
        loadData: () => true,
        completeSave: vi.fn(),
        getRows: () => [],
        getMeta: () => ({ dirty: false }) as SheetMeta,
        onToast: vi.fn(),
        onLoadResults,
        confirmDiscard: () => true,
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    const firstLoad = result.current.loadPath(first);
    await act(async () => {
      harness.pendingFiles.push(second);
      harness.openFileListeners.forEach((listener) => listener());
      await Promise.resolve();
    });
    await act(async () => {
      releaseFirst();
      await firstLoad;
    });

    expect(onLoadResults).toHaveBeenCalledTimes(2);
    const names = onLoadResults.mock.calls.flatMap((call) =>
      (call[0] as LoadResult[]).map((item) => item.name),
    );
    expect(names).toContain("first.csv");
    expect(names).toContain("second.csv");
  });

  it("keeps opening the rest in the browser when one file is not UTF-8", async () => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    const sjis = new Uint8Array([0x83, 0x65, 0x83, 0x58, 0x83, 0x67]);
    const utf8 = new TextEncoder().encode("a,b\n1,2\n");
    const stock = makeBrowserFile("在庫.csv", sjis);
    const sales = makeBrowserFile("売上.csv", utf8);
    (window as unknown as Record<string, unknown>).showOpenFilePicker = vi.fn().mockResolvedValue([
      { name: "在庫.csv", getFile: async () => stock, createWritable: vi.fn() },
      { name: "売上.csv", getFile: async () => sales, createWritable: vi.fn() },
    ]);

    const loadData = vi.fn(() => true);
    const onLoadResults = vi.fn();
    const { result } = renderHook(() =>
      useFile({
        loadData,
        completeSave: vi.fn(),
        getRows: () => [],
        getMeta: () => ({ dirty: false }) as SheetMeta,
        onToast: vi.fn(),
        onLoadResults,
        confirmDiscard: () => true,
      }),
    );

    let results: LoadResult[] = [];
    await act(async () => {
      results = await result.current.openFile();
    });

    expect(loadData).toHaveBeenCalledTimes(1);
    expect(results).toEqual([
      { name: "在庫.csv", status: "failed", message: t("toastLoadNotUtf8") },
      {
        name: "売上.csv",
        status: "loaded",
        message: null,
        warning: undefined,
        documentId: "default",
      },
    ]);
  });

  it("reports a picked file that cannot be read and opens the rest", async () => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    const utf8 = new TextEncoder().encode("a,b\n1,2\n");
    const good = makeBrowserFile("good.csv", utf8);
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    (window as unknown as Record<string, unknown>).showOpenFilePicker = vi.fn().mockResolvedValue([
      {
        name: "broken.csv",
        getFile: async () => {
          throw new Error("cannot read");
        },
        createWritable: vi.fn(),
      },
      { name: "good.csv", getFile: async () => good, createWritable: vi.fn() },
    ]);

    const { result } = renderHook(() =>
      useFile({
        loadData: () => true,
        completeSave: vi.fn(),
        getRows: () => [],
        getMeta: () => ({ dirty: false }) as SheetMeta,
        onToast: vi.fn(),
        confirmDiscard: () => true,
      }),
    );

    let results: LoadResult[] = [];
    await act(async () => {
      results = await result.current.openFile();
    });

    expect(clickSpy).not.toHaveBeenCalled();
    expect(results).toEqual([
      { name: "broken.csv", status: "failed", message: t("toastLoadFailed") },
      {
        name: "good.csv",
        status: "loaded",
        message: null,
        warning: undefined,
        documentId: "default",
      },
    ]);
  });

  it("names the file that could not be opened when three are opened at once", async () => {
    const a = "C:\\work\\a.csv";
    const missing = "C:\\work\\missing.csv";
    const b = "C:\\work\\b.csv";
    harness.files.set(a, { content: "id\n1\n" });
    harness.files.set(b, { content: "id\n2\n" });
    harness.openQueue.push([a, missing, b]);

    render(<App />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Couldn't open 1 of 3 files.");
    expect(alert).toHaveTextContent("missing.csv");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["a.csv", "b.csv"]);
  });

  it("keeps a content warning on the tab it is about", async () => {
    const a = "C:\\work\\a.csv";
    const b = "C:\\work\\b.csv";
    harness.files.set(a, { content: "id\n1\n", warning: "invalid-utf8:2" });
    harness.files.set(b, { content: "id\n2\n" });
    harness.openQueue.push([a], [b]);

    render(<App />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));

    expect(screen.queryByRole("region", { name: "Notices" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "a.csv" }));
    const region = screen.getByRole("region", { name: "Notices" });
    expect(within(region).getByText(t("toastLoadedInvalidUtf8", { count: 2 }))).toBeInTheDocument();
  });

  it("picks the short message from the results", () => {
    expect(
      loadToast([{ name: "a.csv", status: "loaded", message: null, documentId: "doc-1" }]),
    ).toBe(t("toastLoaded"));
    expect(
      loadToast([
        { name: "a.csv", status: "loaded", message: "読み直しました", documentId: "doc-1" },
      ]),
    ).toBe("読み直しました");
    expect(
      loadToast([
        { name: "a.csv", status: "loaded", message: null, documentId: "doc-1" },
        { name: "b.csv", status: "failed", message: "missing" },
      ]),
    ).toBeNull();
    expect(
      loadToast([
        { name: "a.csv", status: "loaded", message: null, warning: "warn", documentId: "doc-1" },
      ]),
    ).toBeNull();
    expect(
      loadToast([{ name: "a.csv", status: "cancelled", message: "キャンセルしました" }]),
    ).toBe("キャンセルしました");
  });

  it("clears a streaming loading toast when a large browser file fails", async () => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    const parts = [
      new TextEncoder().encode("a".repeat(64 * 1024 + 1)),
      Uint8Array.of(0x00),
      new TextEncoder().encode("a".repeat(STREAM_PARSE_THRESHOLD)),
    ];
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.length;
    }
    const largeFile = {
      name: "binary-large.csv",
      size: bytes.length,
      slice: (start = 0, end = bytes.length) => {
        const part = bytes.slice(start, end);
        return {
          size: part.length,
          text: async () => new TextDecoder("utf-8").decode(part),
          arrayBuffer: async () => part.slice().buffer,
        };
      },
      text: async () => new TextDecoder("utf-8").decode(bytes),
      arrayBuffer: async () => bytes.slice().buffer,
      stream: () =>
        new ReadableStream<Uint8Array>({
          start(controller) {
            const step = 64 * 1024;
            for (let i = 0; i < bytes.length; i += step) {
              controller.enqueue(bytes.slice(i, i + step));
            }
            controller.close();
          },
        }),
    } as unknown as File;
    (window as unknown as Record<string, unknown>).showOpenFilePicker = vi
      .fn()
      .mockResolvedValue([
        { name: "binary-large.csv", getFile: async () => largeFile, createWritable: vi.fn() },
      ]);

    render(<App />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));

    expect(await screen.findByText(t("toastLoadBinary"))).toBeInTheDocument();
    expect(document.querySelector(".toast")).toBeNull();
  });
});
