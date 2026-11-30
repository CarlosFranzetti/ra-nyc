import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  bindHandlers,
  publishMetadata,
  publishPlaybackState,
  publishPosition,
} from "@/lib/mediaSession";
import { forget, recall, saveQueue, savePosition } from "@/lib/playerMemory";
import { playerFor, type PlayerHandle } from "@/lib/players";
import type { ArtistSet } from "@/types/artist";

/** What a queue was started *from*, so the transport can link back to it. */
export interface PlaybackSource {
  /** Shown in the bar — the party's name. */
  label: string;
  /** Where tickets are. Always an ra.co event page. */
  url: string;
}

/**
 * One row of the playlist.
 *
 * The DJ's name and the party travel with the *entry*, not with the queue. They
 * used to be two `useState`s for the whole queue, so every set after the first
 * was labelled with whoever started the queue — the wrong DJ in the bar, on the
 * lock screen, and a Tickets link to the wrong party.
 *
 * `uid` identifies the entry rather than the set: the same set can legitimately
 * be queued twice (`playNext` keeps an earlier copy), and a row key or a
 * "did the current entry change" test needs something position cannot give it.
 */
export interface QueueEntry {
  uid: number;
  set: ArtistSet;
  artistName: string | null;
  source: PlaybackSource | null;
}

/**
 * Something the bar should say about what the player just did on its own.
 *
 * `skipped`: a set that could not be played was passed over, and `title` names
 * it; it clears itself after `NOTICE_MS`, or the moment the listener acts.
 * `blocked`: two sets in a row failed and the third did too, so the queue has
 * stopped on `title`, paused, rather than run through the rest. Clears when
 * playback starts.
 * `waiting`: the set is taking a long time to arrive and the player is still
 * waiting for it. Nothing has gone wrong yet; it says so, so that a slow
 * connection does not look like a broken app. Clears when playback starts.
 */
export interface PlayerNotice {
  kind: "skipped" | "blocked" | "waiting";
  title: string;
  reason: "timeout" | "error" | "stalled";
}

/** What a caller hands in; the player mints the uid. */
export interface QueueItem {
  set: ArtistSet;
  artistName?: string | null;
  source?: PlaybackSource | null;
}

interface PlayerContextValue {
  queue: ArtistSet[];
  /** The queue with each row's own DJ, party and stable uid. */
  entries: readonly QueueEntry[];
  index: number;
  current: ArtistSet | null;
  artistName: string | null;
  /** Set when the queue is a party preview rather than one artist's catalogue. */
  source: PlaybackSource | null;
  /** Seconds of *actual playback* since this source started. */
  listened: number;
  playing: boolean;
  loading: boolean;
  position: number;
  duration: number | null;
  seekable: boolean;
  error: string | null;
  /** What the player did by itself: skipped a dead set, or stopped asking. */
  notice: PlayerNotice | null;
  hasNext: boolean;
  hasPrevious: boolean;
  /** Loads a queue and starts at `startIndex`. Re-tapping the live set resumes. */
  playSets(
    sets: ArtistSet[],
    startIndex: number,
    artistName: string | null,
    source?: PlaybackSource | null,
  ): void;
  /**
   * Adds to the end of the queue without disturbing what is playing. A no-op on
   * an empty queue: a late arrival after Close must not bring the player back.
   *
   * Nothing in `src` calls this any more — the preview uses `playNext` and
   * `insertAfter` so a taster stays contiguous. Kept as the plain "add to the
   * tail" primitive.
   */
  appendSets(items: QueueItem[]): void;
  /**
   * The `+` next to every play button: put this at the end of the playlist.
   *
   * With something already playing this is purely additive — the music does not
   * change. With nothing playing there is nothing to queue *behind*, so it
   * starts: a transport bar showing a track the listener has to press play on
   * again is a worse answer than the obvious one. If the queue has already run
   * to its end, the new set starts for the same reason.
   *
   * Dedupes by URL, within the batch as well as against the queue — a b2b
   * resolved from both of its DJs is one recording and goes in once.
   */
  enqueue(items: QueueItem[]): void;
  /**
   * The play button, once a playlist exists: play this now and keep the rest.
   *
   * The set goes in immediately after whatever is playing and becomes current,
   * so the queue you built carries on behind it. Returns the uid of the entry
   * now holding the set, so a caller can keep inserting behind it.
   */
  playNext(set: ArtistSet, name?: string | null, source?: PlaybackSource | null): number | null;
  /**
   * Put a set straight after a given entry without starting it. Returns the new
   * entry's uid, or `null` when the set was already queued (nothing is added).
   *
   * `null` rather than the existing entry's uid, deliberately: a caller walking
   * a run of inserts — the preview — would otherwise move its anchor to wherever
   * the duplicate happens to sit and scatter the rest of the run.
   */
  insertAfter(
    anchorUid: number,
    set: ArtistSet,
    name?: string | null,
    source?: PlaybackSource | null,
  ): number | null;
  /** Jump straight to a position in the playlist. */
  jumpTo(position: number): void;
  /** Take a set out of the playlist. */
  removeAt(position: number): void;
  toggle(): void;
  next(): void;
  previous(): void;
  seek(seconds: number): void;
  stop(): void;
  isCurrent(setId: string): boolean;
  /**
   * Bumps on every Close. An async caller captures it at tap time and drops its
   * result if it changed: a lookup that resolves after Close must not restart
   * music the listener just shut off.
   */
  getEpoch(): number;
}

// ── Queue state ──────────────────────────────────────────────────────────────
//
// A reducer, not two `useState`s. The callbacks it replaced closed over
// `queue` and `index` as they were at *tap* time, and the callers run them in a
// `.then` seconds later — so a slow `+` decided "the queue is empty, start
// playing" against a queue that had since filled, and replaced it. A reducer is
// handed the live state at the moment the action lands.

interface QueueState {
  entries: QueueEntry[];
  index: number;
  /** The last set finished and there was nothing after it. */
  ended: boolean;
  /**
   * Bumped when the current *entry* changes but the current set id does not —
   * the load effect is keyed on the id, so without this a same-id neighbour
   * (a duplicate that got adjacent) never reloads and playback freezes.
   */
  reload: number;
}

