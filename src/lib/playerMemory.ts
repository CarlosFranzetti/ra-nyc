import type { PlaybackSource } from "@/context/PlayerContext";
import type { ArtistSet, SetProvider } from "@/types/artist";

/**
 * Where the listener was, kept across a closed tab and a killed Home Screen app.
 *
 * A two-hour mix is the unit here, and iOS reclaims a backgrounded web app
 * without ceremony: the next open used to start with nothing, and finding hour
 * one-forty again meant dragging a scrubber. This remembers the queue, which
 * entry was live and how far in it was, in two small keys:
 *
 * - the queue, written when it changes (a few KB, rarely);
 * - the position, written every few seconds while playing (tens of bytes).
 *
 * Restored paused, never playing: a browser will not start sound on open, and a
 * bar that starts a stream by itself would be wrong anyway.
 */

export const QUEUE_KEY = "ra-nyc:player:queue";
export const POSITION_KEY = "ra-nyc:player:position";
const VERSION = 1;
/** A week-old queue is not "where I was". */
export const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
/** Enough for any real playlist, small enough that the write stays cheap. */
export const MAX_ENTRIES = 80;

export interface SavedEntry {
  set: ArtistSet;
  artistName: string | null;
  source: PlaybackSource | null;
}

export interface SavedQueue {
  entries: SavedEntry[];
  index: number;
}

export interface SavedPosition {
  setId: string;
  seconds: number;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const PROVIDERS: SetProvider[] = ["soundcloud", "mixcloud", "archive"];

function storage(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // Safari with site data blocked throws on the property itself.
    return null;
  }
}

/** Only what is needed to play and to draw the bar; anything else is dropped. */
function validSet(value: unknown): value is ArtistSet {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.id === "string" &&
    typeof s.title === "string" &&
    typeof s.url === "string" &&
    typeof s.embedUrl === "string" &&
    PROVIDERS.includes(s.provider as SetProvider)
  );
}

/**
 * The entries to keep: the queue itself when it fits, otherwise a window that
 * still holds the live set, with the index moved to match.
 */
export function windowOf(entries: readonly SavedEntry[], index: number): SavedQueue {
  if (entries.length <= MAX_ENTRIES) return { entries: [...entries], index };
  const start = Math.min(Math.max(index - 5, 0), entries.length - MAX_ENTRIES);
  return { entries: entries.slice(start, start + MAX_ENTRIES), index: index - start };
}

export function parseQueue(raw: string | null, now = Date.now()): SavedQueue | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as {
      v?: number;
      savedAt?: number;
      index?: number;
      entries?: unknown;
    };
    if (data.v !== VERSION || typeof data.savedAt !== "number") return null;
    if (now - data.savedAt > MAX_AGE_MS || data.savedAt > now + 60_000) return null;
    if (!Array.isArray(data.entries) || data.entries.length === 0) return null;
    const entries: SavedEntry[] = [];
    let index = typeof data.index === "number" ? data.index : 0;
    data.entries.forEach((item, i) => {
      const entry = item as { set?: unknown; artistName?: unknown; source?: unknown };
      if (!validSet(entry?.set)) {
        // A row that no longer parses is dropped, and the live index shifts down
        // with every dropped row that sat above it.
        if (i < (data.index ?? 0)) index -= 1;
        return;
      }
      const source = entry.source as Partial<PlaybackSource> | null | undefined;
      entries.push({
        set: entry.set,
        artistName: typeof entry.artistName === "string" ? entry.artistName : null,
        source:
          source && typeof source.label === "string" && typeof source.url === "string"
            ? { label: source.label, url: source.url }
            : null,
      });
    });
    if (entries.length === 0) return null;
    return { entries, index: Math.min(Math.max(index, 0), entries.length - 1) };
  } catch {
    return null;
  }
}

export function parsePosition(raw: string | null, now = Date.now()): SavedPosition | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as { v?: number; savedAt?: number; setId?: unknown; seconds?: unknown };
    if (data.v !== VERSION || typeof data.savedAt !== "number") return null;
    if (now - data.savedAt > MAX_AGE_MS) return null;
    if (typeof data.setId !== "string") return null;
    if (typeof data.seconds !== "number" || !Number.isFinite(data.seconds) || data.seconds < 0) return null;
    return { setId: data.setId, seconds: data.seconds };
  } catch {
    return null;
  }
}

export function saveQueue(entries: readonly SavedEntry[], index: number): void {
  const store = storage();
  if (!store) return;
  try {
    if (entries.length === 0) {
      store.removeItem(QUEUE_KEY);
      return;
    }
    const kept = windowOf(entries, index);
    store.setItem(
      QUEUE_KEY,
      JSON.stringify({
        v: VERSION,
        savedAt: Date.now(),
        index: kept.index,
        entries: kept.entries.map((e) => ({
          set: e.set,
          artistName: e.artistName,
          source: e.source,
        })),
      }),
    );
  } catch {
    // Full or blocked: remembering is a convenience, never worth an error.
  }
}

export function savePosition(setId: string, seconds: number): void {
  const store = storage();
  if (!store || !Number.isFinite(seconds)) return;
  try {
    store.setItem(
      POSITION_KEY,
      JSON.stringify({ v: VERSION, savedAt: Date.now(), setId, seconds: Math.max(0, Math.floor(seconds)) }),
    );
  } catch {
    // As above.
  }
}

export function forget(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(QUEUE_KEY);
    store.removeItem(POSITION_KEY);
  } catch {
    // As above.
  }
}

/** What to open with, or null for a clean start. */
export function recall(): { queue: SavedQueue; seconds: number } | null {
  const store = storage();
  if (!store) return null;
  try {
    const queue = parseQueue(store.getItem(QUEUE_KEY));
    if (!queue) return null;
    const live = queue.entries[queue.index]?.set;
    const position = parsePosition(store.getItem(POSITION_KEY));
    return {
      queue,
      seconds: live && position && position.setId === live.id ? position.seconds : 0,
    };
  } catch {
    return null;
  }
}
