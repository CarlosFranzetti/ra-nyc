import { useLayoutEffect, useMemo, useRef, useState } from "react";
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
  const imgRef = useRef<HTMLImageElement>(null);

  // `eager` (used by the detail sheet's single hero flyer) already renders
  // `loading="eager"` below. Everything else — the list, one card per event —
  // starts `lazy`, so a long night doesn't queue fifty image fetches ahead of
  // the text that actually answers "what's on". But the cards on screen the
  // moment the list paints deserve eager treatment, and there's no index to
  // hand them one: `HomePage` owns the list and this component doesn't reach
  // into it. So it asks the DOM instead — synchronously, before paint, so the
  // browser's own lazy-load scheduler never gets a head start.
  //
  // Two bands. On screen: eager and high priority. Up to one more screen below
  // the fold: eager at normal priority, so it is loaded just *before* it
  // scrolls in, not after — a thumbnail is ~15 KB now, and the same lookahead
  // as the full-size flyers would have been 20 MB. Beyond that the card stays
  // lazy (and `useWarmDayImages` fills the cache behind it).
  useLayoutEffect(() => {
    if (eager) return;
    const img = imgRef.current;
    if (!img) return;
    const top = img.getBoundingClientRect().top;
    if (top < window.innerHeight) {
      img.loading = "eager";
      img.fetchPriority = "high";
    } else if (top < window.innerHeight * 2) {
      img.loading = "eager";
    }
  }, [eager, index]);

  const stage = imageUrl ? stages[index] : undefined;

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
      ref={imgRef}
      src={stage.src}
      srcSet={stage.srcSet}
      sizes={stage.sizes}
      alt={alt}
      className={cn("w-full h-full object-cover", className)}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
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
