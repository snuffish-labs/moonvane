// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { Panel, type PanelSession } from "../../../src/renderer/panel/Panel.js";
import { type Counted, quickSurfaceReply, type Waiting } from "../../../src/shared/cards.js";
import { buildEntry, mentionEntry, pushEntry } from "../../../src/shared/entries.js";

afterEach(cleanup);

const approval = (id: string, sessionId = "1", detail = "npm test"): Waiting => ({
  sessionId,
  since: 0,
  card: { id, kind: "approval", tool: "Bash", detail, rule: null },
});

function panel(
  waiting: Counted[],
  problem = "",
  took = true,
  extra: {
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

  it("lets Skip cycle through multiple waiting cards", () => {
    const { answer } = panel([approval("b", "s1", "npm run build"), approval("a", "s2", "npm test")], "", true, {
      sessionOf: (id) =>
        id === "s1" ? { name: "UI polish", cwd: "~/work/ui" } : { name: "API tests", cwd: "~/work/api" },
    });
    expect(screen.getByText("npm run build")).toBeTruthy();
    expect(screen.getByText("UI polish")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.getByText("API tests")).toBeTruthy();
    expect(screen.getByText("~/work/api")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Allow/ }));
    expect(answer).toHaveBeenCalledExactlyOnceWith(approval("a", "s2", "npm test"), { decision: "allow" });
    // Skip wraps back to the first card.
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.getByText("npm run build")).toBeTruthy();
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

    // One press is a whole answer only when you pick one; Accept recommended still works.
    cleanup();
    const multi = panel([{ ...surface, card: { ...surface.card, multi: true } }]);
    expect(screen.getByText("You can pick more than one, in its session.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Path/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Accept recommended" }));
    expect(multi.answer).toHaveBeenCalledExactlyOnceWith(
      { ...surface, card: { ...surface.card, multi: true } },
      { surfaceReply: quickSurfaceReply("pr", "b") },
    );
    fireEvent.click(screen.getByRole("button", { name: "Open MoonVane" }));
    expect(multi.onOpen).toHaveBeenCalledExactlyOnceWith("pr");

    // Zero-choice surface explains to open it in the session and keeps Accept recommended when set.
    cleanup();
    const emptySurf = { ...surface, card: { ...surface.card, choices: [] } };
    const zero = panel([emptySurf]);
    expect(screen.getByText("Open the surface in its session to review or reply.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept recommended" }));
    expect(zero.answer).toHaveBeenCalledExactlyOnceWith(emptySurf, { surfaceReply: quickSurfaceReply("pr", "b") });
  });

  it("announces answered cards in an aria-live polite region", async () => {
    const { container } = render(
      <Panel waiting={[approval("a")]} problem="" answer={vi.fn(async () => true)} onOpen={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Allow/ }));
    await waitFor(() => expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe("Approve answered."));
  });

  const comment = {
    ...{ organization: "acme", repositoryId: "repo-1", pull: 42, title: "Billing", thread: 7, comment: 1 },
    ...{ author: "Mina", text: "Please handle", path: "src/billing.ts", line: 19 },
    published: "2026-12-17T10:00:00Z",
  };
  // One entry of every kind that isn't a session's card, each with the row the panel shows for it.
  const others: readonly [string, Counted, RegExp][] = [
    [
      "mention",
      mentionEntry({
        ...{ organization: "shop", project: "Payments", id: 9012, type: "Task", title: "Retry", comments: [], url: "" },
        waits: "you",
        with: { name: "Anna L." },
        comment: { id: 1, author: { name: "Anna L." }, text: "In which language?", created: "2026-12-20T09:00:00Z" },
        mention: "new",
      }),
      /^Mention · #9012\s*Anna L\.: In which language\?$/,
    ],
    [
      "failed build",
      buildEntry({
        ...{ organization: "shop", project: "Payments", repositoryId: "r1", repository: "api", id: 5, items: [] },
        ...{
          pipeline: "web",
          definition: 1,
          pull: null,
          branch: "feature/9052-mask-logs",
          commit: "a".repeat(40),
          cause: null,
        },
        finished: "2026-12-20T09:00:00Z",
        url: "https://dev.azure.com/shop/p1/_build/results?buildId=5",
        step: { name: "npm test", log: "41 passed, 1 failed", cut: false, page: "&view=logs&t=t1" },
      }),
      /^Build · feature\/9052-mask-logs\s*The build failed: web$/,
    ],
    [
      "push",
      pushEntry({
        ...{ sessionId: "2", name: "Retry payments" },
        push: { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: null },
      }),
      /^Push · Retry payments\s*Anna L\.: push 3 answers 2 of 4 threads$/,
    ],
    [
      "comment",
      { card: { id: "comments:acme/repo-1/42", kind: "comments" }, since: null, comments: [comment] },
      /^Comment · !42 billing\.ts:19\s*Mina: Please handle$/,
    ],
    [
      "pull request with two comments",
      {
        card: { id: "comments:acme/repo-1/43", kind: "comments" },
        since: null,
        comments: [
          { ...comment, pull: 43 },
          { ...comment, pull: 43, thread: 8, author: "Sam" },
        ],
      },
      /^Comments · !43 Billing\s*2 new from Mina and Sam$/,
    ],
  ];

  it.each(others)("shows a %s in a row, and opens it in Needs you", (_, entry, row) => {
    const { onOpen } = panel([entry]);
    expect(screen.queryByText("Nothing needs you.")).toBeNull();
    expect(screen.getByText("1 waiting")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: row }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(entry.card.id);
  });

  it("shows a session's card first and the rest under it in the list's order, all in one count", () => {
    panel([approval("a"), approval("b"), ...others.map(([, entry]) => entry)]);
    expect(screen.getByText("6 more waiting")).toBeTruthy();
    const rows = screen.getAllByRole("button", { name: / · / });
    expect(rows).toHaveLength(others.length);
    for (const [i, [, , row]] of others.entries()) expect(rows[i]?.textContent).toMatch(row);
  });
});
