import type { Builds, Discussion, ExplainedBuild, NewComment, ReviewPush } from "@moonvane/azure-devops/protocol";
import type { Card, QuestionCard } from "@moonvane/core/protocol";
import { describe, expect, it } from "vitest";
import {
  type AlertSettings,
  Alerts,
  type AlertsHost,
  answerFor,
  type NoticeSpec,
  type TrayEntry,
  type WindowState,
} from "../../../src/main/needs-you/alerts.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import type { Ask, Waiting } from "../../../src/shared/cards.js";

const approval: Card = { id: "a1", kind: "approval", tool: "Bash", detail: "npm test", rule: "Bash(npm test)" };

const proposal: Card = {
  ...{ id: "p1", kind: "proposal", mode: null, model: null },
  sessions: [
    {
      folder: "/code/shop-web",
      name: "#4211 Date filter",
      brief: "Fix it.",
      branch: "lanes/4211",
      owns: "reports/filters",
    },
    {
      folder: "/code/shop-web",
      name: "#4215 Report export",
      brief: "Add it.",
      branch: "lanes/4215",
      owns: "reports/export",
    },
  ],
};

const question = (over: Partial<QuestionCard["questions"][number]> = {}, more = 0): QuestionCard => ({
  id: "q1",
  kind: "question",
  questions: [
    {
      question: "Which layout?",
      header: "Layout",
      multiSelect: false,
      options: [
        { label: "Rail left", description: "" },
        { label: "Rail right", description: "" },
      ],
      ...over,
    },
    ...Array.from({ length: more }, (_, i) => ({
      question: `Extra ${i}?`,
      header: "",
      multiSelect: false,
      options: [{ label: "Yes", description: "" }],
    })),
  ],
});

const comment = (id: number, over: Partial<NewComment> = {}): NewComment => ({
  organization: "acme",
  repositoryId: "repo-1",
  pull: 42,
  title: "Add alerts",
  thread: 10,
  comment: id,
  author: "Mina",
  text: `Comment ${id}`,
  path: "src/alerts.ts",
  line: 12,
  published: "2026-12-17T10:00:00Z",
  ...over,
});

const build = (id: number): ExplainedBuild => ({
  ...{
    organization: "shop",
    project: "Payments",
    repositoryId: "r1",
    repository: "api",
    id,
    pipeline: "web",
    items: [],
    pull: null,
  },
  branch: "feature/9052-mask-logs",
  commit: "a".repeat(40),
  finished: "2026-12-20T09:00:00Z",
  url: "https://dev.azure.com/shop/p1/_build/results?buildId=1",
  step: { name: "npm test", log: "41 passed, 1 failed\n##[error]Exit code 1", cut: false, page: "&view=logs&t=t1" },
  cause: null,
});

const mention = (id: number): Discussion => ({
  ...{ organization: "shop", project: "Payments", id, type: "Task", title: "Retry", comments: [], url: "" },
  waits: "you",
  with: { name: "Anna L." },
  comment: { id: 1, author: { name: "Anna L." }, text: "In which language?", created: "2026-12-20T09:00:00Z" },
  mention: "new",
});

const waiting = (sessionId: string, card: Ask, since = 0): Waiting => ({ sessionId, card, since });

type RecordedNotice = { spec: NoticeSpec; closed: boolean };

