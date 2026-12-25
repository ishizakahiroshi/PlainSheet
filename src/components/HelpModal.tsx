import { ModalDialog } from "./ModalDialog";
import { t } from "../lib/i18n";

type HelpModalProps = {
  open: boolean;
  onClose: () => void;
};

type TranslatedKeys = "keysNavigate" | "keysEditCell" | "keysJump";

const shortcuts = [
  ["Ctrl+O", "shortcutOpen"],
  ["Ctrl+S", "shortcutSave"],
  ["Ctrl+Shift+S", "shortcutSaveAs"],
  ["Ctrl+F", "shortcutSearch"],
  ["Ctrl+H", "shortcutReplace"],
  ["Ctrl+A", "shortcutSelectAll"],
  ["Ctrl+C / Ctrl+X / Ctrl+V", "shortcutCopyPaste"],
  ["keysNavigate", "shortcutNavigate"],
  ["keysEditCell", "shortcutEditCell"],
  ["Delete", "shortcutClearCell"],
  ["Ctrl+Z / Ctrl+Y", "shortcutUndoRedo"],
  ["keysJump", "shortcutJump"],
  ["Ctrl+= / Ctrl+- / Ctrl+0", "shortcutZoom"],
] as const;

export function HelpModal({ open, onClose }: HelpModalProps) {
  if (!open) {
    return null;
  }

  return (
    <ModalDialog title={t("helpTitle")} wide onClose={onClose}>
      <table className="shortcutTable">
        <tbody>
          {shortcuts.map(([key, label]) => (
            <tr key={key}>
              {/* Key names with words in them are translated. */}
              <th>{key.startsWith("keys") ? t(key as TranslatedKeys) : key}</th>
              <td>{t(label)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="modal__actions">
        <button className="btn btn--outline btn--large" type="button" aria-label={t("close")} onClick={onClose}>
          {t("close")}
        </button>
      </div>
    </ModalDialog>
  );
}
