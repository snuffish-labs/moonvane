// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatColumn, type ChatColumnProps } from "../../../src/renderer/chat/ChatColumn.js";
import { NOTES } from "../../../src/shared/copied.js";
import { withHighlights } from "../../helpers/highlights.js";
import "../../helpers/setup-ui-sdk.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";

beforeEach(() => {
  withHighlights();
  // jsdom lays nothing out: every range is a line at the log's top.
  Range.prototype.getClientRects = () => [new DOMRect(0, 0, 50, 10)] as unknown as DOMRectList;
});
afterEach(cleanup);

const said = (id: string, role: "user" | "assistant", content: string) => ({
  id,
  role,
  parts: [{ type: "text" as const, content }],
});
const ANSWER = said("a1", "assistant", "The lines add up.\n\nStripe amounts are untouched.");

function Chat({ on, ...props }: Partial<ChatColumnProps> & { on: Record<string, ReturnType<typeof vi.fn>> }) {
  const [draft, setDraft] = useState("");
  return (
    <ChatColumn
      {...({
        messages: [said("u1", "user", "Round once."), ANSWER],
        busy: false,
        working: false,
        errors: [],
        queued: [],
        live: true,
        loaded: true,
        visible: true,
        stopped: false,
        rewind: undefined,
        commands: [],
        history: [],
        attachments: [],
        focusSignal: 0,
        cards: [],
        subagents: { list: [], stop: undefined, note: vi.fn(), noteSent: null, overlay: (c: unknown) => c },
        empty: { cwd: "/r", read: vi.fn(), onReview: vi.fn(), onContinue: vi.fn() },
        handoff: undefined,
        onItsOwn: false,
        watchPhases: () => () => {},
        watchWaits: () => () => {},
        follow: { watch: () => () => {}, link: vi.fn(), move: vi.fn(), answer: vi.fn() },
        ...on,
      } as unknown as ChatColumnProps)}
      draft={draft}
      setDraft={setDraft}
      {...props}
    />
  );
}

