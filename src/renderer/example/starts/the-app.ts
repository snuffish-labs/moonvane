// What the demonstrations of the group Settings and the app start from.

import type { UsageInfo } from "@moonvane/core/protocol";
import type { Settings } from "../../../shared/settings.js";
import type { BridgeData } from "../bridge.js";
import { FOLDER, hello, start, started, waiting } from "../demo-data.js";
import { failedBuild } from "../devops-data.js";
import { ITEMS } from "../item-data.js";
import { performanceDay } from "../performance-data.js";
import { answerSettings } from "../settings-answers.js";
import { queue, type Start, say } from "../start.js";
import { discussions, THREADS } from "../thread-data.js";
import { pictureOfPage } from "../window-picture.js";
import { withEntries } from "../with-entries.js";

const now = Date.now();
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const seconds = (ms: number) => Math.floor(ms / 1000);

const two: BridgeData = { ...start, waiting };

/** A failed build and a mention, which each count or don't as Settings says. */
const fromDevOps: BridgeData = {
  ...start,
  builds: failedBuild(now),
  discussions: discussions(THREADS.slice(0, 1)),
  items: { 9012: ITEMS.item },
};
const counted = ({ countBuilds, countMentions }: Settings) => {
  const { builds, discussions: named, ...rest } = fromDevOps;
  return withEntries({
    ...rest,
    ...(countBuilds && builds && { builds }),
    ...(countMentions && named && { discussions: named }),
  }).waiting;
};

/** What a session tells of its use: its own, and how much of the plan's 5-hour window is gone. */
const usage = (tokens: number, costUsd: number, turns: number, used: number, status = "allowed") => ({
  ...hello(FOLDER, "", tokens).usage,
  ...{ costUsd, turns, tokens: { input: tokens, output: tokens / 10, cacheRead: tokens * 4, cacheWrite: 0 } },
  rateLimits: [
    { window: "five_hour", utilization: used, resetsAt: seconds(now + 130 * MIN), status },
    { window: "seven_day", utilization: 21, resetsAt: seconds(now + 4 * DAY), status: "allowed" },
  ] satisfies UsageInfo["rateLimits"] | object[],
});
const used: BridgeData = {
  ...two,
  said: {
    "1": [{ ...hello(FOLDER, "Say why in the refund email", 120_000), usage: usage(120_000, 1.84, 6, 34) }],
    "2": [
      { ...hello("/Users/me/Projects/shop-api", "Retry failed webhooks", 210_000), usage: usage(210_000, 3.1, 9, 34) },
    ],
    "3": [
      {
        ...hello("/Users/me/Projects/docs-site", "Take the docs screenshots again", 64_000, false),
        usage: usage(64_000, 0.72, 3, 34),
      },
    ],
  },
};
/** `ago` days ago by the calendar here, as main's file of what was spent has it. */
const dayOf = (ago: number) => new Date(now - ago * DAY).toLocaleDateString("sv-SE");

export const starts: Record<string, () => Start> = {
  "your settings": () => ({ data: two, answers: (bridge) => answerSettings(bridge) }),
  "a build and a mention": () => ({
    data: fromDevOps,
    answers: (bridge) => answerSettings(bridge, { onSaved: (settings) => queue(counted(settings)) }),
  }),
  "signed out of Claude": () => ({
    data: two,
    answers: (bridge) => answerSettings(bridge, { claude: { state: "signed-out" } }),
  }),
  "a day's work": () => ({
    data: used,
    answers: (bridge) => {
      bridge.spendByDay = async () => [8.14, 11.2, 7.45, 9.08].map((usd, ago) => ({ day: dayOf(ago), usd }));
    },
    happens: {
      "Claude works on": () => say("1", { type: "usage", usage: usage(190_000, 3.02, 11, 83) }),
    },
  }),
  "a slow afternoon": () => {
    const { day, hour, usedNow, sessions } = performanceDay(now);
    return { data: { ...start, sessions, performance: { day, hour }, usedNow } };
  },
  "a newer build": () => ({
    data: used,
    answers: (bridge) => {
      let tell: Parameters<typeof bridge.newerBuild.on>[0] | null = null;
      bridge.newerBuild.on = (fn) => {
        tell = fn;
        fn({
          commit: "9f3c1a7",
          builtAt: new Date(now).setHours(0, 0, 0, 0),
          yoursAt: now - 3 * DAY,
          changes: 12,
          newest: ["Show the running app beside the chat", "Move a workspace up or down", "Say what fills the context"],
          url: "https://github.com/snuffish-labs/moonvane/actions/workflows/package.yml",
        });
        return () => {
          tell = null;
        };
      };
      bridge.newerBuild.notThis = async () => tell?.(null);
    },
  }),
  "near the limit": () => ({
    data: used,
    happens: {
      "the plan refuses": () => say("1", { type: "usage", usage: usage(190_000, 3.02, 11, 100, "rejected") }),
    },
  }),
  "feedback to give": () => ({
    data: two,
    answers: (bridge) => {
      let open: Parameters<typeof bridge.feedback.onOpen>[0] | null = null;
      const folder = "~/.config/moonvane/feedback";
      bridge.feedback.onOpen = (fn) => {
        open = fn;
        return () => {
          open = null;
        };
      };
      bridge.feedback.ask = () => open?.(pictureOfPage(), folder, "snuffish-labs/moonvane");
      bridge.feedback.send = async () => ({
        folder: `${folder}/refund-emails`,
        issue: { number: 12, url: "https://github.com/example/example/issues/12" },
      });
    },
  }),
  "a view that fails": () => ({
    data: two,
    answers: (bridge) => {
      const list = bridge.history.list;
      bridge.history.list = () => {
        bridge.history.list = list;
        throw new TypeError("Cannot read properties of undefined (reading 'lastModified')");
      };
    },
  }),
  "nothing yet": () => ({
    data: {
      ...start,
      past: [],
      sessions: [],
      said: {},
      starts: started,
      waiting: [],
      work: { ...start.work, state: "synced", at: new Date(now).toISOString(), items: [] } as NonNullable<
        BridgeData["work"]
      >,
    },
  }),
};
