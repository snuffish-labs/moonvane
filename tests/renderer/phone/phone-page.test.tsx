// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PhonePage } from "../../../src/renderer/phone/PhonePage.js";
import type { PhoneShown } from "../../../src/shared/phone.js";

/** The phone's way in, as src/main/phone/phone-door.ts answers. */
let paired: boolean;
const sent: unknown[] = [];
const LIST: PhoneShown = {
  computer: "studio-mac",
  waiting: [
    {
      ...{ id: "c1", session: "1", name: "Refund table", line: "Approve Bash: git push" },
      ...{ ring: "waiting", at: Date.now() - 4 * 60_000 },
    },
  ],
  sessions: [{ id: "2", session: "link-2", name: "Checkout copy", line: "Idle", ring: "idle", at: Date.now() }],
  session: null,
  card: null,
};
const words = (text: string) => [{ from: "claude" as const, text }];
const SESSION: NonNullable<PhoneShown["session"]> = {
  ...{ id: "link-2", name: "Checkout copy", ring: "working", line: "Run the tests", at: Date.now() - 6 * 60_000 },
  running: true,
  latest: { words: [{ from: "you", text: "Round once" }, ...words("It is **rounded** once.")] },
  unread: [],
};
const CARD: NonNullable<PhoneShown["card"]> = {
  ...{ id: "c1", name: "Refund table", folder: "shop-web", title: "Approve Bash?", at: Date.now() - 4 * 60_000 },
  ask: { kind: "approval", detail: "git push origin refund-table" },
};
/** What the page sent, and why MoonVane refuses it. */
let posted: [string, unknown][];
let refusal: string | null;
/** The page's event streams, newest last. */
let streams: Stream[];
class Stream {
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(readonly path: string) {
    streams.push(this);
    queueMicrotask(() => (paired ? this.say(LIST) : this.onerror?.()));
  }
  say(list: PhoneShown) {
    if (!this.closed) this.onmessage?.({ data: JSON.stringify(list) });
  }
  close() {
    this.closed = true;
  }
}
const text = (body: string, status: number) => new Response(body, { status });

beforeEach(() => {
  paired = false;
  sent.length = 0;
  streams = [];
  posted = [];
  refusal = null;
  vi.stubGlobal("EventSource", Stream);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path === "/api/computer") return paired ? Response.json({ computer: "studio-mac" }) : text("Not paired.", 401);
    if (path !== "/pair") {
      posted.push([path, JSON.parse(String(init?.body))]);
      return refusal === null ? new Response(null, { status: 204 }) : text(refusal, 409);
    }
    const asked: { code: string } = JSON.parse(String(init?.body));
    sent.push(asked);
    if (asked.code !== "7QK4-M2XD") return text("That code doesn't work. Make a new one in MoonVane.", 403);
    paired = true;
    return new Response(null, { status: 204 });
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  location.hash = "";
  vi.unstubAllGlobals();
});

it("pairs with the scanned code, only once Pair is pressed", async () => {
  location.hash = "#7QK4-M2XD";
  render(<PhonePage />);
  const code = await screen.findByLabelText<HTMLInputElement>("Code");
  expect(code.value).toBe("7QK4-M2XD");
  // Used up in Safari, it wouldn't pair the page on the Home Screen, which has cookies of its own.
  expect(screen.getByText(/First add this page to your Home Screen/)).toBeDefined();
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Pair" }));
  await screen.findByText("studio-mac · heard from just now");
  expect(sent).toEqual([{ code: "7QK4-M2XD", name: "Phone" }]);
});

it("pairs by itself in the iPhone app, once, under a name of its own", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0) MoonVaneApp");
  location.hash = "#7QK4-M2XD";
  render(<PhonePage />);
  // The computer's name stands in the app's own row.
  await screen.findByText("Heard from just now");
  expect(sent).toEqual([{ code: "7QK4-M2XD", name: "iPhone app" }]);
  // Loaded again, it must not try a code that is used up.
  expect(location.hash).toBe("");
});

it("tells the iPhone app how many cards wait, without the one you just answered", async () => {
  const told: string[] = [];
  vi.stubGlobal("ReactNativeWebView", { postMessage: (said: string) => told.push(said) });
  paired = true;
  render(<PhonePage />);
  await waitFor(() => expect(told).toEqual(["0", "1"]));
  const answered = LIST.waiting.map((row) => ({ ...row, until: Date.now() + 8000 }));
  act(() => streams.at(-1)?.say({ ...LIST, waiting: answered }));
  expect(told).toEqual(["0", "1", "0"]);
  act(() => streams.at(-1)?.say(LIST));
  vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Load failed")));
  // What it said before the computer went away is no longer known.
  await act(async () => streams.at(-1)?.onerror?.());
  expect(told).toEqual(["0", "1", "0", "1", "offline"]);
});

