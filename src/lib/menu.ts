export type MenuEntry =
  | {
      kind: "item";
      id: string;
      label: string;
      action: () => void;
      shortcut?: string;
      reason?: string;
      danger?: boolean;
    }
  | { kind: "separator" }
  | { kind: "note"; text: string }
  | { kind: "submenu"; id: string; label: string; items: MenuEntry[]; reason?: string };

export type MenuAnchor = { left: number; top: number; right: number; bottom: number };

export function anchorAt(x: number, y: number): MenuAnchor {
  return { left: x, top: y, right: x, bottom: y };
}

export function tidyEntries(entries: readonly MenuEntry[]): MenuEntry[] {
  const result: MenuEntry[] = [];
  for (const entry of entries) {
    if (entry.kind === "separator") {
      if (result.length === 0 || result[result.length - 1]?.kind === "separator") {
        continue;
      }
    }
    result.push(entry);
  }
  while (result.length > 0 && result[result.length - 1]?.kind === "separator") {
    result.pop();
  }
  return result;
}

export function nextMenuIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) {
    return null;
  }
  switch (key) {
    case "ArrowDown":
      return current < 0 ? 0 : (current + 1) % count;
    case "ArrowUp":
      return current <= 0 ? count - 1 : (current - 1) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export function placeMenu(
  anchor: MenuAnchor,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  side: "below" | "right" = "below",
): { left: number; top: number } {
  const margin = 4;
  let left: number;
  let top: number;
  if (side === "right") {
    left = anchor.right;
    if (left + size.width > viewport.width - margin && anchor.left - size.width >= margin) {
      left = anchor.left - size.width;
    }
    top = anchor.top;
  } else {
    left = anchor.left;
    if (left + size.width > viewport.width - margin) {
      left = anchor.right - size.width;
    }
    top = anchor.bottom;
    if (top + size.height > viewport.height - margin && anchor.top - size.height >= margin) {
      top = anchor.top - size.height;
    }
  }
  const maxLeft = Math.max(margin, viewport.width - size.width - margin);
  const maxTop = Math.max(margin, viewport.height - size.height - margin);
  return {
    left: Math.min(maxLeft, Math.max(margin, left)),
    top: Math.min(maxTop, Math.max(margin, top)),
  };
}

export function ariaShortcut(shortcut: string): string {
  return shortcut.replace(/\bCtrl\b/g, "Control");
}
