import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  CompactSelection,
  DataEditor,
  GridCellKind,
  type DataEditorRef,
  type DrawCellCallback,
  type EditableGridCell,
  type FillPatternEventArgs,
  type GridCell,
  type GridColumn,
  type GridMouseEventArgs,
  type GridSelection,
  type Highlight,
  type Item,
  type ProvideEditorCallback,
  type Rectangle,
  type Theme,
} from "@glideapps/glide-data-grid";
import "@glideapps/glide-data-grid/dist/index.css";
import { BUFFER_COLS, BUFFER_ROWS, MIN_GRID_COLS, MIN_GRID_ROWS } from "../types/sheet";
import type { CellValue, ColumnWidthMap, Range } from "../types/sheet";
import type { ContextMenuKind } from "./ContextMenu";
import { TextEditorAtEnd } from "./TextEditorAtEnd";
import { columnName } from "../lib/columns";
import {
  DEFAULT_COLUMN_WIDTH,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  shownColumnWidth,
  storedColumnWidth,
} from "../lib/columnWidth";
import { drawActiveCellFrame } from "../lib/gridDraw";
import { GRID_PALETTES, gridTheme } from "../lib/gridTheme";
import { t } from "../lib/i18n";
import { targetRanges } from "../lib/selectionTarget";
import { fillAlongAxis, positiveModulo } from "../lib/autofill";

// The grid's own paste is off: it reads the clipboard's HTML. Pastes reach the
// app as text instead (see handlePasteCapture). F2 opens a cell; the rest stays
// at the grid's defaults.
const GRID_KEYBINDINGS = {
  paste: false,
  activateCell: " |Enter|shift+Enter|F2",
} as const;

type GlideSheetProps = {
  rows: CellValue[][];
  /** Optional mapping from visible row index → source row index (filter mode). */
  rowSourceIndexes?: number[] | null;
  filteredColumns?: readonly number[];
  keptRows?: readonly number[];
  columnCount: number;
  sourceRowCount?: number;
  columnSourceIndexes?: number[];
  selectedRows?: number[];
  selectedColumns?: number[];
  hiddenRows?: number[];
  hiddenColumns?: number[];
  onReveal?: (axis: "row" | "column", indexes: number[]) => void;
  colWidths: ColumnWidthMap;
  selection: { row: number; col: number };
  range: Range;
  searchHits: Set<string>;
  activeSearchHit: string | null;
  scrollNonce: number;
  focusCell?: { row: number; col: number; nonce: number } | null;
  /** A new value gives the grid the keyboard focus. */
  focusNonce?: number;
  theme: "light" | "dark";
  zebra: boolean;
  headerHighlight: boolean;
  freezeColumns?: number;
  zoom?: number;
  onEdit: (row: number, col: number, value: string) => void;
  onColumnResize: (col: number, width: number) => void;
  onColumnResizeStart?: () => void;
  onColumnResizeEnd?: (col: number, width: number) => void;
  onSelectionChange: (selection: { row: number; col: number }, range: Range) => void;
  onRowsSelected?: (indexes: number[]) => void;
  onColumnsSelected?: (indexes: number[]) => void;
  onPasteGrid: (startRow: number, startCol: number, grid: CellValue[][]) => void;
  onFill?: (updates: { row: number; col: number; value: string }[]) => void;
  onCut?: () => void;
  onCopy?: () => void;
  /** Pastes `text`, or the clipboard's text when none is given. */
  onPaste?: (text?: string) => void;
  onClear?: () => void;
  onOpenContextMenu: (
    kind: ContextMenuKind,
    row: number,
    col: number,
    x: number,
    y: number,
  ) => void;
  onHeaderMenuClick?: (
    col: number,
    bounds: { x: number; y: number; width: number; height: number },
  ) => void;
};

const EMPTY_SELECTION: GridSelection = {
  columns: CompactSelection.empty(),
  rows: CompactSelection.empty(),
};

const EMPTY_INDEXES: number[] = [];

function compactToIndexes(selection: CompactSelection, maxIndex?: number): number[] {
  const indexes: number[] = [];
  for (const index of selection) {
    if (maxIndex !== undefined && index > maxIndex) break;
    indexes.push(index);
  }
  return indexes;
}

function compactFromIndexes(indexes: readonly number[]): CompactSelection {
  let selection = CompactSelection.empty();
  for (const index of indexes) {
    selection = selection.add(index);
  }
  return selection;
}

function buildAxisRange(anchor: number, target: number, base: readonly number[]): number[] {
  const start = Math.min(anchor, target);
  const end = Math.max(anchor, target);
  const set = new Set<number>(base);
  for (let i = start; i <= end; i += 1) {
    set.add(i);
  }
  return [...set].sort((a, b) => a - b);
}

type HeaderDragState = {
  axis: "row" | "column";
  anchor: number;
  base: number[];
  target: number;
  isMod: boolean;
  isShift: boolean;
  keepSingle: boolean;
};