it("shows the status strip, dimmed list and recovery footer on a mid-session drop in the iPhone app", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0) MoonVaneApp");
  const told: string[] = [];
  vi.stubGlobal("ReactNativeWebView", { postMessage: (said: string) => told.push(said) });
  paired = true;
  render(<PhonePage />);
  await screen.findByText("Heard from just now");
  const works = fetch;
  vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Load failed")));
  await act(async () => streams.at(-1)?.onerror?.());
  expect(screen.getByRole("status").textContent).toContain("Can't reach studio-mac");
  expect(screen.getByRole("main").getAttribute("data-lost")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "3 checks ›" }));
  fireEvent.click(screen.getByRole("button", { name: "Open Tailscale" }));
  expect(told.slice(-3)).toEqual(["offline", "checks", "tailscale"]);
  vi.stubGlobal("fetch", works);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("Heard from just now");
  expect(screen.getByRole("main").getAttribute("data-lost")).toBeNull();
  expect(screen.queryByRole("button", { name: "Open Tailscale" })).toBeNull();
});

it("doesn't ask to be put on the Home Screen in the iPhone app, and says why a scanned code didn't work", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0) MoonVaneApp");
  location.hash = "#AAAA-AAAA";
  render(<PhonePage />);
  expect((await screen.findByRole("alert")).textContent).toContain("That code doesn't work");
  expect(screen.queryByText(/Home Screen/)).toBeNull();
  expect(sent).toHaveLength(1);
});

it("opens on an empty field when the address holds something else", async () => {
  location.hash = "#%";
  render(<PhonePage />);
  expect((await screen.findByLabelText<HTMLInputElement>("Code")).value).toBe("");
});

it("says why a code didn't work, and keeps it to correct", async () => {
  render(<PhonePage />);
  const code = await screen.findByLabelText<HTMLInputElement>("Code");
  fireEvent.change(code, { target: { value: "7QK4" } });
  fireEvent.click(screen.getByRole("button", { name: "Pair" }));
  expect((await screen.findByRole("alert")).textContent).toContain("That code doesn't work");
  expect(code.value).toBe("7QK4");
});

it("says so when the computer can't be reached, and tries again", async () => {
  const works = fetch;
  vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Load failed")));
  render(<PhonePage />);
  await screen.findByRole("heading", { name: "Can't reach MoonVane" });
  vi.stubGlobal("fetch", works);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByRole("heading", { name: "Pair this phone" });
});

it("lists what needs you and the sessions, as MoonVane last said them", async () => {
  paired = true;
  render(<PhonePage />);
  expect((await screen.findByText("Refund table")).closest("li")?.textContent).toContain("4 min");
  act(() => streams.at(-1)?.say({ ...LIST, waiting: [] }));
  expect(screen.getByText("Nothing needs you.")).toBeDefined();
  expect(screen.getByText("Checkout copy")).toBeDefined();
});

it("keeps the rows when the network drops, says since when, and goes on by itself", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  paired = true;
  const works = fetch;
  render(<PhonePage />);
  await screen.findByText("Refund table");
  vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Load failed")));
  act(() => streams.at(-1)?.onerror?.());
  expect((await screen.findByRole("status")).textContent).toMatch(/^Can't reach studio-mac since \d\d.\d\d/);
  expect(screen.getByText("Refund table")).toBeDefined();
  vi.stubGlobal("fetch", works);
  await act(() => vi.advanceTimersByTimeAsync(3000));
  await screen.findByText("studio-mac · heard from just now");
  expect(streams).toHaveLength(2);
});

it("notices a computer that went silent, and asks again at once when the page is shown", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  paired = true;
  render(<PhonePage />);
  await screen.findByText("Refund table");
  vi.stubGlobal("fetch", (_: string, { signal }: RequestInit) => {
    return new Promise((_ok, fail) => signal?.addEventListener("abort", () => fail(signal.reason)));
  });
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const gone = new AbortController();
    setTimeout(() => gone.abort(new DOMException("Too long", "TimeoutError")), ms);
    return gone.signal;
  });
  await act(() => vi.advanceTimersByTimeAsync(40_000));
  expect(streams.at(-1)?.closed).toBe(true);
  expect(streams).toHaveLength(1);
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(screen.getByText(/^Can't reach studio-mac/)).toBeDefined();
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await waitFor(() => expect(streams).toHaveLength(2));
});