function harness(initial: Partial<AlertSettings> = {}) {
  const settings: AlertSettings = {
    dockIcon: "auto",
    dockBadge: true,
    dockBounce: "once",
    sound: "off",
    quietHours: "off",
    notifications: true,
    ...initial,
  };
  let winState: WindowState | null = { visible: true, minimized: false, focused: false };
  let anyFocused = false;
  let dark = true;
  let now = new Date(2026, 11, 16, 14, 0);
  let noticesSupported = true;
  let acceptAnswer = true;
  const openCards = new Map<string, Ask>();
  const names = new Map<string, string>();
  const notices: RecordedNotice[] = [];
  const badges: number[] = [];
  const dockIcons: string[] = [];
  const bounces: ("informational" | "critical")[] = [];
  let chimes = 0;
  const trays: { count: number; entries: readonly TrayEntry[] }[] = [];
  let windowShows = 0;
  const jumps: (string | null)[] = [];
  const answers: [string, unknown][] = [];

  const host: AlertsHost = {
    showNotice(spec) {
      if (!noticesSupported) return null;
      const rec: RecordedNotice = { spec, closed: false };
      notices.push(rec);
      return {
        close() {
          rec.closed = true;
        },
      };
    },
    setBadge: (count) => badges.push(count),
    setDockIcon: (file) => dockIcons.push(file),
    bounceDock: (type) => bounces.push(type),
    chime: () => {
      chimes++;
    },
    updateTray: (count, entries) => trays.push({ count, entries }),
    showWindow: () => {
      windowShows++;
    },
    jumpTo: (cardId) => jumps.push(cardId),
    windowState: () => winState,
    isAnyWindowFocused: () => anyFocused,
    isDark: () => dark,
    readSettings: () => settings,
    sessionName: (id) => names.get(id) ?? `Session ${id}`,
    card: (sessionId, cardId) => openCards.get(`${sessionId}\0${cardId}`),
    answerCard: (sessionId, msg) => {
      if (!acceptAnswer) return false;
      answers.push([sessionId, msg]);
      return true;
    },
    now: () => now,
  };

  const alerts = new Alerts(host);
  return {
    alerts,
    settings,
    notices,
    badges,
    dockIcons,
    bounces,
    trays,
    jumps,
    answers,
    names,
    openCards,
    chimes: () => chimes,
    windowShows: () => windowShows,
    setWindow: (w: WindowState | null) => {
      winState = w;
    },
    setAnyFocused: (v: boolean) => {
      anyFocused = v;
    },
    setDark: (v: boolean) => {
      dark = v;
    },
    setNow: (h: number, m = 0) => {
      now = new Date(2026, 11, 16, h, m);
    },
    setNoticesSupported: (v: boolean) => {
      noticesSupported = v;
    },
    setAcceptAnswer: (v: boolean) => {
      acceptAnswer = v;
    },
  };
}

