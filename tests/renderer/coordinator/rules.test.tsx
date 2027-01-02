// @vitest-environment jsdom
import { EMPTY_USAGE } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { clockTime } from "../../../src/renderer/clock.js";
import { RulesPage } from "../../../src/renderer/coordinator/Rules.js";
import { RuleDrafts } from "../../../src/renderer/coordinator/rule-drafts.js";
import { installBridge } from "../../../src/renderer/example/bridge.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import type { Limits } from "../../../src/shared/limits.js";
import type { Rules, StandingRule, WordOfYours } from "../../../src/shared/rules.js";
import "../../helpers/setup-ui-sdk.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";

const NOW = new Date(2026, 11, 23, 14).getTime();
const EIGHT = new Date(2026, 11, 23, 8, 40).getTime();
const YESTERDAY = EIGHT - 24 * 3_600_000;

beforeEach(() => installBridge({ sessions: [], past: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] }));
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "moonvane");
});

const word = (id: string, more: Partial<WordOfYours> = {}): WordOfYours => ({
  ...{ id, quote: `do ${id}`, saidAt: EIGHT, used: 0, takenBack: false },
  ...more,
});
const WEB = "/work/shop-web";
const rule = (text: string, usedAt: number[] = [], folder = WEB): StandingRule => ({
  ...{ id: `id of ${text}`, folder, text, usedAt },
});

/**
 * Draws the page of the coordinator in shop-web, with a rule you began to type as `draft`, or `drafts` opened `at` one;
 * `push` is main's next word on what it may do.
 */
function show(
  first: Rules | Error,
  itself: Partial<SessionInfo["coordinator"]> = {},
  draft: string | null = null,
  drafts = new RuleDrafts(),
  at?: string,
  limits: Limits | null = null,
  folders: string[] = [],
) {
  if (draft !== null) drafts.begin("co", WEB, null, draft);
  let push: (rules: Rules) => void = () => undefined;
  const source = {
    on: vi.fn((_id: string, fn: (rules: Rules) => void, onError: (err: unknown) => void) => {
      push = fn;
      if (first instanceof Error) onError(first);
      else fn(first);
      return () => undefined;
    }),
    add: vi.fn(async (_id: string, _folder: string, _text: string) => undefined),
    remove: vi.fn(async (_id: string, _folder: string, _rule: string) => undefined),
  };
  const coordinator: SessionSnapshot = {
    info: {
      ...{ id: "co", cwd: WEB, folders, state: "running", startedAt: 1 },
      coordinator: { mode: null, model: null, ...itself },
    },
    ...{ connected: true, unreachable: false, ring: "idle", status: "Idle", since: NOW, usage: EMPTY_USAGE },
    ...{
      approval: null,
      card: null,
      proposes: null,
      mcp: { servers: null, said: null },
      starting: false,
      covered: false,
    },
    projectSettings: null,
    settings: { model: "opus", effort: "high", mode: "default", models: [], readOnly: false },
  };
  render(<RulesPage {...{ coordinator, source, drafts, at, limits }} now={NOW} />);
  return { ...source, push: (rules: Rules) => act(() => push(rules)) };
}

const card = (name: string) => screen.getByRole("region", { name });
const rows = (name: string) => [...card(name).querySelectorAll(".kd-surf-row")].map((row) => row.textContent);
const WORDS = "Your words for this work";
const STANDING = "Standing rules for shop-web";
const add = () => screen.getByRole("button", { name: /^Add a rule/ });
const field = () => screen.queryByRole<HTMLInputElement>("textbox", { name: "New standing rule" });
const type = (text: string) => fireEvent.change(field() as HTMLElement, { target: { value: text } });
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const none: Rules = { words: [], standing: [] };

