// @vitest-environment jsdom
import { EventEmitter } from "node:events";
import { connectTab, SessionHub, type SessionHubOptions } from "@moonvane/core";
import type { ProposalCard, SubagentInfo } from "@moonvane/core/protocol";
import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatColumn, type WatchWaits } from "../../../src/renderer/chat/ChatColumn.js";
import { questionText } from "../../../src/renderer/review/question.js";
import { SessionView } from "../../../src/renderer/session/SessionView.js";
import { SessionClient, type SessionSocket } from "../../../src/renderer/session/session-client.js";
import { SURFACE_EVENTS } from "../../../src/renderer/session/surface-store.js";
import type { ChatSlot, ChatSlotProps, StartingSlot } from "../../../src/renderer/session/types.js";
import { dispatchSurfaceCommand } from "../../../src/renderer/surface/surface-commands.js";
import { Starting, StartingLine } from "../../../src/renderer/window/Starting.js";
import { NOTES } from "../../../src/shared/copied.js";
import { withHighlights } from "../../helpers/highlights.js";
import { renderInApp } from "../../helpers/surface-host.js";
import "../../helpers/setup-ui-sdk.js";
import { type AppPage, NEW_PAGE } from "../../../src/shared/app-pane.js";
import type { Sending } from "../../../src/shared/cards.js";
import { keyText } from "../../../src/shared/key-map.js";
import type { OtherAppShown } from "../../../src/shared/other-app.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { held } from "../../helpers/held.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";

/** The folder of a session with nothing in it yet: no git, no earlier session. */
const empty = {
  cwd: "/work/shop",
  read: async () => ({ branch: null, uncommitted: 0, files: [], earlier: 0, last: null }),
  onReview: () => undefined,
  onContinue: async () => undefined,
};
/** Has Needs you hold your answers to these cards. */
let hold: (now: ReadonlyMap<string, Sending>) => void = () => undefined;
const watchWaits: WatchWaits = (fn) => {
  hold = (now) => fn(new Map(), now);
  return () => undefined;
};
const chat: ChatSlot = (props) => (
  <ChatColumn
    {...props}
    onReview={() => undefined}
    empty={empty}
    handoff={undefined}
    onOpenHandoff={() => undefined}
    askPhase={() => Promise.reject(new Error("This session has no handoff"))}
    watchPhases={() => () => undefined}
    follow={{ watch: () => () => undefined, link: vi.fn(), move: vi.fn(), answer: vi.fn() }}
    watchWaits={watchWaits}
    onWriteHandoff={() => undefined}
    onReviewPlan={() => undefined}
    onAsked={() => undefined}
    onItsOwn={false}
    onStop={() => undefined}
  />
);
const starting: StartingSlot = ({ covers, ...props }) =>
  covers ? (
    <Starting {...props} name="Session" retry={() => Promise.resolve()} />
  ) : (
    <StartingLine sessionKey={props.sessionKey} />
  );

let client: SessionClient | null = null;

afterEach(() => {
  cleanup();
  client?.close();
  client = null;
  localStorage.clear();
  vi.restoreAllMocks();
});

