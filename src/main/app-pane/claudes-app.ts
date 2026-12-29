// What Claude's tools for the app do (plan LD4): it sees and uses the same servers and page as the user, beside the
// same session. What may run without asking is settled in the session host, by the tool (decision 2391).

import type { AppCall, AppSight, AppStep } from "@moonvane/core/protocol";
import type { WebContents } from "electron";
import type { AppPage, AppServer } from "../../shared/app-pane.js";
import { APP_SCREENS } from "../../shared/app-pane.js";
import type { AppPages } from "./app-pages.js";
import type { AppServers } from "./app-servers.js";
import { click, fill, look, NoAnswer, press, readPage, settled } from "./page-hands.js";

type Answer = { text: string; picture?: string } | { error: string };

/** How long Claude waits for a server to answer; it goes on starting after that. */
const START_MS = 60_000;
/** The widest picture Claude gets: what it sees of a wider one is no better. */
const PICTURE_PX = 1_280;
/** The most of the console, the requests or what a server wrote that Claude gets at once: the newest. */
const LIST_CHARS = 8_000;

const wait = (ms: number) => new Promise<"late">((resolve) => setTimeout(() => resolve("late"), ms));

function serverLine({ name, command, address, state, why }: AppServer): string {
  if (command === null)
    return `- ${name}: the user starts it. ${state === "running" ? "Answers" : "Off"} at ${address}`;
  const now = { off: "off", starting: "starting", running: `runs at ${address}`, ended: why ?? "it ended" }[state];
  return `- ${name}: ${now}\n  command: ${command}`;
}

function standing(list: AppServer[], wrong: string | null): string {
  const said = wrong ? [`.claude/launch.json is wrong: ${wrong}`] : [];
  if (list.length > 0) said.push("Servers:", ...list.map(serverLine));
  else said.push("No server is named in .claude/launch.json.");
  return said.join("\n");
}

/** Lines of the page's, a line each, without the oldest when they are too many. */
function newest(lines: string[]): string {
  let from = lines.length;
  for (let chars = 0; from > 0; from -= 1) {
    chars += (lines[from - 1]?.length ?? 0) + 1;
    if (chars > LIST_CHARS && from < lines.length) break;
  }
  return [...(from > 0 ? [`(${from} before these aren't shown)`] : []), ...lines.slice(from)].join("\n");
}

const errorsIn = (count: number) => (count === 1 ? "1 error" : `${count} errors`);

function pageLine(page: AppPage | null): string {
  if (!page) return "No page is open.";
  const size = page.screen ? `, laid out ${page.screen.width} by ${page.screen.height}` : "";
  const now = page.failed ? `. It isn't there: ${page.failed}` : page.loading ? ", still loading" : "";
  const refused = page.refused ? `\nIt wanted to go to ${page.refused}, which isn't on this computer.` : "";
  return `The page is ${page.url}${size}${now}. ${errorsIn(page.errors)} in its console.${refused}`;
}

/** What the pane says Claude does, after its name. */
function doing(step: AppStep): string {
  switch (step.do) {
    case "click":
      return `clicks ${step.name || "on the page"}`;
    case "fill":
      return `fills in ${step.name || "a field"}`;
    case "press":
      return `presses ${step.key}`;
    case "open":
      return `opens ${step.address}`;
    case "back":
      return "goes back";
    case "reload":
      return "loads the page again";
  }
}

const whyOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** A step that the page stopped answering in the middle of. */
class Unsure extends Error {}

async function onPage(contents: WebContents, step: Extract<AppStep, { do: "click" | "fill" | "press" }>) {
  try {
    if (step.do === "click") await click(contents, step.on);
    else if (step.do === "fill") await fill(contents, step.on, step.text);
    else await press(contents, step.key);
  } catch (err) {
    throw err instanceof NoAnswer ? new Unsure(err.message) : err;
  }
}

/**
 * The step on what it names. The page can have changed since Claude read it, and the user allowed what the card named.
 * `reloaded`: by a step before it, which gives everything another number, so it goes by the name if only one has it.
 */
async function stillThere<S extends { on: number; name: string }>(
  contents: WebContents,
  step: S,
  reloaded: boolean,
): Promise<S> {
  const { on, name } = step;
  const { names, words } = await readPage(contents);
  const now = names.get(on);
  if (now === name) return step;
  if (now !== undefined) throw new Error(`[${on}] is "${now}" now.`);
  const [same, ...more] = reloaded && name !== "" ? [...names].filter(([n, one]) => one === name && !words.has(n)) : [];
  if (!same || more.length > 0) throw new Error(`[${on}] is no longer on the page.`);
  return { ...step, on: same[0] };
}

export class ClaudesApp {
  /** What each session's calls go on by, until the user stops them. */
  private readonly going = new Map<string, AbortController>();

  constructor(
    private readonly servers: AppServers,
    /** Null until MoonVane is ready for a page. */
    private readonly pages: () => AppPages | null,
    /** The folder of a session that runs on this computer; null for any other. */
    private readonly folderOf: (session: string) => string | null,
  ) {}

  /** The user stopped Claude: no step of a call that runs is begun after this. */
  stop(session: string): void {
    this.going.get(session)?.abort();
    this.going.delete(session);
  }

  /** Does what a tool asked for. Never rejects: Claude reads why it couldn't. */
  async answer(session: string, call: AppCall): Promise<Answer> {
    try {
      const folder = this.folderOf(session);
      const pages = this.pages();
      if (folder === null || !pages) throw new Error("This session has no folder to run an app in.");
      switch (call.tool) {
        case "look_at_app":
          return await this.look(session, folder, pages, call);
        case "use_app":
          return { text: await this.use(session, pages, call.steps, this.goingIn(session)) };
        case "start_app":
          return { text: await this.start(session, folder, pages, call) };
        case "stop_app":
          if (!(await this.servers.stop(session, call.server))) {
            throw new Error(`MoonVane runs no server "${call.server}" for this session, so nothing was stopped.`);
          }
          return { text: `${call.server} is stopped.` };
      }
    } catch (err) {
      return { error: whyOf(err) };
    }
  }

