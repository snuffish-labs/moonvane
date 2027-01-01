// What the demonstrations of the group Pull requests start from.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { SessionInfo } from "../../../main/sessions/sessions.js";
import type { MoonVaneBridge } from "../../../shared/ipc.js";
import { keyOf } from "../../pulls/next.js";
import type { BridgeData } from "../bridge.js";
import { hello, start } from "../demo-data.js";
import { file, line } from "../diff-lines.js";
import { FOLLOWS, HELLO, ITEMS, session } from "../item-data.js";
import { orderDiffs, pullList } from "../pull-list-data.js";
import {
  placed,
  reviewSession,
  reviewSkills,
  teamReview,
  yourFailedBuilds,
  yourFailedPull,
  yourNextSteps,
  yourPull,
  yourThreads,
} from "../pull-review-data.js";
import {
  retryDefinitions,
  retryDiffs,
  retryPull,
  retryPushed,
  retryPushes,
  retryPushRead,
  retryThreads,
} from "../retry-pull-data.js";
import { type Start, say } from "../start.js";

const now = Date.now();
const MIN = 60_000;

const synced = (pulls: InboxPull[], at = now): BridgeData["inbox"] => ({
  ...{ state: "synced", at: new Date(at).toISOString(), pulls, failures: [], error: null },
});
const list = (): BridgeData => ({ ...start, inbox: synced(pullList(now)), pullDiffs: orderDiffs });

/** Has `sync` tell the window of these pull requests, as main does after it read them again. */
function syncs(bridge: MoonVaneBridge): (pulls: InboxPull[]) => void {
  const { onChange } = bridge.pulls;
  const told = new Set<Parameters<typeof onChange>[0]>();
  bridge.pulls.onChange = (fn, onError) => {
    told.add(fn);
    return onChange(fn, onError);
  };
  return (pulls) => {
    for (const fn of told) fn(synced(pulls, Date.now()));
  };
}

/** The session of a pull request of yours, on its branch. */
const ownSession = (id: number, title: string, repository: string, source: string): SessionInfo => ({
  ...{ id: "8", cwd: `/Users/me/pull-clones/contoso/${repository}-pr-${id}`, state: "running", startedAt: now },
  own: { organization: "contoso", repositoryId: `r-${repository}`, repository, source, id, title },
});

/** What a session of Claude's says as its answer to what it was just asked. */
function answers(session: string, text: string): void {
  const [runId, messageId] = [`run-${session}`, `answer-${session}`];
  const events = [
    { type: "RUN_STARTED", runId, threadId: session },
    { type: "TEXT_MESSAGE_START", messageId, role: "assistant" },
    { type: "TEXT_MESSAGE_CONTENT", messageId, delta: text },
    { type: "TEXT_MESSAGE_END", messageId },
    { type: "RUN_FINISHED", runId, threadId: session, finishReason: "stop" },
  ];
  say(session, ...events.map((chunk) => ({ type: "agui", chunk })), { type: "busy", busy: false });
}

/** What each dependency update that passed changes, by its pull request. */
const UPDATES: Record<number, [name: string, from: string, to: string]> = {
  1486: ["vite", "7.3.1", "7.4.0"],
  1487: ["zod", "4.2.1", "4.3.0"],
  1488: ["postcss", "8.5.6", "8.6.0"],
  1489: ["pg", "8.17.2", "8.18.0"],
};
const updateDiff = ([name, from, to]: [name: string, from: string, to: string]): FileDiff[] => [
  placed(
    file("package.json", "modified", 1, 1, [
      line("context", '  "dependencies": {', 21, 21),
      line("del", `    "${name}": "${from}",`, 22),
      line("add", `    "${name}": "${to}",`, undefined, 22),
    ]),
  ),
];

const others = pullList(now).filter((p) => p.id !== 1482 && p.id !== 1466);
/** Anna's pull request first in the list, and the session its review opens as. */
const toReview = (over: Partial<BridgeData> = {}): BridgeData => ({
  ...start,
  inbox: synced([retryPull, ...others]),
  pullDiffs: retryDiffs,
  review: reviewSession,
  definitions: retryDefinitions,
  said: {
    ...start.said,
    [reviewSession.id]: [{ ...hello(reviewSession.cwd, "", 34_000, false), messages: [] }],
  },
  ...over,
});

/** Where only a push's files show, a suggestion on another file would stand over them. */
const withoutSuggestions: InboxPull = {
  ...retryPull,
  firstRead:
    retryPull.firstRead?.state === "read"
      ? { state: "read", read: { ...retryPull.firstRead.read, comments: [] } }
      : null,
};

/** What changed from one push to the other, where main is asked for that and not for the whole pull request. */
const diffOfPushes = (bridge: MoonVaneBridge) => {
  bridge.pulls.diff = async (_pull, range) => (range && range.from > 0 ? retryPushed : retryDiffs);
};

const yoursSession = ownSession(yourPull.id, yourPull.title, yourPull.repository, yourPull.source);
/** The pull request of yours that Jonas waits for you on, with the session its comments are worked through in. */
const yours = (over: Partial<BridgeData>, pull = yourPull): BridgeData => ({
  ...start,
  inbox: synced([{ ...pull, toWorkThrough: 4 }, ...pullList(now).filter((p) => p.group !== "yours")]),
  own: yoursSession,
  said: {
    ...start.said,
    [yoursSession.id]: [{ ...hello(yoursSession.cwd, "", 26_000, false), messages: [] }],
  },
  ...over,
});

