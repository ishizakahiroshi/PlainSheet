import { ChevronRight } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import {
  ariaShortcut,
  nextMenuIndex,
  placeMenu,
  tidyEntries,
  type MenuAnchor,
  type MenuEntry,
} from "../lib/menu";

export type MenuCloseReason = "select" | "escape" | "tab" | "outside";

type MenuListProps = {
  id?: string;
  entries: readonly MenuEntry[];
  label: string;
  anchor: MenuAnchor;
  side?: "below" | "right";
  triggerRef?: RefObject<HTMLElement | null>;
  focusFirst?: boolean;
  focusRequest?: number;
  onClose: (reason: MenuCloseReason) => void;
};

type OpenSubmenu = {
  id: string;
  anchor: MenuAnchor;
  focusFirst: boolean;
  focusRequest: number;
};

function rectToAnchor(rect: DOMRect): MenuAnchor {
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
}

export function MenuList({
  id,
  entries,
  label,
  anchor,
  side = "below",
  triggerRef,
  focusFirst = true,
  focusRequest = 0,
  onClose,
}: MenuListProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef(new Map<string, HTMLButtonElement>());
  const activeSubButtonRef = useRef<HTMLButtonElement | null>(null);
  const focusedOnceRef = useRef(false);
  const handledFocusRequestRef = useRef(focusRequest);
  const noteId = useId();
  const [position, setPosition] = useState<{ left: number; top: number }>({
    left: anchor.left,
    top: anchor.bottom,
  });
  const [openSub, setOpenSub] = useState<OpenSubmenu | null>(null);
  const openSubRef = useRef<OpenSubmenu | null>(null);
  openSubRef.current = openSub;

  const dismissSubmenu = useCallback(() => {
    const current = openSubRef.current;
    if (!current) return;
    const active = document.activeElement;
    const insideSub =
      active instanceof HTMLElement &&
      Boolean(menuRef.current?.contains(active)) &&
      active.closest(".menu") !== menuRef.current;
    setOpenSub(null);
    if (insideSub) {
      buttonRefs.current.get(current.id)?.focus();
    }
  }, []);

  const cleaned = useMemo(() => tidyEntries(entries), [entries]);
  const firstNoteIndex = cleaned.findIndex((entry) => entry.kind === "note");

  const focusFirstEnabled = useCallback(() => {
    for (const entry of cleaned) {
      if ((entry.kind === "item" || entry.kind === "submenu") && !entry.reason) {
        const button = buttonRefs.current.get(entry.id);
        if (button) {
          button.focus();
          return;
        }
      }
    }
    menuRef.current?.focus();
  }, [cleaned]);

  const anchorLeft = anchor.left;
  const anchorTop = anchor.top;
  const anchorRight = anchor.right;
  const anchorBottom = anchor.bottom;

  useLayoutEffect(() => {
    const updatePosition = () => {
      const el = menuRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setPosition(
        placeMenu(
          { left: anchorLeft, top: anchorTop, right: anchorRight, bottom: anchorBottom },
          { width: rect.width || 200, height: rect.height || 120 },
          { width: window.innerWidth, height: window.innerHeight },
          side,
        ),
      );
    };
    updatePosition();
    const handleResize = () => {
      dismissSubmenu();
      updatePosition();
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [anchorLeft, anchorTop, anchorRight, anchorBottom, side, dismissSubmenu]);

  useLayoutEffect(() => {
    if (!focusFirst || focusedOnceRef.current) {
      return;
    }
    focusedOnceRef.current = true;
    focusFirstEnabled();
  }, [focusFirst, focusFirstEnabled]);

  useLayoutEffect(() => {
    if (focusRequest !== handledFocusRequestRef.current) {
      handledFocusRequestRef.current = focusRequest;
      focusFirstEnabled();
    }
  }, [focusRequest, focusFirstEnabled]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target)) return;
      if (triggerRef?.current?.contains(target)) return;
      onClose("outside");
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [onClose, triggerRef]);

  const openOrFocusSubmenu = (entryId: string, shouldFocus: boolean) => {
    const button = buttonRefs.current.get(entryId);
    if (!button) return;
    activeSubButtonRef.current = button;
    const subAnchor = rectToAnchor(button.getBoundingClientRect());
    setOpenSub((current) => {
      if (current && current.id === entryId) {
        return shouldFocus
          ? { ...current, anchor: subAnchor, focusFirst: true, focusRequest: current.focusRequest + 1 }
          : current;
      }
      return { id: entryId, anchor: subAnchor, focusFirst: shouldFocus, focusRequest: 0 };
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      return;
    }
    event.stopPropagation();

    if (event.key === "Escape") {
      event.preventDefault();
      onClose("escape");
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      onClose("tab");
      return;
    }
    if (event.key === "ArrowLeft" && side === "right") {
      event.preventDefault();
      onClose("escape");
      return;
    }

    const enabledEntries = cleaned.filter(
      (entry): entry is Extract<MenuEntry, { kind: "item" | "submenu" }> =>
        (entry.kind === "item" || entry.kind === "submenu") && !entry.reason,
    );
    const enabledButtons = enabledEntries
      .map((entry) => buttonRefs.current.get(entry.id))
      .filter((button): button is HTMLButtonElement => button !== undefined);
    const currentIndex = enabledButtons.indexOf(document.activeElement as HTMLButtonElement);

    const nextIndex = nextMenuIndex(event.key, currentIndex, enabledButtons.length);
    if (nextIndex !== null) {
      event.preventDefault();
      enabledButtons[nextIndex]?.focus();
      return;
    }

    const focusedEntry = currentIndex >= 0 ? enabledEntries[currentIndex] : undefined;
    if (event.key === "ArrowRight" && focusedEntry?.kind === "submenu") {
      event.preventDefault();
      openOrFocusSubmenu(focusedEntry.id, true);
      return;
    }

    if (event.key === "Enter" && focusedEntry) {
      event.preventDefault();
      if (focusedEntry.kind === "submenu") {
        openOrFocusSubmenu(focusedEntry.id, true);
      } else {
        onClose("select");
        focusedEntry.action();
      }
    }
  };

  const handleSubClose = useCallback(
    (subId: string, reason: MenuCloseReason) => {
      setOpenSub(null);
      if (reason === "select") {
        onClose("select");
      } else if (reason === "tab") {
        onClose("tab");
      } else if (reason === "escape") {
        buttonRefs.current.get(subId)?.focus();
      }
    },
    [onClose],
  );

  return (
    <div
      id={id}
      ref={menuRef}
      className="menu"
      role="menu"
      aria-label={label}
      aria-describedby={firstNoteIndex >= 0 ? noteId : undefined}
      tabIndex={-1}
      style={position}
      onScroll={(event) => {
        if (event.target === event.currentTarget) {
          dismissSubmenu();
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onKeyDown={handleKeyDown}
    >
      {cleaned.map((entry, index) => {
        if (entry.kind === "separator") {
          return <div key={`sep:${index}`} role="separator" className="menu__separator" />;
        }
        if (entry.kind === "note") {
          return (
            <div
              key={`note:${index}`}
              id={index === firstNoteIndex ? noteId : undefined}
              className="menu__note"
            >
              {entry.text}
            </div>
          );
        }
        if (entry.kind === "submenu") {
          const isOpen = openSub?.id === entry.id;
          return (
            <div key={entry.id} className="menu__submenu">
              <button
                type="button"
                role="menuitem"
                ref={(button) => {
                  if (button) {
                    buttonRefs.current.set(entry.id, button);
                  } else {
                    buttonRefs.current.delete(entry.id);
                  }
                }}
                className="menu__item"
                disabled={Boolean(entry.reason)}
                title={entry.reason}
                aria-haspopup="menu"
                aria-expanded={isOpen}
                onMouseEnter={() => {
                  if (!entry.reason) {
                    openOrFocusSubmenu(entry.id, false);
                  }
                }}
                onClick={() => {
                  if (entry.reason) return;
                  if (isOpen) {
                    setOpenSub(null);
                  } else {
                    openOrFocusSubmenu(entry.id, true);
                  }
                }}
              >
                <span className="menu__itemRow">
                  <span className="menu__label">{entry.label}</span>
                  <ChevronRight className="menu__arrow" size={14} aria-hidden="true" />
                </span>
                {entry.reason ? <small className="menu__reason">{entry.reason}</small> : null}
              </button>
              {isOpen && openSub ? (
                <MenuList
                  entries={entry.items}
                  label={entry.label}
                  anchor={openSub.anchor}
                  side="right"
                  triggerRef={activeSubButtonRef}
                  focusFirst={openSub.focusFirst}
                  focusRequest={openSub.focusRequest}
                  onClose={(reason) => handleSubClose(entry.id, reason)}
                />
              ) : null}
            </div>
          );
        }
        return (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            ref={(button) => {
              if (button) {
                buttonRefs.current.set(entry.id, button);
              } else {
                buttonRefs.current.delete(entry.id);
              }
            }}
            className={`menu__item${entry.danger ? " menu__item--danger" : ""}`}
            disabled={Boolean(entry.reason)}
            title={entry.reason}
            aria-keyshortcuts={entry.shortcut ? ariaShortcut(entry.shortcut) : undefined}
            onMouseEnter={() => {
              if (openSub) {
                setOpenSub(null);
              }
            }}
            onClick={() => {
              if (entry.reason) return;
              onClose("select");
              entry.action();
            }}
          >
            <span className="menu__itemRow">
              <span className="menu__label">{entry.label}</span>
              {entry.shortcut ? (
                <kbd className="menu__shortcut" aria-hidden="true">
                  {entry.shortcut}
                </kbd>
              ) : null}
            </span>
            {entry.reason ? <small className="menu__reason">{entry.reason}</small> : null}
          </button>
        );
      })}
    </div>
  );
}
