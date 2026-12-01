import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  MapPin,
  Pause,
  Play,
  Star,
} from "lucide-react";
import { Drawer, DrawerContent, DrawerTitle, PanelBack } from "@/components/ui/drawer";
import { FavouriteStar } from "@/components/FavouriteStar";
import { fetchPlaces } from "@/components/VenueSheet";
import { LyftMark, UberMark } from "@/components/RideMarks";
import { usePlayer } from "@/context/PlayerContext";
import { useFavourites } from "@/hooks/useFavourites";
import { hostOf, outbound } from "@/lib/analytics";
import {
  countFavourites,
  favouriteToEvent,
  favouriteToSet,
  listFavourites,
  type FavArtist,
  type FavEvent,
  type FavSet,
  type FavVenue,
} from "@/lib/favourites";
import { formatDuration } from "@/lib/formatDuration";
import { formatEventDay } from "@/lib/formatEventDay";
import { formatTime } from "@/lib/formatTime";
import { currentNight, isTonight } from "@/lib/night";
import { loadRecent } from "@/lib/recentSearches";
import {
  buildItinerary,
  describeLeg,
  hasSignals,
  suggestForNight,
  type Itinerary,
  type Preferences,
} from "@/lib/suggestions";
import { cn } from "@/lib/utils";
import { PROVIDER_LABELS } from "@/types/artist";
import type { Artist, Event } from "@/types/event";

interface FavouritesSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The selected night's listings, already loaded. Suggestions come from these and nothing else. */
  events: Event[];
  selectedDate: Date;
  /** Opens an event; `day` is the night it belongs to, so the listing can follow. */
  onOpenEvent: (event: Event, day?: string) => void;
  onOpenArtist: (artist: Artist) => void;
  onOpenVenue: (venue: { id: string | null; name: string }) => void;
}

function SectionLabel({ children, count }: { children: React.ReactNode; count?: number }) {
  return (
    <h3 className="flex items-baseline gap-2 px-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
      {count !== undefined && <span className="font-normal tabular-nums">{count}</span>}
    </h3>
  );
}

/** More than this is a list to scroll, not a suggestion. */
const MAX_SHOWN = 8;

const ROW = "flex min-w-0 flex-1 items-center gap-3 px-3 text-left active:bg-accent";
const CARD = "divide-y divide-border/50 overflow-hidden rounded-lg border border-border/50 bg-card";

/** Reading localStorage can throw (private mode); a missing list is an empty one. */
function recentSearches(): string[] {
  try {
    return loadRecent(window.localStorage);
  } catch {
    return [];
  }
}

function listedWhen(fav: FavEvent): string {
  const start = fav.startTime ? formatTime(fav.startTime) : "";
  return [formatEventDay(fav.date), start, fav.venueName].filter(Boolean).join(" · ");
}

/**
 * Everything the listener has starred, and a night worked out from it.
 *
 * A sheet on the phone and a layer in the detail pane on desktop, like the
 * event, the DJ and the venue. In order: "Tonight for you" and the night out
 * (computed from the stars, the recent searches and the listings already on
 * screen: see `lib/suggestions`), then the saved events, DJs, venues and sets,
 * then a way to take the list out and bring it back.
 *
 * Nothing here is fetched on spec. The one request it can make is the venue
 * file, `/places/venues.json`, which the map and the venue sheet already read
 * under the same query key, and only when two or more things have been
 * suggested and the distances between them are about to be shown.
 */