describe("a coordinator's Rules", () => {
  it("lists your words with when you said them and how often each was used", () => {
    show({
      words: [
        word("a"),
        word("b", { used: 1 }),
        word("c", { used: 3 }),
        word("d", { used: 1, takenBack: true, saidAt: YESTERDAY }),
        word("e", { answer: true }),
      ],
      standing: [],
    });
    expect(rows(WORDS)).toEqual([
      `“do a”from your message at ${clockTime(EIGHT, NOW)}not used yet`,
      `“do b”from your message at ${clockTime(EIGHT, NOW)}used once`,
      `“do c”from your message at ${clockTime(EIGHT, NOW)}used 3 times`,
      `“do d”from your message at ${clockTime(YESTERDAY, NOW)}taken back`,
      `“do e”from your answer at ${clockTime(EIGHT, NOW)}not used yet`,
    ]);
  });

  it("counts a standing rule's uses today, and follows what main says next", () => {
    const { push } = show({
      words: [],
      standing: [rule("Go on"), rule("Fix a build", [YESTERDAY]), rule("Rebase", [YESTERDAY, EIGHT, NOW])],
    });
    expect(rows(STANDING)).toEqual([
      "Go onnot used todayRemove",
      "Fix a buildnot used todayRemove",
      "Rebaseused 2 timesRemove",
    ]);
    push({ words: [], standing: [rule("Go on", [NOW])] });
    expect(rows(STANDING)).toEqual(["Go onused onceRemove"]);
  });

  it("says where words and rules come from while there are none, and what no rule can change", () => {
    show(none);
    expect(within(card(WORDS)).getByText(/^None yet\. A word you give/)).toBeTruthy();
    expect(within(card(STANDING)).getByText(/^None yet\. A rule you add here/)).toBeTruthy();
    expect(rows("Always yours")).toEqual([
      "Every approval and question card",
      "Trust for a folder, and a session's permission mode",
      "Push, merge, and anything sent to Azure DevOps or GitHub",
    ]);
  });

  it("shows the limits its sessions are held to, with a raise that holds for today, and nothing to change them by", () => {
    const limits: Limits = {
      sessions: 3,
      turns: 40,
      dollars: 30,
      spentUp: {},
      share: 80,
      raisedAt: null,
      window: null,
    };
    show(none, {}, null, undefined, undefined, limits);
    expect(rows("Limits")).toEqual([
      "Sessions at a time3",
      "Turns per session40",
      "Dollars per day$30",
      "No new sessions past this share of the 5-hour window80%",
    ]);
    expect(within(card("Limits")).queryByRole("button")).toBeNull();
    cleanup();
    show(none, {}, null, undefined, undefined, { ...limits, raisedAt: NOW });
    expect(rows("Limits")[3]).toBe("No new sessions past this share of the 5-hour window90% today");
    cleanup();
    // The raise lifts nothing where Settings has as much already.
    show(none, {}, null, undefined, undefined, { ...limits, share: 90, raisedAt: NOW });
    expect(rows("Limits")[3]).toMatch(/90%$/);
  });

  it("says what it runs on, where, how its sessions start and what it can use", () => {
    show(none, { mode: "auto", model: "sonnet" });
    expect(rows("Coordinator")).toEqual([
      "Modelopus · high",
      "Folders/work/shop-web",
      "Its sessions start inAuto · Sonnet",
      "Its toolssessions and notes · no files, no shell",
    ]);
  });

  it("says why your words and rules can't be read, and still what is always yours", () => {
    show(new Error("coordinators.json is damaged"));
    expect(screen.getByText("coordinators.json is damaged")).toBeTruthy();
    expect(screen.queryByRole("region", { name: STANDING })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Add a rule/ })).toBeNull();
    expect(card("Always yours")).toBeTruthy();
  });
});

