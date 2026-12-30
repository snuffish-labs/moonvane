// What the demonstrations of the group Coordinator start from: the boards' made-up day in shop-web, from the message
// that starts its coordinator to the morning after, each at its own time.

import { type Card, REPORT_TOOL } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { SessionInfo } from "../../../main/sessions/sessions.js";
import type { Waiting } from "../../../shared/cards.js";
import type { MoonVaneBridge } from "../../../shared/ipc.js";
import type { Landing } from "../../../shared/landing.js";
import type { BridgeData } from "../bridge.js";
import {
  allFourDone,
  allFourLanded,
  asksWhichFirst,
  backAfterQuit,
  beforeCoordinator,
  briefedSessions,
  clockAt,
  decidedAlone,
  draftOf,
  endDate,
  itsNotes,
  itsRules,
  passesOn,
  proposesPictures,
  proposesPlan,
  proposesSessions,
  REOPENED_AT,
  sessionAsks,
  sessionStopped,
  takenBack,
  toldUnderWord,
  twoRepositories,
  windowFull,
  withWaysOut,
} from "../coordinator-data.js";
import { calls, came, playedSession, writes } from "../played-session.js";
import { settings } from "../settings-data.js";
import { arrange, list, queue, type Start, say } from "../start.js";

/** The coordinator, and the sessions it starts. */
const [COORDINATOR, FILTER, EXPORT, UPGRADE] = ["2", "3", "4", "5"] as const;
const API = "/Users/me/code/shop-api";

type Hello = { messages: UIMessage[]; cards: Card[] };
const helloOf = (data: BridgeData, session: string): Hello => {
  const [hello] = data.said?.[session] ?? [];
  if (!hello) throw new Error(`Session ${session} has nothing to say`);
  return hello as Hello;
};

/** `data` with something else in what `session` says on connecting. */
const saying = (data: BridgeData, session: string, rest: object): BridgeData => ({
  ...data,
  said: { ...data.said, [session]: [{ ...helloOf(data, session), ...rest }] },
});

/** The day goes on to `next`: its rows, what waits, and what `sessions` say of themselves. */
function goesTo(next: BridgeData, ...sessions: string[]): void {
  list(next.sessions);
  if (next.workspaces) arrange(next.workspaces);
  queue(next.waiting);
  for (const session of sessions) say(session, helloOf(next, session));
}

/** What the window hears of now and after each change, as main keeps it. */
function kept<T>(first: T) {
  let now = first;
  let hear: (now: T) => void = () => undefined;
  return {
    now: () => now,
    hears: (fn: (now: T) => void) => {
      hear = fn;
      fn(now);
      return () => undefined;
    },
    becomes: (next: T) => {
      now = next;
      hear(next);
    },
  };
}

/** The three as they start, before anything woke their coordinator. */
function justStarted(): BridgeData {
  const data = briefedSessions();
  return saying(
    {
      ...data,
      sessions: data.sessions.map((s) => (s.id === COORDINATOR ? { ...s, tokens: 3000, wakes: 0 } : s)),
    },
    COORDINATOR,
    { messages: helloOf(data, COORDINATOR).messages.slice(0, 2) },
  );
}

