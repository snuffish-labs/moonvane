// @vitest-environment jsdom
import type { SessionMatch, StoredSession } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useRef, useState } from "react";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import type { PastPlan } from "../../../src/main/plans/plans.js";
import type { HistoryBridge, PastDecision, PastScreen, PastSession } from "../../../src/shared/ipc.js";
import "../../helpers/setup-ui-sdk.js";
import { cliCommand } from "../../../src/renderer/cli-command.js";
import { historyRows, HistoryView as View } from "../../../src/renderer/history/HistoryView.js";
import { atDecision, HISTORY_START, type HistoryAt, rowKey } from "../../../src/renderer/history/place.js";
import { plainText } from "../../../src/renderer/history/plain-text.js";
import { keepFocus, useViewFocus } from "../../../src/renderer/window/focus.js";

// As the window does for every view.
beforeAll(keepFocus);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** History, kept where you go in it, as the window does. */
function HistoryView({
  from = HISTORY_START,
  ...props
}: Omit<ComponentProps<typeof View>, "at" | "onAt"> & { from?: HistoryAt }) {
  const [at, setAt] = useState(from);
  return <View {...props} at={at} onAt={setAt} />;
}

const NOW = Date.UTC(2026, 11, 16, 12);
const stored = (n: number, title: string, cwd: string, hoursAgo: number, screens = 0, decisions = 0): PastSession => ({
  sessionId: `0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2${n}`,
  title,
  cwd,
  lastModified: NOW - hoursAgo * 3_600_000,
  gitBranch: n === 1 ? "main" : null,
  screens,
  decisions,
  repository: cwd,
});

/** A past decision of `session`, answered `hoursAgo` on a surface with two options. */
const decided = (
  session: PastSession,
  topic: string,
  hoursAgo: number,
  over: Partial<PastDecision> = {},
): PastDecision => ({
  sessionId: session.sessionId,
  id: topic.toLowerCase(),
  topic,
  date: new Date(NOW - hoursAgo * 3_600_000).toISOString().slice(0, 10),
  at: NOW - hoursAgo * 3_600_000,
  status: "active",
  picked: ["Token bucket"],
  recommendation: { choice: "Token bucket", confidence: "medium", why: "Smooth bursts", cost: "One Redis key" },
  options: [
    { title: "Token bucket", pros: ["Allows bursts"], cons: ["Needs a clock"], picked: true },
    { title: "Fixed window", pros: ["Trivial"], cons: ["Spikes at the edge"], picked: false },
  ],
  comments: [],
  note: "",
  dsl: "",
  surface: {
    kind: "surface",
    id: "s",
    args: [],
    props: {},
    children: [],
    span: { line: 1, col: 1, endLine: 1, endCol: 1 },
  },
  data: {},
  ...over,
});
const sessions = [
  stored(1, "Fix the Safari export button", "/Users/snuffish/Projects/kladler", 2),
  stored(2, "Tidy the dotfiles", "/Users/snuffish/dotfiles", 30),
];

/** The handoff bridge's ask and start, which History's plans use. */
const handoffFake = () => ({
  ask: vi.fn(async () => "Three: card_declined, requires_action and network."),
  start: vi.fn(async () => ({ id: "5", message: "Go on from the handoff." })),
});

/** History's side of the preload bridge: main and Claude Code's files are across the process boundary. */
function fakeHistory(
  matches: SessionMatch[] = [],
  listed = sessions,
  screens: PastScreen[] = [],
  decisions: PastDecision[] = [],
  plans: PastPlan[] = [],
): HistoryBridge & { searched: string[] } {
  const searched: string[] = [];
  let archived: string[] = [];
  return {
    searched,
    list: vi.fn(async () => listed),
    screens: vi.fn(async () => screens),
    decisions: vi.fn(async () => decisions),
    plans: vi.fn(async () => plans),
    search: vi.fn(async (query: string) => {
      searched.push(query);
      return matches;
    }),
    reopen: vi.fn(async () => "3"),
    continueFrom: vi.fn(async () => "4"),
    bringBack: vi.fn(async () => undefined),
    archived: vi.fn(async () => archived),
    archive: vi.fn(async (id: string, on: boolean) => {
      archived = on ? [...archived, id] : archived.filter((a) => a !== id);
      return archived;
    }),
    preview: vi.fn(async (id: string) => {
      if (id === sessions[1]?.sessionId) throw new Error("The transcript is gone");
      return {
        first: "The export button does nothing on Safari",
        recent: [
          { role: "user" as const, text: "Can you also add a test?" },
          { role: "assistant" as const, text: "Added one that clicks Export in WebKit." },
        ],
      };
    }),
  };
}

/** History in the window's main region, as you left it. */
function InMain({ history, from }: { history: HistoryBridge; from: Partial<HistoryAt> }) {
  const main = useRef<HTMLElement>(null);
  useViewFocus(main, "history");
  const rest = { handoff: handoffFake(), project: null, synced: true, start: vi.fn(), onReopened: vi.fn() };
  return (
    <main ref={main} tabIndex={-1}>
      <HistoryView {...{ history, ...rest }} mac now={NOW} from={{ ...HISTORY_START, ...from }} />
    </main>
  );
}

/** Moves the pointer onto `row`: its first event may be the list drawn under a still pointer, so it takes a second. */
function pointAt(row: HTMLElement) {
  fireEvent.mouseMove(row, { screenX: 1 });
  fireEvent.mouseMove(row, { screenX: 2 });
}

const names = () => [...document.querySelectorAll(".kd-history-name")].map((n) => n.textContent);

