import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

const FOCUSABLE_SELECTOR = "button, input, select, textarea, a[href], [tabindex]";

function tabStops(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) => {
    if (element.tabIndex < 0 || element.matches(":disabled") || element.closest("[hidden], [inert]")) {
      return false;
    }
    const style = getComputedStyle(element);
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      style.visibility !== "collapse"
    );
  });
}

type ModalDialogProps = {
  title: string;
  description?: string;
  wide?: boolean;
  onClose: () => void;
  fallbackFocus?: HTMLElement | null;
  children: ReactNode;
};

export function ModalDialog({
  title,
  description,
  wide,
  onClose,
  fallbackFocus,
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const fallbackFocusRef = useRef(fallbackFocus);
  fallbackFocusRef.current = fallbackFocus;
  const titleId = useId();
  const descriptionId = useId();

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    const opener = document.activeElement;
    const focusInitial = () => (tabStops(dialog)[0] ?? dialog).focus();
    const keepFocus = (event: FocusEvent) => {
      if (event.target instanceof Node && !dialog.contains(event.target)) {
        focusInitial();
      }
    };
    focusInitial();
    document.addEventListener("focusin", keepFocus);
    return () => {
      document.removeEventListener("focusin", keepFocus);
      if (opener instanceof HTMLElement && opener.isConnected && opener !== document.body) {
        opener.focus();
      } else if (fallbackFocusRef.current?.isConnected) {
        fallbackFocusRef.current.focus();
      }
    };
  }, []);

  return (
    <div
      className="modalBackdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        ref={dialogRef}
        className={wide ? "modal modal--wide" : "modal"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          } else if (event.key === "Tab") {
            const dialog = event.currentTarget;
            const stops = tabStops(dialog);
            const target = event.shiftKey ? stops.at(-1) : stops[0];
            const boundary = event.shiftKey ? stops[0] : stops.at(-1);
            if (
              !boundary ||
              event.target === boundary ||
              !stops.some((stop) => stop === event.target)
            ) {
              event.preventDefault();
              (target ?? dialog).focus();
            }
          }
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {description ? <p id={descriptionId}>{description}</p> : null}
        {children}
      </section>
    </div>
  );
}