/** All four are done, and their order can be moved and pushed as main does it, but for the push itself. */
const lands = (): Pick<Start, "data" | "at" | "answers"> => {
  const data = allFourDone();
  const orders = kept<Landing[]>(data.landing?.[COORDINATOR] ?? []);
  const change = (by: (order: Landing) => Landing) => orders.becomes(orders.now().map(by));
  let { sessions } = data;
  /** The window's sessions, with where each is on its way out now. */
  const listed = () => list(withWaysOut({ ...data, sessions, landing: { [COORDINATOR]: orders.now() } }).sessions);
  const answers = (bridge: MoonVaneBridge) => {
    bridge.landing = {
      // Nothing is left to commit in the example, so Commit isn't there to press.
      ...bridge.landing,
      on: (_, fn) => orders.hears(fn),
      move: async (_, session, by) =>
        change((order) => {
          const rows = [...order.rows];
          const at = rows.findIndex((r) => r.session === session);
          const [row] = rows.splice(at, 1);
          if (row) rows.splice(at + by, 0, row);
          return { ...order, yours: true, rows };
        }),
      leaveOut: async (_, session, out) => {
        change((order) => ({
          ...order,
          rows: order.rows.map(({ leftOut, ...r }) => ({
            ...r,
            ...((r.session === session ? out : leftOut) && { leftOut: true }),
          })),
        }));
        listed();
      },
      push: async (_, { leaves }) => {
        const goes = orders.now().flatMap((o) => o.rows.filter((r) => !r.pushed && !leaves.includes(r.session)));
        for (const { session } of goes) {
          change((order) => ({ ...order, pushing: session }));
          await new Promise((done) => setTimeout(done, 300));
          const at = Date.now();
          change((order) => ({
            ...order,
            rows: order.rows.map((r, i) =>
              r.session === session ? { ...r, pushed: { at }, pull: { ...draftOf(i), at } } : r,
            ),
          }));
        }
        change(({ pushing: _, ...order }) => order);
        const landed = allFourLanded().sessions;
        sessions = sessions.map((s) => (leaves.includes(s.id) ? s : (landed.find((one) => one.id === s.id) ?? s)));
        listed();
      },
    };
  };
  return { data, at: clockAt(9, 11), answers };
};

