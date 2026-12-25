import { describe, expect, it, vi } from "vitest";
import { drawActiveCellFrame } from "../lib/gridDraw";

function fakeContext() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    setLineDash: vi.fn(),
    strokeRect: vi.fn(),
    lineWidth: 0,
    strokeStyle: "",
  };
}

describe("drawActiveCellFrame", () => {
  it("draws one line inside the grid's own frame", () => {
    const ctx = fakeContext();
    drawActiveCellFrame(
      ctx as unknown as CanvasRenderingContext2D,
      { x: 100, y: 50, width: 120, height: 28 },
      "#1d6ed8",
    );
    expect(ctx.save).toHaveBeenCalledTimes(1);
    expect(ctx.setLineDash).toHaveBeenCalledWith([]);
    expect(ctx.lineWidth).toBe(1);
    expect(ctx.strokeStyle).toBe("#1d6ed8");
    expect(ctx.strokeRect).toHaveBeenCalledTimes(1);
    expect(ctx.strokeRect).toHaveBeenCalledWith(101.5, 51.5, 118, 26);
    expect(ctx.restore).toHaveBeenCalledTimes(1);
  });

  it("skips a cell too small for a frame", () => {
    const ctx = fakeContext();
    drawActiveCellFrame(
      ctx as unknown as CanvasRenderingContext2D,
      { x: 10, y: 20, width: 4, height: 28 },
      "#1d6ed8",
    );
    expect(ctx.strokeRect).not.toHaveBeenCalled();
  });
});
