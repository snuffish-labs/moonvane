// @vitest-environment jsdom

import type { Discussion, ExplainedBuild, NewComment } from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { type ReactElement, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FeedbackView } from "../../../src/renderer/feedback/FeedbackView.js";
import {
  type AskedInChat,
  type Counted,
  type Entry,
  type PastAsk,
  quickSurfaceReply,
  summaryOf,
  type Waiting,
} from "../../../src/shared/cards.js";
import {
  askedEntry,
  buildEntry,
  cloudEntries,
  commentEntries,
  decidedEntry,
  mentionEntry,
  planEntry,
  pushEntry,
  stuckEntry,
} from "../../../src/shared/entries.js";
import "../../helpers/setup-ui-sdk.js";
import { Earlier } from "../../../src/renderer/needs-you/Earlier.js";
import { NeedsYou as View } from "../../../src/renderer/needs-you/NeedsYou.js";
import { useOutbox } from "../../../src/renderer/needs-you/outbox.js";
import { NEEDS_YOU_START, type NeedsYouAt } from "../../../src/renderer/needs-you/place.js";
import { narrowTo } from "../../../src/renderer/places/narrowed.js";
import { chatOf, type Go } from "../../../src/renderer/window/route.js";
import { DEFAULT_KEYS, type ShortcutId } from "../../../src/shared/default-keys.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";

afterEach(cleanup);

const NOW = Date.UTC(2026, 11, 16, 12);

const trust: Waiting = {
  sessionId: "1",
  since: NOW - 120_000,
  card: {
    id: "t",
    kind: "trust",
    cwd: "/r",
    settings: { files: [".claude/settings.json"], hooks: [], mcpServers: [], unreadable: [] },
  },
};
const approval: Waiting = {
  sessionId: "2",
  since: NOW - 120_000,
  card: { id: "a", kind: "approval", tool: "Bash", detail: "ls", rule: null },
};
const question: Waiting = {
  sessionId: "3",
  since: NOW - 120_000,
  card: {
    id: "q",
    kind: "question",
    questions: [{ question: "Which page first?", header: "Page", multiSelect: false, options: [] }],
  },
};
const name = (id: string) => `session ${id}`;
/** What the keys at the view's foot say. */
const foot = () => [...document.querySelectorAll(".kd-keys-bar-hints > span")].map((h) => h.textContent);
/** The open entry, with the bar of its buttons under it. */
const reading = () => within(document.querySelector<HTMLElement>(".kd-needs-read") as HTMLElement);
/** The bar's buttons, from the left. */
const bar = () => [...document.querySelectorAll(".kd-needs-foot .kd-button")].map((b) => b.textContent);
/** What the rows of a group say, or of the whole list. */
const rows = (group = "") =>
  [...document.querySelectorAll(`.kd-needs-list ${group} .kd-needs-row`)].map((row) => row.textContent);
/** The session as you left it. */
const to = (id: string) => ({ view: "session", id });

type ViewProps = Parameters<typeof View>[0];

/** Needs you with the chip held as the window holds it; `onOpen` hears which card is to open, and `open` opens it. */
function NeedsYou({
  open,
  onOpen,
  ...props
}: Pick<ViewProps, "queue" | "sending" | "said" | "sessionName" | "answer" | "undo"> &
  Partial<ViewProps> & { open: string | null; onOpen: (card: string | null) => void }) {
  const [filter, setFilter] = useState<NeedsYouAt["filter"]>(NEEDS_YOU_START.filter);
  const at = { open, filter };
  return (
    <View
      go={() => undefined}
      onHandOff={() => undefined}
      onNewSession={() => undefined}
      mac
      wrap={false}
      buildsTrouble={null}
      onFix={() => undefined}
      onNotNow={() => undefined}
      onOpenComment={() => undefined}
      repositoryOf={() => null}
      onOpenMentioned={() => undefined}
      picture={async () => ""}
      about={() => null}
      onOpenCloud={() => undefined}
      earlier={[]}
      onReopen={() => undefined}
      around={async () => ({ before: [], after: [] })}
      {...props}
      now={NOW}
      at={at}
      onAt={(change) => {
        const to = change(at);
        setFilter(to.filter);
        if (to.open !== open) onOpen(to.open);
      }}
    />
  );
}

function view(queue: Waiting[], sending: Waiting[] = []) {
  const props = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), go: vi.fn() };
  render(<NeedsYou queue={queue} sending={sending} said="" open={null} sessionName={name} {...props} />);
  return props;
}

