// Regression tests from the 2026-11-29 audit: the browser build keeps the
// UTF-8 BOM of a file it opened when saving back (U2-B7).
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STREAM_PARSE_THRESHOLD } from "../lib/csv";
import { useFile } from "../hooks/useFile";
import type { CellValue, SheetMeta } from "../types/sheet";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async () => [],
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: () => Promise.resolve(() => undefined),
}));

const browserWindow = window as unknown as Record<string, unknown>;

describe("browser build keeps the UTF-8 BOM of the file it opened (U2-B7)", () => {
  const BOM = [0xef, 0xbb, 0xbf];
  const fileOf = (bytes: Uint8Array, name: string, size = bytes.length) =>
    ({
      name,
      size,
      slice: (start?: number, end?: number) => {
        const part = bytes.slice(start, end);
        // Like Blob.text(), decoding drops a leading BOM.
        return {
          size: part.length,
          text: async () => new TextDecoder("utf-8").decode(part),
          arrayBuffer: async () => part.slice().buffer,
        };
      },
      text: async () => new TextDecoder("utf-8").decode(bytes),
      arrayBuffer: async () => bytes.slice().buffer,
    }) as unknown as File;

  afterEach(() => {
    delete browserWindow.showOpenFilePicker;
  });

  const openAndSave = async (file: File) => {
    delete browserWindow.__TAURI_INTERNALS__;
    const written: string[] = [];
    const handle = {
      name: file.name,
      getFile: async () => file,
      createWritable: async () => ({
        write: async (data: string) => {
          written.push(data);
        },
        close: async () => undefined,
      }),
    };
    browserWindow.showOpenFilePicker = vi.fn().mockResolvedValue([handle]);
    let rows: CellValue[][] = [];
    let meta = { dirty: false } as SheetMeta;
    const loadData = vi.fn((nextRows: CellValue[][], nextMeta: Partial<SheetMeta>) => {
      rows = nextRows;
      meta = { ...meta, ...nextMeta } as SheetMeta;
    });
    const onToast = vi.fn();
    const { result } = renderHook(() =>
      useFile({
        loadData,
        completeSave: vi.fn(),
        getRows: () => rows,
        getMeta: () => meta,
        onToast,
        confirmDiscard: () => true,
      }),
    );
    await act(async () => result.current.openFile());
    expect(loadData, JSON.stringify(onToast.mock.calls)).toHaveBeenCalledTimes(1);
    meta = { ...meta, dirty: true };
    await act(async () => result.current.saveFile());
    return { meta, written };
  };

  it("writes the BOM back when saving over the opened file", async () => {
    const bytes = new Uint8Array([...BOM, ...new TextEncoder().encode("name,city\n1,東京\n")]);
    const { meta, written } = await openAndSave(fileOf(bytes, "bom.csv"));
    expect(meta.encoding).toBe("utf-8-bom");
    expect(written).toHaveLength(1);
    expect(written[0]).toBe("﻿name,city\n1,東京\n");
  });

  it("does not add a BOM to a file that had none", async () => {
    const bytes = new TextEncoder().encode("name,city\n1,東京\n");
    const { meta, written } = await openAndSave(fileOf(bytes, "plain.csv"));
    expect(meta.encoding).toBe("utf-8");
    expect(written[0]).toBe("name,city\n1,東京\n");
  });

  it("notes the BOM of a large file read in chunks", async () => {
    const bytes = new Uint8Array([...BOM, ...new TextEncoder().encode("name,city\n1,東京\n")]);
    const { meta, written } = await openAndSave(
      fileOf(bytes, "large.csv", STREAM_PARSE_THRESHOLD),
    );
    expect(meta.encoding).toBe("utf-8-bom");
    expect(written[0]?.startsWith("﻿name,city\n")).toBe(true);
  });
});
