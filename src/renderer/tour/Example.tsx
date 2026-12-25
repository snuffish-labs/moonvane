// The Tour's example (plan TR6, board TR-play): the app itself on made-up data, in a frame that has no way to your
// sessions, files, settings or the network (decision 1750). This side only says what to show, and hears that it is there.

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { answerIn, type ExampleLook, exampleFor, lookOf, type Show } from "../../shared/example.js";
import type { KeyMap } from "../../shared/key-map.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyPicture } from "../../ui/components/EmptyState.js";
import { bridge } from "../bridge.js";

/** The least room the app is drawn in at full size: its sidebar is still one with words. With less, it is drawn smaller. */
const LEAST = { width: 960, height: 560 };
/** Longer than the example waits for itself, so only one that can't answer at all gets here. */
const MOST_WAIT_MS = 20_000;
/** How long a feature is looked at before its example starts, so a search or J held down doesn't start one for each. */
const SETTLE_MS = 200;
/** How often an example that shows is asked again. One whose process has ended leaves an empty frame and says nothing. */
const ASK_MS = 5000;

/** Whether this Tour is itself in an example, where the app has its Tour too. */
const NESTED = window !== window.top;

/** How the window looks, from Settings; null until main has said. */
function useLook(): ExampleLook | null {
  const [look, setLook] = useState<ExampleLook | null>(null);
  useEffect(() => bridge().settings.onChange((now) => setLook(lookOf(now))), []);
  return look;
}

/** How much smaller than full size the example is drawn to fit the room it has. */
function useScale(room: RefObject<HTMLElement | null>): number {
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const box = room.current;
    if (!box) return;
    const fit = () => {
      const { clientWidth, clientHeight } = box;
      // Hidden behind another view it has no size.
      if (clientWidth > 0) setScale(Math.min(1, clientWidth / LEAST.width, clientHeight / LEAST.height));
    };
    const seen = new ResizeObserver(fit);
    seen.observe(box);
    return () => seen.disconnect();
  }, [room]);
  return scale;
}

type Props = {
  /** The feature it shows, by its id and its name. */
  feature: string;
  name: string;
  /** What the feature needs, as its page has it. */
  needs: string | undefined;
  /** The leader, hint and command line keys as they are bound, which its page names. */
  keys: KeyMap;
};

/** The dashed frame on a feature's page. Trying again takes a new example: one that failed stays failed. */
export function Example(props: Props) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <section className="kd-tour-example" aria-label="Example">
      <p className="kd-tour-bar">
        <span className="kd-tour-tag">Example</span>
        {barOf(props.needs)}
      </p>
      {NESTED ? (
        <p className="kd-empty-text kd-tour-nested">This is an example already, and it plays no other in itself.</p>
      ) : failed === null ? (
        <Frame key={attempt} {...props} onFailed={setFailed} />
      ) : (
        <div className="kd-failed" role="alert">
          <div className="kd-empty">
            <EmptyPicture scene="failed" />
            <h2 className="kd-failed-title">The example couldn't be shown</h2>
            <p className="kd-empty-text">{failed}</p>
            <Button
              variant="secondary"
              onClick={() => {
                setFailed(null);
                setAttempt(attempt + 1);
              }}
            >
              Show it again
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** The bar's words: that nothing here is yours, or what of it you would need. */
const barOf = (needs: string | undefined): string =>
  needs
    ? `Needs ${needs.replace(/^(An?|Two) /, (article) => article.toLowerCase())} This one is made up, and nothing leaves this frame.`
    : "Made-up sessions. Nothing here is yours, and nothing leaves this frame.";

function Frame({ feature, name, keys, onFailed }: Props & { onFailed: (why: string) => void }) {
  const [place] = useState(() => exampleFor(location));
  const [settled, setSettled] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [there, setThere] = useState(false);
  const heard = useRef(true);
  const frame = useRef<HTMLIFrameElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const scale = useScale(room);
  const look = useLook();

  useEffect(() => {
    const settle = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => clearTimeout(settle);
  }, []);
  useEffect(() => {
    const onMessage = (e: MessageEvent<unknown>) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== place.origin) return;
      const said = answerIn(e.data);
      heard.current = true;
      if (said?.type === "there") setThere(true);
      else if (said) onFailed(said.why);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [place, onFailed]);
  // Also when Settings change while it shows.
  useEffect(() => {
    if (!loaded || !look) return;
    const show: Show = { type: "show", feature, step: 0, look, keys };
    const tell = () => frame.current?.contentWindow?.postMessage(show, place.origin);
    tell();
    if (!there) return;
    heard.current = true;
    const again = setInterval(() => {
      if (!heard.current) return onFailed("It stopped by itself.");
      heard.current = false;
      tell();
    }, ASK_MS);
    return () => clearInterval(again);
  }, [loaded, look, feature, keys, place, there, onFailed]);
  useEffect(() => {
    if (there) return;
    const late = setTimeout(() => onFailed("It didn't answer."), MOST_WAIT_MS);
    return () => clearTimeout(late);
  }, [there, onFailed]);

  return (
    <div className="kd-tour-room" ref={room} aria-busy={!there}>
      {settled && (
        <iframe
          ref={frame}
          title={`${name}, on made-up data`}
          src={place.src}
          // It may not take the keyboard by itself: pressing in it or tabbing to it gives it.
          allow="focus-without-user-activation 'none'"
          referrerPolicy="no-referrer"
          data-there={there || undefined}
          style={{ width: `${100 / scale}%`, height: `${100 / scale}%`, scale: String(scale) }}
          onLoad={() => setLoaded(true)}
        />
      )}
    </div>
  );
}
