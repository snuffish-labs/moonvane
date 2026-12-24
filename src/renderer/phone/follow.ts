import { BEAT_MS, PHONE_LIST, type PhoneList } from "../../shared/phone.js";
import { errorText } from "../error-text.js";

/** How long the page waits before it asks again. */
const AGAIN_MS = 3000;
/** Two beats missed: the network can drop without the browser noticing. */
const QUIET_MS = 2.5 * BEAT_MS;

export type Heard = {
  onList: (list: PhoneList) => void;
  /** Nothing comes any more; it goes on trying. */
  onLost: (why: string) => void;
  /** This phone isn't paired, or was removed: it stops. */
  onUnpaired: () => void;
};

/** Why the list can't be followed, or null when this phone isn't paired; an event stream doesn't say. */
async function trouble(): Promise<string | null> {
  try {
    const reply = await fetch("/api/computer");
    if (reply.ok) return "MoonVane stopped answering.";
    return reply.status === 401 ? null : await reply.text();
  } catch (err) {
    return errorText(err);
  }
}

/** Follows the list over every drop of the network, and at once when the page is shown again; returns how to stop. */
export function followList({ onList, onLost, onUnpaired }: Heard): () => void {
  let source: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    source?.close();
    document.removeEventListener("visibilitychange", onShown);
  };
  const lose = async () => {
    const lost = source;
    source?.close();
    clearTimeout(timer);
    const why = await trouble();
    // Shown again meanwhile, it follows another one.
    if (stopped || source !== lost) return;
    if (why === null) {
      stop();
      onUnpaired();
      return;
    }
    onLost(why);
    timer = setTimeout(start, AGAIN_MS);
  };
  const start = () => {
    clearTimeout(timer);
    source?.close();
    source = new EventSource(PHONE_LIST);
    source.onerror = () => void lose();
    source.onmessage = (e: MessageEvent<string>) => {
      clearTimeout(timer);
      timer = setTimeout(() => void lose(), QUIET_MS);
      // From MoonVane's own port, by the same type.
      onList(JSON.parse(e.data) as PhoneList);
    };
    timer = setTimeout(() => void lose(), QUIET_MS);
  };
  // iOS ends a page's connections while it is away, and tells it late.
  const onShown = () => {
    if (document.visibilityState === "visible") start();
  };
  document.addEventListener("visibilitychange", onShown);
  start();
  return stop;
}
