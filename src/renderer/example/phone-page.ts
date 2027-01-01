// The page a phone gets from MoonVane (decision 1651), in the example. The computer it would ask over Tailscale is made up
// here, in the page itself: the example's frame reaches no network, and nothing of this tries to.

import {
  BEAT_MS,
  computerOf,
  PHONE_LIST,
  PHONE_PUSH,
  type PhoneAnswer,
  type PhoneAt,
  type PhoneRow,
  type PhoneSends,
  type PhoneShown,
} from "../../shared/phone.js";
import { board, HOST, isOpened, opened } from "./phone-data.js";
import "./phone-page.css";

/** As long as main holds an answer from the start. */
const UNDO_MS = 8000;
const LOOK_MS = 20;

type Stream = { at: PhoneAt; onmessage: ((e: { data: string }) => void) | null };
const streams = new Set<Stream>();
let list = board();
const answered = new Map<string, { was: PhoneRow; leaves: ReturnType<typeof setTimeout> }>();
const unread: Record<string, string[]> = {};

function shownAt({ session }: PhoneAt): PhoneShown {
  const has = isOpened(session) ? opened(session) : null;
  const card = has?.card && list.waiting.some((r) => r.id === has.card?.id && !answered.has(r.id)) ? has.card : null;
  return {
    computer: computerOf(HOST),
    ...list,
    session: has && { ...has.session, unread: unread[has.session.id] ?? [] },
    card,
  };
}

const tell = () => {
  for (const { at, onmessage } of streams) onmessage?.({ data: JSON.stringify(shownAt(at)) });
};

/** Someone at the computer answers the card, so it leaves the phone's list. */
export function answerAtComputer(card: string): void {
  list = { ...list, waiting: list.waiting.filter((r) => r.id !== card) };
  tell();
}

const wordOf = (answer: PhoneAnswer) =>
  "decision" in answer ? { allow: "Allowed", deny: "Denied" }[answer.decision] : "Answered";
const put = (row: PhoneRow) => {
  list = { ...list, waiting: list.waiting.map((r) => (r.id === row.id ? row : r)) };
};

/** What MoonVane does with what the page sends. */
const takes: { [P in keyof PhoneSends]: (body: PhoneSends[P]) => void } = {
  "/api/answer": ({ card, answer }) => {
    const was = list.waiting.find((r) => r.id === card);
    if (!was) return;
    const leaves = setTimeout(() => {
      answered.delete(card);
      answerAtComputer(card);
    }, UNDO_MS);
    answered.set(card, { was, leaves });
    put({ ...was, ring: "done", line: wordOf(answer), until: Date.now() + UNDO_MS });
  },
  "/api/undo": ({ card }) => {
    const sent = answered.get(card);
    if (!sent) return;
    clearTimeout(sent.leaves);
    answered.delete(card);
    put(sent.was);
  },
  "/api/message": ({ session, text }) => {
    unread[session] = [...(unread[session] ?? []), text];
  },
  "/api/dismiss": ({ card }) => {
    answerAtComputer(card);
  },
};
const isSent = (path: string): path is keyof PhoneSends => path in takes;

async function asked(path: string, { body }: RequestInit = {}): Promise<Response> {
  if (isSent(path)) {
    // The page's own words, by the type it sends them with.
    (takes[path] as (body: unknown) => void)(JSON.parse(String(body)));
    tell();
  } else if (path !== PHONE_PUSH) throw new Error(`This is an example, so nothing answers at ${path}.`);
  return new Response("");
}

/** The page's stream of what MoonVane has, told on each change and on each beat. */
class Told implements Stream {
  onmessage: Stream["onmessage"] = null;
  readonly at: PhoneAt;
  private readonly beat = setInterval(() => this.say(), BEAT_MS);
  constructor(path: string) {
    const named = new URLSearchParams(path.slice(PHONE_LIST.length));
    this.at = { session: named.get("session"), card: named.get("card") };
    streams.add(this);
    setTimeout(() => this.say());
  }
  private say() {
    if (streams.has(this)) this.onmessage?.({ data: JSON.stringify(shownAt(this.at)) });
  }
  close() {
    streams.delete(this);
    clearInterval(this.beat);
  }
}

const worker = new EventTarget();

/** You tap a notification of this card, as phone-push.js then tells the page. */
export const tapNotification = (at: PhoneAt) => worker.dispatchEvent(new MessageEvent("message", { data: at }));

/** The iPhone's own part in notifications: it asks you, and here you said yes. */
function installNotifications(): void {
  const push = { subscribe: async () => ({ endpoint: "made up" }), getSubscription: async () => null };
  let permission = "default";
  const Asks = {
    get permission() {
      return permission;
    },
    requestPermission: async () => {
      permission = "granted";
      return permission;
    },
  };
  const ready = Promise.resolve({ pushManager: push });
  Object.defineProperty(window, "Notification", { value: Asks });
  Object.defineProperty(navigator, "serviceWorker", {
    value: Object.assign(worker, { ready, register: () => ready }),
  });
}

/** Shows the phone's page, ends once it has its list. `asks`: this phone wasn't asked yet if it takes notifications. */
export async function showPhone(asks = false): Promise<void> {
  // Made again here, once the example's clock is set.
  list = board();
  Object.assign(window, { fetch: asked, EventSource: Told });
  if (asks) installNotifications();
  else Reflect.deleteProperty(window, "PushManager");
  document.body.dataset.phone = "";
  await import("../phone/main.js");
  while (!document.querySelector(".kp")) await new Promise((done) => setTimeout(done, LOOK_MS));
}