it("goes back to pairing once the phone is removed, and shows no session any more", async () => {
  paired = true;
  render(<PhonePage />);
  await screen.findByText("Refund table");
  paired = false;
  act(() => streams.at(-1)?.onerror?.());
  await screen.findByRole("heading", { name: "Pair this phone" });
  expect(screen.queryByText("Refund table")).toBeNull();
});

/** Opens a row and gives its page what MoonVane says of it. */
async function open(row: string, shown: Partial<PhoneShown>) {
  paired = true;
  render(<PhonePage />);
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(row) }));
  await act(async () => undefined);
  act(() => streams.at(-1)?.say({ ...LIST, ...shown }));
}
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const session = { ...SESSION, id: "1", name: "Refund table", ring: "waiting" as const };

it("opens the session, not a card, for what is asked in its chat", async () => {
  paired = true;
  render(<PhonePage />);
  await screen.findByText("Refund table");
  act(() => streams.at(-1)?.say({ ...LIST, waiting: LIST.waiting.map((row) => ({ ...row, inChat: true as const })) }));
  fireEvent.click(screen.getByRole("button", { name: /Refund table/ }));
  await act(async () => undefined);
  expect(streams.at(-1)?.path).toBe("/api/list?session=1");
});

it("shows a card's whole command and Claude's last words, and goes back to the list once it is allowed", async () => {
  await open("Refund table", { card: CARD, session });
  expect(streams.at(-1)?.path).toBe("/api/list?session=1&card=c1");
  expect(screen.getByText("git push origin refund-table")).toBeDefined();
  expect(screen.getByText("shop-web · waiting 4 min")).toBeDefined();
  expect(screen.getByText("rounded").tagName).toBe("STRONG");
  await press("Allow");
  expect(posted).toEqual([["/api/answer", { session: "1", card: "c1", answer: { decision: "allow" } }]]);
  expect(screen.getByRole("heading", { name: "Needs you" })).toBeDefined();
  expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe("Answered Refund table.");
  expect(streams.at(-1)?.path).toBe("/api/list");
});

it("shows a command's description above the command on a phone approval card", async () => {
  const withDesc: PhoneShown["card"] = {
    ...CARD,
    ask: { kind: "approval", detail: "git push origin refund-table", description: "Push the refund-table branch" },
  };
  await open("Refund table", { card: withDesc, session });
  const why = document.querySelector(".kp-why");
  const cmd = document.querySelector(".kp-cmd");
  expect(why?.textContent).toBe("Push the refund-table branch");
  expect(cmd?.textContent).toBe("git push origin refund-table");
  expect(why && cmd ? Boolean(why.compareDocumentPosition(cmd) & Node.DOCUMENT_POSITION_FOLLOWING) : false).toBe(true);
});

it("asks why before it denies, and stays with the reason when MoonVane doesn't take it", async () => {
  refusal = "This no longer waits.";
  await open("Refund table", { card: CARD, session });
  await press("Deny…");
  expect(posted).toEqual([]);
  type("Why, or what to do instead", "Not yet");
  await press("Deny");
  expect(posted[0]?.[1]).toMatchObject({ answer: { decision: "deny", note: "Not yet" } });
  expect(screen.getByRole("alert").textContent).toBe("This no longer waits.");
  expect(screen.getByLabelText<HTMLTextAreaElement>("Why, or what to do instead").value).toBe("Not yet");
});

it("asks a card's questions one at a time, and sends them together", async () => {
  const options = [
    { label: "All", description: "As you left it" },
    { label: "None", description: "As today" },
  ];
  const questions = [
    { question: "Which filters stay?", header: "", multiSelect: false, options },
    { question: "Which pages?", header: "", multiSelect: true, options },
    { question: "Anything else?", header: "", multiSelect: false, options },
  ];
  await open("Refund table", { card: { ...CARD, ask: { kind: "question", questions } }, session });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled).toBe(true);
  await press("AllAs you left it");
  await press("NoneAs today");
  await press("Next");
  await press("AllAs you left it");
  await press("NoneAs today");
  await press("Next");
  await press("NoneAs today");
  type("Your own answer", "Keep the sort order");
  await press("Answer");
  const answers = {
    "Which filters stay?": "None",
    "Which pages?": "All, None",
    "Anything else?": "Keep the sort order",
  };
  expect(posted).toEqual([["/api/answer", { session: "1", card: "c1", answer: { answers } }]]);
});

