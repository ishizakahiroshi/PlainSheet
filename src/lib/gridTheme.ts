import type { Theme } from "@glideapps/glide-data-grid";

export type ThemeMode = "light" | "dark";

export type GridPalette = {
  paper: string;
  frame: string;
  text: string;
  textMuted: string;
  divider: string;
  line: string;
  edge: string;
  hover: string;
  pressed: string;
  accent: string;
  onAccent: string;
  selection: string;
  headerRow: string;
  zebra: string;
  outside: string;
  hit: string;
  hitCurrent: string;
  onHitCurrent: string;
};

export const GRID_PALETTES: Record<ThemeMode, GridPalette> = {
  light: {
    paper: "#ffffff",
    frame: "#eef2f6",
    text: "#18212f",
    textMuted: "#55606f",
    divider: "#cfd8e3",
    line: "#dfe6ee",
    edge: "#728094",
    hover: "#e2e8ef",
    pressed: "#d3dce6",
    accent: "#1d6ed8",
    onAccent: "#ffffff",
    selection: "#c7ddfb",
    headerRow: "#e6ecf3",
    zebra: "#f8fafc",
    outside: "#f4f6f9",
    hit: "#ffd54d",
    hitCurrent: "#ff9f1a",
    onHitCurrent: "#18212f",
  },
  dark: {
    paper: "#181d23",
    frame: "#222a32",
    text: "#edf2f7",
    textMuted: "#aab5c2",
    divider: "#3b4654",
    line: "#2b343e",
    edge: "#748294",
    hover: "#2d3844",
    pressed: "#3b4654",
    accent: "#66a6ff",
    onAccent: "#0e1420",
    selection: "#214b7d",
    headerRow: "#2d3844",
    zebra: "#1b2128",
    outside: "#12161b",
    hit: "#5c4a12",
    hitCurrent: "#ffd166",
    onHitCurrent: "#0e1420",
  },
};

export const GRID_PALETTE_VARIABLES: Record<keyof GridPalette, string> = {
  paper: "--surface",
  frame: "--bg",
  text: "--text",
  textMuted: "--text-muted",
  divider: "--border",
  line: "--grid-line",
  edge: "--input-border",
  hover: "--hover",
  pressed: "--pressed",
  accent: "--accent",
  onAccent: "--on-accent",
  selection: "--selection",
  headerRow: "--header-row",
  zebra: "--zebra",
  outside: "--outside",
  hit: "--hit",
  hitCurrent: "--hit-current",
  onHitCurrent: "--on-hit-current",
};

export const GRID_FONT_FAMILY =
  '-apple-system, "Segoe UI", "Yu Gothic UI", "Hiragino Sans", "Noto Sans JP", Meiryo, sans-serif';

export function gridFontSize(zoom: number): number {
  return Math.max(9, Math.round(13 * zoom));
}

export function gridMarkerFontSize(zoom: number): number {
  return Math.max(8, Math.round(12 * zoom));
}

export function gridTheme(mode: ThemeMode, zoom: number): Partial<Theme> {
  const palette = GRID_PALETTES[mode];
  const fontSize = gridFontSize(zoom);
  const markerFontSize = gridMarkerFontSize(zoom);
  return {
    accentColor: palette.accent,
    accentFg: palette.onAccent,
    accentLight: palette.selection,
    linkColor: palette.accent,
    textDark: palette.text,
    textMedium: palette.textMuted,
    textLight: palette.textMuted,
    textHeader: palette.text,
    textHeaderSelected: palette.onAccent,
    bgCell: palette.paper,
    bgCellMedium: palette.frame,
    bgHeader: palette.frame,
    bgHeaderHasFocus: palette.pressed,
    bgHeaderHovered: palette.hover,
    borderColor: palette.line,
    horizontalBorderColor: palette.line,
    headerBottomBorderColor: palette.divider,
    fontFamily: GRID_FONT_FAMILY,
    baseFontStyle: `${fontSize}px`,
    headerFontStyle: `600 ${fontSize}px`,
    editorFontSize: `${fontSize}px`,
    markerFontStyle: `${markerFontSize}px`,
  };
}
