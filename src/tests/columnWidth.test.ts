import { describe, expect, it } from "vitest";
import {
  calculateColumnWidths,
  clamp,
  isWideCharacter,
  measureCell,
  shownColumnWidth,
  storedColumnWidth,
} from "../lib/columnWidth";

describe("calculateColumnWidths", () => {
  it("returns one width per existing column", () => {
    expect(calculateColumnWidths([["a", "bb"], ["ccc"]])).toEqual({
      0: 72,
      1: 72,
    });
  });

  it("measures Japanese text wider than ASCII text", () => {
    const widths = calculateColumnWidths([["Name"], ["東京都中央区日本橋"]]);
    expect(widths[0]).toBeGreaterThan(120);
  });

  it("clamps very long cells to 420px", () => {
    const widths = calculateColumnWidths([[`${"a".repeat(200)}`]]);
    expect(widths[0]).toBe(420);
  });

  it("scans at most the first 1000 rows", () => {
    const rows = Array.from({ length: 1001 }, (_, index) => [index === 1000 ? "あ".repeat(100) : "a"]);
    const widths = calculateColumnWidths(rows);
    expect(widths[0]).toBe(72);
  });
});

describe("measureCell", () => {
  it("uses 7.5px for ASCII", () => {
    expect(measureCell("abcd")).toBe(30);
  });

  it("uses 15px for wide characters", () => {
    expect(measureCell("日本")).toBe(30);
  });
});

describe("isWideCharacter", () => {
  it("recognizes ASCII as narrow", () => {
    expect(isWideCharacter("A")).toBe(false);
  });

  it("recognizes kana as wide", () => {
    expect(isWideCharacter("ア")).toBe(true);
  });
});

describe("clamp", () => {
  it("clamps below the minimum", () => {
    expect(clamp(10, 72, 420)).toBe(72);
  });

  it("clamps above the maximum", () => {
    expect(clamp(900, 72, 420)).toBe(420);
  });
});

describe("zoom column width conversion", () => {
  it("shows and stores a width at every zoom step", () => {
    const widths = [48, 100, 101, 102, 333, 720];
    const zooms = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6];
    for (const width of widths) {
      for (const zoom of zooms) {
        expect(storedColumnWidth(shownColumnWidth(width, zoom), zoom, width)).toBe(width);
      }
    }
  });

  it("stores the dragged width at 100%", () => {
    expect(storedColumnWidth(320, 1.6, 100)).toBe(200);
  });
});
