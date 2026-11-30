import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Event } from "@/types/event";

/** How far back an answer looked, and whether asking further could find more. */
export interface SearchRange {
  back: number;
  more: boolean;
  /** The value to pass as `back` for "Search further back"; null at the edge. */
  next: number | null;
}

/** Days of the past a search covers until the person asks for more. */
export const DEFAULT_BACK = 30;

export interface SearchResponse {
  q: string;
  /** Absent from a server that predates ranges. */
  range?: SearchRange;
  upcoming: Event[];
  past: Event[];
  truncated: boolean;
  /** The recent band: 120 days back, 45 ahead. What "thin" is judged against. */
  coverage?: { indexed: number; window: number };
  /**
   * Nights older than that band which the index holds, because someone browsed
   * or searched them. Sparse by design, so it is reported on its own and never
   * folded into `coverage`. `null` when there is no database; absent from a
   * server that predates it, which the sheet treats the same way.
   */
  older?: { days: number; oldest: string | null } | null;
}

/** Below this a search matches half the city and costs a round trip to say so. */
export const MIN_QUERY = 2;

/** Long enough that a normal typing pause doesn't fire, short enough to feel live. */
const DEBOUNCE_MS = 350;

const STALE_TIME = 10 * 60 * 1000;

/**
 * The request carries the term lowercased with whitespace collapsed, so
 * "Theo Parrish" and "theo  parrish" are one edge-cache entry rather than two
 * trips to RA. The server applies the same rule (`cacheTerm`).
 */
export function requestTerm(term: string): string {
  return term.trim().replace(/\s+/g, " ").toLowerCase();
}

/** `back` is left off the URL at its default, so the default shares one edge entry. */
export function searchUrl(q: string, back: number = DEFAULT_BACK): string {
  const base = `/api/search?q=${encodeURIComponent(requestTerm(q))}`;
  return back === DEFAULT_BACK ? base : `${base}&back=${back}`;
}

async function fetchSearch(q: string, back: number, signal?: AbortSignal): Promise<SearchResponse> {
  const res = await fetch(searchUrl(q, back), { signal });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Search failed");
  }
  // `q` is what the person typed, not the folded copy the server echoes, so the
  // recent-searches list keeps their capitals.
  return { ...((await res.json()) as SearchResponse), q };
}

/** Holds back a fast-changing value until it settles. */
function useDebounced<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/**
 * Searches events by term.
 *
 * Debounced rather than fired per keystroke: each search costs several upstream
 * requests, so typing "bossa nova" un-debounced would be ten searches to answer
 * one question. `keepPreviousData` holds the last results on screen while the
 * next lands, so refining a query doesn't flash an empty list.
 */
export function useSearch(query: string, back: number = DEFAULT_BACK) {
  const term = useDebounced(query.trim(), DEBOUNCE_MS);
  const enabled = term.length >= MIN_QUERY;

  const result = useQuery({
    queryKey: ["search", term, back],
    queryFn: ({ signal }) => fetchSearch(term, back, signal),
    enabled,
    staleTime: STALE_TIME,
    placeholderData: keepPreviousData,
    retry: 1,
  });

  return {
    ...result,
    /** True while the user has typed something the debounce hasn't sent yet. */
    pending: enabled && term !== query.trim(),
    enabled,
  };
}
