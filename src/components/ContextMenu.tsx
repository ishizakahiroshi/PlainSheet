import { useLayoutEffect } from "react";
import { anchorAt, type MenuEntry } from "../lib/menu";
import type { SelectionTarget, TargetKind } from "../lib/selectionTarget";
import { MenuList, type MenuCloseReason } from "./MenuList";

export type ContextMenuKind = TargetKind;
export type ContextMenuState = {
  kind: ContextMenuKind;
  row: number;
  col: number;
  x: number;
  y: number;
  target: SelectionTarget;
  documentId: string;
  revision: number;
  origin: HTMLElement | null;
} | null;

type ContextMenuProps = {
  state: ContextMenuState;
  label: string;
  entries: readonly MenuEntry[];
  onClose: (reason: MenuCloseReason) => void;
};

export function ContextMenu({ state, label, entries, onClose }: ContextMenuProps) {
  useLayoutEffect(() => {
    if (!state) return;
    const origin = state.origin;
    return () => {
      if (origin?.isConnected) {
        origin.focus();
      }
    };
  }, [state]);

  if (!state) return null;

  return (
    <MenuList
      key={`${state.x}:${state.y}:${state.row}:${state.col}`}
      entries={entries}
      label={label}
      anchor={anchorAt(state.x, state.y)}
      onClose={onClose}
    />
  );
}
