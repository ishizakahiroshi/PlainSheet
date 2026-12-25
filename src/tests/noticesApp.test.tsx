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

beforeEach(() => {
  harness.grid = null;
  harness.files = new Map([
    [A, "id,name\n1,orig-a\n"],
    [B, "id,name\n2,orig-b\n"],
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
  vi.restoreAllMocks();
});

describe("notices in App", () => {
  it("keeps the already-open notice on its own tab until it is dismissed", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "EDITED");
    await openPath(B);
    await openPath(A);

    const noticeRegion = screen.getByRole("region", { name: "Notices" });
    expect(within(noticeRegion).getByText(t("toastAlreadyOpenUnsaved"))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "b.csv" }));
    expect(screen.queryByRole("region", { name: "Notices" })).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: /a\.csv/ }));
    expect(
      within(screen.getByRole("region", { name: "Notices" })).getByText(
        t("toastAlreadyOpenUnsaved"),
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss this notice" }));
    expect(screen.queryByRole("region", { name: "Notices" })).toBeNull();
  });

  it("drops a tab's notices when the tab is closed", async () => {
    render(<App />);
    await openPath(A);
    await edit(1, 1, "EDITED");
    await openPath(B);
    await openPath(A);
    expect(screen.getByRole("region", { name: "Notices" })).toBeInTheDocument();

    harness.ask.mockResolvedValueOnce(true);
    const tabA = screen.getByRole("tab", { name: /a\.csv/ });
    await act(async () =>
      fireEvent.click(within(tabA.parentElement!).getByRole("button", { name: "Close tab" })),
    );
    expect(screen.queryByRole("region", { name: "Notices" })).toBeNull();
  });
});
