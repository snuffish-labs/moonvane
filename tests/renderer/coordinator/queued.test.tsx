// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { EMPTY_USAGE } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { Queued } from "../../../src/renderer/coordinator/Queued.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import type { Limits } from "../../../src/shared/limits.js";

afterEach(cleanup);

/** Draws session `a` in the place its start would have; `now` changes it as main would. */
function show(first: Partial<SessionInfo>, limits: Limits | null = null) {
  let snapshot: readonly SessionSnapshot[] = [];
  let changed: () => void = () => undefined;
  const set = (more: Partial<SessionInfo>) => {
    snapshot = [
      {
        info: { id: "a", cwd: "/work/shop-web", state: "queued", startedAt: 0, startedBy: "co", ...more },
        ...{ connected: false, unreachable: false, ring: "idle", status: "Queued", since: 0, usage: EMPTY_USAGE },
        ...{
          approval: null,
          card: null,
          proposes: null,
          settings: null,
          projectSettings: null,
          mcp: { servers: null, said: null },
          starting: true,
          covered: true,
          reviewIn: null,
        },
      },
    ];
  };
  set(first);
  const views = {
    limits,
    getSnapshot: () => snapshot,
    subscribe: (fn: () => void) => {
      changed = fn;
      return () => undefined;
    },
  };
  const retry = vi.fn(async () => undefined);
  render(
    <Queued views={views} id="a" retry={retry}>
      <p>Starting the session</p>
    </Queued>,
  );
  const now = (more: Partial<SessionInfo>) =>
    act(() => {
      set(more);
      changed();
    });
  return { retry, now };
}

it("shows the brief as the coordinator's, that it is queued and what for, until it starts", () => {
  const { now } = show({ brief: "Fix build 1223.4 on main.\n\nYou own ci: change nothing else." });
  const chat = screen.getByRole("region", { name: "Queued session" });
  expect(chat.textContent).toContain("Coordinator · brief");
  expect(chat.textContent).toContain("Fix build 1223.4 on main.");
  expect(screen.getByText("Queued")).toBeTruthy();
  expect(
    screen.getByText("Nothing has run yet. MoonVane starts this session when one of the others is done."),
  ).toBeTruthy();
  expect(screen.queryByText("Starting the session")).toBeNull();
  now({ state: "starting" });
  expect(screen.queryByRole("region")).toBeNull();
  expect(screen.getByText("Starting the session")).toBeTruthy();
});

it("says why it couldn't start, and has it wait for its turn again", async () => {
  const { retry } = show({ brief: "Fix it.", error: "There is already a branch lanes/build-1223-4." });
  expect(screen.getByText("Couldn't start")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("There is already a branch lanes/build-1223-4.");
  retry.mockRejectedValueOnce(new Error("No session a"));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("No session a")).toBeTruthy();
  expect(retry).toHaveBeenCalledOnce();
});

it("says until when it waits while the 5-hour window holds it back", () => {
  const resetsAt = new Date().setHours(15, 0, 0, 0);
  const at = new Date(resetsAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  show(
    { brief: "Fix it." },
    { sessions: 3, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null, window: { used: 80, resetsAt } },
  );
  expect(
    screen.getByText(`Nothing has run yet. MoonVane starts this session when the 5-hour window resets at ${at}.`),
  ).toBeTruthy();
});
