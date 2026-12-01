import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { ChevronRight, Loader, MapPin, Search, User, X } from "lucide-react";
import { EventCard } from "@/components/EventCard";
import { DEFAULT_BACK, MIN_QUERY, useSearch } from "@/hooks/useSearch";
import { loadRecent, remember, saveRecent } from "@/lib/recentSearches";
import { entitiesIn, rangeLine, spanWords, splitMatches } from "@/lib/searchResults";
import { cn } from "@/lib/utils";
import type { Artist, Event } from "@/types/event";

/**
 * How long the close animation runs before the panel is actually removed.
 *
 * Read from `--out` rather than written here, and that is the whole point.
 * This was a literal `240`, matching the `0.24s` the exit animation used to
 * run for. When the overlays were put on one clock the CSS went to 0.34s and
 * this number did not, because nothing connects them — so the panel unmounted
 * a tenth of a second into a slide it never finished, and search closed by
 * disappearing mid-movement. Measured: fifteen frames of travel where every
 * sheet took twenty-four.
 *
 * A duration that exists in two places will eventually be two durations. This
 * asks the stylesheet, so there is only one.
 *
 * Module scope, because the value cannot change at runtime, and `parseFloat`
 * on a value CSS returns as seconds ("0.34s").
 */
const EXIT_MS = (() => {
  if (typeof window === "undefined") return 340;
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--out");
  const seconds = parseFloat(raw);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 340;
})();

interface SearchSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (event: Event) => void;
  /**
   * The night the listings are currently showing, so an empty query has
   * something to answer with. Search opened onto a wall of instruction text
   * above the keyboard — a screenful of nothing, at the exact moment the panel
   * is at its shortest. These are already fetched and already on screen behind
   * the overlay, so showing them costs one render and no request.
   */
  browsing: Event[];
  browsingLabel: string;
  /** A DJ row was tapped: the same handler the event sheet's lineup chips use. */
  onOpenArtist: (artist: Artist) => void;
  /** A venue row was tapped. */
  onOpenVenue: (name: string) => void;
}

/**
 * "Mar 2023" for the oldest night the index holds.
 *
 * Built the way `formatEventDay` builds its date, and for the same reason: the
 * server sends a bare `yyyy-MM-dd`, which `new Date` would read in the viewer's
 * zone and put in the previous month for anyone west of UTC on the 1st.
 */
function formatOldest(day: string): string {
  const at = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(at.getTime())) return "";
  return at.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

function Section({
  title,
  events,
  onSelect,
}: {
  title: string;
  events: Event[];
  onSelect: (event: Event) => void;
}) {
  if (events.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="px-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">
        {title} · {events.length}
      </h3>
      <div className="space-y-2">
        {events.map((event) => (
          <EventCard key={event.id} event={event} onSelect={onSelect} showDate />
        ))}
      </div>
    </section>
  );
}

/**
 * A DJ or a venue the results are about, as a row you can open.
 *
 * Built from the events already returned: no request, and so only ever a name
 * that really is in the results. A row is the width of the list and 44px tall.
 */
function EntityRow({
  kind,
  name,
  events,
  onOpen,
}: {
  kind: "DJ" | "Venue";
  name: string;
  events: number;
  onOpen: () => void;
}) {
  const Icon = kind === "DJ" ? User : MapPin;
  return (
    <button
      type="button"
      data-entity={kind}
      onClick={onOpen}
      className="press flex min-h-[44px] w-full items-center gap-3 rounded-lg border border-border/50 bg-card px-3 py-1.5 text-left active:bg-accent"
    >
      <Icon className="h-4 w-4 flex-shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{name}</span>
        <span className="block text-[0.6875rem] text-muted-foreground">
          {kind} · in {events} {events === 1 ? "result" : "results"}
        </span>
      </span>
      <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  );
}

/**
 * "Search further back": the one thing that reaches for older nights, and it
 * only happens when this is pressed. Says what it will cover.
 */
