/** What to do next about one of yours: a button with its shortcut, or the words that stand in its place. Null for none. */
export type NextStep = Step | string | null;

export type Step = { label: string; shortcut: "pulls.merge" | "pulls.start"; note: string; run: () => void };
