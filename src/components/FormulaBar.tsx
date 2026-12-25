import { useEffect, useRef, useState } from "react";
import { t } from "../lib/i18n";
import { parseCellRef } from "../lib/cellref";

type FormulaBarProps = {
  row: number;
  col: number;
  reference: string;
  columnLabel?: string;
  value: string;
  resetKey?: string;
  onCommit: (row: number, col: number, value: string, reselect: boolean) => void;
  onJump?: (ref: ReturnType<typeof parseCellRef>) => void;
  // Enter or Escape ended the typing: the keyboard goes back to the grid.
  onDone?: () => void;
};

export function FormulaBar({
  row,
  col,
  reference,
  columnLabel,
  value,
  resetKey,
  onCommit,
  onJump,
  onDone,
}: FormulaBarProps) {
  const [draft, setDraft] = useState(value);
  const [refDraft, setRefDraft] = useState(reference);
  const [refInvalid, setRefInvalid] = useState(false);
  const target = useRef({ row, col });
  const focused = useRef(false);
  const refFocused = useRef(false);
  const skipBlurCommit = useRef(false);
  const prevResetKey = useRef(resetKey);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (prevResetKey.current !== resetKey) {
      prevResetKey.current = resetKey;
      // Another sheet is shown now. The caret can still be in the bar, and no
      // focus event follows then: what is typed next belongs to the cell that
      // is selected in this sheet. A window in the background gets that event
      // when it comes back.
      const typing = document.hasFocus() && document.activeElement === inputRef.current;
      focused.current = typing;
      refFocused.current = false;
      skipBlurCommit.current = !typing;
      target.current = { row, col };
      setDraft(value);
      setRefDraft(reference);
      setRefInvalid(false);
    }
  }, [resetKey, value, reference, row, col]);

  useEffect(() => {
    if (!focused.current) {
      setDraft(value);
    }
  }, [value, reference]);

  useEffect(() => {
    if (!refFocused.current) {
      setRefDraft(reference);
      setRefInvalid(false);
    }
  }, [reference]);

  return (
    <section className="formulaBar" aria-label={t("formulaInput")}>
      <label className="formulaBar__place">
        <input
          className={`formulaBar__reference${refInvalid ? " formulaBar__reference--invalid" : ""}`}
          aria-label={t("nameBox")}
          value={refDraft}
          onFocus={() => {
            refFocused.current = true;
            setRefInvalid(false);
          }}
          onChange={(event) => {
            setRefDraft(event.target.value);
            setRefInvalid(false);
          }}
          onBlur={() => {
            refFocused.current = false;
            setRefDraft(reference);
            setRefInvalid(false);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter") {
              event.preventDefault();
              const parsed = parseCellRef(refDraft);
              if (!parsed) {
                setRefInvalid(true);
                return;
              }
              setRefInvalid(false);
              onJump?.(parsed);
              event.currentTarget.blur();
              onDone?.();
            }
            if (event.key === "Escape") {
              setRefDraft(reference);
              setRefInvalid(false);
              event.currentTarget.blur();
              onDone?.();
            }
          }}
        />
        {columnLabel ? (
          <span className="formulaBar__columnName" aria-hidden="true" title={columnLabel}>
            {columnLabel}
          </span>
        ) : null}
      </label>
      {/* A textarea, not an input: an input strips line breaks, so editing a
          multi-line cell here used to join its lines. Enter commits;
          Shift+Enter or Alt+Enter adds a line break. */}
      <textarea
        ref={inputRef}
        className="formulaBar__input"
        aria-label={t("formulaInput")}
        rows={Math.min(4, draft.split("\n").length)}
        value={draft}
        onFocus={() => {
          focused.current = true;
          skipBlurCommit.current = false;
          target.current = { row, col };
        }}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          focused.current = false;
          // The selection moved while the bar had focus (a click on the grid
          // does not blur it at once). The draft belongs to the cell it was
          // focused on; show the selected cell's value again, so a later
          // focus does not write the old text into the new cell.
          const moved = row !== target.current.row || col !== target.current.col;
          if (skipBlurCommit.current) {
            skipBlurCommit.current = false;
          } else {
            onCommit(target.current.row, target.current.col, draft, false);
          }
          if (moved) {
            setDraft(value);
          }
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Enter") {
            if (event.shiftKey || event.altKey) {
              if (event.altKey) {
                // Alt+Enter does not insert a line break by itself.
                event.preventDefault();
                const area = event.currentTarget;
                const start = area.selectionStart;
                const next = `${draft.slice(0, start)}\n${draft.slice(area.selectionEnd)}`;
                setDraft(next);
                requestAnimationFrame(() => area.setSelectionRange(start + 1, start + 1));
              }
              return;
            }
            event.preventDefault();
            skipBlurCommit.current = true;
            onCommit(target.current.row, target.current.col, draft, true);
            event.currentTarget.blur();
            onDone?.();
          }
          if (event.key === "Escape") {
            skipBlurCommit.current = true;
            setDraft(value);
            event.currentTarget.blur();
            onDone?.();
          }
        }}
      />
    </section>
  );
}
