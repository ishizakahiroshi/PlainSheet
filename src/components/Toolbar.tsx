import {
  ArrowUpDown,
  BetweenHorizontalStart,
  BetweenVerticalStart,
  CircleHelp,
  ClipboardCopy,
  FolderOpen,
  Funnel,
  MoreHorizontal,
  Pin,
  Redo2,
  Save,
  Search,
  Settings,
  Undo2,
} from "lucide-react";
import { useSyncExternalStore } from "react";
import { t } from "../lib/i18n";
import type { MenuAnchor, MenuEntry } from "../lib/menu";
import { MenuButton } from "./MenuButton";

export type ToolbarTier = "wide" | "medium" | "compact" | "narrow";

export const TOOLBAR_QUERIES: readonly (readonly [ToolbarTier, string])[] = [
  ["narrow", "(max-width: 679px)"],
  ["compact", "(max-width: 1019px)"],
  ["medium", "(max-width: 1179px)"],
];

function getToolbarTier(): ToolbarTier {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "wide";
  }
  for (const [tier, query] of TOOLBAR_QUERIES) {
    if (window.matchMedia(query)?.matches) {
      return tier;
    }
  }
  return "wide";
}

function subscribeToolbarTier(notify: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const cleanups: (() => void)[] = [];
  for (const [, query] of TOOLBAR_QUERIES) {
    const media = window.matchMedia(query);
    if (media && typeof media.addEventListener === "function") {
      media.addEventListener("change", notify);
      cleanups.push(() => media.removeEventListener("change", notify));
    }
  }
  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}

type ToolbarProps = {
  canUndo: boolean;
  canRedo: boolean;
  unsaved: boolean;
  onOpen: () => void;
  onSave: () => void;
  onSearch: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onInsertRow: () => void;
  onInsertColumn: () => void;
  onFilter: (anchor: MenuAnchor) => void;
  filterOpen: boolean;
  filtered: boolean;
  onFreeze: () => void;
  frozen: boolean;
  freezeTitle: string;
  onAiCopy: () => void;
  onSettings: () => void;
  onHelp: () => void;
  saveMenu: () => readonly MenuEntry[];
  rowMenu: () => readonly MenuEntry[];
  columnMenu: () => readonly MenuEntry[];
  sortMenu: () => readonly MenuEntry[];
};

const tip = (label: string, keys?: string) => (keys ? `${label} (${keys})` : label);