it("lets you mix two options on a single-choice phone question card", async () => {
  const options = [
    { label: "Compact", description: "One row per item" },
    { label: "Detailed", description: "Show preview text" },
  ];
  const questions = [{ question: "Which layout?", header: "", multiSelect: false, options }];
  await open("Refund table", { card: { ...CARD, ask: { kind: "question", questions } }, session });
  await press("Mix answers");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Ask for a mix" }).disabled).toBe(true);
  await press("CompactOne row per item");
  await press("DetailedShow preview text");
  type("What to take from each", "Compact density with preview");
  await press("Ask for a mix (2)");
  expect(posted).toEqual([
    [
      "/api/answer",
      {
        session: "1",
        card: "c1",
        answer: {
          answers: {
            "Which layout?":
              "Mix these options and propose new choices that combine them: Compact + Detailed. Notes: Compact density with preview",
          },
        },
      },
    ],
  ]);
});

it("picks one of a surface's choices and marks the recommended one without preselecting it", async () => {
  const choices = [
    { id: "a", title: "Compact" },
    { id: "b", title: "Wide" },
  ];
  await open("Refund table", {
    card: { ...CARD, title: "Which layout?", ask: { kind: "pick", choices, recommended: "b" } },
    session,
  });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Answer" }).disabled).toBe(true);
  const wide = screen.getByRole("button", { name: /^Wide\s*Recommended$/ });
  expect(wide.getAttribute("aria-pressed")).toBe("false");
  await press("Compact");
  await act(async () => void fireEvent.click(wide));
  await press("Answer");
  expect(posted[0]?.[1]).toEqual({ session: "1", card: "c1", answer: { pick: "b" } });
});

it("says that a card was answered on the computer while it was open, and leads on to its session", async () => {
  await open("Refund table", { card: CARD, session });
  act(() => streams.at(-1)?.say({ ...LIST, waiting: [], session }));
  expect(screen.getByRole("heading", { name: "No longer waiting" })).toBeDefined();
  expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  await press("Open the session ›");
  expect(streams.at(-1)?.path).toBe("/api/list?session=1");
});

it("offers no answer to a card that is answered on the computer", async () => {
  await open("Refund table", { card: { ...CARD, title: "Load this folder's settings?", ask: { kind: "elsewhere" } } });
  expect(screen.getByText("This one is answered in MoonVane on your computer.")).toBeDefined();
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["‹ Needs you"]);
});

it("counts down to when an answer goes, and undoes it until then", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await open("Checkout copy", { session: SESSION });
  await press("‹ Needs you");
  const [row] = LIST.waiting;
  if (!row) throw new Error("No row");
  const answered = { ...row, ring: "done" as const, line: "Allowed", until: Date.now() + 5500 };
  act(() => streams.at(-1)?.say({ ...LIST, waiting: [answered] }));
  expect(screen.getByText("Allowed, goes in 6 s")).toBeDefined();
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(screen.getByText("Allowed, goes in 5 s")).toBeDefined();
  refusal = "Too late to undo: that answer has left.";
  await press("Undo Refund table");
  expect(posted).toEqual([["/api/undo", { session: "1", card: "c1" }]]);
  expect(screen.getByRole("alert").textContent).toBe(refusal);
  refusal = null;
  await press("Undo Refund table");
  expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe("Undid Refund table.");
});

it("shows a session's last turn and sends it what you write, which waits while the turn runs", async () => {
  await open("Checkout copy", { session: SESSION });
  expect(streams.at(-1)?.path).toBe("/api/list?session=link-2");
  expect(screen.getByText("Round once")).toBeDefined();
  expect(screen.getByText("Run the tests · 6 min")).toBeDefined();
  type("Message Claude", "Then this");
  await press("Send");
  expect(posted).toEqual([["/api/message", { session: "link-2", text: "Then this" }]]);
  expect(screen.getByLabelText<HTMLTextAreaElement>("Message Claude").value).toBe("");
  act(() => streams.at(-1)?.say({ ...LIST, session: { ...SESSION, unread: ["Then this"] } }));
  expect(screen.getByText("Then this").nextSibling?.textContent).toBe("Goes to Claude when this turn ends");
});

