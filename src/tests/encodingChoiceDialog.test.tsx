import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EncodingChoiceDialog } from "../components/EncodingChoiceDialog";
import { encodingLabel } from "../lib/formatLabels";
import { setLocale, t } from "../lib/i18n";

beforeEach(() => {
  setLocale("en");
});

afterEach(() => {
  cleanup();
  setLocale("ja");
});

describe("EncodingChoiceDialog", () => {
  it("offers reading again first and keeps the two choices apart", () => {
    const onReload = vi.fn();
    const onUseForSaving = vi.fn();
    render(
      <EncodingChoiceDialog
        name="在庫.csv"
        current="utf-8"
        next="cp932"
        hasEdits={false}
        onReload={onReload}
        onUseForSaving={onUseForSaving}
        onClose={vi.fn()}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Change the encoding to Shift_JIS" });
    expect(dialog).toBeInTheDocument();
    const reloadButton = screen.getByRole("button", {
      name: "Fix garbled text (read again as Shift_JIS)",
    });
    const saveButton = screen.getByRole("button", {
      name: "Save as Shift_JIS from now on",
    });
    expect(reloadButton).toHaveFocus();

    fireEvent.click(reloadButton);
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onUseForSaving).not.toHaveBeenCalled();

    fireEvent.click(saveButton);
    expect(onUseForSaving).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("says that edits will be asked about", () => {
    const { rerender } = render(
      <EncodingChoiceDialog
        name="在庫.csv"
        current="utf-8"
        next="cp932"
        hasEdits={true}
        onReload={vi.fn()}
        onUseForSaving={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const reloadButton = screen.getByRole("button", {
      name: "Fix garbled text (read again as Shift_JIS)",
    });
    expect(reloadButton).toHaveAccessibleDescription(
      `${t("encodingReloadHelp")} ${t("encodingReloadAsksNext")}`,
    );

    rerender(
      <EncodingChoiceDialog
        name="在庫.csv"
        current="utf-8"
        next="cp932"
        hasEdits={false}
        onReload={vi.fn()}
        onUseForSaving={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(reloadButton).toHaveAccessibleDescription(t("encodingReloadHelp"));
  });

  it("explains why the saving choice is not available", () => {
    render(
      <EncodingChoiceDialog
        name="在庫.json"
        current="utf-8"
        next="cp932"
        hasEdits={false}
        saveBlockedReason={t("encodingUtf8Only")}
        onReload={vi.fn()}
        onUseForSaving={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const saveButton = screen.getByRole("button", {
      name: "Save as Shift_JIS from now on",
    });
    expect(saveButton).toBeDisabled();
    expect(saveButton).toHaveAccessibleDescription(t("encodingUtf8Only"));
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(
      <EncodingChoiceDialog
        name="在庫.csv"
        current="utf-8"
        next="cp932"
        hasEdits={false}
        onReload={vi.fn()}
        onUseForSaving={vi.fn()}
        onClose={onClose}
      />,
    );

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("encodingLabel names all five encodings", () => {
    expect(encodingLabel("utf-8")).toBe("UTF-8");
    expect(encodingLabel("utf-8-bom")).toBe("UTF-8 BOM");
    expect(encodingLabel("cp932")).toBe("Shift_JIS");
    expect(encodingLabel("euc-jp")).toBe("EUC-JP");
    expect(encodingLabel("latin-1")).toBe("Latin-1");
  });
});
