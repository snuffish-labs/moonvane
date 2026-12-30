// @vitest-environment jsdom
// Asking Claude about code in a session's Review (AQ3 to AQ5), on a session's real client and hub.

import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionReview } from "../../../src/renderer/ask/SessionReview.js";
import { SessionClient, type SessionSocket } from "../../../src/renderer/session/session-client.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { clickInLine, codeLine, commentOnLine, cursorLine, selectLines } from "../../helpers/code-lines.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";
import { running } from "../../helpers/running-session.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";
import { writeIn } from "../../helpers/write-in.js";

beforeAll(keepFocus);
beforeEach(() => {
  vi.stubGlobal("matchMedia", windowOf(false));
  // Range has no layout in jsdom: what is selected is where the pane is.
  Range.prototype.getClientRects = () => [new DOMRect(0, 0, 1, 0)] as unknown as DOMRectList;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const CODE = ["export function orderVat(lines) {", "  const vat = sum(lines);", "  return vat;", "}"];
/** `src/vat.ts`, new in the session, with `above` standing over its code. */
const vat = (above: string[] = [], code = CODE): FileDiff => {
  const text = [...above, ...code];
  return {
    path: "src/vat.ts",
    status: "modified",
    binary: false,
    added: text.length,
    removed: 1,
    blob: `b${text.join("|")}`,
    hunks: [
      {
        oldStart: 1,
        oldLines: 1,
        newStart: 1,
        newLines: text.length,
        section: "",
        lines: [
          { kind: "del", old: 1, text: "export const vat = 0;" },
          ...text.map((t, i) => ({ kind: "add" as const, new: i + 1, text: t })),
        ],
      },
    ],
  };
};
const JUST_ASKING = "If this is a question, just answer it. Change something only if I ask for a change here.\n\n";
const about = (which: string, ...code: string[]) =>
  `About \`src/vat.ts\`, ${which}:\n\n\`\`\`\n${code.join("\n")}\n\`\`\`\n\n${JUST_ASKING}`;
const LINES = about("lines 2–3, which read", "  const vat = sum(lines);", "  return vat;");

type Props = ComponentProps<typeof SessionReview>;

/** Opens Review on `files`, which another read may answer otherwise: `edit` changes them, as Claude does. */
async function open(session: Pick<ReturnType<typeof running>, "claude">, over: Partial<Props> = {}) {
  let files = [vat()];
  const onChat = vi.fn();
  const send = vi.fn();
  const props: Props = {
    claude: session.claude,
    stopped: false,
    sessionId: "s",
    link: "link",
    diff: async () => files,
    newer: async () => 0,
    reviewed: async () => undefined,
    send,
    lines: async () => files[0]?.hunks.flatMap((h) => h.lines.flatMap((l) => (l.new ? [l.text] : []))) ?? [],
    revert: () => Promise.reject(new Error("No revert")),
    open: () => Promise.reject(new Error("No editor")),
    onChat,
    ...over,
  };
  const view = render(<SessionReview {...props} />);
  await screen.findByRole("article", { name: "src/vat.ts" });
  const again = (next: Partial<Props>) => view.rerender(<SessionReview {...props} {...next} />);
  return {
    onChat,
    send,
    again,
    /** Claude changes the files, and the view reads them again, as when it is shown again. */
    edit: (...now: FileDiff[]) => {
      files = now;
      again({ shown: false });
      again({ shown: true });
    },
  };
}

const at = () => document.activeElement ?? document.body;
const press = (key: string, over = {}) => act(() => void fireEvent.keyDown(at(), { key, ...over }));
const cmdL = () => press("l", { ctrlKey: true });
const under = (lines = "lines 2–3") => screen.getByRole("region", { name: `Ask Claude about ${lines}` });
const noBox = () => expect(screen.queryByRole("region", { name: /^Ask Claude about/ })).toBeNull();
const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: /^Ask about/ });
const ask = (question: string) => {
  writeIn(box(), question);
  press("Enter");
};
const chipOf = (name: RegExp) => screen.getByRole("button", { name }).querySelector(".kd-kbd")?.textContent;
const drafts = () => screen.queryAllByText(/^You · draft/).map((el) => el.closest("article")?.textContent);
/** The number of the line the box stands under. */
const lineOver = () =>
  document.querySelector(".kd-ask-under")?.closest(".kd-review-span")?.previousElementSibling?.getAttribute("data-at");