it("says when an open session was closed or archived on the computer", async () => {
  await open("Checkout copy", { session: null });
  expect(screen.getByRole("heading", { name: "Session closed" })).toBeDefined();
  expect(screen.getByText("It was archived or closed on your computer.")).toBeDefined();
  expect(screen.queryByRole("heading", { name: "No longer waiting" })).toBeNull();
});

it("animates only the first working row in the phone list", async () => {
  paired = true;
  render(<PhonePage />);
  await screen.findByText("Refund table");
  act(() =>
    streams.at(-1)?.say({
      ...LIST,
      sessions: [
        { id: "2", session: "link-2", name: "Checkout copy", line: "Running tests", ring: "working", at: Date.now() },
        { id: "3", session: "link-3", name: "Cart total", line: "Building", ring: "working", at: Date.now() - 1000 },
      ],
    }),
  );
  expect(document.querySelectorAll('[data-spinner="working"]')).toHaveLength(1);
  expect(document.querySelectorAll('[data-spinner="none"]')).toHaveLength(1);
});

it("keeps what you wrote when it can't be sent, also while you look elsewhere", async () => {
  refusal = "This session doesn't run.";
  await open("Checkout copy", { session: SESSION });
  type("Message Claude", "Then this");
  await press("Send");
  expect(screen.getByRole("alert").textContent).toBe(refusal);
  await press("‹ Needs you");
  fireEvent.click(screen.getByRole("button", { name: /Checkout copy/ }));
  await act(async () => undefined);
  act(() => streams.at(-1)?.say({ ...LIST, session: SESSION }));
  expect(screen.getByLabelText<HTMLTextAreaElement>("Message Claude").value).toBe("Then this");
});

it("says that a session stopped, and when what still waits goes", async () => {
  await open("Checkout copy", { session: SESSION });
  type("Message Claude", "And this");
  const stopped = { ...SESSION, ring: "idle" as const, line: "Stopped", running: false, unread: ["Then this"] };
  act(() => streams.at(-1)?.say({ ...LIST, session: stopped }));
  expect(screen.getByText("Stopped. It can't take a message until it runs on your computer.")).toBeDefined();
  expect(screen.getByLabelText<HTMLTextAreaElement>("Message Claude").value).toBe("And this");
  expect(screen.getByText("Then this").nextSibling?.textContent).toBe("Goes to Claude when it runs again");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled).toBe(true);
});

it("keeps what you type on while a message goes", async () => {
  await open("Checkout copy", { session: SESSION });
  type("Message Claude", "Run the tests");
  let arrive: (reply: Response) => void = () => undefined;
  vi.stubGlobal("fetch", () => new Promise<Response>((ok) => (arrive = ok)));
  await press("Send");
  type("Message Claude", "Run the tests and the linter");
  await act(async () => arrive(new Response(null, { status: 204 })));
  expect(screen.getByLabelText<HTMLTextAreaElement>("Message Claude").value).toBe("and the linter");
});

/** A browser that can take notifications, where you answer iOS's question with `answer`. */
function canNotify(answer: NotificationPermission, permission: NotificationPermission = "default") {
  const Notes = { permission, requestPermission: async () => (Notes.permission = answer) };
  vi.stubGlobal("Notification", Notes);
  vi.stubGlobal("PushManager", class {});
  const keys: unknown[] = [];
  const old = { unsubscribe: vi.fn(async () => true) };
  const pushManager = {
    getSubscription: async () => old,
    subscribe: async ({ applicationServerKey }: PushSubscriptionOptionsInit) => {
      keys.push(applicationServerKey);
      if (tied && old.unsubscribe.mock.calls.length === 0) throw new Error("Another key");
      return { endpoint: "https://web.push.apple.com/x" };
    },
  };
  const worker = new EventTarget();
  Object.assign(worker, { register: vi.fn(async () => undefined), ready: Promise.resolve({ pushManager }) });
  Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true });
  const answers = fetch;
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) =>
    path === "/api/push" && !init ? Promise.resolve(text("the key", 200)) : answers(path, init),
  );
  paired = true;
  return { worker, keys, old };
}
let tied = false;
beforeEach(() => {
  tied = false;
  localStorage.clear();
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "serviceWorker");
  history.replaceState(null, "", "/");
});
const GIVEN = ["/api/push", { push: { endpoint: "https://web.push.apple.com/x" } }];