export function Toolbar({
  canUndo,
  canRedo,
  unsaved,
  onOpen,
  onSave,
  onSearch,
  onUndo,
  onRedo,
  onInsertRow,
  onInsertColumn,
  onFilter,
  filterOpen,
  filtered,
  onFreeze,
  frozen,
  freezeTitle,
  onAiCopy,
  onSettings,
  onHelp,
  saveMenu,
  rowMenu,
  columnMenu,
  sortMenu,
}: ToolbarProps) {
  const tier = useSyncExternalStore(subscribeToolbarTier, getToolbarTier, () => "wide");
  const isWide = tier === "wide";
  const showMediumText = tier === "wide" || tier === "medium";
  const showPrimaryText = tier !== "narrow";
  const saveVariant = unsaved ? "btn btn--primary" : "btn btn--quiet";

  const overflowMenu = (): readonly MenuEntry[] => [
    { kind: "submenu", id: "more-row", label: t("rowMenu"), items: [...rowMenu()] },
    { kind: "submenu", id: "more-column", label: t("columnMenu"), items: [...columnMenu()] },
    { kind: "submenu", id: "more-sort", label: t("toolbarSort"), items: [...sortMenu()] },
    { kind: "item", id: "more-freeze", label: freezeTitle, action: onFreeze },
    { kind: "separator" },
    { kind: "item", id: "more-ai-copy", label: t("aiCopy"), action: onAiCopy },
    { kind: "item", id: "more-help", label: t("help"), action: onHelp },
  ];

  return (
    <nav className="toolbar" aria-label={t("toolbarLabel")}>
      <button
        className={showPrimaryText ? "btn btn--quiet" : "btn btn--quiet btn--icon"}
        type="button"
        aria-label={t("open")}
        title={tip(t("open"), "Ctrl+O")}
        onClick={onOpen}
      >
        <FolderOpen size={16} aria-hidden="true" />
        {showPrimaryText ? <span>{t("open")}</span> : null}
      </button>
      <div className="btnGroup">
        <button
          className={showPrimaryText ? saveVariant : `${saveVariant} btn--icon`}
          type="button"
          aria-label={t("save")}
          title={tip(t("save"), "Ctrl+S")}
          onClick={onSave}
        >
          <Save size={16} aria-hidden="true" />
          {showPrimaryText ? <span>{t("save")}</span> : null}
        </button>
        <MenuButton
          label={t("saveMenu")}
          entries={saveMenu}
          chevron
          className={saveVariant}
        />
      </div>
      <div className="toolbar__separator" />
      <button
        className="btn btn--quiet btn--icon"
        type="button"
        aria-label={t("undo")}
        title={tip(t("undo"), "Ctrl+Z")}
        disabled={!canUndo}
        onClick={onUndo}
      >
        <Undo2 size={16} aria-hidden="true" />
      </button>
      <button
        className="btn btn--quiet btn--icon"
        type="button"
        aria-label={t("redo")}
        title={tip(t("redo"), "Ctrl+Y")}
        disabled={!canRedo}
        onClick={onRedo}
      >
        <Redo2 size={16} aria-hidden="true" />
      </button>
      <div className="toolbar__separator" />
      {tier !== "narrow" ? (
        <>
          <div className="btnGroup">
            <button
              className={showMediumText ? "btn btn--quiet" : "btn btn--quiet btn--icon"}
              type="button"
              aria-label={t("insertRow")}
              title={t("insertRowBelow")}
              onClick={onInsertRow}
            >
              <BetweenHorizontalStart size={16} aria-hidden="true" />
              {showMediumText ? <span>{t("insertRow")}</span> : null}
            </button>
            <MenuButton label={t("rowMenu")} entries={rowMenu} chevron />
          </div>
          <div className="btnGroup">
            <button
              className={showMediumText ? "btn btn--quiet" : "btn btn--quiet btn--icon"}
              type="button"
              aria-label={t("insertColumn")}
              title={t("insertColRight")}
              onClick={onInsertColumn}
            >
              <BetweenVerticalStart size={16} aria-hidden="true" />
              {showMediumText ? <span>{t("insertColumn")}</span> : null}
            </button>
            <MenuButton label={t("columnMenu")} entries={columnMenu} chevron />
          </div>
          <div className="toolbar__separator" />
          <MenuButton
            label={t("toolbarSort")}
            icon={ArrowUpDown}
            text={showMediumText ? t("toolbarSort") : undefined}
            entries={sortMenu}
            className={showMediumText ? "btn btn--quiet" : "btn btn--quiet btn--icon"}
          />
        </>
      ) : null}
      <button
        className={`btn btn--quiet${showMediumText ? "" : " btn--icon"}${filtered ? " btn--active" : ""}`}
        type="button"
        aria-label={t("toolbarFilter")}
        title={t("toolbarFilter")}
        aria-haspopup="dialog"
        aria-expanded={filterOpen}
        data-filter-trigger="true"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          onFilter({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
        }}
      >
        <Funnel size={16} aria-hidden="true" />
        {showMediumText ? <span>{t("toolbarFilter")}</span> : null}
      </button>
      {tier !== "narrow" ? (
        <>
          <button
            className={isWide ? "btn btn--quiet" : "btn btn--quiet btn--icon"}
            type="button"
            aria-label={t("toolbarFreeze")}
            title={freezeTitle}
            aria-pressed={frozen}
            onClick={onFreeze}
          >
            <Pin size={16} aria-hidden="true" />
            {isWide ? <span>{t("toolbarFreeze")}</span> : null}
          </button>
          <div className="toolbar__separator" />
        </>
      ) : null}
      <button
        className={showMediumText ? "btn btn--quiet" : "btn btn--quiet btn--icon"}
        type="button"
        aria-label={t("search")}
        title={tip(t("search"), "Ctrl+F")}
        onClick={onSearch}
      >
        <Search size={16} aria-hidden="true" />
        {showMediumText ? <span>{t("search")}</span> : null}
      </button>
      <div className="toolbar__spacer" />
      {tier !== "narrow" ? (
        <button
          className={isWide ? "btn btn--quiet" : "btn btn--quiet btn--icon"}
          type="button"
          aria-label={t("aiCopy")}
          title={t("aiCopy")}
          onClick={onAiCopy}
        >
          <ClipboardCopy size={16} aria-hidden="true" />
          {isWide ? <span>{t("aiCopy")}</span> : null}
        </button>
      ) : null}
      <button
        className="btn btn--quiet btn--icon"
        type="button"
        aria-label={t("settings")}
        title={t("settings")}
        onClick={onSettings}
      >
        <Settings size={16} aria-hidden="true" />
      </button>
      {tier !== "narrow" ? (
        <button
          className="btn btn--quiet btn--icon"
          type="button"
          aria-label={t("help")}
          title={t("help")}
          onClick={onHelp}
        >
          <CircleHelp size={16} aria-hidden="true" />
        </button>
      ) : (
        <MenuButton
          label={t("moreActions")}
          icon={MoreHorizontal}
          entries={overflowMenu}
          className="btn btn--quiet btn--icon"
        />
      )}
    </nav>
  );
}