describe("a standing rule", () => {
  it("is typed in a row A opens, saved with Enter, and leaves focus on Add a rule", async () => {
    const page = show(none);
    fireEvent.keyDown(window, { key: "a" });
    expect(document.activeElement).toBe(field());
    type("Go on after a restart");
    // The field's Enter submits its form.
    await act(async () => void fireEvent.submit(field() as HTMLElement));
    expect(page.add).toHaveBeenCalledExactlyOnceWith("co", WEB, "Go on after a restart");
    expect(field()).toBeNull();
    expect(document.activeElement).toBe(add());
    await click(/^Add a rule/);
    expect(field()?.value).toBe("");
  });

  it("isn't sent twice while main saves it", async () => {
    const page = show(none, {}, "Go on");
    let saved: () => void = () => undefined;
    page.add.mockReturnValueOnce(new Promise((resolve) => (saved = () => resolve(undefined))));
    await click(/^Save rule/);
    await click(/^Save rule/);
    expect(page.add).toHaveBeenCalledOnce();
    await act(async () => saved());
    expect(field()).toBeNull();
  });

  it("keeps what you typed and says why when main refuses it, until you type on", async () => {
    const page = show(none, {}, "...");
    page.add.mockRejectedValueOnce(new Error("Say in words what it may do."));
    await click(/^Save rule/);
    expect(screen.getByRole("alert").textContent).toBe("Say in words what it may do.");
    expect(field()?.value).toBe("...");
    expect(field()?.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field());
    type("Go on");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("goes with Discard, and comes back as you left it with Add a rule until then", async () => {
    const page = show(none, {}, "Go on");
    await click(/^Add a rule/);
    expect(field()?.value).toBe("Go on");
    await click("Discard");
    expect(field()).toBeNull();
    expect(page.add).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(add());
  });

  it("is removed from its row, with focus off the next row's Remove, and said when it wasn't", async () => {
    const page = show({ words: [], standing: [rule("Go on"), rule("Rebase")] });
    page.remove.mockRejectedValueOnce(new Error("main said no"));
    await click("Remove “Go on”");
    expect(page.remove).toHaveBeenCalledExactlyOnceWith("co", WEB, "id of Go on");
    expect(document.activeElement).toBe(add());
    expect(screen.getByText("“Go on” is still there: main said no")).toBeTruthy();
    await click("Remove “Rebase”");
    expect(screen.queryByText(/is still there/)).toBeNull();
  });
});

describe("the standing rules of two repositories", () => {
  const API = "/work/shop-api";
  const ITS = "Standing rules for shop-api";
  const both: Rules = { words: [], standing: [rule("Rebase on main"), rule("Go on after a restart", [], API)] };
  const showBoth = (drafts = new RuleDrafts()) => show(both, {}, null, drafts, undefined, null, [API]);
  const adds = () => screen.getAllByRole("button", { name: /^Add a rule/ });
  const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "New standing rule" });

  it("stand on a card each, and the coordinator's own card names both folders", () => {
    showBoth();
    expect(rows(STANDING)).toEqual([expect.stringMatching(/^Rebase on main/)]);
    expect(rows(ITS)).toEqual([expect.stringMatching(/^Go on after a restart/)]);
    expect(card("Coordinator").textContent).toContain(`Folders${WEB}${API}`);
  });

  it("are added and removed each for their own, also a draft you leave", async () => {
    const page = showBoth();
    await click("Remove “Go on after a restart”");
    expect(page.remove).toHaveBeenCalledExactlyOnceWith("co", API, "id of Go on after a restart");
    fireEvent.click(adds()[1] as HTMLElement);
    expect(card(ITS).contains(field())).toBe(true);
    fireEvent.change(field(), { target: { value: "Fix a failed build" } });
    fireEvent.submit(field().closest("form") as HTMLElement);
    expect(page.add).toHaveBeenCalledExactlyOnceWith("co", API, "Fix a failed build");
    await act(async () => undefined);
  });

  it.each(NEW_KEYS)("take the changed key alone, %s, which the button shows", (key) => {
    bindKeys({ "rules.add": key });
    showBoth();
    expect(adds()[0]?.textContent).toBe(`Add a rule${keyText(key, false)}`);
    pressKey("A", document.body, { mac: false });
    expect(screen.queryByRole("textbox", { name: "New standing rule" })).toBeNull();
    pressKey(key, document.body, { mac: false });
    expect(document.activeElement).toBe(field());
  });

  it("take A for the repository you were in last, whose button alone shows it", () => {
    showBoth();
    expect(adds().map((b) => b.textContent)).toEqual(["Add a ruleA", "Add a rule"]);
    act(() => screen.getByRole("button", { name: "Remove “Go on after a restart”" }).focus());
    expect(adds().map((b) => b.textContent)).toEqual(["Add a rule", "Add a ruleA"]);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "a" });
    expect(card(ITS).contains(field())).toBe(true);
  });
});

