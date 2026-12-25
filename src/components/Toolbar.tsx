import {
  Bot,
  CircleHelp,
  Columns3,
  FilePlus2,
  FolderOpen,
  MoreHorizontal,
  Rows3,
  Redo2,
  Save,
  SaveAll,
  Search,
  Settings,
  Trash2,
  Undo2,
} from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { t } from "../lib/i18n";

const COMPACT_TOOLBAR_QUERY = "(max-width: 1150px)";

function getCompactMediaQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return null;
  }
  return window.matchMedia(COMPACT_TOOLBAR_QUERY);
}

function subscribeToCompactToolbar(notify: () => void) {
  const media = getCompactMediaQuery();
  if (!media || typeof media.addEventListener !== "function") {
    return () => undefined;
  }
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

function isCompactToolbar(): boolean {
  return Boolean(getCompactMediaQuery()?.matches);
}

type ToolbarAction = {
  label: string;
  title: string;
  icon: typeof FilePlus2;
  action: () => void;
  disabled?: boolean;
  danger?: boolean;
};

type ToolbarProps = {
  canUndo: boolean;
  canRedo: boolean;
  // Whether the selection holds data rows / columns to delete. When it does
  // not, the buttons are disabled instead of answering a click with an error.
  canDeleteRow?: boolean;
  canDeleteColumn?: boolean;
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onSearch: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onInsertRow: () => void;
  onInsertColumn: () => void;
  onDeleteRow: () => void;
  onDeleteColumn: () => void;
  onAutoFit: () => void;
  onAiCopy: () => void;
  onSettings: () => void;
  onHelp: () => void;
};

// The button's name, with its shortcut, as a tooltip.
const tip = (label: string, keys?: string) => (keys ? `${label} (${keys})` : label);

function OverflowActionButton({
  item: { label, title, icon: Icon, disabled, danger },
  onClick,
}: {
  item: ToolbarAction;
  onClick: () => void;
}) {
  return (
    <button
      className={`toolbar__button${danger ? " toolbar__button--danger" : ""}`}
      type="button"
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={16} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

export function Toolbar({
  canUndo,
  canRedo,
  canDeleteRow = true,
  canDeleteColumn = true,
  onNew,
  onOpen,
  onSave,
  onSaveAs,
  onSearch,
  onUndo,
  onRedo,
  onInsertRow,
  onInsertColumn,
  onDeleteRow,
  onDeleteColumn,
  onAutoFit,
  onAiCopy,
  onSettings,
  onHelp,
}: ToolbarProps) {
  const compact = useSyncExternalStore(subscribeToCompactToolbar, isCompactToolbar, () => false);
  const [expanded, setExpanded] = useState(false);
  const overflowRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const overflowMenuId = useId();

  useEffect(() => {
    if (!compact) {
      setExpanded(false);
      return;
    }
    if (!expanded) {
      return;
    }
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !overflowRef.current?.contains(event.target)) {
        setExpanded(false);
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [compact, expanded]);

  const dismissAndFocus = () => {
    setExpanded(false);
    triggerRef.current?.focus();
  };

  const overflowActions: ToolbarAction[] = [
    {
      label: t("saveAs"),
      title: tip(t("saveAs"), "Ctrl+Shift+S"),
      icon: SaveAll,
      action: onSaveAs,
    },
    {
      label: t("undo"),
      title: tip(t("undo"), "Ctrl+Z"),
      icon: Undo2,
      action: onUndo,
      disabled: !canUndo,
    },
    {
      label: t("redo"),
      title: tip(t("redo"), "Ctrl+Y"),
      icon: Redo2,
      action: onRedo,
      disabled: !canRedo,
    },
    { label: t("insertRow"), title: t("insertRow"), icon: Rows3, action: onInsertRow },
    { label: t("insertColumn"), title: t("insertColumn"), icon: Columns3, action: onInsertColumn },
    {
      label: t("deleteRow"),
      title: t("deleteRow"),
      icon: Trash2,
      action: onDeleteRow,
      disabled: !canDeleteRow,
      danger: true,
    },
    {
      label: t("deleteCol"),
      title: t("deleteCol"),
      icon: Trash2,
      action: onDeleteColumn,
      disabled: !canDeleteColumn,
      danger: true,
    },
    { label: t("autoFit"), title: t("autoFit"), icon: Columns3, action: onAutoFit },
    { label: t("aiCopy"), title: t("aiCopy"), icon: Bot, action: onAiCopy },
    { label: t("help"), title: t("help"), icon: CircleHelp, action: onHelp },
  ];

  return (
    <nav className="toolbar" aria-label={t("toolbarLabel")}>
      <button
        className="toolbar__button"
        type="button"
        aria-label={t("newSheet")}
        title={t("newSheet")}
        onClick={onNew}
      >
        <FilePlus2 size={16} aria-hidden="true" />
        <span>{t("newFile")}</span>
      </button>
      <button
        className="toolbar__button"
        type="button"
        aria-label={t("open")}
        title={tip(t("open"), "Ctrl+O")}
        onClick={onOpen}
      >
        <FolderOpen size={16} aria-hidden="true" />
        <span>{t("open")}</span>
      </button>
      <button
        className="toolbar__button"
        type="button"
        aria-label={t("save")}
        title={tip(t("save"), "Ctrl+S")}
        onClick={onSave}
      >
        <Save size={16} aria-hidden="true" />
        <span>{t("save")}</span>
      </button>
      {!compact ? (
        <>
          <button
            className="toolbar__button"
            type="button"
            aria-label={t("saveAs")}
            title={tip(t("saveAs"), "Ctrl+Shift+S")}
            onClick={onSaveAs}
          >
            <SaveAll size={16} aria-hidden="true" />
            <span>{t("saveAs")}</span>
          </button>
          <div className="toolbar__separator" />
        </>
      ) : null}
      <button
        className="toolbar__button"
        type="button"
        aria-label={t("search")}
        title={tip(t("search"), "Ctrl+F")}
        onClick={onSearch}
      >
        <Search size={16} aria-hidden="true" />
        <span>{t("search")}</span>
      </button>
      {!compact ? (
        <>
          <button
            className="toolbar__iconButton"
            type="button"
            aria-label={t("undo")}
            title={tip(t("undo"), "Ctrl+Z")}
            disabled={!canUndo}
            onClick={onUndo}
          >
            <Undo2 size={16} aria-hidden="true" />
          </button>
          <button
            className="toolbar__iconButton"
            type="button"
            aria-label={t("redo")}
            title={tip(t("redo"), "Ctrl+Y")}
            disabled={!canRedo}
            onClick={onRedo}
          >
            <Redo2 size={16} aria-hidden="true" />
          </button>
          <div className="toolbar__separator" />
          <button
            className="toolbar__button"
            type="button"
            aria-label={t("insertRow")}
            title={t("insertRow")}
            onClick={onInsertRow}
          >
            <Rows3 size={16} aria-hidden="true" />
            <span>{t("insertRow")}</span>
          </button>
          <button
            className="toolbar__button"
            type="button"
            aria-label={t("insertColumn")}
            title={t("insertColumn")}
            onClick={onInsertColumn}
          >
            <Columns3 size={16} aria-hidden="true" />
            <span>{t("insertColumn")}</span>
          </button>
          <button
            className="toolbar__button toolbar__button--danger"
            type="button"
            aria-label={t("deleteRow")}
            title={t("deleteRow")}
            disabled={!canDeleteRow}
            onClick={onDeleteRow}
          >
            <Trash2 size={16} aria-hidden="true" />
            <span>{t("deleteRow")}</span>
          </button>
          <button
            className="toolbar__button toolbar__button--danger"
            type="button"
            aria-label={t("deleteCol")}
            title={t("deleteCol")}
            disabled={!canDeleteColumn}
            onClick={onDeleteColumn}
          >
            <Trash2 size={16} aria-hidden="true" />
            <span>{t("deleteCol")}</span>
          </button>
          <div className="toolbar__separator" />
          <button
            className="toolbar__button"
            type="button"
            aria-label={t("autoFit")}
            title={t("autoFit")}
            onClick={onAutoFit}
          >
            <Columns3 size={16} aria-hidden="true" />
            <span>{t("autoFit")}</span>
          </button>
          <button
            className="toolbar__button"
            type="button"
            aria-label={t("aiCopy")}
            title={t("aiCopy")}
            onClick={onAiCopy}
          >
            <Bot size={16} aria-hidden="true" />
            <span>{t("aiCopy")}</span>
          </button>
        </>
      ) : null}
      <div className="toolbar__spacer" />
      <button
        className="toolbar__iconButton"
        type="button"
        aria-label={t("settings")}
        title={t("settings")}
        onClick={onSettings}
      >
        <Settings size={16} aria-hidden="true" />
      </button>
      {!compact ? (
        <button
          className="toolbar__iconButton"
          type="button"
          aria-label={t("help")}
          title={t("help")}
          onClick={onHelp}
        >
          <CircleHelp size={16} aria-hidden="true" />
        </button>
      ) : (
        <div
          className="toolbar__overflow"
          ref={overflowRef}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setExpanded(false);
            }
          }}
          onKeyDown={(event) => {
            if (expanded && event.key === "Escape") {
              event.stopPropagation();
              dismissAndFocus();
            }
          }}
        >
          <button
            className="toolbar__iconButton"
            type="button"
            ref={triggerRef}
            aria-label={t("moreActions")}
            title={t("moreActions")}
            aria-expanded={expanded}
            aria-controls={overflowMenuId}
            onClick={() => setExpanded((value) => !value)}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
          </button>
          <div className="toolbar__overflowActions" id={overflowMenuId} hidden={!expanded}>
            {overflowActions.map((item) => (
              <OverflowActionButton
                key={item.label}
                item={item}
                onClick={() => {
                  dismissAndFocus();
                  item.action();
                }}
              />
            ))}
          </div>
        </div>
      )}
    </nav>
  );
}