const comment = (line: number, words: string) => {
  commentOnLine(line);
  const field = screen.getByRole("textbox", { name: /^Comment on/ });
  writeIn(field, words);
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });
};

describe("⌘L in a session's Review", () => {
  it("asks about the lines selected, in a box under the last, with their code", async () => {
    const session = running();
    const { onChat } = await open(session);
    selectLines(2, 3);
    cmdL();
    expect(lineOver()).toBe("3");
    expect(document.activeElement).toBe(box());
    expect(codeLine(2)?.hasAttribute("data-range")).toBe(true);
    expect(within(under()).getByText("a turn in this session's chat")).toBeTruthy();
    ask("Why not round it?");
    expect(session.agent.send.mock.calls.map(([text]) => text)).toEqual([`${LINES}Why not round it?`]);
    session.starts();
    expect(within(under()).getByText("Claude is reading the code.")).toBeTruthy();
    session.writes("The lines are whole.");
    session.ends();
    expect(within(under()).getByText("Why not round it?")).toBeTruthy();
    expect(within(under()).getByText("The lines are whole.")).toBeTruthy();
    expect(onChat).not.toHaveBeenCalled();
    cmdL();
    ask("Since when?");
    expect(session.agent.send.mock.calls.at(-1)?.[0]).toBe(`${LINES}Since when?`);
    press("Escape");
    noBox();
    expect(cursorLine()).toBe("src/vat.ts 3");
  });

  it("sends the question on ⌘↵ too, and never the review from the question's box", async () => {
    const session = running();
    const { send } = await open(session);
    comment(1, "Say what it adds up.");
    selectLines(2, 3);
    cmdL();
    writeIn(box(), "Why not round it?");
    press("Enter", { metaKey: true, shiftKey: true });
    expect(session.agent.send).not.toHaveBeenCalled();
    press("Enter", { metaKey: true });
    expect(session.agent.send.mock.calls.map(([text]) => text)).toEqual([`${LINES}Why not round it?`]);
    expect(send).not.toHaveBeenCalled();
    expect(drafts()).toHaveLength(1);
  });

  it("keeps a question that is too long with its code, and says why it wasn't sent", async () => {
    const session = running();
    const { edit } = await open(session);
    const long = "x".repeat(20_000);
    edit(vat([], [long, ...CODE]));
    await waitFor(() => expect(codeLine(5)).toBeTruthy());
    selectLines(1, 2);
    cmdL();
    ask("What is this?");
    expect(session.agent.send).not.toHaveBeenCalled();
    expect(box().value).toBe("What is this?");
    expect(screen.getByRole("alert").textContent).toContain("longer than the 20000 characters");
  });

  it("asks about the cursor's line with nothing selected, and about a removed one", async () => {
    const session = running();
    await open(session);
    clickInLine(3);
    cmdL();
    expect(box().placeholder).toBe("Ask about this line…");
    ask("Why?");
    expect(session.agent.send.mock.calls[0]?.[0]).toBe(`${about("line 3, which reads", "  return vat;")}Why?`);
    session.starts();
    session.ends();
    press("Escape");
    clickInLine(1, { removed: true });
    cmdL();
    expect(under("removed line 1")).toBeTruthy();
    ask("Who used it?");
    expect(session.agent.send.mock.calls[1]?.[0]).toBe(
      `${about("removed line 1, which reads", "export const vat = 0;")}Who used it?`,
    );
  });

  it.each(NEW_KEYS)("asks and asks more with its key changed to %s, which every chip shows", async (key) => {
    bindKeys({ "session.message": key });
    const press = (key: string) => act(() => pressKey(key, at(), { mac: false }));
    const chip = keyText(key, false);
    const session = running();
    const { onChat } = await open(session);
    selectLines(2, 3);
    fireEvent.mouseUp(document);
    await waitFor(() => expect(screen.getByRole("contentinfo").textContent).toContain(`${chip}ask Claude`));
    expect(chipOf(/^Ask/)).toBe(chip);
    press("Mod+L");
    noBox();
    press(key);
    ask("Why not round it?");
    session.starts();
    session.writes("The lines are whole.");
    session.ends();
    expect(chipOf(/^Ask more/)).toBe(chip);
    press("Mod+L");
    expect(within(under()).queryByRole("textbox")).toBeNull();
    press(key);
    expect(document.activeElement).toBe(box());
    expect(onChat).not.toHaveBeenCalled();
  });

  it("goes to the chat from outside the code and from an empty question, not from one with words", async () => {
    const { onChat } = await open(running());
    screen.getByRole("button", { name: "Whole session" }).focus();
    cmdL();
    expect(onChat).toHaveBeenCalledOnce();
    noBox();
    clickInLine(2);
    cmdL();
    cmdL();
    expect(onChat).toHaveBeenCalledTimes(2);
    writeIn(box(), "Why");
    cmdL();
    expect(onChat).toHaveBeenCalledTimes(2);
    expect(box().value).toBe("Why");
  });

  it("waits for the turn Claude is in, unless it is sent now", async () => {
    const session = running();
    await open(session);
    act(() => session.claude.sendChat("Go on"));
    session.starts();
    clickInLine(3);
    cmdL();
    ask("Why?");
    const shown = within(under("line 3"));
    expect(shown.getByText("Goes in when Claude finishes")).toBeTruthy();
    expect(shown.queryByRole("button", { name: /^Ask more/ })).toBeNull();
    expect(session.agent.steer).not.toHaveBeenCalled();
    act(() => fireEvent.click(shown.getByRole("button", { name: "Send now" })));
    expect(session.agent.steer.mock.calls[0]?.[0]).toContain("Why?");
  });

  it("says what Claude does while the question waits: a card for you, or a command from before it", async () => {
    const session = running();
    await open(session);
    act(() => session.claude.sendChat("Go on"));
    session.starts();
    session.say(
      { type: "TOOL_CALL_START", toolCallId: "c", toolCallName: "Bash", parentMessageId: "a0" },
      { type: "TOOL_CALL_ARGS", toolCallId: "c", delta: '{"command":"npm test"}' },
      { type: "TOOL_CALL_END", toolCallId: "c" },
    );
    clickInLine(3);
    cmdL();
    ask("Why?");
    const shown = within(under("line 3"));
    expect(shown.queryByText(/^Claude waits for your answer/)).toBeNull();
    session.card("approval");
    expect(shown.getByText("Claude waits for your answer in the session.")).toBeTruthy();
    act(() => fireEvent.click(shown.getByRole("button", { name: "Send now" })));
    expect(shown.getByText("Claude is working on the code.")).toBeTruthy();
  });

  it("waits for Claude Code to be ready, with nobody to send it to before", async () => {
    await open({ claude: new SessionClient(() => ({}) as SessionSocket) });
    clickInLine(3);
    cmdL();
    ask("Why?");
    const shown = within(under("line 3"));
    expect(shown.getByText("Goes in when Claude Code is ready")).toBeTruthy();
    expect(shown.getByRole<HTMLButtonElement>("button", { name: "Send now" }).disabled).toBe(true);
  });

  it("says why nothing can be asked while the session isn't running", async () => {
    await open(running(), { stopped: true });
    clickInLine(3);
    cmdL();
    expect(within(under("line 3")).getByText("Claude isn't running, so nothing can be asked.")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: /^Ask about/ })).toBeNull();
  });
});

