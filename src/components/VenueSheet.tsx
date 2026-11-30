import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin, Navigation, Ticket } from "lucide-react";
import { Drawer, DrawerContent, DrawerTitle, PanelBack } from "@/components/ui/drawer";
import { FavouriteStar } from "@/components/FavouriteStar";
import { useDistance } from "@/hooks/useDistance";
import { useFavourites } from "@/hooks/useFavourites";
import { venueFavourite } from "@/lib/favourites";
import { hostOf, outbound } from "@/lib/analytics";
import { LyftMark, UberMark } from "@/components/RideMarks";
import { rideLinks } from "@/lib/rideLinks";
import { findPlacedVenue, isRideable, type PlacedVenue } from "@/lib/venueLookup";
import { TILE_SIZE, tileMosaic } from "@/lib/tiles";

interface VenueResponse {
  name: string;
  lat: number | null;
  lon: number | null;
  label: string | null;
  address: string | null;
  addressSource: "geocoder" | "ra" | null;
  mapsUrl: string;
  /**
   * How far the point can be trusted: RA's own pin, an address match, or only
   * a match on the venue's name. Absent on answers cached before the endpoint
   * said so, which were all treated as good.
   */
  confidence?: "exact" | "address" | "name" | null;
}

/** `public/places/venues.json`: the checked-in store of verified venue locations. */
interface PlacesFile {
  items: (PlacedVenue & { id: string | null })[];
}

/**
 * Long enough for a slow phone, short enough that a request that hangs does not
 * hold the sheet: the geocoder lookup waits for this to settle, and with no
 * limit a stalled 90 KB file meant grey bars for as long as the phone cared to
 * wait, where before there was one request.
 */
const PLACES_TIMEOUT_MS = 4_000;

export async function fetchPlaces(): Promise<PlacesFile> {
  // AbortSignal.timeout is missing on older iPhones; this is the same thing.
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), PLACES_TIMEOUT_MS);
  try {
    const res = await fetch("/places/venues.json", { signal: controller.signal });
    if (!res.ok) throw new Error(`/places/venues.json: ${res.status}`);
    return (await res.json()) as PlacesFile;
  } finally {
    window.clearTimeout(timer);
  }
}

/** A venue from the file, in the shape the endpoint answers in. */
function fromFile(name: string, placed: PlacedVenue): VenueResponse {
  return {
    name,
    lat: placed.lat,
    lon: placed.lng,
    label: null,
    address: placed.address ?? null,
    addressSource: placed.address ? "ra" : null,
    mapsUrl: `https://maps.apple.com/?q=${encodeURIComponent(`${name}, New York, NY`)}&ll=${placed.lat},${placed.lng}`,
    confidence: isRideable(placed) ? "address" : "name",
  };
}

interface VenueSheetProps {
  venue: string | null;
  /** RA's venue id, when the listing came from a live fetch. Lets the lookup
   *  ask RA for an address the geocoder could not produce. */
  venueId?: string | null;
  /** The event this venue was opened from, so tickets are one tap from the map. */
  ticketsUrl?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opens the full map centred on this venue. Offered only once it is located. */
  onSeeOnMap?: (venue: { id: string | null; name: string; lat: number; lng: number; address: string | null; source?: string }) => void;
}

/**
 * Close enough to recognise the block and the cross streets, far enough out to
 * see which way the avenue runs.
 */
const ZOOM = 16;

async function fetchVenue(
  name: string,
  id: string | null,
  signal?: AbortSignal,
): Promise<VenueResponse> {
  const query = new URLSearchParams({ name });
  if (id) query.set("id", id);
  const res = await fetch(`/api/venue?${query.toString()}`, { signal });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Couldn't locate this venue");
  }
  return (await res.json()) as VenueResponse;
}

/**
 * Container size, measured — the mosaic can't be laid out without it.
 *
 * A **callback ref**, not `useRef`. The obvious version reads `ref.current`
 * inside a `useEffect(..., [])`, and that silently never works here: the drawer
 * does not mount its children until it opens, so on the first render the node
 * is null, the effect bails, and with an empty dependency array it never runs
 * again once the node does appear. The result is a map frame that measures
 * correctly, sizes correctly, draws its pin — and renders no tiles at all.
 *
 * Putting the node in state means the effect re-runs the moment React attaches
 * it, whenever that turns out to be.
 */
function useMeasuredSize<T extends HTMLElement>() {
  const [node, setNode] = useState<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (!node) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setSize((current) =>
        // Sub-pixel jitter from the sheet's own transform would otherwise
        // re-render the whole mosaic on every frame of the open animation.
        Math.abs(current.width - width) < 1 && Math.abs(current.height - height) < 1
          ? current
          : { width, height },
      );
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);

  return [setNode, size] as const;
}

