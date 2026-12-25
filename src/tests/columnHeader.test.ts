import { describe, expect, it, vi } from "vitest";
import { fitHeaderText, paintColumnHeader } from "../lib/columnHeader";

function fakeHeaderContext() {
  const pathPoints: { x: number; y: number }[] = [];
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn((x: number, y: number) => {
      pathPoints.push({ x, y });
    }),
    lineTo: vi.fn((x: number, y: number) => {
      pathPoints.push({ x, y });
    }),
    closePath: vi.fn(),
    fill: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    font: "",
    fillStyle: "",
    textAlign: "left",
    textBaseline: "middle",
    globalAlpha: 1,
  };
  return { ctx, pathPoints };
}

describe("column header painting", () => {
  it("fitHeaderText cuts with an ellipsis", () => {
    expect(fitHeaderText("とても長い見出し", 40, (text) => text.length * 10)).toBe("とても…");
  });

  it("paints two lines and the arrow", () => {
    const { ctx, pathPoints } = fakeHeaderContext();
    paintColumnHeader({
      ctx: ctx as unknown as CanvasRenderingContext2D,
      rect: { x: 0, y: 0, width: 120, height: 44 },
      menuBounds: { x: 90, y: 7, width: 30, height: 30 },
      letter: "C",
      name: "数量",
      align: "left",
      filtered: false,
      hasMenu: true,
      outside: false,
      selected: false,
      hovered: false,
      zoom: 1,
      fontFamily: "sans-serif",
      colors: {
        letter: "#55606f",
        name: "#18212f",
        selected: "#ffffff",
        accent: "#1d6ed8",
      },
    });

    expect(ctx.fillText).toHaveBeenCalledTimes(2);
    expect(ctx.fillText).toHaveBeenNthCalledWith(1, "C", 8, 12);
    expect(ctx.fillText).toHaveBeenNthCalledWith(2, "数量", 8, 30);
    expect(pathPoints).toHaveLength(3);
  });

  it("keeps the arrow where it can be pressed", () => {
    const { ctx, pathPoints } = fakeHeaderContext();
    paintColumnHeader({
      ctx: ctx as unknown as CanvasRenderingContext2D,
      rect: { x: 0, y: 0, width: 120, height: 70 },
      menuBounds: { x: 90, y: 20, width: 30, height: 30 },
      letter: "C",
      name: "数量",
      align: "left",
      filtered: false,
      hasMenu: true,
      outside: false,
      selected: false,
      hovered: true,
      zoom: 1.6,
      fontFamily: "sans-serif",
      colors: {
        letter: "#55606f",
        name: "#18212f",
        selected: "#ffffff",
        accent: "#1d6ed8",
      },
    });

    expect(pathPoints).toHaveLength(3);
    for (const point of pathPoints) {
      expect(point.y).toBeGreaterThanOrEqual(20);
      expect(point.y).toBeLessThanOrEqual(50);
    }
  });
});