/** A real client on a real hub, as the window's MessagePort joins them; only the agent and the shell are fakes. */
async function mount(
  { auth = "subscription", ...options }: Partial<SessionHubOptions> & { auth?: "starting" | "subscription" } = {},
  onReview: (path?: string) => void = () => undefined,
  slot: ChatSlot = chat,
  onAppPage: ComponentProps<typeof SessionView>["onAppPage"] = () => () => undefined,
  onOtherApp: ComponentProps<typeof SessionView>["onOtherApp"] = () => () => undefined,
  there?: string,
) {
  const hub = new SessionHub({ context: { cwd: "/tmp/project", sessionId: null, forkOf: null }, ...options });
  const agent = {
    isClosed: false,
    sessionId: null,
    send: vi.fn(),
    steer: vi.fn(async () => undefined),
    interrupt: vi.fn(async () => undefined),
    stopTask: vi.fn(async () => undefined),
    close: () => undefined,
  };
  hub.setAuth(auth);
  hub.attachAgent(agent);

  const sent: unknown[] = [];
  const tab = new EventEmitter();
  const socket: SessionSocket = {
    readyState: 1,
    send: (text) => {
      sent.push(JSON.parse(text));
      tab.emit("message", { data: text });
    },
    close: () => undefined,
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  const own = new SessionClient(() => socket);
  client = own;
  own.open();
  socket.onopen?.();
  connectTab(hub, {
    postMessage: (data) => socket.onmessage?.({ data }),
    on: (event, fn) => tab.on(event, fn),
    start: () => undefined,
  });

  const draw = (visible: boolean) => (
    <main tabIndex={-1} data-session="s1">
      <SessionView
        {...{ sessionId: "s1", client: own, chat: slot, starting, visible, onReview }}
        {...{ onAppPage, onOtherApp, there }}
      />
    </main>
  );
  const { rerender } = renderInApp(draw(true), { onDrawingEnded: () => () => undefined });
  // What the hub says on connecting comes a moment later.
  await act(async () => undefined);
  return { hub, agent, sent, show: (visible: boolean) => rerender(draw(visible)) };
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message Claude" });
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const press = (target: Element | Window, key: string) => act(() => void fireEvent.keyDown(target, { key }));
const chord = (target: Element | Window, key: string) =>
  act(() => void fireEvent.keyDown(target, { key, ctrlKey: true }));
const send = (text: string) => {
  type(text);
  press(box(), "Enter");
};
const click = (name: string | RegExp) => act(() => void fireEvent.click(screen.getByRole("button", { name })));

const subagent: SubagentInfo = {
  id: "task1",
  toolUseId: "call1",
  parentId: null,
  description: "Find auth code",
  agentType: "Explore",
  prompt: "Look for the login flow",
  status: "running",
  background: false,
  startedAt: 1_000,
  endedAt: null,
  tokens: 10,
  toolUses: 1,
  summary: null,
  result: null,
  steps: [{ kind: "text", text: "Searching the repo" }],
  droppedSteps: 0,
};

const PROPOSAL: ProposalCard = {
  ...{ id: "p", kind: "proposal", mode: null, model: null },
  sessions: [
    {
      folder: "/work/shop-web",
      name: "#4211 Date filter",
      brief: "Fix it.",
      branch: "lanes/4211",
      owns: "reports/filters",
    },
  ],
};

/** Presses Rewind to here in a session whose files are as they were. */
const rewinds = async () => {
  vi.stubGlobal("moonvane", { review: { sinceMessage: async () => ({ files: [], seen: "tree" }) } });
  await act(async () => click("Rewind to here"));
};

describe("a session view's message box", () => {
  it("keeps your draft on a rewind to what the coordinator said, whose words would go out as yours", async () => {
    const { hub, sent } = await mount();
    act(() => hub.say({ text: "Read @~/notes.md", by: { who: "coordinator", label: "brief" } }));
    act(() => hub.setBusy(false));
    type("My own words");
    await rewinds();
    expect(sent.at(-1)).toMatchObject({ type: "rewind" });
    expect(box().value).toBe("My own words");
  });

  it("shows what the coordinator says under its name, and ↑ brings back only what you wrote", async () => {
    const { hub } = await mount();
    act(() => hub.say({ text: "Fix the date filter.", by: { who: "coordinator", label: "brief" } }));
    await screen.findByRole("heading", { name: "Coordinator · brief" });
    send("Use UTC");
    act(() => hub.setBusy(false));
    press(box(), "ArrowUp");
    press(box(), "ArrowUp");
    expect(box().value).toBe("Use UTC");
  });

  it("leaves a question about lines out of ↑, whose words alone would lose them", async () => {
    const { hub } = await mount();
    send("Use UTC");
    send(questionText("!rounded, why negate it?", { path: "vat.ts", line: 25, removed: false }, ["const out = 1;"]));
    act(() => hub.setBusy(false));
    press(box(), "ArrowUp");
    expect(box().value).toBe("Use UTC");
  });

  it("asks main to start a proposal, never the session, and says when nothing started", async () => {
    const answer = vi.fn(async (_id: string, _answer: unknown) => true);
    vi.stubGlobal("moonvane", { needsYou: { answer } });
    const { hub, sent } = await mount();
    act(() => hub.propose({ type: "proposed", ask: 1, card: PROPOSAL }));
    const before = sent.length;
    await act(async () => void fireEvent.click(await screen.findByRole("button", { name: /^Start 1 session/ })));
    expect(answer.mock.calls).toEqual([["s1", { type: "answer", id: "p", answer: { start: ["Fix it."] } }]]);
    expect(sent).toHaveLength(before);
    // Main shows why on the card itself, in its place.
    act(() =>
      hub.propose({ type: "proposed", ask: 1, card: { ...PROPOSAL, problem: "shop-web isn't a git folder." } }),
    );
    expect(screen.getByRole("alert").textContent).toBe("Nothing started. shop-web isn't a git folder.");
    expect(screen.getAllByRole("region", { name: "Start 1 session?" })).toHaveLength(1);
    answer.mockRejectedValueOnce(new Error("Main is gone"));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /^Start 1 session/ })));
    expect(screen.getByText("Nothing started: Main is gone")).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it("turns a proposal down with what you write instead, which goes in once the turn has stopped", async () => {
    const { hub, agent, sent } = await mount();
    act(() => hub.setBusy(true));
    act(() => hub.propose({ type: "proposed", ask: 1, card: PROPOSAL }));
    await screen.findByRole("region", { name: "Start 1 session?" });
    await act(async () => send("Make it two"));
    const nonQueued = () => sent.filter((m) => (m as { type?: string }).type !== "queued");
    expect(nonQueued()).toEqual([{ type: "interrupt" }]);
    expect(agent.interrupt).toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Start 1 session?" })).toBeNull();
    act(() => hub.onAgentChunk({ type: "RUN_FINISHED", threadId: "t", runId: "r" } as never));
    expect(nonQueued().at(-1)).toEqual({ type: "send", text: "Make it two" });
  });

  it("closes a question of Claude's with what you write instead, but not once you answered it", async () => {
    const { hub, agent, sent } = await mount();
    const question = { question: "Which first?", header: "Tests", multiSelect: true, options: [] };
    const signal = new AbortController().signal;
    send("Fix the cart");
    act(() => hub.onAgentChunk({ type: "RUN_STARTED", threadId: "t", runId: "r" } as never));
    act(
      () =>
        void hub.cards.decide({ toolCallId: "t", tool: "AskUserQuestion", input: { questions: [question] }, signal }),
    );
    await screen.findByRole("group", { name: "Which first?" });
    act(() => hold(held(...hub.cards.cards().map((c) => c.id))));
    await act(async () => send("And the changelog"));
    expect(agent.steer).not.toHaveBeenCalled();
    act(() => hold(held()));
    act(() => hub.setCommands([{ name: "compact", description: "", argumentHint: "" }]));
    await act(async () => send("/compact"));
    expect(agent.steer).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Which first?" })).toBeTruthy();
    await act(async () => send("None of these"));
    expect(agent.steer).toHaveBeenCalledWith("None of these", [], expect.any(String));
    expect(sent).not.toContainEqual({ type: "interrupt" });
    await waitFor(() => expect(screen.queryByRole("group", { name: "Which first?" })).toBeNull());
    // What you wrote before still waits for the turn to end.
    expect(screen.getByText("And the changelog")).toBeTruthy();
  });

  it("denies an approval and closes a surface with what you write instead", async () => {
    const { hub, agent } = await mount();
    const signal = new AbortController().signal;
    send("Fix the cart");
    act(() => hub.onAgentChunk({ type: "RUN_STARTED", threadId: "t", runId: "r" } as never));
    let run: unknown;
    act(
      () =>
        void hub.cards
          .decide({ toolCallId: "t", tool: "Bash", input: { command: "rm -rf .next" }, signal })
          .then((r) => (run = r)),
    );
    await screen.findByRole("region", { name: "Approve Bash?" });
    await act(async () => send("Keep .next"));
    expect(agent.steer).toHaveBeenLastCalledWith("Keep .next", [], expect.any(String));
    await waitFor(() => expect(run).toMatchObject({ allow: false }));

    const { broker } = hub.surfaces;
    act(() => void broker.open({ dsl: 'surface "receipt" wait=true { text "x" }' }));
    await screen.findByText("Send closes the surface without an answer.");
    act(() => hold(held("receipt")));
    await act(async () => send("And the changelog"));
    expect(broker.waitingSurfaces()).toHaveLength(1);
    act(() => hold(held()));
    await act(async () => send("Show it for a refund"));
    expect(agent.steer).toHaveBeenLastCalledWith("Show it for a refund", [], expect.any(String));
    await waitFor(() => expect(broker.waitingSurfaces()).toEqual([]));
  });

  it("stops a question of a coordinator's own with what you write instead", async () => {
    const { hub, sent } = await mount();
    const question = { question: "Which first?", header: "Manifest", multiSelect: false, options: [] };
    act(() => hub.setBusy(true));
    act(() => void hub.cards.ask(question));
    await screen.findByText("The coordinator has a question");
    // Your answer in Needs you is on its way, so it isn't stopped then.
    act(() => hold(held(...hub.cards.cards().map((c) => c.id))));
    await act(async () => send("And the changelog"));
    expect(sent).not.toContainEqual({ type: "interrupt" });
    act(() => hold(held()));
    await act(async () => send("Neither, stop #4215"));
    expect(sent).toContainEqual({ type: "interrupt" });
    expect(screen.queryByRole("group", { name: "Which first?" })).toBeNull();
  });

  it("stops a question of a coordinator's own with a note sent beside the box, but not once you answered it", async () => {
    let beside: ChatSlotProps["sendBeside"] = () => {};
    const { hub, sent } = await mount({}, undefined, (props) => {
      beside = props.sendBeside;
      return chat(props);
    });
    act(() => hub.setBusy(true));
    act(() => void hub.cards.ask({ question: "Which first?", header: "Manifest", multiSelect: false, options: [] }));
    await screen.findByText("The coordinator has a question");
    await act(async () => beside("And the changelog", true));
    expect(sent).not.toContainEqual({ type: "interrupt" });
    await act(async () => beside("Neither"));
    expect(sent).toContainEqual({ type: "interrupt" });
  });

  it("runs `! cmd` in the session's shell and clears the box", async () => {
    const shell = vi.fn(async (command: string) => ({ command, output: "ok", exitCode: 0, timedOut: false }));
    const { sent } = await mount({ shell });
    await act(async () => send("  ! ls -la "));
    expect(sent).toEqual([{ type: "bash", command: "ls -la" }]);
    expect(shell).toHaveBeenCalledWith("ls -la", "/tmp/project", expect.anything());
    expect(box().value).toBe("");
  });

  it("puts a command the session refused back in the box, where it runs once Claude is done", async () => {
    const shell = vi.fn(async (command: string) => ({ command, output: "ok", exitCode: 0, timedOut: false }));
    const { hub } = await mount({ shell });
    act(() => hub.setBusy(true));
    send("! npm test");
    expect(screen.getByRole("alert").textContent).toMatch(/^Wait for Claude to finish/);
    expect(box().value).toBe("! npm test");
    press(box(), "Enter");
    expect(box().value).toBe("! npm test");
    expect(shell).not.toHaveBeenCalled();
    act(() => hub.setBusy(false));
    await act(async () => press(box(), "Enter"));
    expect(shell).toHaveBeenCalledOnce();
    expect(box().value).toBe("");
  });

  it("leaves what you wrote since alone when a command is refused late, and names the command with the reason", async () => {
    const { sent } = await mount();
    type("! git push");
    // A command sent while Claude Code starts is held until it has, and can be refused then.
    act(() => client?.handleInbound({ type: "error", message: "Claude Code has stopped.", command: "npm test" }));
    expect(box().value).toBe("! git push");
    expect(screen.getByRole("alert").textContent).toMatch(/^! npm test wasn't run\. Claude Code has stopped\./);
    // Nor does it turn up later, where a message to Claude would join it.
    type("");
    expect(box().value).toBe("");
    expect(sent).toEqual([]);
  });

  it("gives a `!` line with notes to Claude, and brings back only its words with ↑", async () => {
    const { sent } = await mount();
    const text = `! is this right?\n\n${NOTES}\n\n> Stripe\n\nWhy?`;
    await act(async () => send(text));
    expect(sent).toEqual([{ type: "send", text }]);
    press(box(), "ArrowUp");
    expect(box().value).toBe("! is this right?");
  });

  it("sends a note beside the message box without what stands in it", async () => {
    let beside: ChatSlotProps["sendBeside"] = () => {};
    const { sent } = await mount({}, undefined, (props) => {
      beside = props.sendBeside;
      return chat(props);
    });
    fireEvent.change(box(), { target: { value: "Half a thought" } });
    await act(async () => beside("Why?"));
    expect(sent).toEqual([{ type: "send", text: "Why?" }]);
    expect(box().value).toBe("Half a thought");
  });

  it("says why the session refused a request, until the next one", async () => {
    const { hub } = await mount({ shell: vi.fn() });
    act(() => hub.setBusy(true));
    send("! ls");
    expect(screen.getByRole("alert").textContent).toMatch(/^Wait for Claude to finish/);
    act(() => hub.setBusy(false));
    expect(screen.getByRole("alert")).toBeTruthy();
    send("Never mind");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the reason while a queued message goes out by itself", async () => {
    const { hub, agent } = await mount({ shell: vi.fn() });
    send("first");
    act(() => hub.onAgentChunk({ type: "RUN_STARTED", threadId: "t", runId: "r" } as never));
    send("second");
    send("! ls");
    act(() => hub.onAgentChunk({ type: "RUN_FINISHED", threadId: "t", runId: "r" } as never));
    expect(agent.send).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alert").textContent).toMatch(/^Wait for Claude to finish/);
  });

  it("drops an image's problem once the images change", async () => {
    await mount();
    const paste = (name: string, type: string) =>
      fireEvent.paste(box(), { clipboardData: { files: [new File(["x"], name, { type })], getData: () => "" } });
    paste("a.bmp", "image/bmp");
    await screen.findByRole("alert");
    paste("b.png", "image/png");
    await screen.findByRole("button", { name: "Remove pasted image 1" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sends nothing for a bare `!`, and keeps it in the box", async () => {
    const { sent } = await mount();
    send("!  ");
    expect(sent).toEqual([]);
    expect(box().value).toBe("!  ");
  });

  it("sends a `!` line with an image to the chat, not the shell", async () => {
    const { sent } = await mount();
    const files = [new File(["png"], "shot.png", { type: "image/png" })];
    fireEvent.paste(box(), { clipboardData: { files, getData: () => "" } });
    await screen.findByRole("button", { name: "Remove pasted image 1" });
    send("! ls");
    expect(sent).toEqual([{ type: "send", text: "! ls", images: [{ mimeType: "image/png", data: btoa("png") }] }]);
  });

  it("steps back through sent messages, a repeat in a row counting once", async () => {
    await mount();
    for (const text of ["one", "two", "two"]) send(text);
    press(box(), "ArrowUp");
    expect(box().value).toBe("two");
    press(box(), "ArrowUp");
    expect(box().value).toBe("one");
  });

  it("steps past clicks and replies on surfaces to the message before them", async () => {
    const { hub } = await mount();
    act(() => hub.submit("Show me a fact"));
    act(() => hub.submit('surface-event "random-stage" { action "another-fact" }'));
    act(() => hub.submit('reply "random-stage" { note "nice" }'));
    press(box(), "ArrowUp");
    expect(box().value).toBe("Show me a fact");
  });

  it("rewinds to one of the user's messages and puts its text back in the box", async () => {
    const onRewind = vi.fn(async () => undefined);
    const { hub, agent, sent } = await mount({ onRewind });
    send("Fix the toolbar");
    const id = agent.send.mock.calls[0]?.[3];
    act(() => hub.setBusy(false));
    await rewinds();
    expect(sent.at(-1)).toEqual({ type: "rewind", messageId: id });
    expect(onRewind).toHaveBeenCalledWith(id, []);
    expect(box().value).toBe("Fix the toolbar");
  });

  it("puts files back with a rewind, and only then rewinds", async () => {
    const { hub, agent, sent } = await mount();
    send("Fix the toolbar");
    const id = agent.send.mock.calls[0]?.[3];
    act(() => hub.setBusy(false));
    const file = { path: "bar.ts", status: "modified", added: 1, removed: 0, binary: false, outside: false };
    const review = {
      sinceMessage: vi.fn(async () => ({ files: [file], seen: "tree" })),
      putBack: vi.fn(async () => expect(sent.at(-1)).not.toMatchObject({ type: "rewind" })),
    };
    vi.stubGlobal("moonvane", { review });
    await act(async () => click("Rewind to here"));
    expect(review.sinceMessage).toHaveBeenCalledExactlyOnceWith("s1", id);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /^Rewind and put 1 back/ })));
    expect(review.putBack).toHaveBeenCalledExactlyOnceWith("s1", id, ["bar.ts"], "tree");
    expect(sent.at(-1)).toEqual({ type: "rewind", messageId: id, files: ["bar.ts"] });
  });

  it("rewinds the chat alone in a session on your server, whose files can't be put back from here", async () => {
    const { hub, agent, sent } = await mount({}, undefined, chat, undefined, undefined, "north");
    send("Fix the toolbar");
    act(() => hub.setBusy(false));
    await act(async () => click("Rewind to here"));
    expect(sent.at(-1)).toEqual({ type: "rewind", messageId: agent.send.mock.calls[0]?.[3] });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("takes what you write while Claude Code starts, and sends it once it is ready", async () => {
    const { hub, agent } = await mount({ auth: "starting" });
    expect(screen.getByText("Starting Claude Code. Your message goes when it is ready.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Start checks" })).toBeNull();
    // The key of the message box works from the first moment (issue 2588).
    chord(window, "l");
    expect(document.activeElement).toBe(box());
    send("Fix the toolbar");
    const waits = screen.getByRole("list", { name: "Queued messages" });
    expect(waits.textContent).toContain("Queued, goes in when Claude Code is ready");
    expect(within(waits).queryByRole("button", { name: "Send now" })).toBeNull();
    expect(agent.send).not.toHaveBeenCalled();
    act(() => hub.setAuth("subscription"));
    expect(agent.send).toHaveBeenCalledOnce();
    expect(agent.send.mock.calls[0]?.[0]).toBe("Fix the toolbar");
    expect(screen.queryByRole("list", { name: "Queued messages" })).toBeNull();
    expect(screen.queryByText(/^Starting Claude Code/)).toBeNull();
    expect(document.activeElement).toBe(box());
  });

  it("shows the start's checks over the view when it fails, and keeps what you wrote", async () => {
    const { hub, agent } = await mount({ auth: "starting" });
    send("Fix the toolbar");
    type("And the footer");
    act(() => hub.setAuth("failed", "Not signed in"));
    expect(
      within(screen.getByRole("list", { name: "Start checks" })).getByText("Claude Code didn't start"),
    ).toBeTruthy();
    expect(screen.getByText("Not signed in")).toBeTruthy();
    expect(box().closest("[inert]")).not.toBeNull();
    expect(agent.send).not.toHaveBeenCalled();
    act(() => hub.setAuth("subscription"));
    expect(agent.send).toHaveBeenCalledOnce();
    expect(box().value).toBe("And the footer");
  });

  it("removes a turn once you said so, leaves the message box alone, and puts the turn back", async () => {
    const { hub, agent, sent } = await mount();
    send("Fix the toolbar");
    const id = agent.send.mock.calls[0]?.[3];
    act(() => hub.setBusy(false));
    type("My own words");
    fireEvent.contextMenu(screen.getByText("Fix the toolbar"), { button: 2, clientX: 1, clientY: 1 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove this turn" }));
    expect(sent).not.toContainEqual(expect.objectContaining({ type: "remove-turn" }));
    fireEvent.click(screen.getByRole("button", { name: /^Remove/ }));
    expect(sent.at(-1)).toEqual({ type: "remove-turn", messageId: id });
    expect(box().value).toBe("My own words");
    const chat = hub.turnToRemove(String(id)).without([]);
    act(() => hub.reset({ cwd: "/work", sessionId: null, forkOf: null }, chat));
    act(() => hub.setAuth("subscription"));
    click("Put back");
    expect(sent.at(-1)).toEqual({ type: "put-back" });
  });

  it("rewinds to a message with its pasted images back in the box", async () => {
    const { hub, sent } = await mount({ onRewind: async () => undefined });
    const files = [new File(["png"], "shot.png", { type: "image/png" })];
    fireEvent.paste(box(), { clipboardData: { files, getData: () => "" } });
    await screen.findByRole("button", { name: "Remove pasted image 1" });
    send("Fix this");
    const first = sent.at(-1);
    act(() => hub.setBusy(false));
    await rewinds();
    expect(screen.getByRole("button", { name: "Remove pasted image 1" })).toBeTruthy();
    press(box(), "Enter");
    expect(sent.at(-1)).toEqual(first);
  });

  it("rewinds to a click on a surface without putting its DSL in the box", async () => {
    const onRewind = vi.fn(async () => undefined);
    const { hub, agent } = await mount({ onRewind });
    act(() => hub.submit('surface-event "random-stage" { action "another-fact" ui={"tab":"fact"} }'));
    act(() => hub.setBusy(false));
    type("Half a thought");
    await rewinds();
    expect(onRewind).toHaveBeenCalledWith(agent.send.mock.calls[0]?.[3], []);
    expect(box().value).toBe("Half a thought");
  });

  it("sends a queued message into the running turn with Send now", async () => {
    const { hub, agent } = await mount();
    send("first");
    act(() => hub.onAgentChunk({ type: "RUN_STARTED", threadId: "t", runId: "r" } as never));
    send("second");
    expect(agent.send).toHaveBeenCalledTimes(1);
    click("Send now");
    expect(agent.steer).toHaveBeenCalledWith("second", [], expect.any(String));
    expect(screen.queryByRole("button", { name: "Send now" })).toBeNull();
  });

  it("closes the question that waits when you press Send now on what you wrote instead", async () => {
    const { hub, agent } = await mount();
    send("first");
    act(() => hub.onAgentChunk({ type: "RUN_STARTED", threadId: "t", runId: "r" } as never));
    const questions = [{ question: "Which tests?", header: "Tests", multiSelect: true, options: [] }];
    send("None of these");
    act(() => {
      void hub.cards.decide({
        toolCallId: "ask",
        tool: "AskUserQuestion",
        input: { questions },
        signal: new AbortController().signal,
      });
    });
    expect(screen.getByText("Which tests?")).toBeTruthy();
    click("Send now");
    expect(agent.steer).toHaveBeenCalledWith("None of these", [], expect.any(String));
    await waitFor(() => expect(screen.queryByText("Which tests?")).toBeNull());
  });

  it("never sends a queued message you delete, tells main of it, and keeps the others", async () => {
    const unqueued = vi.fn(async () => undefined);
    vi.stubGlobal("moonvane", { plan: { unqueued } });
    const { hub, agent } = await mount();
    send("first");
    act(() => hub.onAgentChunk({ type: "RUN_STARTED", threadId: "t", runId: "r" } as never));
    send("second");
    send("third");
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[0] as HTMLElement);
    expect(screen.queryByText("second")).toBeNull();
    expect(unqueued).toHaveBeenCalledExactlyOnceWith("s1", "second");
    act(() => hub.onAgentChunk({ type: "RUN_FINISHED", threadId: "t", runId: "r" } as never));
    expect(agent.send.mock.calls.map((c) => c[0])).toEqual(["first", "third"]);
    expect(agent.steer).not.toHaveBeenCalled();
  });
});

describe("a session view's keys", () => {
  it("focus the message box with ⌘L, only while the view is shown", async () => {
    const { show } = await mount();
    box().blur();
    show(false);
    chord(window, "l");
    expect(document.activeElement).not.toBe(box());
    show(true);
    chord(window, "l");
    expect(document.activeElement).toBe(box());
  });

  it("interrupt with ⌘. only while Claude works and the view is shown", async () => {
    const { hub, agent, sent, show } = await mount();
    chord(window, ".");
    act(() => hub.setBusy(true));
    show(false);
    chord(window, ".");
    expect(sent).toEqual([]);
    show(true);
    chord(window, ".");
    expect(sent).toEqual([{ type: "interrupt" }]);
    expect(agent.interrupt).toHaveBeenCalledOnce();
  });
});

describe("a session view's subagents and cards", () => {
  /** Claude's call that asks the agent, and the agent at work. */
  const start = (hub: SessionHub) => {
    const of = { toolCallId: "call1", toolCallName: "Agent", timestamp: 0 };
    act(() => {
      hub.onAgentChunk({ type: "TOOL_CALL_START", ...of } as never);
      hub.onAgentChunk({ type: "TOOL_CALL_END", ...of, input: { description: "Find auth code" } } as never);
      hub.setSubagent(subagent);
    });
  };
  const row = /^running: ?Find auth code/;

  /** Mounts, then has Claude start the agent, as it does mid-session. */
  const mountWithAgent = async () => {
    const mounted = await mount();
    start(mounted.hub);
    return mounted;
  };

  it("stops one agent from the receipt, and sends a note about it with the steps it quotes", async () => {
    const { agent, sent } = await mountWithAgent();
    click("Stop Explore · Find auth code");
    expect(agent.stopTask).toHaveBeenCalledWith("task1");
    click(row);
    click("Quote Searching the repo");
    const note = screen.getByLabelText("Note to Claude about this agent");
    fireEvent.change(note, { target: { value: "skip the tests" } });
    chord(note, "Enter");
    expect(sent.at(-1)).toEqual({ type: "subagent-note", id: "task1", text: "skip the tests", pins: [0] });
    expect(agent.send.mock.calls[0]?.[0]).toContain("skip the tests");
  });

  it("stops the agents, not Claude's turn, with ⌘. in the pane", async () => {
    const { hub, agent, sent } = await mountWithAgent();
    act(() => hub.setBusy(true));
    click(row);
    chord(screen.getByRole("region", { name: "Subagents" }), ".");
    expect(sent).toEqual([{ type: "stop-subagent", id: "task1" }]);
    // The button of one that ends goes away with the focus on it.
    act(() => screen.getByRole("button", { name: "Stop" }).focus());
    click("Stop");
    // Pressed again once the last has ended, it still isn't the turn's.
    act(() => hub.setSubagent({ ...subagent, status: "stopped", endedAt: 4_000 }));
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Subagents" }));
    chord(document.activeElement as Element, ".");
    expect(agent.interrupt).not.toHaveBeenCalled();
  });

  it("leaves ⌘. to Claude's turn when there are no agents", async () => {
    const { hub, agent } = await mount();
    act(() => hub.setBusy(true));
    act(() => void fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true }));
    chord(screen.getByRole("region", { name: "Subagents" }), ".");
    expect(agent.interrupt).toHaveBeenCalled();
  });

  it("leaves the window its own keys, such as ⌘⌫, while one agent is open", async () => {
    await mountWithAgent();
    click(row);
    const pane = screen.getByRole("region", { name: "Subagents" });
    // False once something took the key.
    expect(fireEvent.keyDown(pane, { key: "Backspace", ctrlKey: true })).toBe(true);
    expect(screen.getByLabelText("Note to Claude about this agent")).toBeTruthy();
  });

  it("shows an agent starting, working and ending while connected", async () => {
    const { hub } = await mount();
    expect(screen.queryByRole("button", { name: row })).toBeNull();
    start(hub);
    act(() =>
      hub.setSubagent({
        ...subagent,
        steps: [{ kind: "tool", id: "r", name: "Grep", detail: "login", status: "running" }],
      }),
    );
    expect(screen.getByRole("button", { name: row }).textContent).toContain("Grep · login");
    act(() => hub.setSubagent({ ...subagent, status: "completed", endedAt: 4_000 }));
    expect(screen.getByRole("button", { name: /^done: ?Find auth code/ })).toBeTruthy();
  });

  it("clears the note and its quotes once each note has reached Claude", async () => {
    await mountWithAgent();
    click(row);
    const note = screen.getByLabelText<HTMLTextAreaElement>("Note to Claude about this agent");
    for (const text of ["skip the tests", "and the docs"]) {
      click("Quote Searching the repo");
      expect(screen.getByRole("list", { name: "Quoted in the note" })).toBeTruthy();
      fireEvent.change(note, { target: { value: text } });
      chord(note, "Enter");
      expect(note.value).toBe("");
      expect(screen.queryByRole("list", { name: "Quoted in the note" })).toBeNull();
    }
  });

  it("stays on the agent the pane shows when another starts", async () => {
    const { hub } = await mountWithAgent();
    click(row);
    const note = screen.getByLabelText<HTMLTextAreaElement>("Note to Claude about this agent");
    fireEvent.change(note, { target: { value: "half a note" } });
    act(() => hub.setSubagent({ ...subagent, id: "task2", description: "Run the tests" }));
    expect(screen.getByRole("region", { name: "Explore · Find auth code" })).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>("Note to Claude about this agent").value).toBe("half a note");
  });

  it("puts the request for subagents in the message box when there are none, after what is there, and sends nothing", async () => {
    const { sent } = await mount();
    type("Fix the rounding");
    act(() => void fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true }));
    const pane = screen.getByRole("region", { name: "Subagents" });
    press(pane, "Enter");
    const asked = "Fix the rounding\n\nUse subagents for this: ";
    expect(box().value).toBe(asked);
    expect(document.activeElement).toBe(box());
    click(/^Ask Claude to use some/);
    expect(box().value).toBe(asked);
    // Not as a part of a shell command.
    type("! npm test");
    click(/^Ask Claude to use some/);
    expect(box().value).toBe("Use subagents for this: \n\n! npm test");
    expect(sent).toEqual([]);
  });

  it("goes from Review, or ↵ in the pane, to the card in the chat, and on none of its answers", async () => {
    const { hub } = await mountWithAgent();
    const signal = new AbortController().signal;
    act(
      () =>
        void hub.cards.decide({
          toolCallId: "t",
          tool: "Bash",
          input: { command: "npm test" },
          agentId: "task1",
          signal,
        }),
    );
    act(() => void fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true }));
    const pane = screen.getByRole("region", { name: "Subagents" });
    expect(pane.textContent).toContain("Waits for you: wants to run a command");
    const card = document.querySelector(".kd-band");
    press(pane, "Enter");
    expect(document.activeElement).toBe(card);
    act(() => within(pane).getByRole("button", { name: "Review Find auth code" }).focus());
    click("Review Find auth code");
    expect(document.activeElement).toBe(card);
  });

  it("offers Review only for the card the chat shows, not for one that waits behind it", async () => {
    const { hub } = await mountWithAgent();
    act(() => hub.setSubagent({ ...subagent, id: "task2", description: "Run the tests" }));
    const ask = (agentId: string, command: string) =>
      hub.cards.decide({
        toolCallId: agentId,
        tool: "Bash",
        input: { command },
        agentId,
        signal: new AbortController().signal,
      });
    act(() => void ask("task1", "rm -rf build"));
    act(() => void ask("task2", "npm test"));
    const band = () => document.querySelector<HTMLElement>(".kd-band");
    expect(band()?.textContent).toContain("rm -rf build");
    act(() => void fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true }));
    const pane = screen.getByRole("region", { name: "Subagents" });
    expect(pane.textContent).toContain("Waits behind the card in the chat: wants to run a command");
    expect(within(pane).getAllByRole("button", { name: /^Review/ })).toHaveLength(1);
    click("Review Find auth code");
    expect(document.activeElement).toBe(band());
    act(() =>
      within(pane)
        .getByRole("button", { name: /^Run the tests/ })
        .click(),
    );
    act(() => pane.focus());
    press(pane, "Enter");
    expect(document.activeElement).toBe(pane);
  });

  it("answers a card waiting in the chat", async () => {
    const { hub, sent } = await mount();
    let allowed: Promise<boolean> | undefined;
    act(() => {
      allowed = hub.cards.confirm("Bash", "ls");
    });
    click(/^Allow/);
    await expect(allowed).resolves.toBe(true);
    expect(sent).toEqual([{ type: "answer", id: expect.any(String), answer: { decision: "allow" } }]);
    expect(screen.queryByRole("button", { name: /^Allow/ })).toBeNull();
  });
});