/**
 * Where a venue is, as a sheet over the event.
 *
 * The map is a grid of tile images rather than a mapping library — still no API
 * key and nothing in the bundle beyond the arithmetic in `lib/tiles.ts`, which
 * is the right weight for something most sessions never open. See that file for
 * why this stopped being an OpenStreetMap iframe.
 */
export function VenueSheet({
  venue,
  venueId,
  ticketsUrl,
  open,
  onOpenChange,
  onSeeOnMap,
}: VenueSheetProps) {
  // The file first. It holds a few hundred venues placed from RA's own pin or
  // street address and checked, and it is already on the phone if the map has
  // been opened. The geocoder is only asked about a venue the file does not
  // know — it used to be asked every time, by name, which in this city put
  // Refuge on a wildlife refuge and Eden on a subway station.
  const places = useQuery({
    // The map sheet's key and shape, so whichever opens first pays for both.
    queryKey: ["places", "venues"],
    queryFn: fetchPlaces,
    enabled: open,
    staleTime: 24 * 60 * 60 * 1000,
    retry: 0,
  });
  const favourites = useFavourites();
  const placesSettled = places.isSuccess || places.isError;
  const placed = venue ? findPlacedVenue(places.data?.items, { id: venueId ?? null, name: venue }) : null;

  const lookup = useQuery({
    queryKey: ["venue", venue, venueId ?? null],
    queryFn: ({ signal }) => fetchVenue(venue!, venueId ?? null, signal),
    enabled: open && Boolean(venue) && placesSettled && !placed,
    staleTime: Infinity,
    retry: 1,
  });

  const data = placed && venue ? fromFile(venue, placed) : lookup.data;
  const isLoading = !placesSettled || (!placed && lookup.isLoading);
  const error = placed ? null : lookup.error;

  const [measureMap, mapSize] = useMeasuredSize<HTMLDivElement>();

  const located = data?.lat != null && data?.lon != null;
  const destination = located
    ? { name: data!.name, lat: data!.lat!, lon: data!.lon!, address: data!.address }
    : null;

  // Only asked for once the sheet is open and the venue has coordinates, so
  // neither launching the app nor opening an unplaceable venue prompts.
  const distance = useDistance(destination, open);

  const tiles =
    located && mapSize.width > 0
      ? tileMosaic(
          data!.lat!,
          data!.lon!,
          ZOOM,
          mapSize.width,
          mapSize.height,
          typeof window !== "undefined" && window.devicePixelRatio > 1,
        )
      : [];

  // Coordinates go to the ride apps only when they are the door. A point found
  // by name alone still draws the map below, but the apps open with the venue's
  // name for the rider to confirm rather than with a destination we guessed.
  const rides = rideLinks(
    { name: data?.name ?? venue ?? "", lat: data?.lat, lon: data?.lon, address: data?.address },
    located ? data?.confidence : null,
  );

  const rideClass =
    // min-h in literal px: these three are the whole point of the sheet
    // and they are pressed on a street, one-handed.
    "flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-lg border border-border/50 bg-card py-2 text-[0.6875rem] font-medium text-foreground transition-smooth active:scale-[0.98] active:bg-accent";

  return (
    <Drawer open={open} onOpenChange={onOpenChange} scaleBackground={false} panel>
      <DrawerContent layer="over" paneLevel={2} className="max-h-[calc(80vh_-_var(--player-h))]">
        <div className="gutter flex flex-shrink-0 items-center gap-2 border-b border-border/50 pb-3 pt-1">
          <PanelBack label="Back" />
          <MapPin className="h-4 w-4 flex-shrink-0 text-venue" />
          <DrawerTitle className="min-w-0 flex-1 truncate text-base font-semibold text-venue">
            {venue ?? "Venue"}
          </DrawerTitle>
          {venue && (
            <FavouriteStar
              name={venue}
              on={favourites.has("venues", { id: venueId ?? null, name: venue })}
              onToggle={() => favourites.toggle("venues", venueFavourite({ id: venueId ?? null, name: venue }))}
              className="-mr-2"
            />
          )}
        </div>

        {/* space-y-2.5 rather than 3: the address, the rides and the map are
            one answer to one question — how do I get there — and they were
            drifting apart into three separate blocks. */}
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain p-4 pt-3">
          {/* Address first, and present whether or not there is a map.
              It used to sit *below* the map and only appear when the geocoder
              had produced a label, so the venues most in need of an address —
              the warehouse, the loft, the boat, none of which geocode — were
              exactly the ones that showed nothing at all. */}
          {(data?.address || isLoading) && (
            <div className="px-1">
              {isLoading ? (
                <div className="skeleton-glow h-4 w-2/3 rounded" />
              ) : (
                <p data-selectable className="text-xs leading-snug">
                  {/* Bold, and its own colour rather than the venue's. The name
                      above is already `text-venue`; repeating that hue here
                      would read as one wrapped title rather than as a name and
                      then an address. */}
                  <span className="font-semibold text-foreground">{data!.address}</span>
                  {distance && (
                    /* Not bold, in parentheses, same line. It is a qualifier on
                       the address rather than a second fact — "Ridgewood" means
                       nothing until you know it is four miles away. */
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      ({distance})
                    </span>
                  )}
                </p>
              )}
            </div>
          )}

          {/* Getting there, in the order people actually decide in: hail
              something, and only fall back to a map if you are walking or
              working out where it is. Always all three, even with no
              coordinates — the links degrade to "open the app" and "search
              this name", which is still further along than a dead end. */}
          <div className="grid grid-cols-3 gap-2">
            <a
              href={rides.uber}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Get an Uber to ${venue ?? "this venue"}`}
              onClick={() => outbound("uber", { venue, from: "venue-sheet" })}
              className={rideClass}
            >
              <UberMark className="h-3.5 w-auto text-foreground" />
              <span className="text-[0.625rem] text-muted-foreground">Ride</span>
            </a>

            <a
              href={rides.lyft}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Get a Lyft to ${venue ?? "this venue"}`}
              onClick={() => outbound("lyft", { venue, from: "venue-sheet" })}
              className={rideClass}
            >
              <LyftMark className="h-3.5 w-auto text-foreground" />
              <span className="text-[0.625rem] text-muted-foreground">Ride</span>
            </a>

            <a
              href={data?.mapsUrl ?? `https://maps.apple.com/?q=${encodeURIComponent(venue ?? "")}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Show on maps"
              onClick={() => outbound("maps", { venue, from: "venue-sheet" })}
              className={rideClass}
            >
              <Navigation className="h-3.5 w-3.5 text-primary" />
              <span className="text-[0.625rem] text-muted-foreground">Maps</span>
            </a>
          </div>

          <div
            ref={measureMap}
            aria-label={located ? `Map of ${venue}` : undefined}
            role={located ? "img" : undefined}
            className="relative h-52 overflow-hidden rounded-lg border border-border/50 bg-secondary"
          >
            {isLoading && <div className="skeleton-glow h-full w-full" />}

            {!isLoading && located && (
              <>
                {tiles.map((tile) => (
                  <img
                    key={tile.key}
                    src={tile.url}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    width={TILE_SIZE}
                    height={TILE_SIZE}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="pointer-events-none absolute max-w-none select-none"
                    // Sized inline rather than with `h-64 w-64`: this app's
                    // spacing scale is multiplied by the density preference, so
                    // a Tailwind size class would draw a 266px tile and place it
                    // on a 256px grid — every tile overlapping its neighbour,
                    // the whole map quietly stretched by four percent.
                    style={{
                      left: tile.left,
                      top: tile.top,
                      width: TILE_SIZE,
                      height: TILE_SIZE,
                    }}
                  />
                ))}

                {/* The pin's point, not its centre, marks the spot. */}
                <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full">
                  <MapPin
                    className="h-7 w-7 fill-venue text-background drop-shadow-[0_2px_3px_rgba(0,0,0,0.55)]"
                    strokeWidth={1.5}
                  />
                </div>
              </>
            )}

            {!isLoading && !located && (
              <div className="flex h-full flex-col items-center justify-center gap-1 px-6 text-center">
                <MapPin className="h-5 w-5 text-muted-foreground/50" />
                <p className="text-sm text-foreground">No map for this one</p>
                <p className="text-xs text-muted-foreground">
                  {error
                    ? error.message
                    : data?.address
                      ? "Not on the map, but the address above is RA's own — the rides can still take you."
                      : "The venue isn't on the map yet — often the case for one-off and TBA locations."}
                </p>
              </div>
            )}
          </div>

          {located && onSeeOnMap && (
            <button
              type="button"
              data-testid="see-on-map"
              onClick={() => onSeeOnMap({ id: venueId ?? null, name: data!.name, lat: data!.lat!, lng: data!.lon!, address: data!.address, source: data!.confidence === "name" ? "name-search" : undefined })}
              className="press flex min-h-[44px] w-full items-center justify-center gap-1.5 text-xs text-muted-foreground"
            >
              <MapPin className="h-3.5 w-3.5" />
              See on the map
            </button>
          )}

          {/* Below the rides now rather than above them. Someone who has got
              this far has decided they want to go; the ticket link is the
              helpful last word rather than something to step over on the way to
              the thing this sheet is for. */}
          {ticketsUrl && (
            <a
              href={ticketsUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                outbound("tickets", {
                  venue,
                  host: hostOf(ticketsUrl),
                  from: "venue-sheet",
                })
              }
              className="press flex items-center justify-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 py-2 text-xs font-medium text-primary"
            >
              <Ticket className="h-3.5 w-3.5" />
              Tickets on RA
            </a>
          )}

          <p className="pb-safe px-1 text-center text-[0.6875rem] text-muted-foreground/60">
            Map data © OpenStreetMap contributors
          </p>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
