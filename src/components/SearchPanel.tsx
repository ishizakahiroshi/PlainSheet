import { ChevronDown, ChevronUp, Replace, ReplaceAll, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { t } from "../lib/i18n";

export type SearchOptions = {
  regex: boolean;
  caseSensitive: boolean;
};

type SearchPanelProps = {
  open: boolean;
  query: string;
  replacement: string;
  options: SearchOptions;
  current: number;
  total: number;
  onQueryChange: (value: string) => void;
  onReplacementChange: (value: string) => void;
  onOptionsChange: (options: SearchOptions) => void;
  onNext: () => void;
  onPrevious: () => void;
  onReplace: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
};

export function SearchPanel({
  open,
  query,
  replacement,
  options,
  current,
  total,
  onQueryChange,
  onReplacementChange,
  onOptionsChange,
  onNext,
  onPrevious,
  onReplace,
  onReplaceAll,
  onClose,
}: SearchPanelProps) {
  const findInputRef = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const [draft, setDraft] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      composing.current = false;
      setDraft(null);
      // Ctrl+F / Ctrl+H should land keystrokes in the find box, not the grid.
      findInputRef.current?.focus();
      findInputRef.current?.select();
    }
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <aside className="searchPanel" aria-label={t("search")}>
      <input
        ref={findInputRef}
        aria-label={t("findPlaceholder")}
        value={draft ?? query}
        placeholder={t("findPlaceholder")}
        onCompositionStart={(event) => {
          composing.current = true;
          setDraft(event.currentTarget.value);
        }}
        onChange={(event) => {
          if (composing.current) {
            setDraft(event.target.value);
          } else {
            onQueryChange(event.target.value);
          }
        }}
        onCompositionEnd={(event) => {
          composing.current = false;
          setDraft(null);
          onQueryChange(event.currentTarget.value);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Enter" && event.shiftKey) {
            onPrevious();
          } else if (event.key === "Enter") {
            onNext();
          } else if (event.key === "Escape") {
            onClose();
          }
        }}
      />
      <input
        aria-label={t("replacePlaceholder")}
        value={replacement}
        placeholder={t("replacePlaceholder")}
        onChange={(event) => onReplacementChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Enter" && event.shiftKey) {
            event.preventDefault();
            onPrevious();
          } else if (event.key === "Enter") {
            event.preventDefault();
            onReplace();
          } else if (event.key === "Escape") {
            onClose();
          }
        }}
      />
      <label className="checkControl">
        <input
          aria-label={t("regex")}
          type="checkbox"
          checked={options.regex}
          onChange={(event) => onOptionsChange({ ...options, regex: event.target.checked })}
        />
        <span>{t("regex")}</span>
      </label>
      <label className="checkControl">
        <input
          aria-label={t("caseSensitive")}
          type="checkbox"
          checked={options.caseSensitive}
          onChange={(event) => onOptionsChange({ ...options, caseSensitive: event.target.checked })}
        />
        <span>{t("caseSensitive")}</span>
      </label>
      <div className="searchPanel__count">
        {query === ""
          ? ""
          : total === 0
            ? t("noMatches")
            : t("matchCount", { current: current + 1, total })}
      </div>
      <button
        type="button"
        className="btn btn--quiet btn--icon"
        aria-label={t("previous")}
        title={t("previous")}
        onClick={onPrevious}
      >
        <ChevronUp size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="btn btn--quiet btn--icon"
        aria-label={t("next")}
        title={t("next")}
        onClick={onNext}
      >
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <button type="button" className="btn btn--outline" aria-label={t("replace")} onClick={onReplace}>
        <Replace size={15} aria-hidden="true" />
        <span>{t("replace")}</span>
      </button>
      <button type="button" className="btn btn--outline" aria-label={t("replaceAll")} onClick={onReplaceAll}>
        <ReplaceAll size={15} aria-hidden="true" />
        <span>{t("replaceAll")}</span>
      </button>
      <button
        type="button"
        className="btn btn--quiet btn--icon"
        aria-label={t("close")}
        title={t("close")}
        onClick={onClose}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </aside>
  );
}