type QueueAction =
  | { type: "PLAY_SETS"; items: QueueEntry[]; start: number }
  | { type: "APPEND"; items: QueueEntry[] }
  | { type: "ENQUEUE"; items: QueueEntry[] }
  | { type: "PLAY_NEXT"; item: QueueEntry }
  | { type: "INSERT_AFTER"; anchorUid: number; item: QueueEntry }
  | { type: "JUMP"; position: number }
  | { type: "NEXT" }
  | { type: "PREV" }
  | { type: "REMOVE"; position: number }
  | { type: "ADVANCE" }
  | { type: "RESUMED" }
  | { type: "RETRY" }
  | { type: "STOP" };

const INITIAL: QueueState = { entries: [], index: 0, ended: false, reload: 0 };

/**
 * Minted outside the reducer so it stays pure — React runs reducers twice in
 * StrictMode, and a counter bumped inside would hand the two runs different
 * uids.
 */
let nextUid = 1;
const mint = (item: QueueItem): QueueEntry => ({
  uid: nextUid++,
  set: item.set,
  artistName: item.artistName ?? null,
  source: item.source ?? null,
});

/**
 * How two sets are told apart across the queue.
 *
 * By URL where there is one, because the same recording legitimately arrives
 * twice — a b2b resolved from each of its two DJs is one upload with two
 * artist ids, and queueing it twice would play it twice in a row.
 */
const keyOf = (set: ArtistSet) => set.url || set.id;

