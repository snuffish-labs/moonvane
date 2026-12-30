// @vitest-environment jsdom
// Questions on the side (plan LD13), through a real client on a real hub: only what Claude answers is a fake.
import { EventEmitter } from "node:events";
import { connectTab, SessionHub } from "@moonvane/core";
import type { Aside } from "@moonvane/core/protocol";
import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatColumn } from "../../../src/renderer/chat/ChatColumn.js";
import { btwOf } from "../../../src/renderer/session/aside.js";
import { SessionView } from "../../../src/renderer/session/SessionView.js";
import { SessionClient, type SessionSocket } from "../../../src/renderer/session/session-client.js";
import { SURFACE_EVENTS } from "../../../src/renderer/session/surface-store.js";
import type { ChatSlot } from "../../../src/renderer/session/types.js";
import { dispatchSurfaceCommand } from "../../../src/renderer/surface/surface-commands.js";
import type { OtherAppShown } from "../../../src/shared/other-app.js";
import { renderInApp } from "../../helpers/surface-host.js";
import "../../helpers/setup-ui-sdk.js";

const nothing = () => undefined;
const chat: ChatSlot = (props) => (
  <ChatColumn
    {...props}
    onReview={nothing}
    empty={{
      cwd: "/work/shop",
      read: async () => ({ branch: null, uncommitted: 0, files: [], earlier: 0, last: null }),
      onReview: nothing,
      onContinue: async () => undefined,
    }}
    handoff={undefined}
    onOpenHandoff={nothing}
    askPhase={() => Promise.reject(new Error("This session has no handoff"))}
    watchPhases={() => nothing}
    follow={{ watch: () => nothing, link: vi.fn(), move: vi.fn(), answer: vi.fn() }}
    watchWaits={() => nothing}
    onWriteHandoff={nothing}
    onReviewPlan={nothing}
    onAsked={nothing}
    onItsOwn={false}
    onStop={nothing}
  />
);

let client: SessionClient | null = null;
afterEach(() => {
  cleanup();
  client?.close();
  client = null;
  vi.restoreAllMocks();
});

interface Asked {
  question: string;
  history: readonly Aside[];
  signal: AbortSignal;
  answer: (text: string, unfinished?: boolean) => Promise<void>;
  fail: (why: string) => Promise<void>;
}

async function mount(
  stage?: () => string,
  onOtherApp?: ComponentProps<typeof SessionView>["onOtherApp"],
  auth: "starting" | "subscription" = "subscription",
) {
  const hub = new SessionHub({ context: { cwd: "/work/shop", sessionId: null, forkOf: null } });
  const asked: Asked[] = [];
  const agent = {
    ...{ isClosed: false, sessionId: null, send: vi.fn(), steer: vi.fn(async () => undefined) },
    ...{ interrupt: vi.fn(async () => undefined), stopTask: vi.fn(async () => undefined), close: nothing },
    aside: (question: string, history: readonly Aside[], signal: AbortSignal) =>
      new Promise<{ text: string; unfinished: boolean }>((resolve, reject) => {
        asked.push({
          ...{ question, history, signal },
          answer: (text, unfinished = false) => act(async () => resolve({ text, unfinished })),
          fail: (why) => act(async () => reject(new Error(why))),
        });
      }),
  };
  hub.setAuth(auth);
  hub.attachAgent(agent);
  const tab = new EventEmitter();
  const socket: SessionSocket = {
    ...{ readyState: 1, onopen: null, onmessage: null, onclose: null, onerror: null, close: nothing },
    send: (text) => void tab.emit("message", { data: text }),
  };
  const own = new SessionClient(() => socket);
  client = own;
  own.open();
  socket.onopen?.();
  connectTab(hub, {
    postMessage: (data) => socket.onmessage?.({ data }),
    on: (event, fn) => tab.on(event, fn),
    start: nothing,
  });
  renderInApp(
    <main tabIndex={-1} data-session="s1">
      <SessionView
        {...{ sessionId: "s1", client: own, chat, starting: () => null, visible: true, onReview: nothing, stage }}
        {...(onOtherApp && { onOtherApp })}
      />
    </main>,
    { onDrawingEnded: () => nothing },
  );
  await act(async () => undefined);
  return { hub, agent, asked, drop: () => act(() => socket.onclose?.()) };
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message Claude" });
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const press = (at: Element, key: string, held = {}) => act(async () => void fireEvent.keyDown(at, { key, ...held }));
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const card = () => screen.queryByRole("region", { name: "Question on the side" });
const pane = () => screen.queryByRole("region", { name: "Questions on the side" });
const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Question on the side" });
const askOnTheSide = async (question: string) => {
  type(question);
  await press(box(), "Enter", { altKey: true });
};
const open = (hub: SessionHub, id: string, wait: boolean) => {
  const { surface } = parseAndValidateSurface(`surface "${id}" title="${id}" slot=stage wait=${wait} { text "Body" }`);
  if (!surface) throw new Error("Invalid test DSL");
  const said = { surface, summary: extractSurfaceSummary(surface), data: {}, asker: { kind: "main" }, openedAt: 1 };
  const value = { id, rev: 1, ...said };
  act(() => hub.onAgentChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value, timestamp: 1 } as never));
};
const newest = (all: readonly Asked[]) => {
  const last = all.at(-1);
  if (!last) throw new Error("Nothing was asked");
  return last;
};

