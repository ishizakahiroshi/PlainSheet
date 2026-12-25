import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toolbar } from "../components/Toolbar";
import { setLocale } from "../lib/i18n";
import type { MenuEntry } from "../lib/menu";

let media: EventTarget & { matches: boolean };

function renderToolbar(overrides: Partial<Parameters<typeof Toolbar>[0]> = {}) {
  const action = vi.fn();
  const saveAs = vi.fn();
  const deleteRow = vi.fn();
  const saveMenu = (): MenuEntry[] => [
    { kind: "item", id: "save-as", label: "Save As", shortcut: "Ctrl+Shift+S", action: saveAs },
  ];
  const rowMenu = (): MenuEntry[] => [
    { kind: "item", id: "row-delete", label: "Delete selected rows (1)", danger: true, action: deleteRow },
  ];
  const columnMenu = (): MenuEntry[] => [
    { kind: "item", id: "column-fit", label: "Auto-fit columns", action },
  ];
  const sortMenu = (): MenuEntry[] => [
    { kind: "item", id: "sort-asc", label: "Sort ascending", action },
  ];
  const view = render(
    <Toolbar
      canUndo={false}
      canRedo={true}
      unsaved={false}
      onOpen={action}
      onSave={action}
      onSearch={action}
      onUndo={action}
      onRedo={action}
      onInsertRow={action}
      onInsertColumn={action}
      onFilter={action}
      filterOpen={false}
      filtered={false}
      onFreeze={action}
      frozen={false}
      freezeTitle="Freeze up to column A"
      onAiCopy={action}
      onSettings={action}
      onHelp={action}
      saveMenu={saveMenu}
      rowMenu={rowMenu}
      columnMenu={columnMenu}
      sortMenu={sortMenu}
      {...overrides}
    />,
  );
  return { saveAs, deleteRow, ...view };
}

function stubWidth(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const match = query.match(/max-width:\s*(\d+)px/);
    const max = match ? Number(match[1]) : Infinity;
    return Object.assign(new EventTarget(), { matches: width <= max });
  });
}

describe("responsive toolbar", () => {
  beforeEach(() => {
    setLocale("en");
    media = Object.assign(new EventTarget(), { matches: true });
    vi.stubGlobal("matchMedia", () => media);
  });

  afterEach(() => {
    cleanup();
    setLocale("ja");
    vi.unstubAllGlobals();
  });

  it("keeps primary actions visible and dispatches secondary actions from the overflow menu", () => {
    const { saveAs } = renderToolbar();
    for (const name of ["Open", "Save", "Undo", "Redo", "Filter", "Search", "Settings"]) {
      expect(screen.getByRole("button", { name })).toBeVisible();
    }
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Redo" })).toBeEnabled();

    const more = screen.getByRole("button", { name: "More actions" });
    expect(more).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("menuitem", { name: "Help" })).toBeVisible();

    const rowSub = screen.getByRole("menuitem", { name: "Row menu" });
    rowSub.focus();
    fireEvent.keyDown(rowSub, { key: "ArrowRight" });
    expect(screen.getByRole("menuitem", { name: "Delete selected rows (1)" })).toBeVisible();

    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Delete selected rows (1)" }), {
      key: "Tab",
    });

    const saveMenuButton = screen.getByRole("button", { name: "Save menu" });
    fireEvent.click(saveMenuButton);
    fireEvent.click(screen.getByRole("menuitem", { name: "Save As" }));
    expect(saveAs).toHaveBeenCalledOnce();
    expect(saveMenuButton).toHaveFocus();
    expect(saveMenuButton).toHaveAttribute("aria-expanded", "false");
  });

  it("dismisses overflow menu on Escape and exposes secondary actions after resizing wider", () => {
    renderToolbar();
    const more = screen.getByRole("button", { name: "More actions" });
    fireEvent.click(more);
    const help = screen.getByRole("menuitem", { name: "Help" });
    help.focus();
    fireEvent.keyDown(help, { key: "Escape" });
    expect(more).toHaveFocus();
    expect(more).toHaveAttribute("aria-expanded", "false");

    act(() => {
      media.matches = false;
      media.dispatchEvent(new Event("change"));
    });
    expect(screen.queryByRole("button", { name: "More actions" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Help" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Row menu" })).toBeVisible();
  });

  it("falls back to wide mode when matchMedia is unavailable", () => {
    vi.stubGlobal("matchMedia", undefined);
    renderToolbar();
    expect(screen.queryByRole("button", { name: "More actions" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Help" })).toBeVisible();
    expect(screen.getByText("Insert row")).toBeVisible();
  });

  it("picks one of four layouts from the width", () => {
    stubWidth(1180);
    renderToolbar();
    expect(screen.getByText("AI copy")).toBeVisible();
    cleanup();

    stubWidth(1179);
    renderToolbar();
    expect(screen.queryByText("AI copy")).toBeNull();
    expect(screen.getByText("Insert row")).toBeVisible();
    cleanup();

    stubWidth(1019);
    renderToolbar();
    expect(screen.queryByText("Insert row")).toBeNull();
    expect(screen.getByText("Save")).toBeVisible();
    cleanup();

    stubWidth(679);
    renderToolbar();
    expect(screen.queryByText("Save")).toBeNull();
    expect(screen.getByRole("button", { name: "More actions" })).toBeVisible();
  });

  it("fills the Save button only while there are unsaved changes", () => {
    stubWidth(1200);
    const { rerender } = renderToolbar({ unsaved: true });
    expect(screen.getByRole("button", { name: "Save" })).toHaveClass("btn--primary");

    const action = vi.fn();
    rerender(
      <Toolbar
        canUndo={false}
        canRedo={false}
        unsaved={false}
        onOpen={action}
        onSave={action}
        onSearch={action}
        onUndo={action}
        onRedo={action}
        onInsertRow={action}
        onInsertColumn={action}
        onFilter={action}
        filterOpen={false}
        filtered={false}
        onFreeze={action}
        frozen={false}
        freezeTitle="Freeze up to column A"
        onAiCopy={action}
        onSettings={action}
        onHelp={action}
        saveMenu={() => []}
        rowMenu={() => []}
        columnMenu={() => []}
        sortMenu={() => []}
      />,
    );
    expect(screen.getByRole("button", { name: "Save" })).toHaveClass("btn--quiet");
  });
});
