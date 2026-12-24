import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SheetMeta } from "../types/sheet";

const invoke = vi.fn();
const listeners = new Map<string, () => void>();
// Resolves when the native side has registered a listener.
let registered: Promise<void> = Promise.resolve();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (event: string, handler: () => void) => {
    await registered;
    listeners.set(event, handler);
    return () => listeners.delete(event);
  },
}));

import { useFile } from "../hooks/useFile";

const STARTUP_PATH = "C:\\work\\data.csv";

function setup({
  dirty = false,
  confirm = true,
  pending = [[STARTUP_PATH]] as string[][],
  shownPath = undefined as string | undefined,
}) {
  const queue = [...pending];
  invoke.mockImplementation((command: string) => {
    if (command === "take_pending_files") {
      return Promise.resolve(queue.shift() ?? []);
    }
    if (command === "read_file") {
      return Promise.resolve({ content: "a,b\n1,2\n", encoding: "utf-8" });
    }
    return Promise.reject(new Error(`unexpected command ${command}`));
  });
  const loadData = vi.fn();
  const confirmDiscard = vi.fn(() => confirm);
  const onToast = vi.fn();
  renderHook(() =>
    useFile({
      loadData,
      completeSave: vi.fn(),
      getRows: () => [],
      getMeta: () => ({ dirty, filePath: shownPath }) as SheetMeta,
      onToast,
      confirmDiscard,
    }),
  );
  return { loadData, confirmDiscard, onToast };
}

const commands = () => invoke.mock.calls.map(([command]) => command);

describe("opening the file the app was started with", () => {
  beforeEach(() => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  });
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    invoke.mockReset();
    listeners.clear();
    registered = Promise.resolve();
  });

  it("loads the file named at launch", async () => {
    const { loadData } = setup({});
    await waitFor(() => expect(loadData).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledWith("read_file", { path: STARTUP_PATH });
    expect(loadData.mock.calls[0][1]).toMatchObject({
      filePath: STARTUP_PATH,
      fileName: "data.csv",
      format: "csv",
    });
  });

  it("stays empty when the app was started without a file", async () => {
    const { loadData, onToast } = setup({ pending: [] });
    await waitFor(() => expect(commands()).toContain("take_pending_files"));
    await Promise.resolve();
    expect(commands()).not.toContain("read_file");
    expect(loadData).not.toHaveBeenCalled();
    expect(onToast).not.toHaveBeenCalled();
  });

  it("keeps unsaved work when the file shown is reloaded and the user declines", async () => {
    const { loadData, confirmDiscard } = setup({
      dirty: true,
      confirm: false,
      shownPath: STARTUP_PATH,
    });
    await waitFor(() => expect(confirmDiscard).toHaveBeenCalledTimes(1));
    expect(loadData).not.toHaveBeenCalled();
  });

  it("opens a different file in a new tab without asking", async () => {
    const { loadData, confirmDiscard } = setup({ dirty: true, shownPath: "C:\\work\\other.csv" });
    await waitFor(() => expect(loadData).toHaveBeenCalledTimes(1));
    expect(confirmDiscard).not.toHaveBeenCalled();
  });

  it("opens every file it was started with", async () => {
    const second = "C:\\work\\more.csv";
    const { loadData } = setup({ pending: [[STARTUP_PATH, second]] });
    await waitFor(() => expect(loadData).toHaveBeenCalledTimes(2));
    expect(loadData.mock.calls.map(([, meta]) => meta.filePath)).toEqual([STARTUP_PATH, second]);
  });

  it("loads a file delivered while the app is already running", async () => {
    const { loadData } = setup({ pending: [[], [STARTUP_PATH]] });
    await waitFor(() => expect(listeners.has("plainsheet://open-file")).toBe(true));
    expect(loadData).not.toHaveBeenCalled();
    listeners.get("plainsheet://open-file")?.();
    await waitFor(() => expect(loadData).toHaveBeenCalledTimes(1));
  });

  it("loads a file handed over before the window listens for more files", async () => {
    let register: () => void = () => undefined;
    registered = new Promise<void>((resolve) => {
      register = resolve;
    });
    const waiting: string[][] = [];
    const { loadData } = setup({ pending: waiting });
    invoke.mockImplementation(async (command: string) =>
      command === "take_pending_files"
        ? waiting.splice(0).flat()
        : { content: "a,b\n1,2\n", encoding: "utf-8" },
    );
    await act(async () => undefined);
    // The event that announces this file has no listener yet.
    waiting.push([STARTUP_PATH]);
    await act(async () => register());
    await waitFor(() => expect(loadData).toHaveBeenCalledTimes(1));
  });

  it("still reads the rest of a multi-file open when another file arrives meanwhile", async () => {
    const big = "C:\\work\\big.csv";
    const second = "C:\\work\\second.csv";
    const other = "C:\\work\\other.csv";
    const queue: string[][] = [[big, second], [other]];
    let releaseBig: () => void = () => undefined;
    const bigRead = new Promise<void>((resolve) => {
      releaseBig = resolve;
    });
    invoke.mockImplementation(async (command: string, args: { path?: string } = {}) => {
      if (command === "take_pending_files") return queue.shift() ?? [];
      if (command === "read_file") {
        if (args.path === big) await bigRead;
        return { content: "a,b\n1,2\n", encoding: "utf-8" };
      }
      throw new Error(`unexpected command ${command}`);
    });
    const loadData = vi.fn();
    renderHook(() =>
      useFile({
        loadData,
        completeSave: vi.fn(),
        getRows: () => [],
        getMeta: () => ({ dirty: false }) as SheetMeta,
        onToast: vi.fn(),
        confirmDiscard: () => true,
      }),
    );
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("read_file", { path: big }));
    await waitFor(() => expect(listeners.has("plainsheet://open-file")).toBe(true));
    // A second launch hands over another file while the first one still loads.
    listeners.get("plainsheet://open-file")?.();
    await waitFor(() => expect(loadData).toHaveBeenCalledTimes(1));
    await act(async () => releaseBig());
    await waitFor(() => expect(loadData).toHaveBeenCalledTimes(3));
    const opened = loadData.mock.calls.map(([, meta]) => (meta as SheetMeta).filePath);
    expect([...opened].sort()).toEqual([big, other, second].sort());
  });
});
