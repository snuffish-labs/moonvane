// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mountSessionView } from "../../../src/web/session-view";
import "../setup-ui-sdk";
import { testChat, testSession, testStarting } from "../session";

afterEach(cleanup);

const QUESTION = "Stop here and continue in the terminal?";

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
});
