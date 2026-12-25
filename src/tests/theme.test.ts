import { afterEach, describe, expect, it } from "vitest";
import { applyTheme, resolveTheme, systemPrefersDark } from "../lib/theme";

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: originalMatchMedia,
  });
  delete document.documentElement.dataset.theme;
});

describe("theme helpers", () => {
  it("follows the computer only for the system setting", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("treats a missing matchMedia as light", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: undefined,
    });
    expect(systemPrefersDark()).toBe(false);
  });

  it("writes the theme on the page root", () => {
    applyTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
