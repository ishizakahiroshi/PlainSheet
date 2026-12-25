import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GRID_FONT_FAMILY,
  GRID_PALETTE_VARIABLES,
  GRID_PALETTES,
  gridTheme,
  type GridPalette,
} from "../lib/gridTheme";

const variablesCss = readFileSync(join(process.cwd(), "src/styles/variables.css"), "utf8");

function parseBlockVariables(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
  if (!match) {
    throw new Error(`Missing CSS block for ${selector}`);
  }
  const values: Record<string, string> = {};
  for (const line of match[1]!.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    values[line[1]!] = line[2]!.trim();
  }
  return values;
}

describe("gridTheme matches variables.css", () => {
  it("light palette matches variables.css", () => {
    const vars = parseBlockVariables(variablesCss, ":root");
    for (const [key, variable] of Object.entries(GRID_PALETTE_VARIABLES) as [
      keyof GridPalette,
      string,
    ][]) {
      expect(GRID_PALETTES.light[key], `${key} (${variable})`).toBe(vars[variable]);
    }
  });

  it("dark palette matches variables.css", () => {
    const vars = parseBlockVariables(variablesCss, ':root[data-theme="dark"]');
    for (const [key, variable] of Object.entries(GRID_PALETTE_VARIABLES) as [
      keyof GridPalette,
      string,
    ][]) {
      expect(GRID_PALETTES.dark[key], `${key} (${variable})`).toBe(vars[variable]);
    }
  });

  it("the grid and the page use one font stack", () => {
    const vars = parseBlockVariables(variablesCss, ":root");
    expect(GRID_FONT_FAMILY).toBe(vars["--font-sans"]);
  });

  it("scales the fonts with the zoom", () => {
    const normal = gridTheme("light", 1);
    expect(normal.baseFontStyle).toBe("13px");
    expect(normal.markerFontStyle).toBe("12px");

    const zoomedIn = gridTheme("light", 1.6);
    expect(zoomedIn.baseFontStyle).toBe("21px");
    expect(zoomedIn.markerFontStyle).toBe("19px");

    const zoomedOut = gridTheme("light", 0.7);
    expect(zoomedOut.baseFontStyle).toBe("9px");
    expect(zoomedOut.markerFontStyle).toBe("8px");
  });
});
