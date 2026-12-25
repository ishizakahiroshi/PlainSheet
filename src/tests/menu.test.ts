import { describe, expect, it, vi } from "vitest";
import {
  anchorAt,
  ariaShortcut,
  nextMenuIndex,
  placeMenu,
  tidyEntries,
  type MenuEntry,
} from "../lib/menu";

describe("menu helpers", () => {
  it("moves around the list and wraps", () => {
    expect(nextMenuIndex("ArrowDown", 2, 3)).toBe(0);
    expect(nextMenuIndex("ArrowUp", 0, 3)).toBe(2);
    expect(nextMenuIndex("ArrowDown", -1, 3)).toBe(0);
    expect(nextMenuIndex("Home", 2, 3)).toBe(0);
    expect(nextMenuIndex("End", 0, 3)).toBe(2);
    expect(nextMenuIndex("a", 0, 3)).toBeNull();
    expect(nextMenuIndex("ArrowDown", 0, 0)).toBeNull();
  });

  it("keeps a menu on the screen", () => {
    const viewport = { width: 800, height: 600 };
    const size = { width: 200, height: 300 };

    expect(placeMenu({ left: 700, top: 10, right: 728, bottom: 38 }, size, viewport)).toEqual({
      left: 528,
      top: 38,
    });
    expect(placeMenu({ left: 10, top: 560, right: 38, bottom: 588 }, size, viewport)).toEqual({
      left: 10,
      top: 260,
    });
    expect(placeMenu(anchorAt(900, 900), size, viewport)).toEqual({
      left: 596,
      top: 296,
    });
  });

  it("drops separators at the ends and in a row", () => {
    const noop = vi.fn();
    const itemA: MenuEntry = { kind: "item", id: "a", label: "A", action: noop };
    const itemB: MenuEntry = { kind: "item", id: "b", label: "B", action: noop };
    const sep: MenuEntry = { kind: "separator" };

    expect(tidyEntries([sep, itemA, sep, sep, itemB, sep])).toEqual([itemA, sep, itemB]);
  });

  it("spells the shortcut for screen readers", () => {
    expect(ariaShortcut("Ctrl+Shift+S")).toBe("Control+Shift+S");
  });
});
