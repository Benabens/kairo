"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/** Ce qui s'ouvre AU-DESSUS d'une fiche (la palette ⌘K, `--z-cmdk` > `--z-modal`) : le piège à focus le laisse faire. */
const ABOVE_MODAL = ".cmdk";
const aboveModal = (node: EventTarget | Element | null) => node instanceof Element && !!node.closest(ABOVE_MODAL);

function focusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) => !element.hidden && element.getAttribute("aria-hidden") !== "true",
  );
}

/** Keyboard and background isolation shared by the centred detail dialogs. */
export function useModalAccessibility({
  open,
  containerRef,
  initialFocusRef,
  onClose,
  restoreFocus = true,
}: {
  open: boolean;
  containerRef: RefObject<HTMLElement | null>;
  initialFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  restoreFocus?: boolean;
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const shell = document.querySelector<HTMLElement>(".app");
    if (shell) shell.inert = true;
    initialFocusRef.current?.focus({ preventScroll: true });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || event.defaultPrevented || aboveModal(document.activeElement)) return;

      const container = containerRef.current;
      if (!container) return;
      const items = focusableElements(container);
      if (items.length === 0) {
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }

    function onFocusIn(event: FocusEvent) {
      const container = containerRef.current;
      if (container && event.target instanceof Node && !container.contains(event.target) && !aboveModal(event.target)) {
        (focusableElements(container)[0] ?? container).focus({ preventScroll: true });
      }
    }

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", onFocusIn);
      if (shell && !document.querySelector(".modal-wrap.open")) shell.inert = false;
      if (restoreFocus && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [containerRef, initialFocusRef, open, restoreFocus]);
}