describe("Alerts notifications and card actions", () => {
  it("notifies only when the main window exists and is out of sight", () => {
    const h = harness();
    const item = waiting("1", approval);

    h.setWindow(null);
    h.alerts.onCardOpened(item, true);
    expect(h.notices).toHaveLength(0);

    h.setWindow({ visible: true, minimized: false, focused: true });
    h.alerts.onCardOpened(item, true);
    expect(h.notices).toHaveLength(0);

    for (const w of [
      { visible: true, minimized: true, focused: false },
      { visible: false, minimized: false, focused: false },
      { visible: true, minimized: false, focused: false },
    ]) {
      h.setWindow(w);
      h.alerts.onCardOpened(item, false);
    }
    expect(h.notices).toHaveLength(3);
  });

  it("formats notice text and buttons per card kind, truncating long text", () => {
    const h = harness();
    const trust: Card = {
      id: "t1",
      kind: "trust",
      cwd: "/repo",
      settings: { files: [], hooks: [], mcpServers: [], unreadable: [] },
    };
    const screen: Ask = { kind: "screen", id: "sc", file: "pick.html", asker: "Main", confidence: null, openedAt: 0 };
    const many = Array.from({ length: 5 }, (_, i) => ({ label: `O${i}`, description: "" }));

    h.alerts.onCardOpened(waiting("1", { ...approval, detail: "x".repeat(500) }), true);
    h.alerts.onCardOpened(waiting("1", question()), false);
    h.alerts.onCardOpened(waiting("1", question({ multiSelect: true })), false);
    h.alerts.onCardOpened(waiting("1", question({}, 1)), false);
    h.alerts.onCardOpened(waiting("1", question({ options: many })), false);
    h.alerts.onCardOpened(waiting("1", trust), false);
    h.alerts.onCardOpened(waiting("1", { id: "c1", kind: "compact" }), false);
    h.alerts.onCardOpened(waiting("1", screen), false);
    h.alerts.onCardOpened(waiting("1", proposal), false);

    expect(h.notices[8]?.spec).toMatchObject({
      title: "Start 2 sessions?",
      body: "#4211 Date filter, #4215 Report export",
      actions: [],
    });
    expect(answerFor(proposal, 0)).toBeNull();
    expect(h.notices[0]?.spec).toMatchObject({
      title: "Claude wants to use Bash",
      body: `${"x".repeat(199)}…`,
      actions: ["Allow", "Deny"],
    });
    expect(h.notices[1]?.spec).toMatchObject({
      title: "Layout",
      body: "Which layout?",
      actions: ["Rail left", "Rail right"],
    });
    expect(h.notices[2]?.spec.actions).toEqual([]);
    expect(h.notices[3]?.spec).toMatchObject({ body: "Which layout? (+1 more)", actions: [] });
    expect(h.notices[4]?.spec.actions).toEqual([]);
    expect(h.notices[5]?.spec).toMatchObject({ title: "Trust this folder?", body: "/repo", actions: [] });
    expect(h.notices[6]?.spec).toMatchObject({
      title: "Hand off or compact?",
      body: "Claude Code held its automatic compact.",
      actions: [],
    });
    expect(h.notices[7]?.spec).toMatchObject({
      title: "Claude shows a screen",
      body: "pick.html · Main",
      actions: [],
    });
  });

  it("answers a coordinator's question from its notice only when the notice shows each answer whole", () => {
    const h = harness();
    const own = (label: string): Ask => ({
      ...{ id: label, kind: "question", coordinator: true },
      questions: [
        {
          ...{ question: "Which one rebases?", header: "Manifest", multiSelect: false },
          options: [label, "Leave both"].map((l) => ({ label: l, description: "" })),
        },
      ],
    });
    const long = own("#4220 first, #4215 rebases, and every later conflict in the manifest goes the same way");
    h.alerts.onCardOpened(waiting("1", own("#4220 first, #4215 rebases")), false);
    h.alerts.onCardOpened(waiting("1", long), false);
    expect(h.notices.map((n) => n.spec.actions)).toEqual([["#4220 first, #4215 rebases", "Leave both"], []]);
    expect(answerFor(long, 0)).toBeNull();
  });

  it("names a surface's choices on its notice, up to four, and answers with the one pressed", () => {
    const h = harness();
    const surface = (ids: string[], confidence: "high" | null, multi = false): Ask => ({
      kind: "surface",
      id: "s1",
      title: "Pick a layout",
      slot: "stage",
      asker: "Main",
      confidence,
      recommended: null,
      choices: ids.map((id) => ({ id, title: `Layout ${id}` })),
      multi,
      openedAt: 0,
    });
    const two = surface(["a", "b"], "high");
    h.openCards.set("1\0s1", two);
    h.alerts.onCardOpened(waiting("1", two), true);
    h.alerts.onCardOpened(waiting("1", surface(["a", "b", "c", "d", "e"], null)), false);
    expect(h.notices.map((n) => n.spec)).toMatchObject([
      { title: "Pick a layout", body: "Main · high confidence", actions: ["Layout a", "Layout b"] },
      { title: "Pick a layout", body: "Main", actions: [] },
    ]);
    h.notices[0]?.spec.onAction?.(1);
    expect(h.answers).toEqual([["1", { type: "surface-reply", id: "s1", reply: expect.stringContaining('"b"') }]]);
    expect(answerFor(two, 2)).toBeNull();
    // One press would leave out the other picks.
    const several = surface(["a", "b"], null, true);
    h.alerts.onCardOpened(waiting("1", several), false);
    expect(h.notices.at(-1)?.spec.actions).toEqual([]);
    expect(answerFor(several, 0)).toBeNull();
  });

  it("denies with an approval's second button, and has no third", () => {
    expect(answerFor(approval, 1)).toEqual({ type: "answer", id: "a1", answer: { decision: "deny" } });
    expect(answerFor(approval, 2)).toBeNull();
    expect(answerFor(approval, -1)).toBeNull();
  });

  it("answers via notice actions, opens window on card click, and closes notices on card close or outbox hold", () => {
    const h = harness();
    h.openCards.set("1\0a1", approval);
    h.openCards.set("1\0q1", question());
    const aItem = waiting("1", approval);
    const qItem = waiting("1", question());

    h.alerts.onCardOpened(aItem, true);
    h.alerts.onCardOpened(qItem, false);

    h.notices[0]?.spec.onClick();
    expect(h.windowShows()).toBe(1);

    h.notices[0]?.spec.onAction?.(0);
    h.notices[1]?.spec.onAction?.(1);
    expect(h.answers).toEqual([
      ["1", { type: "answer", id: "a1", answer: { decision: "allow" } }],
      ["1", { type: "answer", id: "q1", answer: { answers: { "Which layout?": "Rail right" } } }],
    ]);

    // Putting q1 in the outbox closes its notice so no second answer can be sent from it.
    h.alerts.onQueueChanged([aItem], [qItem]);
    expect(h.notices[1]?.closed).toBe(true);
    expect(h.notices[0]?.closed).toBe(false);

    // Closing a1 closes its notice too.
    h.alerts.onCardClosed(aItem);
    expect(h.notices[0]?.closed).toBe(true);
  });

  it("falls back to jumpTo when an outside answer is invalid, gone, held, or refused", () => {
    const h = harness();
    expect(answerFor(approval, 2)).toBeNull();
    expect(answerFor(question(), -1)).toBeNull();
    expect(answerFor(question({ multiSelect: true }), 0)).toBeNull();
    expect(
      answerFor({ kind: "screen", id: "sc", file: "a.html", asker: "M", confidence: null, openedAt: 0 }, 0),
    ).toBeNull();

    // Missing or held card -> jumps to window.
    h.alerts.answerFromOutside("1", "a1", 0);
    expect(h.jumps).toEqual(["a1"]);

    // Open card, invalid action index -> jumps to window.
    h.openCards.set("1\0a1", approval);
    h.alerts.answerFromOutside("1", "a1", 2);
    expect(h.jumps).toEqual(["a1", "a1"]);

    // Refused by session -> jumps to window.
    h.setAcceptAnswer(false);
    h.alerts.answerFromOutside("1", "a1", 0);
    expect(h.jumps).toEqual(["a1", "a1", "a1"]);
  });

  it("tracks PR-comment notices alongside card notices and closes them on seen, focus, and quit", () => {
    const h = harness();
    const c1 = comment(1);
    const c2 = comment(2, { pull: 99, author: "Sam", text: "Check null case" });
    const aItem = waiting("1", approval);

    h.alerts.onCommentsChanged([c1, c2], [c1, c2]);
    h.alerts.onCardOpened(aItem, false);
    h.alerts.onQueueChanged([aItem], []);

    expect(h.notices).toHaveLength(3);
    expect(h.notices[0]?.spec).toMatchObject({ title: "Mina commented on !42", body: "Comment 1" });
    h.notices[0]?.spec.onClick();
    expect(h.jumps).toEqual([null]);

    // Marking PR !42 seen removes c1 from active comments and closes only c1's notice.
    h.alerts.onCommentsChanged([c2], []);
    expect(h.notices[0]?.closed).toBe(true);
    expect(h.notices[1]?.closed).toBe(false);
    expect(h.notices[2]?.closed).toBe(false);

    // Focusing the main window clears BOTH remaining card and PR-comment notices.
    h.alerts.onMainWindowFocused();
    expect(h.notices[1]?.closed).toBe(true);
    expect(h.notices[2]?.closed).toBe(true);

    // New comment notice is also closed on quit (`clearAll`).
    const c3 = comment(3);
    h.alerts.onCommentsChanged([c2, c3], [c3]);
    expect(h.notices[3]?.closed).toBe(false);
    h.alerts.clearAll();
    expect(h.notices[3]?.closed).toBe(true);
  });
});

