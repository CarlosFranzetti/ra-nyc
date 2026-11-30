import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { format } from "date-fns";
import { Keyboard, Search, Star } from "lucide-react";
import { DividedBoxes } from "@/components/DividedBoxes";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { NO_TAPS, tap, type TapState } from "@/lib/secretTaps";
import { cn } from "@/lib/utils";

// react-day-picker is the heaviest dependency in the app and the calendar is
// opened rarely, so it loads on demand.
const CalendarPopover = lazy(() =>
  import("@/components/CalendarPopover").then((m) => ({
    default: m.CalendarPopover,
  })),
);
import { SettingsSheet } from "@/components/SettingsSheet";

interface HeaderProps {
  selectedDate: Date;
  onDateChange: (date: Date) => void;
  onSearchClick: () => void;
  /** Opens the Favourites sheet. */
  onFavourites: () => void;
  /** Whether that sheet is open, for the button's state. */
  favouritesOpen?: boolean;
  /** How many events the current filters leave, for the caption to alternate to. */
  eventCount: number;
  /** Double-tap on the logo: back to tonight, freshly loaded. */
  onToday: () => void;
  /** Desktop only: opens the list of keyboard shortcuts. */
  onShortcuts?: () => void;
}

/** How long each face of the caption holds before it swaps. */
const CAPTION_HOLD_MS = 6_000;

/**
 * Two taps this close together are one gesture.
 *
 * iOS counts a double-tap at about 300ms; a little over that so a slightly
 * slow second tap still lands, and well under the ~500ms where two deliberate
 * single taps start to read as one.
 */
const DOUBLE_TAP_MS = 350;

/**
 * Is this a phone?
 *
 * `pointer: coarse` rather than a width breakpoint: the hidden screen is a
 * touch toy — it is unlocked by tapping a logo seventeen times and driven by
 * swiping up and down — and none of that is a thing anybody does with a mouse.
 * A narrow desktop window is still a desktop.
 *
 * Read once, outside the component: it is a property of the device, and
 * re-evaluating it per render would be a media query per render for an answer
 * that cannot change.
 */
const IS_TOUCH =
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

