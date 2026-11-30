import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ExternalLink,
  Music,
  Pause,
  Play,
  Plus,
} from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
} from "@/components/ui/drawer";
import { FavouriteStar } from "@/components/FavouriteStar";
import { usePlayer } from "@/context/PlayerContext";
import { useArtist } from "@/hooks/useArtist";
import { useFavourites } from "@/hooks/useFavourites";
import { artistFavourite, setFavourite } from "@/lib/favourites";
import { hostOf, outbound } from "@/lib/analytics";
import { formatDuration } from "@/lib/formatDuration";
import { cn } from "@/lib/utils";
import type { Artist } from "@/types/event";
import { PROVIDER_LABELS } from "@/types/artist";

interface ArtistSheetProps {
  artist: Artist | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What is underneath, for the words on the way back. Defaults to the event. */
  from?: "event" | "favourites";
  /**
   * Start the DJ's first set on opening. On by default: opening a DJ from a
   * lineup is a request to hear them. Off from the Favourites list, where the
   * tap is "show me this DJ", and sound nobody asked for is the rudest thing
   * an app can do at a bar.
   */
  autoplay?: boolean;
}

/** How many sets the list shows before it needs asking. */
const COLLAPSED_SETS = 6;

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="px-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </h3>
  );
}

/**
 * The artist view, as a sheet stacked over the event sheet.
 *
 * Deliberately not a route. Tapping a DJ should feel like the lineup opening up
 * in place — the event you came from is still underneath, and dismissing brings
 * it straight back with its scroll position intact. A route change threw that
 * away and read as leaving the app.
 *
 * Everything renders in-app and in the app's own styling: bio prose is fetched
 * server-side rather than linked out to RA, and sets are queued into the
 * transport bar rather than embedded here — an embed inside this sheet dies
 * with the sheet, which is exactly what stopped playback on dismiss.
 * The only outbound links are the explicit "Elsewhere" rows at the bottom.
 */
