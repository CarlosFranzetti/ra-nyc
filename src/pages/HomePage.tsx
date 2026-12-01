import { FIRST_OPEN_FLYERS } from "@/components/EventThumb";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { addDays, format, isSameDay } from "date-fns";
import { CloudOff } from "lucide-react";
import { DatePicker } from "@/components/DatePicker";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { EventCard } from "@/components/EventCard";
import { ArtistSheet } from "@/components/ArtistSheet";
import { EventDetailsSheet } from "@/components/EventDetailsSheet";
import { EventSkeleton } from "@/components/EventSkeleton";
import { FavouritesSheet } from "@/components/FavouritesSheet";
import { FilterChips } from "@/components/FilterChips";
import { Header } from "@/components/Header";
// Drawer chrome only; Leaflet itself loads a level further down, on first open.
const MapSheet = lazy(() => import("@/components/MapSheet").then((m) => ({ default: m.MapSheet })));
import type { MapFocus } from "@/components/MapSheet";
import { PlayerBar } from "@/components/PlayerBar";
import { SearchSheet } from "@/components/SearchSheet";
import { VenueSheet } from "@/components/VenueSheet";
import { ShortcutsHelp } from "@/components/ShortcutsHelp";
import { SplashScreen } from "@/components/SplashScreen";
import { PaneTarget } from "@/components/ui/drawer";
import { usePlayer } from "@/context/PlayerContext";
import { useTheme } from "@/context/ThemeContext";
import {
  conservativeConnection,
  useEventCacheUpdates,
  isLiveDay,
  useEvents,
  useWarmDayImages,
} from "@/hooks/useEvents";
import { useDesktopShortcuts } from "@/hooks/useDesktopShortcuts";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { applyFilters, filterCounts, type FilterKey } from "@/lib/filters";
import { currentNight } from "@/lib/night";
import { cn } from "@/lib/utils";
import type { Artist, Event } from "@/types/event";

/** The address for an open event: `?e=<id>&d=<night>`. Pushes, so Back works. */
function withEventParams(current: URLSearchParams, event: Event): URLSearchParams {
  const next = new URLSearchParams(current);
  next.set("e", event.id);
  const day = event.date.slice(0, 10);
  if (day) next.set("d", day);
  return next;
}

function clearEventParams(current: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(current);
  next.delete("e");
  next.delete("d");
  return next;
}

const noop = () => {};

