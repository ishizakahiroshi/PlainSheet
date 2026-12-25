import type { Rectangle } from "@glideapps/glide-data-grid";
import { gridFontSize } from "./gridTheme";

export type ColumnHeaderPaint = {
  ctx: CanvasRenderingContext2D;
  rect: Rectangle;
  menuBounds: Rectangle;
  letter: string;
  name: string;
  align: "left" | "right";
  filtered: boolean;
  hasMenu: boolean;
  outside: boolean;
  selected: boolean;
  hovered: boolean;
  zoom: number;
  fontFamily: string;
  colors: {
    letter: string;
    name: string;
    selected: string;
    accent: string;
  };
};

export function fitHeaderText(
  text: string,
  maxWidth: number,
  measure: (text: string) => number,
): string {
  if (!text || maxWidth <= 0) {
    return "";
  }
  if (measure(text) <= maxWidth) {
    return text;
  }
  const chars = Array.from(text);
  for (let len = chars.length - 1; len >= 1; len -= 1) {
    const candidate = `${chars.slice(0, len).join("")}…`;
    if (measure(candidate) <= maxWidth) {
      return candidate;
    }
  }
  return "";
}

function drawFilterDot(ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string) {
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawMenuArrow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  color: string,
  alpha: number,
) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx - 4, cy - 2.5);
  ctx.lineTo(cx + 4, cy - 2.5);
  ctx.lineTo(cx, cy + 2.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function paintColumnHeader(paint: ColumnHeaderPaint): void {
  const {
    ctx,
    rect,
    menuBounds,
    letter,
    name,
    align,
    filtered,
    hasMenu,
    outside,
    selected,
    hovered,
    zoom,
    fontFamily,
    colors,
  } = paint;

  ctx.save();
  ctx.textBaseline = "middle";
  if (outside) {
    ctx.globalAlpha *= 0.6;
  }

  const letterColor = selected ? colors.selected : colors.letter;
  const nameColor = selected ? colors.selected : colors.name;
  const accentColor = selected ? colors.selected : colors.accent;
  const showArrow = hasMenu && rect.width > 35;
  const nameSize = gridFontSize(zoom);
  const letterSize = Math.max(8, Math.round(11 * zoom));

  if (name) {
    const letterY = rect.y + Math.round(12 * zoom);
    const nameY = rect.y + Math.round(30 * zoom);

    ctx.font = `400 ${letterSize}px ${fontFamily}`;
    ctx.fillStyle = letterColor;
    if (align === "right") {
      ctx.textAlign = "right";
      const letterRight = rect.x + rect.width - (showArrow ? 24 : 8);
      ctx.fillText(letter, letterRight, letterY);
      if (filtered) {
        const width = ctx.measureText(letter).width;
        drawFilterDot(ctx, letterRight - width - 8, letterY, accentColor);
      }
    } else {
      ctx.textAlign = "left";
      const letterLeft = rect.x + 8;
      ctx.fillText(letter, letterLeft, letterY);
      if (filtered) {
        const width = ctx.measureText(letter).width;
        drawFilterDot(ctx, letterLeft + width + 8, letterY, accentColor);
      }
    }

    ctx.font = `600 ${nameSize}px ${fontFamily}`;
    ctx.fillStyle = nameColor;
    const clipped = fitHeaderText(name, rect.width - 16, (value) => ctx.measureText(value).width);
    if (clipped) {
      if (align === "right") {
        ctx.textAlign = "right";
        ctx.fillText(clipped, rect.x + rect.width - 8, nameY);
      } else {
        ctx.textAlign = "left";
        ctx.fillText(clipped, rect.x + 8, nameY);
      }
    }

    if (showArrow) {
      const arrowCx = menuBounds.x + menuBounds.width / 2;
      const arrowCy = rect.y + Math.max(Math.round(12 * zoom), menuBounds.y - rect.y + 3);
      drawMenuArrow(ctx, arrowCx, arrowCy, letterColor, hovered ? 1 : 0.45);
    }
  } else {
    const centerY = rect.y + rect.height / 2;
    ctx.font = `600 ${nameSize}px ${fontFamily}`;
    ctx.fillStyle = nameColor;
    if (align === "right") {
      ctx.textAlign = "right";
      const letterRight = rect.x + rect.width - 24;
      ctx.fillText(letter, letterRight, centerY);
      if (filtered) {
        const width = ctx.measureText(letter).width;
        drawFilterDot(ctx, letterRight - width - 8, centerY, accentColor);
      }
    } else {
      ctx.textAlign = "left";
      const letterLeft = rect.x + 8;
      ctx.fillText(letter, letterLeft, centerY);
      if (filtered) {
        const width = ctx.measureText(letter).width;
        drawFilterDot(ctx, letterLeft + width + 8, centerY, accentColor);
      }
    }

    if (showArrow) {
      const arrowCx = menuBounds.x + menuBounds.width / 2;
      drawMenuArrow(ctx, arrowCx, centerY, letterColor, hovered ? 1 : 0.45);
    }
  }

  ctx.restore();
}