it("asks over the list whether to notify you, and gives MoonVane this phone's address once you allow it", async () => {
  const { keys } = canNotify("granted");
  render(<PhonePage />);
  await screen.findByRole("heading", { name: "Hear when something needs you" });
  expect(posted).toEqual([]);
  await press("Turn on");
  await waitFor(() => expect(posted).toEqual([GIVEN]));
  expect(keys).toEqual(["the key"]);
  await waitFor(() => expect(screen.queryByText("Hear when something needs you")).toBeNull());
  expect(screen.queryByText("Turn on notifications")).toBeNull();
});

it("gives its address once when the page is shown again as you answer iOS's question", async () => {
  const { keys } = canNotify("granted");
  Object.assign(Notification, {
    requestPermission: async () => {
      Object.assign(Notification, { permission: "granted" });
      document.dispatchEvent(new Event("visibilitychange"));
      return "granted";
    },
  });
  render(<PhonePage />);
  await screen.findByText("Hear when something needs you");
  await press("Turn on");
  await waitFor(() => expect(screen.queryByText("Hear when something needs you")).toBeNull());
  expect(keys).toEqual(["the key"]);
  expect(posted).toEqual([GIVEN]);
});

it("gives its address once when you press Turn on before the page has looked whether it may", async () => {
  const { keys } = canNotify("granted");
  // On a busy phone React shows the page first and runs its effects after a pause, here longer than any press takes.
  let clock = performance.now();
  vi.spyOn(performance, "now").mockImplementation(() => (clock += 10));
  const early = new MutationObserver(() => {
    const button = screen.queryByRole("button", { name: "Turn on" });
    if (!button) return;
    early.disconnect();
    button.click();
  });
  early.observe(document.body, { childList: true, subtree: true });
  render(<PhonePage />);
  await waitFor(() => expect(posted).toEqual([GIVEN]));
  await waitFor(() => expect(screen.queryByText("Hear when something needs you")).toBeNull());
  await act(async () => new Promise((done) => setTimeout(done, 20)));
  expect(posted).toEqual([GIVEN]);
  expect(keys).toEqual(["the key"]);
});

it("tries again when the page was shown again while giving its address was cut off", async () => {
  canNotify("granted", "granted");
  const answers = fetch;
  let cutOff: (err: Error) => void = () => undefined;
  const first = new Promise<Response>((_, fail) => (cutOff = fail));
  const held = vi.fn(answers).mockImplementationOnce(() => first);
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => (path === "/api/push" ? held : answers)(path, init));
  render(<PhonePage />);
  await waitFor(() => expect(held).toHaveBeenCalledOnce());
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await act(async () => cutOff(new Error("Load failed")));
  await waitFor(() => expect(posted).toEqual([GIVEN]));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps to a link at the end after Not now, also when the page opens again", async () => {
  canNotify("denied");
  render(<PhonePage />);
  await screen.findByText("Hear when something needs you");
  await press("Not now");
  cleanup();
  render(<PhonePage />);
  await screen.findByRole("button", { name: "Turn on notifications" });
  expect(screen.queryByText("Hear when something needs you")).toBeNull();
  await press("Turn on notifications");
  expect(screen.getByRole("alert").textContent).toContain("Allow them in the iPhone's Settings");
  expect(screen.queryByText("Turn on notifications")).toBeNull();
  expect(posted).toEqual([]);
  // Allowed there meanwhile.
  Object.assign(Notification, { permission: "granted" });
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await waitFor(() => expect(posted).toEqual([GIVEN]));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});

it("gives its address again each time it opens, also after it was tied to another computer", async () => {
  tied = true;
  const { old } = canNotify("granted", "granted");
  render(<PhonePage />);
  await waitFor(() => expect(posted).toEqual([GIVEN]));
  expect(old.unsubscribe).toHaveBeenCalledOnce();
  expect(screen.queryByText("Hear when something needs you")).toBeNull();
});

it("gives its address again when this phone is paired anew without the page closing", async () => {
  canNotify("granted", "granted");
  const answers = fetch;
  let arrive: () => void = () => undefined;
  const late = new Promise<void>((ok) => (arrive = ok));
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const reply = await answers(path, init);
    // MoonVane's answer to the first comes only once the phone was removed.
    if (path === "/api/push" && init && posted.length === 1) await late;
    return reply;
  });
  render(<PhonePage />);
  await waitFor(() => expect(posted).toEqual([GIVEN]));
  paired = false;
  act(() => streams.at(-1)?.onerror?.());
  fireEvent.change(await screen.findByLabelText("Code"), { target: { value: "7QK4-M2XD" } });
  await act(async () => arrive());
  await press("Pair");
  await waitFor(() => expect(posted).toEqual([GIVEN, GIVEN]));
});

