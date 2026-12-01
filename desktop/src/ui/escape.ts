import { useEffect, type RefObject } from "react";

/**
 * Escape answers a modal dialog wherever focus is: a press on its text or its scrim leaves focus
 * on the page, out of the dialog's own key handler. Only the top one answers (a question asked
 * over Find custom topology, as quitting does), and on the window, last, so an Escape something
 * else took first stays theirs (a tooltip's, the selection bar's open list).
 */
export function useEscape(dialog: RefObject<HTMLElement | null>, onEscape: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Each opens in a portal at the body's end, so the last one is on top.
      const modals = document.querySelectorAll("[aria-modal=true]");
      if (modals[modals.length - 1] !== dialog.current) return;
      e.preventDefault();
      onEscape();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, onEscape]);
}