describe("asking with the mouse", () => {
  const rightClick = (line: number) =>
    fireEvent.contextMenu(codeLine(line)?.querySelector(".kd-diff-code") as Element, { button: 2 });

  it("offers Ask beside Comment at a selection, and asks about its lines whole", async () => {
    await open(running());
    const button = () => screen.queryByRole("button", { name: /^Ask ?Ctrl.?L$/ });
    expect(button()).toBeNull();
    selectLines(2, 3);
    fireEvent.mouseUp(document);
    expect(button()?.previousElementSibling?.textContent).toBe("CommentC");
    fireEvent.click(button() as HTMLElement);
    expect(under()).toBeTruthy();
    expect(document.activeElement).toBe(box());
    expect(button()).toBeNull();
  });

  it("asks about a line from its menu, under Comment on this line", async () => {
    await open(running());
    rightClick(4);
    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
      "Comment on this line",
      "Ask Claude about this lineCtrlL",
      "Open in editor at this line",
      "Copy line",
      "Revert this change…",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: /^Ask Claude about this line/ }));
    expect(under("line 4")).toBeTruthy();
  });
});

/** Asks about lines 2 and 3 and is answered. */
async function answered(over: Partial<Props> = {}) {
  const session = running();
  const view = await open(session, over);
  comment(4, "Why a brace?");
  selectLines(2, 3);
  cmdL();
  ask("Why not round it?");
  session.starts();
  session.writes("The lines are whole.");
  session.ends();
  return { ...session, ...view };
}