describe("Needs you", () => {
  it("asks Hand off or compact? for a held compact, and Hand off opens that session's handoff sheet", () => {
    const held: Waiting = { sessionId: "4", since: NOW - 60_000, card: { id: "c", kind: "compact" } };
    const onHandOff = vi.fn();
    const answer = vi.fn();
    render(
      <NeedsYou
        queue={[held]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={vi.fn()}
        answer={answer}
        undo={vi.fn()}
        onHandOff={onHandOff}
      />,
    );
    expect(reading().getByText("Hand off or compact?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Write handoff/ }));
    expect(answer).toHaveBeenCalledWith(held, { compact: false });
    expect(onHandOff).toHaveBeenCalledWith("4");
  });

  it("lists a coordinator's proposal under Approvals, with the sessions it starts, Open, Skip and Start", () => {
    const proposal: Waiting = {
      sessionId: "5",
      since: NOW - 60_000,
      card: {
        ...{ id: "p", kind: "proposal", mode: null, model: null },
        sessions: [
          {
            folder: "/work/shop-web",
            name: "#4211 Date filter",
            brief: "Fix it.",
            branch: "lanes/4211",
            owns: "reports/filters",
          },
        ],
      },
    };
    const { answer, onOpen } = view([proposal, question]);
    expect(reading().getByText(/^Proposal · session 5$/)).toBeTruthy();
    expect(reading().getByText("Fix it.", { exact: false }).textContent).toContain("#4211 Date filter");
    expect(screen.getByRole("region", { name: "Start 1 session?" })).toBeTruthy();
    expect(bar()).toEqual(["Open↵", "SkipS", "Edit a briefE", "Start 1 session⌘↵"]);
    expect(screen.queryByRole("button", { name: /Deny/ })).toBeNull();
    expect(screen.getByText("edit a brief")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Skip/ }));
    expect(onOpen).toHaveBeenLastCalledWith("q");
    fireEvent.click(reading().getByRole("button", { name: /^Start 1 session/ }));
    expect(answer).toHaveBeenCalledWith(proposal, { start: ["Fix it."] });
    fireEvent.click(screen.getByRole("radio", { name: "Approvals 1" }));
    expect(screen.getByRole("region", { name: "Start 1 session?" })).toBeTruthy();
  });

  it("doesn't let a double-click on Allow answer the card that opens next, whose Allow stands in the same place", () => {
    vi.setSystemTime(NOW);
    const next: Waiting = { ...approval, sessionId: "3", card: { ...approval.card, id: "a2" } };
    const props = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), sending: [], said: "", sessionName: name };
    const { rerender } = render(<NeedsYou queue={[approval, next]} open="a" {...props} />);
    const allow = (detail: number) => fireEvent.click(screen.getByRole("button", { name: /^Allow/ }), { detail });
    vi.setSystemTime(NOW + 1000);
    allow(1);
    rerender(<NeedsYou queue={[next]} open="a2" {...props} />);
    allow(2);
    expect(props.answer.mock.calls).toEqual([[approval, { decision: "allow" }]]);
    vi.setSystemTime(NOW + 1500);
    allow(1);
    expect(props.answer).toHaveBeenLastCalledWith(next, { decision: "allow" });
    vi.useRealTimers();
  });

  it("gives ↵ to the open card once you clicked its row", () => {
    const { onOpen, go } = view([question, approval]);
    const row = screen.getByRole("button", { name: /^Which page first/ });
    row.focus();
    fireEvent.click(row);
    expect(onOpen).toHaveBeenCalledWith("q");
    expect(document.activeElement?.className).toBe("kd-needs-open");
    fireEvent.keyDown(document.activeElement as Element, { key: "Enter" });
    expect(go).toHaveBeenCalledExactlyOnceWith(to("3"));
  });

  it("says how the sessions' cards are ordered on their heading", () => {
    const props = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), said: "", open: null, sessionName: name };
    const { rerender } = render(<NeedsYou queue={[trust]} sending={[]} order="least-sure" {...props} />);
    expect(screen.getByRole("heading", { name: /^Your sessions/ }).title).toBe("least sure first, then oldest");
    rerender(<NeedsYou queue={[trust]} sending={[]} order="oldest" {...props} />);
    expect(screen.getByRole("heading", { name: /^Your sessions/ }).title).toBe("oldest first");
  });

  it("says how many wait in other places, shows them, and leaves the shown place's name off its rows", () => {
    const place = { id: "github.com/harbor/web", name: "harbor/web" };
    narrowTo(place);
    const props = {
      sending: [],
      said: "",
      open: null,
      sessionName: name,
      onOpen: vi.fn(),
      answer: vi.fn(),
      undo: vi.fn(),
    };
    const comment = { id: 1, author: { name: "Mira K." }, text: "Which?", created: new Date(NOW).toISOString() };
    const about = { organization: "harbor/web", id: 7, title: "Zoom", comments: [], comment } as unknown as Discussion;
    const mention = (project: string) => mentionEntry({ ...about, project });
    const { rerender } = render(<NeedsYou queue={[mention("web")]} only={place} elsewhere={4} {...props} />);
    expect(document.querySelector(".kd-needs-card-head")?.textContent).not.toContain("web");
    expect(screen.getByText("4 more wait in other places")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show them" }));
    expect(localStorage.getItem("moonvane.place")).toBeNull();
    // A project's repositories still say which they are.
    rerender(<NeedsYou queue={[mention("api")]} only={place} elsewhere={1} {...props} />);
    expect(document.querySelector(".kd-needs-card-head")?.textContent).toContain("api ·");
    expect(screen.getByText("1 more waits in another place")).toBeTruthy();
    rerender(<NeedsYou queue={[]} only={place} elsewhere={4} {...props} />);
    expect(screen.getByText("Nothing in harbor/web needs you. 4 wait in other places.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show them" })).toBeNull();
    expect(screen.getByRole("button", { name: "Show everywhere" })).toBeTruthy();
    rerender(<NeedsYou queue={[]} only={place} elsewhere={0} {...props} />);
    expect(screen.getByText(/^Nothing needs you. Questions/)).toBeTruthy();
  });

  it("opens the oldest card beside the list, and another from its row", () => {
    const { onOpen } = view([trust, approval]);
    expect(screen.getByRole("region", { name: "Load this folder's settings?" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Approve Bash?" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Approve.*session 2/ }));
    expect(onOpen).toHaveBeenCalledWith("a");
    fireEvent.click(screen.getByRole("button", { name: /Skip/ }));
    expect(onOpen).toHaveBeenLastCalledWith("a");
  });

  it("puts an answer in the outbox", () => {
    const { answer } = view([trust]);
    fireEvent.click(screen.getByRole("button", { name: /Trust and load/ }));
    expect(answer).toHaveBeenCalledWith(trust, { trusted: true });
  });

  it("folds an answer in the outbox to a Held row that Undo or U takes back", () => {
    const { undo } = view([approval], [trust]);
    expect(screen.getByText("Held · session 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    fireEvent.keyDown(window, { key: "u" });
    expect(undo.mock.calls).toEqual([["t"], ["t"]]);
  });

  it("undoes with U from the sidebar too, whose rows keep J and K", () => {
    const { undo } = view([approval], [trust]);
    const sidebar = document.body.appendChild(document.createElement("nav"));
    sidebar.setAttribute("data-nav-list", "");
    fireEvent.keyDown(sidebar, { key: "u" });
    sidebar.remove();
    expect(undo).toHaveBeenCalledExactlyOnceWith("t");
  });

  it("leaves U to a sheet open over it, and ignores a held U", () => {
    const undo = vi.fn();
    const props = { onOpen: vi.fn(), answer: vi.fn(), undo, said: "", open: null, sessionName: name };
    const { rerender } = render(<NeedsYou queue={[]} sending={[trust]} covered {...props} />);
    fireEvent.keyDown(window, { key: "u" });
    rerender(<NeedsYou queue={[]} sending={[trust]} {...props} />);
    fireEvent.keyDown(window, { key: "u", repeat: true });
    expect(undo).not.toHaveBeenCalled();
  });

  it("narrows the cards with the filter chips, each with its count", () => {
    const { onOpen } = view([trust, question, approval]);
    expect(screen.getByRole("radio", { name: "All 3" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Questions 1" }));
    expect(reading().getByText("Which page first?")).toBeTruthy();
    expect(rows()).toEqual(["Which page first?2m0 optionsQuestionsession 3"]);
    expect(screen.queryByRole("button", { name: /Skip/ })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Approvals 2" }));
    fireEvent.click(screen.getByRole("button", { name: /Skip/ }));
    expect(onOpen).toHaveBeenLastCalledWith("a");
  });

  it("counts a coordinator's own question as a question, with the coordinator in its head", () => {
    const own: Waiting = { ...question, card: { ...question.card, coordinator: true } as Waiting["card"] };
    const props = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), said: "", open: null, sending: [] };
    render(<NeedsYou queue={[own]} sessionName={() => "Coordinator · shop-web"} {...props} />);
    expect(screen.getByRole("radio", { name: "Questions 1" })).toBeTruthy();
    expect(document.querySelector(".kd-needs-card-head")?.textContent).toContain("Question · Coordinator · shop-web");
  });

  it("focuses the filter chips on /", () => {
    view([approval]);
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "All 1" }));
  });

  it("says when the filter hides every card", () => {
    view([approval]);
    fireEvent.click(screen.getByRole("radio", { name: "Questions 0" }));
    expect(screen.getByText("Nothing here. 1 waiting under All.")).toBeTruthy();
  });

  it("opens the next card on J, the previous on K, and skips round on S, but not while typing", () => {
    const onOpen = vi.fn();
    const props = { onOpen, answer: vi.fn(), undo: vi.fn(), sending: [], said: "", sessionName: name };
    render(<NeedsYou queue={[trust, question, approval]} open="a" {...props} />);
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.keyDown(window, { key: "k" });
    fireEvent.keyDown(window, { key: "s" });
    const field = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(field, { key: "k" });
    // A focused option takes no text, so its keys are still shortcuts.
    const option = document.body.appendChild(Object.assign(document.createElement("input"), { type: "radio" }));
    fireEvent.keyDown(option, { key: "s" });
    // In the sidebar's list, j and k walk its rows instead.
    const sidebar = document.body.appendChild(document.createElement("nav"));
    sidebar.dataset.navList = "button";
    fireEvent.keyDown(sidebar.appendChild(document.createElement("button")), { key: "j" });
    expect(onOpen.mock.calls).toEqual([["q"], ["t"], ["t"]]);
  });

  it.each([
    ["allows an approval", approval, { decision: "allow" }],
    ["trusts a folder", trust, { trusted: true }],
  ] as const)("%s with ⌘↵ from anywhere in the window, but not held or on a card just shown", (_, item, answered) => {
    vi.setSystemTime(NOW);
    const { answer } = view([item]);
    expect(screen.getByRole("button", { name: /^(Allow|Trust and load)/ }).textContent).toContain("⌘↵");
    fireEvent.keyDown(document.body, { key: "Enter", metaKey: true });
    vi.setSystemTime(NOW + 500);
    fireEvent.keyDown(document.body, { key: "Enter", metaKey: true, repeat: true });
    expect(answer).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Enter", metaKey: true });
    expect(answer.mock.calls).toEqual([[item, answered]]);
    vi.useRealTimers();
  });

  it("doesn't allow with ⌘↵ while a note says why it is denied, where it denies", () => {
    const { answer } = view([approval]);
    fireEvent.click(screen.getByRole("button", { name: "Deny…" }));
    fireEvent.keyDown(screen.getByLabelText("Why, or what to do instead"), { key: "Enter", metaKey: true });
    expect(answer.mock.calls).toEqual([[approval, { decision: "deny", note: "" }]]);
  });

  it("brings the row of the card that J, K or S opens into sight, and shows the card from its top", () => {
    const seen: string[] = [];
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      seen.push(this.id);
    });
    const props = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), sending: [], said: "", sessionName: name };
    const { rerender } = render(<NeedsYou queue={[trust, question, approval]} open="a" {...props} />);
    const card = document.querySelector(".kd-needs-open") as HTMLElement;
    card.scrollTop = 300;
    rerender(<NeedsYou queue={[trust, question, approval]} open="q" {...props} />);
    expect([seen, scrolled.mock.lastCall]).toEqual([["kd-needs-a", "kd-needs-q"], [{ block: "nearest" }]]);
    expect(document.querySelector('[aria-current="true"]')?.id).toBe("kd-needs-q");
    expect(card.textContent).toContain("Which page first?");
    expect(card.scrollTop).toBe(0);
    scrolled.mockRestore();
  });

  it("names what each card asks for and how long it has waited, and lists the keys at the foot", () => {
    view([trust, { ...question, since: NOW - 3 * 3_600_000 }]);
    expect(screen.getByText("Trust · session 1").nextElementSibling?.textContent).toBe("2m");
    expect(rows()).toEqual([
      "Load this folder's settings?2m.claude/settings.jsonTrustsession 1",
      "Which page first?3h0 optionsQuestionsession 3",
    ]);
    expect(bar()).toEqual(["Open↵", "SkipS", "User settings only", "Trust and load⌘↵"]);
    expect(foot()).toEqual(["JKmove", "⌘↵trust and load", "↵open session", "Sskip"]);
  });

  it("lists a surface that waits under Surfaces, and opens its session from the card or with Enter, as a question does", () => {
    const shot: Waiting = {
      sessionId: "4",
      since: NOW - 11 * 60_000,
      card: {
        ...{ kind: "surface", id: "sc", title: "Account header", slot: "stage", asker: "Main" },
        ...{ confidence: "medium", recommended: null, choices: [], multi: false, openedAt: 0 },
      },
    };
    const go = vi.fn();
    render(
      <NeedsYou
        queue={[question, shot]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={vi.fn()}
        answer={vi.fn()}
        undo={vi.fn()}
        go={go}
      />,
    );
    expect(screen.getByRole("button", { name: /^Account header\s*11m.*Surface\s*session 4$/ })).toBeTruthy();
    // ↵ opens the open card's session, a question's too; on a button it stays the button's.
    fireEvent.keyDown(screen.getByRole("button", { name: /^Answer/ }), { key: "Enter" });
    expect(go).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go.mock.calls).toEqual([[to("3")]]);
    fireEvent.click(screen.getByRole("button", { name: /^Open/ }));
    expect(go.mock.calls).toEqual([[to("3")], [to("3")]]);
    fireEvent.click(screen.getByRole("radio", { name: "Surfaces 1" }));
    const card = screen.getByRole("region", { name: "Account header" });
    expect(card.textContent).toContain("Main · medium confidence");
    expect(screen.getByText("Surface · session 4").nextElementSibling?.textContent).toBe("11m");
    fireEvent.click(screen.getByRole("button", { name: /^Open in session/ }));
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go.mock.calls).toEqual(["3", "3", "4", "4"].map((id) => [to(id)]));
  });

  // Issue 717: long titles wrapped inside fixed-height buttons, " (Recommended)" on the end, beside a second primary.
  it("lists a surface's choices as rows, says which is recommended under its title, and picks on a click or 1–9, but not under a sheet", () => {
    const surface = {
      sessionId: "5",
      since: NOW - 3 * 60_000,
      card: {
        kind: "surface",
        id: "pr",
        title: "PR !19654 – reviewer feedback",
        slot: "stage",
        asker: "Main",
        confidence: "medium",
        recommended: "b",
        choices: [
          { id: "b", title: "Path B: merge as pilot, uploads as follow-up" },
          { id: "a", title: "Path A: build uploads in this PR" },
        ],
        multi: false,
        openedAt: 0,
      },
    } satisfies Waiting;
    const { answer } = view([surface]);
    const card = screen.getByRole("region", { name: "PR !19654 – reviewer feedback" });
    const pick = screen.getByRole("button", {
      name: /^Path B: merge as pilot, uploads as follow-up\s*Recommended\s*1$/,
    });
    expect(screen.getAllByText("Recommended")).toHaveLength(1);
    expect(card.textContent).not.toContain("(Recommended)");
    // One primary per card: Accept recommended.
    expect([...document.querySelectorAll("[data-variant=primary]")].map((b) => b.textContent)).toEqual([
      "Accept recommended⇧R",
    ]);
    fireEvent.click(pick);
    const sheet = render(<div role="dialog" />);
    fireEvent.keyDown(window, { key: "1" });
    sheet.unmount();
    fireEvent.keyDown(window, { key: "2" });
    expect(answer.mock.calls).toEqual([
      [surface, { surfaceReply: quickSurfaceReply("pr", "b") }],
      [surface, { surfaceReply: quickSurfaceReply("pr", "a") }],
    ]);

    // One press is a whole answer only when you pick one.
    cleanup();
    const several = { ...surface, card: { ...surface.card, multi: true } };
    const { answer: answerSeveral, go } = view([several]);
    expect(screen.getByText("You can pick more than one, in its session.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Path/ })).toBeNull();
    fireEvent.keyDown(window, { key: "2" });
    expect(answerSeveral).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Open in session/ }));
    expect(go).toHaveBeenCalledExactlyOnceWith(to("5"));
    fireEvent.keyDown(window, { key: "R", shiftKey: true });
    expect(answerSeveral).toHaveBeenCalledExactlyOnceWith(several, { surfaceReply: quickSurfaceReply("pr", "b") });
  });

  it("says when nothing waits, and offers New session to start one", () => {
    const onNewSession = vi.fn();
    render(
      <NeedsYou
        queue={[]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={vi.fn()}
        answer={vi.fn()}
        undo={vi.fn()}
        onNewSession={onNewSession}
      />,
    );
    expect(screen.getByText(/Nothing needs you/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New session⌘N" }));
    expect(onNewSession).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /Skip/ })).toBeNull();
    expect(foot()).toEqual([]);
    expect(screen.getByRole("button", { name: "⇧F1help" })).toBeTruthy();
  });

  const past = (id: string, kind: PastAsk["kind"], claudeSession: string | null): PastAsk => ({
    id,
    kind,
    asked: kind === "approval" ? "Approve Bash?" : "Which layout?",
    outcome: kind === "approval" ? "denied" : "answered",
    said: kind === "approval" ? "use a temp dir" : "Rail right",
    sessionName: "kladler",
    cwd: "/Users/me/kladler",
    claudeSession,
    since: NOW - 120_000,
    at: NOW - 60_000,
  });

  /** Needs you with Earlier under `queue`, which holds what is open as the window does. */
  function withEarlier(earlier: PastAsk[], queue: Waiting[] = [], more: Partial<ViewProps> = {}) {
    const spies = { answer: vi.fn(), undo: vi.fn(), go: vi.fn(), onReopen: vi.fn() };
    const shown = { earlier, ...spies, ...more };
    const { rerender } = render(<Held queue={queue} {...shown} />);
    return { ...spies, waits: (queue: Waiting[]) => rerender(<Held queue={queue} {...shown} />) };
  }
  const earlierRows = () => [
    ...screen.getByRole("region", { name: "Earlier" }).querySelectorAll<HTMLButtonElement>(".kd-needs-row"),
  ];
  const openRow = () => document.querySelector(".kd-needs-row[aria-current]");

  it("lists the asks that left under Earlier, narrowed by the chips", () => {
    withEarlier([
      past("q", "question", "c1"),
      past("a", "approval", "c2"),
      past("t", "trust", null),
      past("s", "screen", "c3"),
    ]);
    // Nothing waits, so the empty state still says so, with Earlier below it.
    expect(screen.getByText(/Nothing needs you/)).toBeTruthy();
    const asks = () => earlierRows().map((b) => b.textContent);
    const answered = "Which layout?1mAnswered: Rail right · kladler";
    expect(asks()).toEqual([answered, "Approve Bash?1mDenied: use a temp dir · kladler", answered, answered]);
    fireEvent.click(screen.getByRole("radio", { name: /Questions/ }));
    expect(asks()).toEqual([answered]);
    fireEvent.click(screen.getByRole("radio", { name: /Surfaces/ }));
    expect(asks()).toEqual([answered]);
  });

  it("shows an earlier ask on one click, and opens its session on a double-click and ↵ (EL2)", async () => {
    const { onReopen, answer, waits } = withEarlier(
      [past("q", "question", "c1"), past("a", "approval", "c2")],
      [question],
    );
    const row = () => earlierRows()[1] as HTMLElement;
    fireEvent.click(row(), { detail: 1 });
    expect(onReopen).not.toHaveBeenCalled();
    expect(openRow()).toBe(row());
    await reading().findByText("You denied it");
    expect(document.querySelector(".kd-needs-entry")?.textContent).toContain(
      "Approve · kladler1mApprove Bash?You denied ituse a temp dir",
    );
    expect(document.querySelector(".kd-needs-entry")?.textContent).toMatch(/asked \d.* · denied \d.* · ~\/kladler/);
    expect(foot()).toEqual(["JKmove", "↵open session"]);
    // It stays open when a card comes, whose keys answer nothing that doesn't show.
    waits([question, approval]);
    expect(openRow()).toBe(row());
    for (const key of ["1", "s"]) fireEvent.keyDown(document.body, { key });
    fireEvent.keyDown(document.body, { key: "Enter", metaKey: true });
    expect(answer).not.toHaveBeenCalled();
    expect(openRow()).toBe(row());

    fireEvent.doubleClick(row());
    fireEvent.keyDown(document.body, { key: "Enter" });
    fireEvent.click(reading().getByRole("button", { name: "Open session↵" }));
    // ↵ on the row itself clicks it without a pointer.
    fireEvent.click(row(), { detail: 0 });
    expect(onReopen.mock.calls).toEqual([["c2"], ["c2"], ["c2"], ["c2"]]);
  });

  it("goes where a waiting card is answered on a double-click on its row (EL2)", () => {
    const { go } = withEarlier([], [question, approval]);
    const row = screen.getByRole("button", { name: /Approve Bash/ });
    fireEvent.click(row, { detail: 1 });
    expect(go).not.toHaveBeenCalled();
    fireEvent.doubleClick(row);
    expect(go).toHaveBeenCalledExactlyOnceWith(to("2"));
  });

  it("forgets an earlier ask once a chip hides it (EL2)", () => {
    withEarlier([past("q", "question", "c1")], [approval]);
    fireEvent.click(earlierRows()[0] as HTMLElement, { detail: 1 });
    expect(openRow()).toBe(earlierRows()[0]);
    fireEvent.click(screen.getByRole("radio", { name: /Approvals/ }));
    fireEvent.click(screen.getByRole("radio", { name: /All/ }));
    expect(openRow()?.textContent).toContain("Approve Bash?");
    expect(openRow()).not.toBe(earlierRows()[0]);
  });

  it("goes on into Earlier with J, and back with K, with the focus along from a row (EL2)", () => {
    withEarlier([past("q", "question", "c1"), past("a", "approval", "c2")], [question]);
    const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
    press("j");
    expect(openRow()).toBe(earlierRows()[0]);
    press("h");
    expect(document.activeElement).toBe(earlierRows()[0]);
    press("j");
    press("j");
    expect(document.activeElement).toBe(earlierRows()[1]);
    expect(openRow()).toBe(earlierRows()[1]);
    press("k");
    press("k");
    expect(openRow()?.textContent).toContain("Which page first?");
    expect(document.activeElement).toBe(openRow());
  });

  it("reads an ask without a session to open, and says why it can't be opened (EL2)", async () => {
    const around = vi.fn(async () => ({ before: [], after: [] }));
    const { onReopen } = withEarlier([past("t", "trust", null)], [], { around });
    // With nothing waiting, J goes to the first of Earlier.
    fireEvent.keyDown(document.body, { key: "j" });
    expect(await reading().findByText("Rail right")).toBeTruthy();
    expect(reading().getByText("Its session ended before it had a conversation to open.")).toBeTruthy();
    expect(foot()).toEqual([]);
    fireEvent.keyDown(document.body, { key: "Enter" });
    fireEvent.doubleClick(earlierRows()[0] as HTMLElement);
    expect(onReopen).not.toHaveBeenCalled();
    expect(around).not.toHaveBeenCalled();
  });

  it("puts what was said around an earlier ask under its answer, or why that can't be read (EL2)", async () => {
    const around = vi
      .fn<ViewProps["around"]>()
      .mockResolvedValueOnce({
        before: [
          { role: "user", text: "Show why a refund failed:\n# in __the__ list" },
          { role: "assistant", text: "The list has room in **two** places." },
        ],
        after: [{ role: "assistant", text: "Under the row it is." }],
      })
      .mockRejectedValueOnce(new Error("no such file"));
    withEarlier([past("q", "question", "c1"), past("a", "approval", "c2")], [], { around });
    fireEvent.click(earlierRows()[0] as HTMLElement, { detail: 1 });
    expect(await reading().findByText("Reading the conversation…")).toBeTruthy();
    expect((await screen.findByRole("region", { name: "Before it" })).textContent).toBe(
      "Before itYouShow why a refund failed:\n# in __the__ listClaudeThe list has room in two places.",
    );
    expect(screen.getByRole("region", { name: "After it" }).textContent).toBe("After itClaudeUnder the row it is.");
    expect(around).toHaveBeenCalledExactlyOnceWith("c1", NOW - 120_000, NOW - 60_000);
    fireEvent.click(earlierRows()[1] as HTMLElement, { detail: 1 });
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read the conversation: no such file");
  });

  it("steps the chips with ⇥ and ⇧⇥ from the open card and the chips, going round (EL3)", () => {
    view([trust, approval, question]);
    const picked = () => screen.getAllByRole("radio").find((r) => r.getAttribute("aria-checked") === "true");
    const tab = (init = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab", ...init });
    document.querySelector<HTMLElement>(".kd-needs-open")?.focus();
    // `fireEvent` says false when the browser doesn't get to move the focus.
    expect(tab()).toBe(false);
    expect(picked()?.parentElement?.textContent).toBe("Questions 1");
    tab();
    expect(picked()?.parentElement?.textContent).toBe("Approvals 2");
    tab({ shiftKey: true });
    tab({ shiftKey: true });
    tab({ shiftKey: true });
    expect(picked()?.parentElement?.textContent).toBe("Cloud 0");
    // On a chip the focus goes along.
    act(() => picked()?.focus());
    tab();
    expect(document.activeElement).toBe(picked());
    expect(picked()?.parentElement?.textContent).toBe("All 3");
    expect(tab({ ctrlKey: true })).toBe(true);
  });

  it("goes into the open card with L, where ⇥ goes through its controls, and back to its row with H (EL3)", () => {
    const { onOpen } = view([trust, approval]);
    const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
    document.querySelector<HTMLElement>(".kd-needs-open")?.focus();
    press("l");
    const first = document.activeElement;
    expect(first?.closest(".kd-needs-read")).toBeTruthy();
    expect(first?.matches("button, input, a, [tabindex='0']:not(.kd-needs-open)")).toBe(true);
    expect(press("Tab")).toBe(true);
    expect(screen.getByRole("radio", { name: "All 2" }).getAttribute("aria-checked")).toBe("true");
    press("h");
    expect(document.activeElement?.id).toBe(`kd-needs-${trust.card.id}`);
    // The rows of what waits are the way on to Earlier, so ⇥ goes over them.
    expect(press("Tab")).toBe(true);
    press("j");
    expect(onOpen).toHaveBeenCalledWith(approval.card.id);
    expect(document.activeElement?.id).toBe(`kd-needs-${approval.card.id}`);
  });

  it("keeps the focus on the open card when ⇥ goes past a chip with nothing under it (EL3)", () => {
    view([approval]);
    const open = () => document.querySelector<HTMLElement>(".kd-needs-open");
    open()?.focus();
    fireEvent.keyDown(open() as HTMLElement, { key: "Tab" });
    expect(open()).toBeNull();
    fireEvent.keyDown(document.body, { key: "Tab" });
    expect(open()).toBeTruthy();
    expect(document.activeElement).toBe(open());
  });

  it("reaches the list with H and the empty state's button with L when no card is open (EL3)", () => {
    const left = {
      id: "e",
      kind: "question",
      asked: "Which layout?",
      outcome: "answered",
      said: "Rail right",
    } as const;
    const ask = {
      ...left,
      sessionName: "kladler",
      cwd: "/w",
      claudeSession: "c1",
      since: NOW - 120_000,
      at: NOW - 60_000,
    };
    const props = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn() };
    render(<NeedsYou queue={[]} sending={[]} said="" open={null} sessionName={name} earlier={[ask]} {...props} />);
    const chip = screen.getByRole("radio", { name: "All 0" });
    act(() => chip.focus());
    fireEvent.keyDown(chip, { key: "h" });
    expect(document.activeElement?.textContent).toContain("Which layout?");
    act(() => chip.focus());
    fireEvent.keyDown(chip, { key: "l" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "New session⌘N" }));
  });

  it("shows an approval's command in Earlier, on one line with the whole of it on hover (SS12)", () => {
    const ask: PastAsk = {
      ...{ id: "a", kind: "approval", asked: "Approve Bash?", command: "npm run seed \\\n  --env test", said: "Allow" },
      ...{ outcome: "approved", sessionName: "Refund emails", cwd: "/w", claudeSession: "c", since: NOW, at: NOW },
    };
    const { container } = render(
      <Earlier asks={[ask]} open={undefined} onShow={vi.fn()} onPick={vi.fn()} onReopen={vi.fn()} now={NOW} />,
    );
    const row = within(container).getByRole("button", { name: /seed/ });
    expect(row.textContent).toBe("npm run seed \\ --env testnowApproved: Allow · Refund emails");
    expect(row.title).toContain("npm run seed \\\n  --env test · Approved: Allow");
  });

  it("folds a card to what it asks", () => {
    expect([trust.card, approval.card, question.card].map(summaryOf)).toEqual([
      "Load this folder's settings?",
      "Approve Bash?",
      "Which page first?",
    ]);
  });
});

