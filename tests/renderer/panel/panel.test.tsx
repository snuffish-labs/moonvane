// @vitest-environment jsdom
import type { Discussion, ExplainedBuild, NewComment } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { Panel, type PanelSession } from "../../../src/renderer/panel/Panel.js";
import { quickSurfaceReply, type Waiting, type WaitingPush } from "../../../src/shared/cards.js";

afterEach(cleanup);

const approval = (id: string, sessionId = "1", detail = "npm test"): Waiting => ({
  sessionId,
  since: 0,
  card: { id, kind: "approval", tool: "Bash", detail, rule: null },
});

const screenAsk = (id: string, file = "pick.html", sessionId = "1"): Waiting => ({
  sessionId,
  since: 0,
  card: { kind: "screen", id, file, asker: "Main", confidence: null, openedAt: 0 },
});

const prComment = (id: number): NewComment => ({
  organization: "acme",
  repositoryId: "repo-1",
  pull: 42,
  title: "Fix billing",
  thread: 7,
  comment: id,
  author: "Mina",
  text: "Please handle empty input",
  path: "src/billing.ts",
  line: 19,
  published: "2026-12-17T10:00:00Z",
});

function panel(
  waiting: Waiting[],
  problem = "",
  took = true,
  extra: {
    comments?: NewComment[];
    mentions?: Discussion[];
    builds?: ExplainedBuild[];
    pushes?: WaitingPush[];
    sessionOf?: (id: string) => PanelSession | undefined;
  } = {},
) {
  const props = { answer: vi.fn(async () => took), onOpen: vi.fn() };
  render(<Panel waiting={waiting} problem={problem} {...extra} {...props} />);
  return props;
}

