import { useId } from "react";
import { ModalDialog } from "./ModalDialog";
import { encodingLabel } from "../lib/formatLabels";
import { t } from "../lib/i18n";
import type { Encoding } from "../types/sheet";

type EncodingChoiceDialogProps = {
  name: string;
  current: Encoding;
  next: Encoding;
  hasEdits: boolean;
  saveBlockedReason?: string;
  onReload: () => void;
  onUseForSaving: () => void;
  onClose: () => void;
};

export function EncodingChoiceDialog({
  name,
  current,
  next,
  hasEdits,
  saveBlockedReason,
  onReload,
  onUseForSaving,
  onClose,
}: EncodingChoiceDialogProps) {
  const reloadHelpId = useId();
  const saveHelpId = useId();
  const nextLabel = encodingLabel(next);
  const reloadLabel = t("encodingReload", { encoding: nextLabel });
  const reloadHelp = hasEdits
    ? `${t("encodingReloadHelp")} ${t("encodingReloadAsksNext")}`
    : t("encodingReloadHelp");
  const saveLabel = t("encodingUseForSaving", { encoding: nextLabel });
  const saveHelp = saveBlockedReason ?? t("encodingUseForSavingHelp", { encoding: nextLabel });

  return (
    <ModalDialog
      title={t("encodingChoiceTitle", { encoding: nextLabel })}
      description={t("encodingChoiceDescription", {
        name,
        encoding: encodingLabel(current),
      })}
      onClose={onClose}
    >
      <div className="choiceList">
        <button
          type="button"
          className="choiceList__item"
          aria-label={reloadLabel}
          aria-describedby={reloadHelpId}
          onClick={onReload}
        >
          <strong>{reloadLabel}</strong>
          <span id={reloadHelpId}>{reloadHelp}</span>
        </button>
        <button
          type="button"
          className="choiceList__item"
          aria-label={saveLabel}
          aria-describedby={saveHelpId}
          disabled={saveBlockedReason !== undefined}
          onClick={onUseForSaving}
        >
          <strong>{saveLabel}</strong>
          <span id={saveHelpId}>{saveHelp}</span>
        </button>
      </div>
      <div className="modal__actions">
        <button type="button" className="btn btn--quiet btn--large" onClick={onClose}>
          {t("cancel")}
        </button>
      </div>
    </ModalDialog>
  );
}