describe("the window's side of the outbox", () => {
  function outbox(held: number | null | Error = 8000, undone = true) {
    const hold = vi.fn(async (_item: Waiting, _a: unknown) => {
      if (held instanceof Error) throw held;
      return held;
    });
    const undo = vi.fn(async (_id: string) => undone);
    const send = vi.fn(async (_item: Waiting) => undefined);
    const onFailure = vi.fn();
    const hook = renderHook(({ sending }) => useOutbox({ hold, undo, send }, sending, name, onFailure), {
      initialProps: { sending: [] as Waiting[] },
    });
    return { hook, hold, undo, send, onFailure };
  }

  it("puts an answer in main's outbox and says when it leaves", async () => {
    const { hook, hold } = outbox();
    await act(async () => hook.result.current.put(trust, { trusted: true }));
    expect(hold).toHaveBeenCalledWith(trust, { trusted: true });
    expect(hook.result.current.said).toBe(
      "Your answer goes to session 1 at your next press, or in 8 seconds. U undoes it.",
    );
    bindKeys({ "queue.undo": "F2" });
    await act(async () => hook.result.current.put(trust, { trusted: true }));
    expect(hook.result.current.said).toBe(
      "Your answer goes to session 1 at your next press, or in 8 seconds. F2 undoes it.",
    );
  });

  describe("at your next press", () => {
    /** Lets the press do its own work, after which the answer goes. */
    const press = (does: () => void) =>
      act(async () => {
        does();
        await new Promise((done) => setTimeout(done));
      });
    const key = (init: KeyboardEventInit, on: Element = document.body) => press(() => void fireEvent.keyDown(on, init));
    async function answered(held: number | null = 8000) {
      const box = outbox(held);
      await act(async () => box.hook.result.current.put(trust, { trusted: true }));
      return box;
    }

    it.each([
      ["a key", () => fireEvent.keyDown(document.body, { key: "j" })],
      ["a click", () => fireEvent.click(document.body, { detail: 1 })],
      [
        "a key that a view keeps to itself",
        () => {
          const own = document.body.appendChild(document.createElement("div"));
          own.addEventListener("keydown", (e) => e.stopPropagation());
          fireEvent.keyDown(own, { key: "x" });
          own.remove();
        },
      ],
    ])("sends the answer on %s, once, and drops the line", async (_, does) => {
      const { hook, send } = await answered();
      await press(does);
      expect(send.mock.calls).toEqual([[trust]]);
      expect(hook.result.current.said).toBe("");
      await press(does);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it("doesn't take the press that answered for the next one", async () => {
      const { hook, send } = outbox();
      const answer = () => hook.result.current.put(trust, { trusted: true });
      window.addEventListener("keydown", answer, { once: true });
      await key({ key: "Enter", metaKey: true });
      await key({ key: "Enter", metaKey: true, repeat: true });
      expect(send).not.toHaveBeenCalled();
      window.addEventListener("click", answer, { once: true });
      await press(() => void fireEvent.click(document.body, { detail: 1 }));
      send.mockClear();
      await press(() => void fireEvent.click(document.body, { detail: 2 }));
      expect(send).not.toHaveBeenCalled();
    });

    it.each([
      ["a key that does nothing by itself", { key: "Shift" }, "<p>"],
      ["Caps Lock", { key: "CapsLock" }, "<p>"],
      ["Tab, on its way to Undo", { key: "Tab" }, "<p>"],
      ["the key that opens a row's menu", { key: "F10", shiftKey: true }, "<p>"],
      ["a key that walks a menu", { key: "ArrowDown" }, '<p role="menu">'],
      ["Enter on a button, whose click comes after it", { key: "Enter" }, "<button>"],
      ["U where it can't undo", { key: "u" }, "<p>"],
      ["the key that quits", { key: "q", metaKey: true }, "<p>"],
      ["a key in the question about quitting", { key: "Enter" }, '<p class="kd-quit">'],
    ])("holds the answer on %s", async (_, init, html) => {
      const { send } = await answered();
      const holder = document.body.appendChild(document.createElement("div"));
      holder.innerHTML = html;
      await key(init, holder.firstElementChild ?? holder);
      holder.remove();
      expect(send).not.toHaveBeenCalled();
      await key({ key: "j" });
      expect(send).toHaveBeenCalledOnce();
    });

    it("sends on U written in a text field", async () => {
      const { send } = await answered();
      const field = document.body.appendChild(document.createElement("textarea"));
      await key({ key: "u" }, field);
      field.remove();
      expect(send).toHaveBeenCalledOnce();
    });

    it("leaves an answer from the phone to the same card, after this one was taken back there", async () => {
      const { hook, send } = await answered();
      hook.rerender({ sending: [trust] });
      hook.rerender({ sending: [] });
      hook.rerender({ sending: [trust] });
      await key({ key: "j" });
      expect(send).not.toHaveBeenCalled();
    });

    it("takes the answer back when that press undoes it", async () => {
      const { hook, undo, send } = await answered();
      const onU = () => void hook.result.current.undo("t");
      window.addEventListener("keydown", onU, { once: true });
      await key({ key: "u" });
      expect([undo.mock.calls, send.mock.calls]).toEqual([[["t"]], []]);
      expect(hook.result.current.said).toBe("Undone. The card is open again.");
      await key({ key: "j" });
      expect(send).not.toHaveBeenCalled();
    });

    it("sends on a press that comes before main has said that it holds the answer", async () => {
      const { hook, hold, send } = outbox();
      let holds: (wait: number) => void = () => undefined;
      hold.mockImplementation(() => new Promise((done) => (holds = done)));
      act(() => hook.result.current.put(trust, { trusted: true }));
      await key({ key: "j" });
      await act(async () => holds(8000));
      expect(send.mock.calls).toEqual([[trust]]);
      expect(hook.result.current.said).toBe("");
    });

    it("sends nothing more for an answer that main didn't take, or that went at once", async () => {
      for (const held of [null, 0]) {
        const { send } = await answered(held);
        await key({ key: "j" });
        expect(send).not.toHaveBeenCalled();
      }
    });

    it("says so when it couldn't be sent then", async () => {
      const { hook, send, onFailure } = await answered();
      send.mockRejectedValue(new Error("No reply"));
      await key({ key: "j" });
      expect(onFailure).toHaveBeenCalledWith("Not sent yet: No reply");
      expect(hook.result.current.said).toBe("Not sent yet: No reply");
    });
  });

  it("drops the line once that answer has left, and only that one's", async () => {
    const { hook } = outbox();
    const said = () => hook.result.current.said;
    await act(async () => hook.result.current.put(approval, { decision: "allow" }));
    hook.rerender({ sending: [approval] });
    await act(async () => hook.result.current.put(trust, { trusted: true }));
    hook.rerender({ sending: [approval, trust] });
    hook.rerender({ sending: [trust] });
    expect(said()).toBe("Your answer goes to session 1 at your next press, or in 8 seconds. U undoes it.");
    hook.rerender({ sending: [] });
    expect(said()).toBe("");
  });

  it("keeps saying that an answer was taken back once main has let go of it", async () => {
    const { hook } = outbox();
    await act(async () => hook.result.current.put(trust, { trusted: true }));
    hook.rerender({ sending: [trust] });
    await act(async () => void (await hook.result.current.undo("t")));
    hook.rerender({ sending: [] });
    expect(hook.result.current.said).toBe("Undone. The card is open again.");
  });

  it("says the answer went at once when the undo window is off", async () => {
    const { hook } = outbox(0);
    await act(async () => hook.result.current.put(trust, { trusted: true }));
    hook.rerender({ sending: [trust] });
    hook.rerender({ sending: [] });
    expect(hook.result.current.said).toBe("Your answer went to session 1.");
  });

  it("says why, here and in the footer, when main didn't take the answer", async () => {
    const gone = outbox(null);
    await act(async () => gone.hook.result.current.put(trust, { trusted: true }));
    expect(gone.onFailure).toHaveBeenCalledWith("Not sent: the card in session 1 was already answered or closed.");
    const refused = outbox(new Error("MoonVane got an answer it can't read."));
    await act(async () => refused.hook.result.current.put(trust, { trusted: true }));
    expect(refused.hook.result.current.said).toBe("Not sent: MoonVane got an answer it can't read.");
  });

  it("takes an answer back, or says it is too late", async () => {
    const { hook, undo } = outbox();
    let back = false;
    await act(async () => {
      back = await hook.result.current.undo("t");
    });
    expect([back, undo.mock.calls]).toEqual([true, [["t"]]]);
    expect(hook.result.current.said).toBe("Undone. The card is open again.");
    const late = outbox(8000, false);
    await act(async () => {
      back = await late.hook.result.current.undo("t");
    });
    expect(back).toBe(false);
    expect(late.onFailure).toHaveBeenCalledWith("Too late to undo: that answer has left.");
  });
});

/** Opens Send feedback with something written in it, as `draw` puts it beside the view. */
function feedbackOver(draw: (sheet: ReactElement) => void) {
  // It stays open: the answer never comes.
  const send = vi.fn(() => new Promise<never>(() => undefined));
  const shot = "data:image/png;base64,c2hvdA==";
  const more = { mac: true, view: "Needs you", folder: "~/feedback", repo: "snuffish-labs/moonvane" };
  draw(<FeedbackView {...more} shot={shot} draw={() => shot} send={send} onSent={vi.fn()} onClose={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox", { name: "What happened?" }), { target: { value: "It is late" } });
  /** The screenshot you draw on, where no key is text. */
  const drawing = () => screen.getByRole("img", { name: /the window/i });
  return { send, drawing };
}

it("leaves a question, and the queue around it, alone while Send feedback is open over them", () => {
  const pages: Waiting = {
    ...question,
    card: {
      id: "q",
      kind: "question",
      questions: [
        {
          question: "Which page first?",
          header: "Page",
          multiSelect: false,
          options: [
            { label: "Home", description: "" },
            { label: "Cart", description: "" },
          ],
        },
      ],
    },
  };
  const answer = vi.fn();
  const onOpen = vi.fn();
  const rest = { sending: [], said: "", sessionName: name, undo: vi.fn(), open: "q", answer, onOpen };
  const card = <NeedsYou {...rest} queue={[pages, { ...question, card: { ...question.card, id: "r" } }]} />;
  const { rerender } = render(card);
  fireEvent.keyDown(document.body, { key: "2" });
  const { send, drawing } = feedbackOver((sheet) =>
    rerender(
      <>
        {card}
        {sheet}
      </>,
    ),
  );
  fireEvent.keyDown(drawing(), { key: "Enter", metaKey: true });
  fireEvent.keyDown(drawing(), { key: "1" });
  fireEvent.keyDown(drawing(), { key: "s" });
  expect(send).toHaveBeenCalledOnce();
  expect(answer).not.toHaveBeenCalled();
  expect(onOpen).not.toHaveBeenCalled();
  rerender(card);
  fireEvent.keyDown(document.body, { key: "Enter", metaKey: true });
  // Still Cart: 1 was the sheet's.
  expect(answer).toHaveBeenCalledExactlyOnceWith(pages, { answers: { "Which page first?": "Cart" } });
});

/** The view, opening whichever card it is told to. */
function Queue(props: {
  buildsTrouble?: string;
  onFix?: (b: ExplainedBuild) => void;
  queue: Entry[];
  onNotNow?: (d: Discussion) => void;
  go?: Go;
  onOpenComment?: (c: NewComment) => void;
  onOpenMentioned?: (d: Discussion) => void;
  repositoryOf?: (item: Counted) => string | null;
  onOpenCloud?: (id: string) => void;
  onHandOff?: (sessionId: string) => void;
  picture?: ViewProps["picture"];
}) {
  const [open, setOpen] = useState<string | null>(null);
  const rest = { sending: [], said: "", sessionName: name, answer: vi.fn(), undo: vi.fn() };
  return <NeedsYou {...rest} {...props} open={open} onOpen={setOpen} />;
}

describe("a cloud session that asks you (plan CL7)", () => {
  const said = {
    what: "asks" as const,
    text: "**Should the export include archived reports?** They are 40% of the rows, and the PDF export leaves them out.\n\n- `state` is a new column",
    at: NOW - 6 * 60_000,
  };
  const asks = cloudEntries([
    {
      ...{ id: "cloud-csv", name: "CSV export for reports", task: "Add a CSV export.", openedAt: NOW - 3_600_000 },
      ...{ repository: "acme/shop-web", folder: "/work/shop-web", branch: "claude/csv-export", from: "main" },
      pushed: {
        ...{ sha: "3f9c2a1", subject: "Add the CSV writer", at: NOW - 600_000 },
        ahead: { commits: 2, added: 111, removed: 9 },
      },
      pull: { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said },
      home: null,
    },
  ]);

  it("is a card after the sessions' cards, with Claude's comment and where it comes from", async () => {
    const onOpenCloud = vi.fn();
    const go = vi.fn();
    render(<Queue queue={[question, ...asks]} onOpenCloud={onOpenCloud} go={go} />);
    expect(
      screen.getByRole("button", {
        name: /Should the export include archived reports\?.*6m.*acme\/shop-web @ claude\/csv-export.*Cloud/,
      }),
    ).toBeTruthy();
    fireEvent.keyDown(window, { key: "j" });
    expect(screen.getByText("Cloud · CSV export for reports")).toBeTruthy();
    // The card's body loads when the first one opens.
    expect(await screen.findByRole("heading", { name: "Should the export include archived reports?" })).toBeTruthy();
    expect(screen.getByText("They are 40% of the rows, and the PDF export leaves them out.")).toBeTruthy();
    expect(screen.getByText("state").tagName).toBe("CODE");
    expect(
      screen.getByText(
        "Claude’s comment on draft pull request 482 · acme/shop-web @ claude/csv-export · 2 commits pushed",
      ),
    ).toBeTruthy();
    expect(screen.getByText("You answer on claude.ai.")).toBeTruthy();
    // Nothing of a cloud session's is ever in the outbox, so no undo.
    expect(foot()).toEqual(["JKmove", "↵open on claude.ai", "Sskip"]);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onOpenCloud).toHaveBeenCalledExactlyOnceWith("cloud-csv");
    expect(go).not.toHaveBeenCalled();
    // Skip goes on to the next card, here around to the question.
    fireEvent.keyDown(window, { key: "s" });
    expect(screen.queryByText("You answer on claude.ai.")).toBeNull();
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.click(await screen.findByRole("button", { name: /^Open on claude\.ai/ }));
    expect(onOpenCloud).toHaveBeenCalledTimes(2);
  });

  it("says that the question is in a commit, where no pull request has it", async () => {
    const pushed = { sha: "3f9c2a1", subject: "Include archived reports?", at: NOW - 60_000, ahead: null };
    const inCommit = { what: "asks" as const, text: "Include archived reports?" };
    const queue = cloudEntries([
      {
        ...{ id: "cloud-csv", name: "CSV export", task: "Add a CSV export.", openedAt: NOW - 3_600_000 },
        ...{ repository: "dev.azure.com/contoso/shop/shop-web", folder: "/work/shop-web", from: "main" },
        ...{ branch: "claude/csv-export", pushed: { ...pushed, said: inCommit }, pull: null, home: null },
      },
    ]);
    render(<Queue queue={queue} />);
    expect(await screen.findByRole("heading", { name: "Include archived reports?" })).toBeTruthy();
    expect(screen.getByText("Cloud · asks in its newest commit")).toBeTruthy();
    expect(
      screen.getByText("Claude’s newest commit · dev.azure.com/contoso/shop/shop-web @ claude/csv-export"),
    ).toBeTruthy();
  });

  it("is what the Cloud chip shows, and something that needs you with no card", async () => {
    render(<Queue queue={[question, ...asks]} />);
    fireEvent.click(screen.getByRole("radio", { name: "Cloud 1" }));
    expect(screen.queryByText("Which page first?")).toBeNull();
    expect(await screen.findByRole("heading", { name: "Should the export include archived reports?" })).toBeTruthy();
    // Alone it has nothing to skip to.
    expect(screen.queryByRole("button", { name: /^Skip/ })).toBeNull();
    cleanup();
    render(<Queue queue={asks} />);
    expect(screen.queryByText(/Nothing needs you/)).toBeNull();
  });
});

describe("mentions on work items (plan DO8)", () => {
  const mention = (id: number, text: string): Discussion => ({
    organization: "shop",
    project: "Payments",
    id,
    type: "User Story",
    title: "Retry declined card payments",
    comments: [
      {
        ...{ id: 7, author: { name: "Anna L." }, created: new Date(NOW - 2 * 3_600_000).toISOString(), edited: false },
        text: { format: "markdown", text },
      },
    ],
    waits: "you",
    with: { name: "Anna L." },
    comment: { id: 7, author: { name: "Anna L." }, text, created: new Date(NOW - 2 * 3_600_000).toISOString() },
    url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
    mention: "new",
  });
  const first = mention(9012, "In which language?");
  const second = mention(9052, "Can I clean the logs?");
  const mentions = [first, second].map(mentionEntry);
  /** Its thread in Work, with the item open. */
  const thread = ({ organization, id, title }: Discussion) => ({
    ...{ view: "devops", tab: "threads", thread: `${organization}/${id}` },
    open: [{ organization, id, title }],
  });

  it("stand after the cards, and J, S and ↵ work on them as on a card", () => {
    const go = vi.fn();
    render(<Queue queue={[question, ...mentions]} go={go} />);
    expect(
      screen.getByRole("button", {
        name: /^Retry declined card payments\s*2h.*Anna L\.: In which language\?.*Mention/,
      }),
    ).toBeTruthy();
    fireEvent.keyDown(window, { key: "j" });
    expect(screen.getByRole("heading", { name: "Retry declined card payments" })).toBeTruthy();
    expect(reading().getByText("In which language?")).toBeTruthy();
    expect(screen.getByText("Mention · #9012")).toBeTruthy();
    expect(bar()).toEqual(["Open the item↵", "Not nowX", "SkipS"]);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go).toHaveBeenCalledExactlyOnceWith(thread(first));
    fireEvent.keyDown(window, { key: "s" });
    fireEvent.click(screen.getByRole("button", { name: /^Open the item/ }));
    expect(go).toHaveBeenLastCalledWith(thread(second));
  });

  it("take Not now, by its key or its button", () => {
    const onNotNow = vi.fn();
    render(<Queue queue={[question, ...mentions]} onNotNow={onNotNow} />);
    // On a session's card the key does nothing.
    fireEvent.keyDown(window, { key: "x" });
    expect(onNotNow).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.keyDown(window, { key: "x" });
    expect(onNotNow).toHaveBeenCalledExactlyOnceWith(first);
    // The next one takes its place, not the oldest card.
    fireEvent.click(screen.getByRole("button", { name: /^Not now/ }));
    expect(onNotNow).toHaveBeenLastCalledWith(second);
  });

  it("don't leave the focus on Not now when the next one opens, where ↵ would set that aside too", () => {
    const props = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), sending: [], said: "", sessionName: name };
    const { rerender } = render(<NeedsYou queue={mentions} open={null} {...props} />);
    screen.getByRole("button", { name: /^Not now/ }).focus();
    rerender(<NeedsYou queue={mentions.slice(1)} open={null} {...props} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("on GitHub open as the others do, and one on a pull request opens that", () => {
    const [go, onOpenMentioned] = [vi.fn(), vi.fn()];
    const issue = { ...first, organization: "example-labs/atlas", project: "atlas", id: 187 };
    const pull = { ...second, organization: "example-labs/atlas", project: "atlas", id: 214, pull: true as const };
    render(<Queue queue={[issue, pull].map(mentionEntry)} {...{ go, onOpenMentioned }} />);
    expect(screen.getByText("atlas ·")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Open the item/ }));
    expect(go).toHaveBeenCalledExactlyOnceWith(thread(issue));
    fireEvent.keyDown(window, { key: "j" });
    expect(foot()).toContain("↵open the pull request");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onOpenMentioned).toHaveBeenCalledExactlyOnceWith(pull);
    expect(go).toHaveBeenCalledOnce();
  });

  it("are what the Work chip shows", () => {
    render(<Queue queue={[question, ...mentions]} />);
    fireEvent.click(screen.getByRole("radio", { name: "Work 2" }));
    expect(screen.queryByText("Which page first?")).toBeNull();
    expect(screen.getByText("In which language?")).toBeTruthy();
  });

  it.each([
    ["markdown", "@Anna L. see [the item](https://example.test/9012), **not** `main`"],
    ["html", '<p>@Anna L. see <a href="https://example.test/9012">the item</a>, <b>not</b> <code>main</code></p>'],
  ] as const)("show the comment as it was written in %s, and its row the words alone", (format, text) => {
    const words = "@Anna L. see the item, not main";
    const said = mention(9060, words);
    said.comments = said.comments.map((c) => ({ ...c, text: { format, text } }));
    render(<Queue queue={[question, mentionEntry(said)]} />);
    fireEvent.click(screen.getByRole("button", { name: /Anna L\.: @Anna L\. see the item, not main/ }));
    expect(screen.getByRole("link", { name: "the item" }).getAttribute("href")).toBe("https://example.test/9012");
    expect(screen.getByText("main").localName).toBe("code");
    expect(document.querySelector(".kd-needs-words")?.textContent).toBe(words);
  });

  it("are something that needs you, with no card", () => {
    render(<Queue queue={mentions} />);
    expect(screen.queryByText(/Nothing needs you/)).toBeNull();
  });
});

