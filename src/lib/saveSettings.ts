import type { SheetMeta } from "../types/sheet";

// The save settings a user can change on a sheet. Changing one marks the sheet
// unsaved (settingsChanged) until a save writes it.
export const SAVE_SETTING_KEYS = [
  "encoding",
  "newline",
  "csvFormulaGuard",
  "omitEmptyCells",
] as const;

export type SaveSettingKey = (typeof SAVE_SETTING_KEYS)[number];
export type SaveSettings = Pick<SheetMeta, SaveSettingKey>;

export function saveSettingsOf(meta: SheetMeta): SaveSettings {
  return {
    encoding: meta.encoding,
    newline: meta.newline,
    csvFormulaGuard: meta.csvFormulaGuard,
    omitEmptyCells: meta.omitEmptyCells,
  };
}

// The settings that differ from the ones a save started with, at their
// current values. The write carried the values it started with, so these are
// not in the file yet.
export function settingsChangedSince(
  started: SaveSettings,
  live: SheetMeta,
): Partial<SaveSettings> {
  const changed: Partial<SaveSettings> = {};
  for (const key of SAVE_SETTING_KEYS) {
    if (live[key] !== started[key]) {
      keep(changed, key, live[key]);
    }
  }
  return changed;
}

function keep<K extends SaveSettingKey>(
  target: Partial<SaveSettings>,
  key: K,
  value: SaveSettings[K],
): void {
  target[key] = value;
}
