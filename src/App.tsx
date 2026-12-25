import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ConfirmDialog } from "./components/ConfirmDialog";
import {
  ContextMenu,
  type ContextMenuKind,
  type ContextMenuState,
} from "./components/ContextMenu";
import type { MenuCloseReason } from "./components/MenuList";
import { EmptyState } from "./components/EmptyState";
import { EncodingChoiceDialog } from "./components/EncodingChoiceDialog";
import { FilterPopover, type FilterPopoverState } from "./components/FilterPopover";
import { FormulaBar } from "./components/FormulaBar";
import { HelpModal } from "./components/HelpModal";
import { NoticeBar } from "./components/NoticeBar";
import { SearchPanel, type SearchOptions } from "./components/SearchPanel";
import { SEARCH_TIMEOUT_MS, useSearchHits } from "./hooks/useSearchHits";
import { replaceOffThread, type ReplaceOutcome } from "./lib/replaceOffThread";
import {
  buildMatcher,
  firstHitFrom,
  replaceInRows,
  type ReplaceResult,
  type SearchHit,
} from "./lib/search";
import type { ReplaceRequest } from "./lib/search.worker";
import { GlideSheet } from "./components/GlideSheet";
import { columnName } from "./lib/columns";
import { SettingsModal } from "./components/SettingsModal";
import { StatusBar } from "./components/StatusBar";
import { TabBar } from "./components/TabBar";
import { TitleBar } from "./components/TitleBar";
import { Toast } from "./components/Toast";
import { Toolbar } from "./components/Toolbar";
import { parseClipboardText, clipboardTsv, normalizeRange } from "./lib/clipboard";
import { isBlankRows } from "./lib/blankSheet";
import { confirmDiscard } from "./lib/confirm";
import { setLocale, t } from "./lib/i18n";
import { nearestVisibleRow, updateKeptRows } from "./lib/keptRows";
import type { MenuAnchor, MenuEntry } from "./lib/menu";
import {
  dropDocumentNotices,
  loadToast,
  noticesAfterLoad,
  putNotice,
  removeNotice,
  toastDurationMs,
  visibleNotices,
  type Notice,
  type NoticeAction,
} from "./lib/notices";
import { commitOpenEditor } from "./lib/openEditor";
import { parseCellRef } from "./lib/cellref";
import { sortRows, type SortDirection } from "./lib/sort";
import { MAX_ZOOM, MIN_ZOOM, pushRecentFile, ZOOM_STEP } from "./lib/settings";
import { settingsChangedSince } from "./lib/saveSettings";
import { useDocuments, type ActiveDocumentLive, type DocumentSnapshot } from "./hooks/useDocuments";
import { isTauriRuntime, useFile, type LoadResult, type SaveOutcome } from "./hooks/useFile";
import { useFilter } from "./hooks/useFilter";
import { useHistory } from "./hooks/useHistory";
import { useSelection } from "./hooks/useSelection";
import { useSettings } from "./hooks/useSettings";
import { cloneRows, sameRows } from "./hooks/useSheet";
import { useSheet } from "./hooks/useSheet";
import {
  emptyView,
  MAX_GRID_ROWS,
  MAX_GRID_COLS,
  type HistoryEntry,
  type SheetView,
} from "./types/sheet";
import {
  calculateColumnWidths,
  DEFAULT_COLUMN_WIDTH,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
} from "./lib/columnWidth";
import { TYPE_GAP_COLS, TYPE_GAP_ROWS } from "./lib/gridExtent";
import { buildContextMenu, type MenuActionId } from "./lib/contextMenuEntries";
import { shortText } from "./lib/filterChoice";
import { columnTitle, headerNames } from "./lib/headerNames";
import { numericColumns } from "./lib/numericColumns";
import { insertLabel, targetName, type TargetAxis } from "./lib/targetLabels";
import { applyTheme, resolveTheme, systemPrefersDark, type ResolvedTheme } from "./lib/theme";
import {
  boundedIndexes,
  indexesBetween,
  isContiguous,
  isContiguousIn,
  pasteRows,
  resolveTarget,
  shortRanges,
  targetContiguous,
  targetGrid,
  targetHasContent,
  targetRanges,
  type SelectionTarget,
} from "./lib/selectionTarget";
import type { CellValue, Encoding, Range, Selection, SheetMeta } from "./types/sheet";

type ReplaceAllRequest = Omit<ReplaceRequest, "type">;

type PendingConfirm = {
  action: () => void;
  message: string;
  fallbackFocus: HTMLElement | null;
} | null;

