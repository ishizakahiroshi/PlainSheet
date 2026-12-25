import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TabBar } from "../components/TabBar";
import { TitleBar } from "../components/TitleBar";
import type { DocumentSnapshot } from "../hooks/useDocuments";
import { setLocale } from "../lib/i18n";
import { DEFAULT_META, emptyView } from "../types/sheet";

function makeDoc(id: string, fileName: string, dirty = false): DocumentSnapshot {
  return {
    id,
    rows: [["a"]],
    colWidths: {},
    meta: { ...DEFAULT_META, fileName, dirty },
    view: emptyView(),
    selection: { row: 0, col: 0 },
    range: null,
    history: { undo: [], redo: [] },
  };
}

beforeEach(() => {
  setLocale("en");
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

afterEach(() => {
  cleanup();
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  setLocale("ja");
  vi.restoreAllMocks();
});

describe("TitleBar and TabBar", () => {
  it("leaves a place to drag the window", () => {
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    const docs = [makeDoc("1", "stock.csv")];
    const { container } = render(
      <TitleBar>
        <TabBar
          documents={docs}
          activeId="1"
          onSelect={vi.fn()}
          onClose={vi.fn()}
          onNew={vi.fn()}
        />
      </TitleBar>,
    );

    const header = container.querySelector("header.titleBar");
    const icon = container.querySelector("img.titleBar__icon");
    const drag = container.querySelector(".titleBar__drag");
    const tab = screen.getByRole("tab", { name: "stock.csv" });

    expect(header).toHaveAttribute("data-tauri-drag-region");
    expect(icon).toHaveAttribute("data-tauri-drag-region");
    expect(drag).toHaveAttribute("data-tauri-drag-region");
    expect(tab).not.toHaveAttribute("data-tauri-drag-region");
  });

  it("shows the window buttons on the desktop only", () => {
    const docs = [makeDoc("1", "stock.csv")];
    const { rerender } = render(
      <TitleBar>
        <TabBar
          documents={docs}
          activeId="1"
          onSelect={vi.fn()}
          onClose={vi.fn()}
          onNew={vi.fn()}
        />
      </TitleBar>,
    );
    expect(screen.queryByRole("button", { name: "Minimize" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Maximize / Restore" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();

    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    rerender(
      <TitleBar>
        <TabBar
          documents={docs}
          activeId="1"
          onSelect={vi.fn()}
          onClose={vi.fn()}
          onNew={vi.fn()}
        />
      </TitleBar>,
    );
    expect(screen.getByRole("button", { name: "Minimize" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Maximize / Restore" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("scrolls the tabs with the wheel", () => {
    const docs = [makeDoc("1", "a.csv"), makeDoc("2", "b.csv")];
    render(
      <TabBar
        documents={docs}
        activeId="1"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNew={vi.fn()}
      />,
    );
    const tablist = screen.getByRole("tablist");
    tablist.scrollLeft = 0;
    fireEvent.wheel(tablist, { deltaX: 0, deltaY: 80 });
    expect(tablist.scrollLeft).toBe(80);
  });

  it("marks an unsaved tab", () => {
    const docs = [makeDoc("1", "在庫.csv", true)];
    render(
      <TabBar
        documents={docs}
        activeId="1"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNew={vi.fn()}
      />,
    );
    const tab = screen.getByRole("tab");
    expect(tab).toHaveTextContent("● 在庫.csv");
    expect(tab.querySelector(".tabBar__dirty")?.textContent).toBe("● ");
  });
});
