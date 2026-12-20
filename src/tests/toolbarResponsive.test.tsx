import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toolbar } from "../components/Toolbar";
import { setLocale } from "../lib/i18n";

let media: EventTarget & { matches: boolean };

function renderToolbar(overrides: Partial<Parameters<typeof Toolbar>[0]> = {}) {
  const action = vi.fn();
  const saveAs = vi.fn();
  render(
    <Toolbar
      canUndo={false}
      canRedo={true}
      canDeleteRow={false}
      canDeleteColumn={true}
      onNew={action}
      onOpen={action}
      onSave={action}
      onSaveAs={saveAs}
      onSearch={action}
      onUndo={action}
      onRedo={action}
      onInsertRow={action}
      onInsertColumn={action}
      onDeleteRow={action}
      onDeleteColumn={action}
      onAutoFit={action}
      onAiCopy={action}
      onSettings={action}
      onHelp={action}
      {...overrides}
    />,
  );
  return { saveAs };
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
    for (const name of ["New sheet", "Open", "Save", "Search", "Settings"]) {
      expect(screen.getByRole("button", { name })).toBeVisible();
    }
    const more = screen.getByRole("button", { name: "More actions" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Save As" })).not.toBeInTheDocument();

    fireEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Redo" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Delete row" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete column" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Help" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Save As" }));
    expect(saveAs).toHaveBeenCalledOnce();
    expect(more).toHaveFocus();
    expect(more).toHaveAttribute("aria-expanded", "false");
  });

  it("dismisses overflow menu on Escape and exposes secondary actions after resizing wider", () => {
    renderToolbar();
    const more = screen.getByRole("button", { name: "More actions" });
    fireEvent.click(more);
    const saveAs = screen.getByRole("button", { name: "Save As" });
    saveAs.focus();
    fireEvent.keyDown(saveAs, { key: "Escape" });
    expect(more).toHaveFocus();
    expect(more).toHaveAttribute("aria-expanded", "false");

    act(() => {
      media.matches = false;
      media.dispatchEvent(new Event("change"));
    });
    expect(screen.queryByRole("button", { name: "More actions" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save As" })).toBeVisible();
  });

  it("falls back to wide mode when matchMedia is unavailable", () => {
    vi.stubGlobal("matchMedia", undefined);
    renderToolbar();
    expect(screen.queryByRole("button", { name: "More actions" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save As" })).toBeVisible();
  });
});