export default function App() {
  const sheet = useSheet();
  const selectionState = useSelection();
  const history = useHistory();
  const workspace = useDocuments();
  const { settings, update: updateSettings } = useSettings();
  const headerRow = settings.useHeaderRow;
  const [loadNonce, setLoadNonce] = useState(0);

  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [filterPopover, setFilterPopover] = useState<FilterPopoverState>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm>(null);
  const [toast, setToast] = useState<{ message: string; action?: NoticeAction } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [encodingChoice, setEncodingChoice] = useState<Encoding | null>(null);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [searchOptions, setSearchOptions] = useState<SearchOptions>({
    regex: false,
    caseSensitive: false,
  });
  const [activeSearchIndex, setActiveSearchIndex] = useState(0);
  const pendingReplaceNavigation = useRef<{
    from: SearchHit;
    // The cell text after the replacement, and where the replaced text ends.
    value: string;
    end: number;
    query: string;
    options: SearchOptions;
    document: string;
    loadNonce: number;
  } | null>(null);
  // Where the next Replace continues inside the cell it just replaced in, so it
  // does not match the text it inserted.
  const replaceCursor = useRef<{
    row: number;
    col: number;
    value: string;
    offset: number;
    query: string;
    options: SearchOptions;
    document: string;
    loadNonce: number;
  } | null>(null);
  const [searchScrollNonce, setSearchScrollNonce] = useState(0);
  const [focusCell, setFocusCell] = useState<{ row: number; col: number; nonce: number } | null>(
    null,
  );
  // Bumped to give the grid the keyboard focus. Without it the focus stays on
  // nothing after Enter in the cell content bar, and arrow keys do nothing.
  const [gridFocusNonce, setGridFocusNonce] = useState(0);
  const focusGrid = () => setGridFocusNonce((nonce) => nonce + 1);
  const resizeTransaction = useRef<{
    id: string;
    entry: HistoryEntry;
    widths: Record<number, number>;
    ending: boolean;
  } | null>(null);
  const [selectedRows, setSelectedRows] = useState<number[]>([]);
  const [selectedColumns, setSelectedColumns] = useState<number[]>([]);

  const [view, setView] = useState<SheetView>(() => ({
    ...emptyView(),
    freezeColumns: settings.freezeColumns,
  }));
  const filter = useFilter({ headerRow, keptRows: view.keptRows });
  const viewRef = useRef(view);
  const selectedRowsRef = useRef(selectedRows),
    selectedColumnsRef = useRef(selectedColumns);
  selectedRowsRef.current = selectedRows;
  selectedColumnsRef.current = selectedColumns;
  const currentView = {
    ...view,
    filters: [...filter.filters].map(([c, values]): [number, string[]] => [c, [...values]]),
  };
  viewRef.current = currentView;
  const revision = useRef({
    value: 0,
    rows: sheet.rows,
    widths: sheet.colWidths,
    view,
    filters: filter.filters,
    id: workspace.activeId,
  });
  if (
    revision.current.rows !== sheet.rows ||
    revision.current.widths !== sheet.colWidths ||
    revision.current.view !== view ||
    revision.current.filters !== filter.filters ||
    revision.current.id !== workspace.activeId
  ) {
    revision.current = {
      value: revision.current.value + 1,
      rows: sheet.rows,
      widths: sheet.colWidths,
      view,
      filters: filter.filters,
      id: workspace.activeId,
    };
  }
  const revisionNumber = revision.current.value;
  useEffect(() => {
    setContextMenu(null);
    setPendingConfirm(null);
    setFilterPopover(null);
    setEncodingChoice(null);
  }, [revisionNumber]);

  const rowsRef = useRef(sheet.rows);
  const metaRef = useRef(sheet.meta);
  const colWidthsRef = useRef(sheet.colWidths);
  const selectionRef = useRef(selectionState.selection);
  const rangeRef = useRef(selectionState.range);

  useEffect(() => {
    rowsRef.current = sheet.rows;
  }, [sheet.rows]);
  useEffect(() => {
    metaRef.current = sheet.meta;
    document.title = `${sheet.meta.dirty ? "● " : ""}${sheet.meta.fileName ?? t("appName")}`;
  }, [sheet.meta]);
  useEffect(() => {
    colWidthsRef.current = sheet.colWidths;
  }, [sheet.colWidths]);
  useEffect(() => {
    selectionRef.current = selectionState.selection;
  }, [selectionState.selection]);
  useEffect(() => {
    rangeRef.current = selectionState.range;
  }, [selectionState.range]);

  useEffect(() => {
    setLocale(settings.locale);
    document.documentElement.lang = settings.locale;
  }, [settings.locale]);

  const [systemIsDark, setSystemIsDark] = useState(() => systemPrefersDark());
  const effectiveTheme: ResolvedTheme = resolveTheme(settings.theme, systemIsDark);

  useEffect(() => {
    applyTheme(effectiveTheme);
  }, [effectiveTheme]);

  useEffect(() => {
    if (settings.theme !== "system") {
      return;
    }
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemIsDark(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [settings.theme]);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      commitOpenEditor();
      if (!workspace.anyDirty && !metaRef.current.dirty) {
        return;
      }
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [workspace.anyDirty]);

  // Unsaved work in any tab. Inactive tabs keep their meta in the workspace;
  // the shown tab's live meta is in useSheet (its workspace copy can be stale).
  const unsavedRef = useRef(false);
  unsavedRef.current =
    sheet.meta.dirty ||
    workspace.documents.some((doc) => doc.id !== workspace.activeId && doc.meta.dirty);

  // Desktop: beforeunload does not run when the window is closed by the OS
  // (Alt+F4, the taskbar, the title bar's own close button). Ask before the
  // window goes away; the window API destroys it unless the handler prevents it.
  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    getCurrentWindow()
      .onCloseRequested(async (event) => {
        commitOpenEditor();
        if (unsavedRef.current && !(await confirmDiscard(t("confirmUnsaved")))) {
          event.preventDefault();
        }
      })
      .then((handler) => {
        if (cancelled) {
          handler();
          return;
        }
        unlisten = handler;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const toastTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    },
    [],
  );
  const hideToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);
  const showToast = useCallback((message: string, action?: NoticeAction) => {
    setToast({ message, action });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, toastDurationMs(message, action !== undefined));
  }, []);

  const [notices, setNotices] = useState<Notice[]>([]);
  const pushNotice = useCallback((notice: Notice) => {
    setNotices((list) => putNotice(list, notice));
  }, []);
  const dismissNotice = useCallback((id: string) => {
    setNotices((list) => removeNotice(list, id));
  }, []);
  const handleLoadResults = useCallback(
    (results: LoadResult[]) => {
      setNotices((list) => noticesAfterLoad(list, results));
      const message = loadToast(results);
      if (message !== null) {
        showToast(message);
      } else {
        hideToast();
      }
    },
    [showToast, hideToast],
  );

  const getLive = useCallback((): ActiveDocumentLive => {
    const snap = history.snapshot();
    return {
      rows: rowsRef.current,
      meta: metaRef.current,
      colWidths: colWidthsRef.current,
      selection: selectionRef.current,
      range: rangeRef.current,
      history: snap,
      view: viewRef.current,
      selectedRows: selectedRowsRef.current,
      selectedColumns: selectedColumnsRef.current,
    };
  }, [history]);

  const applyDocument = useCallback(
    (doc: DocumentSnapshot) => {
      sheet.restoreState(doc.rows, doc.meta, doc.colWidths);
      history.restore(doc.history.undo, doc.history.redo);
      if (doc.range) {
        selectionState.selectRange(doc.range);
      } else {
        selectionState.setSelection(doc.selection);
      }
      const restoredView = doc.view ?? emptyView();
      setView(restoredView);
      filter.restore(restoredView.filters);
      setSelectedRows(doc.selectedRows ?? []);
      setSelectedColumns(doc.selectedColumns ?? []);
      setContextMenu(null);
      setPendingConfirm(null);
    },
    [sheet, history, selectionState, filter],
  );

  const isBlankStarter = useCallback(() => {
    // The rendered sheet can lag behind when several files load in a row:
    // the first file already replaced the blank tab in the documents list.
    const documents = workspace.getDocuments();
    const active = documents[0];
    return (
      documents.length === 1 &&
      !active?.meta.filePath &&
      !active?.meta.fileName &&
      !sheet.meta.dirty &&
      !sheet.meta.filePath &&
      !sheet.meta.fileName &&
      isBlankRows(sheet.rows)
    );
  }, [workspace, sheet.meta, sheet.rows]);

  const loadIntoWorkspace = useCallback(
    (rows: CellValue[][], loadedMeta: Partial<SheetMeta>): boolean => {
      setLoadNonce((n) => n + 1);
      const meta = { ...loadedMeta, savedRows: rows, settingsChanged: false };
      if (isBlankStarter()) {
        workspace.replaceActiveContent(rows, meta);
        sheet.loadData(rows, meta);
        history.reset();
        setView(emptyView());
        setSelectedRows([]);
        setSelectedColumns([]);
        selectionState.setSelection({ row: 0, col: 0 });
        filter.clearAll();
        return true;
      }
      const doc = workspace.openDocument(rows, meta, getLive());
      applyDocument(doc);
      if (doc.meta.dirty) {
        // The file is open in another tab with unsaved edits; openDocument
        // showed that tab instead of reloading it from disk.
        pushNotice({
          id: `already-open:${doc.id}`,
          tone: "info",
          documentId: doc.id,
          message: t("toastAlreadyOpenUnsaved"),
        });
        return false;
      }
      return true;
    },
    [
      isBlankStarter,
      sheet,
      history,
      selectionState,
      filter,
      workspace,
      getLive,
      applyDocument,
      pushNotice,
    ],
  );

  const completeSave = useCallback(
    (docId: string, savedRows: CellValue[][], meta: Partial<SheetMeta>, outcome: SaveOutcome) => {
      const active = workspace.getActiveId() === docId;
      if ("keepDirty" in outcome) {
        // A download leaves the file as it was.
        if (active) {
          sheet.setMeta(meta);
        } else {
          workspace.updateDocumentMeta(docId, () => meta);
        }
        return;
      }
      // The write put these rows in the file with the save settings the save
      // started with. Edits and setting changes made while it was pending are
      // not in the file yet: the tab stays unsaved and keeps their values.
      const settle = (rows: CellValue[][], live: SheetMeta): Partial<SheetMeta> => {
        const pending = settingsChangedSince(outcome.startedWith, live);
        const settingsChanged = Object.keys(pending).length > 0;
        return {
          ...meta,
          ...pending,
          savedRows,
          settingsChanged,
          dirty: settingsChanged || !sameRows(rows, savedRows),
        };
      };
      if (active) {
        sheet.setMeta(settle(rowsRef.current, metaRef.current));
        return;
      }
      workspace.updateDocumentMeta(docId, (doc) => settle(doc.rows, doc.meta));
    },
    [sheet, workspace],
  );

  const file = useFile({
    loadData: loadIntoWorkspace,
    completeSave,
    getRows: () => rowsRef.current,
    getMeta: () => metaRef.current,
    getActiveId: workspace.getActiveId,
    onToast: showToast,
    onLoadResults: handleLoadResults,
    confirmDiscard: () => confirmDiscard(t("confirmUnsaved")),
    confirmOverwrite: () => confirmDiscard(t("confirmOverwriteChanged")),
    onRecentPath: (path) => {
      updateSettings((current) => ({
        recentFiles: pushRecentFile(current.recentFiles, path),
      }));
    },
  });

  const newFile = useCallback(() => {
    setLoadNonce((n) => n + 1);
    if (isBlankStarter()) {
      file.resetSaveTarget?.();
      sheet.loadData([[""]], { fileName: undefined, format: "csv", delimiter: "," });
      history.reset();
      setView(emptyView());
      setSelectedRows([]);
      setSelectedColumns([]);
      selectionState.setSelection({ row: 0, col: 0 });
      filter.clearAll();
      return;
    }
    const doc = workspace.addBlankDocument(getLive());
    applyDocument(doc);
  }, [
    isBlankStarter,
    file,
    sheet,
    history,
    selectionState,
    filter,
    workspace,
    getLive,
    applyDocument,
  ]);

  const switchTab = useCallback(
    (id: string) => {
      const doc = workspace.switchTo(id, getLive());
      if (doc) {
        applyDocument(doc);
      }
    },
    [workspace, getLive, applyDocument],
  );

  const closeTab = useCallback(
    async (id: string) => {
      const target = workspace.documents.find((doc) => doc.id === id);
      if (!target) {
        return;
      }
      const dirty = id === workspace.activeId ? sheet.meta.dirty : target.meta.dirty;
      if (dirty && !(await confirmDiscard(t("confirmCloseTab")))) {
        return;
      }
      file.resetSaveTarget?.(id);
      const result = workspace.closeDocument(id, getLive());
      if (result.closed && result.next) {
        setNotices((list) => dropDocumentNotices(list, id));
        applyDocument(result.next);
      }
    },
    [workspace, sheet.meta.dirty, file, getLive, applyDocument],
  );

  const visibleRows = useMemo(
    () =>
      filter.getVisibleRows(sheet.rows).filter((row) => !view.hiddenRows.includes(row.sourceIndex)),
    [filter, sheet.rows, view.hiddenRows],
  );
  const displayRows = useMemo(() => visibleRows.map((row) => row.values), [visibleRows]);
  const rowSourceIndexes = useMemo(() => visibleRows.map((row) => row.sourceIndex), [visibleRows]);
  const unmatchedKeptRows = useMemo(() => {
    if (!filter.hasFilters || !view.keptRows?.length) {
      return [];
    }
    const hidden = new Set(view.hiddenRows);
    return view.keptRows.filter(
      (row) =>
        row >= 0 &&
        row < sheet.rows.length &&
        !hidden.has(row) &&
        !filter.matchesFilters(sheet.rows[row]!, row),
    );
  }, [filter, sheet.rows, view.keptRows, view.hiddenRows]);
  const activeFilterColumns = useMemo(
    () => [...filter.filters.keys()].sort((a, b) => a - b),
    [filter.filters],
  );
  // Rows past the data are empty and always shown.
  const isRowVisible = useMemo(() => {
    const shown = new Set(rowSourceIndexes);
    return (row: number) => row >= sheet.rows.length || shown.has(row);
  }, [rowSourceIndexes, sheet.rows.length]);
  const isColumnVisible = useMemo(() => {
    const hidden = new Set(view.hiddenColumns);
    return (col: number) => !hidden.has(col);
  }, [view.hiddenColumns]);
  const columnSourceIndexes = useMemo(
    () =>
      indexesBetween(0, sheet.columnCount - 1, sheet.columnCount).filter(
        (c) => !view.hiddenColumns.includes(c),
      ),
    [sheet.columnCount, view.hiddenColumns],
  );

  // The App owns the active source coordinate. Filtering, structural edits and
  // whole-axis context entry must never leave FormulaBar on a source cell that
  // the adapter has to clamp to an unrelated visible highlight.
  useEffect(() => {
    const visibleRows = new Set(rowSourceIndexes);
    const visibleColumns = new Set(columnSourceIndexes);
    const current = selectionState.selection;
    const row =
      current.row < sheet.rows.length && !visibleRows.has(current.row)
        ? nearestVisibleRow(current.row, rowSourceIndexes, sheet.rows.length, headerRow)
        : current.row;
    const col =
      current.col < sheet.columnCount && !visibleColumns.has(current.col)
        ? (columnSourceIndexes[0] ?? sheet.columnCount)
        : current.col;
    const currentRange = selectionState.range;
    const rangeHidden =
      currentRange !== null &&
      !selectedRows.length &&
      !selectedColumns.length &&
      ((currentRange.startRow < sheet.rows.length && !visibleRows.has(currentRange.startRow)) ||
        (currentRange.endRow < sheet.rows.length && !visibleRows.has(currentRange.endRow)) ||
        (currentRange.startCol < sheet.columnCount && !visibleColumns.has(currentRange.startCol)) ||
        (currentRange.endCol < sheet.columnCount && !visibleColumns.has(currentRange.endCol)));
    if (row !== current.row || col !== current.col || rangeHidden) {
      selectionState.setSelection({ row, col });
    }
    const nextRows = selectedRows.filter((i) => i >= sheet.rows.length || visibleRows.has(i));
    const nextColumns = selectedColumns.filter(
      (i) => i >= sheet.columnCount || visibleColumns.has(i),
    );
    if (nextRows.length !== selectedRows.length) setSelectedRows(nextRows);
    if (nextColumns.length !== selectedColumns.length) setSelectedColumns(nextColumns);
  }, [
    rowSourceIndexes,
    columnSourceIndexes,
    sheet.rows.length,
    sheet.columnCount,
    selectionState.selection.row,
    selectionState.selection.col,
    selectionState.range,
    selectedRows,
    selectedColumns,
    headerRow,
  ]);

  const filteredRowSet = useMemo(
    () =>
      filter.hasFilters
        ? new Set(filter.getVisibleRows(sheet.rows).map((row) => row.sourceIndex))
        : null,
    [filter, sheet.rows],
  );
  const search = useSearchHits(sheet.rows, searchOpen ? query : "", searchOptions, filteredRowSet);
  const searchHits = search.hits;
  useEffect(() => {
    if (search.timedOut) {
      showToast(t("toastSearchTooSlow"));
    }
  }, [search.timedOut, showToast]);
  const searchHitSet = useMemo(
    () => new Set(searchHits.map((hit) => `${hit.row}:${hit.col}`)),
    [searchHits],
  );
  const activeSearchHit = searchHits[activeSearchIndex]
    ? `${searchHits[activeSearchIndex].row}:${searchHits[activeSearchIndex].col}`
    : null;
  const searchStart = useRef<"none" | "index" | "scroll">("none");

  const currentValue =
    sheet.rows[selectionState.selection.row]?.[selectionState.selection.col] ?? "";
  const selectedReference = referenceForSelection(selectionState.selection, selectionState.range);

  const snapshot = (): HistoryEntry => ({
    rows: sheet.rows,
    selection: selectionState.selection,
    range: selectionState.range,
    selectedRows,
    selectedColumns,
    colWidths: sheet.colWidths,
    view: currentView,
    dirty: sheet.meta.dirty,
    // Undo and redo bring back the cut a paste can move, and only that one.
    cut: sheet.cutMemo(),
  });
  const recordBeforeChange = () => history.record(sheet.rows, selectionState.selection, snapshot());
  const replaceRowsFromHistory = (entry: HistoryEntry) => {
    pendingReplaceNavigation.current = null;
    replaceCursor.current = null;
    const { savedRows, settingsChanged } = sheet.meta;
    let nextDirty: boolean;
    if (savedRows) {
      // Compare with what is on disk: the dirty flag recorded with the entry
      // predates any later save.
      nextDirty = !sameRows(entry.rows, savedRows) || Boolean(settingsChanged);
    } else {
      const dataChanged = JSON.stringify(entry.rows) !== JSON.stringify(sheet.rows);
      nextDirty =
        !sheet.meta.dirty && dataChanged
          ? true
          : entry.dirty !== undefined
            ? entry.dirty
            : dataChanged || sheet.meta.dirty;
    }
    sheet.restoreState(
      entry.rows,
      { ...sheet.meta, dirty: nextDirty },
      entry.colWidths ?? sheet.colWidths,
      entry.cut ?? null,
    );
    if (entry.range) selectionState.selectRange(entry.range);
    else selectionState.setSelection(entry.selection);
    setSelectedRows(entry.selectedRows ?? []);
    setSelectedColumns(entry.selectedColumns ?? []);
    if (entry.view) {
      setView(entry.view);
      filter.restore(entry.view.filters);
    }
  };
  const keepEditedRows = (changes: readonly { row: number; values: readonly CellValue[] }[]) => {
    if (!filter.hasFilters || changes.length === 0) return;
    const evaluated = changes.map(({ row, values }) => ({
      row,
      matches: filter.matchesFilters(values, row),
    }));
    setView((current) => {
      const previous = current.keptRows ?? [];
      const next = updateKeptRows(previous, evaluated);
      if (
        next.length === previous.length &&
        next.every((value, index) => value === previous[index])
      ) {
        return current;
      }
      return { ...current, keptRows: next };
    });
  };
  const changeFilter = (apply: () => void) => {
    recordBeforeChange();
    apply();
    setView((current) => ({ ...current, keptRows: [] }));
  };
  const hiddenRowCount = sheet.rows.length - rowSourceIndexes.length;
  const clearFiltersRef = useRef(() => {});
  clearFiltersRef.current = () => {
    if (!filter.hasFilters) return;
    changeFilter(filter.clearAll);
    focusGrid();
  };
  const refuse = (reason: string) => {
    if (
      filter.hasFilters &&
      (reason === t("filteredRowOps") ||
        reason === t("filteredColumnOps") ||
        reason === t("filteredHidden"))
    ) {
      showToast(reason, {
        label: t("filterAll"),
        run: () => clearFiltersRef.current(),
      });
      return;
    }
    showToast(reason);
  };
  const bulkTarget = (target: SelectionTarget): SelectionTarget => {
    if (!filter.hasFilters || !headerRow) return target;
    const rows = target.rows.length >= 2 ? target.rows.filter((r) => r !== 0) : target.rows;
    const rowTargets =
      target.rowTargets.length >= 2
        ? target.rowTargets.filter((r) => r !== 0)
        : target.rowTargets;
    if (rows === target.rows && rowTargets === target.rowTargets) return target;
    return { ...target, rows, rowTargets };
  };
  const undoEntryRef = useRef<(documentId: string, entry: HistoryEntry | null) => void>(() => {});
  const undoAction = (): NoticeAction => {
    const documentId = workspace.activeId;
    const entry = history.lastEntry();
    return {
      label: t("toastUndo"),
      run: () => undoEntryRef.current(documentId, entry),
    };
  };
  const notifyFiltered = (
    key: "filteredCleared" | "filteredCut" | "filteredDeleted" | "filteredPasted" | "filteredFilled",
    count: number,
  ) => {
    if (!filter.hasFilters) return;
    const min = key === "filteredDeleted" ? 1 : 2;
    if (count < min) return;
    showToast(t(key, { count, hidden: hiddenRowCount }), undoAction());
  };
  const isTooFar = (row: number, col: number): boolean =>
    row < 0 ||
    col < 0 ||
    row > sheet.rows.length + TYPE_GAP_ROWS ||
    col > sheet.columnCount + TYPE_GAP_COLS ||
    row >= MAX_GRID_ROWS ||
    col >= MAX_GRID_COLS;
  const commitCell = (row: number, col: number, value: string, reselect: boolean) => {
    if ((sheet.rows[row]?.[col] ?? "") !== value) {
      // Typing below or right of the data fills the gap with empty rows and
      // columns, up to a limit that keeps the sheet (and its undo copies)
      // small. It used to drop the text with a message about pasting.
      if (isTooFar(row, col)) {
        showToast(t("toastTypeTooFar", { rows: TYPE_GAP_ROWS, cols: TYPE_GAP_COLS }));
        return;
      }
      if (filter.hasFilters && row < sheet.rows.length && !rowSourceIndexes.includes(row)) {
        refuse(t("filteredHidden"));
        return;
      }
      if (
        (row < sheet.rows.length && view.hiddenRows.includes(row)) ||
        (col < sheet.columnCount && view.hiddenColumns.includes(col))
      ) {
        showToast(t("hiddenPaste"));
        return;
      }
      recordBeforeChange();
      sheet.updateCell(row, col, value);
      const nextRow = [...(sheet.rows[row] ?? [])];
      while (nextRow.length < col) {
        nextRow.push("");
      }
      nextRow[col] = value;
      if (row < sheet.rows.length) {
        keepEditedRows([{ row, values: nextRow }]);
      } else {
        const added: { row: number; values: readonly CellValue[] }[] = [];
        for (let index = sheet.rows.length; index < row; index += 1) {
          added.push({ row: index, values: [] });
        }
        added.push({ row, values: nextRow });
        keepEditedRows(added);
      }
    }
    if (reselect) {
      selectionState.selectCell(row, col, false);
      setSelectedRows([]);
      setSelectedColumns([]);
    }
  };
  const editCell = (row: number, col: number, value: string) => commitCell(row, col, value, false);
  const liveTarget = (context?: { kind: ContextMenuKind; row: number; col: number }) =>
    resolveTarget({
      selection: selectionState.selection,
      range: selectionState.range,
      selectedRows,
      selectedColumns,
      rowCount: sheet.rows.length,
      columnCount: sheet.columnCount,
      visibleRows: rowSourceIndexes,
      visibleColumns: columnSourceIndexes,
      filtered: filter.hasFilters,
      context,
    });
  const validSnapshot = (id: string, rev: number) =>
    revision.current.id === id && revision.current.value === rev;
  const actionTarget = () => contextMenu?.target ?? liveTarget();
  const guardMenu = () => {
    if (contextMenu && !validSnapshot(contextMenu.documentId, contextMenu.revision)) {
      showToast(t("staleTarget"));
      return false;
    }
    return true;
  };
  const openContextMenu = (
    kind: ContextMenuKind,
    row: number,
    col: number,
    x: number,
    y: number,
  ) => {
    const active = document.activeElement;
    const origin =
      active instanceof HTMLElement &&
      active !== document.body &&
      !active.closest(".menu") &&
      !active.closest(".filterPopover")
        ? active
        : null;
    const target = liveTarget({ kind, row, col });
    if (target.kind === "row") {
      setSelectedRows(target.selectionIndexes);
      setSelectedColumns([]);
      if (!selectedRows.includes(row))
        selectionState.selectRow(target.anchor.row, sheet.columnCount);
    } else if (target.kind === "column") {
      setSelectedColumns(target.selectionIndexes);
      setSelectedRows([]);
      if (!selectedColumns.includes(col))
        selectionState.selectColumn(target.anchor.col, sheet.rows.length);
    } else {
      setSelectedRows([]);
      setSelectedColumns([]);
      const inside =
        selectionState.range &&
        row >= Math.min(selectionState.range.startRow, selectionState.range.endRow) &&
        row <= Math.max(selectionState.range.startRow, selectionState.range.endRow) &&
        col >= Math.min(selectionState.range.startCol, selectionState.range.endCol) &&
        col <= Math.max(selectionState.range.startCol, selectionState.range.endCol);
      if (!inside) selectionState.selectCell(row, col, false);
    }
    setContextMenu({
      kind: target.kind,
      row,
      col,
      x,
      y,
      target,
      documentId: workspace.activeId,
      revision: revision.current.value,
      origin,
    });
  };
  const copySelection = async (target = actionTarget()) => {
    if (!guardMenu() || !target.rows.length || !target.columns.length) return false;
    if (!navigator.clipboard) {
      showToast(t("toastClipboardUnavailable"));
      return false;
    }
    try {
      await navigator.clipboard.writeText(clipboardTsv(targetGrid(sheet.rows, target)));
      showToast(t("toastCopiedRange", { rows: target.rows.length, cols: target.columns.length }));
      return true;
    } catch {
      showToast(t("toastClipboardUnavailable"));
      return false;
    }
  };
  const contentReason = (target: SelectionTarget) =>
    !target.rows.length || !target.columns.length ? t("virtualTarget") : undefined;
  const clearSelectedCells = (target = actionTarget(), cut = false) => {
    const scoped = bulkTarget(target);
    const reason = contentReason(scoped);
    if (!guardMenu() || reason) {
      if (reason) showToast(reason);
      return;
    }
    if (!targetHasContent(sheet.rows, scoped)) return;
    recordBeforeChange();
    // A cut remembers the rows it empties, so pasting them moves their records.
    if (cut) sheet.cutTargets(scoped.rows, scoped.columns);
    else sheet.clearTargets(scoped.rows, scoped.columns);
    if (filter.hasFilters) {
      const colSet = new Set(scoped.columns);
      keepEditedRows(
        scoped.rows.map((row) => ({
          row,
          values: (sheet.rows[row] ?? []).map((cell, col) => (colSet.has(col) ? "" : cell)),
        })),
      );
      notifyFiltered(cut ? "filteredCut" : "filteredCleared", scoped.rows.length);
    }
  };
  const cutSelection = async (target = actionTarget()) => {
    const scoped = bulkTarget(target);
    const reason = contentReason(scoped);
    if (reason || !guardMenu()) {
      if (reason) showToast(reason);
      return;
    }
    const id = workspace.activeId,
      rev = revision.current.value;
    if (await copySelection(scoped)) {
      if (!validSnapshot(id, rev)) {
        showToast(t("staleTarget"));
        return;
      }
      clearSelectedCells(scoped, true);
    }
  };
  // Only the immediate append row/column may expand the model. The distant
  // canvas baseline is navigation space, not a request to allocate skipped cells.
  const pasteAnchorReason = (row: number, col: number) =>
    row < 0 || col < 0 || row > sheet.rows.length || col > sheet.columnCount
      ? t("boundedPaste")
      : undefined;
  const pasteReason = (target: SelectionTarget) =>
    filter.hasFilters
      ? !isContiguousIn(target.rows, rowSourceIndexes) || !isContiguous(target.columns)
        ? t("contiguousRequired")
        : pasteAnchorReason(target.anchor.row, target.anchor.col)
      : !targetContiguous(target)
        ? t("contiguousRequired")
        : pasteAnchorReason(target.anchor.row, target.anchor.col);
  const pasteGrid = (row: number, col: number, grid: CellValue[][], target = actionTarget()) => {
    const reason = pasteReason(target) ?? pasteAnchorReason(row, col);
    if (!guardMenu() || reason) {
      if (reason) showToast(reason);
      return;
    }
    const height = grid.length,
      width = grid.reduce((max, r) => Math.max(max, r.length), 0);
    if (!height || !width) return;
    const destRows = filter.hasFilters
      ? pasteRows(row, height, rowSourceIndexes, sheet.rows.length)
      : undefined;
    if (filter.hasFilters && !destRows) {
      const startIndex = rowSourceIndexes.indexOf(row);
      const available = startIndex >= 0 ? rowSourceIndexes.length - startIndex : 0;
      showToast(t("filteredPasteRows", { rows: height, available }));
      return;
    }
    const lastDestRow = destRows ? destRows[destRows.length - 1]! : row + height - 1;
    if (lastDestRow + 1 > MAX_GRID_ROWS || col + width > MAX_GRID_COLS) {
      showToast(t("boundedPaste"));
      return;
    }
    if (
      (!filter.hasFilters && view.hiddenRows.some((i) => i >= row && i < row + height)) ||
      view.hiddenColumns.some((i) => i >= col && i < col + width)
    ) {
      showToast(t("hiddenPaste"));
      return;
    }
    const rowForOffset = (ri: number) => (destRows ? destRows[ri]! : row + ri);
    const shapeChanged =
      lastDestRow + 1 > sheet.rows.length ||
      grid.some((_, ri) => col + width > (sheet.rows[rowForOffset(ri)]?.length ?? 0));
    if (
      !shapeChanged &&
      !grid.some((r, ri) =>
        r.some((value, ci) => (sheet.rows[rowForOffset(ri)]?.[col + ci] ?? "") !== value),
      )
    )
      return;
    recordBeforeChange();
    const pasted = sheet.pasteGrid(row, col, grid, destRows ?? undefined);
    if (filter.hasFilters) {
      const changes: { row: number; values: CellValue[] }[] = [];
      const appliedRows = destRows!;
      for (let ri = 0; ri < grid.length; ri += 1) {
        const destRow = appliedRows[ri]!;
        const nextRow = [...(sheet.rows[destRow] ?? [])];
        const neededLen = col + grid[ri]!.length;
        while (nextRow.length < neededLen) {
          nextRow.push("");
        }
        for (let ci = 0; ci < grid[ri]!.length; ci += 1) {
          nextRow[col + ci] = grid[ri]![ci]!;
        }
        changes.push({ row: destRow, values: nextRow });
      }
      if (lastDestRow >= sheet.rows.length) {
        for (let gapRow = sheet.rows.length; gapRow < appliedRows[0]!; gapRow += 1) {
          changes.push({ row: gapRow, values: [] });
        }
      }
      keepEditedRows(changes);
      notifyFiltered("filteredPasted", height);
    }
    selectionState.selectRange(pasted);
    setSelectedRows([]);
    setSelectedColumns([]);
  };
  // `given` is text a paste event already carried; without it the clipboard
  // is read as text.
  const pasteClipboard = async (target = actionTarget(), given?: string) => {
    const reason = pasteReason(target);
    if (!guardMenu() || reason) {
      if (reason) showToast(reason);
      return;
    }
    if (given === undefined && !navigator.clipboard) {
      showToast(t("toastClipboardUnavailable"));
      return;
    }
    const id = workspace.activeId,
      rev = revision.current.value;
    try {
      const text = given ?? (await navigator.clipboard.readText());
      if (!validSnapshot(id, rev)) {
        showToast(t("staleTarget"));
        return;
      }
      pasteGrid(target.anchor.row, target.anchor.col, parseClipboardText(text), target);
    } catch {
      showToast(t("toastClipboardUnavailable"));
    }
  };
  const axisIndexes = (axis: "row" | "column", target: SelectionTarget) =>
    axis === "row"
      ? target.kind === "row" || target.kind === "cell"
        ? target.rowTargets
        : boundedIndexes([target.anchor.row], sheet.rows.length)
      : target.kind === "column" || target.kind === "cell"
        ? target.columnTargets
        : boundedIndexes([target.anchor.col], sheet.columnCount);
  const structuralReason = (
    axis: "row" | "column",
    indexes: number[],
    insertion = false,
    deletion = false,
  ) =>
    filter.hasFilters && !(deletion && axis === "row")
      ? t(axis === "row" ? "filteredRowOps" : "filteredColumnOps")
      : !indexes.length && !insertion
        ? t("virtualTarget")
        : undefined;
  const deleteReason = (axis: "row" | "column", target: SelectionTarget): string | undefined => {
    if (axis === "row" && target.kind === "column") return t("selectRowsFirst");
    if (axis === "column" && target.kind === "row") return t("selectColumnsFirst");
    return structuralReason(axis, axisIndexes(axis, bulkTarget(target)), false, true);
  };
  const visibleSelection = (
    proposed: Selection,
    nextView: SheetView,
    rowCount = sheet.rows.length,
    columnCount = sheet.columnCount,
    shownRows?: Set<number>,
  ): Selection => {
    const filteredRows =
      shownRows ??
      (filter.hasFilters
        ? new Set(filter.getVisibleRows(sheet.rows).map((row) => row.sourceIndex))
        : null);
    const choose = (
      index: number,
      count: number,
      hidden: number[],
      allowed?: Set<number> | null,
    ) => {
      const hiddenSet = new Set(hidden);
      const visible = (i: number) => !hiddenSet.has(i) && (!allowed || allowed.has(i));
      if (index >= count || visible(index)) return index;
      for (let i = 0; i < count; i += 1) if (visible(i)) return i;
      // All hidden: select the first blank append cell, never hidden data.
      return count;
    };
    return {
      row: choose(proposed.row, rowCount, nextView.hiddenRows, filteredRows),
      col: choose(proposed.col, columnCount, nextView.hiddenColumns),
    };
  };
  const remapState = (
    axis: "row" | "column",
    order: number[],
    selected: number[],
    cursor?: number,
  ) => {
    const mapping = new Map<number, number>();
    order.forEach((old, index) => {
      if (old >= 0 && !mapping.has(old)) mapping.set(old, index);
    });
    const remap = (items: number[]) =>
      items.flatMap((i) => (mapping.has(i) ? [mapping.get(i)!] : []));
    const nextView = {
      ...currentView,
      hiddenRows: axis === "row" ? remap(view.hiddenRows) : view.hiddenRows,
      hiddenColumns: axis === "column" ? remap(view.hiddenColumns) : view.hiddenColumns,
      keptRows:
        axis === "row"
          ? remap(view.keptRows ?? []).sort((a, b) => a - b)
          : view.keptRows,
    };
    if (axis === "column") {
      // Structural edits with active filters are blocked; empty filter indices cannot drift.
      nextView.freezeColumns = order.reduce(
        (max, old, i) => (old >= 0 && old < view.freezeColumns ? Math.max(max, i + 1) : max),
        0,
      );
    }
    setView(nextView);
    const nextSelection = {
      ...selectionState.selection,
      ...(axis === "row" && selectedRows.length
        ? { col: selectionState.range?.startCol ?? 0 }
        : {}),
      ...(axis === "column" && selectedColumns.length
        ? { row: selectionState.range?.startRow ?? 0 }
        : {}),
      [axis === "row" ? "row" : "col"]:
        cursor !== undefined
          ? cursor
          : (selected[0] ??
            Math.min(
              mapping.get(
                axis === "row" ? selectionState.selection.row : selectionState.selection.col,
              ) ?? 0,
              Math.max(0, order.length - 1),
            )),
    };
    const shownRows =
      axis === "row" && filter.hasFilters
        ? new Set(remap(filter.getVisibleRows(sheet.rows).map((row) => row.sourceIndex)))
        : undefined;
    selectionState.setSelection(
      visibleSelection(
        nextSelection,
        nextView,
        axis === "row" ? Math.max(1, order.length) : sheet.rows.length,
        axis === "column" ? Math.max(1, order.length) : sheet.columnCount,
        shownRows,
      ),
    );
    setSelectedRows(
      axis === "row"
        ? selected
        : selected.length > 0
          ? []
          : remapOther(selectedRows, sheet.rows.length),
    );
    setSelectedColumns(
      axis === "column"
        ? selected
        : selected.length > 0
          ? []
          : remapOther(selectedColumns, sheet.columnCount),
    );
  };
  const insertAxis = (axis: "row" | "column", offset: 0 | 1, typeNext = false) => {
    if (!guardMenu()) return;
    const target = actionTarget(),
      indexes = axisIndexes(axis, target),
      reason = structuralReason(axis, indexes, true);
    if (reason) {
      refuse(reason);
      return;
    }
    const size = axis === "row" ? sheet.rows.length : sheet.columnCount;
    const count = Math.max(1, indexes.length);
    const base = indexes.length
      ? offset
        ? indexes[indexes.length - 1]! + 1
        : indexes[0]!
      : Math.min(size, axis === "row" ? target.anchor.row : target.anchor.col);
    const order = indexesBetween(0, size - 1, size);
    order.splice(base, 0, ...Array<number>(count).fill(-1));
    recordBeforeChange();
    if (axis === "row") sheet.insertRows(base, count);
    else sheet.insertColumns(base, count);
    if (typeNext) {
      remapState(axis, order, []);
      const nextRow = axis === "row" ? base : selectionState.selection.row;
      const nextCol = axis === "row" ? (columnSourceIndexes[0] ?? 0) : base;
      setSelectedRows([]);
      setSelectedColumns([]);
      selectionState.setSelection({ row: nextRow, col: nextCol });
      setFocusCell((current) => ({
        row: nextRow,
        col: nextCol,
        nonce: (current?.nonce ?? 0) + 1,
      }));
    } else {
      remapState(axis, order, indexesBetween(base, base + count - 1, size + count));
    }
  };
  const insertRow = (offset: 0 | 1, typeNext = false) => insertAxis("row", offset, typeNext);
  const insertColumn = (offset: 0 | 1, typeNext = false) => insertAxis("column", offset, typeNext);
  const deleteAxisWithConfirm = (axis: "row" | "column") => {
    if (!guardMenu()) return;
    const rawTarget = actionTarget(),
      target = axis === "row" ? bulkTarget(rawTarget) : rawTarget,
      indexes = axisIndexes(axis, target),
      reason = deleteReason(axis, rawTarget);
    if (reason) {
      refuse(reason);
      return;
    }
    const id = workspace.activeId,
      rev = revision.current.value;
    const message =
      axis === "row" && filter.hasFilters
        ? t("confirmFilteredRows", {
            count: indexes.length,
            ranges: shortRanges(indexes),
            hidden: hiddenRowCount,
          })
        : t("confirmTargets", {
            count: indexes.length,
            ranges: targetRanges(indexes, axis === "column"),
          });
    setPendingConfirm({
      fallbackFocus: contextMenu ? contextMenu.origin : null,
      message,
      action: () => {
        if (!validSnapshot(id, rev)) {
          showToast(t("staleTarget"));
          return;
        }
        const size = axis === "row" ? sheet.rows.length : sheet.columnCount;
        const remove = new Set(indexes),
          order = indexesBetween(0, size - 1, size).filter((i) => !remove.has(i));
        let cursor: number | undefined;
        if (axis === "row" && filter.hasFilters) {
          const remainingVisible = rowSourceIndexes.filter((i) => !remove.has(i));
          const nearest = nearestVisibleRow(
            indexes[indexes.length - 1]!,
            remainingVisible,
            size,
            headerRow,
          );
          cursor =
            nearest === size
              ? order.length
              : Math.max(0, order.indexOf(nearest));
        }
        recordBeforeChange();
        if (axis === "row") sheet.deleteRows(indexes);
        else sheet.deleteColumns(indexes);
        remapState(axis, order, [], cursor);
        if (axis === "row" && filter.hasFilters) {
          notifyFiltered("filteredDeleted", indexes.length);
        }
        focusGrid();
      },
    });
  };
  const deleteRowWithConfirm = () => deleteAxisWithConfirm("row");
  const deleteColumnWithConfirm = () => deleteAxisWithConfirm("column");
  const duplicateAxis = (axis: "row" | "column") => {
    if (!guardMenu()) return;
    const indexes = axisIndexes(axis, actionTarget()),
      reason = structuralReason(axis, indexes);
    if (reason) {
      refuse(reason);
      return;
    }
    const size = axis === "row" ? sheet.rows.length : sheet.columnCount,
      base = indexes[indexes.length - 1]! + 1;
    const order = indexesBetween(0, size - 1, size);
    order.splice(base, 0, ...Array<number>(indexes.length).fill(-1));
    recordBeforeChange();
    sheet.duplicateTargets(axis, indexes);
    remapState(axis, order, indexesBetween(base, base + indexes.length - 1, size + indexes.length));
  };
  const moveReason = (axis: "row" | "column", indexes: number[], delta: -1 | 1) => {
    const structural = structuralReason(axis, indexes);
    if (structural) return structural;
    if (!isContiguous(indexes)) return t("contiguousRequired");
    const first = indexes[0]!,
      last = indexes[indexes.length - 1]!,
      size = axis === "row" ? sheet.rows.length : sheet.columnCount;
    if (first + delta < 0 || last + delta >= size) return t("boundaryMove");
    if (
      axis === "column" &&
      view.freezeColumns > Math.min(first, first + delta) &&
      view.freezeColumns <= Math.max(last, last + delta)
    )
      return t("frozenMove");
    return undefined;
  };
  const moveAxis = (axis: "row" | "column", delta: -1 | 1) => {
    if (!guardMenu()) return;
    const indexes = axisIndexes(axis, actionTarget()),
      reason = moveReason(axis, indexes, delta);
    if (reason) {
      refuse(reason);
      return;
    }
    const size = axis === "row" ? sheet.rows.length : sheet.columnCount,
      order = indexesBetween(0, size - 1, size);
    const block = order.splice(indexes[0]!, indexes.length);
    order.splice(indexes[0]! + delta, 0, ...block);
    recordBeforeChange();
    sheet.moveTargets(axis, indexes, delta);
    remapState(
      axis,
      order,
      indexes.map((i) => i + delta),
    );
  };
  const changeVisibility = (axis: "row" | "column", hide: boolean, indexes: number[]) => {
    if (!guardMenu()) return;
    const key = axis === "row" ? "hiddenRows" : "hiddenColumns";
    const changed = hide
      ? boundedIndexes(
          [...view[key], ...indexes],
          axis === "row" ? sheet.rows.length : sheet.columnCount,
        )
      : view[key].filter((i) => !indexes.includes(i));
    if (JSON.stringify(changed) === JSON.stringify(view[key])) return;
    recordBeforeChange();
    const nextView = { ...currentView, [key]: changed };
    setView(nextView);
    setSelectedRows([]);
    setSelectedColumns([]);
    selectionState.setSelection(visibleSelection({ row: 0, col: 0 }, nextView));
  };
  const showAll = () => {
    if (!guardMenu()) return;
    if (!view.hiddenRows.length && !view.hiddenColumns.length) return;
    recordBeforeChange();
    setView({ ...currentView, hiddenRows: [], hiddenColumns: [] });
  };
  const resizeColumns = (indexes: number[], width?: number) => {
    if (!guardMenu() || !indexes.length) return;
    const fitted = calculateColumnWidths(sheet.rows),
      widths = { ...sheet.colWidths };
    indexes.forEach((i) => {
      widths[i] =
        width === undefined
          ? (fitted[i] ?? DEFAULT_COLUMN_WIDTH)
          : Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.round(width)));
    });
    if (indexes.every((i) => (sheet.colWidths[i] ?? DEFAULT_COLUMN_WIDTH) === widths[i])) return;
    recordBeforeChange();
    sheet.setColWidths(widths);
  };
  const startColumnResize = () => {
    if (resizeTransaction.current) return;
    resizeTransaction.current = {
      id: workspace.activeId,
      entry: snapshot(),
      widths: { ...sheet.colWidths },
      ending: false,
    };
  };
  const dragColumnResize = (col: number, width: number) => {
    const transaction = resizeTransaction.current;
    if (!transaction) {
      resizeColumns([col], width);
      return;
    }
    if (transaction.id !== workspace.activeId) {
      resizeTransaction.current = null;
      return;
    }
    transaction.widths[col] = Math.max(
      MIN_COLUMN_WIDTH,
      Math.min(MAX_COLUMN_WIDTH, Math.round(width)),
    );
    sheet.setColWidths({ ...transaction.widths });
  };
  const endColumnResize = (col: number, width: number) => {
    const transaction = resizeTransaction.current;
    if (!transaction) return;
    dragColumnResize(col, width);
    if (transaction.ending) return;
    transaction.ending = true;
    // Glide emits the selected-column callbacks synchronously in one mouseup.
    queueMicrotask(() => {
      if (resizeTransaction.current !== transaction) return;
      resizeTransaction.current = null;
      if (revision.current.id !== transaction.id) return;
      if (
        Object.entries(transaction.widths).some(
          ([key, value]) =>
            value !== (transaction.entry.colWidths?.[Number(key)] ?? DEFAULT_COLUMN_WIDTH),
        )
      ) {
        history.record(transaction.entry.rows, transaction.entry.selection, transaction.entry);
      }
    });
  };
  const freezeColumnsTo = (count: number) => {
    if (!guardMenu() || view.freezeColumns === count) return;
    recordBeforeChange();
    setView({ ...currentView, freezeColumns: count });
  };
  const currentColumn =
    selectedColumns.length > 0 ? Math.min(...selectedColumns) : selectionState.selection.col;
  const freezeUpTo =
    selectedColumns.length > 0
      ? Math.max(...selectedColumns)
      : selectedRows.length > 0
        ? selectionState.selection.col
        : selectionState.range
          ? normalizeRange(selectionState.range).endCol
          : selectionState.selection.col;
  const columnReason = currentColumn >= sheet.columnCount ? t("virtualTarget") : undefined;
  const openFilter = (col: number, x: number, y: number) => {
    if (col >= sheet.columnCount) {
      showToast(t("virtualTarget"));
      return;
    }
    setContextMenu(null);
    setFilterPopover({ col, x, y });
  };
  const openColumnFilter = (anchor: MenuAnchor) => {
    if (filterPopover) {
      setFilterPopover(null);
      return;
    }
    if (columnReason) {
      showToast(columnReason);
      return;
    }
    openFilter(currentColumn, anchor.left, anchor.bottom + 4);
  };
  const toggleFreeze = () => {
    if (view.freezeColumns > 0) {
      freezeColumnsTo(0);
      return;
    }
    if (freezeUpTo >= sheet.columnCount) {
      showToast(t("virtualTarget"));
      return;
    }
    freezeColumnsTo(freezeUpTo + 1);
  };
  const saveMenu = (): readonly MenuEntry[] => [
    {
      kind: "item",
      id: "save-as",
      label: t("saveAs"),
      shortcut: "Ctrl+Shift+S",
      action: () => void file.saveAs(),
    },
  ];
  const columnNames = useMemo(() => headerNames(sheet.rows, headerRow), [sheet.rows, headerRow]);
  const labelIndexes = (axis: TargetAxis, target: SelectionTarget): number[] => {
    const indexes = axisIndexes(axis, target);
    if (indexes.length > 0) return indexes;
    if (target.kind === axis && target.selectionIndexes.length > 0) return target.selectionIndexes;
    return [axis === "row" ? target.anchor.row : target.anchor.col];
  };
  const rowMenu = (): readonly MenuEntry[] => {
    const target = liveTarget();
    const indexes = axisIndexes("row", target);
    const insertCount = Math.max(1, indexes.length);
    const deleteTarget = targetName("row", labelIndexes("row", bulkTarget(target)));
    const insertReason = structuralReason("row", indexes, true);
    return [
      {
        kind: "item",
        id: "row-above",
        label: insertLabel("row", "before", insertCount),
        reason: insertReason,
        action: () => {
          insertRow(0, true);
          focusGrid();
        },
      },
      {
        kind: "item",
        id: "row-below",
        label: insertLabel("row", "after", insertCount),
        reason: insertReason,
        action: () => {
          insertRow(1, true);
          focusGrid();
        },
      },
      { kind: "separator" },
      {
        kind: "item",
        id: "row-delete",
        label: t("menuDelete", { target: deleteTarget }),
        danger: true,
        reason: deleteReason("row", target),
        action: deleteRowWithConfirm,
      },
    ];
  };
  const columnMenu = (): readonly MenuEntry[] => {
    const target = liveTarget();
    const indexes = axisIndexes("column", target);
    const insertCount = Math.max(1, indexes.length);
    const deleteTarget = targetName("column", labelIndexes("column", target));
    const insertReason = structuralReason("column", indexes, true);
    return [
      {
        kind: "item",
        id: "column-left",
        label: insertLabel("column", "before", insertCount),
        reason: insertReason,
        action: () => {
          insertColumn(0, true);
          focusGrid();
        },
      },
      {
        kind: "item",
        id: "column-right",
        label: insertLabel("column", "after", insertCount),
        reason: insertReason,
        action: () => {
          insertColumn(1, true);
          focusGrid();
        },
      },
      { kind: "separator" },
      {
        kind: "item",
        id: "column-fit",
        label: t("autoFit"),
        action: () => {
          resizeColumns(
            selectedColumns.length
              ? boundedIndexes(selectedColumns, sheet.columnCount)
              : columnSourceIndexes,
          );
          showToast(t("toastAutoFit"));
          focusGrid();
        },
      },
      { kind: "separator" },
      {
        kind: "item",
        id: "column-delete",
        label: t("menuDelete", { target: deleteTarget }),
        danger: true,
        reason: deleteReason("column", target),
        action: deleteColumnWithConfirm,
      },
    ];
  };
  const sortMenu = (): readonly MenuEntry[] => [
    {
      kind: "note",
      text: t("columnLabel", { column: shortText(columnTitle(currentColumn, columnNames)) }),
    },
    {
      kind: "item",
      id: "sort-asc",
      label: t("sortAsc"),
      reason: columnReason,
      action: () => {
        applySort(currentColumn, "asc");
        focusGrid();
      },
    },
    {
      kind: "item",
      id: "sort-desc",
      label: t("sortDesc"),
      reason: columnReason,
      action: () => {
        applySort(currentColumn, "desc");
        focusGrid();
      },
    },
  ];
  const freezeTitle =
    view.freezeColumns > 0
      ? t("unfreeze")
      : t("freezeUpTo", { column: columnName(freezeUpTo) });
  const applySort = (col: number, direction: SortDirection) => {
    if (!guardMenu()) return;
    const sorted = sortRows(sheet.rows, col, direction, { headerRow });
    if (JSON.stringify(sorted) === JSON.stringify(sheet.rows)) return;
    // Stable per-value queues preserve duplicate row identity in linear time
    // after sorting, without repeated full-row searches or array splices.
    const available = new Map<string, { indexes: number[]; next: number }>();
    sheet.rows.forEach((row, index) => {
      const key = JSON.stringify(row);
      const bucket = available.get(key) ?? { indexes: [], next: 0 };
      bucket.indexes.push(index);
      available.set(key, bucket);
    });
    const order = sorted.map((row) => {
      const bucket = available.get(JSON.stringify(row))!;
      return bucket.indexes[bucket.next++]!;
    });
    recordBeforeChange();
    sheet.replaceRows(sorted, true, false);
    remapState("row", order, []);
  };
  const runUndo = () => {
    const previous = history.undo(snapshot());
    if (previous) replaceRowsFromHistory(previous);
  };
  undoEntryRef.current = (documentId, entry) => {
    if (
      workspace.getActiveId() !== documentId ||
      entry === null ||
      history.lastEntry() !== entry
    ) {
      showToast(t("toastUndoStale"));
      return;
    }
    runUndo();
    focusGrid();
  };
  const runRedo = () => {
    const next = history.redo(snapshot());
    if (next) replaceRowsFromHistory(next);
  };

  const prepareNavigation = (
    row: number,
    col: number,
    endRow = row,
    endCol = col,
    recordVisibilityChange = true,
  ) => {
    if (
      filter.hasFilters &&
      filter
        .getVisibleRows(sheet.rows)
        .filter((r) => r.sourceIndex >= row && r.sourceIndex <= endRow).length !==
        endRow - row + 1
    ) {
      refuse(t("filteredHidden"));
      return false;
    }
    const nextView = {
      ...currentView,
      hiddenRows: view.hiddenRows.filter((r) => r < row || r > endRow),
      hiddenColumns: view.hiddenColumns.filter((c) => c < col || c > endCol),
    };
    if (
      nextView.hiddenRows.length !== view.hiddenRows.length ||
      nextView.hiddenColumns.length !== view.hiddenColumns.length
    ) {
      if (recordVisibilityChange) recordBeforeChange();
      setView(nextView);
    }
    setSelectedRows([]);
    setSelectedColumns([]);
    return true;
  };
  // Resolve the replacement cursor from the refreshed hits, not the old numeric
  // index while a regex search is still running. A further occurrence in the
  // same cell, after the replaced text, stays current; otherwise take the next
  // cell, wrapping at the end.
  useLayoutEffect(() => {
    const pending = pendingReplaceNavigation.current;
    if (!pending) {
      if (!search.pending && activeSearchIndex !== 0 && activeSearchIndex >= searchHits.length) {
        setActiveSearchIndex(0);
      }
      return;
    }
    if (
      pending.document !== workspace.activeId ||
      pending.loadNonce !== loadNonce ||
      pending.query !== query ||
      pending.options !== searchOptions ||
      !searchOpen
    ) {
      pendingReplaceNavigation.current = null;
      return;
    }
    if (search.pending) return;
    pendingReplaceNavigation.current = null;
    replaceCursor.current = null;
    const { from } = pending;
    const current = sheet.rows[from.row]?.[from.col] ?? "";
    const matcher = buildMatcher(pending.query, pending.options);
    let stay = false;
    if (matcher && current === pending.value && pending.end <= current.length) {
      matcher.lastIndex = pending.end;
      stay = matcher.exec(current) !== null;
    }
    const index = searchHits.findIndex(
      ({ row, col }) => row > from.row || (row === from.row && (stay ? col >= from.col : col > from.col)),
    );
    const nextIndex = index < 0 ? 0 : index;
    const hit = searchHits[nextIndex];
    if (stay && hit && hit.row === from.row && hit.col === from.col) {
      replaceCursor.current = {
        row: from.row,
        col: from.col,
        value: current,
        offset: pending.end,
        query: pending.query,
        options: pending.options,
        document: pending.document,
        loadNonce: pending.loadNonce,
      };
    }
    setActiveSearchIndex(nextIndex);
    if (hit && prepareNavigation(hit.row, hit.col, hit.row, hit.col, false)) {
      selectionState.selectCell(hit.row, hit.col, false);
      setSearchScrollNonce((nonce) => nonce + 1);
    }
  });

  useLayoutEffect(() => {
    searchStart.current = "scroll";
  }, [query, searchOptions, searchOpen]);

  useLayoutEffect(() => {
    if (searchStart.current === "none") {
      searchStart.current = "index";
    }
  }, [workspace.activeId, loadNonce]);

  useLayoutEffect(() => {
    if (searchStart.current === "none" || !searchOpen || search.pending) {
      return;
    }
    const mode = searchStart.current;
    searchStart.current = "none";
    setActiveSearchIndex(firstHitFrom(searchHits, selectionState.selection));
    if (mode === "scroll" && searchHits.length > 0) {
      setSearchScrollNonce((nonce) => nonce + 1);
    }
  });

  const jumpSearch = (direction: 1 | -1) => {
    if (searchHits.length === 0) {
      return;
    }
    const nextIndex = (activeSearchIndex + direction + searchHits.length) % searchHits.length;
    const hit = searchHits[nextIndex];
    if (!prepareNavigation(hit.row, hit.col)) return;
    replaceCursor.current = null;
    setActiveSearchIndex(nextIndex);
    setSearchScrollNonce((nonce) => nonce + 1);
    selectionState.selectCell(hit.row, hit.col, false);
  };

  const replaceCurrent = () => {
    const hit = searchHits[activeSearchIndex];
    if (!hit) {
      return;
    }
    const matcher = search.timedOut || search.pending ? null : buildMatcher(query, searchOptions);
    if (!matcher) {
      return;
    }
    const previous = sheet.rows[hit.row]?.[hit.col] ?? "";
    const cursor = replaceCursor.current;
    const start =
      cursor &&
      cursor.row === hit.row &&
      cursor.col === hit.col &&
      cursor.value === previous &&
      cursor.query === query &&
      cursor.options === searchOptions &&
      cursor.document === workspace.activeId &&
      cursor.loadNonce === loadNonce
        ? cursor.offset
        : 0;
    // buildMatcher returns a global matcher, so lastIndex sets where to look.
    matcher.lastIndex = start;
    const match = start <= previous.length ? matcher.exec(previous) : null;
    if (!match) {
      return;
    }
    const replaced =
      previous.slice(0, match.index) + replacement + previous.slice(match.index + match[0].length);
    if (replaced === previous) {
      return;
    }
    // After an empty match, step one character on so it is not matched again.
    const end = match.index + replacement.length + (match[0].length === 0 ? 1 : 0);
    if (!prepareNavigation(hit.row, hit.col, hit.row, hit.col, false)) {
      return;
    }
    recordBeforeChange();
    const next = cloneRows(sheet.rows);
    next[hit.row][hit.col] = replaced;
    replaceCursor.current = null;
    pendingReplaceNavigation.current = {
      from: hit,
      value: replaced,
      end,
      query,
      options: searchOptions,
      document: workspace.activeId,
      loadNonce,
    };
    selectionState.selectCell(hit.row, hit.col, false);
    sheet.replaceRows(next, true, false);
    keepEditedRows([{ row: hit.row, values: next[hit.row]! }]);
  };

  const applyReplaceResult = (result: ReplaceResult) => {
    if (result.count === 0) {
      showToast(t("toastSearchDone", { count: 0 }));
      return;
    }
    recordBeforeChange();
    const next = cloneRows(sheet.rows);
    const touchedRows = new Set<number>();
    for (const [row, col, value] of result.changes) {
      next[row]![col] = value;
      touchedRows.add(row);
    }
    sheet.replaceRows(next, true, false);
    if (filter.hasFilters) {
      keepEditedRows([...touchedRows].map((row) => ({ row, values: next[row]! })));
      showToast(
        t("filteredReplaced", { count: result.count, hidden: hiddenRowCount }),
        undoAction(),
      );
    } else {
      showToast(t("toastSearchDone", { count: result.count }));
    }
  };
  // Which Replace all press is the newest in each tab: a result of an older
  // press that a newer one in the same tab overtook is dropped without a word,
  // so the newer press is the only one the user hears about. A press in another
  // tab does not overtake it: that result gets the "sheet changed" notice below.
  const replaceAllPresses = useRef(0);
  const newestReplaceAll = useRef(new Map<string, number>());
  // Called with the latest render's state when a worker replace finishes.
  const finishReplaceAll = useRef<
    (
      press: number,
      documentId: string,
      startRevision: number,
      request: ReplaceAllRequest,
      outcome: ReplaceOutcome,
    ) => void
  >(() => undefined);
  finishReplaceAll.current = (press, documentId, startRevision, request, outcome) => {
    if (press !== newestReplaceAll.current.get(documentId)) {
      return;
    }
    newestReplaceAll.current.delete(documentId);
    if (outcome.kind === "timeout") {
      showToast(t("toastSearchTooSlow"));
      return;
    }
    // The result is for the rows the worker read; drop it if the sheet changed,
    // and say so: otherwise Replace all looks like it did nothing.
    if (revision.current.value !== startRevision) {
      showToast(t("toastReplaceStale"));
      return;
    }
    const result =
      outcome.kind === "done"
        ? outcome.result
        : replaceInRows(
            request.rows,
            request.query,
            request.options,
            request.replacement,
            request.hiddenRows,
            request.hiddenColumns,
          );
    if (result) {
      applyReplaceResult(result);
    }
  };

  const replaceAll = () => {
    if (search.timedOut || search.pending || !buildMatcher(query, searchOptions)) {
      if (search.timedOut) {
        showToast(t("toastSearchTooSlow"));
      }
      return;
    }
    let hiddenRowsForReplace = view.hiddenRows;
    if (filter.hasFilters) {
      const visibleSet = new Set(rowSourceIndexes);
      hiddenRowsForReplace = [];
      for (let r = 0; r < sheet.rows.length; r += 1) {
        if (!visibleSet.has(r)) {
          hiddenRowsForReplace.push(r);
        }
      }
    }
    const request: ReplaceAllRequest = {
      rows: sheet.rows,
      query,
      options: searchOptions,
      replacement,
      hiddenRows: hiddenRowsForReplace,
      hiddenColumns: view.hiddenColumns,
    };
    const press = ++replaceAllPresses.current;
    const documentId = revision.current.id;
    newestReplaceAll.current.set(documentId, press);
    if (!searchOptions.regex) {
      // Plain text matching is linear; replace at once.
      finishReplaceAll.current(press, documentId, revision.current.value, request, {
        kind: "unavailable",
      });
      return;
    }
    // A regular expression runs in a worker with the search's time limit: a
    // search that stopped at its hit limit did not try the pattern on every cell.
    const startRevision = revision.current.value;
    void replaceOffThread(request, SEARCH_TIMEOUT_MS).then((outcome) =>
      finishReplaceAll.current(press, documentId, startRevision, request, outcome),
    );
  };

  const handleJump = (ref: ReturnType<typeof parseCellRef>) => {
    if (!ref) {
      return;
    }
    if (ref.kind === "cell") {
      if (isTooFar(ref.row, ref.col)) {
        showToast(t("toastJumpTooFar", { rows: TYPE_GAP_ROWS, cols: TYPE_GAP_COLS }));
        return;
      }
      if (!prepareNavigation(ref.row, ref.col)) return;
      selectionState.selectCell(ref.row, ref.col, false);
      setFocusCell((current) => ({
        row: ref.row,
        col: ref.col,
        nonce: (current?.nonce ?? 0) + 1,
      }));
      return;
    }
    const range = normalizeRange(ref);
    if (isTooFar(range.startRow, range.startCol)) {
      showToast(t("toastJumpTooFar", { rows: TYPE_GAP_ROWS, cols: TYPE_GAP_COLS }));
      return;
    }
    if (!prepareNavigation(range.startRow, range.startCol, range.endRow, range.endCol)) return;
    selectionState.selectRange(range);
    setFocusCell((current) => ({
      row: range.startRow,
      col: range.startCol,
      nonce: (current?.nonce ?? 0) + 1,
    }));
  };

  const adjustZoom = (delta: number) => {
    const next = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, Math.round((settings.zoom + delta) * 10) / 10),
    );
    updateSettings({ zoom: next });
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (settingsOpen || helpOpen || pendingConfirm || encodingChoice !== null) return;
    if (event.isComposing || event.keyCode === 229) return;
    const target = event.target;
    const editingText =
      (target instanceof HTMLInputElement &&
        target.type !== "checkbox" &&
        target.type !== "radio") ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable);

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "o") {
      event.preventDefault();
      void file.openFile();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      commitOpenEditor();
      if (event.shiftKey) {
        void file.saveAs();
      } else {
        void file.saveFile();
      }
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      setSearchOpen(true);
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "h") {
      event.preventDefault();
      setSearchOpen(true);
    } else if (
      (event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === "z" &&
      !event.shiftKey &&
      !editingText
    ) {
      event.preventDefault();
      runUndo();
    } else if (
      !editingText &&
      (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") ||
        ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "z"))
    ) {
      event.preventDefault();
      runRedo();
    } else if (
      !editingText &&
      (event.ctrlKey || event.metaKey) &&
      (event.key === "=" || event.key === "+")
    ) {
      event.preventDefault();
      adjustZoom(ZOOM_STEP);
    } else if (!editingText && (event.ctrlKey || event.metaKey) && event.key === "-") {
      event.preventDefault();
      adjustZoom(-ZOOM_STEP);
    } else if (!editingText && (event.ctrlKey || event.metaKey) && event.key === "0") {
      event.preventDefault();
      updateSettings({ zoom: 1 });
    } else if (!editingText && event.key === "Escape") {
      if (searchOpen) focusGrid();
      setSearchOpen(false);
      setContextMenu(null);
      setFilterPopover(null);
    }
  };
  // A key pressed while nothing has the focus (right after the start, or after
  // the focused button went away) goes to the page body, outside the app's
  // root element, so its onKeyDown does not see it.
  const handleKeyDownRef = useRef(handleKeyDown);
  handleKeyDownRef.current = handleKeyDown;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target === document.body) handleKeyDownRef.current(event);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const hasData = sheet.rows.length > 0;
  const columnFilterSelected = filterPopover
    ? (filter.filters.get(filterPopover.col) ?? null)
    : null;

  const menuTarget = contextMenu?.target;
  const menuHeading =
    menuTarget?.kind === "row"
      ? t("selectionRows", { count: menuTarget.selectionIndexes.length })
      : menuTarget?.kind === "column"
        ? t("selectionColumns", { count: menuTarget.selectionIndexes.length })
        : t("selectionCells", {
            rows: menuTarget?.rows.length ?? 0,
            cols: menuTarget?.columns.length ?? 0,
          });
  const shortMenuReason = (raw: string | undefined): string | undefined => {
    if (!raw) return undefined;
    if (raw === t("filteredRowOps") || raw === t("filteredColumnOps")) return t("menuFiltered");
    if (raw === t("virtualTarget")) return t("menuOutside");
    return raw;
  };
  let menuEntries: MenuEntry[] = [];
  if (contextMenu && menuTarget) {
    const target = menuTarget;
    const col = contextMenu.col;
    const width = sheet.colWidths[col] ?? DEFAULT_COLUMN_WIDTH;
    const rowIndexes = axisIndexes("row", target);
    const colIndexes = axisIndexes("column", target);
    const menuReason = (id: MenuActionId): string | undefined => {
      let raw: string | undefined;
      switch (id) {
        case "copy":
          raw = !target.rows.length || !target.columns.length ? t("virtualTarget") : undefined;
          break;
        case "cut":
        case "clear":
          raw = contentReason(target);
          break;
        case "paste":
          raw = pasteReason(target);
          break;
        case "row.duplicate":
          raw = structuralReason("row", rowIndexes);
          break;
        case "row.insertBefore":
        case "row.insertAfter":
          raw = structuralReason("row", rowIndexes, true);
          break;
        case "row.moveBefore":
          raw = moveReason("row", rowIndexes, -1);
          break;
        case "row.moveAfter":
          raw = moveReason("row", rowIndexes, 1);
          break;
        case "row.delete":
          raw = deleteReason("row", target);
          break;
        case "row.hide":
          raw = !rowIndexes.length ? t("virtualTarget") : undefined;
          break;
        case "column.duplicate":
          raw = structuralReason("column", colIndexes);
          break;
        case "column.insertBefore":
        case "column.insertAfter":
          raw = structuralReason("column", colIndexes, true);
          break;
        case "column.moveBefore":
          raw = moveReason("column", colIndexes, -1);
          break;
        case "column.moveAfter":
          raw = moveReason("column", colIndexes, 1);
          break;
        case "column.delete":
          raw = deleteReason("column", target);
          break;
        case "column.hide":
        case "column.fitWidth":
        case "column.matchWidth":
          raw = !colIndexes.length ? t("virtualTarget") : undefined;
          break;
        case "showAll":
        case "unfreeze":
          raw = undefined;
          break;
        case "sort.asc":
        case "sort.desc":
        case "filter.edit":
        case "filter.clear":
        case "freeze":
          raw = col >= sheet.columnCount ? t("virtualTarget") : undefined;
          break;
      }
      return shortMenuReason(raw);
    };
    const runMenuAction = (id: MenuActionId): void => {
      switch (id) {
        case "copy":
          void copySelection(target);
          break;
        case "cut":
          void cutSelection(target);
          break;
        case "paste":
          void pasteClipboard(target);
          break;
        case "clear":
          clearSelectedCells(target);
          break;
        case "showAll":
          showAll();
          break;
        case "row.duplicate":
          duplicateAxis("row");
          break;
        case "row.hide":
          changeVisibility("row", true, rowIndexes);
          break;
        case "row.insertBefore":
          insertAxis("row", 0);
          break;
        case "row.insertAfter":
          insertAxis("row", 1);
          break;
        case "row.moveBefore":
          moveAxis("row", -1);
          break;
        case "row.moveAfter":
          moveAxis("row", 1);
          break;
        case "row.delete":
          deleteAxisWithConfirm("row");
          break;
        case "column.duplicate":
          duplicateAxis("column");
          break;
        case "column.hide":
          changeVisibility("column", true, colIndexes);
          break;
        case "column.insertBefore":
          insertAxis("column", 0);
          break;
        case "column.insertAfter":
          insertAxis("column", 1);
          break;
        case "column.moveBefore":
          moveAxis("column", -1);
          break;
        case "column.moveAfter":
          moveAxis("column", 1);
          break;
        case "column.fitWidth":
          resizeColumns(colIndexes);
          break;
        case "column.matchWidth":
          resizeColumns(colIndexes, width);
          break;
        case "column.delete":
          deleteAxisWithConfirm("column");
          break;
        case "sort.asc":
          applySort(col, "asc");
          break;
        case "sort.desc":
          applySort(col, "desc");
          break;
        case "filter.edit":
          if (!guardMenu()) return;
          openFilter(col, contextMenu.x, contextMenu.y);
          break;
        case "filter.clear":
          if (!guardMenu()) return;
          changeFilter(() => filter.setColumnFilter(col, null));
          break;
        case "freeze":
          if (!guardMenu()) return;
          freezeColumnsTo(col + 1);
          break;
        case "unfreeze":
          if (!guardMenu()) return;
          freezeColumnsTo(0);
          break;
      }
      if (
        (!contextMenu.origin || !contextMenu.origin.isConnected) &&
        id !== "filter.edit" &&
        id !== "row.delete" &&
        id !== "column.delete"
      ) {
        focusGrid();
      }
    };
    const outsideTarget =
      target.kind === "row"
        ? target.rowTargets.length === 0
        : target.kind === "column"
          ? target.columnTargets.length === 0
          : target.rows.length === 0 && target.columns.length === 0;
    const menuNote = outsideTarget
      ? t("menuOutsideNote")
      : filter.hasFilters
        ? t("menuFilterNote", { count: bulkTarget(target).rows.length })
        : null;
    menuEntries = buildContextMenu(
      {
        kind: target.kind,
        row: {
          indexes: labelIndexes("row", target),
          deleteIndexes: labelIndexes("row", bulkTarget(target)),
          insertCount: Math.max(1, rowIndexes.length),
        },
        column: {
          indexes: labelIndexes("column", target),
          deleteIndexes: labelIndexes("column", target),
          insertCount: Math.max(1, colIndexes.length),
        },
        columnLabel: shortText(columnTitle(col, columnNames)),
        freezeTo: col,
        matchWidth: width,
        columnFiltered: filter.filters.has(col),
        frozen: view.freezeColumns > 0,
        hasHidden: view.hiddenRows.length > 0 || view.hiddenColumns.length > 0,
        note: menuNote,
      },
      runMenuAction,
      menuReason,
    );
  }

  const setSaveEncoding = (encoding: Encoding) =>
    sheet.setMeta({ encoding, dirty: true, settingsChanged: true });
  const requestEncoding = (next: Encoding) => {
    if (next === sheet.meta.encoding) {
      return;
    }
    const utf8Pair =
      (sheet.meta.encoding === "utf-8" || sheet.meta.encoding === "utf-8-bom") &&
      (next === "utf-8" || next === "utf-8-bom");
    if (!isTauriRuntime() || !sheet.meta.filePath || utf8Pair) {
      setSaveEncoding(next);
      return;
    }
    setSettingsOpen(false);
    setEncodingChoice(next);
  };
  const encodingHasEdits = sheet.meta.savedRows
    ? !sameRows(sheet.rows, sheet.meta.savedRows)
    : sheet.meta.dirty;
  const encodingSaveBlockedReason =
    sheet.meta.format === "json" || sheet.meta.format === "yaml"
      ? t("encodingUtf8Only")
      : undefined;

  const tabDocuments = useMemo(
    () =>
      workspace.documents.map((doc) =>
        doc.id === workspace.activeId ? { ...doc, meta: sheet.meta } : doc,
      ),
    [workspace.documents, workspace.activeId, sheet.meta],
  );
  const rightAlignedColumns = useMemo(
    () => numericColumns(sheet.rows, sheet.columnCount, headerRow),
    [sheet.rows, sheet.columnCount, headerRow],
  );
  const formulaColumnLabel =
    selectedRows.length === 0 &&
    selectedColumns.length === 0 &&
    (!selectionState.range ||
      (selectionState.range.startRow === selectionState.range.endRow &&
        selectionState.range.startCol === selectionState.range.endCol))
      ? (columnNames[selectionState.selection.col] ?? "")
      : "";
  const formulaResetKey = `${workspace.activeId}:${loadNonce}`;

  return (
    <div className="appShell" onKeyDown={(event) => handleKeyDown(event.nativeEvent)}>
      <TitleBar>
        <TabBar
          documents={tabDocuments}
          activeId={workspace.activeId}
          onSelect={switchTab}
          onClose={closeTab}
          onNew={newFile}
        />
      </TitleBar>
      <Toolbar
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        unsaved={sheet.meta.dirty}
        onOpen={() => void file.openFile()}
        onSave={() => void file.saveFile()}
        onSearch={() => setSearchOpen(true)}
        onUndo={() => {
          runUndo();
          focusGrid();
        }}
        onRedo={() => {
          runRedo();
          focusGrid();
        }}
        onInsertRow={() => {
          insertRow(1, true);
          focusGrid();
        }}
        onInsertColumn={() => {
          insertColumn(1, true);
          focusGrid();
        }}
        onFilter={openColumnFilter}
        filterOpen={filterPopover !== null}
        filtered={filter.hasFilters}
        onFreeze={() => {
          toggleFreeze();
          focusGrid();
        }}
        frozen={view.freezeColumns > 0}
        freezeTitle={freezeTitle}
        onAiCopy={() => {
          void copySelection();
          focusGrid();
        }}
        onSettings={() => setSettingsOpen(true)}
        onHelp={() => setHelpOpen(true)}
        saveMenu={saveMenu}
        rowMenu={rowMenu}
        columnMenu={columnMenu}
        sortMenu={sortMenu}
      />
      <SearchPanel
        open={searchOpen}
        query={query}
        replacement={replacement}
        options={searchOptions}
        current={activeSearchIndex}
        total={searchHits.length}
        onQueryChange={setQuery}
        onReplacementChange={setReplacement}
        onOptionsChange={setSearchOptions}
        onNext={() => jumpSearch(1)}
        onPrevious={() => jumpSearch(-1)}
        onReplace={replaceCurrent}
        onReplaceAll={replaceAll}
        onClose={() => {
          setSearchOpen(false);
          focusGrid();
        }}
      />
      <NoticeBar
        notices={visibleNotices(notices, workspace.activeId)}
        onDismiss={(id) => {
          dismissNotice(id);
          focusGrid();
        }}
      />
      {hasData ? (
        <>
          <FormulaBar
            row={selectionState.selection.row}
            col={selectionState.selection.col}
            reference={selectedReference}
            columnLabel={formulaColumnLabel}
            value={currentValue}
            resetKey={formulaResetKey}
            onCommit={(row, col, value, reselect) => commitCell(row, col, value, reselect)}
            onJump={handleJump}
            onDone={focusGrid}
          />
          {(view.hiddenRows.length > 0 || view.hiddenColumns.length > 0) && (
            <div className="visibilityBar" aria-label={t("showAll")}>
              <button type="button" className="btn btn--outline" onClick={showAll}>
                {t("showAll")}
              </button>
              {hiddenGroups(view.hiddenRows).map((group) => (
                <button
                  key={`r${group[0]}`}
                  type="button"
                  className="btn btn--outline"
                  onClick={() => changeVisibility("row", false, group)}
                >
                  {t("revealRows", { ranges: targetRanges(group) })}
                </button>
              ))}
              {hiddenGroups(view.hiddenColumns).map((group) => (
                <button
                  key={`c${group[0]}`}
                  type="button"
                  className="btn btn--outline"
                  onClick={() => changeVisibility("column", false, group)}
                >
                  {t("revealColumns", { ranges: targetRanges(group, true) })}
                </button>
              ))}
            </div>
          )}
          <GlideSheet
            rows={displayRows}
            rowSourceIndexes={rowSourceIndexes}
            filteredColumns={activeFilterColumns}
            keptRows={unmatchedKeptRows}
            sourceRowCount={sheet.rows.length}
            columnSourceIndexes={columnSourceIndexes}
            selectedRows={selectedRows}
            selectedColumns={selectedColumns}
            hiddenRows={view.hiddenRows}
            hiddenColumns={view.hiddenColumns}
            onReveal={(axis, indexes) => changeVisibility(axis, false, indexes)}
            columnCount={sheet.columnCount}
            colWidths={sheet.colWidths}
            selection={selectionState.selection}
            range={selectionState.range}
            searchHits={searchHitSet}
            activeSearchHit={activeSearchHit}
            scrollNonce={searchScrollNonce}
            focusCell={focusCell}
            focusNonce={gridFocusNonce}
            theme={effectiveTheme}
            zebra={settings.zebra}
            headerHighlight={settings.headerHighlight}
            headerRow={headerRow}
            columnNames={columnNames}
            rightAlignedColumns={rightAlignedColumns}
            freezeColumns={columnSourceIndexes.filter((c) => c < view.freezeColumns).length}
            zoom={settings.zoom}
            onEdit={editCell}
            onColumnResize={dragColumnResize}
            onColumnResizeStart={startColumnResize}
            onColumnResizeEnd={endColumnResize}
            onSelectionChange={(sel, range) => {
              if (range) {
                selectionState.selectRange(range, sel);
              } else {
                selectionState.selectCell(sel.row, sel.col, false);
              }
            }}
            onRowsSelected={setSelectedRows}
            onColumnsSelected={setSelectedColumns}
            onPasteGrid={(startRow, startCol, grid) =>
              pasteGrid(startRow, startCol, grid, liveTarget())
            }
            onFill={(rawUpdates) => {
              const updates = filter.hasFilters
                ? rawUpdates.filter((u) => u.row < sheet.rows.length)
                : rawUpdates;
              if (updates.length === 0) {
                return;
              }
              const hiddenRowSet = new Set(view.hiddenRows);
              const hiddenColSet = new Set(view.hiddenColumns);
              if (updates.some((u) => hiddenRowSet.has(u.row) || hiddenColSet.has(u.col))) {
                showToast(t("hiddenPaste"));
                return;
              }
              let minRow = Infinity;
              let minCol = Infinity;
              let maxRow = sheet.rows.length;
              let maxCol = sheet.columnCount;
              for (const update of updates) {
                if (update.row < minRow) minRow = update.row;
                if (update.col < minCol) minCol = update.col;
                maxRow = Math.max(maxRow, update.row + 1);
                maxCol = Math.max(maxCol, update.col + 1);
              }
              if (
                minRow < 0 ||
                minCol < 0 ||
                minRow > sheet.rows.length ||
                minCol > sheet.columnCount ||
                maxRow > MAX_GRID_ROWS ||
                maxCol > MAX_GRID_COLS
              ) {
                showToast(t("boundedPaste"));
                return;
              }
              const hasChange =
                maxRow > sheet.rows.length ||
                maxCol > sheet.columnCount ||
                updates.some((u) => (sheet.rows[u.row]?.[u.col] ?? "") !== u.value);
              if (!hasChange) {
                return;
              }
              recordBeforeChange();
              const next = cloneRows(sheet.rows);
              while (next.length < maxRow) {
                next.push([]);
              }
              // Widen only the rows the fill writes to, as ensureSize does for
              // edits: short rows of a ragged CSV keep their length.
              const touchedRows = new Set<number>();
              for (const update of updates) {
                const row = next[update.row]!;
                while (row.length < update.col) {
                  row.push("");
                }
                if ((row[update.col] ?? "") !== update.value) {
                  touchedRows.add(update.row);
                }
                row[update.col] = update.value;
              }
              sheet.replaceRows(next, true, false);
              if (filter.hasFilters && touchedRows.size > 0) {
                keepEditedRows([...touchedRows].map((row) => ({ row, values: next[row]! })));
                notifyFiltered("filteredFilled", touchedRows.size);
              }
            }}
            onCut={() => void cutSelection()}
            onCopy={() => void copySelection()}
            onPaste={(text) => void pasteClipboard(undefined, text)}
            onClear={() => clearSelectedCells()}
            onOpenContextMenu={openContextMenu}
            onHeaderMenuClick={(col, bounds) => {
              openFilter(col, bounds.x, bounds.y + bounds.height);
            }}
          />
        </>
      ) : (
        <EmptyState
          onNew={newFile}
          onOpen={() => void file.openFile()}
          onSample={() => void file.loadSample()}
          recentFiles={settings.recentFiles}
          onOpenRecent={(path) => void file.loadPath(path)}
        />
      )}
      <StatusBar
        rows={sheet.rows}
        columnCount={sheet.columnCount}
        selection={selectionState.selection}
        range={selectionState.range}
        selectedRowIndexes={selectedRows}
        selectedColumnIndexes={selectedColumns}
        visibleRowCount={filter.hasFilters ? rowSourceIndexes.length : undefined}
        filteredColumns={activeFilterColumns}
        columnNames={columnNames}
        onClearFilters={() => changeFilter(filter.clearAll)}
        keptRowCount={unmatchedKeptRows.length}
        onRefilter={() => {
          recordBeforeChange();
          setView((current) => ({ ...current, keptRows: [] }));
          focusGrid();
        }}
        meta={sheet.meta}
        zoom={settings.zoom}
        isRowVisible={isRowVisible}
        isColumnVisible={isColumnVisible}
      />
      <ContextMenu
        state={contextMenu}
        label={menuHeading}
        entries={menuEntries}
        onClose={(reason: MenuCloseReason) => {
          const origin = contextMenu?.origin ?? null;
          setContextMenu(null);
          if ((reason === "escape" || reason === "tab") && (!origin || !origin.isConnected)) {
            focusGrid();
          }
        }}
      />
      <FilterPopover
        state={filterPopover}
        rows={sheet.rows}
        selected={columnFilterSelected}
        headerRow={headerRow}
        columnNames={columnNames}
        onApply={(col, allowed) => {
          changeFilter(() => filter.setColumnFilter(col, allowed));
          focusGrid();
        }}
        onSort={(col, direction) => {
          applySort(col, direction);
          focusGrid();
        }}
        onOpenColumnMenu={(col, x, y) => openContextMenu("column", 0, col, x, y)}
        onClose={() => setFilterPopover(null)}
      />
      <ConfirmDialog
        open={pendingConfirm !== null}
        message={pendingConfirm?.message}
        fallbackFocus={pendingConfirm?.fallbackFocus}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          pendingConfirm?.action();
          setPendingConfirm(null);
        }}
      />
      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <SettingsModal
        open={settingsOpen}
        encoding={sheet.meta.encoding}
        desktopEncoding={isTauriRuntime()}
        newline={sheet.meta.newline}
        zebra={settings.zebra}
        headerHighlight={settings.headerHighlight}
        csvFormulaGuard={sheet.meta.csvFormulaGuard}
        omitEmptyCells={sheet.meta.omitEmptyCells}
        theme={settings.theme}
        locale={settings.locale}
        useHeaderRow={headerRow}
        onEncodingChange={requestEncoding}
        onNewlineChange={(newline) => sheet.setMeta({ newline, dirty: true, settingsChanged: true })}
        onZebraChange={(zebra) => updateSettings({ zebra })}
        onHeaderHighlightChange={(headerHighlight) => updateSettings({ headerHighlight })}
        onCsvFormulaGuardChange={(value) =>
          sheet.setMeta({ csvFormulaGuard: value, dirty: true, settingsChanged: true })
        }
        onOmitEmptyCellsChange={(value) =>
          sheet.setMeta({ omitEmptyCells: value, dirty: true, settingsChanged: true })
        }
        onThemeChange={(theme) => updateSettings({ theme })}
        onLocaleChange={(locale) => {
          setLocale(locale);
          updateSettings({ locale });
        }}
        onUseHeaderRowChange={(useHeaderRow) => updateSettings({ useHeaderRow })}
        onClose={() => setSettingsOpen(false)}
      />
      {encodingChoice !== null ? (
        <EncodingChoiceDialog
          name={sheet.meta.fileName ?? t("untitled")}
          current={sheet.meta.encoding}
          next={encodingChoice}
          hasEdits={encodingHasEdits}
          saveBlockedReason={encodingSaveBlockedReason}
          onReload={() => {
            const chosen = encodingChoice;
            setEncodingChoice(null);
            void file.reopenWithEncoding(chosen, encodingHasEdits);
          }}
          onUseForSaving={() => {
            setSaveEncoding(encodingChoice);
            setEncodingChoice(null);
          }}
          onClose={() => setEncodingChoice(null)}
        />
      ) : null}
      <Toast message={toast?.message ?? null} action={toast?.action} onClose={hideToast} />
    </div>
  );
}

function referenceForSelection(selection: Selection, range: Range): string {
  if (!range) {
    return `${columnName(selection.col)}${selection.row + 1}`;
  }
  const normalized = normalizeRange(range);
  return `${columnName(normalized.startCol)}${normalized.startRow + 1}:${columnName(normalized.endCol)}${
    normalized.endRow + 1
  }`;
}

function remapOther(indexes: number[], size: number): number[] {
  return boundedIndexes(indexes, size);
}
function hiddenGroups(indexes: number[]): number[][] {
  const groups: number[][] = [];
  for (const i of indexes) {
    const last = groups[groups.length - 1];
    if (last && last[last.length - 1] === i - 1) last.push(i);
    else groups.push([i]);
  }
  return groups;
}