describe("a question on the side", () => {
  it("asks what stands in the message box, and answers over it without a message to Claude", async () => {
    const { agent, asked } = await mount();
    await askOnTheSide("Which files round money?");
    expect(box().value).toBe("");
    expect(card()?.textContent).toContain("Which files round money?");
    expect(card()?.textContent).toContain("Claude is answering");
    expect(screen.queryByRole("button", { name: "Put in the message" })).toBeNull();
    await newest(asked).answer("Four: `vat.ts` and three more.");
    expect(card()?.textContent).toContain("Four: vat.ts and three more.");
    expect(agent.send).not.toHaveBeenCalled();
  });

  it("asks what follows /btw, and nothing else that starts so", async () => {
    const { agent, asked } = await mount();
    type("/btw what is\nthis?");
    await press(box(), "Enter");
    expect(newest(asked).question).toBe("what is\nthis?");
    expect(agent.send).not.toHaveBeenCalled();
    expect([btwOf("/btw"), btwOf("/btwice"), btwOf("see /btw")]).toEqual(["", null, null]);
  });

  it("opens an empty card to write in, from an empty message box", async () => {
    const { asked } = await mount();
    await click(/^Ask on the side/);
    expect(document.activeElement).toBe(field());
    expect(asked).toHaveLength(0);
    fireEvent.change(field(), { target: { value: "Why two?" } });
    await click(/^Ask ?↵/);
    expect(newest(asked).question).toBe("Why two?");
  });

  it("sends the answers before along with the next, one at a time", async () => {
    const { asked } = await mount();
    await askOnTheSide("Which?");
    await askOnTheSide("And why?");
    // Kept until Claude can take it.
    expect(asked).toHaveLength(1);
    expect(box().value).toBe("And why?");
    await newest(asked).answer("vat.ts", true);
    expect(card()?.textContent).toContain("Claude was cut short here.");
    await press(box(), "Enter", { altKey: true });
    expect(newest(asked)).toMatchObject({
      question: "And why?",
      history: [{ question: "Which?", response: "vat.ts" }],
    });
    // The card has the last one; all of them are beside the chat.
    expect(card()?.textContent).not.toContain("Which?");
    await click("Beside the chat");
    expect(within(pane() as HTMLElement).getAllByRole("listitem")).toHaveLength(2);
  });

  it("can be used beside the chat while Claude Code starts, where a surface takes no answer yet", async () => {
    const { hub, asked } = await mount(undefined, undefined, "starting");
    await askOnTheSide("Which?");
    await click("Beside the chat");
    expect(pane()?.closest("[inert]")).toBeNull();
    open(hub, "Plan", true);
    expect(screen.getByText("Body").closest("[inert]")).not.toBeNull();
    expect(asked).toEqual([]);
    act(() => hub.setAuth("subscription"));
    expect(newest(asked).question).toBe("Which?");
    expect(screen.getByText("Body").closest("[inert]")).toBeNull();
  });

  it("closes with Esc from the message box, stops the answer, and leaves Claude's turn alone", async () => {
    const { agent, asked } = await mount();
    type("Go on");
    await press(box(), "Enter");
    await askOnTheSide("Which?");
    await press(box(), "Escape");
    expect(card()).toBeNull();
    expect(newest(asked).signal.aborted).toBe(true);
    expect(agent.interrupt).not.toHaveBeenCalled();
    await press(box(), "Escape");
    expect(agent.interrupt).toHaveBeenCalled();
    await askOnTheSide("Something else?");
    expect(newest(asked).history).toEqual([]);
  });

  it("says why it failed, and asks again without it", async () => {
    const { asked, drop } = await mount();
    await askOnTheSide("Which?");
    await newest(asked).fail("Claude couldn't answer.");
    expect(within(card() as HTMLElement).getByRole("alert").textContent).toBe("Claude couldn't answer.");
    await click("Ask again");
    expect(asked.map((a) => a.question)).toEqual(["Which?", "Which?"]);
    await drop();
    expect(within(card() as HTMLElement).getByRole("alert").textContent).toBe(
      "The session stopped before Claude answered.",
    );
  });

  it("puts the question and its answer in the message", async () => {
    const { asked } = await mount();
    await askOnTheSide("Which?");
    await newest(asked).answer("vat.ts");
    type("Fix these.");
    await click("Put in the message");
    expect(box().value).toBe("Fix these.\nI asked you on the side: Which?\n\nYou answered: vat.ts\n");
    expect(card()).toBeNull();
  });

  it("moves beside the chat with what is half written, and back", async () => {
    const { asked } = await mount();
    await askOnTheSide("Which?");
    await newest(asked).answer("vat.ts");
    fireEvent.change(field(), { target: { value: "And w" } });
    await click("Beside the chat");
    expect(card()).toBeNull();
    expect(pane()?.textContent).toContain("vat.ts");
    expect(field().value).toBe("And w");
    expect(document.activeElement).toBe(field());
    await click("Over the message box");
    expect(pane()).toBeNull();
    expect(field().value).toBe("And w");
    await click("Beside the chat");
    await press(field(), "Escape");
    expect(pane()).toBeNull();
    expect(document.activeElement).toBe(box());
  });

  it("makes way beside the chat for a surface that waits for you, and comes back with its tab", async () => {
    const { hub, asked } = await mount();
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    await askOnTheSide("Which?");
    await newest(asked).answer("vat.ts");
    await click("Beside the chat");
    act(() => (document.activeElement as HTMLElement).blur());
    open(hub, "notes", false);
    // One that waits for nothing leaves it where it is.
    expect(pane()).not.toBeNull();
    open(hub, "ask", true);
    expect(pane()).toBeNull();
    const tab = screen.getByRole("tab", { name: "On the side" });
    await act(async () => void fireEvent.click(tab));
    expect(pane()).not.toBeNull();
    // The next one from here is the one it stood before.
    await act(async () => dispatchSurfaceCommand({ kind: "next-surface" }, "s1"));
    expect(pane()).toBeNull();
    expect(screen.getByRole("tab", { name: "ask" }).getAttribute("aria-selected")).toBe("true");
  });

  it("stays in front of an app that Claude starts to use, which has its tab before this one", async () => {
    let turnTo: (shown: OtherAppShown | null) => void = nothing;
    const { asked } = await mount(undefined, (fn) => {
      turnTo = fn;
      return nothing;
    });
    await askOnTheSide("Which?");
    await newest(asked).answer("vat.ts");
    await click("Beside the chat");
    const app = { id: "com.apple.calculator", name: "Calculator" };
    await act(async () => turnTo({ app, picture: null, act: "clicks %", at: null, using: true }));
    expect(pane()).not.toBeNull();
    const picked = () => screen.getAllByRole("tab").map((t) => [t.textContent, t.getAttribute("aria-selected")]);
    expect(picked()).toEqual([
      ["Calculator", "false"],
      ["On the side", "true"],
    ]);
    await act(async () => void fireEvent.click(screen.getByRole("tab", { name: "Calculator" })));
    expect(pane()).toBeNull();
    expect(await screen.findByRole("region", { name: "Calculator" })).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("tab", { name: "On the side" })));
    await press(field(), "Escape");
    expect(screen.getByRole("region", { name: "Calculator" })).toBeTruthy();
  });

  it("isn't offered where the stage is another view's", async () => {
    await mount(() => "The overview");
    expect(screen.queryByRole("button", { name: /^Ask on the side/ })).toBeNull();
  });
});