/** First occurrence wins; `against` seeds what is already taken. */
function fresh(items: QueueEntry[], against: readonly QueueEntry[] = []): QueueEntry[] {
  const seen = new Set(against.map((entry) => keyOf(entry.set)));
  return items.filter((entry) => {
    const key = keyOf(entry.set);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function step(state: QueueState, action: QueueAction): QueueState {
  const { entries, index } = state;
  switch (action.type) {
    case "PLAY_SETS": {
      if (action.items.length === 0) return state;
      const start = Math.min(Math.max(action.start, 0), action.items.length - 1);
      // The remap matters: the caller's `start` indexes the list it passed, and
      // dedupe can shift everything after a dropped duplicate.
      const targetKey = keyOf(action.items[start]!.set);
      const next = fresh(action.items);
      const at = next.findIndex((entry) => keyOf(entry.set) === targetKey);
      return { ...state, entries: next, index: Math.max(at, 0), ended: false };
    }
    case "APPEND": {
      if (entries.length === 0) return state;
      const additions = fresh(action.items, entries);
      return additions.length === 0
        ? state
        : { ...state, entries: [...entries, ...additions] };
    }
    case "ENQUEUE": {
      if (entries.length === 0) {
        return step(state, { type: "PLAY_SETS", items: action.items, start: 0 });
      }
      const additions = fresh(action.items, entries);
      if (additions.length === 0) return state;
      const merged = [...entries, ...additions];
      return state.ended
        ? { ...state, entries: merged, index: entries.length, ended: false }
        : { ...state, entries: merged };
    }
    case "PLAY_NEXT": {
      if (entries.length === 0) {
        return step(state, { type: "PLAY_SETS", items: [action.item], start: 0 });
      }
      const key = keyOf(action.item.set);
      // Already the live set: the caller resumes it.
      if (entries[index] && keyOf(entries[index]!.set) === key) return state;
      // Straight after the current one, with the tail behind it. A copy already
      // waiting further down is dropped, or skipping forward would reach it a
      // second time.
      const tail = entries.slice(index + 1).filter((e) => keyOf(e.set) !== key);
      return {
        ...state,
        entries: [...entries.slice(0, index + 1), action.item, ...tail],
        index: index + 1,
        ended: false,
      };
    }
    case "INSERT_AFTER": {
      if (entries.length === 0) return state;
      const key = keyOf(action.item.set);
      if (entries.some((e) => keyOf(e.set) === key)) return state;
      const anchor = entries.findIndex((e) => e.uid === action.anchorUid);
      const at = anchor === -1 ? entries.length : anchor + 1;
      const merged = [...entries.slice(0, at), action.item, ...entries.slice(at)];
      return { ...state, entries: merged, index: at <= index ? index + 1 : index };
    }
    case "JUMP":
      if (action.position < 0 || action.position >= entries.length) return state;
      return { ...state, index: action.position, ended: false };
    case "NEXT":
      return index < entries.length - 1
        ? { ...state, index: index + 1, ended: false }
        : state;
    case "PREV":
      return index > 0 ? { ...state, index: index - 1, ended: false } : state;
    case "REMOVE": {
      if (action.position < 0 || action.position >= entries.length) return state;
      const remaining = entries.filter((_, i) => i !== action.position);
      // Removing something earlier shifts everything after it down, so the
      // playhead moves with it or the wrong track becomes current. Removing the
      // live one leaves the index where it is, which now points at what was
      // next — the same thing skipping forward would have done.
      const moved =
        action.position < index
          ? index - 1
          : Math.min(index, Math.max(remaining.length - 1, 0));
      return { ...state, entries: remaining, index: moved };
    }
    case "ADVANCE":
      return index < entries.length - 1
        ? { ...state, index: index + 1 }
        : { ...state, ended: true };
    case "RESUMED":
      return state.ended ? { ...state, ended: false } : state;
    case "RETRY":
      return { ...state, reload: state.reload + 1 };
    case "STOP":
      // `reload` keeps counting: a Close and a play in one batch must still
      // look like a change to the load effect.
      return { ...INITIAL, reload: state.reload + 1 };
  }
}

function reduce(state: QueueState, action: QueueAction): QueueState {
  const next = step(state, action);
  if (next === state || action.type === "PLAY_SETS") return next;
  const before = state.entries[state.index];
  const after = next.entries[next.index];
  // The reload rule, once, for every transition: a different entry holding the
  // same set. Removing a row *above* the live one changes neither uid nor id,
  // so the live set is not restarted from 0:00.
  if (before && after && before.set.id === after.set.id && before.uid !== after.uid) {
    return { ...next, reload: next.reload + 1 };
  }
  return next;
}

const BUILD_FAILED = "Couldn't load the player. Tap play to try again.";

// ── The watchdog ─────────────────────────────────────────────────────────────
//
// A set that never makes a sound used to hold the queue for ever: a Mixcloud
// `ready` that never settles, a SoundCloud `load()` that never calls back, a
// widget that errors. Two fuses, because the two silences mean different things.

/**
 * How long silence is unremarkable. After this the bar says the set is slow,
 * and a widget that is ready is asked once more to play — a `play()` that was
 * swallowed is the cheapest thing to rule out.
 */
const SLOW_MS = 8_000;
/**
 * Load to ready, before the set is given up on.
 *
 * This was 20 s, and on 2026-11-22 it was shown skipping sets that would have
 * played: with SoundCloud's media held back twelve seconds — a poor signal in a
 * club or on a platform, which is where this app is used — the widget was not
 * ready at twenty, and the bar said "Can't play this one · skipping…" over a
 * set with nothing wrong with it. Then it did the same to the next one.
 *
 * Silence is not what a dead set looks like. Measured against the live widget,
 * a track that has been deleted answers with ERROR inside two seconds, on a
 * first load and on a swap alike; that is skipped at once, below. What silence
 * means is a slow connection, and skipping does not make a connection faster.
 * So this fuse is only for the widget that never answers at all, and it is
 * long enough that a listener standing there would have acted first.
 */
const LOAD_FUSE_MS = 45_000;
/** Ready, and meant to be playing, to the first play or progress event. */
const START_FUSE_MS = 30_000;
/**
 * Automatic skips in a row, with nothing played between. An iPhone that refuses
 * to start anything without a tap looks exactly like a dead set, and a watchdog
 * that skipped it would run through the whole queue; so the third failure stops
 * on that set and asks for a tap instead.
 */
const SKIP_LIMIT = 2;
/** How long "skipped X" stays readable. */
const NOTICE_MS = 4_000;
/** Position within this of the end, with no FINISH for `END_STALL_MS`, means the widget forgot to say so. */
const END_NEAR_S = 1;
const END_STALL_MS = 4_000;
/** A seek never lands closer to the end than this: the widget would play out and FINISH, ending the set. */
const SEEK_TAIL_S = 3;
/** Previous restarts the set once it is further in than this, as every player does. */
const RESTART_AFTER_S = 3;

// ── Staying with a set that was playing ─────────────────────────────────────
//
// Measured against the live widget on 2026-11-29: with the network cut for 90 s
// and for 240 s mid-set, the widget sends no event at all (no PAUSE, no ERROR),
// the position freezes, and a few seconds after the network returns it carries
// on by itself. So a stall is not a dead widget and is never skipped. What it
// needs is to be *said*, which is the first fuse, and a way out for the case the
// measurement could not produce: a widget that does not come back.
/** Progress has stopped this long while playing: the bar says so. */
const STALL_NOTICE_MS = 10_000;
/** … and this long, online: ask the widget to play again, once. */
const STALL_NUDGE_MS = 20_000;
/** … and this long, online: load the same set again and seek back to where it was. */
const STALL_RELOAD_MS = 90_000;
const STALL_TICK_MS = 2_000;
/**
 * A provider script that will not load is retried before the bar says anything
 * is wrong: a blocked request on a poor signal usually succeeds the second time.
 */
const BUILD_RETRY_MS = [2_000, 6_000, 15_000];
/** How often the position is written down while a set plays. */
const SAVE_EVERY_MS = 5_000;

const PlayerContext = createContext<PlayerContextValue | null>(null);

/**
 * A 1×1 host pinned to the viewport, owned here rather than by any component
 * that renders UI.
 *
 * This is the whole trick behind playback surviving navigation: the provider's
 * iframe lives in `document.body`, outside React's tree, so closing the artist
 * sheet — or the event sheet under it — cannot unmount it. It stays in the
 * viewport at zero size because browsers suspend media they consider
 * offscreen or hidden.
 */
function createHost(): HTMLDivElement {
  const host = document.createElement("div");
  host.setAttribute("data-player-host", "");
  host.style.cssText =
    "position:fixed;left:0;bottom:0;width:1px;height:1px;overflow:hidden;" +
    "opacity:0;pointer-events:none;z-index:-1;";
  return host;
}

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const [state, rawDispatch] = useReducer(reduce, INITIAL);
  const [listened, setListened] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState<number | null>(null);
  const [seekable, setSeekable] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<PlayerNotice | null>(null);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<PlayerHandle | null>(null);
  const currentIdRef = useRef<string | null>(null);
  /** Silences the live handle's events; called just before it is destroyed. */
  const killRef = useRef<() => void>(() => undefined);
  const buildFailedRef = useRef(false);
  const epochRef = useRef(0);

  // The watchdog's bookkeeping. Refs, because its timers and the adapters'
  // event callbacks outlive the render that created them.
  const fuseRef = useRef<number | undefined>(undefined);
  const endRef = useRef<number | undefined>(undefined);
  const noticeTimerRef = useRef<number | undefined>(undefined);
  /** The adapter said it is ready: from here the short fuse applies. */
  const readyRef = useRef(false);
  /** Sound, or at least progress, has been seen for this load. */
  const startedRef = useRef(false);
  /** Deliberately not playing (paused, or the browser wants a tap): not a stall. */
  const idleRef = useRef(false);
  /** The queue stopped on a dead set and is waiting for a tap. */
  const blockedRef = useRef(false);
  const skipsRef = useRef(0);
  const giveUpRef = useRef<(reason: PlayerNotice["reason"]) => void>(() => undefined);
  /** `arm`, for the one caller that outlives the render it was made in. */
  const armRef = useRef<() => void>(() => undefined);
  /**
   * The set the live handle was last told to play. Between a track change and
   * the handle hearing about it, the outgoing track is still reporting; those
   * ticks belong to it and not to the title now on the bar.
   */
  const loadedIdRef = useRef<string | null>(null);
  /** The listener paused: that is a statement, and nothing here may undo it. */
  const userPausedRef = useRef(false);
  /** The network went away while this set was loading, so what it asked for was lost. */
  const offlineRef = useRef(false);
  /** The last time the adapter said anything about where the set is. */
  const lastProgressRef = useRef(0);
  /** The last time the network came back; a stall is measured from here, not through an outage. */
  const onlineAtRef = useRef(0);
  const stallRef = useRef({ shown: false, nudged: false, reloaded: false });
  /**
   * Seconds to open the next load at: a stalled set loaded again, or a visit
   * picked up where it was left. Read once, by the load that uses it.
   */
  const resumeAtRef = useRef<number | null>(null);
  /** Where the set was when it was last reloaded for a stall; Play comes back to it. */
  const recoverAtRef = useRef<number | null>(null);
  /** Restored from the last visit and not yet started: nothing is built until a tap. */
  const dormantRef = useRef(false);
  const buildAttemptsRef = useRef(0);
  const buildTimerRef = useRef<number | undefined>(undefined);
  const buildUidRef = useRef<number | null>(null);

  // The queue as it is *now*, not as of the last render. Every dispatch also
  // runs the (pure) reducer on this copy, so a second call in the same tick —
  // the preview inserting behind the entry it just started — sees the first.
  const stateRef = useRef<QueueState>(INITIAL);
  const dispatch = useCallback((action: QueueAction) => {
    stateRef.current = reduce(stateRef.current, action);
    rawDispatch(action);
  }, []);

  const { entries, index, reload } = state;
  const entry = entries[index] ?? null;
  const current = entry?.set ?? null;
  const artistName = entry?.artistName ?? null;
  const source = entry?.source ?? null;
  const queue = useMemo(() => entries.map((e) => e.set), [entries]);
  const hasNext = index < entries.length - 1;
  // Previous restarts a set that is more than a few seconds in, so on the first
  // set it is available once there is something to restart.
  const hasPrevious = index > 0 || position > RESTART_AFTER_S;

  const loadingRef = useRef(false);
  loadingRef.current = loading;
  const durationRef = useRef<number | null>(null);
  durationRef.current = duration;
  const positionRef = useRef(0);
  positionRef.current = position;
  const playingRef = useRef(false);
  playingRef.current = playing;

  const clearFuse = useCallback(() => {
    window.clearTimeout(fuseRef.current);
    fuseRef.current = undefined;
  }, []);
  const clearEnd = useCallback(() => {
    window.clearTimeout(endRef.current);
    endRef.current = undefined;
  }, []);

  const showNotice = useCallback((next: PlayerNotice | null) => {
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = undefined;
    setNotice(next);
    if (next?.kind === "skipped") {
      noticeTimerRef.current = window.setTimeout(() => setNotice(null), NOTICE_MS);
    }
  }, []);

  /**
   * Starts the watch on a set that has not made a sound yet; a no-op once it
   * has, or once the listener has paused.
   *
   * Two stages. At `SLOW_MS` nothing is given up: the bar says the set is slow
   * and a ready widget is asked again. Only at the full fuse is the set passed
   * over — and not even then with the network down, because every other set is
   * behind the same dead connection and skipping through them helps nobody.
   */
  const arm = useCallback(() => {
    clearFuse();
    if (startedRef.current || idleRef.current) return;
    const live = stateRef.current;
    const entry = live.entries[live.index];
    const uid = entry?.uid;
    if (!entry) return;
    const ready = readyRef.current;
    const reason = ready ? "stalled" : "timeout";
    const still = () => {
      const now = stateRef.current;
      return now.entries[now.index]?.uid === uid && !startedRef.current && !idleRef.current;
    };
    fuseRef.current = window.setTimeout(() => {
      fuseRef.current = undefined;
      if (!still()) return;
      showNotice({ kind: "waiting", title: entry.set.title, reason });
      if (ready) {
        try {
          handleRef.current?.play();
        } catch {
          /* a widget that is not there cannot be asked */
        }
      }
      fuseRef.current = window.setTimeout(() => {
        fuseRef.current = undefined;
        if (!still()) return;
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          // Come back to it when there is a connection to try it on.
          window.addEventListener("online", () => armRef.current(), { once: true });
          return;
        }
        giveUpRef.current(reason);
      }, (ready ? START_FUSE_MS : LOAD_FUSE_MS) - SLOW_MS);
    }, SLOW_MS);
  }, [clearFuse, showNotice]);
  armRef.current = arm;

  /** A tap: the count of automatic skips starts again and any notice is stale. */
  const listenerActed = useCallback(() => {
    skipsRef.current = 0;
    blockedRef.current = false;
    // A new choice is not a recovery of the old one, and a restored set the
    // listener has moved away from is no longer waiting to be resumed.
    recoverAtRef.current = null;
    showNotice(null);
  }, [showNotice]);

  /** The first sound: nothing is wrong with this set, and the run of failures is over. */
  const markStarted = useCallback(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    clearFuse();
    skipsRef.current = 0;
    recoverAtRef.current = null;
    // Not gated on `blockedRef`: the retry tap clears that before the set plays.
    // "Skipped" stays: it is about the set before this one.
    setNotice((n) => (n?.kind === "blocked" || n?.kind === "waiting" ? null : n));
  }, [clearFuse]);

  // `stop` is declared below, and `removeAt` needs it when the last set is taken
  // out of the playlist. A ref keeps the two from having to be declared in
  // dependency order.
  const stopRef = useRef<() => void>(() => undefined);

  // A ref, because the adapter's onEnded closure is created once per track and
  // would otherwise capture the queue as it was when that track started.
  const advanceRef = useRef<() => void>(() => undefined);
  advanceRef.current = () => {
    clearEnd();
    dispatch({ type: "ADVANCE" });
    if (stateRef.current.ended) {
      setPlaying(false);
      // Finished is not "where I was".
      forget();
    }
  };

  // A set that cannot be played: skip it, say so, and after `SKIP_LIMIT` in a
  // row stop and wait for a tap — see the constant for why.
  giveUpRef.current = (reason) => {
    clearFuse();
    const live = stateRef.current;
    const failed = live.entries[live.index];
    if (!failed) return;
    if (recoverAtRef.current !== null) {
      // A set that was playing, stalled, and did not come back when it was
      // loaded again. It is not a dead set — an hour in is no time to be thrown
      // out of it — so the queue stops here and Play tries once more from the
      // same place.
      idleRef.current = true;
      blockedRef.current = true;
      try {
        handleRef.current?.pause();
      } catch {
        /* a widget that never came up has nothing to pause */
      }
      setLoading(false);
      setPlaying(false);
      setError(null);
      showNotice({ kind: "blocked", title: failed.set.title, reason });
      return;
    }
    if (skipsRef.current >= SKIP_LIMIT) {
      idleRef.current = true;
      blockedRef.current = true;
      try {
        handleRef.current?.pause();
      } catch {
        /* a widget that never came up has nothing to pause */
      }
      setLoading(false);
      setPlaying(false);
      setError(null);
      showNotice({ kind: "blocked", title: failed.set.title, reason });
      return;
    }
    if (live.index >= live.entries.length - 1) {
      // Nothing to skip to. Say so where the bar already says things.
      showNotice(null);
      setError((previous) => previous ?? "Couldn't play this set.");
      setLoading(false);
      setPlaying(false);
      return;
    }
    skipsRef.current += 1;
    showNotice({ kind: "skipped", title: failed.set.title, reason });
    dispatch({ type: "ADVANCE" });
  };

  if (hostRef.current === null && typeof document !== "undefined") {
    hostRef.current = createHost();
  }

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    document.body.appendChild(host);
    return () => host.remove();
  }, []);

  // What the player did on its own, readable from outside React: the bar renders
  // `notice`, and this is the same fact on the element this provider owns.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (notice) host.setAttribute("data-player-notice", notice.kind);
    else host.removeAttribute("data-player-notice");
  }, [notice]);

  /** Deafen, then destroy. Archive emits a `pause` as it is torn down. */
  const destroyHandle = useCallback(() => {
    killRef.current();
    killRef.current = () => undefined;
    handleRef.current?.destroy();
    handleRef.current = null;
  }, []);

  // The reset, before paint. In a `useEffect` it ran *after* the new title had
  // already painted, so every track change showed the new name over the old
  // position and length for two frames (P2 sampled it with rAF).
  useLayoutEffect(() => {
    if (!current) return;
    currentIdRef.current = current.id;
    buildFailedRef.current = false;
    readyRef.current = false;
    startedRef.current = false;
    idleRef.current = false;
    userPausedRef.current = false;
    // A load that begins with no network has asked for something that will
    // never arrive; the `online` handler below asks again.
    offlineRef.current = typeof navigator !== "undefined" && navigator.onLine === false;
    lastProgressRef.current = performance.now();
    stallRef.current = { shown: false, nudged: false, reloaded: false };
    if (buildUidRef.current !== entry?.uid) {
      buildUidRef.current = entry?.uid ?? null;
      buildAttemptsRef.current = 0;
    }
    window.clearTimeout(buildTimerRef.current);
    clearEnd();
    setNotice((n) => (n?.kind === "waiting" ? null : n));
    setError(null);
    setDuration(current.duration);
    if (dormantRef.current) {
      // Picked up from the last visit: show where it was, build nothing, and
      // start no clock. The first tap builds it.
      clearFuse();
      setLoading(false);
      setPlaying(false);
      setPosition(resumeAtRef.current ?? 0);
      return;
    }
    arm();
    setLoading(true);
    setPosition(resumeAtRef.current ?? 0);
  }, [current?.id, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // Builds — or reuses — the player for whatever is current.
  //
  // Keyed on the set id rather than the index, so re-opening an artist whose
  // queue starts with the set already playing leaves it playing. `reload` is the
  // other half: it changes when a *different entry* holds the same set, or when
  // a failed build is retried.
  //
  // The cleanup deliberately does NOT destroy the handle. React runs the
  // previous cleanup before the next effect, so tearing down here would kill
  // the very iframe the next track wants to reuse — and a rebuilt cross-origin
  // iframe has no user activation, which is exactly why every set after the
  // first needed a second tap on play. Teardown now happens where it belongs:
  // when the provider actually changes, on stop, and on unmount.
  useEffect(() => {
    const host = hostRef.current;
    if (!current || !host) return undefined;

    loadedIdRef.current = current.id;
    // Restored from the last visit: nothing is built until the listener taps.
    if (dormantRef.current) return undefined;
    const startAt = resumeAtRef.current ?? 0;
    resumeAtRef.current = null;
    const existing = handleRef.current;
    if (existing && existing.provider === current.provider && existing.load) {
      existing.load(current, startAt);
      setSeekable(existing.seekable);
      return undefined;
    }

    // Different provider, or nothing playing yet: this one has to be rebuilt.
    destroyHandle();
    setSeekable(true);

    let cancelled = false;
    // `dead` silences a build that was superseded before it was adopted. Once
    // adopted the handle is current and its events must keep landing — guarding
    // on `cancelled` instead silently deafened a reused handle — so adoption
    // freezes the flag and only `killRef` can set it afterwards.
    let adopted = false;
    let dead = false;
    // Lets an adapter drop what it half-built when this attempt is superseded.
    const controller = new AbortController();
    const live =
      <A extends unknown[]>(fn: (...args: A) => void) =>
      (...args: A) => {
        if (!dead) fn(...args);
      };

    void (async () => {
      try {
        const create = await playerFor(current.provider);
        if (cancelled) return;

        const handle = await create(host, current, {
          onReady: live((reported) => {
            setLoading(false);
            if (reported) setDuration(reported);
            readyRef.current = true;
            arm();
          }),
          onBlocked: live(() => {
            // The browser refused to start without a tap. Not a dead set.
            idleRef.current = true;
            clearFuse();
          }),
          onProgress: live((at, length) => {
            if (loadedIdRef.current !== currentIdRef.current) return;
            lastProgressRef.current = performance.now();
            if (stallRef.current.shown) {
              // It came back by itself, which is what the live widget does.
              stallRef.current = { shown: false, nudged: false, reloaded: false };
              setNotice((n) => (n?.kind === "waiting" ? null : n));
            }
            setPosition(at);
            if (length) setDuration(length);
            // The synthetic zero an adapter sends at a swap is not sound.
            if (at > 0) markStarted();
            // Sitting at the end with no FINISH: the widget forgot to say so.
            if (length && length > 0 && at >= length - END_NEAR_S) {
              if (endRef.current === undefined) {
                const live = stateRef.current;
                const uid = live.entries[live.index]?.uid;
                endRef.current = window.setTimeout(() => {
                  endRef.current = undefined;
                  const now = stateRef.current;
                  if (now.entries[now.index]?.uid === uid && playingRef.current) advanceRef.current();
                }, END_STALL_MS);
              }
            } else {
              clearEnd();
            }
            // Progress means audio is moving. `onPlay` is not always the last
            // word — the error text used to outlive the failure that caused it.
            setError(null);
          }),
          onPlay: live(() => {
            setLoading(false);
            setError(null);
            setPlaying(true);
            userPausedRef.current = false;
            lastProgressRef.current = performance.now();
            markStarted();
            if (stateRef.current.ended) dispatch({ type: "RESUMED" });
          }),
          onPause: live(() => {
            setPlaying(false);
            // After ready a pause is a statement; before it, it may be the
            // outgoing track's.
            if (readyRef.current) {
              idleRef.current = true;
              clearFuse();
            }
          }),
          onEnded: live(() => advanceRef.current()),
          onError: live((message) => {
            setError(message);
            if (startedRef.current) {
              // It was playing a moment ago, so it is not a set that cannot be
              // played, and an hour into a mix is no time to be thrown out of
              // it. The message shows; the next progress tick clears it; and if
              // the sound really has stopped, play is one tap away.
              return;
            }
            setLoading(false);
            setPlaying(false);
            giveUpRef.current("error");
          }),
        }, controller.signal, startAt);

        // The track changed while the SDK was loading; this player is already
        // obsolete and must not be left running in the host.
        if (cancelled) {
          dead = true;
          handle.destroy();
          return;
        }
        adopted = true;
        buildAttemptsRef.current = 0;
        killRef.current = () => {
          dead = true;
        };
        handleRef.current = handle;
        setSeekable(handle.seekable);
      } catch (cause) {
        if (cancelled) return;
        // Never `cause.message`: for a script that failed to load it is the raw
        // URL, which is what the bar used to print.
        void cause;
        buildFailedRef.current = true;
        // The place to resume from was taken above, before this build began.
        // Without putting it back, every retry — the timed one, the one when
        // the network returns, the listener's own tap — built from zero, and a
        // set restored at 1:40:00 played from the top and then saved the top
        // over the place it had been.
        if (startAt > 0 && resumeAtRef.current === null) resumeAtRef.current = startAt;
        // Not skipped: a provider script that would not load says nothing about
        // this set, and the next one would fail the same way. So it is asked for
        // again, a little later each time, with the bar still loading — a blocked
        // request on a poor signal usually works the second time — and only when
        // that has run out does the bar say so and offer a retry.
        const wait = BUILD_RETRY_MS[buildAttemptsRef.current];
        if (wait !== undefined) {
          buildAttemptsRef.current += 1;
          const uid = stateRef.current.entries[stateRef.current.index]?.uid;
          window.clearTimeout(buildTimerRef.current);
          buildTimerRef.current = window.setTimeout(() => {
            const now = stateRef.current;
            if (now.entries[now.index]?.uid !== uid) return;
            if (!buildFailedRef.current || handleRef.current) return;
            buildFailedRef.current = false;
            dispatch({ type: "RETRY" });
          }, wait);
          return;
        }
        clearFuse();
        idleRef.current = true;
        setError(BUILD_FAILED);
        setLoading(false);
        setPlaying(false);
      }
    })();

    return () => {
      cancelled = true;
      if (!adopted) {
        dead = true;
        controller.abort();
      }
    };
  }, [current?.id, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // The only unconditional teardown: leaving the app entirely.
  useEffect(
    () => () => {
      window.clearTimeout(fuseRef.current);
      window.clearTimeout(endRef.current);
      window.clearTimeout(noticeTimerRef.current);
      window.clearTimeout(buildTimerRef.current);
      killRef.current();
      handleRef.current?.destroy();
      handleRef.current = null;
    },
    [],
  );

  // ── Remembering, and picking up again ──────────────────────────────────────
  //
  // Declared before the effect that saves, and only ever *reads* storage here:
  // an empty queue at mount is the app starting, not the listener closing it,
  // and must not wipe what is about to be restored.
  useEffect(() => {
    if (stateRef.current.entries.length > 0) return;
    const memory = recall();
    if (!memory) return;
    const { queue: saved, seconds } = memory;
    const live = saved.entries[saved.index]?.set;
    // Within the last half-minute of a set is "I finished it", not "resume".
    const resumable =
      live?.duration && seconds >= live.duration - 30 ? 0 : seconds;
    dormantRef.current = true;
    resumeAtRef.current = resumable > 0 ? resumable : null;
    dispatch({
      type: "PLAY_SETS",
      items: saved.entries.map((e) =>
        mint({ set: e.set, artistName: e.artistName, source: e.source }),
      ),
      start: saved.index,
    });
  }, [dispatch]);

  // The queue, when it changes.
  useEffect(() => {
    if (entries.length === 0) return undefined;
    const timer = window.setTimeout(() => {
      saveQueue(
        entries.map((e) => ({ set: e.set, artistName: e.artistName, source: e.source })),
        index,
      );
    }, 400);
    return () => window.clearTimeout(timer);
  }, [entries, index]);

  // The position, every few seconds while a set is sounding, and once more as
  // the page goes: a killed Home Screen app gets no chance to write at the end.
  useEffect(() => {
    if (!current) return undefined;
    const write = () => {
      if (dormantRef.current || !startedRef.current || !currentIdRef.current) return;
      savePosition(currentIdRef.current, positionRef.current);
    };
    const timer = window.setInterval(write, SAVE_EVERY_MS);
    const onHide = () => {
      if (document.visibilityState === "hidden") write();
    };
    window.addEventListener("pagehide", write);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", write);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── The network coming and going ───────────────────────────────────────────
  //
  // Measured on the live widget: a `load()` issued with no network is lost for
  // good — the widget never calls back and never errors, and it does not pick
  // the request up when the network returns (a minute online later it was still
  // silent, until the watchdog skipped a perfectly good set). So when the
  // network comes back and the set never began, it is asked for again. A set
  // that was playing needs no such help: the widget resumes by itself.
  useEffect(() => {
    const onOffline = () => {
      offlineRef.current = true;
    };
    const onOnline = () => {
      onlineAtRef.current = performance.now();
      const wasOffline = offlineRef.current;
      offlineRef.current = false;
      const live = stateRef.current;
      if (!live.entries[live.index] || dormantRef.current) return;
      if (buildFailedRef.current && !handleRef.current) {
        buildAttemptsRef.current = 0;
        window.clearTimeout(buildTimerRef.current);
        buildFailedRef.current = false;
        dispatch({ type: "RETRY" });
        return;
      }
      if (
        wasOffline &&
        !startedRef.current &&
        !userPausedRef.current &&
        !blockedRef.current
      ) {
        dispatch({ type: "RETRY" });
      }
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [dispatch]);

  // ── A set that was playing and has gone quiet ──────────────────────────────
  useEffect(() => {
    if (!current) return undefined;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const gap = now - last;
      last = now;
      // This timer itself was frozen — a phone in a pocket, a laptop lid — so the
      // silence since the last tick is not evidence about the widget.
      if (gap > STALL_TICK_MS * 3) {
        lastProgressRef.current = now;
        return;
      }
      if (
        !startedRef.current ||
        idleRef.current ||
        userPausedRef.current ||
        dormantRef.current ||
        !playingRef.current ||
        !handleRef.current
      ) {
        return;
      }
      const silent = now - Math.max(lastProgressRef.current, onlineAtRef.current);
      const stall = stallRef.current;
      if (silent >= STALL_NOTICE_MS && !stall.shown) {
        stall.shown = true;
        const live = stateRef.current;
        const title = live.entries[live.index]?.set.title ?? "";
        showNotice({ kind: "waiting", title, reason: "stalled" });
      }
      // An outage is the network's, and nothing here can mend it.
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (silent >= STALL_NUDGE_MS && !stall.nudged) {
        stall.nudged = true;
        try {
          handleRef.current.play();
        } catch {
          /* a widget that is not there cannot be asked */
        }
      }
      if (silent >= STALL_RELOAD_MS && !stall.reloaded) {
        stall.reloaded = true;
        recoverAtRef.current = positionRef.current;
        resumeAtRef.current = positionRef.current;
        dispatch({ type: "RETRY" });
      }
    }, STALL_TICK_MS);
    return () => window.clearInterval(timer);
  }, [current?.id, dispatch, showNotice]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lock screen / notification shade. Metadata follows the track — with this
  // entry's own DJ, not the queue's first; the handlers route the OS buttons
  // back through our own transport so the two can't drift apart.
  useEffect(() => {
    publishMetadata(current, artistName);
  }, [current, artistName]);

  useEffect(() => {
    publishPlaybackState(playing);
  }, [playing]);

  /**
   * Time actually spent listening to the current source.
   *
   * A wall clock would count the twenty minutes the phone spent in a pocket
   * paused, which is the opposite of interest. Ticking only while `playing` is
   * what makes this mean "kept listening" — and that is the whole basis for
   * showing a ticket link, so it has to be honest or the link is just an ad.
   */
  useEffect(() => {
    if (!playing) return undefined;
    const timer = setInterval(() => setListened((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [playing]);

  // Per *source*, not per `playSets` call: resuming the live set used to zero
  // the clock and take the Tickets link away from someone who had earned it,
  // whereas moving to another party's entry starts a new count.
  useEffect(() => {
    setListened(0);
  }, [source?.url]);

  useEffect(() => {
    publishPosition(position, duration);
  }, [position, duration]);

  /**
   * A set restored from the last visit has no player behind it. The first tap
   * builds one — inside the tap, which is what a browser wants before it will
   * start sound — and it opens where the last visit stopped.
   */
  const wake = useCallback((): boolean => {
    if (!dormantRef.current) return false;
    dormantRef.current = false;
    skipsRef.current = 0;
    dispatch({ type: "RETRY" });
    return true;
  }, [dispatch]);

  const playSets = useCallback(
    (
      sets: ArtistSet[],
      startIndex: number,
      name: string | null,
      from: PlaybackSource | null = null,
    ) => {
      if (sets.length === 0) return;
      const target = Math.min(Math.max(startIndex, 0), sets.length - 1);
      // The set that was restored from the last visit and has not been started:
      // tapping it is the tap that resumes it.
      const resumingRestored =
        dormantRef.current && currentIdRef.current === sets[target]?.id;
      if (!resumingRestored) {
        dormantRef.current = false;
        resumeAtRef.current = null;
      }
      listenerActed();
      dispatch({
        type: "PLAY_SETS",
        items: sets.map((set) => mint({ set, artistName: name, source: from })),
        start: target,
      });
      if (resumingRestored) {
        wake();
        return;
      }
      // Tapping the set that is already loaded should resume it, not tear the
      // player down and rebuild it from zero.
      if (handleRef.current && currentIdRef.current === sets[target]?.id) {
        handleRef.current.play();
      }
    },
    [dispatch, listenerActed, wake],
  );

  const appendSets = useCallback(
    (items: QueueItem[]) => {
      if (items.length === 0) return;
      dispatch({ type: "APPEND", items: items.map(mint) });
    },
    [dispatch],
  );

  const enqueue = useCallback(
    (items: QueueItem[]) => {
      if (items.length === 0) return;
      dispatch({ type: "ENQUEUE", items: items.map(mint) });
    },
    [dispatch],
  );

  const playNext = useCallback(
    (
      set: ArtistSet,
      name: string | null = null,
      from: PlaybackSource | null = null,
    ): number | null => {
      listenerActed();
      const live = stateRef.current;
      const playingEntry = live.entries[live.index];
      // Already the live set — resume rather than splicing a second copy of it
      // in beside itself.
      if (playingEntry && keyOf(playingEntry.set) === keyOf(set)) {
        if (!wake()) handleRef.current?.play();
        return playingEntry.uid;
      }
      dormantRef.current = false;
      resumeAtRef.current = null;
      const item = mint({ set, artistName: name, source: from });
      dispatch({ type: "PLAY_NEXT", item });
      return item.uid;
    },
    [dispatch, listenerActed, wake],
  );

  const insertAfter = useCallback(
    (
      anchorUid: number,
      set: ArtistSet,
      name: string | null = null,
      from: PlaybackSource | null = null,
    ): number | null => {
      if (stateRef.current.entries.some((e) => keyOf(e.set) === keyOf(set))) return null;
      const item = mint({ set, artistName: name, source: from });
      dispatch({ type: "INSERT_AFTER", anchorUid, item });
      return item.uid;
    },
    [dispatch],
  );

  const jumpTo = useCallback(
    (position: number) => {
      listenerActed();
      if (dormantRef.current && position === stateRef.current.index) {
        wake();
        return;
      }
      if (position !== stateRef.current.index) {
        dormantRef.current = false;
        resumeAtRef.current = null;
      }
      dispatch({ type: "JUMP", position });
    },
    [dispatch, listenerActed, wake],
  );

  const removeAt = useCallback(
    (position: number) => {
      const { entries: live } = stateRef.current;
      if (position < 0 || position >= live.length) return;
      if (live.length === 1) {
        stopRef.current();
        return;
      }
      if (position === stateRef.current.index) {
        dormantRef.current = false;
        resumeAtRef.current = null;
      }
      dispatch({ type: "REMOVE", position });
    },
    [dispatch],
  );

  /** Play, from the bar, the lock screen, or anywhere else that means "go". */
  const requestPlay = useCallback(() => {
    if (wake()) return;
    if (blockedRef.current) {
      // The queue stopped on a dead set and asked for a tap. Try that set again;
      // the notice stays until it actually plays. A set that stalled is tried
      // again from where it was.
      skipsRef.current = 0;
      blockedRef.current = false;
      idleRef.current = false;
      resumeAtRef.current = recoverAtRef.current;
      dispatch({ type: "RETRY" });
      return;
    }
    const handle = handleRef.current;
    if (!handle) {
      // A build that failed has no handle and nothing that would re-run it, so
      // Play on the bar did nothing. Gated on the failure: a tap during a
      // normal first build must not tear that build down.
      if (buildFailedRef.current) {
        buildFailedRef.current = false;
        skipsRef.current = 0;
        buildAttemptsRef.current = 0;
        window.clearTimeout(buildTimerRef.current);
        dispatch({ type: "RETRY" });
      }
      return;
    }
    skipsRef.current = 0;
    idleRef.current = false;
    userPausedRef.current = false;
    handle.play();
    arm();
  }, [dispatch, arm, wake]);

  const requestPause = useCallback(() => {
    // A listener's pause is not a stall.
    userPausedRef.current = true;
    idleRef.current = true;
    clearFuse();
    showNotice(null);
    handleRef.current?.pause();
    // The adapter confirms a pause with an event, but while a swap is in
    // flight the last `playing` is the *outgoing* track's — show Pause as
    // pressed now rather than leaving a button that says Pause on a paused
    // player.
    if (loadingRef.current) setPlaying(false);
  }, [clearFuse, showNotice]);

  const toggle = useCallback(() => {
    if (playing && !blockedRef.current) requestPause();
    else requestPlay();
  }, [playing, requestPause, requestPlay]);

  const next = useCallback(() => {
    listenerActed();
    if (stateRef.current.index < stateRef.current.entries.length - 1) {
      dormantRef.current = false;
      resumeAtRef.current = null;
    }
    dispatch({ type: "NEXT" });
  }, [dispatch, listenerActed]);
  const previous = useCallback(() => {
    listenerActed();
    // Further than a few seconds in, Previous means "from the top", on the first
    // set as much as any other. The lock screen's button comes through here too.
    if (dormantRef.current && positionRef.current > RESTART_AFTER_S) {
      resumeAtRef.current = null;
      setPosition(0);
      return;
    }
    const handle = handleRef.current;
    if (handle && !loadingRef.current && positionRef.current > RESTART_AFTER_S) {
      handle.seek(0);
      setPosition(0);
      clearEnd();
      return;
    }
    // A restored first set has nothing before it. PREV is a no-op at index 0,
    // so waking the set here built nothing and left Play with nothing to play;
    // only the lock screen could reach this, since the bar's own button is
    // disabled on the first set.
    if (dormantRef.current && stateRef.current.index === 0) return;
    dormantRef.current = false;
    resumeAtRef.current = null;
    dispatch({ type: "PREV" });
  }, [dispatch, listenerActed, clearEnd]);

  const seek = useCallback((seconds: number) => {
    // Guarded like `toggle`. Between a track change and the adapter resolving,
    // there is a window where the timeline already has a length (seeded from
    // the set's own metadata) but no player to drive — optional-chaining the
    // call would drop the seek while `setPosition` still moved the playhead,
    // so the bar would show a position playback never went to. The same window
    // applies to the OS: a lock-screen seekto arrives with no clamp at all.
    if (dormantRef.current && Number.isFinite(seconds)) {
      // Nothing is loaded yet; the set will open where the listener put it.
      const at = Math.max(0, seconds);
      resumeAtRef.current = at > 0 ? at : null;
      setPosition(at);
      return;
    }
    const handle = handleRef.current;
    if (!handle || loadingRef.current || !Number.isFinite(seconds)) return;
    const length = durationRef.current;
    // Never to the very end: the widget would play out and FINISH, which ends the
    // set and advances the queue. A listener who drags to the far right wants the
    // last moments, not the next set. Here rather than in the bar so the lock
    // screen's seekto gets it too.
    const cap = length && length > 0 ? Math.max(0, length - SEEK_TAIL_S) : seconds;
    const clamped = Math.max(0, Math.min(seconds, cap));
    handle.seek(clamped);
    setPosition(clamped);
  }, []);

  const stop = useCallback(() => {
    // Synchronously, before anything re-renders: a lookup's `.then` can run
    // before the next render, and it must already see that Close happened.
    epochRef.current += 1;
    clearFuse();
    clearEnd();
    skipsRef.current = 0;
    blockedRef.current = false;
    showNotice(null);
    destroyHandle();
    window.clearTimeout(buildTimerRef.current);
    dormantRef.current = false;
    resumeAtRef.current = null;
    recoverAtRef.current = null;
    forget();
    currentIdRef.current = null;
    buildFailedRef.current = false;
    dispatch({ type: "STOP" });
    setListened(0);
    setPlaying(false);
    setLoading(false);
    setPosition(0);
    setDuration(null);
    setError(null);
  }, [dispatch, destroyHandle, clearFuse, clearEnd, showNotice]);
  stopRef.current = stop;

  const getEpoch = useCallback(() => epochRef.current, []);

  useEffect(() => {
    if (!current) {
      bindHandlers(null);
      return undefined;
    }
    bindHandlers({
      // The same paths as the bar's own button, so a tap on the lock screen
      // wakes a restored set, retries a stopped one and keeps the watchdog's
      // bookkeeping straight, instead of poking the widget behind its back.
      play: requestPlay,
      pause: requestPause,
      next,
      previous,
      seek,
    });
    return () => bindHandlers(null);
  }, [current, next, previous, seek, requestPlay, requestPause]);

  const isCurrent = useCallback(
    (setId: string) => current?.id === setId,
    [current?.id], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const value = useMemo<PlayerContextValue>(
    () => ({
      queue,
      entries,
      index,
      current,
      artistName,
      source,
      listened,
      playing,
      loading,
      position,
      duration,
      seekable,
      error,
      notice,
      hasNext,
      hasPrevious,
      playSets,
      appendSets,
      enqueue,
      playNext,
      insertAfter,
      jumpTo,
      removeAt,
      toggle,
      next,
      previous,
      seek,
      stop,
      isCurrent,
      getEpoch,
    }),
    [
      queue,
      entries,
      index,
      current,
      artistName,
      source,
      listened,
      playing,
      loading,
      position,
      duration,
      seekable,
      error,
      notice,
      hasNext,
      hasPrevious,
      playSets,
      appendSets,
      enqueue,
      playNext,
      insertAfter,
      jumpTo,
      removeAt,
      toggle,
      next,
      previous,
      seek,
      stop,
      isCurrent,
      getEpoch,
    ],
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerContextValue {
  const context = useContext(PlayerContext);
  if (!context) throw new Error("usePlayer must be used within a PlayerProvider");
  return context;
}