describe("failed builds on your branches (plan DO17)", () => {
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
    finished: new Date(NOW - 25 * 60_000).toISOString(),
    url: "https://dev.azure.com/shop/p1/_build/results?buildId=5",
    step: {
      name: "npm test",
      log: "##[section]Starting: npm test\n✗ no card digits\n41 passed, 1 failed\n##[error]Exit code 1",
      cut: false,
      page: "&view=logs&t=t1",
    },
    cause: null,
  };
  const cause = { title: "a test found card digits in the log", why: "The error path logs the whole answer." };
  const read: ExplainedBuild = { ...build, cause: { state: "read", cause } };

  it("say what went wrong after the cards, with the log around the error, and O opens it", () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    render(<Queue queue={[question, buildEntry(read)]} />);
    fireEvent.keyDown(window, { key: "o" });
    expect(opened).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /The build failed: a test found.*25m.*Build.*mask-logs/ }));
    expect(screen.getByRole("heading", { name: `The build failed: ${cause.title}` })).toBeTruthy();
    expect(screen.getByText(cause.why)).toBeTruthy();
    expect(screen.getByText("Exit code 1").dataset.error).toBe("true");
    expect(screen.getByText("✗ no card digits").dataset.error).toBe("true");
    expect(screen.queryByText(/Starting/)).toBeNull();
    expect(screen.getByText("41 passed, 1 failed").dataset.error).toBeUndefined();
    expect(foot()).toContain("Oopen the log");
    const log = `${build.url}&view=logs&t=t1`;
    expect(screen.getByRole("link", { name: /^Open the log/ }).getAttribute("href")).toBe(log);
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "o" });
    expect(opened).toHaveBeenCalledExactlyOnceWith(log, "_blank", "noopener");
  });

  it("are fixed in a session with ⌘↵ or its button, but not from a log Claude may not read", () => {
    const onFix = vi.fn();
    const hidden = { ...build, id: 6 };
    vi.setSystemTime(NOW);
    render(<Queue queue={[read, hidden].map(buildEntry)} onFix={onFix} />);
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    // It just came: nobody has read it yet.
    expect(onFix).not.toHaveBeenCalled();
    vi.setSystemTime(NOW + 500);
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    fireEvent.click(screen.getByRole("button", { name: /^Fix in a session/ }));
    expect(onFix.mock.calls).toEqual([
      [read, read.step],
      [read, read.step],
    ]);
    fireEvent.keyDown(window, { key: "s" });
    expect(screen.queryByRole("button", { name: /^Fix in a session/ })).toBeNull();
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    expect(onFix).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("leave the keys to Send feedback while it is open over them", () => {
    vi.setSystemTime(NOW);
    const onFix = vi.fn();
    const card = <Queue queue={[buildEntry(read)]} onFix={onFix} />;
    const { rerender } = render(card);
    const { send, drawing } = feedbackOver((sheet) =>
      rerender(
        <>
          {card}
          {sheet}
        </>,
      ),
    );
    vi.setSystemTime(NOW + 1000);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "What happened?" }), { key: "Enter", metaKey: true });
    fireEvent.keyDown(drawing(), { key: "Enter", metaKey: true });
    expect(send).toHaveBeenCalled();
    expect(onFix).not.toHaveBeenCalled();
    rerender(card);
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    expect(onFix).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it.each<[string, Partial<ExplainedBuild>, RegExp]>([
    ["Claude is still reading", { cause: { state: "reading" } }, /Claude is reading the log/],
    ["Claude couldn't", { cause: { state: "failed", error: "out of usage" } }, /couldn't read the log: out of usage/],
    ["Claude may not", {}, /Claude may not read this repository's code/],
    ["the log didn't come", { step: { error: "404" } }, /log couldn't be read: 404/],
    ["no step failed", { step: null }, /None of its steps failed.*in Azure DevOps/],
    ["none did on GitHub", { step: null, organization: "a/b" }, /None of its steps failed.*on GitHub/],
  ])("say why there is no cause when %s", (_, over, why) => {
    render(<Queue queue={[buildEntry({ ...build, ...over })]} />);
    expect(screen.getByRole("heading", { name: "The build failed: web" })).toBeTruthy();
    expect(screen.getByText(why)).toBeTruthy();
    // The foot and the link call it the same: the log when there is one.
    const way = over.step === undefined ? "Open the log" : "Open the build";
    expect(screen.getByRole("link", { name: new RegExp(`^${way} ↗`) })).toBeTruthy();
    expect(foot()).toContain(`O${way.toLowerCase()}`);
  });
});

it("gives a failed check from elsewhere only a link to its own page", () => {
  const check: ExplainedBuild = {
    ...{ organization: "example-labs/atlas", project: "atlas", repositoryId: "501", repository: "atlas", id: 0 },
    ...{ pipeline: "deploy/preview", branch: "coordinates", commit: "a".repeat(40), pull: 217, items: [] },
    ...{ finished: new Date(NOW - 60_000).toISOString(), url: "https://preview.example/9", step: null },
    ...{ elsewhere: true, cause: null },
  };
  render(<Queue queue={[buildEntry(check)]} />);
  expect(screen.getByRole("heading", { name: "The check failed: deploy/preview" })).toBeTruthy();
  expect(screen.getByText("Check · coordinates")).toBeTruthy();
  expect(screen.getByText(/only its own page says why/)).toBeTruthy();
  expect(screen.getByRole("link", { name: /^Open the check ↗/ }).getAttribute("href")).toBe(check.url);
  expect(screen.queryByRole("button", { name: /^Fix/ })).toBeNull();
  // Two checks that GitHub gives no number may fail in the same second.
  expect(buildEntry({ ...check, pipeline: "scan" }).card.id).not.toBe(buildEntry(check).card.id);
});

it("says why failed builds may be missing", () => {
  render(<Queue queue={[]} buildsTrouble="The token can't read your builds. Give it Build (Read)." />);
  expect(screen.getByText(/Some failed builds may be missing.*Give it Build \(Read\)\./)).toBeTruthy();
});

describe("new comments on your own pull requests (plan M6, YP8)", () => {
  const comment: NewComment = {
    organization: "contoso",
    repositoryId: "r1",
    pull: 1507,
    title: "Retry status",
    thread: 4,
    comment: 1,
    author: "Jonas B.",
    text: "Chrome, at 1280px.",
    path: "src/AdminTable.tsx",
    line: 48,
    published: new Date(NOW - 5 * 60_000).toISOString(),
  };

  it("name their repository, and number the pull request as its host does", () => {
    const hub = { ...comment, repositoryId: "501", pull: 217 };
    const row = commentEntries([hub]);
    render(<Queue queue={[question, ...row]} repositoryOf={(item) => ("comments" in item ? "atlas" : null)} />);
    expect(screen.getByRole("button", { name: /atlas #217 AdminTable\.tsx:48/ })).toBeTruthy();
  });

  it("wait under Your pull requests, and the open one opens its pull request on ↵ or its button", async () => {
    const onOpenComment = vi.fn();
    render(<Queue queue={[question, ...commentEntries([comment])]} onOpenComment={onOpenComment} />);
    const pulls = screen.getByRole("region", { name: "Your pull requests" });
    const row = within(pulls).getByRole("button", { name: /Jonas B\.: Chrome, at 1280px\./ });
    expect(row.textContent).toBe("Retry status5mJonas B.: Chrome, at 1280px.Comment!1507 AdminTable.tsx:48");
    const counts = [...document.querySelectorAll(".kd-needs-chip .kd-needs-count")].map((c) => c.textContent);
    expect(counts).toEqual(["2", "1", "0", "0", "0", "1", "0"]);
    fireEvent.keyDown(window, { key: "j" });
    reading().getByRole("heading", { name: "Retry status" });
    await reading().findByText("Chrome, at 1280px.");
    reading().getByText("Jonas B.");
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.click(reading().getByRole("button", { name: /^Open the pull request/ }));
    expect(onOpenComment.mock.calls).toEqual([[comment], [comment]]);
  });

  it("show a picture in one, alone or with others, and name one that can't be read", async () => {
    const at = "https://contoso.visualstudio.com/p/_apis/git/repositories/r1/pullRequests/1507/attachments";
    const picture = vi.fn(async (_: string, src: string) => {
      if (src.endsWith("gone.png")) throw new Error("It isn't there any more");
      return "data:image/png;base64,AA==";
    });
    const one = { ...comment, text: `Missing, as shown:\n\n![image.png](${at}/image.png)` };
    const { unmount } = render(<Queue queue={commentEntries([one])} picture={picture} />);
    const shown = await screen.findByRole("img", { name: "image.png" });
    expect(shown.getAttribute("src")).toBe("data:image/png;base64,AA==");
    expect(picture).toHaveBeenCalledWith("contoso", `${at}/image.png`);
    unmount();
    const gone = { ...comment, thread: 5, text: `![before.png](${at}/gone.png)` };
    render(<Queue queue={commentEntries([one, gone])} picture={picture} />);
    await screen.findByRole("img", { name: "image.png" });
    const link = await screen.findByRole("link", { name: "before.png" });
    expect(link.parentElement?.textContent).toBe("before.png: It isn't there any more");
  });

  it("show a program's comment with its fold and its table, and its row without their signs", async () => {
    const text = [
      "> :heavy_check_mark: Coverage check succeeded.",
      ">&nbsp;&nbsp;118/120 (98.33 %) lines are covered up to [Update 7](https://example.test/7).",
      "",
      "<details>",
      "<summary>Details</summary>",
      "",
      "|File|Covered|",
      "|:---|:---|",
      "|[Refund.cs](https://example.test/refund)|12/12|",
      "",
      "</details>",
    ].join("\n");
    const onOpenComment = vi.fn();
    render(<Queue queue={[question, ...commentEntries([{ ...comment, text }])]} onOpenComment={onOpenComment} />);
    const row = screen.getByRole("button", { name: /Comment/ });
    expect(row.querySelector(".kd-needs-row-text")?.textContent).toBe(
      "Jonas B.: ✔️ Coverage check succeeded. 118/120 (98.33 %) lines are covered up to Update 7.",
    );
    fireEvent.click(row);
    expect((await screen.findByText("Details")).closest("details")?.open).toBe(false);
    expect(screen.getByRole("cell", { name: "Refund.cs", hidden: true })).toBeTruthy();
    // Enter on the fold is the fold's.
    fireEvent.keyDown(screen.getByText("Details"), { key: "Enter" });
    expect(onOpenComment).not.toHaveBeenCalled();
  });

  it("share one card when they are on the same pull request, which lists them and opens at the first", async () => {
    const wide = { ...comment, thread: 5, text: "Cut off at 1280.", line: 72 };
    const whole = { ...comment, thread: 6, author: "Mira K.", text: "Good to go otherwise.", path: null, line: null };
    const other = { ...comment, pull: 1510, title: "Refund mails" };
    const onOpenComment = vi.fn();
    const all = commentEntries([comment, wide, whole, other]);
    render(<Queue queue={[question, ...all]} onOpenComment={onOpenComment} />);
    const pulls = screen.getByRole("region", { name: "Your pull requests" });
    const [row, alone] = within(pulls).getAllByRole("button");
    expect(row?.textContent).toBe("Retry status5m3 new from Jonas B. and Mira K.Comments!1507");
    expect(alone?.textContent).toContain("!1510 AdminTable.tsx:48");
    const counts = [...document.querySelectorAll(".kd-needs-chip .kd-needs-count")].map((c) => c.textContent);
    expect(counts).toEqual(["3", "1", "0", "0", "0", "2", "0"]);
    fireEvent.keyDown(window, { key: "j" });
    expect(document.querySelector(".kd-needs-card-head")?.textContent).toBe("Comments · !1507 Retry status5m");
    reading().getByRole("heading", { name: "3 new comments from Jonas B. and Mira K." });
    expect((await reading().findAllByRole("listitem")).map((li) => [...li.children].map((c) => c.textContent))).toEqual(
      [
        ["Jonas B. AdminTable.tsx:48", "Chrome, at 1280px."],
        ["Jonas B. AdminTable.tsx:72", "Cut off at 1280."],
        ["Mira K. The pull request", "Good to go otherwise."],
      ],
    );
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onOpenComment).toHaveBeenCalledExactlyOnceWith(comment);
  });
});

describe("pushes to the pull requests you review", () => {
  const push = { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: new Date(NOW - 5 * 60_000).toISOString() };

  it("wait under Your reviews, and the open one says what came, from whom, and opens its review on ↵", () => {
    const go = vi.fn();
    render(<Queue queue={[pushEntry({ sessionId: "2", name: "Retry payments", push })]} go={go} />);
    const reviews = screen.getByRole("region", { name: "Your reviews" });
    expect(document.querySelector(".kd-needs-card-head")?.textContent).toBe("Push · Retry payments5m");
    expect(within(reviews).getByRole("button").textContent).toBe(
      "Retry payments5mAnna L.: push 3 answers 2 of 4 threadsPush",
    );
    reading().getByText("Pushed by Anna L.");
    reading().getByText("Push 3 answers 2 of 4 threads");
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.click(reading().getByRole("button", { name: /^Open the review/ }));
    expect(go.mock.calls).toEqual([[to("2")], [to("2")]]);
  });

  it("say no more than is known of one from before a review kept who pushed and when", () => {
    const old = { sessionId: "2", name: "Retry payments", push: { ...push, by: null, at: null } };
    render(<Queue queue={[question, pushEntry(old)]} />);
    const reviews = screen.getByRole("region", { name: "Your reviews" });
    const row = within(reviews).getByRole("button", { name: /Push 3 answers 2 of 4 threads/ });
    expect(row.textContent).toBe("Retry payments—Push 3 answers 2 of 4 threadsPush");
    fireEvent.click(row);
    expect(document.querySelector(".kd-needs-card-head")?.textContent).toBe("Push · Retry payments—");
    expect(screen.queryByText(/Pushed by/)).toBeNull();
  });
});

describe("a card's menu", () => {
  const rightClick = (el: Element) => fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 });
  const labels = () => screen.getAllByRole("menuitem").map((i) => i.textContent);
  const item = (name: string) => screen.getByRole("menuitem", { name: new RegExp(`^${name}`) });

  it("has no top, and the open card's Open and Skip do what its buttons do", () => {
    const onOpen = vi.fn();
    const go = vi.fn();
    render(
      <NeedsYou
        queue={[trust, approval]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={onOpen}
        go={go}
        answer={vi.fn()}
        undo={vi.fn()}
      />,
    );
    const card = document.querySelector(".kd-needs-open")?.parentElement as Element;
    rightClick(card);
    const menu = screen.getByRole("menu", { name: "Trust · session 1" });
    expect(menu.querySelector(".kd-ctx-head, .kd-ctx-title")).toBeNull();
    expect(labels()).toEqual(["Open↵", "SkipS"]);
    expect(card.hasAttribute("data-open")).toBe(true);
    fireEvent.click(item("Open"));
    expect(go).toHaveBeenCalledWith(to("1"));
    rightClick(card);
    fireEvent.click(item("Skip"));
    expect(onOpen).toHaveBeenCalledWith("a");
  });

  it("leaves Skip out when it is the only card", () => {
    view([trust]);
    rightClick(document.querySelector(".kd-needs-open")?.parentElement as Element);
    expect(labels()).toEqual(["Open↵"]);
  });

  it("opens a folded card, or shows its session, without opening it", () => {
    const onOpen = vi.fn();
    const go = vi.fn();
    render(
      <NeedsYou
        queue={[trust, approval]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={onOpen}
        go={go}
        answer={vi.fn()}
        undo={vi.fn()}
      />,
    );
    const row = screen.getByRole("button", { name: /^Approve.*session 2/ });
    rightClick(row);
    expect(labels()).toEqual(["Open", "Show session"]);
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(item("Show session"));
    expect(go).toHaveBeenCalledWith(to("2"));
    rightClick(row);
    fireEvent.click(item("Open"));
    expect(onOpen).toHaveBeenCalledWith("a");
  });

  it("takes an answer in the outbox back with Undo, U on the newest only", () => {
    const { undo } = view([approval], [trust, { ...trust, card: { ...trust.card, id: "t2" } }]);
    const rows = document.querySelectorAll(".kd-needs-sent");
    rightClick(rows[0] as Element);
    expect(labels()).toEqual(["Undo", "Show session"]);
    fireEvent.click(item("Undo"));
    expect(undo).toHaveBeenLastCalledWith("t");
    rightClick(rows[1] as Element);
    expect(labels()).toEqual(["UndoU", "Show session"]);
    fireEvent.click(item("Undo"));
    expect(undo).toHaveBeenLastCalledWith("t2");
  });

  it("shows Ctrl instead of ⌘ in the open card and legend off macOS", () => {
    render(
      <NeedsYou
        queue={[question]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={vi.fn()}
        answer={vi.fn()}
        undo={vi.fn()}
        mac={false}
      />,
    );
    expect(screen.getByRole("button", { name: /^Answer/ }).textContent).toBe("AnswerCtrl↵");
    expect(foot()).toContain("Ctrl↵answer");
    expect(document.body.textContent).not.toContain("⌘");
  });
});

describe("the cards' keys", () => {
  const show = (queue: Entry[], more: Partial<ViewProps> = {}) => {
    const calls = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), go: vi.fn(), onHandOff: vi.fn() };
    const one = { sending: [], said: "", open: null, sessionName: name, ...calls, ...more };
    render(<NeedsYou queue={queue} {...one} />);
    return calls;
  };
  const press = (key: string, more = {}) => fireEvent.keyDown(window, { key, ...more });

  it("go round the ends with Wrap at the ends, and stop there without", () => {
    const cards = [trust, approval, question];
    const { onOpen } = show(cards);
    press("k");
    expect(onOpen).not.toHaveBeenCalled();
    cleanup();
    const wrapped = show(cards, { wrap: true });
    press("k");
    expect(wrapped.onOpen).toHaveBeenLastCalledWith("q");
    cleanup();
    const last = render(<NeedsYou queue={cards} sending={[]} said="" sessionName={name} {...wrapped} open="q" wrap />);
    press("j");
    expect(wrapped.onOpen).toHaveBeenLastCalledWith("t");
    last.unmount();
  });

  it("stay the menu's while one is open", () => {
    const pick: Waiting = {
      ...{ sessionId: "5", since: NOW },
      card: {
        ...{ kind: "surface", id: "s", title: "Layout", slot: "stage", asker: "Main", confidence: null },
        ...{ recommended: null, choices: [{ id: "a", title: "A" }], multi: false, openedAt: 0 },
      },
    };
    const { onOpen, answer } = show([pick, approval]);
    const menu = render(<div role="menu" />);
    for (const key of ["j", "s", "1"]) press(key);
    expect([onOpen.mock.calls, answer.mock.calls]).toEqual([[], []]);
    menu.unmount();
    for (const key of ["j", "s"]) press(key);
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("are named at the foot only where they act", () => {
    const compact: Waiting = { sessionId: "6", since: NOW, card: { id: "c", kind: "compact" } };
    const options = [
      { label: "Home (recommended)", description: "" },
      { label: "Settings", description: "" },
    ];
    const asks = (id: string, its: typeof options): Waiting => ({
      ...{ sessionId: "7", since: NOW },
      card: { id, kind: "question", questions: [{ question: "Which?", header: "", multiSelect: false, options: its }] },
    });
    const hints = (item: Entry, more: Partial<ViewProps> = {}) => {
      cleanup();
      show([item], more);
      return foot();
    };
    expect(hints(compact)).toEqual(["⌘↵hand off", "↵open session"]);
    expect(hints(asks("r", options))).toEqual(["1–9pick", "⇧Rpick recommended", "Mmix", "⌘↵answer", "↵open session"]);
    expect(hints(asks("n", options.slice(1)))).toEqual(["1–9pick", "⌘↵answer", "↵open session"]);
    // U only while an answer waits to be sent.
    expect(hints(approval, { sending: [trust] })).toEqual(["⌘↵allow", "↵open session", "Uundo"]);
  });

  it("hands a held compact off with ⌘↵", () => {
    vi.useFakeTimers({ now: NOW });
    const compact: Waiting = { sessionId: "6", since: NOW, card: { id: "c", kind: "compact" } };
    const { answer, onHandOff } = show([compact]);
    expect(screen.getByRole("button", { name: /^Write handoff/ }).textContent).toBe("Write handoff⌘↵");
    vi.advanceTimersByTime(1000);
    press("Enter", { metaKey: true });
    vi.useRealTimers();
    expect(answer).toHaveBeenCalledExactlyOnceWith(compact, { compact: false });
    expect(onHandOff).toHaveBeenCalledExactlyOnceWith("6");
  });
});

/** A question with a recommended option. */
const recommends: Waiting = {
  ...{ sessionId: "7", since: NOW },
  card: {
    ...{ id: "r", kind: "question" },
    questions: [
      {
        ...{ question: "Which?", header: "", multiSelect: false },
        options: ["Home (recommended)", "Settings"].map((label) => ({ label, description: "" })),
      },
    ],
  },
};
const surfaceAsk: Waiting = {
  ...{ sessionId: "5", since: NOW },
  card: {
    ...{ kind: "surface", id: "s", title: "Layout", slot: "stage", asker: "Main", confidence: null },
    ...{ recommended: "a", choices: [{ id: "a", title: "A" }], multi: false, openedAt: 0 },
  },
};
const proposes: Waiting = {
  ...{ sessionId: "5", since: NOW },
  card: {
    ...{ id: "p", kind: "proposal", mode: null, model: null },
    sessions: [{ ...{ folder: "/work/shop", name: "Filter", brief: "Fix it." }, ...{ branch: "f", owns: "f" } }],
  },
};
const edits: Waiting = {
  ...{ sessionId: "5", since: NOW },
  card: {
    ...{ id: "e", kind: "approval", tool: "Edit", detail: "/work/vat.ts", rule: null },
    change: {
      ...{ path: "vat.ts", isNew: false },
      lines: Array.from({ length: 13 }, (_, i) => ({ kind: "add", text: `line ${i + 1}`, n: i + 1 })),
    },
  },
};
const mentioned = mentionEntry({
  ...{ organization: "shop", project: "Payments", id: 9012, type: "Bug", title: "Retry", comments: [] },
  ...{ waits: "you", with: { name: "Anna L." }, url: "https://dev.azure.com/shop", mention: "new" },
  comment: { id: 7, author: { name: "Anna L." }, text: "Which?", created: new Date(NOW).toISOString() },
});
const failed = buildEntry({
  ...{ organization: "shop", project: "Payments", repositoryId: "r1", repository: "api", id: 5, pipeline: "web" },
  ...{ items: [], pull: null, branch: "main", commit: "a".repeat(40), finished: new Date(NOW).toISOString() },
  ...{ url: "https://dev.azure.com/shop/p1/_build/results?buildId=5", step: null, cause: null },
});

describe("a changed key in Needs you", () => {
  const show = (queue: Entry[], sending: Waiting[] = []) => {
    const calls = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), onNotNow: vi.fn() };
    render(<NeedsYou {...{ queue, sending, said: "", open: null, sessionName: name }} {...calls} />);
    return calls;
  };
  const isShown = (role: string, name: RegExp | string) => screen.queryByRole(role, { name }) !== null;
  /** What each shortcut acts on, whether it acted, and the words of its button and of its hint at the foot. */
  const ACTS: [ShortcutId, () => () => boolean, button: string | null, hint: string | null][] = [
    [
      "queue.skip",
      () => {
        const { onOpen } = show([trust, approval]);
        return () => onOpen.mock.calls.length > 0;
      },
      ...(["Skip", "skip"] as const),
    ],
    [
      "queue.undo",
      () => {
        const { undo } = show([approval], [trust]);
        return () => undo.mock.calls.length > 0;
      },
      ...(["Undo", "undo"] as const),
    ],
    [
      "queue.filters",
      () => {
        show([trust]);
        return () => document.activeElement === screen.getByRole("radio", { name: "All 1" });
      },
      ...([null, null] as const),
    ],
    [
      "queue.log",
      () => {
        const opened = vi.spyOn(window, "open").mockReturnValue(null);
        opened.mockClear();
        show([failed]);
        return () => opened.mock.calls.length > 0;
      },
      ...(["Open the build ↗", "open the build"] as const),
    ],
    [
      "queue.notNow",
      () => {
        const { onNotNow } = show([mentioned]);
        return () => onNotNow.mock.calls.length > 0;
      },
      ...(["Not now", "not now"] as const),
    ],
    [
      "briefs.edit",
      () => {
        show([proposes]);
        return () => isShown("button", /^Done editing/);
      },
      ...(["Edit a brief", "edit a brief"] as const),
    ],
    [
      "briefs.edit",
      () => {
        show([edits]);
        return () => !isShown("button", /^Show all/);
      },
      ...(["Show all 13 lines", "show all"] as const),
    ],
    [
      "question.recommended",
      () => {
        show([recommends]);
        return () => screen.getByRole<HTMLInputElement>("radio", { name: /^Home/ }).checked;
      },
      ...([null, "pick recommended"] as const),
    ],
    [
      "question.recommended",
      () => {
        const { answer } = show([surfaceAsk]);
        return () => answer.mock.calls.length > 0;
      },
      ...(["Accept recommended", "accept recommended"] as const),
    ],
    [
      "question.mix",
      () => {
        show([recommends]);
        return () => screen.queryAllByRole("checkbox").length === 2;
      },
      ...(["Mix answers", "mix"] as const),
    ],
  ];
  const cases = ACTS.flatMap(([id, ...rest]) => NEW_KEYS.map((key) => [id, key, ...rest] as const));

  it.each(cases)("%s acts on %s alone, and its button and the foot show it", (id, key, open, button, hint) => {
    bindKeys({ [id]: key });
    const acted = open();
    const chip = keyText(key, true);
    if (button) expect(screen.getByText(button, { selector: ".kd-button" }).textContent).toBe(button + chip);
    if (hint) expect(foot()).toContain(chip + hint);
    pressKey(DEFAULT_KEYS[id]);
    expect(acted()).toBe(false);
    pressKey(key);
    expect(acted()).toBe(true);
  });

  it("shows in the cards' menus", () => {
    bindKeys({ "queue.skip": "%", "queue.undo": "F2", "queue.log": "F3" });
    show([failed, trust], [approval]);
    const labels = (on: string) => {
      fireEvent.contextMenu(document.querySelector(on) as Element, { button: 2, clientX: 10, clientY: 10 });
      return screen.getAllByRole("menuitem").map((i) => i.textContent);
    };
    expect(labels(".kd-needs-open")).toEqual(["Open the buildF3", "Skip%"]);
    cleanup();
    show([failed, trust], [approval]);
    expect(labels(".kd-needs-sent")).toEqual(["UndoF2", "Show session"]);
  });

  it("stays the text's while you type", () => {
    bindKeys({ "queue.skip": "%" });
    const { onOpen } = show([recommends, approval]);
    pressKey("%", screen.getByRole("textbox", { name: "Other answer" }));
    expect(onOpen).not.toHaveBeenCalled();
  });
});

const MINUTE = 60_000;
const firstAsked: AskedInChat = {
  sessionId: "1",
  question: "Which work item may I use as a test?",
  at: NOW - 130 * MINUTE,
};
const secondAsked: AskedInChat = { sessionId: "2", question: "A setting or a constant?", at: NOW - 34 * MINUTE };

/** Needs you with the open card held as the window holds it. */
function Held(props: Pick<ViewProps, "queue" | "go"> & Partial<ViewProps>) {
  const [card, setCard] = useState<string | null>(null);
  const calls = { answer: vi.fn(), undo: vi.fn(), sessionName: name, onOpen: setCard };
  return <NeedsYou sending={[]} said="" open={card} {...calls} {...props} />;
}

describe("a question a session is stuck on", () => {
  it("stands and counts among your sessions' cards, and ↵ goes to its chat", () => {
    const go = vi.fn();
    const stuck = stuckEntry({ ...firstAsked, name: "session 1", stuck: true });
    render(<Held queue={[stuck, askedEntry(secondAsked)]} go={go} />);
    const group = screen.getByRole("region", { name: "Your sessions" });
    expect(within(group).getByRole("heading").textContent).toBe("Your sessions 1");
    expect(group.textContent).toContain(firstAsked.question);
    expect(group.textContent).toContain("Question");
    expect(reading().getByRole("heading", { name: firstAsked.question })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go).toHaveBeenLastCalledWith(chatOf("1", "message"));
  });
});

describe("Asked in the chat", () => {
  function open(queue: Waiting[]) {
    const go = vi.fn();
    render(<Held queue={[...queue, askedEntry(firstAsked), askedEntry(secondAsked)]} go={go} />);
    return go;
  }
  const group = () => screen.getByRole("region", { name: "Asked in the chat" });
  const answerButton = () => reading().queryByRole("button", { name: /^Answer/ });

  it("stands under the cards with the question, its session, and when it was asked", () => {
    open([approval]);
    expect(within(group()).getByRole("heading").textContent).toBe("Asked in the chat 2");
    const card = document.getElementById("kd-needs-a") as HTMLElement;
    expect(card.compareDocumentPosition(group()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group().textContent).toContain("“Which work item may I use as a test?”");
    expect(group().textContent).toMatch(/asked .+ · waits 2h 10msession 1/);
    expect(group().textContent).toMatch(/asked .+ · waits 34msession 2/);
    // The approval is the open card, so no question is open.
    expect(answerButton()).toBeNull();
  });

  it("says of one that a coordinator left to you that it did, and why", () => {
    const passedOn = { question: firstAsked.question, why: "nothing you said names one", rule: null };
    const asked = [{ ...firstAsked, passedOn }, secondAsked].map(askedEntry);
    render(<Held queue={asked} go={vi.fn()} />);
    expect(group().textContent).toMatch(
      /asked .+ · waits 2h 10mpassed on by the coordinator: nothing you said names onesession 1/,
    );
    expect(reading().getByTitle("nothing you said names one")).toBeTruthy();
    expect(group().textContent).toMatch(/waits 34msession 2/);
  });

  it("is walked with J, and ↵ or Answer goes to that session's chat", () => {
    const go = open([approval]);
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go).toHaveBeenLastCalledWith(chatOf("1", "message"));
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.click(answerButton() as HTMLElement);
    expect(go).toHaveBeenLastCalledWith(chatOf("2", "message"));
  });

  it("shows under All and Questions only", () => {
    open([]);
    expect(answerButton()).not.toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Approvals/ }));
    expect(screen.queryByRole("region", { name: "Asked in the chat" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Questions/ }));
    expect(answerButton()).not.toBeNull();
  });
});

