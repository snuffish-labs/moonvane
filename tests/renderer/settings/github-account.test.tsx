// @vitest-environment jsdom

import type { GitHubState, IssueRow, Repositories } from "@moonvane/github/protocol";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { GitHubAccount } from "../../../src/renderer/settings/GitHubAccount.js";
import type { GitHubBridge } from "../../../src/shared/ipc.js";

afterEach(cleanup);

const HOUR = 60 * 60_000;
const repo = (id: string, name: string, hours: number) => ({
  id,
  name,
  pushed: new Date(Date.now() - hours * HOUR - 1000).toISOString(),
});
const REPOSITORIES: Repositories = {
  repositories: [
    repo("501", "harbor/map-tiles", 2),
    repo("502", "harbor/web", 72),
    repo("503", "sam-l/roadmap", 24 * 160),
    repo("504", "sam-l/old-map", 24 * 800),
  ],
  hidden: false,
};
const issue = (id: number, repositoryId: string): IssueRow => ({
  ...{ organization: "harbor/web", project: "web", repositoryId, id, type: "Bug", title: "Cards fail" },
  ...{ state: "Todo", category: "proposed", sprint: "web", changed: "2026-12-20T09:00:00Z" },
  url: `https://github.com/harbor/web/issues/${id}`,
});
const reading = (extra: object = {}): GitHubState => ({
  state: "on",
  read: {
    account: { id: 7, login: "sam-l", name: "Sam Lind" },
    at: new Date(Date.now() - 65_000).toISOString(),
    pulls: { "501": 0, "502": 3, "504": 0 },
    open: [],
    issues: [issue(1, "502"), issue(2, "502"), issue(3, "504")],
    missing: [],
    missingIssues: [],
    ...{ discussions: [], missingDiscussions: [], builds: [], missingBuilds: [] },
  },
  error: null,
  ...extra,
});

/** The page over a bridge that keeps what is ticked, as main does. */
function Page({
  bridge,
  first,
}: {
  bridge: Omit<GitHubBridge, "track" | "stopTracking">;
  first: Record<string, string>;
}) {
  const [tracked, setTracked] = useState(first);
  const [gitHub] = useState(
    (): GitHubBridge => ({
      ...bridge,
      track: async ({ id, name }) => setTracked((was) => ({ ...was, [id]: name })),
      stopTracking: async (id) =>
        setTracked((was) => Object.fromEntries(Object.entries(was).filter(([one]) => one !== id))),
    }),
  );
  return <GitHubAccount gitHub={gitHub} tracked={tracked} />;
}

function open(state: GitHubState, tracked: Record<string, string> = {}, over: Partial<GitHubBridge> = {}) {
  let tell: (state: GitHubState) => void = () => undefined;
  const bridge = {
    use: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    repositories: vi.fn(async () => REPOSITORIES),
    onChange: (fn: (state: GitHubState) => void) => {
      tell = fn;
      fn(state);
      return () => undefined;
    },
    ...over,
  };
  render(<Page bridge={bridge} first={tracked} />);
  return { ...bridge, tell: (next: GitHubState) => act(() => tell(next)) };
}
const field = () => screen.findByRole("combobox", { name: "Find a repository to track" });
const options = () => screen.queryAllByRole("option").map((o) => o.textContent);
const find = async (text: string) => fireEvent.change(await field(), { target: { value: text } });

it("uses the GitHub CLI's sign-in only when you say so, and says what stops it", async () => {
  const use = vi.fn(() => Promise.reject(new Error("The GitHub CLI isn't signed in. Run gh auth login.")));
  const { repositories, tell } = open({ state: "off" }, {}, { use });
  expect(repositories).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Use the GitHub CLI" }));
  expect((await screen.findByRole("alert")).textContent).toBe("The GitHub CLI isn't signed in. Run gh auth login.");
  tell(reading());
  expect(screen.getByText("sam-l")).toBeTruthy();
  expect(screen.getByText(/whose sign-in MoonVane uses\. Synced 1m ago\./)).toBeTruthy();
});

it("finds a repository by any part of its name and ticks it, by mouse or keys", async () => {
  open(reading());
  await find("map");
  expect(screen.getByRole("status").textContent).toBe("3 of your 4 repositories match");
  expect(options()).toEqual([
    "harbor/map-tilespushed to 2h ago",
    "sam-l/roadmappushed to 5mo ago",
    "sam-l/old-mappushed to 2y ago",
  ]);
  expect(screen.getAllByRole("option")[0]?.querySelector("mark")?.textContent).toBe("map");
  fireEvent.keyDown(await field(), { key: "ArrowUp" });
  fireEvent.keyDown(await field(), { key: "ArrowUp" });
  await act(async () => void fireEvent.keyDown(await field(), { key: "Enter" }));
  expect(screen.getByRole("option", { name: /roadmap/, selected: true })).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByRole("option", { name: /map-tiles/ })));
  expect(screen.getByRole("heading", { name: "Repositories you track, 2" })).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByRole("option", { name: /map-tiles/ })));
  expect(screen.getByRole("heading", { name: "Repositories you track, 1" })).toBeTruthy();
});

it("shows the ones last pushed to when many match", async () => {
  const many = Array.from({ length: 12 }, (_, i) => repo(String(i + 1), `harbor/r${i + 1}`, i));
  open(reading(), {}, { repositories: async () => ({ repositories: many, hidden: false }) });
  await find("harbor");
  expect(screen.getByRole("status").textContent).toBe("12 of your 12 repositories match. The 8 last pushed to:");
  expect(options()).toHaveLength(8);
});

it("says what is yours in each one you track, under the name it has now, and stops tracking it", async () => {
  open(reading(), { "501": "harbor/tiles", "502": "harbor/web", "503": "sam-l/roadmap", "504": "sam-l/old-map" });
  await field();
  const row = (name: string) => screen.getByText(name).parentElement as HTMLElement;
  expect(within(row("harbor/map-tiles")).getByText("Nothing is yours right now.")).toBeTruthy();
  expect(within(row("harbor/web")).getByText("3 pull requests and 2 issues are yours.")).toBeTruthy();
  expect(within(row("sam-l/old-map")).getByText("1 issue is yours.")).toBeTruthy();
  expect(within(row("sam-l/roadmap")).getByText("Not read yet.")).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Stop tracking harbor/web" })));
  expect(screen.queryByText("harbor/web")).toBeNull();
});

it("says why GitHub couldn't be read, and reads it again", async () => {
  const { use } = open(reading({ error: "GitHub answered 502" }));
  expect(screen.getByText("GitHub answered 502")).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
  expect(use).toHaveBeenCalledTimes(1);
});

it("says why the repositories didn't come, and asks again", async () => {
  const repositories = vi.fn<GitHubBridge["repositories"]>(() => Promise.reject(new Error("GitHub answered 500")));
  open(reading(), {}, { repositories });
  expect(await screen.findByText("GitHub answered 500")).toBeTruthy();
  repositories.mockResolvedValue({ ...REPOSITORIES, hidden: true });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await field()).toBeTruthy();
  expect(screen.getByText(/An organization of yours asks for its own sign-in first/)).toBeTruthy();
});
