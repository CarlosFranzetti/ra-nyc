import { useEffect, useMemo, useRef, useState } from "react";
import { noteDirectResizer, startingStages, type FlyerKind } from "@/lib/images";
import { cn } from "@/lib/utils";

interface EventThumbProps {
  imageUrl: string | null;
  alt: string;
  /** Shown as a large initial when there's no usable image. */
  fallbackLabel: string;
  className?: string;
  fallbackTextClass?: string;
  eager?: boolean;
  /** How large the flyer is drawn, and so which size to fetch. */
  variant?: FlyerKind;
}

/**
 * RA flyer with a fallback chain and a graceful placeholder.
 *
 * What it asks for depends on `variant` (see `src/lib/images.ts`): a card's
 * thumbnail and the sheet's hero ask RA's resizer for a width that suits how
 * large they are drawn, with `srcset`/`sizes` so a 3x phone gets a sharp thumb
 * and nothing bigger; the full-screen viewer asks for the original. Each stage
 * that fails hands over to the next — direct resizer, our proxy resizing, our
 * proxy at full size — and only when all of them fail does it show the venue
 * initial, which is also what shows when RA has no flyer at all.
 */
export function EventThumb({
  imageUrl,
  alt,
  fallbackLabel,
  className,
  fallbackTextClass = "text-xl",
  eager = false,
  variant = "thumb",
}: EventThumbProps) {
  // Fixed when the flyer first mounts (it may drop the direct resizer if this
  // page has learned the client is refused there); the index only moves
  // forward.
  const stages = useMemo(
    () => (imageUrl ? startingStages(imageUrl, variant) : []),
    [imageUrl, variant],
  );
  const [progress, setProgress] = useState({ url: imageUrl, index: 0 });
  // A different flyer in the same slot starts again from the first stage.
  const index = progress.url === imageUrl ? progress.index : 0;
  const holderRef = useRef<HTMLDivElement>(null);

  // Nothing is fetched on speculation. A card's flyer is requested when the
  // card is within one screen of the viewport — on screen, or about to be —
  // and not before. Native `loading="lazy"` would have done this with a margin
  // of 1250px or more, which on a phone is a dozen cards past anything the
  // listener has shown interest in; and it is not ours to tune. So the margin
  // is ours: an IntersectionObserver with one viewport height above and below.
  // `eager` (the sheet's hero, the full-screen viewer) is always near.
  const [near, setNear] = useState(eager);
  // On screen when it became near: fetched first. The card below the fold, which
  // is only being fetched ahead of need, queues behind it instead of sharing the
  // connection with the cards the listener is looking at.
  const [onScreen, setOnScreen] = useState(eager);
  useEffect(() => {
    if (near) return undefined;
    const el = holderRef.current;
    if (!el) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          const box = entries[entries.length - 1]!.boundingClientRect;
          setOnScreen(box.top < window.innerHeight && box.bottom > 0);
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "100% 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [near]);

  const stage = imageUrl ? stages[index] : undefined;

  // Not near yet: the reserved box and nothing in it, so there is no initial
  // flashing to a picture, and no request.
  if (imageUrl && stage && !near) {
    return (
      <div
        ref={holderRef}
        className={cn("w-full h-full bg-gradient-to-br from-muted to-background", className)}
      />
    );
  }

  if (!imageUrl || !stage) {
    return (
      <div
        className={cn(
          "w-full h-full flex items-center justify-center bg-gradient-to-br from-muted to-background",
          className,
        )}
      >
        <span className={cn("font-bold text-muted-foreground/30", fallbackTextClass)}>
          {fallbackLabel.charAt(0)}
        </span>
      </div>
    );
  }

  return (
    <img
      // Remounting on stage change is deliberate: without a changing key the
      // browser may not re-request after an error.
      key={index}
      src={stage.src}
      srcSet={stage.srcSet}
      sizes={stage.sizes}
      alt={alt}
      className={cn("w-full h-full object-cover", className)}
      loading="eager"
      fetchPriority={eager || onScreen ? "high" : "low"}
      decoding="async"
      // Some CDNs reject a cross-origin Referer but allow none at all; this
      // alone often makes the direct load succeed.
      referrerPolicy="no-referrer"
      onLoad={() => {
        if (stage.directResizer) noteDirectResizer(true);
      }}
      onError={() => {
        if (stage.directResizer) noteDirectResizer(false);
        setProgress({ url: imageUrl, index: index + 1 });
      }}
    />
  );
}
