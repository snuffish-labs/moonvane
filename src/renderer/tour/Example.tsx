// The Tour's example (plan TR6, board TR-play): the app itself on made-up data, in a frame that has no way to your
// sessions, files, settings or the network (decision 1750). This side only says what to show, and hears that it is there.

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { answerIn, type ExampleLook, exampleFor, lookOf, type Show } from "../../shared/example.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyPicture } from "../../ui/components/EmptyState.js";
import { bridge } from "../bridge.js";

/** The least room the app is drawn in at full size: its sidebar is still one with words. With less, it is drawn smaller. */
const LEAST = { width: 960, height: 560 };
/** Longer than the example waits for itself, so only one that can't answer at all gets here. */
const MOST_WAIT_MS = 20_000;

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

function Frame({ feature, name, onFailed }: Props & { onFailed: (why: string) => void }) {
  const [place] = useState(() => exampleFor(location));
  const [loaded, setLoaded] = useState(false);
  const [there, setThere] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const scale = useScale(room);
  const look = useLook();

  useEffect(() => {
    const onMessage = (e: MessageEvent<unknown>) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== place.origin) return;
      const said = answerIn(e.data);
      if (said?.type === "there") setThere(true);
      else if (said) onFailed(said.why);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [place, onFailed]);
  // Also when Settings change while it shows.
  useEffect(() => {
    if (!loaded || !look) return;
    const show: Show = { type: "show", feature, step: 0, look };
    frame.current?.contentWindow?.postMessage(show, place.origin);
  }, [loaded, look, feature, place]);
  useEffect(() => {
    if (there) return;
    const late = setTimeout(() => onFailed("It didn't answer."), MOST_WAIT_MS);
    return () => clearTimeout(late);
  }, [there, onFailed]);

  return (
    <div className="kd-tour-room" ref={room} aria-busy={!there}>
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
    </div>
  );
}
