// The frames the Tour's examples run in (decision 1750), and the two that are kept ahead: one with its page and code
// loaded, and one that is started on the feature you point at, so that it is there when you pick that.

import { answerIn, exampleFor, type Show } from "../../shared/example.js";

export type ExampleFrame = {
  frame: HTMLIFrameElement;
  /** Where to post to, and to hear from. */
  origin: string;
  /** Whether its page has loaded, so that it hears what it is told. */
  loaded: boolean;
  /** Whether it is drawn, with what its feature's demonstration starts from. */
  drawn: boolean;
};

/** What is ahead stands in `host`, unseen, for as long as a Tour shows. */
type Ahead = { host: HTMLElement; blank: ExampleFrame | null; started: (ExampleFrame & { feature: string }) | null };
let ahead: Ahead | null = null;

function frameIn(parent: HTMLElement): ExampleFrame {
  const { src, origin } = exampleFor(location);
  const frame = document.createElement("iframe");
  const made: ExampleFrame = { frame, origin, loaded: false, drawn: false };
  frame.addEventListener("load", () => {
    made.loaded = true;
  });
  // It may not take the keyboard by itself: pressing in it or tabbing to it gives it.
  frame.allow = "focus-without-user-activation 'none'";
  frame.referrerPolicy = "no-referrer";
  frame.src = src;
  parent.append(frame);
  return made;
}

/** Hears that the one started ahead is drawn. The next one loads only then, so the two don't slow each other down. */
function onAnswer(e: MessageEvent<unknown>): void {
  const its = ahead?.started;
  if (!ahead || !its || e.source !== its.frame.contentWindow || e.origin !== its.origin) return;
  // Why one failed is asked again, and shown, once it is picked.
  if (answerIn(e.data)?.type !== "there") return;
  its.drawn = true;
  ahead.blank ??= frameIn(ahead.host);
}

/** Has `host` be where the frames ahead stand, until what it gives back is called. */
export function keepAheadIn(host: HTMLElement): () => void {
  ahead = { host, blank: null, started: null };
  window.addEventListener("message", onAnswer);
  return () => {
    window.removeEventListener("message", onAnswer);
    ahead = null;
    host.replaceChildren();
  };
}

/** Has a frame ready for the next feature, as large as `shown`, so that it needn't be laid out again. */
export function loadAhead(shown: HTMLElement): void {
  if (!ahead) return;
  ahead.host.style.width = `${shown.clientWidth}px`;
  ahead.host.style.height = `${shown.clientHeight}px`;
  ahead.blank ??= frameIn(ahead.host);
}

/** Starts a frame on what `show` names, before it is picked, in place of the one started before it. */
export function startAhead(show: Show): void {
  if (!ahead || ahead.started?.feature === show.feature) return;
  ahead.started?.frame.remove();
  const its = Object.assign(ahead.blank ?? frameIn(ahead.host), { feature: show.feature });
  ahead.blank = null;
  ahead.started = its;
  const tell = () => its.frame.contentWindow?.postMessage(show, its.origin);
  if (its.loaded) tell();
  else its.frame.addEventListener("load", tell);
}

/** Puts a frame for `feature` in `slot`: the one started on it, else one that is loaded, else a new one. */
export function takeFrame(slot: HTMLElement, feature: string): ExampleFrame {
  const isStarted = ahead?.started?.feature === feature;
  const its = isStarted ? ahead?.started : ahead?.blank;
  if (!ahead || !its) return frameIn(slot);
  ahead[isStarted ? "started" : "blank"] = null;
  // A frame that is taken out and put in again would load anew.
  slot.moveBefore(its.frame, null);
  return its;
}
