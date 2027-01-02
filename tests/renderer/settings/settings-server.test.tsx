// @vitest-environment jsdom
import type { Asked } from "@moonvane/core/host-line";
import type { ServerAbout } from "@moonvane/core/server-control";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PageAsk, ServerState } from "../../../src/main/server/server-sessions.js";
import { YourServer } from "../../../src/renderer/settings/YourServer.js";

afterEach(cleanup);

const north: ServerState = {
  address: "sam@north",
  name: "north",
  reached: true,
  paused: false,
  lost: null,
  repositories: [],
  ...{ since: null, limits: null, trusted: [], sessions: [] },
};
const ABOUT: ServerAbout = {
  accounts: {
    claude: { state: "in", as: "the max plan" },
    antigravity: { state: "in", as: "sam@gmail.com · agy 0.14" },
    github: { state: "in", as: "sam" },
    azure: { state: "out" },
    commits: { state: "in", as: "sam@example.com" },
  },
  version: { mine: "0.41.0", newest: "0.42.0" },
  restarts: 0,
};

function open(first: ServerState | null, onAddress = vi.fn(async (_: string | null) => undefined)) {
  const ask = vi.fn(async (_: PageAsk): Promise<Asked> => ({ started: null, about: ABOUT }));
  const onShow = vi.fn();
  let tell = (_: ServerState | null): void => undefined;
  const tryNow = vi.fn(async () => undefined);
  const onChange = (fn: typeof tell) => {
    tell = fn;
    fn(first);
    return () => undefined;
  };
  render(
    <YourServer
      bridge={{ onChange, tryNow, ask, view: async () => "", start: async () => "", home: async () => "" }}
      {...{ onAddress, onShow, isAt: true, isSearched: false, onTop: () => undefined }}
    />,
  );
  return { onAddress, ask, onShow, tryNow, is: (next: ServerState | null) => act(() => tell(next)) };
}
const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Where it is" });
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const words = () => document.querySelector(".kd-settings-group")?.textContent;

it("goes to the address you write, and says that it is reached once it is", async () => {
  const { onAddress, is } = open(null);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Connect" }).disabled).toBe(true);
  fireEvent.change(box(), { target: { value: " sam@north " } });
  await press("Connect");
  expect(onAddress).toHaveBeenCalledExactlyOnceWith("sam@north");
  is({ ...north, reached: false });
  expect(words()).toContain("Reaching it…");
  is(north);
  expect(words()).toContain("Connectionnorthsam@north · reached now");
  is({ ...north, paused: true });
  expect(words()).toContain("sam@north · reached now · paused");
});

it("says why it can't be reached, tries again, and keeps the address to put it right", async () => {
  const why = "sam@nort: Could not resolve hostname nort";
  const { onAddress, tryNow, is } = open({
    ...{
      ...{ since: null, limits: null, trusted: [] },
      sessions: [],
      address: "sam@nort",
      name: "nort",
      reached: false,
      paused: false,
      repositories: null,
    },
    lost: { since: 5, why },
  });
  expect(words()).toContain(`MoonVane can't reach it${why}`);
  await press("Try again");
  expect(tryNow).toHaveBeenCalledOnce();
  await press("Change");
  expect(onAddress).toHaveBeenCalledExactlyOnceWith(null);
  is(null);
  expect(box().value).toBe("sam@nort");
});

it("says since when one that was reached can't be, and lets go of it", async () => {
  const since = new Date().setHours(0, 0, 0, 0);
  const { onAddress } = open({ ...north, lost: { since, why: "The line was cut." } });
  expect(words()).toMatch(/sam@north · not reached since (00:00|12:00 AM)\. The line was cut\./);
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  await press("Disconnect");
  expect(onAddress).toHaveBeenCalledExactlyOnceWith(null);
});

it("says in the address's row why main took no such address", async () => {
  open(
    null,
    vi.fn(async () => {
      throw new Error("A server's address is one word");
    }),
  );
  fireEvent.change(box(), { target: { value: "sam north" } });
  await press("Connect");
  const row = box().closest<HTMLElement>(".kd-settings-row");
  expect(row && within(row).getByRole("alert").textContent).toBe("A server's address is one word");
  expect(box().value).toBe("sam north");
});

