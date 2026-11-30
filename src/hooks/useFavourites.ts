import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  addFavourite,
  exportFavourites,
  favouritesNotSaved,
  getFavourites,
  hasFavourite,
  importFavourites,
  listFavourites,
  removeFavourite,
  setFavourites,
  subscribeFavourites,
  toggleFavourite,
  type FavouriteInput,
  type FavouriteKind,
  type FavouriteRef,
  type FavouritesDoc,
  type ImportResult,
  type KindMap,
} from "@/lib/favourites";

/**
 * The listener's stars, as React state.
 *
 * Backed by one module-level store (see `lib/favourites.ts`), so every
 * component sees the same document, a star pressed in a sheet updates the card
 * behind it in the same frame, and another tab's change arrives through the
 * `storage` event. Nothing is fetched and nothing is sent.
 */
export function useFavourites() {
  const doc = useSyncExternalStore(subscribeFavourites, getFavourites, getFavourites);
  const notSaved = useSyncExternalStore(subscribeFavourites, favouritesNotSaved, favouritesNotSaved);

  const has = useCallback(
    (kind: FavouriteKind, ref: FavouriteRef) => hasFavourite(doc, kind, ref),
    [doc],
  );
  const toggle = useCallback(
    <K extends FavouriteKind>(kind: K, input: FavouriteInput<K>) =>
      setFavourites(toggleFavourite(getFavourites(), kind, input)),
    [],
  );
  const add = useCallback(
    <K extends FavouriteKind>(kind: K, input: FavouriteInput<K>) =>
      setFavourites(addFavourite(getFavourites(), kind, input)),
    [],
  );
  const remove = useCallback(
    (kind: FavouriteKind, ref: FavouriteRef) => setFavourites(removeFavourite(getFavourites(), kind, ref)),
    [],
  );
  const list = useCallback(<K extends FavouriteKind>(kind: K): KindMap[K][] => listFavourites(doc, kind), [doc]);
  const exportText = useCallback(() => exportFavourites(getFavourites()), []);
  const importText = useCallback((input: string): ImportResult => {
    const result = importFavourites(getFavourites(), input);
    if (result.ok) setFavourites(result.doc);
    return result;
  }, []);

  return useMemo(
    () => ({ doc, has, toggle, add, remove, list, exportText, importText, notSaved }),
    [doc, has, toggle, add, remove, list, exportText, importText, notSaved],
  );
}

/**
 * Is this one starred? A boolean snapshot, so a card re-renders only when its
 * own answer changes, not whenever anything anywhere is starred.
 */
export function useIsFavourite(kind: FavouriteKind, ref: FavouriteRef): boolean {
  const id = ref.id ?? null;
  const name = ref.name ?? null;
  const provider = ref.provider;
  const snapshot = useCallback(
    () => hasFavourite(getFavourites(), kind, { id, name, provider }),
    [kind, id, name, provider],
  );
  return useSyncExternalStore(subscribeFavourites, snapshot, snapshot);
}

export type { FavouritesDoc };
