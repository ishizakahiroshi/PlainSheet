import React from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataEditorProps } from "@glideapps/glide-data-grid";
import App from "../App";
import { useFile } from "../hooks/useFile";
import { STREAM_PARSE_THRESHOLD } from "../lib/csv";
import { setLocale, t } from "../lib/i18n";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";
import type { SheetMeta } from "../types/sheet";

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

function makeBlobFile(name: string, parts: (string | Uint8Array)[]) {
  const chunks = parts.map((p) => (typeof p === "string" ? new TextEncoder().encode(p) : p));
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return {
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
}

function makeHandle(
  name: string,
  parts: (string | Uint8Array)[],
  closeFn: () => Promise<void> = async () => undefined,
) {
  const write = vi.fn<(content: string) => Promise<void>>().mockResolvedValue(undefined);
  return {
    name,
    getFile: async () => makeBlobFile(name, parts),
    createWritable: vi.fn(async () => ({ write, close: closeFn })),
    write,
  };
}

function deferred() {
  let finish!: () => void;
  const promise = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
}

beforeEach(() => {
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
  delete (window as unknown as Record<string, unknown>).showSaveFilePicker;
  vi.restoreAllMocks();
});

describe("browser file operation safety", () => {
  it("limits browser settings encoding choices to UTF-8 variants and rejects non-UTF-8 browser saves", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const select = screen.getByRole("combobox", { name: "Encoding" }) as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      "utf-8",
      "utf-8-bom",
    ]);

    const onToast = vi.fn();
    const completeSave = vi.fn();
    const handle = makeHandle("sample.csv", ["a,b\n1,2\n"]);
    (window as unknown as Record<string, unknown>).showOpenFilePicker = vi
      .fn()
      .mockResolvedValue([handle]);

    let meta: SheetMeta = {
      encoding: "utf-8",
      newline: "LF",
      delimiter: ",",
      dirty: false,
      csvFormulaGuard: false,
      omitEmptyCells: false,
      format: "csv",
    };
    const { result } = renderHook(() =>
      useFile({
        loadData: (_rows, loadedMeta) => {
          meta = { ...meta, ...loadedMeta };
          return true;
        },
        completeSave,
        getRows: () => [["a", "b"], ["1", "2"]],
        getMeta: () => meta,
        onToast,
        confirmDiscard: () => true,
      }),
    );

    await act(async () => result.current.openFile());
    meta = { ...meta, encoding: "cp932", dirty: true };
    await act(async () => result.current.saveFile());

    expect(handle.createWritable).not.toHaveBeenCalled();
    expect(completeSave).not.toHaveBeenCalled();
    expect(onToast).toHaveBeenLastCalledWith(t("toastSaveFailedEncoding"));
  });

  it("rejects NUL bytes past the initial 64 KiB sample when streaming a large browser file", async () => {
    const binaryLarge = makeHandle("binary-large.csv", [
      "a".repeat(64 * 1024 + 1),
      Uint8Array.of(0x00),
      "a".repeat(STREAM_PARSE_THRESHOLD),
    ]);
    (window as unknown as Record<string, unknown>).showOpenFilePicker = vi
      .fn()
      .mockResolvedValue([binaryLarge]);

    render(<App />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));

    expect(await screen.findByText(t("toastLoadBinary"))).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /binary-large\.csv/ })).not.toBeInTheDocument();
  });

  it("blocks overlapping saves for the same tab until the in-flight write finishes", async () => {
    const firstWrite = deferred();
    let closeCount = 0;
    const handle = makeHandle("queued.csv", ["a\n1\n"], () => {
      closeCount += 1;
      return closeCount === 1 ? firstWrite.promise : Promise.resolve();
    });
    (window as unknown as Record<string, unknown>).showOpenFilePicker = vi
      .fn()
      .mockResolvedValue([handle]);

    render(<App />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "queued.csv" })).toBeInTheDocument(),
    );

    const input = screen.getByRole("textbox", { name: t("formulaInput") });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "first" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(handle.createWritable).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(t("toastSaveInProgress"))).toBeInTheDocument();
    expect(handle.createWritable).toHaveBeenCalledTimes(1);

    await act(async () => firstWrite.finish());
    await waitFor(() => expect(screen.getByRole("tab", { name: "queued.csv" })).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(handle.createWritable).toHaveBeenCalledTimes(2));
  });

  it("keeps a long message on screen until it can be read", async () => {
    const showMessage = async (name: string, parts: (string | Uint8Array)[]) => {
      (window as unknown as Record<string, unknown>).showOpenFilePicker = vi
        .fn()
        .mockResolvedValue([makeHandle(name, parts)]);
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));
    };
    vi.useFakeTimers();
    try {
      render(<App />);
      await showMessage("not-utf8.csv", [Uint8Array.of(0x83, 0x65)]);
      expect(screen.getByText(t("toastLoadNotUtf8"))).toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(10000));
      expect(screen.getByText(t("toastLoadNotUtf8"))).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Dismiss this notice" }));
      expect(screen.queryByText(t("toastLoadNotUtf8"))).not.toBeInTheDocument();

      await showMessage("ok.csv", ["a,b\n"]);
      expect(screen.getByText(t("toastLoaded"))).toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(2000));
      expect(screen.queryByText(t("toastLoaded"))).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
