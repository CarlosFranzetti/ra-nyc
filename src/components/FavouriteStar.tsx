import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

interface FavouriteStarProps {
  on: boolean;
  onToggle: () => void;
  /** What is being starred, said in the control's name: "Add Nowadays to favourites". */
  name: string;
  /**
   * `overlay`: a circular blurred button laid over a picture (the event
   * sheet's flyer, mirroring Close). `inline`: bare, in a row of text.
   */
  variant?: "inline" | "overlay";
  className?: string;
}

/**
 * The one star, wherever there is one.
 *
 * A real button, always 44x44 (`.tap`), whose accessible name says what a press
 * will do and whose `aria-pressed` says where it is now. The glyph is an
 * outline when off and filled in the accent when on. No toast and no sound: the
 * state change is the confirmation, and a 150ms scale on press (`active:`) is
 * the only motion.
 *
 * `focus-visible` is drawn explicitly because the app resets outlines globally
 * (index.css) and a control that cannot be seen to have focus is not keyboard
 * operable.
 */
export function FavouriteStar({ on, onToggle, name, variant = "inline", className }: FavouriteStarProps) {
  return (
    <button
      type="button"
      onClick={(event) => {
        // A star inside a row or a card must not also open the row.
        event.stopPropagation();
        onToggle();
      }}
      aria-pressed={on}
      aria-label={on ? `Remove ${name} from favourites` : `Add ${name} to favourites`}
      data-favourite-star=""
      data-on={on ? "true" : "false"}
      className={cn(
        "tap rounded-full transition-transform duration-150 active:scale-90",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary",
        variant === "overlay"
          ? "bg-background/80 text-foreground backdrop-blur-sm"
          : "text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      <Star
        aria-hidden="true"
        className={cn("h-[22px] w-[22px]", on && "fill-primary text-primary")}
        strokeWidth={on ? 1.75 : 2}
      />
    </button>
  );
}

/** The state mark for a list row: small, filled, not a control. */
export function StarMark({ className }: { className?: string }) {
  return (
    <>
      <Star
        aria-hidden="true"
        data-favourite-mark=""
        className={cn("inline-block h-[0.8em] w-[0.8em] flex-shrink-0 fill-primary text-primary", className)}
      />
      <span className="sr-only">Favourite. </span>
    </>
  );
}
