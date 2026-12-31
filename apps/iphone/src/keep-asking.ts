/** How long the computer gets to answer, and how long until it is asked again. */
export const ANSWER_MS = 10_000;
export const AGAIN_MS = 5_000;

export type Asking = {
  /** Asks at once; settles when that is answered, or was replaced by a newer one. */
  now: () => Promise<void>;
  stop: () => void;
};

/** Asks the computer for MoonVane's page until it gives it, then says so once. */
export function keepAsking(host: string, onReached: () => void): Asking {
  let asked: AbortController | null = null;
  let next: ReturnType<typeof setTimeout>;
  const now = async () => {
    clearTimeout(next);
    asked?.abort();
    const mine = new AbortController();
    asked = mine;
    const late = setTimeout(() => mine.abort(), ANSWER_MS);
    // No answer is what this screen is about, so it needs no words of its own.
    const ok = await fetch(`https://${host}/`, { method: "HEAD", signal: mine.signal }).then(
      (res) => res.ok,
      () => false,
    );
    clearTimeout(late);
    if (asked !== mine) return;
    if (ok) onReached();
    else next = setTimeout(now, AGAIN_MS);
  };
  next = setTimeout(now, AGAIN_MS);
  return {
    now,
    stop: () => {
      clearTimeout(next);
      asked?.abort();
      asked = null;
    },
  };
}
