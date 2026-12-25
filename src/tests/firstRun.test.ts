import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS,
  ensureFirstRunSettings,
  loadSettings,
  SETTINGS_STORAGE_KEY,
} from "../lib/settings";

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("ensureFirstRunSettings", () => {
  it("starts with the computer's theme and remembers it", () => {
    const settings = ensureFirstRunSettings();
    expect(settings.theme).toBe("system");
    expect(loadSettings().theme).toBe("system");
  });

  it("keeps the theme of someone who already has settings", () => {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ theme: "light" }));
    const settings = ensureFirstRunSettings();
    expect(settings.theme).toBe("light");
  });

  it("does not replace broken settings", () => {
    localStorage.setItem(SETTINGS_STORAGE_KEY, "{not-json");
    const settings = ensureFirstRunSettings();
    expect(settings).toEqual(loadSettings());
    expect(localStorage.getItem(SETTINGS_STORAGE_KEY)).toBe("{not-json");
  });

  it("matches loadSettings when nothing can be saved", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    const settings = ensureFirstRunSettings();
    expect(settings).toEqual(loadSettings());
    expect(settings.theme).toBe(DEFAULT_SETTINGS.theme);
  });
});