const DAY = 24 * 60 * 60_000;
const WEB = { name: "acme/web", place: "github.com/acme/web" };
const session = (id: string, state: "needs-you" | "working", commits: number, provider?: "claude" | "antigravity") => ({
  ...{ id, state, repository: "acme/web", onlyHere: { commits, files: 0 } },
  ...(provider && { provider }),
});
const running: ServerState = { ...north, since: Date.now() - 6.5 * DAY, repositories: [WEB] };
/** What the group `title` says in Settings' list, and its rows. */
const group = (title: string) => {
  const caps = screen.getByRole("heading", { name: title });
  return [caps.dataset.says, caps.dataset.tone, caps.nextElementSibling?.textContent];
};

it("says how each part of the server is, and shows the session that needs you", async () => {
  const { ask, onShow, is } = open(running);
  expect(ask).toHaveBeenCalledExactlyOnceWith({ word: "about" });
  expect(group("Providers")[2]).toContain("Looking");
  await act(async () => undefined);
  expect(group("Connection")[2]).toContain("sam@north · reached now · running for 6 days");
  expect(group("Sessions")).toEqual(["none", undefined, "No sessions therePick Run on north when you start one."]);
  expect(group("Providers").slice(0, 2)).toEqual(["Claude, agy", undefined]);
  expect(group("Providers")[2]).toContain("AntigravitySigned in as sam@gmail.com · agy 0.14");
  expect(group("Code hosts").slice(0, 2)).toEqual(["1 of 2", undefined]);
  expect(group("Code hosts")[2]).toContain("Azure DevOpsNot signed in");
  expect(group("Logs")[0]).toBe("nothing wrong");
  expect(group("Version").slice(0, 1)).toEqual(["0.42.0 ready"]);
  is({ ...running, sessions: [session("server-1", "working", 1), session("server-2", "needs-you", 1)] });
  expect(group("Sessions")).toEqual(["1 needs you", "waiting", expect.stringContaining("2 there, 1 needs you")]);
  expect(group("Repositories")[2]).toContain("acme/web2 sessions · 2 commits aren't pushed");
  await press("Show it");
  expect(onShow).toHaveBeenCalledExactlyOnceWith("server-2");
});

it("switches the server's default AI provider and warns when the default provider is out", async () => {
  const { ask, is } = open({ ...running, defaultProvider: "claude" });
  await act(async () => undefined);
  await act(
    async () =>
      void fireEvent.click(
        within(screen.getByRole("radiogroup", { name: "Default provider" })).getByText("Antigravity"),
      ),
  );
  expect(ask).toHaveBeenLastCalledWith({ word: "provider", provider: "antigravity" });
  ask.mockResolvedValueOnce({
    started: null,
    about: {
      ...ABOUT,
      accounts: { ...ABOUT.accounts, antigravity: { state: "out" } },
    },
  });
  is({ ...running, defaultProvider: "antigravity", since: Date.now() });
  await act(async () => undefined);
  expect(group("Providers").slice(0, 2)).toEqual(["agy out", "waiting"]);
});

it("pauses the server and has it go on", async () => {
  const { ask, is } = open(running);
  await press("Pause");
  expect(ask).toHaveBeenLastCalledWith({ word: "pause" });
  is({ ...running, paused: true });
  expect(group("Connection")[0]).toBe("paused");
  ask.mockRejectedValueOnce(new Error("The line to it is cut."));
  await press("Go on");
  expect(ask).toHaveBeenLastCalledWith({ word: "resume" });
  expect(screen.getByRole("alert").textContent).toBe("The line to it is cut.");
});

