// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountSessionView } from "../../../src/web/session-view";
import "../setup-ui-sdk";
import { stubSocket, testChat, testSession, testStarting } from "../session";

afterEach(cleanup);

const QUESTION = "Stop here and continue in the terminal?";

const hello = {
  type: "hello",
  context: { cwd: "/r", forkOf: null, sessionId: null },
  auth: "subscription",
  threadId: "t",
  messages: [],
  cards: [],
  openScreens: [],
  busy: false,
  handover: null,
  stopped: false,
};

describe("Back to CLI from Klådler's session menu", () => {
  it("opens the confirmation once per ask, as ⇧⌘E does, and not again when the view is shown", async () => {
    const el = document.body.appendChild(document.createElement("div"));
    const view = mountSessionView(el, testSession(), testChat, testStarting);
    await act(async () => {});
    expect(screen.queryByText(QUESTION)).toBeNull();
    await act(async () => view.backToCli());
    expect(screen.getByText(QUESTION)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Stay/ })));
    expect(screen.queryByText(QUESTION)).toBeNull();
    // Showing the view again renders it again; only a new ask opens the confirmation.
    await act(async () => view.show(true));
    expect(screen.queryByText(QUESTION)).toBeNull();
    await act(async () => view.backToCli());
    expect(screen.getByText(QUESTION)).toBeTruthy();
    act(() => view.unmount());
    el.remove();
  });

  it("refuses, saying why, once the session has stopped, as ⇧⌘E is off then", async () => {
    let push: (m: unknown) => void = () => {};
    stubSocket(
      vi.fn(function (this: Record<string, unknown>) {
        this.readyState = 1;
        this.send = () => {};
        this.close = () => {};
        push = (m) => (this.onmessage as (e: { data: string }) => void)({ data: JSON.stringify(m) });
      }),
    );
    const el = document.body.appendChild(document.createElement("div"));
    const view = mountSessionView(el, testSession(), testChat, testStarting);
    await act(async () => push({ ...hello, stopped: true }));
    expect(() => view.backToCli()).toThrow("The session has stopped");
    await act(async () => {});
    expect(screen.queryByText(QUESTION)).toBeNull();
    act(() => view.unmount());
    el.remove();
  });
});
