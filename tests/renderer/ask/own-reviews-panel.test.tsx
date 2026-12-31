// @vitest-environment jsdom
// The Reviews panel in a session's Review (plan RV6b).

import type { FileDiff } from "@moonvane/core";
import type { UIMessage } from "@tanstack/ai";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UNREAD_MS } from "../../../src/renderer/answer-key.js";
import { SessionReview } from "../../../src/renderer/ask/SessionReview.js";
import { accountHello, accountReview } from "../../../src/renderer/example/account-data.js";
import { SkillRuns, type Started } from "../../../src/renderer/pulls/skill-runs.js";
import type { OwnReview } from "../../../src/shared/findings.js";
import type { ReviewSkill } from "../../../src/shared/review-skills.js";
import { pressKey } from "../../helpers/press-key.js";
import { running } from "../../helpers/running-session.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";

const MIN = 60_000;
const NOW = Date.now();
const LINK = "70e6d2b8";
const FILE: FileDiff = {
  ...{ path: "src/settings/AccountPage.tsx", status: "modified", binary: false, added: 1, removed: 0, blob: "b1" },
  hunks: [
    {
      ...{ oldStart: 44, oldLines: 0, newStart: 45, newLines: 1, section: "" },
      lines: [{ kind: "add", text: "        actions={<SaveCancel sticky />}", new: 45 }],
    },
  ],
};
const SKILLS: ReviewSkill[] = [
  { name: "team-review", description: "The team's rules", yours: false, usedAt: NOW - 24 * 60 * MIN },
  { name: "security-review", description: "", yours: true },
];
const READS = {
  diff: async () => [FILE],
  newer: async () => 0,
  lines: async () => ["        actions={<SaveCancel sticky />}"],
  revert: async () => undefined,
  open: async () => undefined,
  reviewed: async () => undefined,
};

type Given = {
  reviews?: OwnReview[];
  run?: Pick<Started, "ring" | "since">;
  alone?: boolean;
  said?: UIMessage[];
  skills?: ReviewSkill[];
};
async function show(given: Given = {}) {
  const review = {
    skills: vi.fn(async () => given.skills ?? SKILLS),
    startSkill: vi.fn(async () => "7"),
  };
  vi.stubGlobal("moonvane", { review });
  const own = running(given.said ?? accountHello(NOW).messages);
  const run = running();
  const [onChat, sent] = [vi.fn(), vi.fn()];
  const calls = { skills: vi.fn(), start: vi.fn(), again: vi.fn(), open: vi.fn() };
  const drawn = (more: Given) => {
    const { run: ran, reviews, alone } = { ...given, ...more };
    const sessions: Started[] = ran
      ? [
          {
            ...{ status: "", ...ran },
            info: {
              ...{ id: "7", cwd: "/work/shop", state: "running", startedAt: ran.since, turns: 1 },
              skill: { name: "team-review", of: LINK },
            },
          },
        ]
      : [];
    const view = (
      <SessionReview
        {...READS}
        send={sent}
        {...{ sessionId: "1", link: LINK, onChat, claude: own.claude, stopped: false }}
        own={{ reviews, tick: async () => undefined, over: async () => undefined }}
      />
    );
    return alone ? (
      view
    ) : (
      <SkillRuns value={{ sessions, client: () => run.claude, waits: () => () => () => undefined, calls }}>
        {view}
      </SkillRuns>
    );
  };
  const { rerender } = render(drawn({}));
  await screen.findByRole("article", { name: FILE.path });
  document.querySelector<HTMLElement>("[data-view-focus]")?.focus();
  return { review, calls, onChat, sent, run, shows: (more: Given) => rerender(drawn(more)) };
}

const panel = () => screen.getByRole("complementary", { name: "Reviews of these changes" });
const noPanel = () => expect(screen.queryByRole("complementary", { name: "Reviews of these changes" })).toBeNull();
const row = async (name: string) => {
  const li = (await within(panel()).findByText(name)).closest("li");
  if (!li) throw new Error(`No row of ${name}`);
  return li;
};
const found = (more: Partial<OwnReview> = {}): OwnReview => ({ ...accountReview(NOW), ...more });

beforeEach(() => vi.stubGlobal("matchMedia", windowOf(false)));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("opens on ⇧R with your review skills, and starts the one you used last on ↵", async () => {
  const { review, run, shows } = await show();
  noPanel();
  pressKey("Shift+R");
  expect((await row("team-review")).textContent).toContain("The team's rules · used yesterday");
  expect((await row("security-review")).textContent).toContain("yours");
  expect(panel().textContent).toContain("Runs as a session of its own in the same folder.");
  pressKey("Enter");
  await waitFor(() => expect(review.startSkill).toHaveBeenCalledWith("1", "team-review"));

  shows({ run: { ring: "working", since: NOW } });
  run.claude.sendChat("/team-review the changes");
  run.starts();
  run.writes("I read the team's rules first.");
  expect(await within(panel()).findByText("I read the team's rules first.")).toBeTruthy();
  fireEvent.click(within(panel()).getByRole("button", { name: "‹ Reviews" }));
  expect((await row("team-review")).textContent).toContain("At work");
  pressKey("Shift+R");
  noPanel();
});