export default function HomePage() {
  // The night the app opened on, which before 3:30am is yesterday's date — see
  // `lib/night.ts`. Passed as an initialiser rather than a call so it is
  // evaluated once, on mount, and not on every render.
  const [selectedDate, setSelectedDate] = useState(currentNight);
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [selectedArtist, setSelectedArtist] = useState<Artist | null>(null);
  const [artistOpen, setArtistOpen] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedVenue, setSelectedVenue] = useState<string | null>(null);
  const [venueOpen, setVenueOpen] = useState(false);
  // True while the venue sheet was opened from a search row rather than from an
  // event's venue line, so it must not borrow the selected event's venue id or
  // ticket link — that event may be somewhere else entirely.
  const [venueFromSearch, setVenueFromSearch] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [mapEverOpened, setMapEverOpened] = useState(false);
  const [mapFocus, setMapFocus] = useState<MapFocus | null>(null);
  const [filters, setFilters] = useState<FilterKey[]>([]);
  // Favourites: its own sheet, and the way an artist or venue opened from it is
  // told apart from one opened from an event (where the event is underneath).
  const [favsOpen, setFavsOpen] = useState(false);
  const [artistFromFavs, setArtistFromFavs] = useState(false);
  const [venueFromFavs, setVenueFromFavs] = useState<{ id: string | null } | null>(null);

  // Desktop: the detail pane is a column of the page and the sheets draw into
  // it. `paneEl` is that column; the sheets find it through `PaneTarget`.
  const desktop = useIsDesktop();
  const [paneEl, setPaneEl] = useState<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const { toggle: togglePlay } = usePlayer();
  const [params, setParams] = useSearchParams();

  // The map is the pane's resting state on desktop, so "open the map" there
  // means "put everything else away"; on the phone it is a sheet as before.
  const openMap = (focus: MapFocus | null) => {
    setMapFocus(focus);
    if (desktop) {
      setSheetOpen(false);
      setArtistOpen(false);
      setVenueOpen(false);
      setFavsOpen(false);
      if (params.has("e")) setParams((p) => clearEventParams(p));
      return;
    }
    setMapEverOpened(true);
    setMapOpen(true);
  };

  const { layoutDensity } = useTheme();
  const dateString = format(selectedDate, "yyyy-MM-dd");
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = useEvents(dateString);

  /**
   * Back to tonight, reloaded — the logo's double-tap.
   *
   * Invalidate first, then select. The night's query is either active (you
   * are already on tonight, so this refetches it in place) or not (you were
   * elsewhere, so it is marked stale and the switch below mounts an observer
   * that fetches because it is stale). Either way the list you land on is the
   * one RA has now, not the one the cache had an hour ago — which is the
   * difference between "go to today" and "what is on tonight". Re-read from
   * the clock rather than remembered: past 3:30am tonight is a different day
   * from the one the app opened on.
   */
  const queryClient = useQueryClient();
  const goToTonight = useCallback(() => {
    const tonight = currentNight();
    void queryClient.invalidateQueries({
      queryKey: ["events", format(tonight, "yyyy-MM-dd")],
      exact: true,
    });
    // Keep the same Date object when already on tonight: a new one is a new
    // value to React, and the rail's effect would smooth-scroll to the chip
    // it is already on.
    setSelectedDate((current) => (isSameDay(current, tonight) ? current : tonight));
    // The document is the scroller (the header is `sticky` against it), so
    // this is the right call; nothing sets `scroll-behavior`, so it is a jump.
    window.scrollTo({ top: 0 });
    // On desktop the list is its own scroller instead.
    listRef.current?.scrollTo({ top: 0 });
  }, [queryClient]);

  // Take the answer when the service worker says a day it served from cache has
  // since changed — what stops a night you looked at last week coming back from
  // disk missing everything announced since. (The opening scan of the coming
  // week is gone: nothing is fetched until the listener shows they want it.)
  useEventCacheUpdates();

  // Re-keying the list on date change restarts the stagger animation, so a new
  // day animates in rather than swapping silently.
  const listKey = dateString;

  useEffect(() => {
    if (!isLoading && data) {
      const timer = setTimeout(() => setShowSplash(false), 500);
      return () => clearTimeout(timer);
    }
    // Never strand the user behind the splash if the first fetch fails.
    if (error) setShowSplash(false);
    return undefined;
  }, [isLoading, data, error]);

  // Stable, or memoising EventCard achieves nothing — a fresh function
  // reference each render invalidates every card.
  const handleEventSelect = useCallback(
    (event: Event) => {
      setSelectedEvent(event);
      setSheetOpen(true);
      setVenueFromSearch(false);
      // One layer at the event's level at a time: opened from Favourites, the
      // event replaces the list rather than stacking with it.
      setFavsOpen(false);
      if (desktop) {
        // A new event replaces whatever was stacked over the last one, or the
        // artist you were reading would sit on top of the event you just chose.
        setArtistOpen(false);
        setVenueOpen(false);
        setParams((p) => withEventParams(p, event));
      }
    },
    [desktop, setParams],
  );

  const closeEvent = useCallback(() => {
    setSheetOpen(false);
    if (desktop) {
      setArtistOpen(false);
      setVenueOpen(false);
      setParams((p) => clearEventParams(p));
    }
  }, [desktop, setParams]);

  // A grid rather than `space-y`, because on a wide screen the same list has to
  // become two and then three columns — and `space-y` only knows about the
  // vertical gaps between siblings in one flow.
  const listClass = cn(
    // `desk:grid-cols-1`: on desktop the list is one readable column beside the
    // detail pane, not a stretched grid.
    "grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 desk:grid-cols-1",
    // Tight's gap is 5% of a card, not 5% more of the gap it had.
    //
    // The first pass at "5% more space between events" multiplied the gap
    // itself by 1.05, which is the literal reading and a useless one: the gap
    // at Tight was 1.79px, so the change was nine hundredths of a pixel and
    // rounded away to nothing on screen. A percentage is only meaningful
    // against something you can see, and the thing being spaced is an event
    // row — 89px at this density — so 5% of that is 4.5px.
    //
    // Still clearly the tightest rung: Default's gap is 6px and Airy's is 12.
    // What it stops is cards abutting closely enough to read as one block,
    // which is what under two pixels was doing.
    //
    // Literal px, like the flyer and the icons, rather than the density-scaled
    // scale: this is a correction *to* what the scale produced at Tight, so
    // running it back through the scale would undo it.
    layoutDensity === "tight" && "gap-[4.5px]",
    layoutDensity === "default" && "gap-2",
    layoutDensity === "airy" && "gap-3",
  );

  // The horizontal margin is `.gutter` — one constant for every band on the
  // page, see index.css. Density still owns the space *below* the list, which
  // is air rather than frame.
  const padX = "gutter";

  const mainPadding = cn(
    "gutter",
    layoutDensity === "tight" && "pb-4",
    layoutDensity === "default" && "pb-6",
    layoutDensity === "airy" && "pb-8",
  );

  const allEvents = useMemo(() => data?.events ?? [], [data?.events]);

  /**
   * Pull the night's flyers into cache, five at a time, as soon as the day
   * lands — so the list stops assembling itself under your thumb as you scroll.
   * See `useWarmDayImages`.
   *
   * `allEvents`, not `visibleEvents`: the filter chips are a view of the same
   * night, and flipping to Low-key should not be the moment a dozen flyers
   * start loading. Warming the whole day once costs the same requests in total
   * and makes every filter instant.
   *
   * An empty list for a night outside the live window — one reached through the
   * calendar, up to five years back. It is looked at once, and sixty flyers
   * fetched for it would be sixty requests (and, behind them, cache entries
   * that push out the flyers of the nights people actually keep opening). The
   * cards still load theirs lazily, as they do on any day.
   */
  const flyerUrls = useMemo(
    () =>
      isLiveDay(dateString) ? allEvents.map((event) => event.imageUrl) : [],
    [allEvents, dateString],
  );
  useWarmDayImages(flyerUrls);
  const visibleEvents = useMemo(
    () => applyFilters(allEvents, filters),
    [allEvents, filters],
  );
  // Another day's numbers are not this day's: while the previous list is held
  // on screen as a placeholder the chips count nothing.
  const counts = useMemo(
    () => filterCounts(isPlaceholderData ? [] : allEvents, filters),
    [allEvents, filters, isPlaceholderData],
  );

  const toggleFilter = useCallback((key: FilterKey) => {
    setFilters((current) =>
      current.includes(key) ? current.filter((k) => k !== key) : [...current, key],
    );
  }, []);

  // The address follows the pane, on desktop only. `?e=<id>&d=<day>` names the
  // open event and its night; the phone never reads or writes it, so a phone
  // behaves exactly as it did. Back and Forward walk through the events you
  // opened, because selecting pushes an entry (see `withEventParams`).
  const urlEventId = desktop ? params.get("e") : null;
  const urlDay = desktop ? params.get("d") : null;
  // What the address asked for and the night has not yet produced.
  const [wantedId, setWantedId] = useState<string | null>(null);
  const handledUrl = useRef<string | null | undefined>(undefined);
  const selectedRef = useRef(selectedEvent);
  selectedRef.current = selectedEvent;
  // Acts on the address *changing*, never on its value alone. React Router
  // commits a navigation a render after the click that caused it, so reacting
  // to "the address says no event" would close an event in the frame between
  // opening it and the address catching up.
  useEffect(() => {
    if (!desktop) {
      handledUrl.current = undefined;
      return;
    }
    const previous = handledUrl.current;
    handledUrl.current = urlEventId;
    if (previous === urlEventId) return;
    if (!urlEventId) {
      // Back past the first selection: nothing is selected any more.
      setSheetOpen(false);
      setArtistOpen(false);
      setVenueOpen(false);
      setWantedId(null);
      return;
    }
    if (selectedRef.current?.id === urlEventId) {
      setSheetOpen(true);
      return;
    }
    // A link to another night: go there, and the event arrives with its list.
    if (urlDay && /^\d{4}-\d{2}-\d{2}$/.test(urlDay) && urlDay !== dateString) {
      setSelectedDate(new Date(`${urlDay}T12:00:00`));
    }
    setWantedId(urlEventId);
  }, [desktop, urlEventId, urlDay, dateString]);
  useEffect(() => {
    if (!wantedId) return;
    const found = allEvents.find((e) => e.id === wantedId);
    if (!found) return;
    setWantedId(null);
    setArtistOpen(false);
    setVenueOpen(false);
    setSelectedEvent(found);
    setSheetOpen(true);
  }, [wantedId, allEvents]);

  // The list is its own scroller on desktop, so a new night starts at its top.
  useEffect(() => {
    if (desktop) listRef.current?.scrollTo({ top: 0 });
  }, [desktop, dateString]);

  useDesktopShortcuts({
    enabled: desktop,
    listRef,
    searchOpen,
    helpOpen,
    onSearch: () => setSearchOpen(true),
    onHelp: () => setHelpOpen((open) => !open),
    onCloseHelp: () => setHelpOpen(false),
    onDay: (delta) => setSelectedDate((current) => addDays(current, delta)),
    onTogglePlay: togglePlay,
    // Escape peels one layer: the venue or the DJ first, then the event.
    onEscape: () => {
      if (venueOpen) setVenueOpen(false);
      else if (artistOpen) setArtistOpen(false);
      else if (favsOpen) setFavsOpen(false);
      else if (sheetOpen) closeEvent();
      else return false;
      return true;
    },
  });

  const hasEvents = allEvents.length > 0;
  // The worker's answer for a night it never saved and cannot fetch is an empty
  // `stale` 200, which is "we do not know", not "nothing is on". Said as such.
  const unavailable = Boolean(data?.stale && allEvents.length === 0 && !isPlaceholderData);
  const isEmpty = Boolean(data && allEvents.length === 0) && !unavailable;
  const dayLabel = format(selectedDate, "EEE, MMM d");
  // A filtered-to-nothing night is not an empty night, and saying "no events"
  // there would be a lie the user can't undo without guessing why.
  const filteredOut = hasEvents && visibleEvents.length === 0;

  // A phone asking to save data gets only what is on screen, as before.
  const firstOpenFlyers = conservativeConnection() ? 0 : FIRST_OPEN_FLYERS;

  return (
    <>
      <SplashScreen isVisible={showSplash} />

      {/* pb-[var(--player-h)]: the transport is fixed, so without this the last
          card sits underneath it. The variable is 0px when nothing is playing. */}
      {/* No swipe-to-change-day. It competed with scrolling the listings and
          with dragging the date rail, and losing a day under your thumb
          mid-scroll is a worse failure than an extra tap. The rail is the way
          to move between days now, and it is draggable. */}
      <PaneTarget value={desktop ? paneEl : null}>
      {/* `desk:` turns the page into a fixed frame — header, then the list
          column and the detail pane side by side — and the two columns scroll
          on their own. On the phone these classes do not apply and the page is
          the one document it always was. */}
      <div className="min-h-screen bg-background pb-[var(--player-h)] desk:flex desk:h-dvh desk:min-h-0 desk:flex-col desk:overflow-hidden">
        <Header
          selectedDate={selectedDate}
          onDateChange={setSelectedDate}
          onToday={goToTonight}
          onSearchClick={() => setSearchOpen(true)}
          onFavourites={() => setFavsOpen((open) => !open)}
          favouritesOpen={favsOpen}
          // The count the caption alternates to. Filtered, because it answers
          // "how many am I looking at" rather than "how many exist".
          eventCount={isPlaceholderData ? 0 : visibleEvents.length}
          onShortcuts={() => setHelpOpen(true)}
        />

        <div className="desk:grid desk:min-h-0 desk:flex-1 desk:grid-cols-[var(--desk-list-w)_minmax(0,1fr)]">
        <div ref={listRef} data-desk-list="" className="desk:min-h-0 desk:overflow-y-auto desk:overscroll-contain">
        {/* One sticky band on desktop: the rail and the chips stay put while the
            list scrolls under them. */}
        <div data-desk-band="" className="desk:sticky desk:top-0 desk:z-10 desk:bg-background/95 desk:backdrop-blur-md">

        {/* Just the rail now.
            The caption that used to sit above it — the date, a rule, the event
            count — is gone, and both halves of it live in the header, where
            they take turns in one slot. That row cost about twenty-four pixels
            of the screen to carry one line of small text. Nothing was dropped;
            it was re-housed, and the listings start a row earlier for it. */}
        <div className="border-b border-border/50 pb-1 pt-1">
          <div className="shell">
            <DatePicker selectedDate={selectedDate} onDateChange={setSelectedDate} />
          </div>
        </div>

        {/* Always drawn: the Map chip is the door to the map and must not
            depend on the night having events. */}
        {(
          <div className={cn("shell flex items-center justify-between gap-2 py-1.5", padX)}>
            <FilterChips
              active={filters}
              counts={counts}
              onToggle={toggleFilter}
              showFilters={hasEvents}
              onMap={() => openMap(null)}
            />

            {/* Saying so matters more than it looks: without it, listings that
                are hours old are indistinguishable from listings that are
                current, and the app would be confidently wrong about tonight. */}
            {data?.stale && (
              <span className="flex flex-shrink-0 items-center gap-1 text-[0.6875rem] text-muted-foreground/70">
                <CloudOff className="h-3 w-3" />
                Saved listings
              </span>
            )}
          </div>
        )}
        </div>

        <main className={cn("shell", mainPadding)}>
          <div
            className={cn(
              "transition-opacity duration-150",
              // The previous night, held while this one loads, is dimmed and
              // inert: it must not read as, or be tappable as, the new day.
              (isFetching && !isLoading) || isPlaceholderData
                ? "opacity-60"
                : "opacity-100",
              isPlaceholderData && "pointer-events-none",
            )}
            aria-busy={isPlaceholderData || undefined}
          >
            {error || unavailable ? (
              <ErrorState
                onRetry={() => void refetch()}
                detail={error ? error.message : undefined}
                retrying={isFetching}
                day={dayLabel}
                offline={typeof navigator !== "undefined" && navigator.onLine === false}
              />
            ) : isEmpty ? (
              <EmptyState selectedDate={selectedDate} tonight={currentNight()} onPick={setSelectedDate} />
            ) : filteredOut ? (
              <div className="py-10 text-center">
                <p className="text-sm text-muted-foreground">
                  Nothing tonight matches those filters.
                </p>
                <button
                  type="button"
                  onClick={() => setFilters([])}
                  className="mt-2 text-xs text-primary underline underline-offset-4"
                >
                  Clear filters
                </button>
              </div>
            ) : hasEvents ? (
              <div key={listKey} className={cn(listClass, "stagger-animation")}>
                {visibleEvents.map((event, i) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    onSelect={handleEventSelect}
                    selected={desktop && sheetOpen && selectedEvent?.id === event.id}
                    preload={i < firstOpenFlyers}
                  />
                ))}
              </div>
            ) : (
              <div className={cn(listClass, "stagger-animation")}>
                {Array.from({ length: 6 }, (_, i) => (
                  <EventSkeleton key={i} />
                ))}
              </div>
            )}
          </div>
        </main>
        </div>

        {/* The detail pane. Empty of its own: the map is its resting state and
            the event, the DJ and the venue are layers drawn over it. What shows
            here is only what is behind them while the map's chunk loads. */}
        {desktop && (
          <aside
            ref={setPaneEl}
            aria-label="Details"
            data-desk-pane=""
            className="relative isolate min-h-0 overflow-hidden border-l border-border/50 bg-card/30"
          >
            <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
              Pick an event to see it here.
            </p>
          </aside>
        )}
        </div>

        <EventDetailsSheet
          event={selectedEvent}
          open={sheetOpen}
          onOpenChange={(next) => (next ? setSheetOpen(true) : closeEvent())}
          onSelectArtist={(artist) => {
            setSelectedArtist(artist);
            setArtistFromFavs(false);
            setArtistOpen(true);
          }}
          onSelectVenue={(venue) => {
            setVenueFromSearch(false);
            setSelectedVenue(venue);
            setVenueFromFavs(null);
            setVenueOpen(true);
          }}
        />

        <FavouritesSheet
          open={favsOpen}
          onOpenChange={setFavsOpen}
          events={allEvents}
          selectedDate={selectedDate}
          onOpenEvent={(event, day) => {
            // A saved event may belong to another night; the listing follows it,
            // as it does for a search result.
            if (day && day !== dateString) setSelectedDate(new Date(`${day}T12:00:00`));
            handleEventSelect(event);
          }}
          onOpenArtist={(artist) => {
            setSelectedArtist(artist);
            setArtistFromFavs(true);
            setArtistOpen(true);
          }}
          onOpenVenue={(venue) => {
            setVenueFromSearch(false);
            setSelectedVenue(venue.name);
            setVenueFromFavs({ id: venue.id });
            setVenueOpen(true);
          }}
        />

        {/* Stacked over the event, like the artist sheet — dismissing returns
            to the event rather than to the listings. */}
        {(mapEverOpened || desktop) && (
          <Suspense fallback={null}>
            <MapSheet
              // On desktop the map is the pane's floor and never closes.
              open={desktop ? true : mapOpen}
              onOpenChange={desktop ? noop : setMapOpen}
              tonight={data?.events ?? []}
              focus={mapFocus}
              onShowEvent={handleEventSelect}
            />
          </Suspense>
        )}
        <VenueSheet
          venue={selectedVenue}
          // Taken from the event rather than threaded through onSelectVenue:
          // this sheet is only ever opened from the venue line of the event
          // that is already selected, so the two cannot disagree. Null for
          // anything that came from the saved index, which has no venue ids.
          // A venue opened from search or from Favourites is not the selected
          // event's venue: it must not borrow that event's id or ticket link.
          venueId={venueFromFavs ? venueFromFavs.id : venueFromSearch ? null : (selectedEvent?.venue.id ?? null)}
          ticketsUrl={venueFromFavs || venueFromSearch ? null : (selectedEvent?.url ?? null)}
          open={venueOpen}
          onOpenChange={setVenueOpen}
          onSeeOnMap={(v) => { setVenueOpen(false); openMap(v); }}
        />

        {/* Stacked above the event sheet, which stays open underneath so
            dismissing returns to it with its scroll position intact. */}
        <ArtistSheet
          artist={selectedArtist}
          open={artistOpen}
          onOpenChange={setArtistOpen}
          from={artistFromFavs ? "favourites" : "event"}
          autoplay={!artistFromFavs}
        />

        {/* Picking a result jumps the listings to that night and opens it,
            rather than opening a third stacked sheet — so you land back in the
            normal flow with the day around it for context. */}
        <SearchSheet
          open={searchOpen}
          onOpenChange={setSearchOpen}
          // The whole night, not `visibleEvents`: the chip filters belong to
          // the listings screen, and silently carrying them into search would
          // hide events from a list that has not been told it is filtered.
          browsing={allEvents}
          browsingLabel={format(selectedDate, "EEE, MMM d")}
          // A DJ or venue row: the search puts itself away and the same sheet
          // the event's lineup chips and venue line open takes its place.
          // Reopening search lands back on the same results.
          onOpenArtist={(artist) => {
            setSearchOpen(false);
            setArtistFromFavs(false);
            setSelectedArtist(artist);
            setArtistOpen(true);
          }}
          onOpenVenue={(name) => {
            setSearchOpen(false);
            setVenueFromFavs(null);
            setVenueFromSearch(true);
            setSelectedVenue(name);
            setVenueOpen(true);
          }}
          onSelect={(event) => {
            setSearchOpen(false);
            const day = event.date.slice(0, 10);
            if (day) setSelectedDate(new Date(`${day}T12:00:00`));
            handleEventSelect(event);
          }}
        />

        {helpOpen && <ShortcutsHelp onClose={() => setHelpOpen(false)} />}

        {/* Docked to the bottom, over everything. Renders nothing until
            something is playing.

            Portalled to <body>, and this is load-bearing. The app is wrapped in
            `vaul-drawer-wrapper` so the page recedes behind an open sheet (see
            App.tsx), and vaul does that with a `transform` on the wrapper. A
            transformed ancestor becomes the containing block for `position:
            fixed` descendants — so the transport, left inside, stopped being
            pinned to the viewport and started scaling and sliding with the
            page. It was still on screen, which is why this is worth a comment
            rather than being obvious: it had simply moved out from under the
            thumb, and the suite caught it as "transport is tappable over an
            open sheet".

            Same trap as the hidden screen and `contain: paint` in Header.tsx.
            Anything that must measure itself against the window has to be
            outside both. */}
        {createPortal(<PlayerBar />, document.body)}
      </div>
      </PaneTarget>
    </>
  );
}