describe("the menu-bar answer panel", () => {
  it("answers the oldest card in place, and says how many more wait", () => {
    const { answer } = panel([approval("a"), approval("b")]);
    expect(screen.getAllByRole("region")).toHaveLength(1);
    expect(screen.getByText("1 more waiting")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Allow/ }));
    // A double click sends one answer: the second would come back refused and read as a failure.
    fireEvent.click(screen.getByRole("button", { name: /^Allow/ }));
    expect(answer.mock.calls).toEqual([[approval("a"), { decision: "allow" }]]);
  });

  it("lets a card be answered again when its answer didn't land", async () => {
    const { answer } = panel([approval("a")], "", false);
    fireEvent.click(screen.getByRole("button", { name: /^Allow/ }));
    await Promise.resolve();
    await Promise.resolve();
    fireEvent.click(screen.getByRole("button", { name: /^Allow/ }));
    expect(answer).toHaveBeenCalledTimes(2);
  });

  it("opens the window on the card it shows, or on Needs you when nothing waits", () => {
    const { onOpen } = panel([approval("a")]);
    fireEvent.click(screen.getByRole("button", { name: "Open MoonVane" }));
    cleanup();
    const empty = panel([]);
    expect(screen.getByText("Nothing needs you.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open MoonVane" }));
    expect([onOpen.mock.calls, empty.onOpen.mock.calls]).toEqual([[["a"]], [[null]]]);
  });

  it("says why an answer didn't land", () => {
    panel([approval("a")], "That card was already answered or closed.");
    expect(screen.getByRole("alert").textContent).toBe("That card was already answered or closed.");
  });

  it("shows the session name and folder on approval cards so commands are never approved blindly", () => {
    panel([approval("a", "s1", "rm -rf dist")], "", true, {
      sessionOf: (id) => (id === "s1" ? { name: "Billing refactor", cwd: "~/work/billing" } : undefined),
    });
    expect(screen.getByText("Billing refactor")).toBeTruthy();
    expect(screen.getByText("~/work/billing")).toBeTruthy();
    expect(screen.getByText("rm -rf dist")).toBeTruthy();
  });

  it("lets Skip advance past a screen card or cycle through multiple waiting cards", () => {
    const { answer } = panel([screenAsk("sc", "layout.html", "s1"), approval("a", "s2", "npm test")], "", true, {
      sessionOf: (id) =>
        id === "s1" ? { name: "UI polish", cwd: "~/work/ui" } : { name: "API tests", cwd: "~/work/api" },
    });
    expect(screen.getByText(/A screen waits for your pick: layout\.html/)).toBeTruthy();
    expect(screen.getByText("UI polish")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.getByText("API tests")).toBeTruthy();
    expect(screen.getByText("~/work/api")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Allow/ }));
    expect(answer).toHaveBeenCalledExactlyOnceWith(approval("a", "s2", "npm test"), { decision: "allow" });
    // Skip wraps back to the screen card.
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.getByText(/A screen waits for your pick: layout\.html/)).toBeTruthy();
  });

  it("lists a surface's choices as rows, the recommended one saying so under its title", () => {
    const surface = {
      sessionId: "1",
      since: 0,
      card: {
        kind: "surface",
        id: "pr",
        title: "Reviewer feedback",
        slot: "stage",
        asker: "Main",
        confidence: null,
        recommended: "b",
        choices: [
          { id: "a", title: "Path A: build uploads in this PR" },
          { id: "b", title: "Path B: merge as pilot, uploads as follow-up" },
        ],
        multi: false,
        openedAt: 0,
      },
    } satisfies Waiting;
    const { answer } = panel([surface]);
    expect(
      screen.getByRole("button", { name: /^Path B: merge as pilot, uploads as follow-up\s*Recommended$/ }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Path A: build uploads in this PR" }));
    expect(answer).toHaveBeenCalledExactlyOnceWith(surface, { surfaceReply: quickSurfaceReply("pr", "a") });

    // One press is a whole answer only when you pick one.
    cleanup();
    const { onOpen } = panel([{ ...surface, card: { ...surface.card, multi: true } }]);
    expect(screen.getByText("You can pick more than one, in its session.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Path/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open MoonVane" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("pr");
  });

  it("shows waiting PR comments instead of 'Nothing needs you' and opens Needs you on click", () => {
    const { onOpen } = panel([], "", true, { comments: [prComment(1)] });
    expect(screen.queryByText("Nothing needs you.")).toBeNull();
    expect(screen.getByRole("region", { name: "Your pull requests" })).toBeTruthy();
    expect(screen.getByText("1 comment waiting")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /!42 · Mina/ }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("lists the mentions on work items, counts them, and opens the one you click in Needs you", () => {
    const mention: Discussion = {
      ...{ organization: "shop", project: "Payments", id: 9012, type: "Task", title: "Retry", comments: [], url: "" },
      waits: "you",
      with: { name: "Anna L." },
      comment: { id: 1, author: { name: "Anna L." }, text: "In which language?", created: "2026-12-20T09:00:00Z" },
      mention: "new",
    };
    const pushes = [{ sessionId: "2", name: "Retry payments", push: { iteration: 3, answered: 2, threads: 4 } }];
    const { onOpen } = panel([], "", true, { mentions: [mention], pushes, comments: [prComment(1)] });
    expect(screen.getByText("1 push, 1 mention and 1 comment waiting")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /#9012 · Anna L\..*In which language\?/ }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("mention:shop/9012/1");
  });

  it("lists the failed builds on your branches, counts them, and opens the one you click in Needs you", () => {
    const build: ExplainedBuild = {
      ...{
        organization: "shop",
        project: "Payments",
        repositoryId: "r1",
        repository: "api",
        id: 5,
        pipeline: "web",
        items: [],
        pull: null,
      },
      branch: "feature/9052-mask-logs",
      commit: "a".repeat(40),
      finished: "2026-12-20T09:00:00Z",
      url: "https://dev.azure.com/shop/p1/_build/results?buildId=5",
      step: { name: "npm test", log: "41 passed, 1 failed\n##[error]Exit code 1", cut: false, page: "&view=logs&t=t1" },
      cause: null,
    };
    const { onOpen } = panel([], "", true, { builds: [build] });
    expect(screen.getByText("1 failed build waiting")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /feature\/9052-mask-logs.*The build failed: web/ }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("build:shop/Payments/5/2026-12-20T09:00:00Z");
  });

  it("lists the pushes to your reviews, counts them, and opens the review on a click", () => {
    const pushes = [{ sessionId: "2", name: "Retry payments", push: { iteration: 3, answered: 2, threads: 4 } }];
    const { onOpen } = panel([], "", true, { pushes, comments: [prComment(1), prComment(2)] });
    expect(screen.queryByText("Nothing needs you.")).toBeNull();
    expect(screen.getByText("1 push and 2 comments waiting")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Retry payments.*push 3 answers 2 of 4 threads/ }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("2");
    cleanup();
    panel([approval("a")], "", true, { pushes, comments: [prComment(1)] });
    expect(screen.getByText("2 more waiting")).toBeTruthy();
  });

  it("includes waiting PR comments in the combined waiting count alongside cards", () => {
    panel([approval("a")], "", true, { comments: [prComment(1), prComment(2)] });
    expect(screen.getByText("2 more waiting")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Your pull requests" })).toBeTruthy();
  });
});