describe("History", () => {
  it("keeps the sessions whose title, folder or transcript holds the query", () => {
    const match = { sessionId: sessions[1]?.sessionId ?? "", snippet: "…export the dotfiles…" };
    expect(historyRows(sessions, "", []).map((r) => r.session.title)).toEqual([
      "Fix the Safari export button",
      "Tidy the dotfiles",
    ]);
    expect(historyRows(sessions, "KLADLER", []).map((r) => r.session.title)).toEqual(["Fix the Safari export button"]);
    expect(historyRows(sessions, "fixsaf", []).map((r) => r.session.title)).toEqual(["Fix the Safari export button"]);
    expect(historyRows(sessions, "zsh", [match])).toEqual([{ session: sessions[1], snippet: "…export the dotfiles…" }]);
  });

  it("lists past sessions newest first with folder, branch and age, and reopens one", async () => {
    const history = fakeHistory();
    const onReopened = vi.fn();
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={onReopened}
      />,
    );
    await waitFor(() => expect(names()).toEqual(["Fix the Safari export button", "Tidy the dotfiles"]));
    const first = screen.getByRole("button", { name: /Fix the Safari export button/ });
    expect(first.textContent).toContain("kladler · main2h");
    expect(first.textContent).toContain("~/Projects/kladler");
    fireEvent.click(first);
    await waitFor(() => expect(onReopened).toHaveBeenCalledWith("3"));
    expect(history.reopen).toHaveBeenCalledWith(sessions[0]?.sessionId);
  });

  it("searches the transcripts once typing pauses and shows where the words were", async () => {
    vi.useFakeTimers();
    const history = fakeHistory([{ sessionId: sessions[1]?.sessionId ?? "", snippet: "…brew install zsh…" }]);
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    await act(async () => {});
    const find = screen.getByRole("searchbox", { name: "Search titles, transcripts and handoffs" });
    fireEvent.change(find, { target: { value: "z" } });
    fireEvent.change(find, { target: { value: "zsh" } });
    expect(names()).toEqual([]);
    expect(screen.getByText("No session matches “zsh”.")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(history.searched).toEqual(["zsh"]);
    expect(names()).toEqual(["Tidy the dotfiles"]);
    // In its row, and in the preview, which shows the only row left.
    expect(screen.getAllByText("…brew install zsh…")).toHaveLength(2);
    expect(screen.getByRole("complementary", { name: "Preview" }).textContent).toContain("Matches the search");
  });

  it("continues a past session in a new one with its button or ⌘↵", async () => {
    const history = fakeHistory();
    const onReopened = vi.fn();
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={onReopened}
      />,
    );
    const row = await screen.findByRole("button", { name: /Tidy the dotfiles/ });
    fireEvent.keyDown(row, { key: "Enter", metaKey: true });
    await waitFor(() => expect(onReopened).toHaveBeenCalledWith("4"));
    const buttons = screen.getAllByRole("button", { name: /^Continue in a new session/ });
    expect(buttons[0]?.textContent).toBe("Continue in a new session⌘↵");
    fireEvent.click(buttons[0] as HTMLElement);
    await waitFor(() => expect(history.continueFrom).toHaveBeenCalledTimes(2));
    expect(vi.mocked(history.continueFrom).mock.calls).toEqual([[sessions[1]?.sessionId], [sessions[0]?.sessionId]]);
    expect(history.reopen).not.toHaveBeenCalled();
  });

  it("acts on the picked row from the preview, which marks that row picked", async () => {
    const history = fakeHistory();
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    const pane = await screen.findByRole("complementary", { name: "Preview" });
    const picked = () => [...document.querySelectorAll("[data-picked] .kd-history-name")].map((n) => n.textContent);
    expect(picked()).toEqual(["Fix the Safari export button"]);
    // The rows hold no buttons of their own: each is one target, Reopen.
    expect(document.querySelectorAll(".kd-history-item button")).toHaveLength(2);
    pointAt(screen.getByRole("button", { name: /Tidy the dotfiles/ }));
    expect(picked()).toEqual(["Tidy the dotfiles"]);
    expect(pane.querySelector("h2")?.textContent).toBe("Tidy the dotfiles");
    fireEvent.click(screen.getByRole("button", { name: /^Reopen/ }));
    await waitFor(() => expect(history.reopen).toHaveBeenCalledWith(sessions[1]?.sessionId));
  });

  it("shows a stored message as plain text, without its Markdown marks", async () => {
    expect(plainText("## Done\n\n**Bold** and _soft_ with `npm test`, see [the PR](https://x.y/1).\n> quoted")).toBe(
      "Done\n\nBold and soft with npm test, see the PR.\nquoted",
    );
    expect(plainText('Here:\n```json\n{ "a": 1 }\n```\nsnake_case_name and 2 * 3 * 4 stay')).toBe(
      'Here:\n{ "a": 1 }\nsnake_case_name and 2 * 3 * 4 stay',
    );
    const history = fakeHistory();
    history.preview = vi.fn(async () => ({ first: "**Fix** the `export`", recent: [] }));
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    const pane = await screen.findByRole("complementary", { name: "Preview" });
    await waitFor(() => expect(pane.textContent).toContain("Fix the export"));
    expect(pane.textContent).not.toContain("**");
  });

  it("says why a session can't be reopened, and stays", async () => {
    const history = fakeHistory();
    history.reopen = vi.fn(async () => {
      throw new Error("That session is no longer in Claude Code's history");
    });
    const onReopened = vi.fn();
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={onReopened}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Tidy the dotfiles/ }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't reopen the session: That session is no longer in Claude Code's history",
    );
    expect(onReopened).not.toHaveBeenCalled();
  });

  it("previews the first session, then the one pointed at or focused, with why one can't be read", async () => {
    const history = fakeHistory();
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    const pane = () => screen.getByRole("complementary", { name: "Preview" });
    await waitFor(() => expect(pane().textContent).toContain("The export button does nothing on Safari"));
    expect(pane().textContent).toContain("Fix the Safari export button");
    expect([...pane().querySelectorAll(".kd-history-preview-line")].map((l) => l.textContent)).toEqual([
      "YouCan you also add a test?",
      "ClaudeAdded one that clicks Export in WebKit.",
    ]);
    fireEvent.focus(screen.getByRole("button", { name: /Tidy the dotfiles/ }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("Couldn't read this conversation: The transcript is gone"),
    );
    expect(pane().textContent).toContain("Tidy the dotfiles");
    // Back on the first: read once, not again.
    pointAt(screen.getByRole("button", { name: /Fix the Safari export button/ }));
    expect(pane().textContent).toContain("Started with");
    expect(history.preview).toHaveBeenCalledTimes(2);
  });

  it("names the coordinator over what it wrote in the preview", async () => {
    const history = fakeHistory();
    const by = { who: "coordinator" as const, label: "brief" };
    history.preview = vi.fn(async () => ({
      first: "Go",
      recent: [{ role: "user" as const, text: "Rebase first", by }],
    }));
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect(document.querySelector(".kd-history-preview-line")?.textContent).toBe("CoordinatorRebase first"),
    );
  });

  it("narrows to the project the window showed last with This project, and offers it only with one", async () => {
    const { unmount } = render(
      <HistoryView
        handoff={handoffFake()}
        history={fakeHistory()}
        mac
        now={NOW}
        project="/Users/snuffish/dotfiles"
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    await waitFor(() => expect(names()).toEqual(["Fix the Safari export button", "Tidy the dotfiles"]));
    fireEvent.click(screen.getByRole("radio", { name: "This project" }));
    expect(names()).toEqual(["Tidy the dotfiles"]);
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(names()).toHaveLength(2);
    unmount();
    render(
      <HistoryView
        handoff={handoffFake()}
        history={fakeHistory()}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    await waitFor(() => expect(names()).toHaveLength(2));
    expect(screen.queryByRole("radiogroup", { name: "Show" })).toBeNull();
  });

  it("counts each session's screens, and lists each screen under Screens to reopen its session", async () => {
    const shop = stored(1, "Pick the onboarding layout", "/w/shop", 1, 2);
    const shots = [
      { sessionId: shop.sessionId, file: "checkout-v2.html", at: NOW - 3 * 3_600_000 },
      { sessionId: shop.sessionId, file: "checkout-v1.html", at: NOW - 4 * 3_600_000 },
      // A session Claude Code no longer lists can't be reopened, so its screen isn't shown.
      { sessionId: "gone", file: "lost.html", at: NOW },
    ];
    const history = fakeHistory([], [shop, ...sessions.slice(1)], shots);
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    // All mixes the sessions and their screens, newest first; Sessions leaves the screens out.
    await waitFor(() =>
      expect(names()).toEqual(["Pick the onboarding layout", "checkout-v2", "checkout-v1", "Tidy the dotfiles"]),
    );
    fireEvent.click(screen.getByRole("radio", { name: "Sessions" }));
    expect(names()).toEqual(["Pick the onboarding layout", "Tidy the dotfiles"]);
    expect(screen.getByRole("button", { name: /Pick the onboarding layout/ }).textContent).toContain("1h · 2 screens");
    expect(screen.getByRole("button", { name: /Tidy the dotfiles/ }).textContent).not.toContain("screen");
    fireEvent.click(screen.getByRole("radio", { name: "Screens" }));
    await waitFor(() => expect(names()).toEqual(["checkout-v2", "checkout-v1"]));
    expect(screen.getByRole("button", { name: /checkout-v2/ }).textContent).toContain(
      "Pick the onboarding layout · shop · 3h",
    );
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "V1" } });
    expect(names()).toEqual(["checkout-v1"]);
    fireEvent.click(screen.getByRole("button", { name: /checkout-v1/ }));
    await waitFor(() => expect(history.reopen).toHaveBeenCalledWith(shop.sessionId));
    // Archived, its screens no longer count: the filter goes and History shows all.
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(names()).toEqual(["Tidy the dotfiles"]));
    expect(screen.queryByRole("radio", { name: "Screens" })).toBeNull();
  });

  it("counts each session's decisions, and lists each record under Decisions to reopen its session", async () => {
    const shop = stored(2, "Settle the checkout layout", "/w/shop", 5, 2, 2);
    const records = [decided(shop, "Checkout", 6), decided(shop, "Cart", 144, { status: "superseded" })];
    const history = fakeHistory([], [sessions[0] as PastSession, shop], [], records);
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect(names()).toEqual([
        "Fix the Safari export button",
        "Settle the checkout layout",
        "Checkout",
        "Cart (superseded)",
      ]),
    );
    expect(screen.getByRole("button", { name: /^Settle the checkout layout/ }).textContent).toContain(
      "5h · 2 screens · 2 decisions",
    );
    fireEvent.click(screen.getByRole("radio", { name: "Decisions" }));
    await waitFor(() => expect(names()).toEqual(["Checkout", "Cart (superseded)"]));
    expect(screen.getByRole("button", { name: /^Checkout/ }).textContent).toBe(
      "CheckoutPicked Token bucketSettle the checkout layout · shop · 2026-12-16",
    );
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nothing" } });
    expect(screen.getByText("No decision matches “nothing”.")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "cart" } });
    fireEvent.click(screen.getByRole("button", { name: /^Cart/ }));
    await waitFor(() => expect(history.reopen).toHaveBeenCalledWith(shop.sessionId));
  });

  it("finds a decision by what was picked, the options, why, the cost, the comments and the note", async () => {
    const [api, dots] = sessions as [PastSession, PastSession];
    const limiter = decided(api, "Rate limiter", 3, { comments: ["Mind the clock skew"], note: "Ship behind a flag" });
    const shell = decided(dots, "Shell", 4, { picked: ["zsh"], recommendation: null, options: [] });
    render(
      <HistoryView
        handoff={handoffFake()}
        history={fakeHistory(
          [],
          [
            { ...api, decisions: 1 },
            { ...dots, decisions: 1 },
          ],
          [],
          [limiter, shell],
        )}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("radio", { name: "Decisions" }));
    const found = (query: string) => {
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: query } });
      return names();
    };
    for (const words of ["bucket", "fixed window", "trivial", "edge", "smooth", "redis", "skew", "flag limiter"]) {
      expect([words, found(words)]).toEqual([words, ["Rate limiter"]]);
    }
    expect(found("zsh")).toEqual(["Shell"]);
    // The repository's name finds its decisions; letters scattered through the prose don't.
    expect(found("dotfiles")).toEqual(["Shell"]);
    expect(found("btw")).toEqual([]);
    found("skew");
    const pane = screen.getByRole("complementary", { name: "Preview" }).textContent;
    expect(pane).toContain("PickedToken bucketYour noteShip behind a flagYour commentsMind the clock skew");
  });

  it("opens on the decision picked in the palette, with its replay, and keeps it under a still pointer", async () => {
    const [api, dots] = sessions as [PastSession, PastSession];
    const limiter = decided(api, "Rate limiter", 3);
    const shell = decided(dots, "Shell", 4, { picked: ["zsh"], note: "Fast enough" });
    const history = fakeHistory(
      [],
      [
        { ...api, decisions: 1 },
        { ...dots, decisions: 1 },
      ],
      [],
      [limiter, shell],
    );
    let read: (decisions: PastDecision[]) => void = () => {};
    vi.mocked(history.decisions).mockReturnValue(
      new Promise((done) => {
        read = done;
      }),
    );
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
        from={atDecision(shell, HISTORY_START)}
      />,
    );
    // Until the decisions are read, nothing says that none match.
    await screen.findByRole("radio", { name: "Decisions" });
    expect(screen.queryByText(/No decision matches/)).toBeNull();
    await act(async () => read([limiter, shell]));
    expect(names()).toEqual(["Rate limiter", "Shell"]);
    const row = screen.getByRole("button", { name: /^Shell/ });
    expect(document.activeElement).toBe(row);
    const pane = () => screen.getByRole("complementary", { name: "Preview" }).textContent;
    expect(pane()).toContain("Pickedzsh");
    expect(pane()).toContain("Surface snapshot");
    // The click in the palette leaves the pointer over another row, which the browser reports without a move.
    const other = screen.getByRole("button", { name: /^Rate limiter/ });
    fireEvent.mouseMove(other, { screenX: 1 });
    expect(pane()).toContain("Pickedzsh");
    fireEvent.mouseMove(other, { screenX: 2 });
    expect(pane()).toContain("PickedToken bucket");
    expect(history.reopen).not.toHaveBeenCalled();
  });

  describe("when you come back", () => {
    const [button, tidy] = sessions as [PastSession, PastSession];
    const focused = () => document.querySelector(".kd-history-row:focus .kd-history-name")?.textContent;

    it("goes on from the row you picked, also when only its transcript has the word", async () => {
      const history = fakeHistory([{ sessionId: tidy.sessionId, snippet: "the export button there" }]);
      render(<InMain history={history} from={{ query: "export button", picked: rowKey({ session: tidy }) }} />);
      expect(await screen.findByRole("button", { name: /^Fix the Safari/ })).toBeTruthy();
      expect(focused()).toBeUndefined();
      await waitFor(() => expect(focused()).toBe("Tidy the dotfiles"));
    });

    it("goes on from the first row when the one you picked isn't listed any more", async () => {
      const gone = stored(3, "Gone", "/work", 1);
      const history = fakeHistory();
      let read: (decisions: PastDecision[]) => void = () => {};
      vi.mocked(history.decisions).mockReturnValue(
        new Promise((done) => {
          read = done;
        }),
      );
      render(<InMain history={history} from={{ picked: rowKey({ session: gone }) }} />);
      // The rows are drawn, and none takes the focus while the one picked may still come.
      expect(await screen.findByRole("button", { name: /^Fix the Safari/ })).toBeTruthy();
      expect(focused()).toBeUndefined();
      await act(async () => read([]));
      await waitFor(() => expect(focused()).toBe(button.title));
    });
  });

  it("leaves focus in the search when the user typed there before the decisions were read", async () => {
    const api = { ...(sessions[0] as PastSession), decisions: 1 };
    const limiter = decided(api, "Rate limiter", 3);
    const history = fakeHistory([], [api], [], [limiter]);
    let read: (decisions: PastDecision[]) => void = () => {};
    vi.mocked(history.decisions).mockReturnValue(
      new Promise((done) => {
        read = done;
      }),
    );
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
        from={atDecision(limiter, HISTORY_START)}
      />,
    );
    await screen.findByRole("radio", { name: "Decisions" });
    const box = screen.getByRole("searchbox");
    box.focus();
    fireEvent.change(box, { target: { value: "rat" } });
    await act(async () => read([limiter]));
    expect(names()).toEqual(["Rate limiter"]);
    expect(document.activeElement).toBe(box);
  });

  it("copies the shown decision as a decision record, and says when it couldn't", async () => {
    const [api] = sessions as [PastSession];
    render(
      <HistoryView
        handoff={handoffFake()}
        history={fakeHistory([], [{ ...api, decisions: 1 }], [], [decided(api, "Rate limiter", 3)])}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    await screen.findByRole("button", { name: /^Fix the Safari/ });
    // A session has no record to copy.
    expect(screen.queryByRole("button", { name: "Copy as decision record" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Decisions" }));
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const copy = await screen.findByRole("button", { name: "Copy as decision record" });
    fireEvent.click(copy);
    expect((await screen.findByRole("status")).textContent).toBe(
      "Copied. Paste it where your repository keeps its decisions.",
    );
    expect(writeText.mock.calls[0]?.[0]).toMatch(/^# Rate limiter\n[\s\S]*session "Fix the Safari export button"/);
    writeText.mockRejectedValueOnce(new Error("The clipboard is busy"));
    fireEvent.click(copy);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't copy the decision record: The clipboard is busy",
    );
  });

  it("copies the shown surface's DSL", async () => {
    const [api] = sessions as [PastSession];
    render(
      <HistoryView
        handoff={handoffFake()}
        history={fakeHistory([], [{ ...api, decisions: 1 }], [], [decided(api, "Rate limiter", 3)])}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    await screen.findByRole("button", { name: /^Fix the Safari/ });
    fireEvent.click(screen.getByRole("radio", { name: "Decisions" }));
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fireEvent.click(await screen.findByRole("button", { name: "Copy DSL" }));
    expect((await screen.findByRole("status")).textContent).toBe("Copied.");
    expect(writeText.mock.calls[0]?.[0]).toBe('surface id="s"\n');
  });

  it("opens a past surface in a new session in its folder, or in the session shown last", async () => {
    const [api] = sessions as [PastSession];
    const start = vi.fn(async (_cwd: string) => "9");
    const onReopened = vi.fn();
    const openInLast = vi.fn(async (_message: string) => {});
    render(
      <HistoryView
        handoff={handoffFake()}
        history={fakeHistory([], [{ ...api, decisions: 1 }], [], [decided(api, "Rate limiter", 3)])}
        mac
        now={NOW}
        project={null}
        synced
        last={{ name: "Tidy up", open: openInLast }}
        start={start}
        onReopened={onReopened}
      />,
    );
    await screen.findByRole("button", { name: /^Fix the Safari/ });
    fireEvent.click(screen.getByRole("radio", { name: "Decisions" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open in “Tidy up”" }));
    const message = expect.stringMatching(
      /^Show this surface again with `surface_open`[\s\S]*```kdl\nsurface id="s"\n```$/,
    );
    expect(openInLast).toHaveBeenCalledWith(message);
    fireEvent.click(screen.getByRole("button", { name: "Open in a new session" }));
    await vi.waitFor(() => expect(onReopened).toHaveBeenLastCalledWith("9", message));
    expect(start).toHaveBeenCalledWith(api.cwd);
    start.mockRejectedValueOnce(new Error("The folder is gone"));
    fireEvent.click(screen.getByRole("button", { name: "Open in a new session" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't open the surface: The folder is gone");
    expect(onReopened).toHaveBeenCalledTimes(1);
  });

  it("lists the repository's sessions and decisions under This project, its worktrees' included", async () => {
    const [main, dots] = sessions as [PastSession, PastSession];
    const tree = { ...stored(3, "Settle the limiter", "/w/trees/limiter", 5, 0, 1), repository: main.cwd };
    render(
      <HistoryView
        handoff={handoffFake()}
        history={fakeHistory([], [main, tree, dots], [], [decided(tree, "Rate limiter", 6), decided(dots, "Shell", 7)])}
        mac
        now={NOW}
        project={tree.cwd}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("radio", { name: "This project" }));
    expect(names()).toEqual(["Fix the Safari export button", "Settle the limiter", "Rate limiter"]);
  });

  it("copies the command that goes on with the picked session in a terminal, quoting its folder", async () => {
    const writeText = vi.fn(async (_: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const history = fakeHistory();
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Back to CLI" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Copied. Paste it in a terminal to go on there."),
    );
    expect(writeText).toHaveBeenCalledWith(
      `cd '/Users/snuffish/Projects/kladler' && claude --resume ${sessions[0]?.sessionId}`,
    );
    const odd = { ...(sessions[1] as StoredSession), cwd: "/tmp/it's $HOME" };
    expect(cliCommand(odd)).toBe(`cd '/tmp/it'\\''s $HOME' && claude --resume ${odd.sessionId}`);
    writeText.mockRejectedValueOnce(new Error("Not allowed"));
    fireEvent.click(screen.getByRole("button", { name: "Back to CLI" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Couldn't copy the command: Not allowed"));
    // A command for a folder that can't come back would only fail in the terminal.
    writeText.mockClear();
    vi.mocked(history.bringBack).mockRejectedValueOnce(new Error("Its branch is gone"));
    fireEvent.click(screen.getByRole("button", { name: "Back to CLI" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Its branch is gone/));
    expect(history.bringBack).toHaveBeenCalledWith(sessions[0]?.sessionId);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("archives a session out of the list, shows it under Archived, and restores it", async () => {
    const history = fakeHistory();
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    await waitFor(() => expect(names()).toHaveLength(2));
    // No filter to pick while nothing is archived and no session is shown.
    expect(screen.queryByRole("radiogroup", { name: "Show" })).toBeNull();
    pointAt(screen.getByRole("button", { name: /Tidy the dotfiles/ }));
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(names()).toEqual(["Fix the Safari export button"]));
    expect(history.archive).toHaveBeenCalledWith(sessions[1]?.sessionId, true);
    fireEvent.click(screen.getByRole("radio", { name: "Archived" }));
    expect(names()).toEqual(["Tidy the dotfiles"]);
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    // Nothing archived is left, so History shows all again and the filter goes.
    await waitFor(() => expect(names()).toHaveLength(2));
    expect(screen.queryByRole("radio", { name: "Archived" })).toBeNull();
  });

  it("groups a plan's phase sessions under Plans, and its preview shows tokens by phase and opens the newest", async () => {
    const plan: PastPlan = {
      file: "docs/plan.md",
      path: "/Users/snuffish/Projects/kladler/docs/plan.md",
      cwd: "/Users/snuffish/Projects/kladler",
      title: "Checkout rewrite",
      phases: 5,
      ran: [
        {
          number: 1,
          name: "Map the cart",
          session: sessions[1]?.sessionId ?? "",
          tokens: 318_000,
          tokensError: null,
          handoff: null,
        },
        {
          number: 2,
          name: "Payment service",
          session: sessions[0]?.sessionId ?? "",
          tokens: 612_000,
          tokensError: null,
          handoff: null,
        },
        {
          number: 3,
          name: "Checkout UI",
          session: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a29",
          tokens: null,
          tokensError: "No transcript for session 0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a29",
          handoff: null,
        },
      ],
      error: null,
    };
    // An older plan, its phases run 30 hours ago in one session, lists after the plan whose phase 2 ran 2 hours ago.
    const older: PastPlan = {
      ...plan,
      path: "/Users/snuffish/dotfiles/plan.md",
      title: "Dotfiles",
      phases: 2,
      ran: [
        {
          number: 1,
          name: "Tidy",
          session: sessions[1]?.sessionId ?? "",
          tokens: 1000,
          tokensError: null,
          handoff: null,
        },
        {
          number: 2,
          name: "Link",
          session: sessions[1]?.sessionId ?? "",
          tokens: 1000,
          tokensError: null,
          handoff: null,
        },
      ],
    };
    const history = fakeHistory([], sessions, [], [], [older, plan]);
    const onReopened = vi.fn();
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={onReopened}
      />,
    );
    fireEvent.click(await screen.findByRole("radio", { name: "Plans" }));
    // Phase 3's transcript is gone, so it has no row and the plan opens phase 2.
    expect(names()).toEqual([
      "Checkout rewrite",
      "Phase 1 · Map the cart",
      "Phase 2 · Payment service",
      "Dotfiles",
      "Phase 1 · Tidy",
      "Phase 2 · Link",
    ]);
    // One session ran both of its phases, so its tokens count once.
    expect(screen.getByRole("button", { name: /Dotfiles/ }).textContent).toContain("2 of 2 phases · 1k tokens");
    expect(screen.getByRole("button", { name: /Checkout rewrite/ }).textContent).toContain(
      "Plan · docs/plan.md · 3 of 5 phases · 930k tokens",
    );
    const pane = screen.getByRole("complementary", { name: "Preview" });
    const bars = [...pane.querySelectorAll(".kd-history-tokens-row")].map((r) => r.textContent);
    expect(bars).toEqual([
      "Phase 1 · Map the cart318k",
      "Phase 2 · Payment service612k",
      "Phase 3 · Checkout UIunknown",
    ]);
    fireEvent.click(screen.getByRole("button", { name: /Open phase 2/ }));
    await waitFor(() => expect(history.reopen).toHaveBeenCalledWith(sessions[0]?.sessionId));
    expect(onReopened).toHaveBeenCalledWith("3");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "payment" } });
    expect(names()).toEqual(["Checkout rewrite", "Phase 1 · Map the cart", "Phase 2 · Payment service"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "tmux" } });
    expect(names()).toEqual([]);
  });

  it("shows a phase's handoff in its plan, previews it, finds its text, and opens, asks or starts again from it", async () => {
    const outline = {
      goal: "Ship checkout",
      done: "Payments",
      decisions: ["Idempotency key is made in the client"],
      didntWork: ["Mocking Stripe hid a currency bug"],
      next: ["Cart summary"],
      readFirst: [],
      questions: [],
    };
    const file = "/Users/snuffish/Projects/kladler/docs/handoffs/checkout-rewrite/1-to-2.md";
    const plan: PastPlan = {
      file: "docs/plan.md",
      path: "/Users/snuffish/Projects/kladler/docs/plan.md",
      cwd: "/Users/snuffish/Projects/kladler",
      title: "Checkout rewrite",
      phases: 3,
      ran: [
        {
          number: 1,
          name: "Map the cart",
          session: sessions[1]?.sessionId ?? "",
          tokens: 318_000,
          tokensError: null,
          handoff: { file, name: "docs/handoffs/checkout-rewrite/1-to-2.md", to: 2, tokens: 1600, outline },
        },
        {
          number: 2,
          name: "Payment service",
          session: sessions[0]?.sessionId ?? "",
          tokens: 14_000,
          tokensError: null,
          handoff: null,
        },
      ],
      error: null,
    };
    const history = fakeHistory([], sessions, [], [], [plan]);
    const handoff = handoffFake();
    const onReopened = vi.fn();
    render(
      <HistoryView
        handoff={handoff}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={onReopened}
      />,
    );
    fireEvent.click(await screen.findByRole("radio", { name: "Plans" }));
    expect(names()).toEqual([
      "Checkout rewrite",
      "Phase 1 · Map the cart",
      "Handoff 1 → 2",
      "Phase 2 · Payment service",
    ]);
    const row = screen.getByRole("button", { name: /Handoff 1 → 2/ });
    expect(row.textContent).toContain("1-to-2.md · 1.6k tokens");
    fireEvent.focus(row);
    const pane = screen.getByRole("complementary", { name: "Preview" });
    expect(pane.textContent).toContain("Read by phase 2's session as its first message.");
    expect([...pane.querySelectorAll(".kd-history-preview-head")].map((h) => h.textContent)).toEqual([
      "Decisions and why",
      "What didn't work",
      "Next: phase 2",
      "Tokens by phase",
    ]);

    fireEvent.click(screen.getByRole("button", { name: /Open phase 2/ }));
    await waitFor(() => expect(history.reopen).toHaveBeenLastCalledWith(sessions[0]?.sessionId));
    fireEvent.click(screen.getByRole("button", { name: "Reopen phase 1" }));
    await waitFor(() => expect(history.reopen).toHaveBeenLastCalledWith(sessions[1]?.sessionId));

    fireEvent.click(screen.getByRole("button", { name: "Ask phase 1" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "Question for phase 1" }), {
      target: { value: "Which errors can confirm() throw?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() =>
      expect(handoff.ask).toHaveBeenCalledWith(sessions[1]?.sessionId, "Which errors can confirm() throw?"),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Add to this chat" }));
    // The answer goes to the phase the handoff handed to.
    await waitFor(() =>
      expect(onReopened).toHaveBeenLastCalledWith("3", expect.stringContaining("Phase 1 answered: Three")),
    );

    fireEvent.click(screen.getByRole("button", { name: /Start again from this handoff/ }));
    await waitFor(() => expect(onReopened).toHaveBeenLastCalledWith("5", "Go on from the handoff."));
    expect(handoff.start).toHaveBeenCalledWith(file);
    fireEvent.keyDown(row, { key: "Enter", metaKey: true });
    await waitFor(() => expect(handoff.start).toHaveBeenCalledTimes(2));
    expect(history.continueFrom).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "currency bug" } });
    expect(names()).toContain("Handoff 1 → 2");
  });

  it("offers no Open for a next phase whose transcript is gone, and ⌘↵ on a handoff it can't read does nothing", async () => {
    const plan: PastPlan = {
      file: "docs/plan.md",
      path: "/Users/snuffish/Projects/kladler/docs/plan.md",
      cwd: "/Users/snuffish/Projects/kladler",
      title: "Checkout rewrite",
      phases: 2,
      ran: [
        {
          number: 1,
          name: "Map the cart",
          session: sessions[1]?.sessionId ?? "",
          tokens: 1000,
          tokensError: null,
          handoff: { file: "/gone/1-to-2.md", name: "1-to-2.md", error: "ENOENT: no such file" },
        },
        {
          number: 2,
          name: "Payment service",
          session: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a29",
          tokens: null,
          tokensError: null,
          handoff: null,
        },
      ],
      error: null,
    };
    const history = fakeHistory([], sessions, [], [], [plan]);
    const handoff = handoffFake();
    render(
      <HistoryView
        handoff={handoff}
        history={history}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("radio", { name: "Plans" }));
    const row = screen.getByRole("button", { name: /Handoff 1 → 2/ });
    fireEvent.focus(row);
    const pane = screen.getByRole("complementary", { name: "Preview" });
    expect(pane.textContent).toContain("Can't read the handoff: ENOENT: no such file");
    expect(screen.queryByRole("button", { name: /Open phase 2/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Start again/ })).toBeNull();
    fireEvent.keyDown(row, { key: "Enter", metaKey: true });
    expect(history.continueFrom).not.toHaveBeenCalled();
    expect(handoff.start).not.toHaveBeenCalled();
  });
});

describe("a row's menu", () => {
  const rightClick = (el: Element) => fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 });
  const item = (name: string) => screen.getByRole("menuitem", { name: new RegExp(`^${name}`) });
  const rowOf = async (title: string) =>
    (await screen.findByRole("button", { name: new RegExp(title) })).closest("div");
  const show = (history = fakeHistory(), onReopened = vi.fn(), synced = true) => {
    render(
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced={synced}
        start={vi.fn()}
        onReopened={onReopened}
      />,
    );
    return { history, onReopened };
  };

  it("is headed by the session's name and folder, and offers what the preview's buttons do", async () => {
    show();
    const row = await rowOf("Tidy the dotfiles");
    rightClick(row as Element);
    const menu = screen.getByRole("menu", { name: "Tidy the dotfiles" });
    expect(menu.querySelector(".kd-ctx-name")?.textContent).toBe("Tidy the dotfiles");
    expect(menu.querySelector(".kd-ctx-folder")?.textContent).toBe("~/dotfiles");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Reopen↵", "Continue in a new session⌘↵", "Back to CLI", "Archive"]);
    expect(row?.hasAttribute("data-open")).toBe(true);
  });

  it("shows a review by its pull request, and offers no way on that isn't its review", async () => {
    const review = stored(3, "!7 Take card payments", "/profile/pull-clones/shop/r1-pr-7", 1);
    const { history, onReopened } = show(
      fakeHistory(
        [],
        [
          { ...review, gitBranch: "HEAD", review: { where: "web @ feature/pay" } },
          {
            ...stored(4, "!9 Old one", "/profile/pull-clones/shop/r1-pr-9", 2),
            review: { where: "Pull request no longer in your inbox" },
          },
        ],
      ),
    );
    const row = (await rowOf("!7 Take card payments")) as Element;
    expect(row.textContent).toContain("web @ feature/pay");
    expect(row.textContent).not.toMatch(/r1-pr-7|HEAD/);
    // Its row in the sidebar starts with the pull request's icon too.
    expect(row.querySelector(".kd-history-name > svg")).toBeTruthy();
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "web @" } });
    expect(await rowOf("!7 Take card payments")).toBeTruthy();
    expect(screen.queryByText("!9 Old one")).toBeNull();
    fireEvent.change(search, { target: { value: "" } });
    expect((await rowOf("!9 Old one"))?.textContent).toContain("no longer in your inbox");
    const preview = screen.getByRole("complementary", { name: "Preview" });
    expect(
      within(preview)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Reopen↵", "Archive"]);
    rightClick(row);
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Reopen↵", "Archive"]);
    fireEvent.keyDown(row, { key: "Enter", metaKey: true });
    expect(history.continueFrom).not.toHaveBeenCalled();
    fireEvent.click(item("Reopen"));
    await waitFor(() => expect(onReopened).toHaveBeenCalledWith("3"));
    expect(history.reopen).toHaveBeenCalledWith(review.sessionId);
  });

  it("names the reviews again once Azure DevOps has synced", async () => {
    const review = stored(3, "!7 Take cards", "/profile/pull-clones/shop/r1-pr-7", 1);
    const history = fakeHistory([], [{ ...review, review: { where: "Azure DevOps hasn't synced yet" } }]);
    const view = (synced: boolean) => (
      <HistoryView
        handoff={handoffFake()}
        history={history}
        mac
        now={NOW}
        project={null}
        synced={synced}
        start={vi.fn()}
        onReopened={vi.fn()}
      />
    );
    const { rerender } = render(view(false));
    expect((await rowOf("!7 Take cards"))?.textContent).toContain("hasn't synced yet");
    history.list = vi.fn(async () => [{ ...review, review: { where: "web @ feature/pay" } }]);
    rerender(view(true));
    await waitFor(async () => expect((await rowOf("!7 Take cards"))?.textContent).toContain("web @ feature/pay"));
  });

  it("reopens and continues the row's own session, not the one the preview shows", async () => {
    const { history, onReopened } = show();
    const second = sessions[1]?.sessionId ?? "";
    rightClick((await rowOf("Tidy the dotfiles")) as Element);
    fireEvent.click(item("Reopen"));
    await waitFor(() => expect(onReopened).toHaveBeenCalledWith("3"));
    expect(history.reopen).toHaveBeenCalledWith(second);
    rightClick((await rowOf("Tidy the dotfiles")) as Element);
    fireEvent.click(item("Continue in a new session"));
    await waitFor(() => expect(onReopened).toHaveBeenLastCalledWith("4"));
    expect(history.continueFrom).toHaveBeenCalledWith(second);
  });

  it("copies the CLI command, and says when it couldn't", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    show();
    rightClick((await rowOf("Tidy the dotfiles")) as Element);
    fireEvent.click(item("Back to CLI"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(cliCommand(sessions[1] as PastSession)));
    expect((await screen.findByRole("status")).textContent).toBe("Copied. Paste it in a terminal to go on there.");
    writeText.mockRejectedValueOnce(new Error("denied"));
    rightClick((await rowOf("Tidy the dotfiles")) as Element);
    fireEvent.click(item("Back to CLI"));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't copy the command: denied");
    vi.unstubAllGlobals();
  });

  it("archives the row's session, and restores it from the Archived filter", async () => {
    const { history } = show();
    rightClick((await rowOf("Tidy the dotfiles")) as Element);
    fireEvent.click(item("Archive"));
    await waitFor(() => expect(names()).toEqual(["Fix the Safari export button"]));
    expect(history.archive).toHaveBeenCalledWith(sessions[1]?.sessionId, true);
    fireEvent.click(await screen.findByRole("radio", { name: "Archived" }));
    rightClick((await rowOf("Tidy the dotfiles")) as Element);
    fireEvent.click(item("Restore"));
    await waitFor(() => expect(history.archive).toHaveBeenLastCalledWith(sessions[1]?.sessionId, false));
  });

  it("opens for the focused row on ⇧F10", async () => {
    show();
    const button = await screen.findByRole("button", { name: /Tidy the dotfiles/ });
    button.focus();
    act(() => void fireEvent.contextMenu(button));
    expect(screen.getByRole("menu", { name: "Tidy the dotfiles" })).toBeTruthy();
  });
});

describe("the width of History's list", () => {
  const show = async (width: number) => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(width);
    onTestFinished(() => {
      vi.restoreAllMocks();
      localStorage.clear();
    });
    render(
      <HistoryView
        handoff={handoffFake()}
        history={fakeHistory()}
        mac
        now={NOW}
        project={null}
        synced
        start={vi.fn()}
        onReopened={vi.fn()}
      />,
    );
    await waitFor(() => expect(names()).toHaveLength(2));
    const divider = screen.getByRole("separator", { name: /Resize history list/ });
    divider.setPointerCapture = vi.fn();
    const drag = (by: number) => {
      fireEvent.pointerDown(divider, { clientX: 0 });
      fireEvent.pointerMove(divider, { clientX: by });
      fireEvent.pointerUp(divider, { clientX: by });
    };
    const list = () => screen.getByRole("region", { name: "History" }).style.getPropertyValue("--history-list");
    return { divider, drag, list };
  };

  it("starts at a third of a wide view and at least a dialog", async () => {
    expect((await show(1200)).list()).toBe("560px");
    cleanup();
    expect((await show(2400)).list()).toBe("800px");
  });

  it("leaves the list and the preview 400px each, is kept, and goes back on a double-click", async () => {
    const { drag, list } = await show(1200);
    drag(-900);
    expect(list()).toBe("400px");
    drag(900);
    expect(list()).toBe("800px");
    cleanup();
    const again = await show(1200);
    expect(again.list()).toBe("800px");
    fireEvent.doubleClick(again.divider);
    expect(again.list()).toBe("560px");
  });
});
