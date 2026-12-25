import { t } from "./i18n";
import type { MenuEntry } from "./menu";
import type { TargetKind } from "./selectionTarget";
import { insertLabel, sentenceStart, targetName } from "./targetLabels";

export type AxisAction =
  | "duplicate"
  | "hide"
  | "insertBefore"
  | "insertAfter"
  | "moveBefore"
  | "moveAfter"
  | "delete";

export type MenuActionId =
  | "copy"
  | "cut"
  | "paste"
  | "clear"
  | "showAll"
  | `row.${AxisAction}`
  | `column.${AxisAction}`
  | "column.fitWidth"
  | "column.matchWidth"
  | "sort.asc"
  | "sort.desc"
  | "filter.edit"
  | "filter.clear"
  | "freeze"
  | "unfreeze";

export type MenuAxis = {
  indexes: readonly number[];
  deleteIndexes: readonly number[];
  insertCount: number;
};

export type ContextMenuInput = {
  kind: TargetKind;
  row: MenuAxis;
  column: MenuAxis;
  columnLabel: string;
  freezeTo: number;
  matchWidth: number;
  columnFiltered: boolean;
  frozen: boolean;
  hasHidden: boolean;
  note: string | null;
};

function sharedReason(reasons: readonly (string | undefined)[]): string | undefined {
  if (reasons.length === 0) {
    return undefined;
  }
  const first = reasons[0];
  if (!first) {
    return undefined;
  }
  return reasons.every((value) => value === first) ? first : undefined;
}

