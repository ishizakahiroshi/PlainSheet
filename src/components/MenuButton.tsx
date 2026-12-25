import { ChevronDown, type LucideIcon } from "lucide-react";
import { useCallback, useId, useRef, useState } from "react";
import type { MenuAnchor, MenuEntry } from "../lib/menu";
import { MenuList, type MenuCloseReason } from "./MenuList";

export type MenuButtonProps = {
  label: string;
  entries: () => readonly MenuEntry[];
  text?: string;
  icon?: LucideIcon;
  chevron?: boolean;
  title?: string;
  className?: string;
};

export function MenuButton({
  label,
  entries,
  text,
  icon: Icon,
  chevron = false,
  title,
  className = "btn btn--quiet",
}: MenuButtonProps) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<MenuAnchor>({ left: 0, top: 0, right: 0, bottom: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  const openMenu = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    setAnchor(
      rect
        ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
        : { left: 0, top: 0, right: 0, bottom: 0 },
    );
    setOpen(true);
  };

  const handleClose = useCallback((reason: MenuCloseReason) => {
    setOpen(false);
    if (reason !== "outside") {
      buttonRef.current?.focus();
    }
  }, []);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={className}
        aria-label={label}
        title={title ?? label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            openMenu();
          }
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (!open && event.key === "ArrowDown") {
            event.preventDefault();
            openMenu();
          }
        }}
      >
        {Icon ? <Icon size={16} aria-hidden="true" /> : null}
        {text ? <span>{text}</span> : null}
        {chevron ? <ChevronDown size={12} aria-hidden="true" /> : null}
      </button>
      {open ? (
        <MenuList
          id={menuId}
          entries={entries()}
          label={label}
          anchor={anchor}
          triggerRef={buttonRef}
          onClose={handleClose}
        />
      ) : null}
    </>
  );
}
