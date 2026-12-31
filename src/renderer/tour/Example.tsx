// The Tour's example (plan TR6, board TR-play): the app itself on made-up data, in a frame that has no way to your
// sessions, files, settings or the network (decision 1750). This side only says what to show, and hears that it is there.

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { answerIn, type ExampleLook, lookOf, type Show } from "../../shared/example.js";
import type { KeyMap } from "../../shared/key-map.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyPicture } from "../../ui/components/EmptyState.js";
import { bridge } from "../bridge.js";
import { type ExampleFrame, keepAheadIn, loadAhead, startAhead, takeFrame } from "./frames.js";
import type { Play, PlayState } from "./play.js";

/** The least room the app is drawn in at full size: its sidebar is still one with words. With less, it is drawn smaller. */
const LEAST = { width: 960, height: 560 };
/** Longer than the example waits for itself to start and then for a step, so only one that can't answer gets here. */
const MOST_WAIT_MS = 40_000;
/** An example that comes sooner than this after the one before waits this long before it starts, so a search or J held
 * down doesn't start one for each feature. */
const SETTLE_MS = 200;
let lastPicked = Number.NEGATIVE_INFINITY;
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

/** How long you point at a feature before its example starts ahead, so a pointer on its way past starts none. */
const POINT_MS = 40;

/**
 * Keeps an example ahead, unseen, and starts it on the feature you point at or go to in `list`, so that it is there when
 * you pick it.
 */
export function Ahead({ list, keys }: { list: RefObject<HTMLElement | null>; keys: KeyMap }) {
  const host = useRef<HTMLDivElement>(null);
  const look = useLook();
  // One that is started keeps the keys it started with.
  // biome-ignore lint/correctness/useExhaustiveDependencies: changed keys take a new one
  useEffect(() => (host.current && !NESTED ? keepAheadIn(host.current) : undefined), [keys]);
  useEffect(() => {
    const rows = list.current;
    if (!rows || !look) return;
    let soon: ReturnType<typeof setTimeout> | undefined;
    const start = (on: EventTarget | null) => {
      const row = on instanceof Element ? on.closest<HTMLElement>(".kd-tour-feature") : null;
      const feature = row?.dataset.feature;
      // The one that is shown plays already.
      if (feature && !row.ariaCurrent) startAhead({ type: "show", feature, step: 0, pace: "skip", look, keys });
    };
    const onPoint = (e: Event) => {
      clearTimeout(soon);
      soon = setTimeout(() => start(e.target), POINT_MS);
    };
    const onPress = (e: Event) => start(e.target);
    rows.addEventListener("pointerover", onPoint);
    rows.addEventListener("focusin", onPoint);
    rows.addEventListener("pointerdown", onPress);
    return () => {
      clearTimeout(soon);
      rows.removeEventListener("pointerover", onPoint);
      rows.removeEventListener("focusin", onPoint);
      rows.removeEventListener("pointerdown", onPress);
    };
  }, [list, look, keys]);
  return <div className="kd-tour-ahead" ref={host} aria-hidden="true" />;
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
  /** The keys as they are bound, which its page names. */
  keys: KeyMap;
  /** Its demonstration, or null for one that has none yet: then the app stands at work. */
  play: Play | null;
};

/** The dashed frame on a feature's page. Trying again takes a new example: one that failed stays failed. */
export function Example(props: Props) {
  const { play } = props;
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState<Failed | null>(null);
  // Playing it again starts over with a new example, also after one that failed.
  const run = `${play?.run ?? 0}/${attempt}`;
  const failure = failed?.run === run ? failed : null;
  const onTaken = play?.onTaken;
  const onFailed = useCallback(
    (step: number, why: string) => {
      setFailed({ run, step, why });
      onTaken?.();
    },
    [run, onTaken],
  );
  const again = () => (play ? play.again() : setAttempt(attempt + 1));
  return (
    <section className="kd-tour-example" aria-label="Example">
      <p className="kd-tour-bar">
        <span className="kd-tour-tag">Example</span>
        {barOf(props.needs)}
        {play && !NESTED && failure === null && <span className="kd-tour-state">{STATES[play.state]}</span>}
      </p>
      {NESTED ? (
        <p className="kd-empty-text kd-tour-nested">This is an example already, and it plays no other in itself.</p>
      ) : failure === null ? (
        <Frame key={run} {...props} onFailed={onFailed} />
      ) : (
        <div className="kd-failed" role="alert">
          <div className="kd-empty">
            <EmptyPicture scene="failed" />
            <h2 className="kd-failed-title">
              {failure.step > 0 ? `The demonstration stopped at step ${failure.step}` : "The example couldn't be shown"}
            </h2>
            <p className="kd-empty-text">{failure.why}</p>
            <Button variant="secondary" onClick={again}>
              {play ? "Play again" : "Show it again"}
            </Button>
          </div>
        </div>
      )}
      {play && !NESTED && <Steps play={play} />}
    </section>
  );
}

const STATES: Record<PlayState, string> = {
  playing: "Playing",
  paused: "Paused",
  played: "Played",
  yours: "Yours to try",
};

/** What went wrong in which example, and at which step (0: before the first). */
type Failed = { run: string; step: number; why: string };

