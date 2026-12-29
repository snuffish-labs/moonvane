// What Claude's tools for the app do (plan LD4): it sees and uses the same servers and page as the user, beside the
// same session. What may run without asking is settled in the session host, by the tool (decision 2387).

import type { AppCall, AppSight, AppStep } from "@moonvane/core/protocol";
import type { WebContents } from "electron";
import type { AppPage, AppServer } from "../../shared/app-pane.js";
import { APP_SCREENS } from "../../shared/app-pane.js";
import type { AppPages } from "./app-pages.js";
import type { AppServers } from "./app-servers.js";
import { click, fill, look, press, readPage, settled } from "./page-hands.js";

type Answer = { text: string; picture?: string } | { error: string };

/** How long Claude waits for a server to answer; it goes on starting after that. */
const START_MS = 60_000;
/** The widest picture Claude gets: what it sees of a wider one is no better. */
const PICTURE_PX = 1_280;
const OUTPUT_CHARS = 8_000;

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

/** The page can have changed since Claude read it, and the user allowed what the card named. */
async function stillThere(contents: WebContents, { on, name }: { on: number; name: string }): Promise<void> {
  const now = (await readPage(contents)).names.get(on);
  if (now === undefined) throw new Error(`[${on}] is no longer on the page`);
  if (now !== name) throw new Error(`[${on}] is "${now}"`);
}

export class ClaudesApp {
  constructor(
    private readonly servers: AppServers,
    /** Null until MoonVane is ready for a page. */
    private readonly pages: () => AppPages | null,
    /** The folder of a session that runs on this computer; null for any other. */
    private readonly folderOf: (session: string) => string | null,
  ) {}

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
          return { text: await this.use(session, pages, call.steps) };
        case "start_app":
          return { text: await this.start(session, folder, pages, call) };
        case "stop_app":
          await this.servers.stop(session, call.server);
          return { text: `${call.server} is stopped.` };
      }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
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
    if (wants("console")) parts.push(`Console:\n${pages.console(session).join("\n") || "(empty)"}`);
    if (wants("requests")) parts.push(`Requests:\n${pages.requests(session).join("\n") || "(none)"}`);
    if (wants("page")) parts.push(`On the page:\n${(await readPage(contents)).text}`);
    return wants("picture") ? { parts, picture: await look(contents, PICTURE_PX) } : { parts };
  }

  private outputs(session: string, names: string[]): string[] {
    return names.flatMap((name) => {
      const said = this.servers.output(session, name).trim();
      return said ? [`What ${name} wrote last:\n${said.slice(-OUTPUT_CHARS)}`] : [];
    });
  }

  private async use(session: string, pages: AppPages, steps: AppStep[]): Promise<string> {
    const errors = () => pages.console(session, "error");
    const before = errors().length;
    const wrong = await this.inOrder(session, pages, steps);
    // Another page starts its console over.
    const now = errors();
    const fresh = now.slice(now.length < before ? 0 : before);
    const page = pages.page(session);
    const contents = pages.contents(session);
    const said = [wrong ?? "Done.", pageLine(page)];
    if (fresh.length > 0) said.push(`New errors in the console:\n${fresh.join("\n")}`);
    if (contents && !page?.failed) said.push(`On the page now:\n${(await readPage(contents)).text}`);
    if (wrong) throw new Error(said.join("\n\n"));
    return said.join("\n\n");
  }

  /** Does the steps up to the first that can't be done, and says why that one couldn't. */
  private async inOrder(session: string, pages: AppPages, steps: AppStep[]): Promise<string | null> {
    for (const [done, step] of steps.entries()) {
      try {
        await this.step(session, pages, step);
      } catch (err) {
        const named = "name" in step ? `${step.do} "${step.name}"` : step.do;
        const why = err instanceof Error ? err.message : String(err);
        const rest = done === 0 ? "Nothing was done." : `The ${done} before it were.`;
        return `Step ${done + 1} (${named}) wasn't done: ${why}. ${rest}`;
      }
    }
    return null;
  }

  private async step(session: string, pages: AppPages, step: AppStep): Promise<void> {
    if (step.do === "open") {
      await pages.go(session, step.address, "claude");
      pages.setAct(session, doing(step));
    } else {
      const contents = pages.contents(session);
      if (!contents) throw new Error("no page is open");
      pages.setAct(session, doing(step));
      if (step.do === "back" || step.do === "reload") pages.step(session, step.do);
      else if (step.do === "press") await press(contents, step.key);
      else {
        await stillThere(contents, step);
        if (step.do === "click") await click(contents, step.on);
        else await fill(contents, step.on, step.text);
      }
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
    await this.servers.start(session, folder, name, command);
    const address = await Promise.race([this.servers.answered(session, name), wait(START_MS)]);
    const output = this.outputs(session, [name]);
    if (address === "late") {
      return [`${name} still starts: nothing answers yet after ${START_MS / 1000} s.`, ...output].join("\n\n");
    }
    if (address === null) throw new Error([`${name} ended before it answered.`, ...output].join("\n\n"));
    if (URL.parse(pages.page(session)?.url ?? "")?.origin !== address) await pages.go(session, address, "claude");
    const contents = pages.contents(session);
    if (contents) await settled(contents);
    return [`${name} runs at ${address}.`, pageLine(pages.page(session))].join("\n\n");
  }
}