export const starts: Record<string, () => Start> = {
  "no coordinator yet": () => {
    const next = proposesSessions();
    const [coordinator, ...others] = next.sessions;
    const [proposal] = next.waiting as Waiting[];
    const [, answer] = helloOf(next, COORDINATOR).messages;
    if (!coordinator || !proposal || !answer) throw new Error("The coordinator proposes nothing");
    const asks = answer.parts.find((p) => p.type === "tool-call");
    const says = answer.parts.find((p) => p.type === "text");
    return {
      data: {
        ...beforeCoordinator,
        said: {
          ...next.said,
          [COORDINATOR]: [{ ...helloOf(next, COORDINATOR), busy: false, messages: [], cards: [] }],
        },
      },
      at: clockAt(8, 38),
      answers: (bridge) => {
        bridge.start = async () => {
          list([{ ...coordinator, tokens: 0 }, ...others]);
          return COORDINATOR;
        };
      },
      happens: {
        "The coordinator proposes": () =>
          playedSession(COORDINATOR).answers(
            [
              ...writes("m1", says?.content ?? ""),
              ...calls("start", asks?.name ?? "", asks?.input as Record<string, unknown>),
            ],
            () => {
              say(COORDINATOR, { type: "card", card: proposal.card });
              list(next.sessions);
              queue([{ ...proposal, since: Date.now() }]);
            },
          ),
      },
    };
  },
  "it proposes three": () => {
    const next = justStarted();
    const data = proposesSessions();
    return {
      data: { ...data, said: { ...next.said, [COORDINATOR]: data.said?.[COORDINATOR] ?? [] } },
      at: clockAt(8, 41),
      answers: (bridge) => {
        bridge.needsYou.answer = async () => true;
      },
      happens: {
        "They start": () => {
          say(COORDINATOR, { type: "card-closed", id: "proposal" });
          goesTo(next, COORDINATOR);
        },
      },
    };
  },
  "it proposes a plan": () => ({ data: proposesPlan(), at: clockAt(8, 41) }),
  "it passes pictures on": () => ({ data: proposesPictures(), at: clockAt(8, 41) }),
  "three at work": () => {
    const data = briefedSessions();
    const asks = sessionAsks();
    const filter = playedSession(FILTER, helloOf(data, FILTER).messages);
    const report = {
      done: "the date filter works on whole days, with a test",
      left: "nothing",
      learned: "the full test run takes 4 minutes",
    };
    const change = (rest: Partial<SessionInfo>) =>
      list(data.sessions.map((s) => (s.id === FILTER ? { ...s, ...rest } : s)));
    return {
      data,
      at: clockAt(9, 30),
      happens: {
        "#4211 asks": () => {
          say(FILTER, { type: "card", card: endDate });
          list(data.sessions.map((s) => asks.sessions.find((a) => a.id === s.id && s.id === FILTER) ?? s));
          queue(asks.waiting);
        },
        "A minute has gone": () => goesTo(asks, COORDINATOR),
        "#4211 is done": () =>
          filter.goesOn(
            [
              ...calls("report", REPORT_TOOL, report),
              came("report"),
              ...writes("done", "The report list filters on whole days now, and a test holds it to that."),
            ],
            () => {
              filter.ends();
              const checked = { tests: "passed" as const, count: 321 };
              change({ done: true, checked, turns: 4, workLeft: { commits: 3, files: 0 } });
            },
          ),
      },
    };
  },
  "it decided two things": () => {
    const after = takenBack();
    const data = saying(decidedAlone(), EXPORT, { busy: true });
    const decided = kept(data.decided ?? {});
    return {
      data: { ...data, said: { ...data.said, [UPGRADE]: after.said?.[UPGRADE] ?? [] } },
      at: clockAt(12, 12),
      answers: (bridge) => {
        bridge.decided = (fn) => decided.hears(fn);
        bridge.takeBack = async () => {
          decided.becomes(after.decided ?? {});
          return null;
        };
      },
    };
  },
  "it has rules": () => {
    const data = saying(itsRules(), EXPORT, { busy: true });
    const rules = kept(data.rules?.[COORDINATOR] ?? { words: [], standing: [] });
    return {
      data,
      at: clockAt(12, 14),
      answers: (bridge) => {
        bridge.rules = {
          on: (_, fn) => rules.hears(fn),
          add: async (_, folder, text) => {
            const { words, standing } = rules.now();
            rules.becomes({ words, standing: [...standing, { id: text, folder, text, usedAt: [] }] });
          },
          remove: async (_id, _folder, rule) => {
            const { words, standing } = rules.now();
            rules.becomes({ words, standing: standing.filter((r) => r.id !== rule) });
          },
        };
      },
    };
  },
  "one asks what no rule covers": () => {
    const asked = helloOf(toldUnderWord(), EXPORT).messages;
    const data = saying(passesOn(), EXPORT, { messages: asked });
    const rules = kept(data.rules?.[COORDINATOR] ?? { words: [], standing: [] });
    const exports = playedSession(EXPORT, asked);
    return {
      data,
      at: clockAt(12, 41),
      answers: (bridge) => {
        bridge.rules.on = (_, fn) => rules.hears(fn);
        bridge.rules.add = async (_, folder, text) => {
          const { words, standing } = rules.now();
          rules.becomes({ words, standing: [...standing, { id: text, folder, text, usedAt: [] }] });
        };
      },
      happens: {
        "#4215 goes on": () => {
          list(data.sessions.map(({ asked, ...s }) => (s.id === EXPORT || !asked ? s : { ...s, asked })));
          exports.answers([
            ...calls("add", "Bash", { command: "npm install --save-exact pdf-lib" }),
            came("add"),
            ...writes("m1", "The PDF library is in the project, pinned to one version."),
          ]);
        },
      },
    };
  },
  "it has notes": () => {
    const data = saying(itsNotes(), EXPORT, { busy: true });
    const notes = kept(data.notes?.[COORDINATOR] ?? []);
    return {
      data,
      at: clockAt(12, 12),
      answers: (bridge) => {
        bridge.notes.on = (_, fn) => notes.hears(fn);
        bridge.notes.add = async (_, folder, subject, text) => {
          const note = { id: text, text, from: null, at: Date.now() };
          notes.becomes(
            notes.now().map((n) => {
              if (n.folder !== folder) return n;
              const its = n.subjects.find((s) => s.name === subject) ?? { name: subject, notes: [] };
              const others = n.subjects.filter((s) => s !== its);
              return { ...n, subjects: [...others, { ...its, notes: [...its.notes, note] }] };
            }),
          );
        };
      },
    };
  },
  "all four are done": lands,
  "a second folder": () => {
    // Without the session that is in shop-api already.
    const { sessions, workspaces = [], ...data } = saying(decidedAlone(), EXPORT, { busy: true });
    const [its] = workspaces;
    const { worksIn = [] } = twoRepositories();
    const inBoth = sessions
      .filter((s) => s.id !== "1")
      .map((s) => (s.id === COORDINATOR ? { ...s, folders: [API] } : s));
    const endpoint: SessionInfo = {
      ...{ id: "6", title: "#4216 Reports endpoint", cwd: API, state: "running", startedAt: clockAt(12, 12) },
      ...{ startedBy: COORDINATOR, startedIn: API, begunAt: clockAt(12, 12), task: "Reading the endpoints" },
      branch: { name: "lanes/4216-reports-endpoint", pushed: false },
    };
    const working = { ...helloOf(briefedSessions(), UPGRADE), threadId: "6", messages: [] };
    return {
      data: {
        ...data,
        sessions: sessions.filter((s) => s.id !== "1"),
        ...{ worksIn, workspaces: its ? [its] : [], said: { ...data.said, "6": [working] } },
      },
      at: clockAt(12, 12),
      answers: (bridge) => {
        bridge.addFolder = async () => list(inBoth);
      },
      happens: {
        "It starts one there": () => {
          list([...inBoth, endpoint]);
          const tabs = [COORDINATOR, FILTER, EXPORT, UPGRADE, endpoint.id];
          arrange([{ id: "w1", root: { kind: "pane", id: "p1", tabs, active: COORDINATOR }, focus: COORDINATOR }]);
        },
      },
    };
  },
  "two would conflict": () => {
    const data = saying(asksWhichFirst(), EXPORT, { busy: true });
    return {
      data,
      at: clockAt(13, 21),
      happens: {
        "It tells #4215": () => {
          const itself = playedSession(COORDINATOR, helloOf(data, COORDINATOR).messages);
          for (const { id } of helloOf(data, COORDINATOR).cards) say(COORDINATOR, { type: "card-closed", id });
          queue([]);
          const answered = { answeredAt: Date.now(), word: "0a1b2c3d", answer: "#4220 first, #4215 rebases" };
          itself.goesOn(
            [came("ask", JSON.stringify(answered)), ...writes("m1", "Told #4215 to rebase on #4220's branch.")],
            () => itself.ends(),
          );
        },
      },
    };
  },
  "one has stopped": () => {
    const data = sessionStopped();
    const again = windowFull(false);
    return {
      data,
      at: clockAt(13, 46),
      answers: (bridge) => {
        bridge.restart = async () => {
          const becomes = (rest: SessionInfo) => list(data.sessions.map((s) => (s.id === EXPORT ? rest : s)));
          const running = again.sessions.find((s) => s.id === EXPORT);
          if (!running || !data.said) return false;
          data.said[EXPORT] = [helloOf(again, EXPORT)];
          becomes({ ...running, state: "starting" });
          setTimeout(() => becomes(running), 300);
          return false;
        };
      },
    };
  },
  "the window is nearly used": () => {
    const data = windowFull(false);
    const raised = windowFull(true);
    if (!data.limits || !raised.limits) throw new Error("The limits aren't there");
    const limits = kept(data.limits);
    const after = raised.limits;
    return {
      data: { ...data, settings },
      at: clockAt(14, 9),
      answers: (bridge) => {
        bridge.settings.effort = async () => ({ model: "Opus 5.5", level: null, levels: ["low", "medium", "high"] });
        bridge.limits = (fn) => limits.hears(fn);
        bridge.raiseForToday = async () => {
          limits.becomes({ ...after, raisedAt: Date.now() });
          goesTo(raised, COORDINATOR);
        };
      },
    };
  },
  "the morning after": () => {
    const { words = [], standing = [] } = itsRules().rules?.[COORDINATOR] ?? {};
    // It let both sessions go on as MoonVane opened.
    const used = standing.map((r) =>
      r.text === "Go on after a restart" ? { ...r, usedAt: [REOPENED_AT, REOPENED_AT] } : r,
    );
    return {
      data: { ...backAfterQuit(), rules: { [COORDINATOR]: { words, standing: used } } },
      at: REOPENED_AT + 60_000,
    };
  },
};
