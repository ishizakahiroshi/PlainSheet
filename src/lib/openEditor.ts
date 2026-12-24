import { flushSync } from "react-dom";

/**
 * Commits the text of an editor that is still open: the cell content bar, or
 * the grid's cell editor. The sheet does not hold that text yet, so a save
 * would leave it out while saying "Saved", and closing would not ask about it.
 * The change is rendered before this returns.
 */
export function commitOpenEditor(): void {
  const editor = document.activeElement;
  if (!(editor instanceof HTMLTextAreaElement)) {
    return;
  }
  if (editor.classList.contains("formulaBar__input")) {
    // The bar commits when it loses the focus. Give it back: the user is
    // still typing there.
    flushSync(() => editor.blur());
    editor.focus();
  } else if (editor.closest("#portal")) {
    // The grid has no call for this. Its editor, drawn in #portal, commits
    // when the pointer goes down anywhere else.
    flushSync(() => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
  }
}