describe("a draft from a session's question", () => {
  const RULE = "Add a dependency a session asks for";
  const at = new Date(2026, 11, 23, 12, 40).getTime();
  const draftIn = (text = RULE) => {
    const drafts = new RuleDrafts();
    return { drafts, key: drafts.begin("co", WEB, { session: "3", name: "#4215", at }, text) };
  };
  const text = () => screen.queryByRole<HTMLTextAreaElement>("textbox", { name: "Draft of a standing rule" });
  const GO_ON = { words: [], standing: [rule("Go on after a restart")] };

  it("stands under the rules as the one it would be, says where it is from, and has the focus as the page opens", () => {
    const { drafts, key } = draftIn();
    show(GO_ON, {}, "Go on", drafts, key);
    expect(rows(STANDING)[1]).toBe(`${RULE}draft, from #4215's question at ${clockTime(at, NOW)}DiscardSave rule`);
    expect(rows(STANDING)).toHaveLength(3);
    expect(document.activeElement).toBe(text()?.closest("form"));
  });

  it("has the focus in its text where nothing was suggested, and none when you go to the page yourself", () => {
    const { drafts, key } = draftIn("");
    show(none, {}, null, drafts, key);
    expect(document.activeElement).toBe(text());
    cleanup();
    show(none, {}, null, drafts);
    expect(text()).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("is saved with the words you changed it to by Save rule, not by Enter in its text", async () => {
    const { drafts, key } = draftIn();
    const page = show(GO_ON, {}, null, drafts, key);
    fireEvent.change(text() as HTMLElement, { target: { value: "Add a small dependency" } });
    expect(fireEvent.keyDown(text() as HTMLElement, { key: "Enter" })).toBe(false);
    expect(page.add).not.toHaveBeenCalled();
    const save = screen.getByRole("button", { name: "Save rule" });
    expect(document.activeElement).toBe(save);
    // Nor by that Enter held down, which presses the button from here on.
    expect(fireEvent.keyDown(save, { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(save, { key: "Enter" })).toBe(true);
    await click("Save rule");
    expect(page.add).toHaveBeenCalledExactlyOnceWith("co", WEB, "Add a small dependency");
    expect(text()).toBeNull();
    expect(drafts.of("co")).toEqual({ drafts: [], saved: [key] });
    expect(document.activeElement).toBe(add());
  });

  it("stays and says why when main refuses it", async () => {
    const { drafts, key } = draftIn("...");
    const page = show(none, {}, null, drafts, key);
    page.add.mockRejectedValueOnce(new Error("A rule needs words."));
    await click("Save rule");
    expect(screen.getByRole("alert").textContent).toBe("A rule needs words.");
    expect(document.activeElement).toBe(text());
    expect(drafts.of("co").saved).toEqual([]);
  });

  it("goes with Discard and saves nothing, and leaves the others", async () => {
    const { drafts, key } = draftIn();
    drafts.begin("co", WEB, { session: "4", name: "#4230", at }, "Rebase on main");
    const page = show(none, {}, null, drafts, key);
    fireEvent.click(screen.getAllByRole("button", { name: "Discard" })[0] as HTMLElement);
    expect(text()?.value).toBe("Rebase on main");
    expect(page.add).not.toHaveBeenCalled();
    expect(drafts.of("co").saved).toEqual([]);
    expect(document.activeElement).toBe(add());
  });

  it("hides the 5-hour window limit and effort and resolves Antigravity models for an Antigravity coordinator", () => {
    const source = {
      on: vi.fn((_id: string, fn: (rules: Rules) => void) => {
        fn(none);
        return () => undefined;
      }),
      add: vi.fn(async () => undefined),
      remove: vi.fn(async () => undefined),
    };
    const coordinator: SessionSnapshot = {
      info: {
        id: "co",
        cwd: WEB,
        folders: [],
        state: "running",
        startedAt: 1,
        provider: "antigravity",
        coordinator: { mode: "acceptEdits", model: "gemini-3-pro" },
      },
      connected: true,
      unreachable: false,
      ring: "idle",
      status: "Idle",
      since: NOW,
      usage: EMPTY_USAGE,
      approval: null,
      card: null,
      proposes: null,
      mcp: { servers: null, said: null },
      starting: false,
      covered: false,
      projectSettings: null,
      settings: { model: "gemini-3-pro", effort: "high", mode: "default", models: [], readOnly: false },
      capabilities: {
        effort: false,
        steer: false,
        aside: false,
        rewind: false,
        removeTurn: false,
        extraFolders: false,
        rateLimits: false,
        contextParts: false,
        compactHooks: false,
        perTaskStop: false,
        mcpManagement: false,
        backToCli: false,
      },
    };
    render(
      <RulesPage
        coordinator={coordinator}
        source={source}
        drafts={new RuleDrafts()}
        at={undefined}
        limits={{ sessions: 4, turns: 30, dollars: 20, spentUp: {}, share: 80, raisedAt: null, window: null }}
        now={NOW}
      />,
    );
    expect(screen.queryByText(/5-hour window/)).toBeNull();
    expect(rows("Coordinator")).toContain("Its sessions start inAccept edits · Gemini 3 Pro");
    expect(rows("Coordinator")).not.toContain("Modelgemini-3-pro · high");
  });
});
