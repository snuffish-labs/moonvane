// @vitest-environment jsdom

import { HAND_IN_FINDINGS_TOOL } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { accountHello, accountReview } from "../../../src/renderer/example/account-data.js";
import { SkillRuns, type Started } from "../../../src/renderer/pulls/skill-runs.js";
import { OwnReviews } from "../../../src/renderer/session/OwnReviews.js";
import type { OwnReview } from "../../../src/shared/findings.js";
import type { ReviewSkill } from "../../../src/shared/review-skills.js";
import { running } from "../../helpers/running-session.js";
import "../../helpers/setup-ui-sdk.js";

const MIN = 60_000;
const { messages } = accountHello(Date.now());
const SKILLS: ReviewSkill[] = [
  { name: "team-review", description: "The team's rules", yours: false },
  { name: "security-review", description: "", yours: true },
];
const LINK = "70e6d2b8";

type Given = {
  reviews?: OwnReview[];
  run?: Pick<Started, "ring"> & { info: Partial<Started["info"]>; since: number };
  busy?: boolean;
  live?: boolean;
  skills?: ReviewSkill[];
  said?: typeof messages;
};

function show(given: Given = {}) {
  const review = {
    skills: vi.fn(async () => given.skills ?? SKILLS),
    startSkill: vi.fn(async () => "7"),
    tick: vi.fn(async () => undefined),
    over: vi.fn(async () => undefined),
    reviewed: vi.fn(async () => undefined),
  };
  vi.stubGlobal("moonvane", { review });
  const [send, onLine, onReview, onOne, open] = [vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()];
  const calls = { skills: vi.fn(), start: vi.fn(), again: vi.fn(), open };
  const chat = (more: Given) => {
    const { run, reviews, busy = false, live = true, said = messages } = { ...given, ...more };
    const sessions: Started[] = run
      ? [
          {
            ...{ ring: run.ring, status: "", since: run.since },
            info: {
              ...{ id: "7", cwd: "/work/shop", state: "running", startedAt: run.since, turns: 1 },
              ...{ skill: { name: "team-review", of: LINK }, ...run.info },
            },
          },
        ]
      : [];
    return (
      <SkillRuns value={{ sessions, client: () => running().claude, waits: () => () => () => undefined, calls }}>
        <OwnReviews
          info={{ id: "1", link: LINK, ...(reviews && { reviews }) }}
          {...{ messages: said, busy, live, send, onLine, onReview, onOne }}
        />
      </SkillRuns>
    );
  };
  const { rerender, container } = render(chat({}));
  return { review, send, onLine, onReview, onOne, open, container, shows: (more: Given) => rerender(chat(more)) };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const boxes = () => screen.getAllByRole<HTMLInputElement>("checkbox");
const found = (more: Partial<OwnReview> = {}) => ({ ...accountReview(Date.now()), ...more });

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("offers your review skills once a turn that changed files is over, and starts the one you press", async () => {
  const { review, shows, container } = show({ busy: true });
  expect(container.textContent).toBe("");
  shows({ busy: false });
  const line = await screen.findByRole("region", { name: "Review these changes" });
  expect(line.textContent).toContain("Not reviewed yet. A review skill reads these 7 files in a session of its own.");
  expect(
    within(line)
      .getAllByRole("button")
      .map((b) => b.textContent),
  ).toEqual(["team-review", "security-review"]);
  fireEvent.click(button("team-review"));
  // Main reads the folder before it starts, and a second press starts no second review.
  fireEvent.click(button("security-review"));
  expect(review.startSkill).toHaveBeenCalledExactlyOnceWith("1", "team-review");
  await waitFor(() => expect(button("security-review")).toHaveProperty("disabled", false));
});

it("shows nothing where no file was changed, or you have no review skill", async () => {
  const { review, container, shows } = show({ skills: [], said: messages.slice(0, 1) });
  expect(review.skills).not.toHaveBeenCalled();
  shows({ said: messages });
  await waitFor(() => expect(review.skills).toHaveBeenCalled());
  expect(container.textContent).toBe("");
});

it("keeps no clock running where there is no review, since every open chat has this line", () => {
  vi.useFakeTimers();
  try {
    const { shows } = show({ skills: [] });
    expect(vi.getTimerCount()).toBe(0);
    shows({ reviews: [found({ over: true })] });
    expect(vi.getTimerCount()).toBe(0);
    shows({ reviews: [found()] });
    expect(vi.getTimerCount()).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

it("says why a skill didn't start", async () => {
  const { review } = show();
  review.startSkill.mockRejectedValueOnce(new Error("The folder is gone"));
  fireEvent.click(await screen.findByRole("button", { name: "team-review" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't start team-review: The folder is gone");
});

it("follows a run under the answer, and goes to its chat", async () => {
  const since = Date.now() - 4 * MIN;
  const { open, shows } = show({ run: { ring: "working", since, info: {} } });
  const line = screen.getByRole("region", { name: "team-review on these changes" });
  expect(line.textContent).toContain("team-review reads these changes · 4 min");
  expect(screen.queryByText(/Not reviewed yet/)).toBeNull();
  fireEvent.click(button("Open its chat"));
  expect(open).toHaveBeenCalledExactlyOnceWith("7");
  shows({ run: { ring: "waiting", since, info: {} } });
  expect(screen.getByText(/waits for your answer/)).toBeTruthy();
  fireEvent.click(button("Answer"));
  expect(open).toHaveBeenCalledTimes(2);
  // Another session's run is none of this one's.
  shows({ run: { ring: "working", since, info: { skill: { name: "team-review", of: "other" } } } });
  expect(await screen.findByText(/Not reviewed yet/)).toBeTruthy();
});

it("follows a run on while only its helpers read", () => {
  const background = [{ id: "t1", kind: "agent" as const, description: "Reads", startedAt: Date.now() - 3 * MIN }];
  const { shows } = show({ run: { ring: "idle", since: Date.now(), info: { background } } });
  expect(screen.getByText(/reads these changes · 3 min/)).toBeTruthy();
  shows({ run: { ring: "idle", since: Date.now(), info: {} } });
  expect(screen.queryByText(/reads these changes/)).toBeNull();
});

it("says how a run ended that handed nothing in", async () => {
  const run = { ring: "idle" as const, since: Date.now(), info: { state: "stopped" as const, error: "claude exited" } };
  const { shows } = show({ run });
  expect((await screen.findByText("team-review stopped.")).closest("p")?.textContent).toContain("claude exited");
  shows({ run: { ...run, info: {} } });
  expect(screen.getByText("team-review is done.").closest("p")?.textContent).toContain("handed no findings in");
  shows({ run: { ...run, info: {} }, reviews: [found({ findings: [] })] });
  expect(screen.getByText("team-review found nothing to fix.")).toBeTruthy();
});

it("offers the skills again once Claude changed something after the last review", async () => {
  // It can change something while the review reads, too.
  const from = Date.now() - 60 * MIN;
  const { shows } = show({ reviews: [found({ findings: [], over: true, from })] });
  expect(await screen.findByText("Changed since team-review read it.")).toBeTruthy();
  shows({ reviews: [found({ findings: [], from })] });
  expect(screen.getByText("Changed since team-review read it.")).toBeTruthy();
});

it("counts a review Claude did in the turn that made the change, unless it changed something after it", async () => {
  const [asked, answer] = messages;
  if (!asked || !answer) throw new Error("no turn");
  const call = (id: string, name: string, input: object, state: "complete" | "error" = "complete") => [
    { type: "tool-call" as const, ...{ id, name, state: "input-complete" as const, arguments: JSON.stringify(input) } },
    { type: "tool-result" as const, ...{ toolCallId: id, state, content: "ok" } },
  ];
  const said = (...more: ReturnType<typeof call>) => [asked, { ...answer, parts: [...answer.parts, ...more] }];
  const handedIn = call("h1", HAND_IN_FINDINGS_TOOL, { by: "code-review", findings: [] });
  // It handed in before the turn ended.
  const at = Date.now() - 10 * MIN;
  const reviews = [found({ by: "code-review", findings: [], at, from: at })];
  const { shows } = show({ reviews, said: said(...handedIn) });
  expect(await screen.findByText("code-review found nothing to fix.")).toBeTruthy();
  shows({ reviews, said: said(...handedIn, ...call("e9", "Edit", { file_path: "/work/shop/a.ts" })) });
  expect(screen.getByText("Changed since code-review read it.")).toBeTruthy();
  // Nor has one that began elsewhere before the change read it, or one that wasn't taken.
  shows({ reviews: [found({ findings: [], from: at })], said: said(...handedIn) });
  expect(screen.getByText("Changed since team-review read it.")).toBeTruthy();
  const refused = call("h3", HAND_IN_FINDINGS_TOOL, { by: "code-review", findings: [] }, "error");
  shows({ reviews, said: said(...refused) });
  expect(screen.getByText("Changed since code-review read it.")).toBeTruthy();
  // What it handed in on a pull request is no review of these changes.
  const onPull = call("h2", HAND_IN_FINDINGS_TOOL, { by: "code-review", pull: 7, commit: "4f2a90c", findings: [] });
  shows({ reviews, said: said(...onPull) });
  expect(screen.getByText("Changed since code-review read it.")).toBeTruthy();
});

it("sends the ticked findings to Claude as a review it answers one by one", async () => {
  const { review, send } = show({ reviews: [found()] });
  expect(screen.getByRole("region", { name: "team-review found 4 things" }).textContent).toContain("2 min ago");
  expect(boxes().map((b) => b.checked)).toEqual([true, true, true, false]);
  fireEvent.click(boxes()[1] as HTMLElement);
  expect(review.tick).toHaveBeenCalledExactlyOnceWith("1", "team-review", 1, false);

  fireEvent.click(button(/^Have Claude fix 3/));
  const text = send.mock.calls[0]?.[0] as string;
  expect(text).toContain("I reviewed your changes (with team-review). Please make these changes:");
  expect(text).toContain("AccountPage.tsx:45");
  expect(text).toContain("On a short window the sticky buttons cover the last field.");
  expect(text).not.toContain("The changelog doesn't name the page");
  const sent = [1, 2, 3].map((n) => expect.objectContaining({ n }));
  await waitFor(() => expect(review.over).toHaveBeenCalledExactlyOnceWith("1", "team-review"));
  expect(review.reviewed).toHaveBeenCalledExactlyOnceWith("1", sent);
});

it("sends on ↵ from a finding's tick, and not while Claude works or the session is stopped", async () => {
  const { send, shows } = show({ reviews: [found()], busy: true });
  const enter = () => fireEvent.keyDown(boxes()[0] as HTMLElement, { key: "Enter" });
  enter();
  shows({ live: false });
  enter();
  expect(send).not.toHaveBeenCalled();
  shows({ live: true, busy: false });
  enter();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
});

it("puts the findings away without sending any when you leave them all", () => {
  const none = found().findings.map((f) => ({ ...f, ticked: false }));
  const { review, send } = show({ reviews: [found({ findings: none })], live: false });
  fireEvent.click(button(/^Leave them all/));
  expect(review.over).toHaveBeenCalledExactlyOnceWith("1", "team-review");
  expect(send).not.toHaveBeenCalled();
});

it("ticks all, ticks none and discards them from the card's menu", async () => {
  const { review } = show({ reviews: [found()] });
  const pick = async (name: string) => {
    fireEvent.contextMenu(screen.getByText("team-review found 4 things"));
    fireEvent.click(await screen.findByRole("menuitem", { name }));
  };
  await pick("Tick all");
  expect(review.tick.mock.calls).toEqual([["1", "team-review", 3, true]]);
  review.tick.mockClear();
  await pick("Tick none");
  expect(review.tick.mock.calls).toEqual([0, 1, 2].map((n) => ["1", "team-review", n, false]));
  await pick("Discard them all");
  expect(review.over).toHaveBeenCalledExactlyOnceWith("1", "team-review");
});

it("goes to the findings in Review, all or one at a time, or to one's line", () => {
  const { onLine, onReview, onOne } = show({ reviews: [found()] });
  fireEvent.click(button(/^Open in Review/));
  expect(onReview).toHaveBeenCalledOnce();
  fireEvent.click(button(/^One at a time/));
  fireEvent.keyDown(boxes()[0] ?? document.body, { key: "Z", shiftKey: true });
  expect(onOne).toHaveBeenCalledTimes(2);
  fireEvent.click(button("AccountPage.tsx:45"));
  const asked = { path: "src/settings/AccountPage.tsx", line: 45, removed: false };
  expect(onLine).toHaveBeenCalledExactlyOnceWith({ asked, code: "        actions={<SaveCancel sticky />}" });
});