/** The line under the example: where it is, what happens, and the two ways to go. */
function Steps({ play }: { play: Play }) {
  const { step, says } = play;
  return (
    <footer className="kd-tour-line">
      <span className="kd-tour-step">
        {step} of {says.length}
      </span>
      <p className="kd-tour-says" aria-live="polite">
        {says[step - 1]}
      </p>
      <span className="kd-tour-ticks" aria-hidden="true">
        {says.map((one, i) => (
          <span key={one} data-done={i < step || undefined} />
        ))}
      </span>
      <Button variant="quiet" kbd="←" disabled={step === 1} onClick={play.back}>
        Back
      </Button>
      <Button variant="secondary" kbd="→" disabled={!play.hasNext} onClick={play.next}>
        Next
      </Button>
    </footer>
  );
}

/** The bar's words: that nothing here is yours, or what of it you would need. */
const barOf = (needs: string | undefined): string =>
  needs
    ? `Needs ${needs.replace(/^(An?|Two) /, (article) => article.toLowerCase())} This one is made up, and nothing leaves this frame.`
    : "Made-up sessions. Nothing here is yours, and nothing leaves this frame.";

function Frame(props: Props & { onFailed: (step: number, why: string) => void }) {
  const { feature, name, keys, play, onFailed } = props;
  const step = play?.step ?? 0;
  const [its, setIts] = useState<ExampleFrame | null>(null);
  const [loaded, setLoaded] = useState(false);
  /** The step the example is at, once it has got to one. */
  const [reached, setReached] = useState<number | null>(null);
  /** It can be seen from the moment a step is played in it, which takes seconds. */
  const [shown, setShown] = useState(false);
  const there = reached === step;
  const heard = useRef(true);
  const slot = useRef<HTMLDivElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const scale = useScale(room);
  const look = useLook();
  const pace = play?.pace ?? "skip";
  const held = pace === "hold";
  const onReached = play?.onReached;

  // Before the page is painted, so a frame that is moved here never shows at another size.
  useLayoutEffect(() => {
    if (its) return;
    const start = () => {
      if (!slot.current) return;
      const taken = takeFrame(slot.current, feature);
      setIts(taken);
      // One that was started ahead is drawn already.
      setShown(taken.frame.dataset.shown !== undefined);
    };
    const now = performance.now();
    const isAlone = now - lastPicked >= SETTLE_MS;
    lastPicked = now;
    if (isAlone) return start();
    const settle = setTimeout(start, SETTLE_MS);
    return () => clearTimeout(settle);
  }, [its, feature]);
  useEffect(() => {
    const onMessage = (e: MessageEvent<unknown>) => {
      if (!its || e.source !== its.frame.contentWindow || e.origin !== its.origin) return;
      const said = answerIn(e.data);
      heard.current = true;
      if (!said) return;
      if (said.type === "failed") return onFailed(said.step, said.why);
      setShown(true);
      if (said.type === "there") setReached(said.step);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [its, onFailed]);
  useEffect(() => {
    if (!its) return;
    const load = () => setLoaded(true);
    if (its.loaded) load();
    its.frame.addEventListener("load", load);
    return () => its.frame.removeEventListener("load", load);
  }, [its]);
  // The next one loads while you look at this one, and never while this one still starts.
  useEffect(() => {
    if (shown && its) loadAhead(its.frame);
  }, [shown, its]);
  const isYours = !play || play.state === "yours";
  useLayoutEffect(() => {
    if (!its) return;
    const { frame } = its;
    frame.title = `${name}, on made-up data`;
    // While it is shown it isn't yours to go into, by Tab either.
    frame.tabIndex = isYours ? 0 : -1;
    frame.toggleAttribute("data-shown", shown);
    Object.assign(frame.style, { width: `${100 / scale}%`, height: `${100 / scale}%`, scale: String(scale) });
  }, [its, name, isYours, shown, scale]);
  // Also when Settings change while it shows.
  useEffect(() => {
    if (!its || !loaded || !look) return;
    const show: Show = { type: "show", feature, step, pace, look, keys };
    const tell = () => its.frame.contentWindow?.postMessage(show, its.origin);
    tell();
    if (!there) return;
    heard.current = true;
    const again = setInterval(() => {
      if (!heard.current) return onFailed(0, "It stopped by itself.");
      heard.current = false;
      tell();
    }, ASK_MS);
    return () => clearInterval(again);
  }, [its, loaded, look, feature, step, pace, keys, there, onFailed]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each step has the whole wait to itself.
  useEffect(() => {
    if (there) return onReached?.();
    // A step on hold takes as long as you do.
    if (held) return;
    const late = setTimeout(() => onFailed(0, "It didn't answer."), MOST_WAIT_MS);
    return () => clearTimeout(late);
  }, [there, step, held, onFailed, onReached]);

  return (
    <div className="kd-tour-room" ref={room} aria-busy={!there}>
      <div className="kd-tour-slot" ref={slot} />
      {play && play.state !== "yours" && <Shown play={play} onTry={() => its?.frame.focus()} />}
    </div>
  );
}

/** Over an example that is shown to you: a press on it pauses it and asks whether you want to try it yourself. */
function Shown({ play, onTry }: { play: Play; onTry: () => void }) {
  const isOver = play.state === "played";
  if (!play.asks)
    return (
      <button
        type="button"
        className="kd-tour-shown"
        aria-label={isOver ? "Try the example yourself" : "Pause the demonstration"}
        onClick={play.pause}
      />
    );
  return (
    <div className="kd-tour-asks">
      <fieldset aria-label="How to go on">
        <p>{isOver ? "Played to its end" : "Paused"}</p>
        <Button variant="primary" autoFocus onClick={isOver ? play.again : play.goOn}>
          {isOver ? "Play again" : "Go on"}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            play.onTaken();
            onTry();
          }}
        >
          Try it yourself
        </Button>
      </fieldset>
    </div>
  );
}
