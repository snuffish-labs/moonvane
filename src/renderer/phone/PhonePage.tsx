import { useCallback, useEffect, useState } from "react";
import type { PhoneList } from "../../shared/phone.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { followList } from "./follow.js";
import { ListPage } from "./ListPage.js";

type Shown =
  | { view: "pair" }
  | { view: "list"; list: PhoneList; heardAt: number; lost: boolean }
  /** Never heard from since the page opened, so there is no list to show. */
  | { view: "lost"; why: string };

export function PhonePage() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [round, setRound] = useState(0);
  const again = useCallback(() => setRound((n) => n + 1), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another round follows the list anew.
  useEffect(
    () =>
      followList({
        onList: (list) => setShown({ view: "list", list, heardAt: Date.now(), lost: false }),
        onLost: (why) => setShown((was) => (was?.view === "list" ? { ...was, lost: true } : { view: "lost", why })),
        onUnpaired: () => setShown({ view: "pair" }),
      }),
    [round],
  );
  if (!shown) return null;
  if (shown.view === "pair") return <Pair onPaired={again} />;
  if (shown.view === "list") return <ListPage {...shown} />;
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
const deviceName = () => /iPhone|iPad/.exec(navigator.userAgent)?.[0] ?? "Phone";

/** Board PH-code. The scanned address has the code after its #, which the browser never sends. */
function Pair({ onPaired }: { onPaired: () => void }) {
  const [code, setCode] = useState(() => /^#([\w-]+)$/.exec(location.hash)?.[1] ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // Safari and the Home Screen keep their own cookies, and a code works once: it should be used where you'll be.
  const inBrowser = !matchMedia("(display-mode: standalone)").matches;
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
          <p>In MoonVane on your computer, open Settings › Phone and press Pair a phone. Type the code it shows.</p>
          <input
            className="kp-field"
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
