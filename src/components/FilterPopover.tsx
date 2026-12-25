import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  allowedValues,
  blankFilter,
  columnValueCounts,
  isBlankValue,
  matchFilterValues,
  shortText,
} from "../lib/filterChoice";
import { columnTitle } from "../lib/headerNames";
import { t } from "../lib/i18n";
import type { SortDirection } from "../lib/sort";
import type { CellValue } from "../types/sheet";

// Checkboxes drawn at once. A column of unique IDs can hold a million values;
// drawing them all froze the window. The search box narrows the list.
export const FILTER_LIST_LIMIT = 500;

const EMPTY_NAMES: readonly string[] = [];

export type FilterPopoverState = {
  col: number;
  x: number;
  y: number;
} | null;

type FilterPopoverProps = {
  state: FilterPopoverState;
  rows: CellValue[][];
  selected: Set<string> | null;
  headerRow?: boolean;
  columnNames?: readonly string[];
  onApply: (col: number, allowed: Set<string> | null) => void;
  onSort?: (col: number, direction: SortDirection) => void;
  onOpenColumnMenu?: (col: number, x: number, y: number) => void;
  onClose: () => void;
};

export function FilterPopover({
  state,
  rows,
  selected,
  headerRow = false,
  columnNames = EMPTY_NAMES,
  onApply,
  onSort,
  onOpenColumnMenu,
  onClose,
}: FilterPopoverProps) {
  const values = useMemo(
    () => (state ? columnValueCounts(rows, state.col, { headerRow }) : []),
    [rows, state, headerRow],
  );
  const hasBlanks = useMemo(() => values.some((entry) => isBlankValue(entry.value)), [values]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [term, setTerm] = useState("");
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [addToCurrent, setAddToCurrent] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const blankLabel = t("filterBlank");
  const matching = useMemo(
    () => matchFilterValues(values, term, blankLabel),
    [values, term, blankLabel],
  );
  const shown = matching.slice(0, FILTER_LIST_LIMIT);

  useLayoutEffect(() => {
    if (!state || !popoverRef.current) {
      return;
    }
    const rect = popoverRef.current.getBoundingClientRect();
    const width = rect.width || 280;
    const height = rect.height || 560;
    setPosition({
      left: Math.max(8, Math.min(state.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(state.y, window.innerHeight - height - 8)),
    });
  }, [state, shown.length]);

  useLayoutEffect(() => {
    if (!state) {
      return;
    }
    const opener = document.activeElement;
    searchRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus();
      }
    };
  }, [state]);

  useEffect(() => {
    if (!state) {
      return;
    }
    setTerm("");
    setExcluded(new Set());
    setAddToCurrent(false);
    if (selected) {
      setChecked(new Set(selected));
    } else {
      setChecked(new Set(columnValueCounts(rows, state.col, { headerRow }).map((v) => v.value)));
    }
  }, [state, selected, rows, headerRow]);

  useEffect(() => {
    if (!state) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".filterPopover, [data-filter-trigger]")) {
        return;
      }
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [state, onClose]);

  if (!state) {
    return null;
  }

  const hasTerm = term.trim() !== "";
  const pickedWhileTyping = hasTerm
    ? matching.filter((entry) => !excluded.has(entry.value))
    : [];
  const applyDisabled = hasTerm && pickedWhileTyping.length === 0;
  const applyLabel = !hasTerm
    ? t("filterApply")
    : pickedWhileTyping.length === 1
      ? t("filterApplyValue", {
          value: shortText(
            pickedWhileTyping[0]!.value === "" ? blankLabel : pickedWhileTyping[0]!.value,
          ),
        })
      : pickedWhileTyping.length >= 2
        ? t("filterApplyCount", { count: pickedWhileTyping.length })
        : t("filterApply");

  // "Select all" works on the values the search shows.
  const allSelected =
    matching.length > 0 &&
    matching.every((entry) => (hasTerm ? !excluded.has(entry.value) : checked.has(entry.value)));

  const commitApply = () => {
    if (applyDisabled) {
      return;
    }
    onApply(
      state.col,
      allowedValues(values, matching, { checked, term, excluded, addToCurrent }, selected),
    );
    onClose();
  };

  return (
    <div
      ref={popoverRef}
      className="filterPopover"
      role="dialog"
      aria-label={t("filter")}
      aria-describedby={titleId}
      style={position}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div id={titleId} className="filterPopover__title">
        {t("filterBy", { column: columnTitle(state.col, columnNames) })}
      </div>
      {onSort ? (
        <div className="filterPopover__sort">
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() => {
              onSort(state.col, "asc");
              onClose();
            }}
          >
            {t("sortAsc")}
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() => {
              onSort(state.col, "desc");
              onClose();
            }}
          >
            {t("sortDesc")}
          </button>
          <p className="filterPopover__note">{t("sortNote")}</p>
        </div>
      ) : null}
      <div className="filterPopover__shortcuts">
        <button
          type="button"
          className="btn btn--outline"
          disabled={!hasBlanks}
          title={!hasBlanks ? t("filterNoBlanks") : undefined}
          onClick={() => {
            onApply(state.col, blankFilter(values, "without"));
            onClose();
          }}
        >
          {t("filterWithoutBlanks")}
        </button>
        <button
          type="button"
          className="btn btn--outline"
          disabled={!hasBlanks}
          title={!hasBlanks ? t("filterNoBlanks") : undefined}
          onClick={() => {
            onApply(state.col, blankFilter(values, "only"));
            onClose();
          }}
        >
          {t("filterBlanksOnly")}
        </button>
      </div>
      <input
        ref={searchRef}
        className="filterPopover__search"
        type="search"
        aria-label={t("filterSearch")}
        placeholder={t("filterSearchHint")}
        value={term}
        onChange={(event) => {
          setTerm(event.target.value);
          setExcluded(new Set());
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            commitApply();
          }
        }}
      />
      {selected && hasTerm ? (
        <label className="checkControl">
          <input
            type="checkbox"
            checked={addToCurrent}
            onChange={(event) => setAddToCurrent(event.target.checked)}
          />
          <span>{t("filterAddToCurrent")}</span>
        </label>
      ) : null}
      <div className="filterPopover__actions">
        <button
          type="button"
          className="btn btn--quiet"
          onClick={() => {
            if (hasTerm) {
              setExcluded((current) => {
                const next = new Set(current);
                for (const entry of matching) {
                  if (allSelected) {
                    next.add(entry.value);
                  } else {
                    next.delete(entry.value);
                  }
                }
                return next;
              });
            } else {
              setChecked((current) => {
                const next = new Set(current);
                for (const entry of matching) {
                  if (allSelected) {
                    next.delete(entry.value);
                  } else {
                    next.add(entry.value);
                  }
                }
                return next;
              });
            }
          }}
        >
          {allSelected ? t("filterNone") : t("selectAllValues")}
        </button>
        {selected ? (
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() => {
              onApply(state.col, null);
              onClose();
            }}
          >
            {t("filterClear")}
          </button>
        ) : null}
      </div>
      <div className="filterPopover__list">
        {shown.map((entry, index) => {
          const label = entry.value === "" ? blankLabel : entry.value;
          const isChecked = hasTerm ? !excluded.has(entry.value) : checked.has(entry.value);
          return (
            // Keyed by position: the values are unique, but a cell may hold
            // any text, including the label used for blanks.
            <label
              key={index}
              className="filterPopover__item"
              title={t("filterValueRows", { count: entry.count })}
            >
              <input
                type="checkbox"
                checked={isChecked}
                onChange={(event) => {
                  if (hasTerm) {
                    setExcluded((current) => {
                      const next = new Set(current);
                      if (event.target.checked) {
                        next.delete(entry.value);
                      } else {
                        next.add(entry.value);
                      }
                      return next;
                    });
                  } else {
                    setChecked((current) => {
                      const next = new Set(current);
                      if (event.target.checked) {
                        next.add(entry.value);
                      } else {
                        next.delete(entry.value);
                      }
                      return next;
                    });
                  }
                }}
              />
              <span title={label}>{label}</span>
              <span className="filterPopover__count" aria-hidden="true">
                {entry.count}
              </span>
            </label>
          );
        })}
        {matching.length > shown.length ? (
          <p className="filterPopover__more">
            {t("filterMore", { count: matching.length - shown.length })}
          </p>
        ) : null}
      </div>
      <div className="filterPopover__footer">
        <button type="button" className="btn btn--quiet" onClick={onClose}>
          {t("filterCancel")}
        </button>
        <button
          type="button"
          className="btn btn--primary"
          disabled={applyDisabled}
          onClick={commitApply}
        >
          {applyLabel}
        </button>
        {onOpenColumnMenu ? (
          <button
            type="button"
            className="btn btn--quiet filterPopover__columnMenu"
            onClick={() => {
              const rect = popoverRef.current?.getBoundingClientRect();
              const x = rect ? rect.left : position.left;
              const y = rect ? rect.top : position.top;
              const col = state.col;
              onClose();
              onOpenColumnMenu(col, x, y);
            }}
          >
            {t("openColumnMenu")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