const decidedAt = new Date(NOW).setHours(11, 5, 0, 0);
const decisions = [
  { sessionId: "1", count: 2, at: decidedAt },
  { sessionId: "2", count: 1, at: decidedAt },
];

describe("what coordinators decided without you", () => {
  function open(cards: Waiting[]) {
    const calls = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), go: vi.fn() };
    const queue = [...cards, ...decisions.map(decidedEntry)];
    render(<NeedsYou queue={queue} sending={[]} said="" open={null} sessionName={name} {...calls} />);
    return calls;
  }
  const group = () => screen.getByRole("region", { name: "Quiet, not counted" });
  const looks = () => within(group()).getAllByRole("button");

  it("stands last with a row each, and Look goes to that conversation", () => {
    const { go } = open([approval]);
    expect(within(group()).getByRole("heading").textContent).toBe("Quiet · not counted");
    const time = new Date(decidedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    expect(looks()[0]?.textContent).toBe(`Decided without you · 2session 1 · the last one at ${time}`);
    const card = document.getElementById("kd-needs-a") as HTMLElement;
    expect(card.compareDocumentPosition(group()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(looks()[1] as HTMLElement);
    expect(go).toHaveBeenCalledExactlyOnceWith(chatOf("2", "decided"));
  });

  it("leaves nothing waiting: the chips count none, and the view says that nothing needs you", () => {
    open([]);
    expect(reading().getByText(/^Nothing needs you\./)).toBeTruthy();
    expect([...document.querySelectorAll(".kd-needs-count")].map((n) => n.textContent)).toEqual(Array(7).fill("0"));
  });

  it("stays under every chip, since it is of no chip's kind", () => {
    open([approval]);
    expect(screen.getByRole("radio", { name: /All/ }).closest("label")?.textContent).toBe("All 1");
    fireEvent.click(screen.getByRole("radio", { name: /Surfaces/ }));
    expect(screen.getByText("Nothing here. 1 waiting under All.")).toBeTruthy();
    expect(looks()).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(screen.queryByText(/^Nothing here/)).toBeNull();
    expect(screen.getByRole("radio", { name: /All/, checked: true })).toBeTruthy();
  });

  it("starts at the first row with K too, and goes round the ends when Wrap at the ends is on", () => {
    const { onOpen } = open([]);
    fireEvent.keyDown(window, { key: "k" });
    expect(document.activeElement).toBe(looks()[0]);
    fireEvent.keyDown(looks()[0] as HTMLElement, { key: "k" });
    expect(document.activeElement).toBe(looks()[0]);
    cleanup();
    render(
      <NeedsYou
        queue={decisions.map(decidedEntry)}
        {...{ sending: [], said: "", open: null, sessionName: name, onOpen, answer: vi.fn(), undo: vi.fn() }}
        wrap
      />,
    );
    fireEvent.keyDown(window, { key: "k" });
    fireEvent.keyDown(looks()[0] as HTMLElement, { key: "k" });
    expect(document.activeElement).toBe(looks()[1]);
    fireEvent.keyDown(looks()[1] as HTMLElement, { key: "j" });
    expect(document.activeElement).toBe(looks()[0]);
  });

  it("leaves J, K, S and ↵ to the cards while one is open", () => {
    const { onOpen, go } = open([approval, question]);
    fireEvent.keyDown(window, { key: "j" });
    expect(onOpen).toHaveBeenLastCalledWith("q");
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go).toHaveBeenCalledExactlyOnceWith(to("2"));
    expect(foot()).toEqual(["JKmove", "⌘↵allow", "↵open session", "Sskip"]);
  });

  it("is walked with J and K when no card is open, and ↵ looks at the first", () => {
    const { onOpen, go } = open([]);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go).toHaveBeenCalledExactlyOnceWith(chatOf("1", "decided"));
    fireEvent.keyDown(window, { key: "j" });
    expect(document.activeElement).toBe(looks()[0]);
    fireEvent.keyDown(looks()[0] as HTMLElement, { key: "j" });
    expect(document.activeElement).toBe(looks()[1]);
    // On a button ↵ is the button's own.
    fireEvent.keyDown(looks()[1] as HTMLElement, { key: "Enter" });
    expect(go).toHaveBeenCalledOnce();
    fireEvent.keyDown(looks()[1] as HTMLElement, { key: "k" });
    expect(document.activeElement).toBe(looks()[0]);
    expect(onOpen).not.toHaveBeenCalled();
    expect(foot()).toEqual(["JKmove", "↵look"]);
  });

  it("has Look in the row's menu", async () => {
    const { go } = open([]);
    fireEvent.contextMenu(looks()[0] as HTMLElement, { button: 2, clientX: 10, clientY: 10 });
    const menu = await screen.findByRole("menu", { name: "Decided without you · session 1" });
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Look" }));
    expect(go).toHaveBeenCalledExactlyOnceWith(chatOf("1", "decided"));
  });
});