  private goingIn(session: string): AbortSignal {
    const going = this.going.get(session) ?? new AbortController();
    this.going.set(session, going);
    return going.signal;
  }

  private async look(
    session: string,
    folder: string,
    pages: AppPages,
    { show, size, server }: Extract<AppCall, { tool: "look_at_app" }>,
  ): Promise<Answer> {
    const { list, wrong } = await this.servers.list(session, folder);
    if (size) {
      pages.setScreen(session, APP_SCREENS[size]);
      await wait(200);
    }
    const stand = [standing(list, wrong), pageLine(pages.page(session))];
    if (show.includes("output")) {
      stand.push(...this.outputs(session, server ? [server] : list.map(({ name }) => name)));
    }
    const { parts, ...seen } = await this.see(session, pages, show);
    return { text: [...stand, ...parts].join("\n\n"), ...seen };
  }

  /** What is to be seen of the page; nothing while it isn't there. */
  private async see(
    session: string,
    pages: AppPages,
    show: AppSight[],
  ): Promise<{ parts: string[]; picture?: string }> {
    const contents = pages.contents(session);
    const parts: string[] = [];
    if (!contents || pages.page(session)?.failed) return { parts };
    const wants = (one: AppSight) => show.includes(one);
    if (wants("page") || wants("picture")) pages.setAct(session, "looks at the page");
    if (wants("console")) parts.push(`Console:\n${newest(pages.console(session)) || "(empty)"}`);
    if (wants("requests")) parts.push(`Requests:\n${newest(pages.requests(session)) || "(none)"}`);
    if (wants("page")) parts.push(`On the page:\n${(await readPage(contents)).text}`);
    return wants("picture") ? { parts, picture: await look(contents, PICTURE_PX) } : { parts };
  }

  private outputs(session: string, names: string[]): string[] {
    return names.flatMap((name) => {
      const said = this.servers.output(session, name).trim();
      return said ? [`What ${name} wrote last:\n${said.slice(-LIST_CHARS)}`] : [];
    });
  }

  private async use(session: string, pages: AppPages, steps: AppStep[], going: AbortSignal): Promise<string> {
    const before = pages.newest(session);
    const wrong = await this.inOrder(session, pages, steps, going);
    const errors = pages.errorsSince(session, before);
    const page = pages.page(session);
    const contents = pages.contents(session);
    const said = [wrong ?? "Done.", pageLine(page)];
    if (errors.length > 0) said.push(`New errors in the console:\n${newest(errors)}`);
    if (contents && !page?.failed) {
      // What was done is said also when the page can't be read after it, or Claude would do it again.
      said.push(
        await readPage(contents).then(
          ({ text }) => `On the page now:\n${text}`,
          (err: unknown) => `The page can't be read now. ${whyOf(err)}`,
        ),
      );
    }
    if (wrong) throw new Error(said.join("\n\n"));
    return said.join("\n\n");
  }

  /** Does the steps up to the first that can't be done, and says why that one couldn't. */
  private async inOrder(
    session: string,
    pages: AppPages,
    steps: AppStep[],
    going: AbortSignal,
  ): Promise<string | null> {
    for (const [done, step] of steps.entries()) {
      if (going.aborted) return `The user stopped this after ${done} of ${steps.length} steps.`;
      try {
        const reloaded = steps.slice(0, done).some((before) => before.do === "reload");
        await this.step(session, pages, step, reloaded);
      } catch (err) {
        const named = "name" in step ? `${step.do} "${step.name}"` : step.do;
        const rest = done === 0 ? "" : " What came before it was done.";
        const how = err instanceof Unsure ? "may have been done, so look before you do it again" : "wasn't done";
        return `Step ${done + 1} (${named}) ${how}: ${whyOf(err)}${rest}`;
      }
    }
    return null;
  }

  private async step(session: string, pages: AppPages, step: AppStep, reloaded: boolean): Promise<void> {
    if (step.do === "open") {
      await pages.go(session, step.address, "claude");
      pages.setAct(session, doing(step));
    } else {
      const contents = pages.contents(session);
      if (!contents) throw new Error("No page is open.");
      pages.setAct(session, doing(step));
      if (step.do === "back" || step.do === "reload") pages.step(session, step.do);
      else await onPage(contents, step.do === "press" ? step : await stillThere(contents, step, reloaded));
    }
    const contents = pages.contents(session);
    if (contents) await settled(contents);
  }

  private async start(
    session: string,
    folder: string,
    pages: AppPages,
    { server: name, command }: Extract<AppCall, { tool: "start_app" }>,
  ): Promise<string> {
    const isNew = await this.servers.start(session, folder, name, command);
    const address = await Promise.race([this.servers.answered(session, name), wait(START_MS)]);
    const output = this.outputs(session, [name]);
    if (address === "late") {
      return [`${name} still starts: nothing answers yet after ${START_MS / 1000} s.`, ...output].join("\n\n");
    }
    if (address === null) throw new Error([`${name} ended before it answered.`, ...output].join("\n\n"));
    const page = pages.page(session);
    if (URL.parse(page?.url ?? "")?.origin !== address) await pages.go(session, address, "claude");
    // What it shows is from before the server started.
    else if (isNew || page?.failed) pages.step(session, "reload");
    const contents = pages.contents(session);
    if (contents) await settled(contents);
    return [`${name} runs at ${address}.`, pageLine(pages.page(session))].join("\n\n");
  }
}