export function ArtistSheet({ artist, open, onOpenChange, from = "event", autoplay = true }: ArtistSheetProps) {
  const { data, isLoading, error } = useArtist(artist?.id, artist?.name ?? "");
  const favourites = useFavourites();
  const back = from === "favourites" ? "favourites" : "event";
  const { playSets, playNext, enqueue, queue, current, toggle, isCurrent, playing } =
    usePlayer();
  // Read inside the auto-start effect without being its dependency: the effect
  // must fire once per artist, not every time the queue changes under it.
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const currentRef = useRef(current);
  currentRef.current = current;
  const [bioExpanded, setBioExpanded] = useState(false);
  const [allSetsShown, setAllSetsShown] = useState(false);

  // Reset per artist, or the next one opens with the previous one's bio already
  // expanded and its set list unrolled.
  useEffect(() => {
    setBioExpanded(false);
    setAllSetsShown(false);
  }, [artist?.id]);

  const sets = data?.sets ?? [];
  const links = data?.links ?? [];

  /**
   * Tapping a DJ starts them playing. No second tap on a set.
   *
   * Opening an artist is not an ambiguous action — there is one reason to do
   * it, and making someone then hunt for a play button was a tax on the app's
   * whole point. The sheet still lists the catalogue, so picking a *different*
   * set is one tap; this just removes the tap that only ever had one answer.
   *
   * Guarded on `startedFor` rather than on `playing`, so it fires once per
   * artist: re-rendering while paused must not yank playback back on under
   * someone who deliberately paused it.
   */
  const startedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      startedFor.current = null;
      return;
    }
    if (!autoplay) return;
    const id = artist?.id;
    const resolved = data?.sets;
    if (!id || startedFor.current === id || !resolved?.length) return;
    startedFor.current = id;
    const name = artist?.name ?? null;
    if (queueRef.current.length === 0) {
      playSets(resolved, 0, name);
      return;
    }
    // A playlist exists, and opening a DJ is not a request to throw it away.
    // Already listening to this DJ: do nothing, so re-opening their sheet can
    // neither jump nor un-pause them.
    const live = currentRef.current;
    const key = (set: { url: string; id: string }) => set.url || set.id;
    if (live && resolved.some((set) => key(set) === key(live))) return;
    const first = resolved[0];
    if (first) playNext(first, name);
    // `data?.sets` rather than the `?? []` fallback above: that fallback is a
    // fresh array on every render, so depending on it re-runs this effect
    // constantly. React Query hands back a stable reference until the data
    // actually changes.
  }, [open, autoplay, artist?.id, artist?.name, data?.sets, playSets, playNext]);
  // The list is a short read by default; the *queue* is always the full
  // catalogue, so `next` keeps going past whatever is on screen.
  const shownSets = allSetsShown ? sets : sets.slice(0, COLLAPSED_SETS);

  return (
    <Drawer open={open} onOpenChange={onOpenChange} scaleBackground={false} panel>
      <DrawerContent layer="over" paneLevel={2} className="max-h-[calc(92vh_-_var(--player-h))]">
        {/* Sticky header so "back" is always reachable without scrolling up. */}
        <div className="gutter flex flex-shrink-0 items-center gap-2 border-b border-border/50 pb-3 pt-1">
          <button
            onClick={() => onOpenChange(false)}
            aria-label={`Back to ${back}`}
            className="tap-row -ml-1 gap-1 rounded-md pl-1 pr-3 text-sm text-muted-foreground transition-smooth active:scale-95 active:text-foreground"
          >
            <ChevronLeft className="h-5 w-5" />
            Back
          </button>
          <div className="min-w-0 flex-1">
            <DrawerTitle className="truncate text-base font-semibold text-foreground">
              {artist?.name ?? "Artist"}
            </DrawerTitle>
            {/* Who the resolver worked out this is before it asked anyone for
                sets: "Lisbon · Basic Moves, Kiosk Radio". Nothing at all when
                it has no line, rather than a placeholder. */}
            {data?.dossier?.line && (
              <p data-dossier-line="" className="truncate text-[0.6875rem] text-muted-foreground">
                {data.dossier.line}
              </p>
            )}
          </div>
          {artist && (
            <FavouriteStar
              name={artist.name}
              on={favourites.has("artists", { id: artist.id, name: artist.name })}
              onToggle={() => favourites.toggle("artists", artistFavourite(artist))}
              className="-mr-2"
            />
          )}
        </div>

        <div className="gutter min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain py-4">
          {isLoading && (
            <div className="space-y-3">
              <div className="skeleton-glow h-16 rounded-lg" />
              <div className="skeleton-glow h-24 rounded-lg" />
              <div className="skeleton-glow h-12 rounded-lg" />
            </div>
          )}

          {error && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {error.message}
            </p>
          )}

          {data && (
            <>
              {/* Sets are queue entries, not embeds. Tapping one hands the
                  whole list to the player so next/previous walk this artist's
                  sets, and playback carries on after this sheet closes. */}
              {sets.length > 0 ? (
                <section className="space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <SectionLabel>
                      {sets.length > 1 ? `${sets.length} sets` : "Set"}
                    </SectionLabel>
                    <span className="text-[0.625rem] uppercase tracking-wide text-muted-foreground/70">
                      Plays below
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {shownSets.map((set, position) => {
                      const live = isCurrent(set.id);
                      const meta = [
                        PROVIDER_LABELS[set.provider],
                        formatDuration(set.duration),
                        set.plays ? `${set.plays.toLocaleString()} plays` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        /* A row rather than one big button, because there are
                           now two things you can do with a set: hear it, or
                           keep it for later. */
                        <div
                          key={set.id}
                          className={cn(
                            "flex items-stretch gap-1 rounded-lg border transition-smooth",
                            live
                              ? "border-primary/50 bg-secondary"
                              : "border-border/50 bg-card hover:bg-accent",
                          )}
                        >
                        <button
                          onClick={() => {
                            if (live) return toggle();
                            // With a playlist running, playing a set slots it in
                            // after the current one and the rest carries on
                            // behind it. With nothing playing, the artist's whole
                            // catalogue becomes the queue, which is what you want
                            // when you opened their page to listen to them.
                            return queue.length > 0
                              ? playNext(set, artist?.name ?? null)
                              : playSets(sets, position, artist?.name ?? null);
                          }}
                          aria-pressed={live}
                          aria-label={
                            live && playing ? `Pause ${set.title}` : `Play ${set.title}`
                          }
                          className="flex min-w-0 flex-1 items-center gap-3 p-2.5 text-left active:scale-[0.99]"
                        >
                          <span
                            className={cn(
                              "flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full",
                              live
                                ? "bg-primary text-primary-foreground"
                                : "bg-secondary text-foreground",
                            )}
                          >
                            {live && playing ? (
                              <Pause className="h-[18px] w-[18px]" />
                            ) : (
                              <Play className="h-[18px] w-[18px]" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[0.8125rem] text-foreground">
                              {set.title}
                            </span>
                            <span className="block truncate text-[0.6875rem] text-muted-foreground">
                              {meta}
                            </span>
                          </span>
                        </button>

                        {/* Where a decorative note glyph used to sit, which read
                            as a control and was not one. The provider is still
                            named in the line above; this is the star for the
                            set, and it stays on the live row too. */}
                        <FavouriteStar
                          name={set.title}
                          on={favourites.has("sets", { provider: set.provider, id: set.id })}
                          onToggle={() => favourites.toggle("sets", setFavourite(set, artist))}
                          className="self-center"
                        />

                        {/* Not on the live row: adding what is already playing
                            to the end of the queue is a request nobody makes,
                            and a control that does nothing useful is worse than
                            no control. */}
                        {!live && (
                          <button
                            onClick={() => enqueue([{ set, artistName: artist?.name ?? null }])}
                            aria-label={`Add ${set.title} to the playlist`}
                            className="tap border-l border-border/50 text-muted-foreground transition-smooth active:scale-90 active:text-foreground"
                          >
                            <Plus className="h-5 w-5" />
                          </button>
                        )}
                        </div>
                      );
                    })}
                  </div>

                  {sets.length > COLLAPSED_SETS && (
                    <button
                      onClick={() => setAllSetsShown((shown) => !shown)}
                      className="px-1 text-xs font-medium text-primary active:opacity-70"
                    >
                      {allSetsShown
                        ? "Show fewer"
                        : `Show all ${sets.length} sets`}
                    </button>
                  )}
                </section>
              ) : (
                <section className="rounded-lg border border-border/50 bg-card p-4 text-center">
                  <Music className="mx-auto mb-2 h-5 w-5 text-muted-foreground" />
                  <p className="text-sm text-foreground">No sets found</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Nothing matched this name closely enough to be sure it&apos;s
                    them.
                  </p>
                </section>
              )}

              {/* Bio — the RA prose, rendered here rather than linked out. */}
              {data.bio && (
                <section className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <SectionLabel>Bio</SectionLabel>
                    <span className="text-[0.625rem] uppercase tracking-wide text-muted-foreground/70">
                      {data.bio.source}
                    </span>
                  </div>
                  <p
                    className={cn(
                      "whitespace-pre-line text-sm leading-relaxed text-muted-foreground",
                      !bioExpanded && "line-clamp-6",
                    )}
                  >
                    {data.bio.text}
                  </p>
                  {data.bio.text.length > 300 && (
                    <button
                      onClick={() => setBioExpanded((v) => !v)}
                      className="text-xs font-medium text-primary active:opacity-70"
                    >
                      {bioExpanded ? "Show less" : "Show more"}
                    </button>
                  )}
                </section>
              )}

              {links.length > 0 && (
                <section className="space-y-2">
                  <SectionLabel>Elsewhere</SectionLabel>
                  <ul className="divide-y divide-border/50 overflow-hidden rounded-lg border border-border/50 bg-card">
                    {links.map((link) => (
                      <li key={link.label}>
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() =>
                            outbound("artist-link", {
                              host: hostOf(link.url),
                              from: "artist-sheet",
                            })
                          }
                          className="flex items-center gap-3 px-3 py-2.5 transition-smooth hover:bg-accent active:bg-accent"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block text-[0.8125rem] text-foreground">
                              {link.label}
                            </span>
                            <span className="block text-[0.6875rem] text-muted-foreground">
                              {link.detail}
                            </span>
                          </span>
                          <ExternalLink className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground/60" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <p className="pb-safe px-1 text-[0.6875rem] leading-relaxed text-muted-foreground/60">
                Swipe down or tap Back to return to the {back}.
              </p>
            </>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
