import { type ReactNode, useCallback, useEffect, useState } from "react";
import type { PhoneAt, PhoneShown } from "../../shared/phone.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { CardPage } from "./CardPage.js";
import { follow } from "./follow.js";
import { inApp, tellApp } from "./in-app.js";
import { ListPage } from "./ListPage.js";
import { useNotify } from "./notify.js";
import { ClosedSession, SessionPage } from "./SessionPage.js";

type Shown =
  | { view: "pair"; onServer: boolean }
  /** `of` is what was open when it came. */
  | { view: "page"; of: PhoneAt; shown: PhoneShown; heardAt: number; lost: boolean }
  /** Never heard from since the page opened, so there is no list to show. */
  | { view: "lost"; why: string };

const LIST: PhoneAt = { session: null, card: null };

/** What a tapped notification opens: the page's address has it when that opened the page, and it goes from there. */
function openedAt(): PhoneAt {
  const named = new URLSearchParams(location.search);
  const at = { session: named.get("session"), card: named.get("card") };
  if (at.session === null && at.card === null) return LIST;
  history.replaceState(null, "", "/");
  return at;
}

const waitingOf = (shown: Shown | null): { waiting: number; offline: boolean } => {
  if (shown?.view !== "page") return { waiting: 0, offline: false };
  if (shown.lost) return { waiting: 0, offline: true };
  return { waiting: shown.shown.waiting.filter((row) => row.until === undefined).length, offline: false };
};

export function PhonePage() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [at, setAt] = useState(openedAt);
  const [round, setRound] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [said, setSaid] = useState("");
  const again = useCallback(() => setRound((n) => n + 1), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another round follows anew.
  useEffect(
    () =>
      follow(at, {
        onShown: (now) => setShown({ view: "page", of: at, shown: now, heardAt: Date.now(), lost: false }),
        onLost: (why) => setShown((was) => (was?.view === "page" ? { ...was, lost: true } : { view: "lost", why })),
        onUnpaired: (onServer) => {
          setAt(LIST);
          setShown({ view: "pair", onServer });
        },
      }),
    [round, at],
  );
  // One you just answered is still in the list, with Undo. A list from before the computer went away says nothing of now.
  const { waiting, offline } = waitingOf(shown);
  useEffect(() => tellApp(waiting, offline), [waiting, offline]);
  const notify = useNotify(shown?.view === "page");
  useEffect(() => {
    // From phone-push.js, when the page was open already.
    // The same card stays as it is, with what you typed on it.
    const onTapped = ({ data }: MessageEvent<PhoneAt>) =>
      setAt((was) => (was.session === data.session && was.card === data.card ? was : data));
    navigator.serviceWorker?.addEventListener("message", onTapped);
    return () => navigator.serviceWorker?.removeEventListener("message", onTapped);
  }, []);
  if (!shown) return null;
  if (shown.view === "pair") return <Pair onServer={shown.onServer} onPaired={again} />;
  if (shown.view === "page") {
    const { heardAt, lost, of, shown: now } = shown;
    const heard = { computer: now.computer, heardAt, lost };
    const back = () => setAt(LIST);
    let inner: ReactNode;
    // The list came with every page; what you just opened comes in a moment.
    if ((at.session === null && at.card === null) || of !== at) {
      inner = <ListPage list={now} notify={notify} onOpen={setAt} onSaid={setSaid} onRetry={again} {...heard} />;
    } else if (at.card !== null) {
      inner = (
        <CardPage
          key={at.card}
          shown={now}
          onBack={back}
          onSession={(session) => setAt({ session, card: null })}
          onSaid={setSaid}
          {...heard}
        />
      );
    } else if (!now.session) {
      inner = <ClosedSession onBack={back} onRetry={again} {...heard} />;
    } else {
      const { id } = now.session;
      inner = (
        <SessionPage
          key={id}
          session={now.session}
          draft={drafts[id] ?? ""}
          onDraft={(text) => setDrafts((was) => ({ ...was, [id]: text }))}
          onBack={back}
          {...heard}
        />
      );
    }
    return (
      <main className="kp" data-lost={inApp() && lost ? "true" : undefined}>
        <p className="kd-sr-only" aria-live="polite">
          {said}
        </p>
        {inner}
      </main>
    );
  }
  return (
    <main className="kp">
      <div className="kp-body">
        <h1>Can't reach MoonVane</h1>
        <p>Your computer may be asleep, or Tailscale is off on this phone.</p>
        <p className="kp-note">{shown.why}</p>
      </div>
      <footer className="kp-foot">
        <Button variant="primary" onClick={again}>
          Try again
        </Button>
      </footer>
    </main>
  );
}

/** What the phone is called in Settings; a page can't read the name its owner gave it. */
const deviceName = () => {
  const name = /iPhone|iPad/.exec(navigator.userAgent)?.[0] ?? "Phone";
  return inApp() ? `${name} app` : name;
};

/** Board PH-code. The scanned address has the code after its #, which the browser never sends. */
function Pair({ onServer, onPaired }: { onServer: boolean; onPaired: () => void }) {
  const [code, setCode] = useState(() => /^#([\w-]+)$/.exec(location.hash)?.[1] ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // Safari and the Home Screen keep their own cookies, and a code works once: it should be used where you'll be.
  const inBrowser = !inApp() && !matchMedia("(display-mode: standalone)").matches;
  const pair = async () => {
    setBusy(true);
    setProblem("");
    try {
      const body = JSON.stringify({ code, name: deviceName() });
      const reply = await fetch("/pair", { method: "POST", body });
      if (reply.ok) onPaired();
      else setProblem(await reply.text());
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  // The app opens this with the code it scanned, so scanning was the press. A code works once: it leaves the address.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the code the page opened with.
  useEffect(() => {
    if (!inApp() || code === "" || location.hash === "") return;
    history.replaceState(null, "", "/");
    void pair();
  }, []);
  return (
    <main className="kp">
      <form
        className="kp-form"
        onSubmit={(e) => {
          e.preventDefault();
          void pair();
        }}
      >
        <div className="kp-body">
          <h1>Pair this phone</h1>
          {inBrowser && (
            <p>First add this page to your Home Screen, with Share and then Add to Home Screen, and open it there.</p>
          )}
          <p>
            {onServer
              ? "On the server, run moonvane --remote-control pair, or choose Devices › Pair an iPhone in its menu. Type the code it shows."
              : "In MoonVane on your computer, open Settings › Phone and press Pair a phone. Type the code it shows."}
          </p>
          <input
            className="kp-field kp-code"
            aria-label="Code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          {problem && (
            <p className="kp-problem" role="alert">
              {problem}
            </p>
          )}
        </div>
        <footer className="kp-foot">
          <Button variant="primary" type="submit" disabled={busy || code.trim() === ""}>
            Pair
          </Button>
        </footer>
      </form>
    </main>
  );
}
