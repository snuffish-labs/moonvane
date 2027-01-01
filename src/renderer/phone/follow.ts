import { BEAT_MS, PHONE_LIST, type PhoneAt, type PhoneShown } from "../../shared/phone.js";
import { errorText } from "../error-text.js";

/** How long the page waits before it asks again. */
const AGAIN_MS = 3000;
/** How long it waits to hear why: a request into a network that is gone can hang for minutes. */
const WHY_MS = 5000;
/** Two beats missed: the network can drop without the browser noticing. */
const QUIET_MS = 2.5 * BEAT_MS;

export type Heard = {
  onShown: (shown: PhoneShown) => void;
  /** Nothing comes any more; it goes on trying. */
  onLost: (why: string) => void;
  /** This phone isn't paired, or was removed: it stops. `onServer`: a server serves this page, not a desktop app. */
  onUnpaired: (onServer: boolean) => void;
};

/** Why the list can't be followed, or that this phone isn't paired; an event stream doesn't say. */
async function trouble(): Promise<{ why: string } | { onServer: boolean }> {
  try {
    const reply = await fetch("/api/computer", { signal: AbortSignal.timeout(WHY_MS) });
    if (reply.ok) return { why: "MoonVane stopped answering." };
    if (reply.status === 401) return { onServer: reply.headers.get("X-MoonVane-Server") === "1" };
    return { why: await reply.text() };
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") return { why: "Your computer doesn't answer." };
    return { why: errorText(err) };
  }
}

/** Follows the list, and what is open at `at`, over every drop of the network, and at once when the page is shown again; returns how to stop. */
export function follow(at: PhoneAt, { onShown, onLost, onUnpaired }: Heard): () => void {
  const open = Object.entries(at).flatMap(([name, id]) => (id === null ? [] : [[name, id]]));
  const path = open.length > 0 ? `${PHONE_LIST}?${new URLSearchParams(open)}` : PHONE_LIST;
  let source: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    source?.close();
    document.removeEventListener("visibilitychange", onVisible);
  };
  const lose = async () => {
    const lost = source;
    source?.close();
    clearTimeout(timer);
    const found = await trouble();
    // Shown again meanwhile, it follows another one.
    if (stopped || source !== lost) return;
    if ("onServer" in found) {
      stop();
      onUnpaired(found.onServer);
      return;
    }
    onLost(found.why);
    timer = setTimeout(start, AGAIN_MS);
  };
  const start = () => {
    clearTimeout(timer);
    source?.close();
    source = new EventSource(path);
    source.onerror = () => void lose();
    source.onmessage = (e: MessageEvent<string>) => {
      clearTimeout(timer);
      timer = setTimeout(() => void lose(), QUIET_MS);
      // From MoonVane's own port, by the same type.
      onShown(JSON.parse(e.data) as PhoneShown);
    };
    timer = setTimeout(() => void lose(), QUIET_MS);
  };
  // iOS ends a page's connections while it is away, and tells it late.
  const onVisible = () => {
    if (document.visibilityState === "visible") start();
  };
  document.addEventListener("visibilitychange", onVisible);
  start();
  return stop;
}