describe("what was said of lines in a session's Review", () => {
  it("leaves the draft comments and the viewed files alone", async () => {
    const { send } = await answered();
    const before = drafts();
    expect(before).toHaveLength(1);
    press("Escape");
    expect(drafts()).toEqual(before);
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryAllByRole<HTMLInputElement>("checkbox", { checked: true })).toEqual([]);
  });

  it("becomes a draft comment with C, beside the others", async () => {
    const { send } = await answered();
    press("c");
    noBox();
    expect(drafts()).toHaveLength(2);
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Request changes/ }));
    expect(send.mock.calls[0]?.[0]).toContain("`src/vat.ts:2–3`, on the code below: The lines are whole.");
    expect(send.mock.calls[0]?.[0]).toContain("Why a brace?");
  });

  it("stays with its code when Claude has edited the file above it", async () => {
    const { edit, agent } = await answered();
    edit(vat(["// VAT", "// in öre"]));
    await waitFor(() => expect(lineOver()).toBe("5"));
    expect(within(under("lines 4–5")).getByText("The lines are whole.")).toBeTruthy();
    expect(document.activeElement).toBe(under("lines 4–5"));
    cmdL();
    ask("Still so?");
    expect(agent.send.mock.calls.at(-1)?.[0]).toContain("lines 4–5");
    expect(within(under("lines 4–5")).getByText("Why not round it?")).toBeTruthy();
  });

  it("has the focus once you press Show the newest, so its keys work", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const session = running();
    let files = [vat()];
    await open(session, { diff: async () => files, newer: async () => 1, lines: async () => ["// VAT", ...CODE] });

    selectLines(2, 3);
    cmdL();
    ask("Why?");
    session.starts();
    session.writes("The lines are whole.");
    session.ends();
    files = [vat(["// VAT"])];
    act(() => void vi.advanceTimersByTime(6_000));
    fireEvent.click(await screen.findByRole("button", { name: /^Show the newest/ }));
    await waitFor(() => expect(lineOver()).toBe("4"));
    expect(document.activeElement).toBe(under("lines 3–4"));
    press("c");
    expect(drafts()).toEqual([expect.stringContaining("The lines are whole.")]);
    vi.useRealTimers();
  });

  it("stays when Claude has changed its lines, says so, and asks about them as they are now", async () => {
    const { edit, agent } = await answered();
    expect(screen.queryByText("These lines have changed since")).toBeNull();
    edit(vat(["// VAT"], [CODE[0] ?? "", "  const vat = round(sum(lines));", "  return vat;", "}"]));
    await screen.findByText("These lines have changed since");
    expect(lineOver()).toBe("4");
    expect(within(under("lines 3–4")).getByText("The lines are whole.")).toBeTruthy();
    expect(document.activeElement).toBe(under("lines 3–4"));
    cmdL();
    ask("And now?");
    expect(agent.send.mock.calls.at(-1)?.[0]).toContain("  const vat = round(sum(lines));");
    expect(within(under("lines 3–4")).getByText("Why not round it?")).toBeTruthy();
    expect(within(under("lines 3–4")).getByText("And now?")).toBeTruthy();
    edit(vat([], ["export const orderVat = sum;"]));
    await waitFor(() => expect(lineOver()).toBe("1"));
    expect(within(under("line 1")).getByText("The lines are whole.")).toBeTruthy();
    expect(within(under("line 1")).getByText("And now?")).toBeTruthy();
    press("Escape");
    noBox();
  });

  it("comes back on the same lines after a restart, and isn't shown on the same code elsewhere", async () => {
    const { kept } = await answered();
    cleanup();
    const { edit } = await open(running(kept()));
    selectLines(2, 3);
    cmdL();
    expect(within(under()).getByText("The lines are whole.")).toBeTruthy();
    press("Escape");
    edit(vat([], [...CODE, ...CODE]));
    await waitFor(() => expect(codeLine(8)).toBeTruthy());
    selectLines(6, 7);
    cmdL();
    expect(within(under("lines 6–7")).queryByText("The lines are whole.")).toBeNull();
  });

  it("opens from the place in the chat, in a wider scope when this one hasn't the lines", async () => {
    const { kept } = await answered();
    cleanup();
    const scopes: unknown[] = [];
    const diff: Props["diff"] = async (_, scope) => {
      scopes.push(scope);
      return scope === "session" ? [vat(["// VAT"])] : [{ ...vat(), path: "src/other.ts" }];
    };
    const session = running(kept());
    const asked = { asked: { path: "src/vat.ts", line: 2, end: 3, removed: false }, code: CODE.slice(1, 3).join("\n") };
    const onAskShown = vi.fn();
    render(
      <SessionReview
        claude={session.claude}
        stopped={false}
        sessionId="s"
        link="link"
        {...{ diff, ask: asked, onAskShown, onChat: vi.fn(), send: vi.fn() }}
        newer={async () => 0}
        reviewed={async () => undefined}
        lines={async () => []}
        revert={async () => undefined}
        open={async () => undefined}
      />,
    );
    await waitFor(() => expect(within(under("lines 3–4")).getByText("The lines are whole.")).toBeTruthy());
    expect(onAskShown).toHaveBeenCalled();
    expect(scopes.at(-1)).toBe("session");
    expect(document.activeElement).toBe(under("lines 3–4"));
  });

  it("says when the lines the chat asks for are in no scope", async () => {
    const { again } = await open(running());
    again({ ask: { asked: { path: "src/gone.ts", line: 7, removed: false }, code: "x" } });
    await screen.findByText("The lines you asked about, src/gone.ts:7, aren't in these changes any more.");
    noBox();
  });

  /** The question about lines 2 and 3, as the chat's place asks for it. */
  const PLACE = { asked: { path: "src/vat.ts", line: 2, end: 3, removed: false }, code: CODE.slice(1, 3).join("\n") };
  const picked = () =>
    screen.getAllByRole("button", { pressed: true }).find((b) => b.closest(".kd-review-scopes"))?.textContent;
  const GONE = "The lines you asked about, src/vat.ts:2–3, aren't in these changes any more.";

  it("says so when their file is still there without them, and goes back to the scope it was in", async () => {
    const { edit, again } = await open(running());
    edit(vat([], ["export const orderVat = sum;"]));
    again({ ask: PLACE });
    await screen.findByText(GONE);
    noBox();
    await waitFor(() => expect(picked()).toBe("Since my review"));
  });

  it("finds them between the hunks, in the file as it is now", async () => {
    const [hunk] = vat(["// VAT"], []).hunks;
    const file = { ...vat(), hunks: hunk ? [hunk] : [] };
    const { again } = await open(running(), { diff: async () => [file], lines: async () => ["// VAT", ...CODE] });
    again({ ask: PLACE });
    await waitFor(() => expect(lineOver()).toBe("4"));
  });

  it("looks on past a scope that can't be read, also the one it showed", async () => {
    const diff: Props["diff"] = async (_, scope) => {
      if (scope === "branch") throw new Error("No main branch here");
      return [scope === "session" ? vat() : vat([], ["// Nothing"])];
    };
    const { again } = await open(running(), { diff });
    fireEvent.click(screen.getByRole("button", { name: "Branch vs main" }));
    await screen.findByText("No main branch here");
    again({ ask: PLACE });
    await waitFor(() => expect(lineOver()).toBe("3"));
    expect(picked()).toBe("Whole session");
    again({ ask: { ...PLACE, code: "gone" } });
    await screen.findByText(GONE);
    await waitFor(() => expect(screen.queryByText("No main branch here")).toBeNull());
    await waitFor(() => expect(picked()).toBe("Whole session"));
  });

  it("stops looking for them once you pick another scope", async () => {
    const scopes: unknown[] = [];
    const { again } = await open(running(), {
      diff: async (_, scope) => {
        scopes.push(scope);
        return [vat([], ["// Nothing"])];
      },
    });
    again({ ask: PLACE });
    fireEvent.click(screen.getByRole("button", { name: "Not committed" }));
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(picked()).toBe("Not committed");
    expect(scopes.at(-1)).toBe("uncommitted");
  });
});
