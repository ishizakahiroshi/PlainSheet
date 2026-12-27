import { useCallback, useRef, useState } from "react";
import type {
  CellValue,
  ColumnWidthMap,
  HistoryEntry,
  Range,
  Selection,
  SheetMeta,
  SheetView,
} from "../types/sheet";
import { DEFAULT_META, EMPTY_SELECTION, emptyView } from "../types/sheet";
import { calculateColumnWidths } from "../lib/columnWidth";
import { cloneHistoryEntry } from "./useHistory";
import { cloneRows } from "./useSheet";

export type DocumentSnapshot = {
  id: string;
  rows: CellValue[][];
  meta: SheetMeta;
  colWidths: ColumnWidthMap;
  selection: Selection;
  range: Range;
  view?: SheetView;
  selectedRows?: number[];
  selectedColumns?: number[];
  history: { undo: HistoryEntry[]; redo: HistoryEntry[] };
};

export type ActiveDocumentLive = {
  rows: CellValue[][];
  meta: SheetMeta;
  colWidths: ColumnWidthMap;
  selection: Selection;
  range: Range;
  view?: SheetView;
  selectedRows?: number[];
  selectedColumns?: number[];
  history: { undo: HistoryEntry[]; redo: HistoryEntry[] };
};

function createId(): string {
  return `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function cloneHistory(entries: HistoryEntry[]): HistoryEntry[] {
  return entries.map(cloneHistoryEntry);
}

export function createDocument(
  rows: CellValue[][] = [[""]],
  meta: Partial<SheetMeta> = {},
): DocumentSnapshot {
  const cloned = cloneRows(rows);
  return {
    id: createId(),
    rows: cloned,
    meta: { ...DEFAULT_META, ...meta, dirty: meta.dirty ?? false },
    colWidths: calculateColumnWidths(cloned),
    selection: { ...EMPTY_SELECTION },
    range: null,
    view: emptyView(),
    selectedRows: [],
    selectedColumns: [],
    history: { undo: [], redo: [] },
  };
}

/**
 * Multi-document tab state. Inactive docs are fully serialized; the active
 * document is mirrored into useSheet/useSelection/useHistory by App.
 */
export function useDocuments(initial?: DocumentSnapshot) {
  const first = initial ?? createDocument([[""]], { dirty: false });
  const [documents, setDocuments] = useState<DocumentSnapshot[]>([first]);
  const [activeId, setActiveId] = useState(first.id);
  const documentsRef = useRef(documents);
  documentsRef.current = documents;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;

  const active = documents.find((doc) => doc.id === activeId) ?? documents[0]!;
  const anyDirty = documents.some((doc) => doc.meta.dirty);

  const captureActive = useCallback((live: ActiveDocumentLive) => {
    const id = activeIdRef.current;
    const next = documentsRef.current.map((doc) =>
      doc.id === id
        ? {
            ...doc,
            rows: cloneRows(live.rows),
            meta: { ...live.meta },
            colWidths: { ...live.colWidths },
            selection: { ...live.selection },
            range: live.range ? { ...live.range } : null,
            view: live.view ? structuredClone(live.view) : emptyView(),
            selectedRows: [...(live.selectedRows ?? [])],
            selectedColumns: [...(live.selectedColumns ?? [])],
            history: {
              undo: cloneHistory(live.history.undo),
              redo: cloneHistory(live.history.redo),
            },
          }
        : doc,
    );
    documentsRef.current = next;
    setDocuments(next);
  }, []);

  const openDocument = useCallback(
    (
      rows: CellValue[][],
      meta: Partial<SheetMeta>,
      live?: ActiveDocumentLive,
    ): DocumentSnapshot => {
      if (live) {
        captureActive(live);
      }
      if (meta.filePath) {
        const match = documentsRef.current.find(
          (doc) => doc.meta.filePath && doc.meta.filePath === meta.filePath,
        );
        if (match && match.meta.dirty && match.id !== activeIdRef.current) {
          // Reloading would replace another tab's unsaved edits and undo
          // history without asking (the discard prompt only covers the active
          // tab). Show that tab instead; its dirty meta tells the caller the
          // file was not reloaded.
          activeIdRef.current = match.id;
          setActiveId(match.id);
          return match;
        }
        if (match) {
          const cloned = cloneRows(rows);
          const refreshed: DocumentSnapshot = {
            ...match,
            rows: cloned,
            meta: { ...DEFAULT_META, ...meta, dirty: meta.dirty ?? false },
            colWidths: calculateColumnWidths(cloned),
            selection: { ...EMPTY_SELECTION },
            range: null,
            view: emptyView(),
            selectedRows: [],
            selectedColumns: [],
            history: { undo: [], redo: [] },
          };
          const next = documentsRef.current.map((doc) =>
            doc.id === match.id ? refreshed : doc,
          );
          documentsRef.current = next;
          setDocuments(next);
          activeIdRef.current = refreshed.id;
          setActiveId(refreshed.id);
          return refreshed;
        }
      }
      const doc = createDocument(rows, meta);
      const next = [...documentsRef.current, doc];
      documentsRef.current = next;
      setDocuments(next);
      activeIdRef.current = doc.id;
      setActiveId(doc.id);
      return doc;
    },
    [captureActive],
  );

  const addBlankDocument = useCallback(
    (live?: ActiveDocumentLive): DocumentSnapshot => {
      if (live) {
        captureActive(live);
      }
      const doc = createDocument([[""]], { dirty: false });
      const next = [...documentsRef.current, doc];
      documentsRef.current = next;
      setDocuments(next);
      activeIdRef.current = doc.id;
      setActiveId(doc.id);
      return doc;
    },
    [captureActive],
  );

  const switchTo = useCallback((id: string, live?: ActiveDocumentLive): DocumentSnapshot | null => {
    if (id === activeIdRef.current) {
      // Reapplying the stored snapshot would discard live edits and undo history.
      return null;
    }
    // Snapshot the live active doc before switching so we read the pre-capture list.
    let frozen: DocumentSnapshot[] | null = null;
    if (live) {
      frozen = documentsRef.current.map((doc) =>
        doc.id === activeIdRef.current
          ? {
              ...doc,
              rows: cloneRows(live.rows),
              meta: { ...live.meta },
              colWidths: { ...live.colWidths },
              selection: { ...live.selection },
              range: live.range ? { ...live.range } : null,
              view: live.view ? structuredClone(live.view) : emptyView(),
              selectedRows: [...(live.selectedRows ?? [])],
              selectedColumns: [...(live.selectedColumns ?? [])],
              history: {
                undo: cloneHistory(live.history.undo),
                redo: cloneHistory(live.history.redo),
              },
            }
          : doc,
      );
      setDocuments(frozen);
      documentsRef.current = frozen;
    }
    const source = frozen ?? documentsRef.current;
    const target = source.find((doc) => doc.id === id);
    if (!target) {
      return null;
    }
    setActiveId(id);
    activeIdRef.current = id;
    return target;
  }, []);

  const closeDocument = useCallback(
    (id: string, live?: ActiveDocumentLive): { closed: boolean; next: DocumentSnapshot | null } => {
      let source = documentsRef.current;
      if (live && id !== activeIdRef.current) {
        source = source.map((doc) =>
          doc.id === activeIdRef.current
            ? {
                ...doc,
                rows: cloneRows(live.rows),
                meta: { ...live.meta },
                colWidths: { ...live.colWidths },
                selection: { ...live.selection },
                range: live.range ? { ...live.range } : null,
                view: live.view ? structuredClone(live.view) : emptyView(),
                selectedRows: [...(live.selectedRows ?? [])],
                selectedColumns: [...(live.selectedColumns ?? [])],
                history: {
                  undo: cloneHistory(live.history.undo),
                  redo: cloneHistory(live.history.redo),
                },
              }
            : doc,
        );
      }
      if (source.length <= 1) {
        return { closed: false, next: null };
      }
      const remaining = source.filter((doc) => doc.id !== id);
      if (remaining.length === source.length) {
        return { closed: false, next: null };
      }
      let nextActiveId = activeIdRef.current;
      if (nextActiveId === id) {
        const closedIndex = source.findIndex((doc) => doc.id === id);
        nextActiveId = remaining[Math.min(closedIndex, remaining.length - 1)]!.id;
      }
      setDocuments(remaining);
      documentsRef.current = remaining;
      activeIdRef.current = nextActiveId;
      setActiveId(nextActiveId);
      return {
        closed: true,
        next: remaining.find((doc) => doc.id === nextActiveId) ?? remaining[0]!,
      };
    },
    [],
  );

  const replaceActiveContent = useCallback((rows: CellValue[][], meta: Partial<SheetMeta>) => {
    const id = activeIdRef.current;
    const cloned = cloneRows(rows);
    const next = documentsRef.current.map((doc) =>
      doc.id === id
        ? {
            ...doc,
            rows: cloned,
            meta: { ...DEFAULT_META, ...meta, dirty: false },
            colWidths: calculateColumnWidths(cloned),
            selection: { ...EMPTY_SELECTION },
            range: null,
            view: emptyView(),
            selectedRows: [],
            selectedColumns: [],
            history: { undo: [], redo: [] },
          }
        : doc,
    );
    documentsRef.current = next;
    setDocuments(next);
  }, []);

  // Patches the stored meta of a tab that is not shown (the shown tab's live
  // meta lives in useSheet). Used when a save finishes after the user switched
  // away from the tab that was saved.
  const updateDocumentMeta = useCallback(
    (id: string, patch: (doc: DocumentSnapshot) => Partial<SheetMeta>) => {
      const next = documentsRef.current.map((doc) =>
        doc.id === id ? { ...doc, meta: { ...doc.meta, ...patch(doc) } } : doc,
      );
      documentsRef.current = next;
      setDocuments(next);
    },
    [],
  );

  const getActiveId = useCallback(() => activeIdRef.current, []);
  // The tabs as of now, including changes not yet rendered (several files
  // opened in one go).
  const getDocuments = useCallback(() => documentsRef.current, []);

  return {
    documents,
    activeId: active.id,
    active,
    anyDirty,
    getActiveId,
    getDocuments,
    captureActive,
    openDocument,
    addBlankDocument,
    switchTo,
    closeDocument,
    replaceActiveContent,
    updateDocumentMeta,
  };
}
