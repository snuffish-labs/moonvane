// A server as the boards SV-* have it, for the tests of its full-screen view.

import { ALERTS, LIMITS, type ServerSession, type ServerStatus } from "@moonvane/core/server-control";
import { type Data, type Model, START, type State } from "../../src/server/view/model.js";

const MINUTE = 60_000;
export const NOW = new Date(2026, 11, 31, 10, 16).getTime();

export const sessionOf = (one: Partial<ServerSession>): ServerSession => ({
  ...{ id: "1", name: "Fix the cart total", folder: "/repos/shop-web-fix", repository: "acme/shop-web" },
  place: { id: "github.com/acme/shop-web", name: "shop-web" },
  ...{ state: "needs-you", why: null, since: NOW - 12 * MINUTE, stops: false },
  ...{ onlyHere: { commits: 1, files: 0 } },
  ...one,
});

/** With no session, as it is right after the setup. */
export const statusOf = (one: Partial<ServerStatus>): ServerStatus => ({
  ...{
    since: 0,
    paused: false,
    limits: LIMITS,
    limitsChosen: true,
    alerts: ALERTS,
    defaultProvider: "claude",
    trusted: [],
    sessions: [],
  },
  ...one,
});

const NOTHING_LEFT = { commits: 0, files: 0 };

export const DATA: Data = {
  server: "north",
  status: statusOf({
    since: NOW - 6 * 24 * 60 * MINUTE,
    sessions: [
      sessionOf({ id: "2", name: "Add order export", repository: "acme/api", state: "working", since: NOW }),
      sessionOf({
        ...{ id: "3", name: "Upgrade to Node 26", state: "done", onlyHere: NOTHING_LEFT },
        since: new Date(2026, 11, 31, 8, 40).getTime(),
      }),
      sessionOf({}),
    ],
  }),
  look: {
    limits: [{ window: "five_hour", utilization: 41, resetsAt: null, status: "allowed" }],
    repositories: ["acme/api", "acme/shop-web"],
  },
  open: {
    id: "1",
    latest: {
      words: [
        { from: "you", text: "Fix the cart total" },
        {
          from: "claude",
          text: "Found it: the discount is taken off twice when a cart is reloaded. Added a test for it.",
        },
      ],
    },
    waits: {
      ...{ kind: "question", id: "card-1" },
      questions: [
        {
          ...{ question: "Should old carts be put right too?", header: "Old carts", multiSelect: false },
          options: [
            { label: "Old carts too (Recommended)", description: "" },
            { label: "Only new carts", description: "" },
          ],
        },
      ],
    },
  },
  down: null,
  parts: [
    { name: "This server", state: "right", says: "systemd, git and 412 GB free" },
    { name: "MoonVane", state: "right", says: "Runs, and starts with the server" },
    { name: "Claude", state: "right", says: "Signed in as sam@example.com", word: "sign-in claude" },
    { name: "GitHub", state: "right", says: "Signed in as sam", word: "sign-in github" },
    { name: "Azure DevOps", state: "out", says: "az isn't installed" },
    { name: "Commits", state: "right", says: "Made as Sam <sam@example.com>", word: "commits-as <name> <email>" },
  ],
  devices: {
    way: { host: "north.example.ts.net" },
    ...{ code: null, app: true },
    phones: [
      { id: "71e8c0", name: "Sam's iPhone", pairedAt: NOW - 3 * 24 * 60 * MINUTE, seenAt: NOW },
      { id: "b97200", name: "Old iPhone", pairedAt: NOW - 40 * 24 * 60 * MINUTE, seenAt: NOW - 9 * 24 * 60 * MINUTE },
    ],
  },
  versions: { mine: "0.9.0", newest: "0.10.0" },
  logs: [],
  restarts: 0,
  memory: { used: 3.1e9, total: 8e9 },
  disk: 412e9,
};

export const modelOf = (state: Partial<State> = {}, data: Partial<Data> = {}, columns = 100, rows = 24): Model => ({
  ...{ data: { ...DATA, ...data }, state: { ...START, ...state } },
  ...{ columns, rows, now: NOW },
});
