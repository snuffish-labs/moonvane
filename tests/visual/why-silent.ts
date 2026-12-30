import type { Page } from "playwright-core";

/** What `work` gives, or null when that takes longer than `ms`. */
const within = <T>(ms: number, work: Promise<T>): Promise<T | null> =>
  Promise.race([work, new Promise<null>((done) => setTimeout(done, ms, null))]);

/**
 * Turns a debugger on in the page's example, a frame of another site. What it returns says what the example does when
 * it gives no answer, for the log of a run that nobody can look into (issue 2436), and puts its picture at `picture`.
 * The debugger is on from the start: a script that never ends lets no new one in.
 */
export async function watchForSilence(page: Page, errors: string[]): Promise<(picture: string) => Promise<string>> {
  const example = page.frames().find((frame) => frame.parentFrame());
  if (!example) throw new Error("The page has no example");
  const debug = await page.context().newCDPSession(example);
  const scripts = new Map<string, string>();
  debug.on("Debugger.scriptParsed", ({ scriptId, url }) => scripts.set(scriptId, url.split("/").at(-1) ?? ""));
  await debug.send("Debugger.enable");

  const look = async (picture: string) => {
    // First, as nothing is drawn while the script is paused.
    const drawn = await page.screenshot({ path: picture, timeout: 5000 }).then(
      () => `Its picture is ${picture}.`,
      (err: Error) => `It gave no picture: ${err.message.split("\n")[0]}`,
    );
    // The app has timers of its own, so where the script is next says little unless it is known to be stuck there.
    const replies = await within(
      2000,
      example.evaluate(() => true),
    );
    type Paused = {
      callFrames: { functionName: string; location: { scriptId: string; lineNumber: number; columnNumber?: number } }[];
    };
    const paused = new Promise<Paused>((done) => debug.once("Debugger.paused", done));
    const found = await within(5000, Promise.all([paused, debug.send("Debugger.pause")]));
    const stack = found?.[0].callFrames.map(
      ({ functionName, location: { scriptId, lineNumber, columnNumber = 0 } }) =>
        `  ${functionName || "(no name)"} ${scripts.get(scriptId) || "(no file)"}:${lineNumber + 1}:${columnNumber + 1}`,
    );
    const idle = replies ? "Its script did nothing for 5 s." : "It is stuck outside its script.";
    return [
      drawn,
      replies ? "Its page still replies." : "Its page is locked: it gave no reply in 2 s.",
      ...(stack ? ["Its script was at:", ...stack] : [idle]),
      `Errors on the page: ${errors.join("; ") || "none"}`,
    ].join("\n");
  };
  return (picture) => look(picture).catch((err) => `It couldn't be looked into: ${err}`);
}