export function Header({
  selectedDate,
  onDateChange,
  onSearchClick,
  onFavourites,
  favouritesOpen = false,
  eventCount,
  onToday,
  onShortcuts,
}: HeaderProps) {
  const desktop = useIsDesktop();
  /**
   * Double-tap the logo and you are back on tonight.
   *
   * The way home from three weeks out, without finding "Today" on the rail or
   * opening the calendar — the same gesture a tab bar icon answers to in a
   * native app. It also reloads the night, because the reason you came back
   * is usually "what is on *now*", and the cached copy can be an hour old.
   *
   * A ref for the same reason the secret counter is one: the first tap
   * changes nothing anyone can see.
   */
  const lastLogoTap = useRef(0);
  /**
   * The hidden screen: open Customize, close it, then tap the logo seventeen
   * times in a row. Nothing announces it and nothing counts down.
   *
   * Both halves are refs rather than state on purpose. Sixteen of every
   * seventeen taps change nothing anyone can see, and putting the counter in
   * state would re-render the header — and every date chip under it — once per
   * tap, to display the same thing. The one tap that matters flips `secret`,
   * which is state, because that one does change the screen.
   */
  const armed = useRef(false);
  const taps = useRef<TapState>(NO_TAPS);
  const [secret, setSecret] = useState(false);

  const onLogoTap = () => {
    const now = Date.now();
    // The double-tap first, and on every device: a mouse double-clicks too.
    // But not while a seventeen-tap run is under way. A steady run is a
    // double-tap every two taps, and firing on each one re-fetched tonight
    // and scrolled the page to the top eight times on the way to the hidden
    // screen (the first review of this change caught it). The run is allowed
    // its first pair — someone who double-taps straight after closing
    // Customize still gets tonight — and nothing after.
    const inRun = armed.current && taps.current.count >= 2;
    if (now - lastLogoTap.current < DOUBLE_TAP_MS) {
      lastLogoTap.current = 0;
      if (!inRun) onToday();
    } else {
      lastLogoTap.current = now;
    }

    // Phones only. Checked here rather than by hiding the trigger, because the
    // trigger is the logo and the logo is not going anywhere.
    if (!IS_TOUCH) return;
    const result = tap(taps.current, armed.current, now);
    taps.current = result.state;
    if (result.unlocked) {
      // Disarm on the way in, so leaving the screen and tapping the logo again
      // does not reopen it without going back through Customize.
      armed.current = false;
      setSecret(true);
    }
  };

  /**
   * The caption alternates between the date and the night's size.
   *
   * Both are answers to "what am I looking at", and there is one slot in the
   * middle of the header for them. Swapping on a timer means neither has to be
   * given up and neither costs a row: the count used to sit in the filter row,
   * where it was a number with no label competing with three chips.
   *
   * A tap swaps immediately and restarts the clock, so it is also a control —
   * you never have to wait out a hold to see the other one.
   */
  const [showCount, setShowCount] = useState(false);
  useEffect(() => {
    // Nothing to alternate with until the day has loaded. And on desktop
    // nothing to alternate at all: there is room to say both at once.
    if (eventCount <= 0 || desktop) {
      setShowCount(false);
      return undefined;
    }
    const timer = setInterval(
      () => setShowCount((current) => !current),
      CAPTION_HOLD_MS,
    );
    return () => clearInterval(timer);
    // `showCount` deliberately absent: including it would clear and re-arm the
    // interval on every swap, which is a new full-length hold each time and
    // works — but a tap would then also silently restart it, and the reset is
    // handled explicitly below so it is visible where it happens.
  }, [eventCount, desktop]);

  const count = `${eventCount} event${eventCount !== 1 ? "s" : ""}`;
  const caption = desktop
    ? eventCount > 0
      ? `${format(selectedDate, "EEEE, MMMM d")} · ${count}`
      : format(selectedDate, "EEEE, MMMM d")
    : showCount
      ? count
      : format(selectedDate, "EEE, MMM d");

  /**
   * The centred date is the way into the calendar: tap the date, get the
   * month, as in iOS Calendar and Fitness. It used to swap with the head count
   * on a tap, which nobody could have guessed, and the calendar lived behind an
   * icon; the icon is now Favourites. The caption still alternates with the
   * count on its own timer, so the count is never hidden for good.
   *
   * It is the Popover's trigger (so it gets `aria-expanded`), and while the
   * calendar's chunk loads the same button stands in without the popover.
   */
  const dateButton = (
    <button
      type="button"
      aria-live="polite"
      aria-label={`${caption}. Pick a date`}
      className="tap-row absolute left-1/2 -translate-x-1/2 justify-center rounded px-2 text-xs font-semibold text-primary desk:text-sm"
    >
      {/* Keyed on the text so React remounts the span on every swap, which is
          what restarts the fade — a plain text change would swap the
          characters with no transition to animate. */}
      <span key={caption} className={cn("block", "caption-swap")}>
        {caption}
      </span>
    </button>
  );

  return (
    <header className="sticky-blur sticky top-0 z-40 bg-background/80 backdrop-blur-lg border-b border-border/50 pt-safe">
      {/* py in literal px, not the density-scaled scale.
          Every other gap in the app answers to the Density preference, and this
          one deliberately does not: the logo row is a fixed mark and a row of
          icons, so there is nothing in it that reads better with more air. On
          Airy it was taking 22px above the wordmark — a quarter of the header —
          to separate a title from a browser toolbar it is already separated
          from. Small and constant is the whole requirement. */}
      <div className="shell gutter relative flex items-center justify-between">
        {/* A logo, not a heading — so it is deliberately outside every
            preference axis. It used to inherit the `type-*` class from <html>,
            which meant the app's own name was rendered in whichever typeface
            you last picked and the one fixed point on the screen moved with the
            settings. `.logo` pins the family, the weight and the colour in
            plain CSS (see index.css), and the colour is a literal near-white
            rather than --foreground, which is tinted per theme.

            The mark echoes the home-screen icon exactly: RA in a filled block,
            same typeface, same weight. */}
        {/* The tap target for both gestures above. No role, no aria-label and
            no hover state: an easter egg that advertises itself is a feature,
            and the double-tap is the kind of thing you find by doing what you
            do in every other app. `touch-manipulation` is what the buttons
            get in index.css and the logo did not, being an h1: without it
            Safari holds the first tap for 300ms to see whether a second is
            coming, and answers the pair with a page zoom. The viewport meta
            asks for no zoom, but Safari has ignored that since iOS 10;
            touch-action is the thing it honours. `select-none` for the same
            reason — a double-tap on text selects the word. */}
        <h1
          className="logo flex touch-manipulation select-none items-center gap-2"
          onClick={onLogoTap}
        >
          <span className="logo-mark">RA</span>
          <span className="logo-word">NYC</span>
        </h1>

        {/* The night you are looking at, in the middle of the header.
            It used to be a caption on its own line above the date rail, which
            cost a full row of vertical space to say eleven characters. Up here
            it costs nothing: the header row is as tall as its icons whether or
            not there is anything between them.

            Absolutely centred rather than a flex child, and the difference is
            visible. The wordmark and the icon cluster are not the same width,
            so a `flex-1 text-center` middle lands the date at the centre of
            *what is left*, which sits noticeably right of the screen's centre.
            This is the actual middle.

            A button, not a span: it swaps the two captions on demand. It is
            still `absolute` and still narrow, so it does not eat the logo's tap
            target — which matters, because that target is counting to
            seventeen. */}
        <Suspense fallback={dateButton}>
          <CalendarPopover selectedDate={selectedDate} onDateChange={onDateChange}>
            {dateButton}
          </CalendarPopover>
        </Suspense>

        <div className="flex items-center gap-1">
          {/* Left of the calendar. A button rather than an inline field: at this
              width a real input would crowd out the title, and the search needs
              a full sheet to show results in anyway. */}
          <button
            onClick={onSearchClick}
            aria-label="Search events"
            className="tap rounded-md text-muted-foreground hover:text-foreground active:text-foreground active:scale-95 transition-all"
          >
            <Search className="h-[20px] w-[20px]" />
          </button>
          {desktop && onShortcuts && (
            <button
              onClick={onShortcuts}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="tap rounded-md text-muted-foreground hover:text-foreground"
            >
              <Keyboard className="h-[20px] w-[20px]" />
            </button>
          )}
          <button
            type="button"
            onClick={onFavourites}
            aria-label="Favourites"
            aria-expanded={favouritesOpen}
            className="tap rounded-md text-muted-foreground hover:text-foreground active:text-foreground active:scale-95 transition-all"
          >
            <Star className="h-[20px] w-[20px]" />
          </button>
          {/* Arming happens on *close*, not on open, which is what makes the
              sequence a sequence: the panel has to have been opened and
              dismissed before the taps count for anything. Opening it again
              clears any run in progress. */}
          <SettingsSheet
            onOpenChange={(open) => {
              armed.current = !open;
              if (open) taps.current = NO_TAPS;
            }}
          />
        </div>
      </div>

      {/* Portalled to <body>, and it has to be.

          The header carries `contain: paint` so its backdrop-filter stops
          costing a blur per scroll frame (see `.sticky-blur` in index.css).
          Containment also makes the header a *containing block for fixed
          descendants* — which is a rule that has nothing to do with painting
          and is easy to walk into. The hidden screen is `fixed inset-0`, so
          left where it was it would have been clipped to a 44px strip at the
          top of the window rather than covering the screen.

          A full-screen overlay was never really a child of the header anyway;
          it only lived here because this is where the taps are counted. */}
      {secret &&
        createPortal(
          <DividedBoxes onExit={() => setSecret(false)} />,
          document.body,
        )}
    </header>
  );
}