it("says why notifications couldn't be turned on, and lets you try again", async () => {
  canNotify("granted");
  refusal = "MoonVane can only send notifications to an iPhone.";
  render(<PhonePage />);
  await screen.findByText("Hear when something needs you");
  await press("Turn on");
  expect((await screen.findByRole("alert")).textContent).toBe(`Notifications aren't on. ${refusal}`);
  expect(screen.getByRole("button", { name: "Turn on notifications" })).toBeDefined();
});

it("opens what a tapped notification is about, whether the page was open or not", async () => {
  history.replaceState(null, "", "/?session=1&card=c1");
  const { worker } = canNotify("granted", "denied");
  render(<PhonePage />);
  await waitFor(() => expect(streams.at(-1)?.path).toBe("/api/list?session=1&card=c1"));
  expect(location.search).toBe("");
  act(() => void worker.dispatchEvent(new MessageEvent("message", { data: { session: "link-2", card: null } })));
  await waitFor(() => expect(streams.at(-1)?.path).toBe("/api/list?session=link-2"));
  act(() => streams.at(-1)?.say({ ...LIST, session: SESSION }));
  type("Message Claude", "Then this");
  act(() => void worker.dispatchEvent(new MessageEvent("message", { data: { session: "link-2", card: null } })));
  expect(screen.getByLabelText<HTMLTextAreaElement>("Message Claude").value).toBe("Then this");
  expect(streams.filter((s) => s.path === "/api/list?session=link-2")).toHaveLength(1);
});

it("shows the server's pairing command when served by a server, and Settings › Phone on a computer", async () => {
  render(<PhonePage />);
  await screen.findByText(/open Settings › Phone and press Pair a phone/);
  cleanup();
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === "/api/computer")
      return new Response("Not paired.", { status: 401, headers: { "X-MoonVane-Server": "1" } });
    return new Response(null, { status: 204 });
  });
  render(<PhonePage />);
  await screen.findByText(/moonvane --remote-control pair/);
  expect(screen.queryByText(/Settings › Phone/)).toBeNull();
});

it("shows a server notice card with Put it away, and sends /api/dismiss", async () => {
  const at = new Date().setHours(8, 52, 0, 0);
  const noticeRow = {
    id: "server-disk",
    session: null,
    name: "north",
    line: "The disk is nearly full",
    ring: "waiting" as const,
    at,
  };
  const noticeCard: NonNullable<PhoneShown["card"]> = {
    id: "server-disk",
    name: "north",
    folder: null,
    title: "The disk is nearly full",
    at,
    ask: {
      kind: "notice",
      meta: "2 GB free of 80",
      lines: [
        "Sessions stop when there is no room left to write.",
        "Delete what you don't need in MoonVane, under Settings › Your server. This goes away by itself once there is room.",
      ],
    },
  };
  paired = true;
  render(<PhonePage />);
  await screen.findByText("Refund table");
  act(() => streams.at(-1)?.say({ ...LIST, computer: "north", waiting: [noticeRow, ...LIST.waiting] }));
  fireEvent.click(await screen.findByRole("button", { name: /The disk is nearly full/ }));
  await act(async () => undefined);
  expect(streams.at(-1)?.path).toBe("/api/list?card=server-disk");
  act(() =>
    streams
      .at(-1)
      ?.say({ ...LIST, computer: "north", waiting: [noticeRow, ...LIST.waiting], card: noticeCard, session: null }),
  );
  expect(screen.getByRole("heading", { name: "The disk is nearly full" })).toBeDefined();
  expect(screen.getByText("north · 2 GB free of 80 · since 08:52")).toBeDefined();
  expect(screen.getByText(/Sessions stop when there is no room left to write/)).toBeDefined();
  expect(screen.queryByText(/Open the session/)).toBeNull();
  await press("Put it away");
  expect(posted).toEqual([["/api/dismiss", { card: "server-disk" }]]);
  expect(screen.getByRole("heading", { name: "Needs you" })).toBeDefined();
  expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe("Put The disk is nearly full away.");
});
