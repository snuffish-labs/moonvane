// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FeedbackReport, FeedbackSent } from "../src/feedback.js";
import { FeedbackView } from "../src/renderer/feedback/FeedbackView.js";
import { boxOf, extend } from "../src/renderer/feedback/marking.js";
import "./setup-ui-sdk.js";

afterEach(cleanup);

const SHOT = "data:image/png;base64,c2hvdA==";
const MARKED = "data:image/png;base64,bWFya2Vk";

const SENT: FeedbackSent = {
  folder: "~/feedback/2026-12-16-14-26-01",
  issue: { number: 7, url: "https://github.com/snuffish/kladler/issues/7" },
};

function open(send = vi.fn(async (_r: FeedbackReport): Promise<FeedbackSent> => SENT)) {
  const onSent = vi.fn();
  const onClose = vi.fn();
  render(
    <FeedbackView
      mac
      shot={SHOT}
      view="Review · Fix sheet height"
      folder="~/feedback"
      repo="snuffish/kladler"
      draw={() => MARKED}
      send={send}
      onSent={onSent}
      onClose={onClose}
    />,
  );
  // jsdom lays nothing out: the screenshot is 2880 px wide, shown at 1440 from the page's top left.
  const img = screen.getByRole("img", { name: /the window/i }) as HTMLImageElement;
  Object.defineProperty(img, "naturalWidth", { value: 2880 });
  Object.defineProperty(img, "naturalHeight", { value: 1800 });
  img.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 900);
  return { send, onSent, onClose, shot: img.parentElement as HTMLElement };
}

const summary = () => screen.getByRole("textbox", { name: "What happened?" });
const sendButton = () => screen.getByRole("button", { name: /Send feedback/ });