describe("a session view's stage", () => {
  const open = (hub: SessionHub, id: string, wait: boolean, slot = "stage", body = 'text "Body"') => {
    const { surface } = parseAndValidateSurface(`surface "${id}" title="${id}" slot=${slot} wait=${wait} { ${body} }`);
    if (!surface) throw new Error("Invalid test DSL");
    const summary = extractSurfaceSummary(surface);
    const value = { id, rev: 1, surface, summary, data: {}, asker: { kind: "main" }, openedAt: 1 };
    act(() => hub.onAgentChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value, timestamp: 1 } as never));
  };
  const stage = () => screen.queryByRole("region", { name: "Surface stage" });
  const hide = () => {
    const shown = screen.getByRole("region", { name: "Surface stage" });
    act(() => void fireEvent.click(within(shown).getByRole("button", { name: /^Hide stage/ })));
    expect(stage()).toBeNull();
  };

  const drawing = (id: string) => screen.queryByTitle<HTMLIFrameElement>(`Drawing ${id}`);
  const draw = (hub: SessionHub, id: string, slot = "stage") =>
    open(hub, id, false, slot, `sandbox label="Drawing ${id}" "<p>${id}</p>"`);

  it("keeps a drawing with code in the page, unseen, while the stage is hidden", async () => {
    const { hub } = await mount();
    draw(hub, "a");
    const frame = drawing("a");
    expect(frame).not.toBeNull();
    hide();
    expect(document.querySelector(".kd-session-stage-pane, .kd-session-splitter")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Show stage/ }));
    expect(stage()).not.toBeNull();
    // The very same frame: a new one, or one that was moved, starts over.
    expect(drawing("a")).toBe(frame);
  });

  it("gives the keyboard back from a stage or a surface that stays in the page unseen", async () => {
    const { hub } = await mount();
    const main = document.querySelector("main");
    const body = 'sandbox label="Drawing a" "<p>a</p>"\ninput name="why" label="Why"';
    open(hub, "a", false, "stage", body);
    act(() => screen.getByRole("textbox", { name: "Why" }).focus());
    open(hub, "words", false);
    expect(document.activeElement).toBe(main);
    act(() => screen.getByRole("button", { name: /^Hide stage/ }).focus());
    hide();
    expect(document.activeElement).toBe(main);
  });

  it("doesn't say that find leaves out a drawing or tabs that aren't in sight", async () => {
    withHighlights();
    const { hub } = await mount();
    const unread = () => screen.queryByText(/aren't searched/)?.textContent;
    draw(hub, "a");
    open(hub, "words", false);
    fireEvent.keyDown(document.body, { key: "f", ctrlKey: true });
    const find = screen.getByRole("textbox", { name: "Find" });
    await act(async () => fireEvent.change(find, { target: { value: "pallet" } }));
    expect(unread()).toBe("Tabs that aren't open aren't searched.");
    hide();
    await act(async () => fireEvent.change(find, { target: { value: "crate" } }));
    expect(unread()).toBeUndefined();
  });

  it("keeps the last four surfaces with a drawing with code that were shown, and no other surface", async () => {
    const { hub } = await mount();
    draw(hub, "a");
    const first = drawing("a");
    open(hub, "words", false);
    expect(drawing("a")).toBe(first);
    expect(first?.closest("[hidden]")).not.toBeNull();
    draw(hub, "b");
    expect(screen.queryByText("Body")).toBeNull();
    draw(hub, "c");
    fireEvent.click(screen.getByRole("tab", { name: /^a/ }));
    expect(drawing("a")).toBe(first);
    expect(first?.closest("[hidden]")).toBeNull();
    draw(hub, "d");
    expect(["a", "b", "c", "d"].filter((id) => drawing(id))).toEqual(["a", "b", "c", "d"]);
    // One without a drawing doesn't take the place of one.
    open(hub, "more", false);
    expect(["a", "b", "c", "d"].filter((id) => drawing(id))).toEqual(["a", "b", "c", "d"]);
    draw(hub, "e");
    // b was shown longest ago.
    expect(["a", "b", "c", "d", "e"].filter((id) => drawing(id))).toEqual(["a", "c", "d", "e"]);
    expect(drawing("a")).toBe(first);
  });

  it("keeps a drawing in the dock while another pinned surface shows there", async () => {
    const { hub } = await mount();
    open(hub, "notes", false);
    draw(hub, "a", "pane");
    const frame = drawing("a");
    expect(frame).not.toBeNull();
    open(hub, "words", false, "pane", 'text "In the dock"');
    fireEvent.click(
      within(screen.getByRole("region", { name: "Pinned surface" })).getByRole("tab", { name: /^words/ }),
    );
    expect(screen.getByText("In the dock").closest("[hidden]")).toBeNull();
    expect(frame?.closest("[hidden]")).not.toBeNull();
    expect(drawing("a")).toBe(frame);
  });

  const agents = () => screen.queryByRole("region", { name: "Subagents" });
  const openAgents = () => act(() => void fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true }));

  it("gives its place to the subagents while they are open, and has it back when they close", async () => {
    const { hub } = await mount();
    draw(hub, "a");
    const frame = drawing("a");
    openAgents();
    expect(agents()).not.toBeNull();
    expect(stage()).toBeNull();
    // Beside the chat, which can still be written in.
    expect(agents()?.closest(".kd-session-chat")).toBeNull();
    expect(box().closest("[hidden]")).toBeNull();
    press(agents() as HTMLElement, "Escape");
    expect(agents()).toBeNull();
    expect(stage()).not.toBeNull();
    expect(drawing("a")).toBe(frame);
  });

  it("keeps what is half written on the stage while the subagents stand in its place", async () => {
    const { hub } = await mount();
    open(hub, "a", false, "stage", 'input name="why" label="Why"');
    const field = screen.getByLabelText("Why");
    openAgents();
    expect(stage()).toBeNull();
    press(agents() as HTMLElement, "Escape");
    expect(screen.getByLabelText("Why")).toBe(field);
  });

  it("gives the focus back to the message box when the subagents close", async () => {
    await mount();
    act(() => box().focus());
    openAgents();
    expect(document.activeElement).toBe(agents());
    press(agents() as HTMLElement, "Escape");
    expect(document.activeElement).toBe(box());
  });

  it("comes back for a surface that waits in another's place, but not while a note is written", async () => {
    const { hub } = await mount();
    act(() => hub.setSubagent(subagent));
    open(hub, "first", true);
    openAgents();
    fireEvent.click(within(agents() as HTMLElement).getByRole("button", { name: /^Find auth code/ }));
    const note = screen.getByLabelText("Note to Claude about this agent");
    act(() => note.focus());
    // In one step, so as many wait as before.
    act(() => {
      const value = { id: "first", status: "closed" };
      hub.onAgentChunk({ type: "CUSTOM", name: SURFACE_EVENTS.CLOSE, value, timestamp: 1 } as never);
      open(hub, "second", true);
    });
    open(hub, "notes", false);
    expect(document.activeElement).toBe(note);
    // Nor while a step is quoted in it, which takes the focus to the pane.
    act(() => agents()?.focus());
    open(hub, "more", false);
    expect(agents()).not.toBeNull();
    act(() => note.focus());
    // To another window and back: the field keeps the focus.
    act(() => void fireEvent.focusOut(note));
    expect(agents()).not.toBeNull();
    act(() => box().focus());
    expect(agents()).toBeNull();
    expect(stage()).not.toBeNull();
  });

  it("takes its place back from the subagents for a surface that starts to wait, or when it is asked for", async () => {
    const { hub } = await mount();
    open(hub, "first", true);
    openAgents();
    // One that waited already doesn't.
    expect(agents()).not.toBeNull();
    open(hub, "notes", false);
    expect(agents()).not.toBeNull();
    open(hub, "second", true);
    expect(agents()).toBeNull();
    expect(stage()).not.toBeNull();
    openAgents();
    act(() => dispatchSurfaceCommand({ kind: "toggle-stage" }, "s1"));
    expect(agents()).toBeNull();
    expect(stage()).not.toBeNull();
  });

  it("opens no file here that a session on your server names there, but its changes in Review", async () => {
    const onReview = vi.fn();
    const { hub } = await mount({}, onReview, chat, undefined, undefined, "north");
    const body = 'button "File" on-click=open-file("src/app.ts:4")\nbutton "Changes" on-click=open-review("turn")';
    open(hub, "notes", false, "stage", body);
    click("File");
    await screen.findByText(/src\/app\.ts is on north, so it can't be opened here\./);
    click("Changes");
    expect(onReview).toHaveBeenCalledExactlyOnceWith();
  });

  describe("with the running app", () => {
    const nothing = async () => undefined;
    const app = {
      ...{ servers: async () => ({ list: [], wrong: null }), output: async () => "", picture: async () => null },
      ...{ start: nothing, stop: nothing, go: nothing, step: nothing, place: nothing, focus: nothing, close: nothing },
      onServers: () => () => undefined,
      page: (_: string, fn: (page: null) => void) => {
        fn(null);
        return () => undefined;
      },
    };
    const pane = () => screen.queryByRole("region", { name: "App" });
    const tab = (name: string) => screen.getByRole("tab", { name });
    const says = (kind: "toggle-app" | "show-app" | "next-surface") =>
      act(async () => dispatchSurfaceCommand({ kind }, "s1"));
    const mountApp = async () => {
      vi.stubGlobal("moonvane", { app });
      const mounted = await mount();
      await says("toggle-app");
      await screen.findByRole("region", { name: "App" });
      return mounted;
    };

    it("opens and closes it beside the chat, with no surface there", async () => {
      await mountApp();
      expect(tab("App").getAttribute("aria-selected")).toBe("true");
      hide();
      await says("toggle-app");
      expect(pane()).not.toBeNull();
      await says("toggle-app");
      expect(stage()).toBeNull();
    });

    it("opens it for a key pressed before the session's view had loaded, and not again for the next", async () => {
      vi.stubGlobal("moonvane", { app });
      act(() => dispatchSurfaceCommand({ kind: "toggle-app" }, "s1"));
      await mount();
      expect(await screen.findByRole("region", { name: "App" })).toBeDefined();
      cleanup();
      await mount();
      expect(pane()).toBeNull();
    });

    it("stands first among the surfaces' tabs, and keeps what is half written on one", async () => {
      const { hub } = await mountApp();
      open(hub, "notes", false, "stage", 'input name="why" label="Why"');
      // One that waits for nothing leaves the app where it is.
      expect(pane()).not.toBeNull();
      expect(screen.getAllByRole("tab").map((each) => each.textContent)).toEqual(["App", "notes"]);
      act(() => void fireEvent.click(tab("notes")));
      expect(pane()).toBeNull();
      const field = screen.getByLabelText("Why");
      field.focus();
      await says("show-app");
      expect(pane()).not.toBeNull();
      // The surface is in the page unseen, so the keyboard isn't left in it.
      expect(document.activeElement).toBe(document.querySelector("main"));
      await says("next-surface");
      expect(pane()).toBeNull();
      expect(screen.getByLabelText("Why")).toBe(field);
    });

    it("makes way for a surface that waits for you, not for one that already did", async () => {
      const { hub } = await mountApp();
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      open(hub, "ask", true);
      expect(pane()).toBeNull();
      await says("show-app");
      expect(pane()).not.toBeNull();
      open(hub, "notes", false);
      expect(pane()).not.toBeNull();
    });

    it("lets you type on in the app's page until you come back to the window", async () => {
      const { hub } = await mountApp();
      vi.spyOn(document, "hasFocus").mockReturnValue(false);
      open(hub, "ask", true);
      expect(pane()).not.toBeNull();
      act(() => void window.dispatchEvent(new Event("focus")));
      expect(pane()).toBeNull();
    });

    it("comes forward when Claude opens a page, but not before a surface that waits for you", async () => {
      let turnTo: (page: AppPage | null) => void = () => undefined;
      const hears = (fn: typeof turnTo) => {
        turnTo = fn;
        fn(null);
        return () => undefined;
      };
      vi.stubGlobal("moonvane", { app });
      const start = () => mount({}, undefined, undefined, hears);
      await start();
      const claudes: AppPage = { ...NEW_PAGE, url: "http://localhost:5173/", by: "claude" };
      const opens = (now: AppPage | null) => act(async () => turnTo(now));
      await opens({ ...claudes, by: "you" });
      expect(pane()).toBeNull();
      await opens(null);
      await opens(claudes);
      expect(await screen.findByRole("region", { name: "App" })).toBeTruthy();
      cleanup();

      const { hub } = await start();
      open(hub, "ask", true);
      await opens(claudes);
      expect(tab("App").getAttribute("aria-selected")).toBe("false");
      expect(pane()).toBeNull();
    });

    it("doesn't take away the address you were typing when you come back to the window", async () => {
      const page = { ...NEW_PAGE, url: "http://localhost:5173/" };
      vi.stubGlobal("moonvane", {
        app: {
          ...app,
          page: (_: string, fn: (now: typeof page) => void) => {
            fn(page);
            return () => undefined;
          },
        },
      });
      const { hub } = await mount();
      await says("toggle-app");
      const address = await screen.findByRole("textbox", { name: "Address" });
      act(() => address.focus());
      const focused = vi.spyOn(document, "hasFocus").mockReturnValue(false);
      open(hub, "ask", true);
      focused.mockReturnValue(true);
      act(() => void window.dispatchEvent(new Event("focus")));
      expect(pane()).not.toBeNull();
      act(() => address.blur());
      expect(pane()).toBeNull();
    });

    it("stays when a surface comes that waits for nothing, also after one that did", async () => {
      const { hub } = await mountApp();
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      open(hub, "ask", true);
      expect(pane()).toBeNull();
      const value = { id: "ask", status: "answered" };
      act(() => hub.onAgentChunk({ type: "CUSTOM", name: SURFACE_EVENTS.CLOSE, value, timestamp: 2 } as never));
      expect(pane()).not.toBeNull();
      open(hub, "notes", false);
      expect(pane()).not.toBeNull();
    });
  });

  describe("with another app that Claude uses", () => {
    const calculator: OtherAppShown = {
      ...{ app: { id: "com.apple.calculator", name: "Calculator" }, picture: null },
      ...{ act: "clicks %", at: null, using: true },
    };
    let turnTo: (shown: OtherAppShown | null) => void = () => undefined;
    const says = (shown: OtherAppShown | null) => act(async () => turnTo(shown));
    const mountIt = () =>
      mount({}, undefined, undefined, undefined, (fn) => {
        turnTo = fn;
        fn(null);
        return () => undefined;
      });
    const pane = () => screen.queryByRole("region", { name: "Calculator" });
    const picked = () => screen.getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true");

    it("comes beside the chat by itself and goes once closed", async () => {
      await mountIt();
      expect(stage()).toBeNull();
      await says(calculator);
      expect(await screen.findByRole("region", { name: "Calculator" })).toBeTruthy();
      await says(null);
      expect(stage()).toBeNull();
    });

    it("comes forward once a turn, so a tab you went to stays", async () => {
      const { hub } = await mountIt();
      open(hub, "notes", false);
      await says(calculator);
      expect(picked()?.textContent).toBe("Calculator");
      act(() => void fireEvent.click(screen.getByRole("tab", { name: "notes" })));
      await says({ ...calculator, act: "clicks =" });
      expect(pane()).toBeNull();
      await says({ ...calculator, act: null, using: false });
      await says(calculator);
      expect(pane()).not.toBeNull();
    });

    it("stands behind a surface that waits for you, whichever came first", async () => {
      const { hub } = await mountIt();
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      open(hub, "ask", true);
      await says(calculator);
      expect(picked()?.textContent).toBe("ask");
      act(() => void fireEvent.click(screen.getByRole("tab", { name: "Calculator" })));
      expect(pane()).not.toBeNull();
      open(hub, "more", true);
      expect(pane()).toBeNull();
    });

    it("has a tab beside the running app's, one of them in front", async () => {
      const nothing = async () => undefined;
      vi.stubGlobal("moonvane", {
        app: {
          ...{ servers: async () => ({ list: [], wrong: null }), onServers: () => () => undefined, close: nothing },
          page: (_: string, fn: (page: null) => void) => {
            fn(null);
            return () => undefined;
          },
        },
      });
      const { hub } = await mountIt();
      const key = () => act(async () => dispatchSurfaceCommand({ kind: "toggle-app" }, "s1"));
      await key();
      await says(calculator);
      expect(picked()?.textContent).toBe("Calculator");
      await key();
      expect(picked()?.textContent).toBe("App");
      act(() => void fireEvent.click(screen.getByRole("tab", { name: "Calculator" })));
      expect(picked()?.textContent).toBe("Calculator");
      expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["App", "Calculator"]);
      // One of them comes back once the surface that both made way for is gone.
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      open(hub, "ask", true);
      expect(picked()?.textContent).toBe("ask");
      const value = { id: "ask", status: "answered" };
      act(() => hub.onAgentChunk({ type: "CUSTOM", name: SURFACE_EVENTS.CLOSE, value, timestamp: 2 } as never));
      expect(picked()?.textContent).toBe("Calculator");
    });
  });

  it("answers no surface that isn't seen from the palette", async () => {
    const { hub, sent } = await mount();
    const pick = 'sandbox label="Drawing a" "<p>a</p>"\ndecision "way" { option "x" recommended=true { text "X" } }';
    open(hub, "a", true, "stage", pick);
    hide();
    act(() => dispatchSurfaceCommand({ kind: "accept-recommended" }, "s1"));
    expect(sent).toEqual([]);
    act(() => dispatchSurfaceCommand({ kind: "show-stage" }, "s1"));
    act(() => dispatchSurfaceCommand({ kind: "accept-recommended" }, "s1"));
    expect(sent).toHaveLength(1);
  });

  it("leaves the chat more than half of the view, as the boards do", async () => {
    const { hub } = await mount();
    open(hub, "notes", false);
    const view = stage()?.closest<HTMLElement>(".kd-session-view");
    expect(Number.parseInt(view?.style.getPropertyValue("--kd-stage-width") ?? "", 10)).toBeLessThan(50);
  });

  it("is found in with ⌘F, as the chat beside it is", async () => {
    withHighlights();
    const { hub } = await mount();
    act(() => hub.submit("Where does the pallet go?"));
    open(hub, "plan", false, "stage", 'text "The pallet goes in bay 4"');
    const view = stage()?.closest(".kd-session-view");
    fireEvent.keyDown(document.body, { key: "f", ctrlKey: true });
    await act(async () =>
      fireEvent.change(screen.getByRole("textbox", { name: "Find" }), { target: { value: "pallet" } }),
    );
    expect(view?.querySelector(".kd-find-count")?.textContent).toBe("1 of 2");
  });

  it("has its folds found in too: a closed surface in the chat, and a pinned one that is collapsed", async () => {
    withHighlights();
    const { hub } = await mount();
    open(hub, "ask", false, "inline", 'text "The crate goes in bay 2"');
    act(() =>
      hub.onAgentChunk({ type: "CUSTOM", name: SURFACE_EVENTS.CLOSE, value: { id: "ask" }, timestamp: 2 } as never),
    );
    open(hub, "kept", false, "stage", 'text "The barrel goes in bay 3"');
    fireEvent.click(screen.getByRole("button", { name: /^Pin/ }));
    // Collapsed to make room for another.
    open(hub, "other", false);
    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    fireEvent.keyDown(document.body, { key: "f", ctrlKey: true });
    for (const word of ["crate", "barrel"]) {
      expect(screen.getByText(new RegExp(word)).closest("[hidden]")).not.toBeNull();
      await act(async () =>
        fireEvent.change(screen.getByRole("textbox", { name: "Find" }), { target: { value: word } }),
      );
      expect(document.querySelector(".kd-find-count")?.textContent).toBe("1 of 1");
      expect(screen.getByText(new RegExp(word)).closest("[hidden]")).toBeNull();
    }
  });

  it("moves its divider between the least widths of the stage and the chat, and keeps it for every session", async () => {
    // A session 1000px wide, which jsdom doesn't lay out.
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1000);
    const { hub } = await mount();
    open(hub, "notes", false);
    const share = () => {
      const view = stage()?.closest<HTMLElement>(".kd-session-view");
      return Number.parseFloat(view?.style.getPropertyValue("--kd-stage-width") ?? "");
    };
    const divider = () => screen.getByRole("separator", { name: /Resize surface stage/ });
    divider().setPointerCapture = vi.fn();
    act(() => void fireEvent.pointerDown(divider(), { clientX: 540 }));
    act(() => void fireEvent.pointerMove(divider(), { clientX: 440 }));
    expect(share()).toBeCloseTo(56);
    act(() => void fireEvent.pointerMove(divider(), { clientX: 0 }));
    expect(share()).toBeCloseTo(71.2);
    act(() => void fireEvent.pointerMove(divider(), { clientX: 1000 }));
    expect(share()).toBeCloseTo(30);
    act(() => void fireEvent.pointerUp(divider(), { clientX: 1000 }));
    act(() => void fireEvent.keyDown(divider(), { key: "ArrowLeft" }));
    expect(share()).toBeCloseTo(35);
    expect(localStorage.getItem("moonvane.size.stage")).toBe("35");
    act(() => void fireEvent.doubleClick(divider()));
    expect(share()).toBe(46);
  });

  it("shows a surface from its row in the receipt while it is open, on a hidden stage too", async () => {
    const { hub } = await mount();
    const calls = ["first", "second"].map((id) => ({
      type: "tool-call",
      id,
      name: "surface_open",
      arguments: JSON.stringify({ dsl: `surface "${id}" title="${id}" slot=stage {}` }),
      input: { dsl: `surface "${id}" title="${id}" slot=stage {}` },
      state: "input-complete",
    }));
    const messages = [
      { id: "u", role: "user", parts: [{ type: "text", content: "Compare them" }] },
      { id: "a", role: "assistant", parts: calls },
    ];
    act(() => hub.onAgentChunk({ type: "MESSAGES_SNAPSHOT", messages, timestamp: 1 } as never));
    for (const id of ["first", "second"]) open(hub, id, false);
    hide();
    click("Show first");
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("first");
    act(() => dispatchSurfaceCommand({ kind: "pin" }, "s1"));
    click("Collapse");
    click("Show first");
    expect(screen.getByRole("button", { name: "Collapse" })).toBeTruthy();
    act(() =>
      hub.onAgentChunk({ type: "CUSTOM", name: SURFACE_EVENTS.CLOSE, value: { id: "first" }, timestamp: 1 } as never),
    );
    expect(screen.queryByRole("button", { name: "Show first" })).toBeNull();
    expect(screen.getByRole("button", { name: "Show second" })).toBeTruthy();
  });

  it("comes back from Show stage, which shows only while the stage is hidden", async () => {
    const { hub } = await mount();
    const show = () => screen.queryByRole("button", { name: "Show stage" });
    expect(show()).toBeNull();
    open(hub, "notes", false);
    expect(show()).toBeNull();
    hide();
    click("Show stage");
    expect(stage()).not.toBeNull();
    expect(show()).toBeNull();
  });

  it("comes back once hidden when a surface waits for the user", async () => {
    const { hub } = await mount();
    open(hub, "notes", false);
    hide();
    open(hub, "ask", true);
    expect(stage()).not.toBeNull();
  });

  it("offers Review changes on a mockup whose file the session changed, reading again when a turn starts", async () => {
    const changed = vi.fn(async (_id: string) => [] as { file: string; path: string }[]);
    vi.stubGlobal("moonvane", { review: { changed } });
    const onReview = vi.fn();
    const { hub } = await mount({}, onReview);
    open(hub, "notes", false);
    expect(changed).not.toHaveBeenCalled();

    open(
      hub,
      "mock",
      true,
      "stage",
      'frame source="./src/Head.tsx:12" { part "meta" source="src/Meta.tsx" { text "3" } }',
    );
    await waitFor(() => expect(changed).toHaveBeenCalledWith("s1"));
    expect(screen.queryByRole("button", { name: /^Review changes to/ })).toBeNull();

    changed.mockResolvedValue([{ file: "/tmp/project/src/Head.tsx", path: "src/Head.tsx" }]);
    send("Go");
    fireEvent.click(await screen.findByRole("button", { name: "Review changes to ./src/Head.tsx" }));
    expect(onReview).toHaveBeenCalledWith("src/Head.tsx");
    expect(screen.queryByRole("button", { name: "Review changes to src/Meta.tsx" })).toBeNull();
    vi.unstubAllGlobals();
  });

  it("comes back once hidden when a surface starts streaming in", async () => {
    const { hub } = await mount();
    open(hub, "notes", false);
    hide();
    act(() => {
      hub.onAgentChunk({ type: "TOOL_CALL_START", toolCallId: "c", toolCallName: "surface_open" } as never);
      hub.onAgentChunk({ type: "TOOL_CALL_ARGS", toolCallId: "c", delta: '{"dsl":"surface \\"live\\" {' } as never);
    });
    await waitFor(() => expect(stage()).not.toBeNull());
  });

  const tool = (name: string | RegExp) => act(() => void fireEvent.click(screen.getByRole("button", { name })));
  const chatHidden = () => document.querySelector<HTMLElement>(".kd-session-chat")?.hidden;

  it("fills the session with the stage on Maximize, keeps the message being written, and restores on Esc", async () => {
    const { hub } = await mount();
    open(hub, "notes", false);
    expect(screen.getByRole("button", { name: /^Maximize/ }).textContent).toContain("Ctrl⇧S");
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Message/ });
    fireEvent.change(box, { target: { value: "half a mess" } });
    act(() => box.focus());
    // The find box over the chat keeps clear of what stands beside it.
    const beside = () => document.querySelector(".kd-session-split")?.getAttribute("data-beside");
    expect(beside()).toBe("true");
    command("maximize-stage");
    expect(chatHidden()).toBe(true);
    expect(beside()).toBe("false");
    expect(screen.getByRole("button", { name: /^Restore/ }).textContent).toContain("Ctrl⇧S");
    expect(document.activeElement?.contains(stage())).toBe(true);
    // A question that comes meanwhile waits: it restores nothing on its own.
    open(hub, "ask", true);
    expect(chatHidden()).toBe(true);
    act(() => void fireEvent.keyDown(document.activeElement as Element, { key: "Escape" }));
    expect(chatHidden()).toBe(false);
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("half a mess");
  });

  it("reopens a hidden stage straight into fullscreen and restores focus to the message box", async () => {
    const { hub } = await mount();
    open(hub, "notes", false);
    tool("Hide stage");
    expect(stage()).toBeNull();
    expect(document.querySelector(".kd-session-view")?.hasAttribute("data-has-stage")).toBe(true);
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Message/ });
    fireEvent.change(box, { target: { value: "draft kept" } });
    act(() => box.focus());
    command("maximize-stage");
    expect(stage()).not.toBeNull();
    expect(chatHidden()).toBe(true);
    expect(document.activeElement?.contains(stage())).toBe(true);
    command("maximize-stage");
    expect(chatHidden()).toBe(false);
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("draft kept");
  });

  it("leaves Esc to a field in the stage, and comes back beside the chat once hidden", async () => {
    const { hub } = await mount();
    open(hub, "notes", false, "stage", 'input name="why" label="Why"');
    tool(/^Maximize/);
    act(() => void fireEvent.keyDown(screen.getByRole("textbox", { name: "Why" }), { key: "Escape" }));
    expect(chatHidden()).toBe(true);
    tool("Hide stage");
    expect(chatHidden()).toBe(false);
    tool("Show stage");
    expect(chatHidden()).toBe(false);
    tool(/^Maximize/);
    tool(/^Restore/);
    expect(chatHidden()).toBe(false);
  });

  it("gives the chat back when Ctrl+L asks for the message box", async () => {
    const { hub } = await mount();
    open(hub, "notes", false);
    tool(/^Maximize/);
    act(() => void fireEvent.keyDown(document.body, { key: "l", ctrlKey: true }));
    expect(chatHidden()).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: /^Message/ }));
  });

  const command = (
    kind: "toggle-stage" | "maximize-stage" | "show-stage" | "next-surface" | "pin" | "unpin",
    session = "s1",
  ) => act(() => dispatchSurfaceCommand({ kind }, session));

  it("shows the stage for a pane surface alone", async () => {
    const { hub } = await mount();
    open(hub, "monitor", false, "pane");
    expect(stage()).not.toBeNull();
  });

  it("hides and shows the stage on its own session's commands only", async () => {
    const { hub } = await mount();
    open(hub, "notes", false);
    command("toggle-stage", "other");
    expect(stage()).not.toBeNull();
    command("toggle-stage");
    expect(stage()).toBeNull();
    command("show-stage");
    expect(stage()).not.toBeNull();
  });

  it("steps to the next surface and pins it from the palette's commands", async () => {
    const { hub } = await mount();
    open(hub, "first", false);
    open(hub, "second", false);
    const selected = () => screen.getByRole("tab", { selected: true }).textContent;
    expect(selected()).toBe("second");
    command("next-surface");
    expect(selected()).toBe("first");
    command("pin");
    expect(screen.getByRole("region", { name: "Pinned surface" }).textContent).toContain("Pinned · first");
  });

  it("unpins the dock's surface from the palette while another is on the stage, which stays there", async () => {
    const { hub } = await mount();
    open(hub, "ask", false);
    open(hub, "monitor", false, "pane");
    expect(screen.getByRole("region", { name: "Pinned surface" }).textContent).toContain("Pinned · monitor");
    command("unpin");
    expect(screen.queryByRole("region", { name: "Pinned surface" })).toBeNull();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["ask", "monitor"]);
  });

  it("leaves a pinned surface docked on a second Pin with nothing left on the stage", async () => {
    const { hub } = await mount();
    open(hub, "only", false);
    command("pin");
    command("pin");
    expect(screen.getByRole("button", { name: "Unpin" })).toBeTruthy();
    command("unpin");
    expect(screen.getByRole("button", { name: "Pin" })).toBeTruthy();
  });

  it("pins nothing while the stage shows a surface that is still streaming in", async () => {
    const { hub } = await mount();
    open(hub, "notes", false);
    act(() => {
      hub.onAgentChunk({ type: "TOOL_CALL_START", toolCallId: "c", toolCallName: "surface_open" } as never);
      hub.onAgentChunk({
        type: "TOOL_CALL_ARGS",
        toolCallId: "c",
        delta: '{"dsl":"surface \\"live\\" title=\\"Incoming\\" {',
      } as never);
    });
    fireEvent.click(await screen.findByRole("tab", { name: /Incoming/ }));
    command("pin");
    expect(screen.queryByRole("region", { name: "Pinned surface" })).toBeNull();
    expect(screen.getByRole("tab", { name: /notes/ })).toBeTruthy();
  });

  it("accepts the recommended option only on a command for its own session", async () => {
    const { hub, sent } = await mount();
    const body = 'recommend "a" confidence=medium why="Fast" options { option "a" title="A" recommended=true {} }';
    open(hub, "pick", true, "stage", body);
    act(() => dispatchSurfaceCommand({ kind: "accept-recommended" }, "other"));
    expect(sent).toEqual([]);
    act(() => dispatchSurfaceCommand({ kind: "accept-recommended" }, "s1"));
    expect(sent).toEqual([expect.objectContaining({ type: "surface-reply", id: "pick" })]);
  });

  it("draws an inline surface in the conversation, after the messages", async () => {
    const { hub } = await mount();
    send("Run the tests");
    open(hub, "quick", false, "inline", 'text "Inline body"');
    const message = screen.getByText("Run the tests");
    const inline = screen.getByText("Inline body");
    expect(message.compareDocumentPosition(inline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each(NEW_KEYS)("goes to the message box on its changed key alone, %s, which the box shows", async (key) => {
    bindKeys({ "session.message": key });
    await mount();
    expect(box().parentElement?.textContent).toContain(keyText(key, false));
    pressKey("Mod+L", document.body, { mac: false });
    expect(document.activeElement).not.toBe(box());
    pressKey(key, document.body, { mac: false });
    expect(document.activeElement).toBe(box());
  });

  it.each(NEW_KEYS)("stops Claude on its changed key alone, %s", async (key) => {
    bindKeys({ "session.stop": key });
    const { hub, sent } = await mount();
    act(() => hub.setBusy(true));
    const stops = () => sent.filter((s) => (s as { type?: string }).type === "interrupt").length;
    pressKey("Mod+.", document.body, { mac: false });
    expect(stops()).toBe(0);
    pressKey(key, document.body, { mac: false });
    expect(stops()).toBe(1);
  });

  it("guards Mod+L and Mod+. against open sheets and wrong platform modifiers", async () => {
    const { hub, sent } = await mount();
    const interrupts = () =>
      sent.filter((s) => typeof s === "object" && s !== null && "type" in s && s.type === "interrupt");
    act(() => hub.setBusy(true));
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    fireEvent.keyDown(window, { key: "l", ctrlKey: true });
    fireEvent.keyDown(window, { key: ".", ctrlKey: true });
    dialog.remove();
    expect(document.activeElement).not.toBe(box());
    expect(interrupts()).toHaveLength(0);

    // jsdom isn't macOS, so Meta+. must not interrupt.
    fireEvent.keyDown(window, { key: ".", metaKey: true });
    expect(interrupts()).toHaveLength(0);

    fireEvent.keyDown(window, { key: "l", ctrlKey: true });
    expect(document.activeElement).toBe(box());
    fireEvent.keyDown(window, { key: ".", ctrlKey: true });
    expect(interrupts()).toHaveLength(1);
  });
});

it("shows the checklist and the choices of a session that can only be read in the turns they belong to", () => {
  const said = (id: string, role: "user" | "assistant", content: string) => ({
    ...{ id, role },
    parts: [{ type: "text" as const, content }],
  });
  const own = new SessionClient(() => {
    throw new Error("It has no process to connect to");
  });
  client = own;
  own.showPast({
    messages: [
      ...[said("u1", "user", "Plan the export"), said("a1", "assistant", "Here is the plan.")],
      ...[said("u2", "user", "Build it"), said("a2", "assistant", "It is built.")],
    ],
    checklist: [
      { message: "u1", choices: [{ choice: "One file per month", over: "one per order", why: "they open faster" }] },
      { message: "u2", items: [{ text: "Write the export", status: "done" }], choices: [] },
    ],
    problem: null,
  });
  renderInApp(<SessionView {...{ sessionId: "s1", client: own, chat, starting, visible: true, onReview: vi.fn() }} />, {
    onDrawingEnded: () => () => undefined,
  });
  click(/Plan the export/);
  const turnOf = (words: string) => screen.getByText(words).closest(".kd-turn")?.textContent;
  expect(turnOf("Plan the export")).toContain("One file per month");
  expect(turnOf("Plan the export")).not.toContain("Checklist");
  expect(turnOf("Build it")).toContain("Checklist1 done");
  expect(turnOf("Build it")).not.toContain("One file per month");
});