export function FavouritesSheet({
  open,
  onOpenChange,
  events,
  selectedDate,
  onOpenEvent,
  onOpenArtist,
  onOpenVenue,
}: FavouritesSheetProps) {
  const favourites = useFavourites();
  const { doc } = favourites;
  const [pastShown, setPastShown] = useState(false);

  const savedEvents = useMemo(() => listFavourites(doc, "events"), [doc]);
  const savedArtists = useMemo(() => listFavourites(doc, "artists"), [doc]);
  const savedVenues = useMemo(() => listFavourites(doc, "venues"), [doc]);
  const savedSets = useMemo(() => listFavourites(doc, "sets"), [doc]);
  const total = countFavourites(doc);

  // Upcoming first, soonest at the top; the past below, newest first, folded.
  const today = format(currentNight(), "yyyy-MM-dd");
  const { upcoming, past } = useMemo(() => {
    const byStart = (a: FavEvent, b: FavEvent) =>
      a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime);
    return {
      upcoming: savedEvents.filter((e) => e.date >= today).sort(byStart),
      past: savedEvents.filter((e) => e.date < today).sort((a, b) => byStart(b, a)),
    };
  }, [savedEvents, today]);

  // Re-read each time the sheet opens: searches are made in another sheet.
  const searches = useMemo(() => (open ? recentSearches() : []), [open]);
  const prefs = useMemo<Preferences>(
    () => ({ artists: savedArtists, venues: savedVenues, events: savedEvents, searches }),
    [savedArtists, savedVenues, savedEvents, searches],
  );
  const signals = hasSignals(prefs);
  const suggestions = useMemo(() => suggestForNight(events, prefs), [events, prefs]);

  // The venue file is only needed to put distances on the night out, so it is
  // only asked for when there is a night out to measure. Same key and shape as
  // the map and the venue sheet: whichever opens first pays for the rest.
  const wantsPlaces = open && suggestions.length >= 2;
  const places = useQuery({
    queryKey: ["places", "venues"],
    queryFn: fetchPlaces,
    enabled: wantsPlaces,
    staleTime: 24 * 60 * 60 * 1000,
    retry: 0,
  });
  const placesSettled = places.isSuccess || places.isError;
  const night = useMemo<Itinerary | null>(
    () => (wantsPlaces && placesSettled ? buildItinerary(suggestions, places.data?.items) : null),
    [wantsPlaces, placesSettled, suggestions, places.data],
  );

  const heading = isTonight(selectedDate) ? "Tonight for you" : `For you · ${format(selectedDate, "EEE, MMM d")}`;

  // ── sets: play through the existing player, no second implementation ──────
  const { playSets, playNext, queue, toggle, isCurrent, playing } = usePlayer();
  const playSaved = (fav: FavSet) => {
    const set = favouriteToSet(fav);
    if (isCurrent(set.id)) return toggle();
    return queue.length > 0 ? playNext(set, fav.artistName) : playSets([set], 0, fav.artistName);
  };

  // ── export and import ─────────────────────────────────────────────────────
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pasted, setPasted] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(favourites.exportText());
      setNote({ text: "Copied. Paste it into Import on another phone." });
    } catch {
      setNote({ text: "This browser would not copy. Use Save as a file instead.", bad: true });
    }
  };
  const saveFile = () => {
    const blob = new Blob([favourites.exportText()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "ra-nyc-favourites.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    setNote({ text: "Saved as ra-nyc-favourites.json." });
  };
  const runImport = (text: string) => {
    const result = favourites.importText(text);
    if (result.ok) {
      setPasted("");
      setNote({ text: result.added > 0 ? `Added ${result.added}.` : "Nothing new in that file." });
    } else {
      setNote({ text: result.error, bad: true });
    }
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange} scaleBackground={false} panel>
      <DrawerContent paneLevel={1} className="h-[calc(88dvh_-_var(--player-h))] max-h-[calc(88dvh_-_var(--player-h))]">
        <div className="gutter flex flex-shrink-0 items-center gap-2 border-b border-border/50 pb-3 pt-1">
          <PanelBack label="Back" />
          <Star className="h-4 w-4 flex-shrink-0 text-primary" aria-hidden="true" />
          <DrawerTitle className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">
            Favourites
          </DrawerTitle>
        </div>

        <div data-favourites-scroll="" className="gutter min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain py-4">
          {favourites.notSaved && (
            <p role="alert" className="rounded-lg border border-border/60 bg-card p-3 text-xs text-muted-foreground">
              This browser would not keep your favourites, so they will be gone when you close the app. Private browsing
              does that.
            </p>
          )}

          {/* ── Tonight for you ─────────────────────────────────────────── */}
          <section data-favourites-section="tonight" className="space-y-2">
            <SectionLabel>{heading}</SectionLabel>
            {!signals ? (
              <p className="px-1 text-sm text-muted-foreground">Suggestions appear once something is starred.</p>
            ) : suggestions.length === 0 ? (
              <p className="px-1 text-sm text-muted-foreground">
                Nothing on this night matches what you have starred or searched for.
              </p>
            ) : (
              <ul className={CARD}>
                {suggestions.slice(0, MAX_SHOWN).map((s) => (
                  <li key={s.event.id} className="flex items-stretch">
                    <button
                      type="button"
                      data-suggestion={s.event.id}
                      onClick={() => onOpenEvent(s.event)}
                      className={cn(ROW, "min-h-[56px] py-2")}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">{s.event.title}</span>
                        <span className="block truncate text-xs text-venue">
                          {s.event.venue.name}
                          {s.event.startTime && (
                            <span className="text-muted-foreground"> · {formatTime(s.event.startTime)}</span>
                          )}
                        </span>
                        <span data-reason="" className="block truncate text-[0.6875rem] text-muted-foreground">
                          {s.line}
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/60" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* ── A night out ─────────────────────────────────────────────── */}
          {night && (
            <section data-favourites-section="night-out" className="space-y-2">
              <SectionLabel>A night out</SectionLabel>
              <p className="px-1 text-xs text-muted-foreground">
                Times are RA&apos;s listed times. Distances are straight lines, so a ride is longer.
              </p>
              <ol className="space-y-0">
                {night.stops.map((stop, i) => {
                  const leg = night.legs[i];
                  const next = night.stops[i + 1];
                  const end = stop.event.endTime ? formatTime(stop.event.endTime) : "";
                  return (
                    <li key={stop.event.id} data-stop={stop.event.id}>
                      <button
                        type="button"
                        onClick={() => onOpenEvent(stop.event)}
                        className="flex min-h-[64px] w-full items-center gap-3 rounded-lg border border-border/50 bg-card px-3 py-2 text-left active:bg-accent"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
                        >
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs tabular-nums text-muted-foreground">
                            {formatTime(stop.event.startTime)}
                            {end && ` – ${end}`}
                          </span>
                          <span className="block truncate text-sm font-medium text-foreground">{stop.event.title}</span>
                          <span className="block truncate text-xs text-venue">{stop.event.venue.name}</span>
                          <span className="block truncate text-[0.6875rem] text-muted-foreground">{stop.line}</span>
                        </span>
                      </button>
                      {leg && next && (
                        <div data-leg="" className="flex items-center gap-2 py-1 pl-6 pr-1">
                          <span className="min-w-0 flex-1 text-xs text-muted-foreground">
                            <span aria-hidden="true">↓ </span>
                            {describeLeg(leg)}
                            {!next.rides.precise && (
                              <span className="block text-[0.6875rem]">
                                No verified location for {next.event.venue.name}: the ride app opens with its name.
                              </span>
                            )}
                          </span>
                          <a
                            href={next.rides.uber}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Uber to ${next.event.venue.name}`}
                            onClick={() => outbound("uber", { from: "night-out" })}
                            className="press flex min-h-[44px] min-w-[64px] items-center justify-center rounded-lg border border-border/50 bg-background px-3 text-[0.6875rem] font-medium"
                          >
                            <UberMark className="h-3.5 w-auto" />
                          </a>
                          <a
                            href={next.rides.lyft}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Lyft to ${next.event.venue.name}`}
                            onClick={() => outbound("lyft", { from: "night-out" })}
                            className="press flex min-h-[44px] min-w-[64px] items-center justify-center rounded-lg border border-border/50 bg-background px-3 text-[0.6875rem] font-medium"
                          >
                            <LyftMark className="h-3.5 w-auto" />
                          </a>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          )}

          {total === 0 && (
            <p data-favourites-empty="" className="px-1 text-sm text-muted-foreground">
              Favourites are for planning a night out: star an event, a DJ, a venue or a set and it is kept here, on this
              phone only.
            </p>
          )}

          {/* ── Events ──────────────────────────────────────────────────── */}
          {savedEvents.length > 0 && (
            <section data-favourites-section="events" className="space-y-2">
              <SectionLabel count={savedEvents.length}>Events</SectionLabel>
              {upcoming.length > 0 && (
                <ul className={CARD}>
                  {upcoming.map((fav) => (
                    <EventRow key={fav.id} fav={fav} onOpen={() => onOpenEvent(favouriteToEvent(fav), fav.date)} />
                  ))}
                </ul>
              )}
              {past.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setPastShown((v) => !v)}
                    aria-expanded={pastShown}
                    className="tap-row gap-1 px-1 text-xs font-medium text-muted-foreground active:text-foreground"
                  >
                    {pastShown ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    Past ({past.length})
                  </button>
                  {pastShown && (
                    <ul className={cn(CARD, "opacity-60")}>
                      {past.map((fav) => (
                        <EventRow key={fav.id} fav={fav} onOpen={() => onOpenEvent(favouriteToEvent(fav), fav.date)} />
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
          )}

          {/* ── DJs ─────────────────────────────────────────────────────── */}
          {savedArtists.length > 0 && (
            <section data-favourites-section="artists" className="space-y-2">
              <SectionLabel count={savedArtists.length}>DJs</SectionLabel>
              <ul className={CARD}>
                {savedArtists.map((fav) => (
                  <ArtistRow key={fav.id || fav.name} fav={fav} onOpen={() => onOpenArtist({ id: fav.id, name: fav.name })} />
                ))}
              </ul>
            </section>
          )}

          {/* ── Venues ──────────────────────────────────────────────────── */}
          {savedVenues.length > 0 && (
            <section data-favourites-section="venues" className="space-y-2">
              <SectionLabel count={savedVenues.length}>Venues</SectionLabel>
              <ul className={CARD}>
                {savedVenues.map((fav) => (
                  <VenueRow key={fav.id ?? fav.name} fav={fav} onOpen={() => onOpenVenue({ id: fav.id, name: fav.name })} />
                ))}
              </ul>
            </section>
          )}

          {/* ── Sets ────────────────────────────────────────────────────── */}
          {savedSets.length > 0 && (
            <section data-favourites-section="sets" className="space-y-2">
              <SectionLabel count={savedSets.length}>Sets</SectionLabel>
              <ul className={CARD}>
                {savedSets.map((fav) => {
                  const live = isCurrent(fav.id);
                  const provider = PROVIDER_LABELS[fav.provider];
                  return (
                    <li key={`${fav.provider}:${fav.id}`} data-set={fav.id} className="flex items-center gap-1 pr-1">
                      <button
                        type="button"
                        onClick={() => playSaved(fav)}
                        aria-pressed={live}
                        aria-label={live && playing ? `Pause ${fav.title}` : `Play ${fav.title}`}
                        className="tap flex-shrink-0 self-start"
                      >
                        <span
                          className={cn(
                            "flex h-8 w-8 items-center justify-center rounded-full",
                            live ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground",
                          )}
                        >
                          {live && playing ? <Pause className="h-[18px] w-[18px]" /> : <Play className="h-[18px] w-[18px]" />}
                        </span>
                      </button>
                      <div className="min-w-0 flex-1 py-1.5">
                        <p className="truncate text-sm text-foreground">{fav.title}</p>
                        <p className="truncate text-[0.6875rem] text-muted-foreground">
                          {[fav.artistName, provider, formatDuration(fav.duration)].filter(Boolean).join(" · ")}
                        </p>
                        {/* The set's own page, where one tap on SoundCloud's heart
                            is a real like. A plain link: this app never talks to
                            SoundCloud as the listener. */}
                        <a
                          href={fav.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => outbound("artist-link", { host: hostOf(fav.url), from: "favourites" })}
                          className="flex min-h-[44px] items-center gap-1 text-xs font-medium text-primary active:opacity-70"
                        >
                          Open in {provider}
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      </div>
                      <FavouriteStar
                        name={fav.title}
                        on
                        onToggle={() => favourites.remove("sets", { provider: fav.provider, id: fav.id })}
                        className="self-start"
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* ── Take it with you ────────────────────────────────────────── */}
          <section data-favourites-section="backup" className="space-y-3">
            <SectionLabel>Back up or move your favourites</SectionLabel>
            <p className="px-1 text-xs text-muted-foreground">
              They live on this phone only. Export them as text or a file to keep a copy or to open them on another phone,
              and import to bring them back. Importing adds to what is here; it never removes anything.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void copy()}
                disabled={total === 0}
                className="press min-h-[44px] rounded-lg border border-border/50 bg-card text-xs font-medium text-foreground disabled:opacity-50"
              >
                Export: copy as text
              </button>
              <button
                type="button"
                onClick={saveFile}
                disabled={total === 0}
                className="press min-h-[44px] rounded-lg border border-border/50 bg-card text-xs font-medium text-foreground disabled:opacity-50"
              >
                Export: save as a file
              </button>
            </div>
            <label className="block space-y-1">
              <span className="px-1 text-xs text-muted-foreground">Import: paste exported text here</span>
              <textarea
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                rows={3}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                className="w-full resize-none rounded-lg border border-border/50 bg-card p-2 font-mono text-[0.6875rem] text-foreground"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => runImport(pasted)}
                disabled={pasted.trim() === ""}
                className="press min-h-[44px] rounded-lg border border-border/50 bg-card text-xs font-medium text-foreground disabled:opacity-50"
              >
                Import pasted text
              </button>
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="press min-h-[44px] rounded-lg border border-border/50 bg-card text-xs font-medium text-foreground"
              >
                Import from a file
              </button>
              <input
                ref={fileInput}
                type="file"
                accept="application/json,.json,text/plain"
                aria-label="Favourites file to import"
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  void file.text().then(runImport, () => setNote({ text: "That file could not be read.", bad: true }));
                }}
              />
            </div>
            {note && (
              <p role="status" className={cn("px-1 text-xs", note.bad ? "text-foreground" : "text-muted-foreground")}>
                {note.text}
              </p>
            )}
          </section>

          <div className="pb-safe" />
        </div>
      </DrawerContent>
    </Drawer>
  );
}

function EventRow({ fav, onOpen }: { fav: FavEvent; onOpen: () => void }) {
  const { remove } = useFavourites();
  return (
    <li data-event={fav.id} className="flex items-stretch">
      <button type="button" onClick={onOpen} className={cn(ROW, "min-h-[56px] py-2")}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{fav.title}</span>
          <span className="block truncate text-xs text-muted-foreground">{listedWhen(fav)}</span>
        </span>
      </button>
      <FavouriteStar name={fav.title} on onToggle={() => remove("events", { id: fav.id })} className="self-center" />
    </li>
  );
}

function ArtistRow({ fav, onOpen }: { fav: FavArtist; onOpen: () => void }) {
  const { remove } = useFavourites();
  return (
    <li data-artist={fav.id || fav.name} className="flex items-stretch">
      <button type="button" onClick={onOpen} className={cn(ROW, "min-h-[48px] py-2")}>
        <span className="min-w-0 flex-1 truncate text-sm text-foreground">{fav.name}</span>
      </button>
      <FavouriteStar
        name={fav.name}
        on
        onToggle={() => remove("artists", { id: fav.id, name: fav.name })}
        className="self-center"
      />
    </li>
  );
}

function VenueRow({ fav, onOpen }: { fav: FavVenue; onOpen: () => void }) {
  const { remove } = useFavourites();
  return (
    <li data-venue={fav.id ?? fav.name} className="flex items-stretch">
      <button type="button" onClick={onOpen} className={cn(ROW, "min-h-[48px] py-2")}>
        <MapPin className="h-4 w-4 flex-shrink-0 text-venue" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-sm text-venue">{fav.name}</span>
      </button>
      <FavouriteStar
        name={fav.name}
        on
        onToggle={() => remove("venues", { id: fav.id, name: fav.name })}
        className="self-center"
      />
    </li>
  );
}