function chat(props: Partial<ChatColumnProps> = {}) {
  const on = { send: vi.fn(), sendBeside: vi.fn(), stop: vi.fn() };
  const { rerender } = render(<Chat on={on} {...props} />);
  return { ...on, again: (next: Partial<ChatColumnProps>) => rerender(<Chat on={on} {...next} />) };
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message Claude" });
const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your note" });
const noteButton = () => screen.queryByRole("button", { name: /^Note ?Q$/ });
const attached = () => screen.queryAllByRole("listitem").filter((li) => li.classList.contains("kd-note"));

function select(text: string) {
  const el = screen.getAllByText(text).find((found) => found.closest("[data-turn]"));
  if (!el) throw new Error(`${text} isn't in the chat`);
  fireEvent.mouseDown(el);
  document.getSelection()?.selectAllChildren(el);
  fireEvent(document, new Event("selectionchange"));
  expect(noteButton()).toBeNull();
  fireEvent.mouseUp(el);
}
function write(on: string, text: string) {
  select(on);
  fireEvent.keyDown(document.body, { key: "q" });
  fireEvent.change(field(), { target: { value: text } });
}
function add(on: string, text: string) {
  write(on, text);
  fireEvent.keyDown(field(), { key: "Enter" });
}
const STRIPE = "Stripe amounts are untouched.";
const LINES = "The lines add up.";

describe("a note on what you select in the chat", () => {
  it.each(NEW_KEYS)("is written on its changed key alone, %s, which the button shows", (key) => {
    bindKeys({ "session.note": key });
    chat();
    select(STRIPE);
    expect(screen.getByRole("button", { name: /^Note/ }).textContent).toBe(`Note${keyText(key, false)}`);
    pressKey("Q", document.body, { mac: false });
    expect(screen.queryByRole("textbox", { name: "Your note" })).toBeNull();
    pressKey(key, document.body, { mac: false });
    expect(document.activeElement).toBe(field());
  });

  it("is attached to the message, which you go on writing, and goes with it", () => {
    const { send } = chat();
    add(STRIPE, "Good.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(box());
    expect(attached().map((li) => li.textContent)).toEqual([`1${STRIPE}Good.×`]);
    add(LINES, "Test it.");
    fireEvent.change(box(), { target: { value: "Two things." } });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(send).toHaveBeenCalledWith(`Two things.\n\n${NOTES}\n\n> ${STRIPE}\n\nGood.\n\n> ${LINES}\n\nTest it.`);
    expect(attached()).toEqual([]);
  });

  it("can go without a word in the message box", () => {
    const { send } = chat();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Send/ }).disabled).toBe(true);
    add(STRIPE, "Good.");
    fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
    expect(send).toHaveBeenCalledWith(`${NOTES}\n\n> ${STRIPE}\n\nGood.`);
  });

  it("goes alone with Send now, and leaves the message box and the other notes as they are", () => {
    const { send, sendBeside } = chat();
    add(LINES, "Later.");
    fireEvent.change(box(), { target: { value: "Half a thought" } });
    write(STRIPE, "Why?");
    fireEvent.keyDown(field(), { key: "Enter", ctrlKey: true });
    expect(sendBeside).toHaveBeenCalledWith(`${NOTES}\n\n> ${STRIPE}\n\nWhy?`);
    expect(send).not.toHaveBeenCalled();
    expect(box().value).toBe("Half a thought");
    expect(attached()).toHaveLength(1);
  });

  it("takes a new line with ⇧↵, and nothing is kept on Escape", () => {
    chat();
    write(STRIPE, "Why?");
    expect(fireEvent.keyDown(field(), { key: "Enter", shiftKey: true })).toBe(true);
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(attached()).toEqual([]);
  });

  it("isn't offered while you can't write to Claude, or for text in the message box", () => {
    const { again } = chat({ live: false });
    const line = screen.getByText(STRIPE);
    document.getSelection()?.selectAllChildren(line);
    fireEvent.mouseUp(line);
    expect(noteButton()).toBeNull();
    again({});
    document.getSelection()?.selectAllChildren(screen.getByText("/ commands"));
    fireEvent.mouseUp(document.body);
    expect(noteButton()).toBeNull();
  });

  it("shows again on its number, where you edit it in its place or remove it", () => {
    chat();
    add(STRIPE, "Good.");
    add(LINES, "Test it.");
    fireEvent.focus(screen.getByRole("button", { name: "Note 1" }));
    const shown = screen.getByRole("group", { name: "Note 1" });
    expect(shown.textContent).toContain("Good.");
    expect(attached().map((li) => li.dataset.lit)).toEqual(["true", undefined]);
    fireEvent.click(within(shown).getByRole("button", { name: "Edit" }));
    expect(field().value).toBe("Good.");
    fireEvent.change(field(), { target: { value: "Better." } });
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
    expect(attached().map((li) => li.textContent)).toEqual([`1${STRIPE}Better.×`, `2${LINES}Test it.×`]);
    fireEvent.focus(screen.getByRole("button", { name: "Note 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(attached().map((li) => li.textContent)).toEqual([`1${LINES}Test it.×`]);
  });

  it("lights its text up while you point at it in the message box, and goes with ×", () => {
    chat();
    add(STRIPE, "Good.");
    const held = () => [...(CSS.highlights.get("kd-noted-held") ?? [])].map(String);
    expect(held()).toEqual([]);
    const [card] = attached();
    if (!card) throw new Error("no note is attached");
    fireEvent.pointerEnter(card);
    expect(held()).toEqual([STRIPE]);
    fireEvent.click(screen.getByRole("button", { name: "Remove note 1" }));
    expect(attached()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Note 1" })).toBeNull();
    expect(held()).toEqual([]);
  });

  it("loses its mark while its turn is folded, and has it back once it opens", async () => {
    const { again } = chat();
    add(STRIPE, "Good.");
    const messages = [said("u1", "user", "Round once."), ANSWER, said("u2", "user", "Next.")];
    box().focus();
    again({ messages });
    const fold = await screen.findByRole("button", { name: /Round once/ });
    if (fold.getAttribute("aria-expanded") === "true") fireEvent.click(fold);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Note 1" })).toBeNull());
    expect(attached()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Round once/ }));
    await screen.findByRole("button", { name: "Note 1" });
  });

  it("comes back as a note with a message that is put back in the box", () => {
    const { send } = chat();
    const message = `Two things.\n\n${NOTES}\n\n> ${STRIPE}\n\nGood.`;
    fireEvent.change(box(), { target: { value: message } });
    expect(box().value).toBe("Two things.");
    expect(attached().map((li) => li.textContent)).toEqual([`1${STRIPE}Good.×`]);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(send).toHaveBeenCalledWith(message);
  });

  it("keeps the log where it is while you write it, and follows what comes again after", async () => {
    const { again } = chat({ working: true, busy: true });
    const follow = vi.spyOn(Element.prototype, "scrollIntoView");
    const more = [ANSWER, said("a2", "assistant", "More.")];
    write(STRIPE, "Go");
    follow.mockClear();
    again({ working: true, busy: true, messages: [said("u1", "user", "Round once."), ...more] });
    expect(follow).not.toHaveBeenCalled();
    fireEvent.keyDown(field(), { key: "Escape" });
    await vi.waitFor(() => expect(follow).toHaveBeenCalled());
    follow.mockRestore();
  });

  it("says a queued message by its words", () => {
    chat({ queued: [{ id: "q", text: `${NOTES}\n\n> ${STRIPE}\n\nWhy?` }] });
    expect(screen.getByRole("list", { name: "Queued messages" }).textContent).toContain("finishesWhy?");
  });

  it("is a message to Claude, though it starts with !", () => {
    chat();
    fireEvent.change(box(), { target: { value: "!ls" } });
    expect(screen.getByRole("button", { name: /^Run/ })).toBeTruthy();
    add(STRIPE, "Good.");
    expect(screen.getByRole("button", { name: /^Send/ })).toBeTruthy();
  });
});
