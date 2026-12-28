// The one place every list shows, or everywhere (decision NNNN). Kept in the page's own storage, so the next start shows
// the same.

import { useMemo, useSyncExternalStore } from "react";
import type { Place } from "../../shared/place.js";

const STORE = "moonvane.place";

/** `repository`: the one of the place's repositories that Pull requests alone shows, by `repositoryOf`; null for all. */
export type Narrowed = { place: Place; repository: Place | null };

const placeIn = (v: unknown): Place | null =>
  typeof v === "object" && v !== null && "id" in v && "name" in v ? { id: String(v.id), name: String(v.name) } : null;

function read(text: string | null): Narrowed | null {
  const kept: unknown = text === null ? null : JSON.parse(text);
  if (typeof kept !== "object" || kept === null || !("place" in kept)) return null;
  const place = placeIn(kept.place);
  return place && { place, repository: "repository" in kept ? placeIn(kept.repository) : null };
}

const listeners = new Set<() => void>();
function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/** Narrows every list to a place, or shows them everywhere again. */
export function narrowTo(place: Place | null, repository: Place | null = null): void {
  if (place) localStorage.setItem(STORE, JSON.stringify({ place: { id: place.id, name: place.name }, repository }));
  else localStorage.removeItem(STORE);
  for (const tell of listeners) tell();
}

/** What every list is narrowed to; null for everywhere. */
export function useNarrowed(): Narrowed | null {
  const text = useSyncExternalStore(subscribe, () => localStorage.getItem(STORE));
  return useMemo(() => read(text), [text]);
}

/** The place alone, for a list where a repository of it can't be picked. */
export const useNarrowedPlace = (): Place | null => useNarrowed()?.place ?? null;