export function buildContextMenu(
  input: ContextMenuInput,
  run: (id: MenuActionId) => void,
  reason: (id: MenuActionId) => string | undefined,
): MenuEntry[] {
  const item = (
    id: MenuActionId,
    label: string,
    extra: { shortcut?: string; danger?: boolean } = {},
  ): MenuEntry => ({
    kind: "item",
    id,
    label,
    action: () => run(id),
    reason: reason(id),
    ...extra,
  });

  const rowTarget = targetName("row", input.row.indexes);
  const rowDeleteTarget = targetName("row", input.row.deleteIndexes);
  const colTarget = targetName("column", input.column.indexes);
  const colDeleteTarget = targetName("column", input.column.deleteIndexes);
  const freezeIndexes = Array.from(
    { length: Math.max(0, input.freezeTo + 1) },
    (_, index) => index,
  );
  const freezeTarget = targetName("column", freezeIndexes);

  const clipboardGroup: MenuEntry[] = [
    item("copy", t("copy"), { shortcut: "Ctrl+C" }),
    item("cut", t("cut"), { shortcut: "Ctrl+X" }),
    item("paste", t("paste"), { shortcut: "Ctrl+V" }),
    item("clear", t("menuClear"), { shortcut: "Delete" }),
  ];

  const rowMoveSubmenu: MenuEntry = {
    kind: "submenu",
    id: "row.move",
    label: t("menuMove", { target: rowTarget }),
    reason: sharedReason([reason("row.moveBefore"), reason("row.moveAfter")]),
    items: [
      item("row.moveBefore", t("menuMoveUp")),
      item("row.moveAfter", t("menuMoveDown")),
    ],
  };

  const columnMoveSubmenu: MenuEntry = {
    kind: "submenu",
    id: "column.move",
    label: t("menuMove", { target: colTarget }),
    reason: sharedReason([reason("column.moveBefore"), reason("column.moveAfter")]),
    items: [
      item("column.moveBefore", t("menuMoveLeft")),
      item("column.moveAfter", t("menuMoveRight")),
    ],
  };

  const widthSubmenu: MenuEntry = {
    kind: "submenu",
    id: "width",
    label: t("menuWidth", { target: colTarget }),
    reason: sharedReason([reason("column.fitWidth"), reason("column.matchWidth")]),
    items: [
      item("column.fitWidth", t("menuFitWidth")),
      item("column.matchWidth", t("matchWidth", { width: input.matchWidth })),
    ],
  };

  const columnsSubmenu: MenuEntry = {
    kind: "submenu",
    id: "columns",
    label: sentenceStart(colTarget),
    items: [
      item("column.duplicate", t("menuDuplicate", { target: colTarget })),
      item("column.hide", t("menuHide", { target: colTarget })),
      item("column.insertBefore", insertLabel("column", "before", input.column.insertCount)),
      item("column.insertAfter", insertLabel("column", "after", input.column.insertCount)),
      item("column.moveBefore", t("menuMoveLeft")),
      item("column.moveAfter", t("menuMoveRight")),
      item("column.fitWidth", t("menuFitWidth")),
      { kind: "separator" },
      item("column.delete", t("menuDelete", { target: colDeleteTarget }), { danger: true }),
    ],
  };

  const sortSubmenu: MenuEntry = {
    kind: "submenu",
    id: "sort",
    label: t("menuSort", { column: input.columnLabel }),
    reason: sharedReason([reason("sort.asc"), reason("sort.desc")]),
    items: [item("sort.asc", t("sortAsc")), item("sort.desc", t("sortDesc"))],
  };

  const filterEntries: MenuEntry[] = [
    item(
      "filter.edit",
      input.columnFiltered
        ? t("menuFilterEdit", { column: input.columnLabel })
        : `${t("filterBy", { column: input.columnLabel })}…`,
    ),
    ...(input.columnFiltered
      ? [item("filter.clear", t("menuFilterClear", { column: input.columnLabel }))]
      : []),
  ];

  const rowDeleteEntry = item("row.delete", t("menuDelete", { target: rowDeleteTarget }), {
    danger: true,
  });

  const entries: MenuEntry[] = [];
  if (input.note) {
    entries.push({ kind: "note", text: input.note });
  }
  entries.push(...clipboardGroup, { kind: "separator" });

  if (input.kind === "cell") {
    entries.push(
      item("row.duplicate", t("menuDuplicate", { target: rowTarget })),
      item("row.hide", t("menuHide", { target: rowTarget })),
      ...(input.hasHidden ? [item("showAll", t("menuShowAll"))] : []),
      item("row.insertBefore", insertLabel("row", "before", input.row.insertCount)),
      item("row.insertAfter", insertLabel("row", "after", input.row.insertCount)),
      rowMoveSubmenu,
      rowDeleteEntry,
      { kind: "separator" },
      columnsSubmenu,
      sortSubmenu,
      ...filterEntries,
    );
  } else if (input.kind === "row") {
    entries.push(
      item("row.duplicate", t("menuDuplicate", { target: rowTarget })),
      item("row.hide", t("menuHide", { target: rowTarget })),
      ...(input.hasHidden ? [item("showAll", t("menuShowAll"))] : []),
      item("row.insertBefore", insertLabel("row", "before", input.row.insertCount)),
      item("row.insertAfter", insertLabel("row", "after", input.row.insertCount)),
      rowMoveSubmenu,
      { kind: "separator" },
      rowDeleteEntry,
    );
  } else {
    entries.push(
      item("column.duplicate", t("menuDuplicate", { target: colTarget })),
      item("column.hide", t("menuHide", { target: colTarget })),
      ...(input.hasHidden ? [item("showAll", t("menuShowAll"))] : []),
      item("column.insertBefore", insertLabel("column", "before", input.column.insertCount)),
      item("column.insertAfter", insertLabel("column", "after", input.column.insertCount)),
      columnMoveSubmenu,
      widthSubmenu,
      item("column.delete", t("menuDelete", { target: colDeleteTarget }), { danger: true }),
      { kind: "separator" },
      sortSubmenu,
      ...filterEntries,
      item("freeze", t("menuFreeze", { target: freezeTarget })),
      ...(input.frozen ? [item("unfreeze", t("unfreeze"))] : []),
    );
  }

  return entries;
}
