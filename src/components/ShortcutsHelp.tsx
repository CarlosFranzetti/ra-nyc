import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

const SHORTCUTS: ReadonlyArray<{ keys: string[]; does: string }> = [
  { keys: ["J", "↓"], does: "Next event" },
  { keys: ["K", "↑"], does: "Previous event" },
  { keys: ["Enter"], does: "Open the focused event" },
  { keys: ["Esc"], does: "Close, or go back" },
  { keys: ["←", "→"], does: "Day before, day after" },
  { keys: ["/"], does: "Search" },
  { keys: ["Space"], does: "Play or pause" },
  { keys: ["?"], does: "This list" },
];

/**
 * The keyboard, listed. Desktop only: HomePage renders it on `?` or from the
 * header's keyboard button.
 *
 * Its own Escape and backdrop click close it, and focus moves onto it so a
 * keyboard user is not left behind a card they cannot see. It is an
 * aria-modal dialog, which is also what tells the shortcut handler to stand
 * down while it is up.
 */
export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  return createPortal(
    <div
      className="fixed inset-0 z-[90] grid place-items-center bg-black/60 p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onClose();
          }
        }}
        className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-foreground">Keyboard shortcuts</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="tap -mr-2 rounded-md text-muted-foreground hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <dl className="space-y-2.5">
          {SHORTCUTS.map(({ keys, does }) => (
            <div key={does} className="flex items-center justify-between gap-4">
              <dt className="text-sm text-foreground">{does}</dt>
              <dd className="flex gap-1.5">
                {keys.map((key) => (
                  <kbd
                    key={key}
                    className="min-w-[1.75rem] rounded-md border border-border bg-secondary px-2 py-0.5 text-center text-xs font-medium text-secondary-foreground"
                  >
                    {key}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>,
    document.body,
  );
}