describe("the feedback view", () => {
  it("stays open on Escape, so a stray press keeps the marks; Cancel closes it", () => {
    const { onClose } = open();
    fireEvent.keyDown(summary(), { key: "Escape" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("sends only once it says what happened, with the view, the marked screenshot and what to add", async () => {
    const { send, onSent } = open();
    expect(sendButton()).toHaveProperty("disabled", true);
    fireEvent.change(summary(), { target: { value: "The count is off by one" } });
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    await waitFor(() => expect(onSent).toHaveBeenCalledWith(SENT));
    expect(send).toHaveBeenCalledWith({
      summary: "The count is off by one",
      view: "Review · Fix sheet height",
      marks: [],
      marked: MARKED,
      original: null,
      version: true,
      logs: true,
    });
  });

  it("sends with only a mark's note, and not with a mark that has none", async () => {
    const { shot, send } = open();
    fireEvent.pointerDown(shot, { button: 0, clientX: 100, clientY: 50 });
    const note = screen.getByRole("textbox", { name: "Note for Pin 1" });
    fireEvent.keyDown(note, { key: "Enter" });
    expect(sendButton()).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Pin 1" }));
    const reopened = screen.getByRole("textbox", { name: "Note for Pin 1" });
    fireEvent.change(reopened, { target: { value: "Should say the title" } });
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0]?.[0]).toMatchObject({ summary: "", marks: [{ note: "Should say the title" }] });
  });

  it("pins a note where you click, in the screenshot's own pixels, numbered in the list", () => {
    const { shot } = open();
    fireEvent.pointerDown(shot, { button: 0, clientX: 100, clientY: 50 });
    const note = screen.getByRole("textbox", { name: "Note for Pin 1" });
    fireEvent.change(note, { target: { value: "Should say the title" } });
    fireEvent.keyDown(note, { key: "Enter" });
    expect(screen.queryByRole("textbox", { name: "Note for Pin 1" })).toBeNull();
    const list = screen.getByRole("region", { name: "On the screenshot" });
    expect(list.textContent).toContain("On the screenshot · 1");
    expect(list.textContent).toContain("PinShould say the title");
  });

  it("drops a mark whose note is left empty, and Remove takes one out", () => {
    const { shot } = open();
    fireEvent.pointerDown(shot, { button: 0, clientX: 100, clientY: 50 });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Note for Pin 1" }), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Pin 1" })).toBeNull();
    fireEvent.pointerDown(shot, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.queryByRole("button", { name: "Pin 1" })).toBeNull();
  });

  it("draws a box with B and a drag, and sends it with its note", async () => {
    const { shot, send } = open();
    fireEvent.keyDown(window, { key: "b" });
    expect(screen.getByRole("radio", { name: /Box/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.pointerDown(shot, { button: 0, clientX: 100, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(shot, { clientX: 200, clientY: 90, pointerId: 1 });
    fireEvent.pointerUp(shot, { clientX: 200, clientY: 90, pointerId: 1 });
    fireEvent.change(screen.getByRole("textbox", { name: "Note for Box 1" }), { target: { value: "Count" } });
    fireEvent.change(summary(), { target: { value: "Off by one" } });
    fireEvent.click(sendButton());
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0]?.[0].marks).toEqual([{ kind: "box", x: 200, y: 100, w: 200, h: 80, note: "Count" }]);
  });

  it("draws a pen stroke with P and an arrow with A, in the screenshot's pixels, and ignores a click-sized arrow", async () => {
    const { shot, send } = open();
    const drag = (points: [number, number][]) => {
      const [first, ...rest] = points;
      fireEvent.pointerDown(shot, { button: 0, clientX: first?.[0], clientY: first?.[1], pointerId: 1 });
      for (const [x, y] of rest) fireEvent.pointerMove(shot, { clientX: x, clientY: y, pointerId: 1 });
      const last = points.at(-1);
      fireEvent.pointerUp(shot, { clientX: last?.[0], clientY: last?.[1], pointerId: 1 });
    };
    fireEvent.keyDown(window, { key: "p" });
    drag([
      [10, 10],
      [11, 10],
      [20, 10],
      [30, 15],
    ]);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Note for Pen 1" }), { key: "Enter" });
    fireEvent.keyDown(window, { key: "a" });
    drag([
      [100, 50],
      [102, 51],
    ]);
    expect(screen.queryByRole("button", { name: "Arrow 2" })).toBeNull();
    drag([
      [100, 50],
      [150, 50],
    ]);
    fireEvent.change(screen.getByRole("textbox", { name: "Note for Arrow 2" }), { target: { value: "This one" } });
    fireEvent.change(summary(), { target: { value: "Off by one" } });
    fireEvent.click(sendButton());
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0]?.[0].marks).toEqual([
      {
        kind: "pen",
        points: [
          [20, 20],
          [40, 20],
          [60, 30],
        ],
        note: "",
      },
      { kind: "arrow", from: [200, 100], to: [300, 100], note: "This one" },
    ]);
  });

  it("takes back the last mark with ⌘Z, but not while you type", () => {
    const { shot } = open();
    fireEvent.pointerDown(shot, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerDown(shot, { button: 0, clientX: 50, clientY: 50 });
    fireEvent.keyDown(summary(), { key: "z", metaKey: true });
    expect(screen.getByRole("button", { name: "Pin 2" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "z", metaKey: true });
    expect(screen.queryByRole("button", { name: "Pin 2" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    expect(screen.queryByRole("button", { name: "Pin 1" })).toBeNull();
    expect(screen.getByRole("button", { name: /Undo/ })).toHaveProperty("disabled", true);
  });

  it("doesn't switch tools on a letter typed into a note or the summary", () => {
    open();
    fireEvent.keyDown(summary(), { key: "b" });
    expect(screen.getByRole("radio", { name: /Pin/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("leaves out what you untick, and adds the unmarked screenshot when you tick it", async () => {
    const { send } = open();
    fireEvent.click(screen.getByRole("checkbox", { name: /Sessions and recent logs/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /The view/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /without marks/ }));
    fireEvent.change(summary(), { target: { value: "Off by one" } });
    fireEvent.click(sendButton());
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0]?.[0]).toMatchObject({ view: null, logs: false, version: true, original: SHOT });
  });

  it("says why when saving fails, and keeps what you wrote", async () => {
    open(vi.fn(async () => Promise.reject(new Error("disk full"))));
    fireEvent.change(summary(), { target: { value: "Off by one" } });
    fireEvent.click(sendButton());
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't save the feedback: disk full");
    expect(summary()).toHaveProperty("value", "Off by one");
    expect(sendButton()).toHaveProperty("disabled", false);
  });
});

describe("extend", () => {
  it("keeps a point only once the pen has moved", () => {
    expect(extend([[0, 0]], [1, 1])).toEqual([[0, 0]]);
    expect(extend([[0, 0]], [3, 0])).toEqual([
      [0, 0],
      [3, 0],
    ]);
  });
});

describe("boxOf", () => {
  it("takes corners in any order and ignores a click-sized drag", () => {
    expect(boxOf([50, 40], [10, 20])).toEqual({ kind: "box", x: 10, y: 20, w: 40, h: 20, note: "" });
    expect(boxOf([10, 10], [14, 15])).toBeNull();
  });
});