describe("Alerts unified waiting count, single bounce, chime and quiet hours", () => {
  it("alerts for a mention a read just found, counts those that wait, and closes a notice once it is answered", () => {
    const h = harness();
    h.alerts.onMentionsChanged([mention(9012), mention(9052)], [mention(9052)]);
    expect(h.notices.map((n) => n.spec.title)).toEqual(["Anna L. mentioned you on #9052"]);
    expect(h.notices[0]?.spec.body).toBe("In which language?");
    expect(h.bounces).toHaveLength(1);
    expect(h.badges.at(-1)).toBe(2);
    expect(h.trays.at(-1)?.entries[0]).toEqual({
      kind: "mention",
      cardId: "mention:shop/9012/1",
      label: "#9012 · Anna L.: In which language?",
    });
    h.notices[0]?.spec.onClick();
    expect(h.jumps).toEqual(["mention:shop/9052/1"]);
    // A mention that waits for days doesn't quiet the ones after it, but another mention finds the queue filled.
    h.alerts.onCardOpened(waiting("1", approval), true);
    h.alerts.onCommentsChanged([comment(1)], [comment(1)]);
    expect(h.bounces).toHaveLength(3);
    h.alerts.onCommentsChanged([], []);
    h.alerts.onMentionsChanged([mention(9012), mention(9052), mention(9055)], [mention(9055)]);
    expect(h.bounces).toHaveLength(3);
    h.alerts.onMentionsChanged([mention(9012)], []);
    expect(h.notices[0]?.closed).toBe(true);
    expect(h.badges.at(-1)).toBe(1);
  });

  it("alerts for a build that failed since the first read, once, and stops once it passes", () => {
    const h = harness();
    const at = (id: number, finished: string) => ({ ...build(id), finished });
    const read = (...items: ExplainedBuild[]): Builds => ({
      ...{ state: "synced", at: "2026-12-20T10:00:00Z", items, failures: [] },
      ...{ error: null, signInRefused: false, offline: false, next: null },
    });
    h.alerts.onBuildsChanged({ state: "syncing" });
    h.alerts.onBuildsChanged(read(build(5)));
    // One that the first read couldn't get failed before it all the same.
    h.alerts.onBuildsChanged(read(build(5), build(4)));
    expect(h.notices).toEqual([]);
    expect(h.badges.at(-1)).toBe(2);
    expect(h.trays.at(-1)?.entries[0]).toEqual({
      kind: "build",
      cardId: "build:shop/Payments/5/2026-12-20T09:00:00Z",
      label: "feature/9052-mask-logs: web failed",
    });
    const later = at(6, "2026-12-20T11:00:00Z");
    h.alerts.onBuildsChanged(read(later));
    // Its cause comes later, and is no news; nor is it when a read misses it.
    h.alerts.onBuildsChanged(read({ ...later, cause: { state: "reading" } }));
    expect(h.notices.map((n) => [n.spec.title, n.spec.body])).toEqual([
      ["The build on feature/9052-mask-logs failed", "web: npm test"],
    ]);
    h.notices[0]?.spec.onClick();
    expect(h.jumps).toEqual(["build:shop/Payments/6/2026-12-20T11:00:00Z"]);
    h.alerts.onBuildsChanged(read());
    expect(h.notices[0]?.closed).toBe(true);
    expect(h.badges.at(-1)).toBe(0);
    h.alerts.onBuildsChanged(read(later));
    expect(h.notices).toHaveLength(1);
  });

  it("bounces once across cards and PR comments on a 0 -> >0 transition and respects dockBounce and chime", () => {
    const h = harness({ sound: "chime", dockBounce: "until-seen" });
    const c1 = comment(1);
    const c2 = comment(2);
    const aItem = waiting("1", approval);

    // Two comments arrive into an empty queue: one critical bounce, two silent notices + chimes.
    h.alerts.onCommentsChanged([c1, c2], [c1, c2]);
    expect(h.bounces).toEqual(["critical"]);
    expect(h.chimes()).toBe(2);
    expect(h.notices[0]?.spec.silent).toBe(true);

    // A card arrives while comments already wait: no second bounce!
    h.alerts.onCardOpened(aItem, true);
    h.alerts.onQueueChanged([aItem], []);
    expect(h.bounces).toEqual(["critical"]);
    expect(h.alerts.waitingCount).toBe(3);
    expect(h.badges.at(-1)).toBe(3);

    // Clear both comments and card; the next card into the empty queue bounces once.
    h.alerts.onCommentsChanged([], []);
    h.alerts.onQueueChanged([], []);
    h.settings.dockBounce = "once";
    h.alerts.onCardOpened(aItem, true);
    h.alerts.onQueueChanged([aItem], []);
    expect(h.bounces).toEqual(["critical", "informational"]);

    // Setting dockBounce to never suppresses bounces; notifications: false still chimes.
    h.alerts.onQueueChanged([], []);
    h.settings.dockBounce = "never";
    h.settings.notifications = false;
    h.alerts.onCardOpened(aItem, true);
    expect(h.bounces).toEqual(["critical", "informational"]);
    expect(h.chimes()).toBe(5);
    expect(h.notices).toHaveLength(4);

    // Unsupported notifications still chime and bounce cleanly.
    h.settings.notifications = true;
    h.settings.dockBounce = "once";
    h.setNoticesSupported(false);
    h.alerts.onCardOpened(aItem, true);
    expect(h.bounces).toEqual(["critical", "informational", "informational"]);
  });

  it("suppresses notice, chime and bounce during quiet hours across midnight while still updating badge", () => {
    const h = harness({ quietHours: "22:00-08:00", sound: "chime", dockBounce: "once" });
    const aItem = waiting("1", approval);

    for (const [hour, min] of [
      [22, 0],
      [3, 30],
      [7, 59],
    ] as const) {
      h.setNow(hour, min);
      h.alerts.onCardOpened(aItem, true);
      h.alerts.onQueueChanged([aItem], []);
    }
    expect(h.notices).toHaveLength(0);
    expect(h.chimes()).toBe(0);
    expect(h.bounces).toEqual([]);
    expect(h.badges.at(-1)).toBe(1);

    h.alerts.onQueueChanged([], []);
    for (const [hour, min] of [
      [21, 59],
      [8, 0],
    ] as const) {
      h.setNow(hour, min);
      h.alerts.onCardOpened(aItem, true);
    }
    expect(h.notices).toHaveLength(2);
    expect(h.chimes()).toBe(2);
    expect(h.bounces).toEqual(["informational", "informational"]);
  });
});