describe("plan items in Needs you (PL8)", () => {
  const handoff = planEntry({
    sessionId: "p1",
    plan: "Checkout rewrite",
    folder: "shop-web",
    state: "handoff",
    phase: 2,
    phases: 4,
    message: "Phase 2 (Checkout screens) is done on Ask. Review the handoff to start Phase 3.",
    at: NOW - 120_000,
  });
  const stopped = planEntry({
    sessionId: "p2",
    plan: "Billing cleanup",
    folder: "shop-web",
    state: "stopped",
    phase: 1,
    phases: 3,
    message: "Claude stopped halfway: context limit reached. Open the phase to continue or hand off.",
    at: NOW - 360_000,
  });
  const failed = planEntry({
    sessionId: "p3",
    plan: "Invoice exports",
    folder: "shop-web",
    state: "tests-failed",
    phase: 3,
    phases: 3,
    message: "All 3 phases finished, but the final test run failed (2 failures).",
    at: NOW - 660_000,
  });

  it("shows Ask handoffs, stopped plans, and failed final tests under Plans, and routes Open handoff / Open session", () => {
    const go = vi.fn();
    const onHandOff = vi.fn();
    render(<Queue queue={[handoff, stopped, failed]} go={go} onHandOff={onHandOff} />);

    expect(screen.getByRole("radio", { name: "Plans 3" })).toBeTruthy();
    expect(reading().getByText("Checkout rewrite")).toBeTruthy();
    expect(reading().getByText("Phase 2/4 · Handoff waits")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Open handoff/ }));
    expect(go).toHaveBeenCalledWith(to("p1"));
    expect(onHandOff).toHaveBeenCalledWith("p1");

    // The stopped plan's row opens its error card with Open session.
    fireEvent.click(screen.getByRole("button", { name: /Phase 1\/3 · Plan stopped/ }));
    expect(reading().getByText("Billing cleanup")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Open session/ }));
    expect(go).toHaveBeenCalledWith(to("p2"));

    // The failed final tests' row opens its card under Plans.
    fireEvent.click(screen.getByRole("radio", { name: "Plans 3" }));
    fireEvent.click(screen.getByRole("button", { name: /Done · Tests failed/ }));
    expect(reading().getByText("Invoice exports")).toBeTruthy();
    expect(reading().getByText("All 3 phases finished, but the final test run failed (2 failures).")).toBeTruthy();
  });
});