it("answers what a skill asks with ⌘↵ in the panel, which approves your changes only outside it", async () => {
  const { run, sent } = await show({ run: { ring: "waiting", since: NOW } });
  run.card("approval");
  const answer = vi.spyOn(run.claude, "send");
  fireEvent.click(screen.getByRole("button", { name: /^Review waits/ }));
  expect(within(panel()).getByText("npm test")).toBeTruthy();
  // Too soon to have been read, so it does nothing at all.
  pressKey("Mod+Enter", panel(), { mac: false });
  expect(answer).not.toHaveBeenCalled();
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + UNREAD_MS);
  pressKey("Mod+Enter", panel(), { mac: false });
  vi.mocked(Date.now).mockRestore();
  expect(answer).toHaveBeenCalledWith({ type: "answer", id: "c1", answer: { decision: "allow" } });
  // Nor when the note of a Deny is written.
  fireEvent.click(within(panel()).getByRole("button", { name: "Deny…" }), { detail: 0 });
  pressKey("Mod+Enter", within(panel()).getByRole("button", { name: "Back" }), { mac: false });
  expect(sent).not.toHaveBeenCalled();
});

it("shows what a skill found, and goes to it", async () => {
  await show({ reviews: [found({ at: NOW })] });
  fireEvent.click(screen.getByRole("button", { name: "Files 1" }));
  fireEvent.click(screen.getByRole("button", { name: /^Reviews/ }));
  expect((await row("team-review")).textContent).toContain("4 findings · just now");
  fireEvent.click(within(await row("team-review")).getByRole("button", { name: /^See them/ }));
  expect(screen.getByRole("navigation", { name: "What a review skill found" })).toBeTruthy();
  const first = await screen.findByRole("region", { name: "Finding on line 45: The buttons cover the last field" });
  await waitFor(() => expect(within(first).getByText("What happens")).toBeTruthy());
});

it("offers another review once Claude has changed something since", async () => {
  const { review } = await show({ reviews: [found({ from: NOW - 60 * MIN })] });
  pressKey("Shift+R");
  expect((await row("team-review")).textContent).toContain("before Claude's last change");
  fireEvent.click(within(await row("team-review")).getByRole("button", { name: /^Start/ }));
  await waitFor(() => expect(review.startSkill).toHaveBeenCalledWith("1", "team-review"));
});

it("says so while Claude still makes the change, too", async () => {
  const [asked, answer] = accountHello(NOW).messages;
  if (!asked || !answer) throw new Error("no turn");
  const metadata = { turn: { startedAt: NOW - 5 * MIN } };
  await show({ reviews: [found({ from: NOW - 60 * MIN })], said: [asked, { ...answer, metadata }] });
  pressKey("Shift+R");
  expect((await row("team-review")).textContent).toContain("before Claude's last change");
});

it("starts one review on two presses", async () => {
  const { review } = await show({
    run: { ring: "idle", since: NOW - 90 * MIN },
    reviews: [found({ from: NOW - 60 * MIN })],
  });
  let started = (_id: string) => undefined as void;
  review.startSkill.mockImplementation(
    () =>
      new Promise((r) => {
        started = r;
      }),
  );
  pressKey("Shift+R");
  const again = within(await row("team-review")).getByRole<HTMLButtonElement>("button", { name: /^Review again/ });
  fireEvent.click(again);
  expect(again.disabled).toBe(true);
  fireEvent.click(again);
  expect(review.startSkill).toHaveBeenCalledOnce();
  await act(async () => started("8"));
});

it("goes to the box of the run you follow with the message box's key", async () => {
  const { onChat } = await show({ run: { ring: "working", since: NOW } });
  pressKey("Shift+R");
  fireEvent.click(within(await row("team-review")).getByRole("button", { name: /^Follow/ }));
  const box = await within(panel()).findByRole("textbox", { name: "Message team-review" });
  expect(document.activeElement).not.toBe(box);
  pressKey("Mod+L", panel(), { mac: false });
  expect(document.activeElement).toBe(box);
  expect(onChat).not.toHaveBeenCalled();
});

it("says when you have gone through what a skill found", async () => {
  await show({ reviews: [found({ at: NOW, over: true })] });
  pressKey("Shift+R");
  expect((await row("team-review")).textContent).toContain("You have gone through what it found");
});

it("lies over the changes where there is little room beside them, and makes way for a finding", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ ...windowOf(false)(query), matches: query.includes("1279px") }));
  await show({ reviews: [found({ at: NOW })] });
  pressKey("Shift+R");
  expect(screen.getByRole("article", { name: FILE.path, hidden: true }).closest("[inert]")).not.toBeNull();
  fireEvent.click(within(await row("team-review")).getByRole("button", { name: /^See them/ }));
  noPanel();
});

it("says what to do without a review skill", async () => {
  await show({ skills: [] });
  pressKey("Shift+R");
  expect(await within(panel()).findByText(/One in \.claude\/skills with "review" in its name shows here/)).toBeTruthy();
});

it("isn't there where no session can start", async () => {
  await show({ alone: true });
  expect(screen.queryByRole("button", { name: /^Reviews/ })).toBeNull();
  pressKey("Shift+R");
  noPanel();
});
