import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildContextMenu,
  type ContextMenuInput,
  type MenuActionId,
} from "../lib/contextMenuEntries";
import { setLocale } from "../lib/i18n";
import type { MenuEntry } from "../lib/menu";

function baseInput(overrides: Partial<ContextMenuInput> = {}): ContextMenuInput {
  return {
    kind: "cell",
    row: { indexes: [4, 5, 6, 7, 8], deleteIndexes: [4, 5, 6, 7, 8], insertCount: 5 },
    column: { indexes: [1, 2, 3], deleteIndexes: [1, 2, 3], insertCount: 3 },
    columnLabel: "C 数量",
    freezeTo: 2,
    matchWidth: 160,
    columnFiltered: false,
    frozen: false,
    hasHidden: false,
    note: null,
    ...overrides,
  };
}

function shape(entries: readonly MenuEntry[]): string[] {
  return entries.map((entry) => {
    if (entry.kind === "separator") return "|";
    if (entry.kind === "note") return "note";
    if (entry.kind === "submenu") return `${entry.id}>`;
    return entry.id;
  });
}

function findById(entries: readonly MenuEntry[], id: string) {
  return entries.find((entry) => (entry.kind === "item" || entry.kind === "submenu") && entry.id === id);
}

afterEach(() => {
  setLocale("ja");
});

describe("contextMenuEntries", () => {
  it("groups the cell menu", () => {
    const entries = buildContextMenu(baseInput({ kind: "cell" }), vi.fn(), () => undefined);
    expect(shape(entries)).toEqual([
      "copy",
      "cut",
      "paste",
      "clear",
      "|",
      "row.duplicate",
      "row.hide",
      "row.insertBefore",
      "row.insertAfter",
      "row.move>",
      "row.delete",
      "|",
      "columns>",
      "sort>",
      "filter.edit",
    ]);
  });

  it("groups the row menu", () => {
    const entries = buildContextMenu(baseInput({ kind: "row" }), vi.fn(), () => undefined);
    expect(shape(entries)).toEqual([
      "copy",
      "cut",
      "paste",
      "clear",
      "|",
      "row.duplicate",
      "row.hide",
      "row.insertBefore",
      "row.insertAfter",
      "row.move>",
      "|",
      "row.delete",
    ]);
  });

  it("groups the column menu", () => {
    const entries = buildContextMenu(baseInput({ kind: "column" }), vi.fn(), () => undefined);
    expect(shape(entries)).toEqual([
      "copy",
      "cut",
      "paste",
      "clear",
      "|",
      "column.duplicate",
      "column.hide",
      "column.insertBefore",
      "column.insertAfter",
      "column.move>",
      "width>",
      "column.delete",
      "|",
      "sort>",
      "filter.edit",
      "freeze",
    ]);
  });

  it("adds what the sheet state needs", () => {
    const entries = buildContextMenu(
      baseInput({
        kind: "column",
        hasHidden: true,
        columnFiltered: true,
        frozen: true,
        note: "断り",
      }),
      vi.fn(),
      () => undefined,
    );
    const list = shape(entries);
    expect(list[0]).toBe("note");
    expect(list[list.indexOf("column.hide") + 1]).toBe("showAll");
    expect(list[list.indexOf("filter.edit") + 1]).toBe("filter.clear");
    expect(list[list.length - 1]).toBe("unfreeze");
  });

  it("puts the target in the names", () => {
    setLocale("ja");
    const entries = buildContextMenu(baseInput({ kind: "cell" }), vi.fn(), () => undefined);
    const labelOf = (id: string) => {
      const found = findById(entries, id);
      return found && (found.kind === "item" || found.kind === "submenu") ? found.label : "";
    };
    expect(labelOf("row.duplicate")).toBe("5〜9 行目を複製");
    expect(labelOf("row.insertBefore")).toBe("上に 5 行追加");
    expect(labelOf("row.move")).toBe("5〜9 行目を動かす");
    expect(labelOf("row.delete")).toBe("5〜9 行目を削除");
    expect(labelOf("columns")).toBe("B〜D 列");
    expect(labelOf("sort")).toBe("C 数量 で並べ替え");
    expect(labelOf("filter.edit")).toBe("C 数量 で絞り込む…");
  });

  it("words the names in English", () => {
    setLocale("en");
    const entries = buildContextMenu(baseInput({ kind: "cell" }), vi.fn(), () => undefined);
    const labelOf = (id: string) => {
      const found = findById(entries, id);
      return found && (found.kind === "item" || found.kind === "submenu") ? found.label : "";
    };
    expect(labelOf("row.duplicate")).toBe("Duplicate rows 5–9");
    expect(labelOf("row.insertBefore")).toBe("Insert 5 rows above");
    expect(labelOf("row.move")).toBe("Move rows 5–9");
    expect(labelOf("row.delete")).toBe("Delete rows 5–9");
    expect(labelOf("columns")).toBe("Columns B–D");
    expect(labelOf("sort")).toBe("Sort by C 数量");
    expect(labelOf("filter.edit")).toBe("Filter by C 数量…");
  });

  it("shows the keys", () => {
    const entries = buildContextMenu(baseInput({ kind: "cell" }), vi.fn(), () => undefined);
    const shortcuts = entries
      .slice(0, 4)
      .map((entry) => (entry.kind === "item" ? entry.shortcut : undefined));
    expect(shortcuts).toEqual(["Ctrl+C", "Ctrl+X", "Ctrl+V", "Delete"]);
  });

  it("disables a submenu only when all of it is off", () => {
    const partial = buildContextMenu(baseInput({ kind: "cell" }), vi.fn(), (id: MenuActionId) =>
      id === "row.moveBefore" ? "端" : undefined,
    );
    const partialMove = findById(partial, "row.move");
    expect(partialMove?.kind).toBe("submenu");
    if (partialMove?.kind === "submenu") {
      expect(partialMove.reason).toBeUndefined();
      const before = findById(partialMove.items, "row.moveBefore");
      expect(before?.kind === "item" ? before.reason : undefined).toBe("端");
    }

    const both = buildContextMenu(baseInput({ kind: "cell" }), vi.fn(), (id: MenuActionId) =>
      id === "row.moveBefore" || id === "row.moveAfter" ? "続いていない" : undefined,
    );
    const bothMove = findById(both, "row.move");
    expect(bothMove?.kind === "submenu" ? bothMove.reason : undefined).toBe("続いていない");
  });

  it("runs the action by its id", () => {
    const run = vi.fn();
    const entries = buildContextMenu(baseInput({ kind: "cell" }), run, () => undefined);
    const del = findById(entries, "row.delete");
    expect(del?.kind).toBe("item");
    if (del?.kind === "item") {
      del.action();
    }
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith("row.delete");
  });
});
