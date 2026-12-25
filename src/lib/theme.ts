import type { ThemeSetting } from "./settings";

export type ResolvedTheme = "light" | "dark";

export function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function resolveTheme(setting: ThemeSetting, systemIsDark: boolean): ResolvedTheme {
  if (setting === "system") {
    return systemIsDark ? "dark" : "light";
  }
  return setting;
}

export function applyTheme(theme: ResolvedTheme): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
}
