import { useEffect, useRef, type RefObject } from "react";

interface Options {
  /** Off on the phone: there is no keyboard to listen to. */
  enabled: boolean;
  /** The list column, whose `[data-event-card]` buttons J/K walk between. */
  listRef: RefObject<HTMLElement | null>;
  searchOpen: boolean;
  helpOpen: boolean;
  onSearch: () => void;
  onHelp: () => void;
  onCloseHelp: () => void;
  /** Left and Right: -1 for the night before, 1 for the one after. */
  onDay: (delta: number) => void;
  onTogglePlay: () => void;
  /** Close or go back one layer. Return false when there was nothing to close. */
  onEscape: () => boolean;
}

/** Anything the user is typing into, or driving with the arrow keys already. */
function isField(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/**
 * A control that Space already means something to.
 *
 * An event card is deliberately not on this list: Enter opens it, so Space is
 * free to mean play/pause even when the card has focus, which is where focus
 * is left after you have walked the list with J and K.
 */
function isPressable(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el.closest("[data-event-card]")) return false;
  return Boolean(
    el.closest(
      'button, a[href], summary, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="switch"], [role="checkbox"], [role="slider"]',
    ),
  );
}

/**
 * Something modal is open, and it owns the keyboard: Customize (a vaul dialog),
 * the calendar popover, the full-size flyer, the shortcuts card. Search sets
 * `searchOpen` itself, but it is an aria-modal dialog too and is caught here.
 */
const MODAL =
  '[role="dialog"][aria-modal="true"], [role="dialog"][data-state="open"], [data-radix-popper-content-wrapper]';

/**
 * The desktop keyboard.
 *
 * - J / Down, K / Up: move through the events. This moves *focus* between the
 *   cards rather than keeping a cursor of its own, so the focus ring is the
 *   cursor, Enter opens the card natively, and a screen reader follows along.
 * - Left / Right: the night before and after.
 * - Escape: close, or go back one layer.
 * - `/`: search. Space: play or pause. `?`: the list of these.
 *
 * Never while typing: a field keeps every key it was given. Never with a
 * modifier either, so the browser's own shortcuts (Cmd-K, Ctrl-F) are left
 * alone.
 *
 * One listener on the window, reading the latest options through a ref, so the
 * handler is attached once and never re-attached mid-keypress.
 */
export function useDesktopShortcuts(options: Options): void {
  const latest = useRef(options);
  latest.current = options;

  const enabled = options.enabled;
  useEffect(() => {
    if (!enabled) return undefined;

    // A Space we acted on must also have its keyup swallowed, or a focused
    // card or button would be "clicked" by the release.
    let swallowSpaceUp = false;

    const cards = (): HTMLElement[] => {
      const root = latest.current.listRef.current;
      return root ? Array.from(root.querySelectorAll<HTMLElement>("[data-event-card]")) : [];
    };

    const walk = (direction: 1 | -1) => {
      const list = cards();
      if (list.length === 0) return;
      const active = document.activeElement as HTMLElement | null;
      let at = active ? list.findIndex((card) => card === active || card.contains(active)) : -1;
      // Nothing focused yet: start from the open event, so the keys continue
      // from what the pane is showing rather than from the top.
      if (at < 0) at = list.findIndex((card) => card.getAttribute("aria-current") === "true");
      const next = at < 0 ? (direction === 1 ? 0 : list.length - 1) : at + direction;
      list[Math.max(0, Math.min(list.length - 1, next))]?.focus();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const o = latest.current;
      if (event.defaultPrevented || event.isComposing) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (isField(target)) return;

      if (o.helpOpen) {
        if (event.key === "Escape" || event.key === "?") {
          event.preventDefault();
          o.onCloseHelp();
        }
        return;
      }
      if (o.searchOpen || document.querySelector(MODAL)) return;

      const handled = (() => {
        switch (event.key) {
          case "j":
          case "J":
          case "ArrowDown":
            walk(1);
            return true;
          case "k":
          case "K":
          case "ArrowUp":
            walk(-1);
            return true;
          case "ArrowLeft":
          case "ArrowRight":
            // A map takes the arrows to pan itself while it has focus.
            if (target?.closest(".leaflet-container")) return false;
            o.onDay(event.key === "ArrowRight" ? 1 : -1);
            return true;
          case "Escape":
            return o.onEscape();
          case "/":
            o.onSearch();
            return true;
          case "?":
            o.onHelp();
            return true;
          case " ":
            if (isPressable(target)) return false;
            swallowSpaceUp = true;
            o.onTogglePlay();
            return true;
          default:
            return false;
        }
      })();
      if (handled) event.preventDefault();
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === " " && swallowSpaceUp) {
        swallowSpaceUp = false;
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [enabled]);
}