it("stays silent about what a coordinator decided without you, and counts it nowhere", () => {
  const h = harness({ sound: "chime" });
  const coordinator = { id: "2", state: "running" as const };
  h.alerts.onSettingsChanged();
  h.alerts.onSessionsChanged([coordinator]);
  const shows = () => [h.badges.at(-1), h.trays.at(-1), h.dockIcons.at(-1)];
  const before = shows();
  const decided: SessionInfo = { ...coordinator, cwd: "/code/shop-web", startedAt: 0, decided: { count: 2, at: 1 } };
  h.alerts.onSessionsChanged([decided]);
  expect(shows()).toEqual(before);
  expect([h.notices, h.bounces, h.chimes()]).toEqual([[], [], 0]);
});

describe("a push to a pull request you review", () => {
  const review = (push?: ReviewPush) => ({ id: "2", state: "running" as const, ...(push && { push }) });
  const push: ReviewPush = { iteration: 3, answered: 2, threads: 4 };

  it("counts and alerts once, and stops when you open the session", () => {
    const h = harness();
    h.names.set("2", "Retry payments");
    h.alerts.onSessionsChanged([review()]);
    h.alerts.onSessionsChanged([review(push)]);
    expect(h.badges.at(-1)).toBe(1);
    expect(h.dockIcons.at(-1)).toBe("dock-waiting.png");
    expect(h.trays.at(-1)).toEqual({
      count: 1,
      entries: [{ kind: "push", sessionId: "2", label: "Retry payments: push 3 answers 2 of 4 threads" }],
    });
    expect(h.bounces).toEqual(["informational"]);
    expect(h.notices.map((n) => n.spec.title)).toEqual(["Push 3 to Retry payments"]);

    // The same push again is no news; a card beside it doesn't bounce a second time.
    h.alerts.onSessionsChanged([review(push)]);
    expect(h.notices).toHaveLength(1);
    h.alerts.onCardOpened(waiting("1", approval), true);
    expect(h.bounces).toHaveLength(1);

    h.notices[0]?.spec.onClick();
    expect(h.jumps).toEqual(["2"]);

    h.alerts.onSessionsChanged([review({ ...push, iteration: 4 })]);
    expect(h.notices[0]?.closed).toBe(true);
    expect(h.notices.at(-1)?.spec.title).toBe("Push 4 to Retry payments");

    h.alerts.onSessionsChanged([review()]);
    expect(h.notices.at(-1)?.closed).toBe(true);
    expect(h.badges.at(-1)).toBe(0);
    expect(h.trays.at(-1)).toEqual({ count: 0, entries: [] });
  });

  it("bounces the Dock once for pushes to two reviews at the same time", () => {
    const h = harness();
    const both = (news?: ReviewPush) => [review(news), { ...review(news), id: "3" }];
    h.alerts.onSessionsChanged(both());
    h.alerts.onSessionsChanged(both(push));
    expect(h.notices).toHaveLength(2);
    expect(h.bounces).toEqual(["informational"]);
  });

  it("counts one brought back at launch without alerting for it again", () => {
    const h = harness();
    h.alerts.onSessionsChanged([review(push)]);
    expect(h.badges.at(-1)).toBe(1);
    expect(h.notices).toEqual([]);
    expect(h.bounces).toEqual([]);
  });
});

