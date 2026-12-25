/** What to do next about one of yours: a button with its key, or the words that stand in its place. Null for none. */
export type NextStep = { label: string; kbd: "M" | "S"; note: string; run: () => void } | string | null;