export const starts: Record<string, () => Start> = {
  "the list": () => ({ data: list() }),
  "one for a work item": () => {
    const { item } = ITEMS;
    const pulls = item.pulls.map((p) => ({ ...p, id: 1482, title: "Checkout: retry failed card payments" }));
    return { data: { ...list(), items: { [item.id]: { ...item, organization: "contoso", pulls } } } };
  },
  "a list from before": () => {
    const all = pullList(now);
    const [first, ...rest] = all;
    return {
      data: { ...list(), inbox: synced(rest, now - 12 * MIN) },
      answers: (bridge) => {
        const sync = syncs(bridge);
        bridge.pulls.syncNow = async () => sync(first ? [first, ...rest] : rest);
      },
    };
  },
  updates: () => ({
    data: list(),
    answers: (bridge) => {
      bridge.pulls.diff = async ({ id }) => updateDiff(UPDATES[id] ?? ["sharp", "0.35.1", "0.36.0"]);
      bridge.pulls.post = async () => ({ posted: 0, settled: 0, error: null, unsure: false });
    },
  }),
  "one to merge": () => ({
    data: list(),
    answers: (bridge) => {
      bridge.pulls.merge = async () => "merged";
    },
  }),
  "a draft": () => ({
    data: list(),
    answers: (bridge) => {
      bridge.pulls.markReady = async () => undefined;
    },
  }),
  "a conflict": () => {
    const own = ownSession(1459, "Checkout: keep the cart when the session expires", "shop-web", "feature/keep-cart");
    return {
      data: {
        ...list(),
        own,
        said: { ...start.said, [own.id]: [{ ...hello(own.cwd, "", 21_000, false), messages: [] }] },
      },
      answers: (bridge) => {
        bridge.pulls.target = async () => "refs/moonvane/target/main";
      },
      happens: {
        "Claude solves it": () =>
          answers(
            own.id,
            "The conflict is solved and committed. Both sides changed `cartStorage.ts`: main renamed the key, and you made it last 30 days. I kept both. The 14 cart tests pass.",
          ),
      },
    };
  },
  "one to review": () => ({
    data: toReview(),
    happens: {
      "Claude answers": () =>
        answers(
          reviewSession.id,
          "No. It charges every order that is due and never reads its status. An order that was paid by the webhook meanwhile is charged again.",
        ),
    },
  }),
  "one with findings": () => ({
    data: {
      ...toReview(),
      inbox: synced([withoutSuggestions, ...others]),
      reviewSkills,
      findings: {
        [keyOf(retryPull)]: [
          {
            ...{ ...teamReview, commit: retryPull.head ?? "" },
            findings: teamReview.findings.filter((f) => f.path === "src/payments/PaymentRetryWorker.ts"),
          },
        ],
      },
    },
  }),
  "one with threads": () => ({
    data: toReview({ threads: retryThreads, iterations: retryPushes, pushRead: retryPushRead }),
    answers: diffOfPushes,
  }),
  "one with pushes": () => ({
    data: { ...toReview({ iterations: retryPushes }), inbox: synced([withoutSuggestions, ...others]) },
    answers: diffOfPushes,
  }),
  "one with a new push": () => ({
    data: {
      ...toReview({ iterations: retryPushes.map((p) => ({ ...p, reviewed: p.id === 1 })) }),
      inbox: synced([
        {
          ...{ ...withoutSuggestions, group: "updated" },
          reviewers: retryPull.reviewers.map((r) => (r.id === "me" ? { ...r, vote: -5 } : r)),
        },
        ...others,
      ]),
    },
    answers: diffOfPushes,
  }),
  "one to finish": () => ({
    data: toReview(),
    answers: (bridge) => {
      bridge.pulls.post = async (_pull, comments, settles) => ({
        ...{ posted: comments.length, settled: settles.length, error: null, unsure: false },
      });
    },
  }),
  "comments on yours": () => ({
    data: yours({ threads: yourThreads, suggestions: yourNextSteps }),
    happens: {
      "Claude fixes it": () =>
        answers(yoursSession.id, "Amount keeps its width now, and Retry shrinks instead. It is committed, not pushed."),
    },
  }),
  "a failed build on yours": () => ({
    data: yours({ threads: yourThreads, suggestions: yourNextSteps, builds: yourFailedBuilds }, yourFailedPull),
  }),
  "fixes to push": () => ({
    data: yours({ threads: yourThreads.map((t) => (t.id === 1 || t.id === 4 ? { ...t, status: "fixed" } : t)) }),
    answers: (bridge) => {
      let ahead = ["Keep the Amount column's width", "Fix a typo in the README"];
      bridge.pulls.fixState = async () => ({ head: "f".repeat(40), ahead, behind: 0 });
      bridge.pulls.push = async () => {
        ahead = [];
      };
      bridge.pulls.setWaiting = async () => undefined;
    },
  }),
  "a session for an item": () => {
    let follows: Parameters<MoonVaneBridge["follows"]["onChange"]>[0] = () => undefined;
    return {
      data: { ...start, sessions: [session("1", "Stop retries on cancel")], said: { "1": [HELLO] } },
      answers: (bridge) => {
        bridge.follows.onChange = (fn) => {
          follows = fn;
          fn([]);
          return () => undefined;
        };
      },
      happens: {
        "The pull request opens": () => {
          const follow = FOLLOWS["follow-opened"];
          if (follow) follows([{ item: { organization: "shop", id: 9106 }, sessions: ["1"], at: Date.now(), follow }]);
        },
      },
    };
  },
};
