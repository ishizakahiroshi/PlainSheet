import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { t } from "../lib/i18n";
import { uniqueColumnValues } from "../hooks/useFilter";
import type { CellValue } from "../types/sheet";

// Checkboxes drawn at once. A column of unique IDs can hold a million values;
// drawing them all froze the window. The search box narrows the list.
export const FILTER_LIST_LIMIT = 500;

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
  onApply: (col: number, allowed: Set<string> | null) => void;
  onClose: () => void;
};

export function FilterPopover({
  state,
  rows,
  selected,
  headerRow = false,
  onApply,
  onClose,
}: FilterPopoverProps) {
  const values = useMemo(
    () => (state ? uniqueColumnValues(rows, state.col, { headerRow }) : []),
    [rows, state, headerRow],
  );
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [term, setTerm] = useState("");
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const matching = useMemo(() => {
    const needle = term.trim().toLowerCase();
    return needle === "" ? values : values.filter((value) => value.toLowerCase().includes(needle));
  }, [values, term]);
  const shown = matching.slice(0, FILTER_LIST_LIMIT);

  useLayoutEffect(() => {
    if (!state || !popoverRef.current) {
      return;
    }
    const rect = popoverRef.current.getBoundingClientRect();
    const width = rect.width || 224;
    const height = rect.height || 284;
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
    if (selected) {
      setChecked(new Set(selected));
    } else {
      setChecked(new Set(uniqueColumnValues(rows, state.col, { headerRow })));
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

  // "Select all" works on the values the search shows.
  const allSelected = matching.length > 0 && matching.every((value) => checked.has(value));

  return (
    <div
      ref={popoverRef}
      className="filterPopover"
      role="dialog"
      aria-label={t("filter")}
      style={position}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="filterPopover__actions">
        <button
          type="button"
          className="btn btn--outline"
          onClick={() =>
            setChecked((current) => {
              const next = new Set(current);
              for (const value of matching) {
                if (allSelected) {
                  next.delete(value);
                } else {
                  next.add(value);
                }
              }
              return next;
            })
          }
        >
          {allSelected ? t("filterNone") : t("selectAllValues")}
        </button>
        <button
          type="button"
          className="btn btn--outline"
          onClick={() => {
            onApply(state.col, null);
            onClose();
          }}
        >
          {t("filterClear")}
        </button>
      </div>
      <input
        ref={searchRef}
        className="filterPopover__search"
        type="search"
        aria-label={t("filterSearch")}
        placeholder={t("filterSearch")}
        value={term}
        onChange={(event) => setTerm(event.target.value)}
      />
      <div className="filterPopover__list">
        {shown.map((value, index) => {
          const label = value === "" ? t("filterBlank") : value;
          return (
            // Keyed by position: the values are unique, but a cell may hold
            // any text, including the label used for blanks.
            <label key={index} className="filterPopover__item">
              <input
                type="checkbox"
                checked={checked.has(value)}
                onChange={(event) => {
                  setChecked((current) => {
                    const next = new Set(current);
                    if (event.target.checked) {
                      next.add(value);
                    } else {
                      next.delete(value);
                    }
                    return next;
                  });
                }}
              />
              <span title={label}>{label}</span>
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
          {t("cancel")}
        </button>
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => {
            // Not a count: `checked` can hold values that are no longer in the column.
            if (values.every((value) => checked.has(value))) {
              onApply(state.col, null);
            } else {
              onApply(state.col, checked);
            }
            onClose();
          }}
        >
          {t("filterApply")}
        </button>
      </div>
    </div>
  );
}
