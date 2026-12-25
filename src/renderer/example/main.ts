// The example's page (decision 1750): the app itself on made-up data, in a frame of the Tour. It waits for the Tour to
// say what to show and says when it is there. It loads the rest only then, so it hears the Tour from its first moment:
// the frame's `load` event comes after this file has run.

import { type ExampleAnswer, type ExampleLook, type Show, showIn, windowAround } from "../../shared/example.js";
import type { KeyMap } from "../../shared/key-map.js";
import { lookCss } from "../../shared/look.js";
import { errorText } from "../error-text.js";

/** Longer than a slow computer takes to draw the window, which it can't tell from one that never will. */
const MOST_START_MS = 15_000;
const LOOK_MS = 20;

const around = windowAround(location);
const answer = (said: ExampleAnswer) => window.parent.postMessage(said, around);

const style = document.head.appendChild(document.createElement("style"));

/** Looks as the window does. Main zooms the frame with the window, so of the text size only `--zoom` is left to set. */
function wear(look: ExampleLook): void {
  document.documentElement.style.colorScheme = { system: "", mocha: "dark", latte: "light" }[look.theme];
  style.textContent = lookCss(look);
}

/** Why it didn't start, for the user: Chromium names a file it couldn't load by its address. */
const whyNot = (err: unknown) =>
  /dynamically imported module|preload CSS/.test(errorText(err)) ? "A file of it couldn't be read." : errorText(err);

/** Starts the app on the example data, and ends once it is drawn and hears keys. */
async function start(keys: KeyMap): Promise<void> {
  const [{ installBridge }, { withEntries }, demo, { settings, vim }] = await Promise.all([
    import("./bridge.js"),
    import("./with-entries.js"),
    import("./demo-data.js"),
    import("./settings-data.js"),
  ]);
  installBridge(withEntries({ ...demo.start, waiting: demo.waiting, settings: { ...settings, keyMap: keys } }));
  window.moonvane.onVimKeys = (fn) => {
    fn({ ...vim, keys });
    return () => undefined;
  };
  let failed: string | null = null;
  // The app has main log a view it couldn't draw. An example has no log, and when it is the whole window, nothing shows.
  window.moonvane.viewFailed = async (view, text) => {
    if (view === "MoonVane") failed = text.split("\n")[0] ?? text;
    throw new Error("an example has no log");
  };
  const onError = (e: ErrorEvent) => {
    // Chromium's note on a size that changed while it measured is an event of this kind too, without an error.
    if (e.error) failed = errorText(e.error);
  };
  window.addEventListener("error", onError);
  await import("../main.js");
  const until = Date.now() + MOST_START_MS;
  const hearsKeys = () => (window as unknown as { hearsKeys?: boolean }).hearsKeys === true;
  while (!hearsKeys() && failed === null && Date.now() < until) await new Promise((r) => setTimeout(r, LOOK_MS));
  window.removeEventListener("error", onError);
  if (failed !== null) throw new Error(failed);
  if (!hearsKeys()) throw new Error("It took too long.");
}

let started: Promise<void> | null = null;

async function show({ feature, step, look, keys }: Show): Promise<void> {
  wear(look);
  try {
    started ??= start(keys);
    await started;
  } catch (err) {
    answer({ type: "failed", feature, step, why: `The example couldn't start. ${whyNot(err)}` });
    return;
  }
  if (step === 0) answer({ type: "there", feature, step });
  else answer({ type: "failed", feature, step, why: `This demonstration has no step ${step}.` });
}

window.addEventListener("message", (e: MessageEvent<unknown>) => {
  if (e.source !== window.parent || e.origin !== around) return;
  const said = showIn(e.data);
  if (said) void show(said);
});

// Esc gives the keyboard back, when it is the user's: a demonstration's own keys aren't trusted.
window.addEventListener("keydown", (e) => e.isTrusted && e.key === "Escape" && window.parent.focus(), true);

// The next example has another host, so what this one kept would stay in the profile for nothing.
window.addEventListener("pagehide", () => localStorage.clear());
