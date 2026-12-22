// How long Azure DevOps asks to be left alone. It sends `Retry-After` with a refusal, and also with an answer it held
// back because you ask a lot, so every answer is looked at.

/** The header's wait in milliseconds from `now`: it holds seconds or a date. */
function waitOf(header: string | null, now: number): number {
  if (header === null) return 0;
  const seconds = Number(header);
  const ms = Number.isNaN(seconds) ? Date.parse(header) - now : seconds * 1000;
  // An unreadable header asks for nothing.
  return Number.isNaN(ms) ? 0 : Math.max(0, ms);
}

/** `get`, and the longest wait asked for through it so far, in milliseconds from now. */
export function heeding(get: typeof fetch, now: () => number = Date.now): { get: typeof fetch; wait(): number } {
  let until = 0;
  return {
    get: async (url, init) => {
      const res = await get(url, init);
      until = Math.max(until, now() + waitOf(res.headers.get("retry-after"), now()));
      return res;
    },
    wait: () => Math.max(0, until - now()),
  };
}