describe("Alerts Dock state machine and Status ring entries", () => {
  it("tracks idle, working, unseen done, and waiting states, deduplicating identical icon files", () => {
    const h = harness({ dockIcon: "auto" });
    h.alerts.onSettingsChanged();
    expect(h.dockIcons).toEqual(["dock-idle.png"]);

    // Repeated call with same state does not set the icon again.
    h.alerts.onSettingsChanged();
    expect(h.dockIcons).toEqual(["dock-idle.png"]);

    // Session starts working -> working; ends while no window is focused -> done.
    h.alerts.onTurn("1", true);
    h.alerts.onTurn("2", true);
    h.alerts.onTurn("1", false);
    expect(h.dockIcons).toEqual(["dock-idle.png", "dock-working.png", "dock-done.png"]);

    // Waiting beats done unseen and working.
    h.alerts.onCommentsChanged([comment(1)], []);
    expect(h.dockIcons.at(-1)).toBe("dock-waiting.png");

    // Once comments clear, done unseen returns; focusing any window clears done unseen back to working.
    h.alerts.onCommentsChanged([], []);
    expect(h.dockIcons.at(-1)).toBe("dock-done.png");
    h.alerts.onAnyWindowFocused();
    expect(h.dockIcons.at(-1)).toBe("dock-working.png");

    // Turn ending while a window IS focused does not set done unseen.
    h.setAnyFocused(true);
    h.alerts.onTurn("2", false);
    expect(h.dockIcons.at(-1)).toBe("dock-idle.png");

    // Nor does the end of a turn nobody asked for, which still counts as working.
    h.setAnyFocused(false);
    h.alerts.onTurn("3", true, true);
    expect([h.dockIcons.at(-1), h.alerts.busySessions]).toEqual(["dock-working.png", 1]);
    h.alerts.onTurn("3", false, true);
    expect(h.dockIcons.at(-1)).toBe("dock-idle.png");

    // Stopping a working session drops it from working.
    h.alerts.onTurn("1", true);
    expect(h.dockIcons.at(-1)).toBe("dock-working.png");
    h.alerts.onSessionsChanged([{ id: "1", state: "stopped" }]);
    expect(h.dockIcons.at(-1)).toBe("dock-idle.png");
  });

  it("draws the Dock icon again when MoonVane comes back to the Dock", () => {
    const h = harness({ dockIcon: "auto" });
    h.alerts.onSettingsChanged();
    h.alerts.onDockShown();
    expect(h.dockIcons).toEqual(["dock-idle.png", "dock-idle.png"]);
  });

  it("counts a session as busy once while its turn runs or its card waits", () => {
    const h = harness();
    expect(h.alerts.busySessions).toBe(0);
    h.alerts.onTurn("1", true);
    h.alerts.onQueueChanged([waiting("1", approval), waiting("2", approval)], []);
    expect(h.alerts.busySessions).toBe(2);
    h.alerts.onQueueChanged([], []);
    h.alerts.onTurn("1", false);
    expect(h.alerts.busySessions).toBe(0);
  });

  it("counts a session as busy while background work outlives its turn, until it ends or the session stops", () => {
    const h = harness();
    h.alerts.onTurn("1", true);
    h.alerts.onBackground("1", true);
    h.alerts.onTurn("1", false);
    expect(h.alerts.busySessions).toBe(1);
    h.alerts.onBackground("1", false);
    expect(h.alerts.busySessions).toBe(0);
    h.alerts.onBackground("1", true);
    h.alerts.onSessionsChanged([{ id: "1", state: "stopped" }]);
    expect(h.alerts.busySessions).toBe(0);
  });

  it("picks Latte or Mocha icon files by dockIcon setting and OS theme", () => {
    const h = harness({ dockIcon: "auto" });
    h.setDark(true);
    h.alerts.onSettingsChanged();
    h.setDark(false);
    h.alerts.onThemeUpdated();
    h.settings.dockIcon = "mocha";
    h.alerts.onSettingsChanged();
    h.settings.dockIcon = "latte";
    h.setDark(true);
    h.alerts.onSettingsChanged();
    expect(h.dockIcons).toEqual(["dock-idle.png", "dock-idle-latte.png", "dock-idle.png", "dock-idle-latte.png"]);
  });

  it("formats Status ring entries with session names, flattened multi-line commands, and combined waiting count", () => {
    const h = harness();
    h.names.set("1", "Dark mode switch");
    h.names.set("2", "dotfiles");
    const multi: Card = { ...approval, detail: "npm test\n  && rm -rf build" };
    const trust: Card = {
      id: "t1",
      kind: "trust",
      cwd: "/r",
      settings: { files: [], hooks: [], mcpServers: [], unreadable: [] },
    };
    const screen: Ask = { kind: "screen", id: "sc", file: "pick.html", asker: "Main", confidence: null, openedAt: 0 };

    h.alerts.onCommentsChanged([comment(1)], []);
    h.alerts.onQueueChanged(
      [waiting("1", multi), waiting("2", question()), waiting("1", trust), waiting("2", screen)],
      [],
    );

    expect(h.trays.at(-1)).toEqual({
      count: 5,
      entries: [
        {
          kind: "card",
          sessionId: "1",
          cardId: "a1",
          label: "Dark mode switch: Bash: npm test && rm -rf build",
          answers: ["Allow", "Deny"],
        },
        {
          kind: "card",
          sessionId: "2",
          cardId: "q1",
          label: "dotfiles: Which layout?",
          answers: ["Rail left", "Rail right"],
        },
        { kind: "card", sessionId: "1", cardId: "t1", label: "Dark mode switch: Trust this folder?", answers: [] },
        { kind: "card", sessionId: "2", cardId: "sc", label: "dotfiles: pick.html", answers: [] },
        { kind: "comment", label: "!42 · Mina: Comment 1" },
      ],
    });

    // When only PR comments wait, the tray still lists them so the menu never says "Nothing needs you" under a count.
    h.alerts.onQueueChanged([], []);
    expect(h.trays.at(-1)).toEqual({
      count: 1,
      entries: [{ kind: "comment", label: "!42 · Mina: Comment 1" }],
    });

    // Turning dockBadge off zeroes the badge while keeping tray count intact.
    h.settings.dockBadge = false;
    h.alerts.onSettingsChanged();
    expect(h.badges.at(-1)).toBe(0);
    h.alerts.refreshTray();
    expect(h.trays.at(-1)?.count).toBe(1);
  });
});