function FurtherBack({
  days,
  loading,
  onPress,
}: {
  days: number;
  loading: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      data-further-back=""
      onClick={onPress}
      disabled={loading}
      className="mx-auto flex min-h-[44px] w-full max-w-sm flex-col items-center justify-center rounded-lg border border-primary/50 bg-primary/10 px-4 py-1.5 text-center transition-all active:scale-95 disabled:opacity-60"
    >
      <span className="text-sm font-medium text-primary">
        {loading ? "Searching…" : "Search further back"}
      </span>
      <span className="text-[0.6875rem] text-muted-foreground">to {spanWords(days)} ago</span>
    </button>
  );
}

/**
 * Event search.
 *
 * Mostly events, by deliberate choice — the app is a listings app, so a result
 * that isn't something you can go to would be a dead end. Searching a DJ, a
 * promoter or a venue answers with *their events*, and a DJ or venue the
 * results are plainly about also gets a row above them that opens its sheet.
 *
 * Upcoming first, then past. A past result is still worth showing: "when did
 * they last play here" is a real question, and an empty upcoming list with
 * nothing under it looks like the search is broken rather than the artist
 * having nothing booked.
 */
export function SearchSheet({
  open,
  onOpenChange,
  onSelect,
  browsing,
  browsingLabel,
  onOpenArtist,
  onOpenVenue,
}: SearchSheetProps) {
  /**
   * The query outlives the panel.
   *
   * This component is always rendered by HomePage and only returns null when
   * closed, so its state survives a close — which is what makes reopening
   * search land back on the last thing you looked for, results and all, rather
   * than on an empty box. Closing search is usually "let me look at that one",
   * not "I am done searching".
   */
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  /**
   * How many days of the past the search reaches. 30 until the person presses
   * "Search further back", and back to 30 whenever the query changes: a range
   * was asked for about one search, not about the next one.
   */
  const [back, setBack] = useState(DEFAULT_BACK);
  const changeQuery = useCallback((next: string) => {
    setQuery(next);
    setBack(DEFAULT_BACK);
  }, []);
  const { data, isFetching, error, pending, enabled, isPlaceholderData } = useSearch(query, back);

  /**
   * The last six searches, from this device.
   *
   * Read once on mount rather than on every open: this component is never
   * unmounted, so "on mount" is once per page load, and the only writer is the
   * effect below.
   */
  const [recent, setRecent] = useState<string[]>(() =>
    loadRecent(typeof window === "undefined" ? null : window.localStorage),
  );

  /**
   * A search is banked when it *returns*, not when it is typed.
   *
   * Recording on keystroke would bank "m", "ma", "mat" and "mati" on the way to
   * "matias" and fill all six slots with prefixes of one search. `data.q` is
   * the term the server actually answered, which only exists for a query that
   * survived the debounce and completed — so the history is a list of searches
   * that happened rather than of characters that were typed.
   */
  // And only a search that *found* something. A typo that returned nothing
  // was being banked too, so a misspelling you corrected a second later held
  // one of the six slots for the rest of the session.
  const answered =
    data && (data.upcoming?.length ?? 0) + (data.past?.length ?? 0) > 0
      ? data.q
      : "";
  useEffect(() => {
    if (!answered) return;
    setRecent((current) => {
      const next = remember(current, answered);
      // `remember` is stable for a repeat of the most recent term, so this
      // guards against an identical write on every refetch.
      if (next.length === current.length && next[0] === current[0]) return current;
      saveRecent(typeof window === "undefined" ? null : window.localStorage, next);
      return next;
    });
  }, [answered]);

  const clearRecent = () => {
    setRecent([]);
    saveRecent(typeof window === "undefined" ? null : window.localStorage, []);
  };

  /**
   * Closing plays an animation, so the panel outlives the `open` prop.
   *
   * `open` going false starts the slide; a timer removes the panel when it has
   * finished. Without this the overlay simply vanished — which, beside four
   * vaul sheets that all slide out, read as the app dropping a frame rather
   * than as a thing closing.
   */
  // Desktop: the search is a card over a dimmed page, not the whole screen.
  const desktop = useIsDesktop();
  const [present, setPresent] = useState(open);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (open) {
      setPresent(true);
      setLeaving(false);
      return undefined;
    }
    if (!present) return undefined;
    setLeaving(true);
    const timer = setTimeout(() => {
      setPresent(false);
      setLeaving(false);
    }, EXIT_MS);
    return () => clearTimeout(timer);
  }, [open, present]);

  /**
   * Focus the moment the field exists, not 380ms later.
   *
   * The old version waited for the slide-in to finish, on the theory that
   * focusing mid-animation makes iOS raise the keyboard into a moving panel.
   * The cost was worse than the cure: for a third of a second the sheet is open
   * and typing goes nowhere, so you tap the box out of habit and the delayed
   * focus then fires into a field you have already focused.
   *
   * A callback ref runs during the commit that mounts the input, which is as
   * early as it can possibly happen. `preventScroll` stops Safari yanking the
   * still-animating panel to put the field in view — that was the actual
   * source of the jump the delay was working around.
   */
  const focusInput = useCallback((node: HTMLInputElement | null) => {
    inputRef.current = node;
    node?.focus({ preventScroll: true });
    // Reopening with the last query still in the box: select it rather than
    // parking a caret at the end. The old results stay readable, and the first
    // keystroke of a new search replaces the old one instead of appending to
    // it — which is the whole reason a persisted query is usually annoying.
    // `node.value` is already the query here; React sets props before it
    // attaches refs.
    if (node?.value) node.select();
  }, []);

  /**
   * Escape closes, and the body stops scrolling underneath.
   *
   * Both came free with vaul and have to be done by hand now. The body lock is
   * the one that shows: without it, scrolling the results to their end hands
   * the gesture to the listings behind, and the page you cannot see moves.
   */
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

  const busy = isFetching || pending;
  const upcoming = data?.upcoming ?? [];
  const past = data?.past ?? [];
  const nothing = enabled && !busy && !error && upcoming.length === 0 && past.length === 0;

  /**
   * What is on screen belongs to an earlier search, and says so.
   *
   * `keepPreviousData` holds the last answer while the next one loads, which
   * beats a black void, but a list that looks exactly like a result is a list
   * you will tap. Dimmed, and told it is busy, until the real one arrives.
   */
  const stale = enabled && Boolean(data) && (isPlaceholderData || pending);
  // The very first search has nothing to hold on to. Rather than the whole
  // panel emptying to a spinner the moment the second letter is typed, the
  // night that was on screen stays, dimmed, until the answer lands.
  const waitingFirst = enabled && !data && !error && busy;

  // What the answer on screen is *about*: the term it was fetched for, not the
  // one being typed, so a result is never judged against a query it was not
  // found by.
  const answeredFor = data?.q ?? query.trim();
  const range = data?.range;
  // A server that predates ranges searched the whole recent band, four months.
  const reached = range?.back ?? 120;
  const split = useMemo(
    () => splitMatches(upcoming, past, answeredFor),
    [upcoming, past, answeredFor],
  );
  const entities = useMemo(
    () => entitiesIn([...upcoming, ...past], answeredFor),
    [upcoming, past, answeredFor],
  );
  const hasEntities = entities.djs.length + entities.venues.length > 0;
  const hasResults = upcoming.length + past.length > 0;
  const further = range?.more && range.next ? range.next : null;

  /**
   * The recent searches, as chips. Shown on the empty screen and again under a
   * search that found nothing, where "try one of these" is the only help the
   * data can honestly offer. Each chip is 44px of button around a smaller pill.
   */
  const recentBlock = (title: string, except?: string) => (
    <section className="space-y-1" data-recent="">
      <div className="flex items-center justify-between gap-2 px-1">
        <h3 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">
          {title}
        </h3>
        {/* Text, not an icon. Clearing a history is a thing people want
            to be sure about before they tap it, and a small X beside
            six other tappable things is not sure about anything. */}
        <button
          type="button"
          onClick={clearRecent}
          className="tap-row flex-shrink-0 px-1 text-[0.6875rem] text-muted-foreground underline decoration-dotted underline-offset-2 transition-colors active:text-foreground"
        >
          Clear
        </button>
      </div>
      <div className="flex flex-wrap gap-x-1.5 px-1">
        {recent
          .filter((term) => term !== except)
          .map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => {
                changeQuery(term);
                inputRef.current?.focus();
              }}
              className="group flex min-h-[44px] max-w-full flex-shrink-0 items-center"
            >
              <span className="truncate rounded-full border border-border/70 px-3 py-2 text-[0.6875rem] leading-tight text-muted-foreground transition-colors group-active:border-primary group-active:text-primary">
                {term}
              </span>
            </button>
          ))}
      </div>
    </section>
  );

  /** Arrow keys walk the buttons in the results: field, rows, result cards, field. */
  const resultsRef = useRef<HTMLDivElement>(null);
  const onFieldKey = (event: React.KeyboardEvent) => {
    if (event.key !== "ArrowDown") return;
    const first = resultsRef.current?.querySelector<HTMLElement>("button:not([disabled])");
    if (first) {
      event.preventDefault();
      first.focus();
    }
  };
  const onResultsKey = (event: React.KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const all = [...(resultsRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    if (event.key === "ArrowUp" && at === 0) inputRef.current?.focus();
    else all[Math.min(all.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
  };
  // "Thin" rather than "empty": a search over a window the index only half
  // holds is a partial answer whether or not it found something. Judged against
  // `coverage` alone — the recent band — and never against `older`: nights
  // before it are only indexed once someone has looked at them, so a sparse
  // older band is how it is meant to be, not a cold index to apologise for.
  const thin = Boolean(
    data?.coverage && data.coverage.indexed < data.coverage.window * 0.9,
  );

  // Nights before the recent band that the index holds. Said in the footer
  // because it is the one place a person can learn that an old name was looked
  // for in more than four months, and only when there are some: "0 older
  // nights" is not news, and the footer is not where to hold that a day is
  // missing.
  const olderDays = data?.older?.days ?? 0;
  const olderSentence = `Also searched ${olderDays} older ${
    olderDays === 1 ? "night" : "nights"
  } you have browsed${
    data?.older?.oldest && formatOldest(data.older.oldest)
      ? `, back to ${formatOldest(data.older.oldest)}`
      : ""
  }.`;

  // Renders nothing when closed, but this component is not unmounted — HomePage
  // keeps it in the tree — so `query` and `recent` above survive and come back
  // with the panel. Only the children go, which is what re-runs the focus ref
  // on open. `present` rather than `open`, so a close gets to animate first.
  if (!present) return null;

  return (
    createPortal(
      <>
      {desktop && (
        <div
          aria-hidden="true"
          onClick={() => onOpenChange(false)}
          className={cn(
            "fixed inset-0 z-[79] bg-black/60",
            leaving ? "overlay-fade-out" : "overlay-fade-in",
          )}
        />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search events"
        /* Anchored to the TOP of the visual viewport, and that is the whole
           fix rather than a refinement of the last one.

           This was a bottom sheet, and a bottom sheet is the wrong shape for
           anything containing a text field on a phone. The keyboard comes up
           from the bottom, so a panel that grows from the bottom is racing it —
           and every attempt to win that race is arithmetic about how tall the
           keyboard is, which is a number the browser tells you late, changes
           mid-animation, and reports differently on iOS and Android.

           A field pinned to the top of what you can see cannot be covered by
           something that rises from the bottom. There is no race to win. It is
           also what every native mobile search does, for the same reason.

           `top: var(--vv-top)` rather than 0: `position: fixed` is measured
           against the *layout* viewport, and iOS scrolls the visual viewport
           inside it when the keyboard opens. Without that offset the overlay
           stays pinned to a top the user can no longer see. */
        style={{
          top: "var(--vv-top, 0px)",
          height: "var(--vvh, 100dvh)",
        }}
        className={cn(
          "search-panel fixed inset-x-0 z-[80] flex flex-col bg-background",
          leaving ? "overlay-out" : "overlay-in",
        )}
      >
        {/* The safe-area inset *plus* 8px, not `pt-safe` alone. This is now the
            literal top of the screen rather than the top of a panel floating
            above it, so it needs the notch inset — but that inset is 0px on
            most devices, which would leave the field flush against the top
            edge. Both terms are needed and neither is enough. */}
        <div className="gutter flex flex-shrink-0 items-center gap-2 border-b border-border/50 pb-2 pt-[calc(env(safe-area-inset-top)+8px)]">
          <div className="relative flex min-h-[44px] min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-lg border border-border/50 bg-card px-3 py-2">
            {busy ? (
              <Loader className="h-4 w-4 flex-shrink-0 animate-spin text-primary" />
            ) : (
              <Search className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
            )}
            <input
              ref={focusInput}
              value={query}
              onChange={(event) => changeQuery(event.target.value)}
              onKeyDown={onFieldKey}
              type="search"
              inputMode="search"
              enterKeyHint="search"
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="DJs, parties, promoters, venues"
              aria-label="Search events"
              // The browser's own clear button is switched off: `type="search"`
              // draws one of its own, and with ours beside it the field showed
              // two X's side by side. Ours is the one that also refocuses.
              className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/70 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  changeQuery("");
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                // 44px of hit area, with negative margins so the field does not
                // grow around it: the glyph stays 16px.
                className="-my-2 -mr-3 flex h-11 w-11 flex-shrink-0 items-center justify-center text-muted-foreground active:scale-90"
              >
                <X className="h-4 w-4" />
              </button>
            )}
            {/* Progress, never a void: a thin bar along the foot of the field
                while a search is out. The spinner at the left says the same
                thing to anyone looking at the icon. */}
            {busy && enabled && (
              <span
                role="progressbar"
                aria-label="Searching"
                data-search-progress=""
                className="absolute inset-x-0 bottom-0 h-0.5 animate-pulse bg-primary"
              />
            )}
          </div>
          <button
            onClick={() => onOpenChange(false)}
            className="tap-row flex-shrink-0 justify-center rounded-md px-2 text-sm text-muted-foreground transition-smooth active:scale-95 active:text-foreground"
          >
            Cancel
          </button>
        </div>

        {/* pt-2, not py-4. This is the top of the screen with a keyboard under
            it, so the first result should start immediately below the field —
            sixteen pixels of nothing there is sixteen pixels of the one or two
            rows that fit. */}
        <div
          ref={resultsRef}
          onKeyDown={onResultsKey}
          className="gutter min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pb-4 pt-2"
        >
          {/* What you looked for last, above what is on tonight.
              Retyping a DJ's name to check whether anything new was announced
              is the most repeated action this screen has, and it is the one a
              phone keyboard is worst at.

              Chips rather than a list: six of them fit in the height of two
              result rows, and this sits above the night's listings without
              pushing them off the screen. */}
          {!enabled && recent.length > 0 && recentBlock("Recent")}

          {/* Nothing typed yet: show the night being browsed rather than an
              instruction. The placeholder in the field already says what to
              type, and a list you can scroll and tap is a better answer to "I
              opened search" than a sentence about minimum query length.

              Also what stays on screen, dimmed, for the first search of a
              visit: with no earlier answer to hold on to, the panel used to
              empty to a spinner the moment the second letter went in. */}
          {(!enabled || waitingFirst) && browsing.length > 0 && (
            <div
              className={cn("transition-opacity duration-150", waitingFirst && "opacity-60")}
              aria-busy={waitingFirst || undefined}
            >
              <Section title={browsingLabel} events={browsing} onSelect={onSelect} />
            </div>
          )}

          {!enabled && browsing.length === 0 && (
            <p className="px-1 pt-4 text-center text-sm text-muted-foreground">
              Type at least {MIN_QUERY} characters to search NYC listings.
            </p>
          )}

          {error && (
            <p className="px-1 pt-4 text-center text-sm text-destructive">
              {error.message}
            </p>
          )}

          {nothing && (
            <div className="space-y-4 px-1 pt-4 text-center" data-search-none="">
              <div>
                <p className="text-sm text-foreground">No events found</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Nothing matching “{answeredFor}” in the upcoming listings or the last{" "}
                  {spanWords(reached)}.
                </p>
                {/* The difference between "this DJ has no gigs" and "we have not
                    looked at those days yet" is the whole answer, and only one of
                    them is about the DJ. A cold index looks exactly like an empty
                    result from the outside, which is how a working search gets
                    reported as broken. */}
                {thin && (
                  <p className="mt-2 text-[0.6875rem] leading-snug text-muted-foreground/70">
                    The saved index currently holds {data!.coverage!.indexed} of{" "}
                    {data!.coverage!.window} days, so older nights may not be
                    searchable yet. It fills as the app is used.
                  </p>
                )}
              </div>
              {further && <FurtherBack days={further} loading={busy && back !== DEFAULT_BACK} onPress={() => setBack(further)} />}
              {recent.filter((term) => term !== answeredFor).length > 0 &&
                recentBlock("Recent searches", answeredFor)}
            </div>
          )}

          {/* The answer on screen, held while the next one loads. Dimmed and
              marked busy, and not tappable by accident: it is the previous
              search's list, not this one's. */}
          {enabled && hasResults && (
            <div
              data-search-results=""
              aria-busy={stale || undefined}
              className={cn(
                "space-y-4 transition-opacity duration-150",
                stale && "pointer-events-none opacity-60",
              )}
            >
              {/* What the answer covers, quietly. */}
              <p data-search-range="" className="px-1 text-[0.6875rem] text-muted-foreground/80">
                {rangeLine(reached)}
              </p>

              {hasEntities && (
                <section className="space-y-2">
                  {entities.djs.map(({ artist, events }) => (
                    <EntityRow
                      key={`dj-${artist.id || artist.name}`}
                      kind="DJ"
                      name={artist.name}
                      events={events}
                      onOpen={() => onOpenArtist(artist)}
                    />
                  ))}
                  {entities.venues.map(({ name, events }) => (
                    <EntityRow
                      key={`venue-${name}`}
                      kind="Venue"
                      name={name}
                      events={events}
                      onOpen={() => onOpenVenue(name)}
                    />
                  ))}
                </section>
              )}

              <Section title="Upcoming" events={split.exactUpcoming} onSelect={onSelect} />
              <Section title="Past" events={split.exactPast} onSelect={onSelect} />

              {/* Results the server found by forgiving the spelling. They are
                  often what was meant, which is why they are here, and they are
                  not what was typed, which is why they sit apart. */}
              {split.close.length > 0 && (
                <section className="space-y-2" data-close-matches="">
                  <div className="flex items-center gap-3 px-1 pt-1">
                    <span className="h-px flex-1 bg-border/70" />
                    <h3 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">
                      Close matches · {split.close.length}
                    </h3>
                    <span className="h-px flex-1 bg-border/70" />
                  </div>
                  <div className="space-y-2">
                    {split.close.map((event) => (
                      <EventCard key={event.id} event={event} onSelect={onSelect} showDate />
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* Only when there is more to reach, and only ever on a press. */}
          {enabled && hasResults && further && (
            <FurtherBack days={further} loading={busy && back !== DEFAULT_BACK} onPress={() => setBack(further)} />
          )}

          {/* Only shown when the answer really is partial. Once the index
              covers the window there is nothing to disclaim, and a permanent
              "this may be incomplete" teaches people to ignore it. */}
          {(data?.truncated || olderDays > 0) && hasResults && (
            <p className="px-1 pb-2 text-center text-[0.6875rem] text-muted-foreground/60">
              {[
                data?.truncated &&
                  `Searching the next six weeks and the last ${spanWords(reached)}.`,
                olderDays > 0 && olderSentence,
              ]
                .filter(Boolean)
                .join(" ")}
            </p>
          )}
        </div>
      </div>
      </>,
      document.body,
    )
  );
}
