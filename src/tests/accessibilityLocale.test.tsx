import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { HelpModal } from "../components/HelpModal";
import { SettingsModal } from "../components/SettingsModal";
import { TabBar } from "../components/TabBar";
import { createDocument } from "../hooks/useDocuments";
import { setLocale } from "../lib/i18n";
import { DEFAULT_SETTINGS, loadSettings, SETTINGS_STORAGE_KEY } from "../lib/settings";

beforeEach(() => {
  localStorage.clear();
  setLocale("en");
  document.documentElement.lang = "ja";
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  cleanup();
  setLocale("ja");
  document.documentElement.lang = "ja";
  localStorage.removeItem(SETTINGS_STORAGE_KEY);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("keyboard navigation and modal focus management", () => {
  it("supports roving tabindex, Arrow/Home/End navigation, and non-nested close buttons in TabBar", () => {
    const docs = ["first.csv", "middle.csv", "last.csv"].map((fileName) =>
      createDocument([[""]], { fileName }),
    );
    function Harness() {
      const [list, setList] = useState(docs);
      const [activeId, setActiveId] = useState(docs[0]!.id);
      return (
        <TabBar
          documents={list}
          activeId={activeId}
          onSelect={setActiveId}
          onClose={(id) => {
            const idx = list.findIndex((doc) => doc.id === id);
            const next = list.filter((doc) => doc.id !== id);
            setList(next);
            setActiveId(next[Math.min(idx, next.length - 1)]!.id);
          }}
          onNew={vi.fn()}
        />
      );
    }

    render(<Harness />);
    const tablist = screen.getByRole("tablist");
    expect(within(tablist).queryByRole("button", { name: "New tab" })).not.toBeInTheDocument();

    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]!.querySelector("button")).toBeNull();
    tabs[0]!.focus();

    for (const [key, expected] of [
      ["ArrowLeft", 2],
      ["ArrowRight", 0],
      ["ArrowRight", 1],
      ["End", 2],
      ["Home", 0],
    ] as const) {
      fireEvent.keyDown(document.activeElement!, { key });
      expect(tabs[expected]).toHaveFocus();
      tabs.forEach((tab, index) => {
        expect(tab).toHaveAttribute("tabindex", expected === index ? "0" : "-1");
        expect(tab).toHaveAttribute("aria-selected", expected === index ? "true" : "false");
      });
    }

    const firstClose = within(tabs[0]!.parentElement!).getByRole("button", { name: "Close tab" });
    firstClose.focus();
    fireEvent.click(firstClose);
    expect(screen.getByRole("tab", { name: "middle.csv" })).toHaveFocus();
  });

  it("initializes, traps, and restores focus in Settings, Help, and Confirm dialogs", () => {
    const action = vi.fn();
    function Harness() {
      const [open, setOpen] = useState<"settings" | "help" | "confirm" | null>(null);
      const close = () => setOpen(null);
      const [zebra, setZebra] = useState(true);
      return (
        <>
          <button onClick={() => setOpen("settings")}>Settings opener</button>
          <button onClick={() => setOpen("help")}>Help opener</button>
          <button onClick={() => setOpen("confirm")}>Confirm opener</button>
          <SettingsModal
            open={open === "settings"}
            encoding="utf-8"
            newline="LF"
            zebra={zebra}
            headerHighlight
            csvFormulaGuard={false}
            omitEmptyCells={false}
            theme="light"
            locale="en"
            onEncodingChange={action}
            onNewlineChange={action}
            onZebraChange={setZebra}
            onHeaderHighlightChange={action}
            onCsvFormulaGuardChange={action}
            onOmitEmptyCellsChange={action}
            onThemeChange={action}
            onLocaleChange={action}
            onClose={close}
          />
          <HelpModal open={open === "help"} onClose={close} />
          <ConfirmDialog open={open === "confirm"} onConfirm={action} onCancel={close} />
        </>
      );
    }

    render(<Harness />);

    const settingsOpener = screen.getByRole("button", { name: "Settings opener" });
    settingsOpener.focus();
    fireEvent.click(settingsOpener);
    let dialog = within(screen.getByRole("dialog", { name: "Settings" }));
    const encoding = dialog.getByRole("combobox", { name: "Encoding" });
    const closeBtn = dialog.getByRole("button", { name: "Close" });
    expect(encoding).toHaveFocus();
    fireEvent.keyDown(encoding, { key: "Tab", shiftKey: true });
    expect(closeBtn).toHaveFocus();
    fireEvent.keyDown(closeBtn, { key: "Tab" });
    expect(encoding).toHaveFocus();
    fireEvent.keyDown(encoding, { key: "Escape" });
    expect(settingsOpener).toHaveFocus();

    const helpOpener = screen.getByRole("button", { name: "Help opener" });
    helpOpener.focus();
    fireEvent.click(helpOpener);
    dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("button", { name: "Close" })).toHaveFocus();
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    expect(helpOpener).toHaveFocus();

    const confirmOpener = screen.getByRole("button", { name: "Confirm opener" });
    confirmOpener.focus();
    fireEvent.click(confirmOpener);
    dialog = within(screen.getByRole("dialog"));
    const cancel = dialog.getByRole("button", { name: "Cancel" });
    const del = dialog.getByRole("button", { name: "Delete" });
    expect(cancel).toHaveFocus();
    settingsOpener.focus();
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true });
    expect(del).toHaveFocus();
    fireEvent.keyDown(del, { key: "Escape" });
    expect(confirmOpener).toHaveFocus();
    expect(action).not.toHaveBeenCalled();
  });
});

describe("settings language switch", () => {
  it("switches open settings and UI immediately, updates document lang, and persists locale", () => {
    setLocale("ja");
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "設定" }));
    fireEvent.change(screen.getByRole("combobox", { name: "言語" }), { target: { value: "en" } });

    expect(screen.getByRole("dialog", { name: "Settings" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Language" })).toHaveValue("en");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("button", { name: "Settings" })).toBeVisible();
    expect(document.documentElement.lang).toBe("en");
    expect(loadSettings().locale).toBe("en");
  });

  it("uses persisted locale on initial render and updates document lang", () => {
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, locale: "en" }),
    );
    setLocale("ja");
    render(<App />);
    expect(screen.getByRole("button", { name: "Settings" })).toBeVisible();
    expect(document.documentElement.lang).toBe("en");
  });
});