it("says what holds the server back, and changes that", async () => {
  const { ask, is } = open({ ...running, limits: { atOnce: 3, hours: null, plan: 80 } });
  const picked = (name: string) => {
    const radios = within(screen.getByRole("radiogroup", { name })).getAllByRole("radio");
    return radios.map((one) => `${one.closest("label")?.textContent}${one.ariaChecked === "true" ? " ✓" : ""}`);
  };
  expect(group("Limits")[0]).toBe("3 at a time");
  expect(picked("Sessions at the same time")).toEqual(["1", "2", "3 ✓", "4", "6"]);
  expect(picked("Go on without you for")).toEqual(["2 h", "8 h", "24 h", "always ✓"]);
  await act(async () => void fireEvent.click(screen.getByText("60%")));
  expect(ask).toHaveBeenLastCalledWith({ word: "limits", limits: { plan: 60 } });
  ask.mockRejectedValueOnce(new Error("The line to it is cut."));
  await act(async () => void fireEvent.click(screen.getByText("always")));
  await act(async () => void fireEvent.click(screen.getByText("24 h")));
  expect(screen.getByRole("alert").textContent).toBe("The line to it is cut.");
  // Typed on the server, where it can be any number.
  is({ ...running, limits: { atOnce: 5, hours: 8, plan: 80 } });
  expect(picked("Sessions at the same time")).toEqual(["1", "2", "3", "4", "5 ✓", "6"]);
  is({ ...running, limits: { atOnce: null, hours: 8, plan: 80 } });
  expect(group("Limits")[0]).toBe("no limit");
  expect(picked("Sessions at the same time").at(-1)).toBe("no limit ✓");
});

it("says what only the server has of a repository before it deletes that", async () => {
  const { ask } = open(running);
  await act(async () => undefined);
  const left = ["/repos/acme/web: 1 stash"];
  ask.mockResolvedValueOnce({ started: null, deletes: { repository: "acme/web", left, done: false } });
  await press("Delete: acme/web");
  expect(ask).toHaveBeenLastCalledWith({ word: "delete", repository: "acme/web", sure: false });
  expect(group("Repositories")[2]).toContain("Only on north, and gone with it:/repos/acme/web: 1 stash");
  await press("Keep it");
  expect(group("Repositories")[2]).toContain("No sessions");
  ask.mockResolvedValueOnce({ started: null, deletes: { repository: "acme/web", left: [], done: false } });
  await press("Delete: acme/web");
  expect(group("Repositories")[2]).toContain("All its work is pushed.");
  await press("Delete it for good: acme/web");
  expect(ask).toHaveBeenLastCalledWith({ word: "delete", repository: "acme/web", sure: true });
});

it("takes the trust in a repository back, on the row that says it is trusted", async () => {
  const { ask, is } = open({ ...running, trusted: ["acme/web"] });
  await act(async () => undefined);
  expect(group("Repositories").join()).toContain("No sessions · its settings load without asking");
  await press("Forget trust: acme/web");
  expect(ask).toHaveBeenLastCalledWith({ word: "forget", repository: "acme/web" });
  is(running);
  expect(group("Repositories").join()).not.toMatch(/without asking|Forget trust/);
});

it("signs out of an account, and asks first only when sessions on that provider would stop", async () => {
  const { ask } = open({ ...running, sessions: [session("server-1", "working", 0, "claude")] });
  await act(async () => undefined);
  await press("Sign out: GitHub");
  expect(ask.mock.calls.slice(1)).toEqual([[{ word: "sign-out", account: "github" }], [{ word: "about" }]]);
  // Antigravity has no running sessions, so signing out does not ask first.
  await press("Sign out: Antigravity");
  expect(ask).toHaveBeenCalledWith({ word: "sign-out", account: "antigravity" });
  const callsBeforeClaude = ask.mock.calls.length;
  await press("Sign out: Claude");
  expect(ask).toHaveBeenCalledTimes(callsBeforeClaude);
  expect(group("Providers")[2]).toContain("1 session there can't go on without it.");
  await press("Sign out: Claude");
  expect(ask).toHaveBeenCalledWith({ word: "sign-out", account: "claude" });
});

it("asks nothing of a server whose MoonVane is too old to answer", () => {
  const { ask } = open({ ...running, since: null });
  expect(ask).not.toHaveBeenCalled();
  expect(group("Version")[0]).toBe("too old");
  expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
});

it("asks how the server is again when it couldn't say, and once it has started again", async () => {
  const { ask, is } = open({ ...running, since: null });
  ask.mockRejectedValueOnce(new Error("The line to it was cut"));
  is(running);
  await act(async () => undefined);
  expect(group("Providers")).toEqual(["can't tell", undefined, expect.stringContaining("The line to it was cut")]);
  await press("Try again");
  expect(group("Providers")[0]).toBe("Claude, agy");
  is({ ...running, since: Date.now() });
  await act(async () => undefined);
  expect(ask).toHaveBeenCalledTimes(3);
});