export function GlideSheet({
  rows,
  rowSourceIndexes,
  filteredColumns = EMPTY_INDEXES,
  keptRows = EMPTY_INDEXES,
  columnCount,
  sourceRowCount = rows.length,
  columnSourceIndexes,
  selectedRows = EMPTY_INDEXES,
  selectedColumns = EMPTY_INDEXES,
  hiddenRows,
  hiddenColumns,
  onReveal,
  colWidths,
  selection,
  range,
  searchHits,
  activeSearchHit,
  scrollNonce,
  focusCell,
  focusNonce = 0,
  theme,
  zebra,
  headerHighlight,
  freezeColumns = 0,
  zoom = 1,
  onEdit,
  onColumnResize,
  onColumnResizeStart,
  onColumnResizeEnd,
  onSelectionChange,
  onRowsSelected,
  onColumnsSelected,
  onPasteGrid,
  onFill,
  onCut,
  onCopy,
  onPaste,
  onClear,
  onOpenContextMenu,
  onHeaderMenuClick,
}: GlideSheetProps) {
  const ref = useRef<DataEditorRef>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewportNonce, setViewportNonce] = useState(0);
  const viewportKey = useRef("");
  const onViewportChanged = useCallback((rect: Rectangle, tx: number, ty: number) => {
    const key = `${rect.x}:${rect.y}:${rect.width}:${rect.height}:${tx}:${ty}`;
    if (key !== viewportKey.current) {
      viewportKey.current = key;
      setViewportNonce((value) => value + 1);
    }
  }, []);
  useEffect(() => {
    const refresh = () => setViewportNonce((value) => value + 1);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refresh);
    if (containerRef.current) observer?.observe(containerRef.current);
    window.addEventListener("resize", refresh);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", refresh);
    };
  }, []);
  const [gapButtons, setGapButtons] = useState<
    { axis: "row" | "column"; indexes: number[]; left: number; top: number }[]
  >([]);
  const [gridSelection, setGridSelection] = useState<GridSelection>(EMPTY_SELECTION);
  const suppressContextSelection = useRef(false);
  const suppressHeaderMenuRef = useRef(false);
  const lastPointerRef = useRef<GridMouseEventArgs | null>(null);
  const colAnchorRef = useRef<number | null>(null);
  const rowAnchorRef = useRef<number | null>(null);
  const headerDragRef = useRef<HeaderDragState | null>(null);
  const openAtEndRef = useRef(false);
  const activeHitRef = useRef(activeSearchHit);
  activeHitRef.current = activeSearchHit;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const sourceMapRef = useRef(rowSourceIndexes);
  sourceMapRef.current = rowSourceIndexes;

  useEffect(() => {
    const handleMouseUp = () => {
      headerDragRef.current = null;
      queueMicrotask(() => {
        suppressHeaderMenuRef.current = false;
      });
    };
    window.addEventListener("mouseup", handleMouseUp);
    return () => window.removeEventListener("mouseup", handleMouseUp);
  }, []);

  const toSourceRow = useCallback(
    (visibleRow: number): number => {
      const map = sourceMapRef.current;
      return map
        ? (map[visibleRow] ?? sourceRowCount + Math.max(0, visibleRow - map.length))
        : visibleRow;
    },
    [sourceRowCount],
  );
  const toVisibleRow = useCallback(
    (sourceRow: number): number => {
      const map = sourceMapRef.current;
      if (!map) return sourceRow;
      return sourceRow >= sourceRowCount
        ? map.length + sourceRow - sourceRowCount
        : map.indexOf(sourceRow);
    },
    [sourceRowCount],
  );
  const toSourceCol = useCallback(
    (visibleCol: number): number =>
      columnSourceIndexes
        ? (columnSourceIndexes[visibleCol] ??
          columnCount + Math.max(0, visibleCol - columnSourceIndexes.length))
        : visibleCol,
    [columnSourceIndexes, columnCount],
  );
  const toVisibleCol = useCallback(
    (sourceCol: number): number =>
      !columnSourceIndexes
        ? sourceCol
        : sourceCol >= columnCount
          ? columnSourceIndexes.length + sourceCol - columnCount
          : columnSourceIndexes.indexOf(sourceCol),
    [columnSourceIndexes, columnCount],
  );
  const visibleColumnCount = columnSourceIndexes?.length ?? columnCount;

  useLayoutEffect(() => {
    const container = containerRef.current?.getBoundingClientRect();
    if (!container) return;
    const buttons: typeof gapButtons = [];
    for (const axis of ["row", "column"] as const) {
      const indexes = axis === "row" ? (hiddenRows ?? []) : (hiddenColumns ?? []);
      const groups: number[][] = [];
      for (const index of indexes) {
        const group = groups[groups.length - 1];
        if (group && group[group.length - 1] === index - 1) group.push(index);
        else groups.push([index]);
      }
      for (const group of groups) {
        const source = group[group.length - 1]! + 1;
        const visible = axis === "row" ? toVisibleRow(source) : toVisibleCol(source);
        if (visible < 0) continue;
        const bounds = ref.current?.getBounds(
          axis === "column" ? visible : 0,
          axis === "row" ? visible : 0,
        );
        if (!bounds) continue;
        const left = axis === "column" ? bounds.x - container.x : 0;
        const top = axis === "row" ? bounds.y - container.y : 0;
        if (left >= 0 && top >= 0 && left <= container.width && top <= container.height)
          buttons.push({ axis, indexes: group, left, top });
      }
    }
    setGapButtons(buttons);
  }, [hiddenRows, hiddenColumns, toVisibleRow, toVisibleCol, viewportNonce, colWidths, zoom]);

  const columns = useMemo<GridColumn[]>(
    () =>
      Array.from(
        { length: Math.max(visibleColumnCount + BUFFER_COLS, MIN_GRID_COLS) },
        (_, index) => {
          const sourceCol = toSourceCol(index);
          return {
            title: columnName(sourceCol) + (filteredColumns.includes(sourceCol) ? " ●" : ""),
            id: String(sourceCol),
            width: shownColumnWidth(colWidths[sourceCol] ?? DEFAULT_COLUMN_WIDTH, zoom),
            hasMenu: true,
          };
        },
      ),
    [visibleColumnCount, colWidths, toSourceCol, filteredColumns, zoom],
  );

  const rowCount = Math.max(rows.length + BUFFER_ROWS, MIN_GRID_ROWS);
  const rowHeight = Math.round(28 * zoom);
  const headerHeight = Math.round(32 * zoom);

  const palette = GRID_PALETTES[theme];
  const editorTheme = useMemo<Partial<Theme>>(() => gridTheme(theme, zoom), [theme, zoom]);

  const keptRowSet = useMemo(() => new Set(keptRows), [keptRows]);

  const getRowThemeOverride = useCallback(
    (row: number): Partial<Theme> | undefined => {
      const sourceRow = toSourceRow(row);
      let override: Partial<Theme> | undefined;
      if (headerHighlight && sourceRow === 0) {
        override = { bgCell: palette.headerRow };
      } else if (zebra && row % 2 === 1) {
        override = { bgCell: palette.zebra };
      }
      if (keptRowSet.has(sourceRow)) {
        return {
          ...override,
          textDark: palette.textMuted,
        };
      }
      return override;
    },
    [headerHighlight, zebra, palette, toSourceRow, keptRowSet],
  );

  const activeHitCoords = useMemo<[number, number] | null>(() => {
    if (!activeSearchHit) return null;
    const [rowText, colText] = activeSearchHit.split(":");
    const row = Number(rowText);
    const col = Number(colText);
    return Number.isInteger(row) && Number.isInteger(col) ? [row, col] : null;
  }, [activeSearchHit]);

  const activeHitThemeOverride = useMemo<Partial<Theme>>(
    () => ({ textDark: palette.onHitCurrent, bgCell: palette.hitCurrent }),
    [palette],
  );

  const getCellContent = useCallback(
    (cell: Item): GridCell => {
      const [col, row] = cell;
      const sourceCol = toSourceCol(col);
      const data = rows[row]?.[sourceCol] ?? "";
      const isActiveHit =
        activeHitCoords !== null &&
        toSourceRow(row) === activeHitCoords[0] &&
        sourceCol === activeHitCoords[1];
      return isActiveHit
        ? {
            kind: GridCellKind.Text,
            data,
            displayData: data,
            allowOverlay: true,
            themeOverride: activeHitThemeOverride,
          }
        : {
            kind: GridCellKind.Text,
            data,
            displayData: data,
            allowOverlay: true,
          };
    },
    [rows, toSourceCol, toSourceRow, activeHitCoords, activeHitThemeOverride],
  );

  const activeCellCol = gridSelection.current?.cell[0];
  const activeCellRow = gridSelection.current?.cell[1];
  const drawCell = useCallback<DrawCellCallback>(
    (args, drawContent) => {
      drawContent();
      if (args.col === activeCellCol && args.row === activeCellRow) {
        drawActiveCellFrame(args.ctx, args.rect, palette.accent);
      }
    },
    [activeCellCol, activeCellRow, palette.accent],
  );

  const onCellEdited = useCallback(
    (cell: Item, newValue: EditableGridCell) => {
      if (newValue.kind !== GridCellKind.Text) {
        return;
      }
      onEdit(toSourceRow(cell[1]), toSourceCol(cell[0]), newValue.data);
    },
    [onEdit, toSourceRow, toSourceCol],
  );

  const applyAxisSelection = useCallback(
    (axis: "row" | "column", indexes: number[]) => {
      if (axis === "row") {
        setGridSelection({
          columns: CompactSelection.empty(),
          rows: compactFromIndexes(indexes),
          current: undefined,
        });
        onColumnsSelected?.([]);
        onRowsSelected?.(indexes.map(toSourceRow));
        if (indexes.length > 0) {
          const first = indexes[0]!;
          const last = indexes[indexes.length - 1]!;
          onSelectionChange(
            { row: toSourceRow(first), col: toSourceCol(0) },
            {
              startRow: toSourceRow(first),
              startCol: toSourceCol(0),
              endRow: toSourceRow(last),
              endCol: Math.max(0, columnCount - 1),
            },
          );
        }
      } else {
        setGridSelection({
          columns: compactFromIndexes(indexes),
          rows: CompactSelection.empty(),
          current: undefined,
        });
        onRowsSelected?.([]);
        onColumnsSelected?.(indexes.map(toSourceCol));
        if (indexes.length > 0) {
          const first = indexes[0]!;
          const last = indexes[indexes.length - 1]!;
          onSelectionChange(
            { row: toSourceRow(0), col: toSourceCol(first) },
            {
              startRow: toSourceRow(0),
              startCol: toSourceCol(first),
              endRow: toSourceRow(Math.max(0, rows.length - 1)),
              endCol: toSourceCol(last),
            },
          );
        }
      }
    },
    [
      onSelectionChange,
      onRowsSelected,
      onColumnsSelected,
      rows.length,
      columnCount,
      toSourceRow,
      toSourceCol,
    ],
  );

  const handleMouseMove = useCallback(
    (args: GridMouseEventArgs) => {
      const maxRow = Math.max(0, rows.length + BUFFER_ROWS - 1);
      const maxCol = Math.max(0, visibleColumnCount + BUFFER_COLS - 1);
      if ((args.buttons & 1) === 0) {
        lastPointerRef.current = args;
        headerDragRef.current = null;
        return;
      }
      if (!headerDragRef.current) {
        if (args.kind === "header" && args.location[0] >= 0 && !args.isEdge) {
          const col = Math.min(args.location[0], maxCol);
          headerDragRef.current = {
            axis: "column",
            anchor: colAnchorRef.current ?? col,
            base: [],
            target: col,
            isMod: false,
            isShift: false,
            keepSingle: false,
          };
        } else if (args.kind === "cell" && args.location[0] === -1 && args.location[1] >= 0) {
          const row = Math.min(args.location[1], maxRow);
          headerDragRef.current = {
            axis: "row",
            anchor: rowAnchorRef.current ?? row,
            base: [],
            target: row,
            isMod: false,
            isShift: false,
            keepSingle: false,
          };
        }
      }
      const drag = headerDragRef.current;
      if (!drag) return;
      if (drag.axis === "column") {
        const rawCol = args.location[0];
        if (rawCol >= 0) {
          const targetCol = Math.min(rawCol, maxCol);
          if (targetCol !== drag.target) {
            drag.target = targetCol;
            suppressHeaderMenuRef.current = true;
            const nextCols = buildAxisRange(drag.anchor, targetCol, drag.base);
            applyAxisSelection("column", nextCols);
          }
        }
      } else {
        const rawRow = args.location[1];
        if (rawRow >= 0) {
          const targetRow = Math.min(rawRow, maxRow);
          if (targetRow !== drag.target) {
            drag.target = targetRow;
            const nextRows = buildAxisRange(drag.anchor, targetRow, drag.base);
            applyAxisSelection("row", nextRows);
          }
        }
      }
    },
    [rows.length, visibleColumnCount, applyAxisSelection],
  );

  const handleMouseDownCapture = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (!(event.target instanceof HTMLTextAreaElement)) {
        openAtEndRef.current = false;
      }
      if (event.button !== 0) {
        headerDragRef.current = null;
        return;
      }
      const pointer = lastPointerRef.current;
      if (!pointer) return;
      const maxRow = Math.max(0, rows.length + BUFFER_ROWS - 1);
      const maxCol = Math.max(0, visibleColumnCount + BUFFER_COLS - 1);

      if (pointer.kind === "header") {
        if (pointer.isEdge || pointer.location[0] < 0) {
          headerDragRef.current = null;
          return;
        }
        const clickedCol = Math.min(pointer.location[0], maxCol);
        const isMod = event.ctrlKey || event.metaKey;
        const isShift = event.shiftKey;
        const currentVisibleCols = selectedColumns
          .map(toVisibleCol)
          .filter((i) => i >= 0 && i <= maxCol);
        const fallbackAnchor =
          currentVisibleCols[0] ?? Math.min(Math.max(0, toVisibleCol(selection.col)), maxCol);
        const anchor = isShift ? (colAnchorRef.current ?? fallbackAnchor) : clickedCol;
        if (!isShift) {
          colAnchorRef.current = clickedCol;
        }
        const base = isMod ? currentVisibleCols.filter((c) => isShift || c !== clickedCol) : [];
        headerDragRef.current = {
          axis: "column",
          anchor,
          base,
          target: clickedCol,
          isMod,
          isShift,
          keepSingle: false,
        };
        const isOverMenu =
          pointer.bounds.width > 35 && pointer.localEventX > pointer.bounds.width - 30;
        if (isOverMenu && (isShift || isMod)) {
          suppressHeaderMenuRef.current = true;
          const nextCols = isShift
            ? buildAxisRange(anchor, clickedCol, base)
            : currentVisibleCols.includes(clickedCol)
              ? base
              : [...base, clickedCol].sort((a, b) => a - b);
          applyAxisSelection("column", nextCols);
        }
        return;
      }

      if (pointer.kind === "cell" && pointer.location[0] === -1 && pointer.location[1] >= 0) {
        const clickedRow = Math.min(pointer.location[1], maxRow);
        const isMod = event.ctrlKey || event.metaKey;
        const isShift = event.shiftKey;
        const currentVisibleRows = selectedRows
          .map(toVisibleRow)
          .filter((i) => i >= 0 && i <= maxRow);
        const fallbackAnchor =
          currentVisibleRows[0] ?? Math.min(Math.max(0, toVisibleRow(selection.row)), maxRow);
        const anchor = isShift ? (rowAnchorRef.current ?? fallbackAnchor) : clickedRow;
        if (!isShift) {
          rowAnchorRef.current = clickedRow;
        }
        const base = isMod ? currentVisibleRows.filter((r) => isShift || r !== clickedRow) : [];
        const keepSingle =
          !isMod && !isShift && currentVisibleRows.length === 1 && currentVisibleRows[0] === clickedRow;
        headerDragRef.current = {
          axis: "row",
          anchor,
          base,
          target: clickedRow,
          isMod,
          isShift,
          keepSingle,
        };
        return;
      }

      headerDragRef.current = null;
      if (pointer.kind === "cell" && pointer.location[0] >= 0 && pointer.location[1] >= 0) {
        colAnchorRef.current = Math.min(pointer.location[0], maxCol);
        rowAnchorRef.current = Math.min(pointer.location[1], maxRow);
      }
    },
    [
      rows.length,
      visibleColumnCount,
      selectedColumns,
      selectedRows,
      selection.col,
      selection.row,
      toVisibleCol,
      toVisibleRow,
      applyAxisSelection,
    ],
  );

  const handleGridSelectionChange = useCallback(
    (next: GridSelection) => {
      if (suppressContextSelection.current) return;
      const maxRow = Math.max(0, rows.length + BUFFER_ROWS - 1);
      const maxCol = Math.max(0, visibleColumnCount + BUFFER_COLS - 1);

      const drag = headerDragRef.current;
      if (!next.current && drag) {
        if (drag.axis === "column" && (drag.isShift || drag.target !== drag.anchor)) {
          applyAxisSelection("column", buildAxisRange(drag.anchor, drag.target, drag.base));
          return;
        }
        if (
          drag.axis === "row" &&
          (drag.isShift ||
            drag.target !== drag.anchor ||
            (drag.keepSingle && next.rows.length === 0))
        ) {
          applyAxisSelection("row", buildAxisRange(drag.anchor, drag.target, drag.base));
          return;
        }
      }

      if (
        !next.current &&
        next.rows.length >= rowCount &&
        selectedRows.length > maxRow &&
        lastPointerRef.current?.kind === "header" &&
        lastPointerRef.current.location[0] === -1
      ) {
        applyAxisSelection("row", []);
        return;
      }

      const nextSelectedRows = compactToIndexes(next.rows, maxRow);
      const nextSelectedCols = compactToIndexes(next.columns, maxCol);
      if (nextSelectedRows.length === 1) {
        rowAnchorRef.current = nextSelectedRows[0]!;
      }
      if (nextSelectedCols.length === 1) {
        colAnchorRef.current = nextSelectedCols[0]!;
      }
      if (nextSelectedRows.length > 0) {
        onRowsSelected?.(nextSelectedRows.map(toSourceRow));
      } else {
        onRowsSelected?.([]);
      }
      if (nextSelectedCols.length > 0) {
        onColumnsSelected?.(nextSelectedCols.map(toSourceCol));
      } else {
        onColumnsSelected?.([]);
      }

      const current = next.current;
      if (!current) {
        setGridSelection(next);
        if (nextSelectedRows.length > 0) {
          const first = nextSelectedRows[0]!;
          const last = nextSelectedRows[nextSelectedRows.length - 1]!;
          onSelectionChange(
            { row: toSourceRow(first), col: toSourceCol(0) },
            {
              startRow: toSourceRow(first),
              startCol: toSourceCol(0),
              endRow: toSourceRow(last),
              endCol: Math.max(0, columnCount - 1),
            },
          );
        } else if (nextSelectedCols.length > 0) {
          const first = nextSelectedCols[0]!;
          const last = nextSelectedCols[nextSelectedCols.length - 1]!;
          onSelectionChange(
            { row: toSourceRow(0), col: toSourceCol(first) },
            {
              startRow: toSourceRow(0),
              startCol: toSourceCol(first),
              endRow: toSourceRow(Math.max(0, rows.length - 1)),
              endCol: toSourceCol(last),
            },
          );
        }
        return;
      }

      const col = Math.min(current.cell[0], maxCol);
      const row = Math.min(current.cell[1], maxRow);
      colAnchorRef.current = col;
      rowAnchorRef.current = row;
      if (col !== current.cell[0] || row !== current.cell[1]) {
        setGridSelection({
          columns: CompactSelection.empty(),
          rows: CompactSelection.empty(),
          current: {
            cell: [col, row],
            range: { x: col, y: row, width: 1, height: 1 },
            rangeStack: [],
          },
        });
        onSelectionChange({ row: toSourceRow(row), col: toSourceCol(col) }, null);
        return;
      }
      setGridSelection(next);
      const rect = current.range;
      const rangeValue: Range =
        rect.width <= 1 && rect.height <= 1
          ? null
          : {
              startRow: toSourceRow(rect.y),
              startCol: toSourceCol(rect.x),
              endRow: toSourceRow(Math.min(rect.y + rect.height - 1, maxRow)),
              endCol: toSourceCol(Math.min(rect.x + rect.width - 1, maxCol)),
            };
      onSelectionChange({ row: toSourceRow(row), col: toSourceCol(col) }, rangeValue);
    },
    [
      onSelectionChange,
      onRowsSelected,
      onColumnsSelected,
      rows.length,
      rowCount,
      selectedRows.length,
      columnCount,
      visibleColumnCount,
      toSourceRow,
      toSourceCol,
      applyAxisSelection,
    ],
  );

  const highlightRegions = useMemo<Highlight[]>(() => {
    const regions: Highlight[] = [];
    for (const key of searchHits) {
      const [sourceRow, sourceCol] = key.split(":").map(Number);
      const col = toVisibleCol(sourceCol);
      if (col < 0) continue;
      const visibleRow = toVisibleRow(sourceRow);
      if (rowSourceIndexes && (visibleRow < 0 || !rowSourceIndexes.includes(sourceRow))) {
        continue;
      }
      regions.push({
        color: key === activeSearchHit ? palette.hitCurrent : palette.hit,
        range: { x: col, y: visibleRow, width: 1, height: 1 },
        style: "no-outline",
      });
    }
    return regions;
  }, [searchHits, activeSearchHit, toVisibleRow, toVisibleCol, rowSourceIndexes, palette]);

  const handledScrollNonce = useRef(scrollNonce);
  useEffect(() => {
    if (handledScrollNonce.current === scrollNonce) {
      return;
    }
    handledScrollNonce.current = scrollNonce;
    const hit = activeHitRef.current;
    if (!hit) {
      return;
    }
    const [sourceRow, sourceCol] = hit.split(":").map(Number);
    const col = toVisibleCol(sourceCol);
    const row = toVisibleRow(sourceRow);
    if (row < 0 || col < 0) return;
    ref.current?.scrollTo(col, row);
  }, [scrollNonce]);

  const handledFocusNonce = useRef(focusCell?.nonce);
  useEffect(() => {
    if (!focusCell || handledFocusNonce.current === focusCell.nonce) {
      return;
    }
    handledFocusNonce.current = focusCell.nonce;
    const row = toVisibleRow(focusCell.row);
    const col = toVisibleCol(focusCell.col);
    if (row < 0 || col < 0) return;
    ref.current?.scrollTo(col, row);
  }, [focusCell?.nonce]);

  useEffect(() => {
    if (focusNonce > 0) {
      ref.current?.focus();
    }
  }, [focusNonce]);

  const rangeStartRow = range?.startRow;
  const rangeStartCol = range?.startCol;
  const rangeEndRow = range?.endRow;
  const rangeEndCol = range?.endCol;
  useEffect(() => {
    const maxRow = Math.max(0, rows.length + BUFFER_ROWS - 1);
    const maxCol = Math.max(0, visibleColumnCount + BUFFER_COLS - 1);
    const col = Math.min(Math.max(0, toVisibleCol(selection.col)), maxCol);
    const row = Math.min(Math.max(0, toVisibleRow(selection.row)), maxRow);
    let rect: { x: number; y: number; width: number; height: number };
    if (
      rangeStartRow !== undefined &&
      rangeStartCol !== undefined &&
      rangeEndRow !== undefined &&
      rangeEndCol !== undefined
    ) {
      const startRow = Math.max(
        0,
        Math.min(toVisibleRow(rangeStartRow), toVisibleRow(rangeEndRow)),
      );
      const startCol = Math.max(
        0,
        Math.min(toVisibleCol(rangeStartCol), toVisibleCol(rangeEndCol)),
      );
      const endRow = Math.min(
        Math.max(toVisibleRow(rangeStartRow), toVisibleRow(rangeEndRow), startRow),
        maxRow,
      );
      const endCol = Math.min(
        Math.max(toVisibleCol(rangeStartCol), toVisibleCol(rangeEndCol), startCol),
        maxCol,
      );
      rect = {
        x: startCol,
        y: startRow,
        width: endCol - startCol + 1,
        height: endRow - startRow + 1,
      };
    } else {
      rect = { x: col, y: row, width: 1, height: 1 };
    }
    let selectedRowSet = CompactSelection.empty(),
      selectedColSet = CompactSelection.empty();
    selectedRows
      .map(toVisibleRow)
      .filter((i) => i >= 0)
      .forEach((i) => {
        selectedRowSet = selectedRowSet.add(i);
      });
    selectedColumns
      .map(toVisibleCol)
      .filter((i) => i >= 0)
      .forEach((i) => {
        selectedColSet = selectedColSet.add(i);
      });
    setGridSelection({
      columns: selectedColSet,
      rows: selectedRowSet,
      current:
        selectedRows.length || selectedColumns.length
          ? undefined
          : { cell: [col, row], range: rect, rangeStack: [] },
    });
  }, [
    selection.row,
    selection.col,
    rangeStartRow,
    rangeStartCol,
    rangeEndRow,
    rangeEndCol,
    rows.length,
    columnCount,
    visibleColumnCount,
    selectedRows,
    selectedColumns,
    toVisibleRow,
    toVisibleCol,
  ]);

  const handleFillPattern = useCallback(
    (event: FillPatternEventArgs) => {
      if (!onFill) {
        return;
      }
      event.preventDefault();
      const source = event.patternSource;
      const dest = event.fillDestination;
      const updates: { row: number; col: number; value: string }[] = [];
      const data = rowsRef.current;

      // Vertical fill (same columns as source, rows below/above).
      if (dest.x === source.x && dest.width === source.width) {
        for (let colOffset = 0; colOffset < source.width; colOffset += 1) {
          const col = source.x + colOffset;
          const sourceValues: string[] = [];
          for (let rowOffset = 0; rowOffset < source.height; rowOffset += 1) {
            sourceValues.push(data[source.y + rowOffset]?.[toSourceCol(col)] ?? "");
          }
          for (const { index, value } of fillAlongAxis(
            sourceValues,
            source.y,
            dest.y,
            dest.height,
          )) {
            updates.push({ row: toSourceRow(index), col: toSourceCol(col), value });
          }
        }
      } else if (dest.y === source.y && dest.height === source.height) {
        // Horizontal fill.
        for (let rowOffset = 0; rowOffset < source.height; rowOffset += 1) {
          const visibleRow = source.y + rowOffset;
          const sourceValues: string[] = [];
          for (let colOffset = 0; colOffset < source.width; colOffset += 1) {
            sourceValues.push(data[visibleRow]?.[toSourceCol(source.x + colOffset)] ?? "");
          }
          for (const { index, value } of fillAlongAxis(
            sourceValues,
            source.x,
            dest.x,
            dest.width,
          )) {
            updates.push({ row: toSourceRow(visibleRow), col: toSourceCol(index), value });
          }
        }
      } else {
        // Fallback: tile copy, aligned on the source and leaving it untouched.
        for (let rowOffset = 0; rowOffset < dest.height; rowOffset += 1) {
          for (let colOffset = 0; colOffset < dest.width; colOffset += 1) {
            const row = dest.y + rowOffset;
            const col = dest.x + colOffset;
            if (
              row >= source.y &&
              row < source.y + source.height &&
              col >= source.x &&
              col < source.x + source.width
            ) {
              continue;
            }
            const srcRow = source.y + positiveModulo(row - source.y, source.height);
            const srcCol = source.x + positiveModulo(col - source.x, source.width);
            updates.push({
              row: toSourceRow(row),
              col: toSourceCol(col),
              value: data[srcRow]?.[toSourceCol(srcCol)] ?? "",
            });
          }
        }
      }
      if (updates.length > 0) {
        onFill(updates);
      }
    },
    [onFill, toSourceRow, toSourceCol],
  );

  const provideEditor = useCallback<ProvideEditorCallback<GridCell>>((cell) => {
    if (openAtEndRef.current && cell.kind === GridCellKind.Text) {
      return { editor: TextEditorAtEnd };
    }
    return undefined;
  }, []);

  const handleFinishedEditing = useCallback(() => {
    openAtEndRef.current = false;
  }, []);

  const handleKeyDownCapture = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLElement && target.isContentEditable)
    )
      return;
    openAtEndRef.current =
      event.key === "F2" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
    if ((event.shiftKey && event.key === "F10") || event.key === "ContextMenu") {
      event.preventDefault();
      event.stopPropagation();
      const bounds = ref.current?.getBounds(
        Math.max(0, toVisibleCol(selection.col)),
        Math.max(0, toVisibleRow(selection.row)),
      );
      onOpenContextMenu(
        selectedRows.length ? "row" : selectedColumns.length ? "column" : "cell",
        selectedRows[0] ?? selection.row,
        selectedColumns[0] ?? selection.col,
        bounds?.x ?? 8,
        (bounds?.y ?? 8) + (bounds?.height ?? 0),
      );
      return;
    }
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const action =
      command && key === "x"
        ? onCut
        : command && key === "c"
          ? onCopy
          : (command && key === "v") || (event.shiftKey && !command && key === "insert")
            ? onPaste
            : !command && (key === "delete" || key === "backspace")
              ? onClear
              : undefined;
    if (action) {
      event.preventDefault();
      event.stopPropagation();
      action();
    }
  };

  // Every paste into the grid goes through onPaste, which reads the clipboard
  // as text only. The grid's own paste (turned off below) reads the
  // clipboard's HTML, which a page the text was copied from can fill. The
  // browser's paste command (its menu, Shift+Insert where the key is not
  // caught above) arrives here as a paste event, which already holds the
  // text: it is taken from the event as plain text, so no clipboard read (and
  // no permission prompt some browsers show for one) is needed. A cell editor
  // or other text field keeps the browser's own paste.
  const handlePasteCapture = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLElement && target.isContentEditable)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    onPaste?.(event.clipboardData?.getData("text/plain"));
  };

  const rowMarkerTheme = useMemo(
    () => ({
      bgCell: palette.frame,
    }),
    [palette],
  );

  return (
    <div
      ref={containerRef}
      className="glideSheet"
      tabIndex={-1}
      onKeyDownCapture={handleKeyDownCapture}
      onMouseDownCapture={handleMouseDownCapture}
      onPasteCapture={handlePasteCapture}
    >
      <DataEditor
        ref={ref}
        className="glideSheet__editor"
        width="100%"
        height="100%"
        columns={columns}
        rows={rowCount}
        theme={editorTheme}
        getRowThemeOverride={getRowThemeOverride}
        getCellContent={getCellContent}
        drawCell={drawCell}
        onCellEdited={onCellEdited}
        onVisibleRegionChanged={onViewportChanged}
        onMouseMove={handleMouseMove}
        onItemHovered={handleMouseMove}
        getCellsForSelection={true}
        fillHandle={true}
        onFillPattern={handleFillPattern}
        freezeColumns={Math.max(0, freezeColumns)}
        rowHeight={rowHeight}
        headerHeight={headerHeight}
        minColumnWidth={shownColumnWidth(MIN_COLUMN_WIDTH, zoom)}
        maxColumnWidth={shownColumnWidth(MAX_COLUMN_WIDTH, zoom)}
        rowMarkerWidth={Math.round(48 * zoom)}
        keybindings={GRID_KEYBINDINGS}
        provideEditor={provideEditor}
        onFinishedEditing={handleFinishedEditing}
        // Not reached while the grid's paste is off; kept so a paste the grid
        // still hands over goes through the same checks as every other paste.
        onPaste={(target, values) => {
          onPasteGrid(
            toSourceRow(target[1]),
            toSourceCol(target[0]),
            values.map((row) => [...row]),
          );
          return false;
        }}
        gridSelection={gridSelection}
        onGridSelectionChange={handleGridSelectionChange}
        onColumnResizeStart={() => onColumnResizeStart?.()}
        onColumnResizeEnd={(_column, newSize, colIndex) => {
          const sourceCol = toSourceCol(colIndex);
          onColumnResizeEnd?.(
            sourceCol,
            storedColumnWidth(newSize, zoom, colWidths[sourceCol] ?? DEFAULT_COLUMN_WIDTH),
          );
        }}
        onColumnResize={(_column, newSize, colIndex) => {
          const sourceCol = toSourceCol(colIndex);
          onColumnResize(
            sourceCol,
            storedColumnWidth(newSize, zoom, colWidths[sourceCol] ?? DEFAULT_COLUMN_WIDTH),
          );
        }}
        onCellContextMenu={(cell, event) => {
          event.preventDefault();
          suppressContextSelection.current = true;
          queueMicrotask(() => {
            suppressContextSelection.current = false;
          });
          onOpenContextMenu(
            cell[0] < 0 ? "row" : "cell",
            toSourceRow(cell[1]),
            cell[0] < 0 ? toSourceCol(0) : toSourceCol(cell[0]),
            event.bounds.x,
            event.bounds.y + event.bounds.height,
          );
        }}
        onHeaderContextMenu={(colIndex, event) => {
          event.preventDefault();
          if (colIndex < 0) return;
          onOpenContextMenu(
            "column",
            toSourceRow(0),
            toSourceCol(colIndex),
            event.bounds.x,
            event.bounds.y + event.bounds.height,
          );
        }}
        onHeaderMenuClick={(colIndex, bounds: Rectangle) => {
          if (suppressHeaderMenuRef.current) {
            suppressHeaderMenuRef.current = false;
            return;
          }
          onHeaderMenuClick?.(toSourceCol(colIndex), bounds);
        }}
        onDelete={() => {
          onClear?.();
          return false;
        }}
        rowMarkers="both"
        rowSelectionMode="auto"
        rowMarkerTheme={rowMarkerTheme}
        highlightRegions={highlightRegions}
        smoothScrollX
        smoothScrollY
        rangeSelect="rect"
        columnSelect="multi"
        rowSelect="multi"
      />
      {gapButtons.map((gap) => (
        <button
          key={`${gap.axis}:${gap.indexes[0]}`}
          className="glideSheet__gap"
          style={{ left: gap.left, top: gap.top }}
          title={t(gap.axis === "row" ? "revealRows" : "revealColumns", {
            ranges: targetRanges(gap.indexes, gap.axis === "column"),
          })}
          aria-label={t(gap.axis === "row" ? "revealRows" : "revealColumns", {
            ranges: targetRanges(gap.indexes, gap.axis === "column"),
          })}
          onClick={() => onReveal?.(gap.axis, gap.indexes)}
        >
          ⋯
        </button>
      ))}
    </div>
  );
}
