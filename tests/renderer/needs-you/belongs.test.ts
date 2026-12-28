import type { Discussion, ExplainedBuild, Inbox, NewComment } from "@moonvane/azure-devops/protocol";
import { expect, it } from "vitest";
import { belongsTo, splitAt } from "../../../src/renderer/needs-you/belongs.js";
import type { CloudEntry, Entry, PlanNeed } from "../../../src/shared/cards.js";
import {
  askedEntry,
  buildEntry,
  commentEntries,
  decidedEntry,
  mentionEntry,
  planEntry,
  pushEntry,
} from "../../../src/shared/entries.js";

const at = "2026-12-28T12:00:00Z";
const pull = { organization: "harbor", repositoryId: "r1", id: 7, title: "Zoom", repository: "tiles", source: "zoom" };
const session = (id: string, info: object) => ({
  info: { id, cwd: `/work/${id}`, startedAt: 0, state: "running" as const, ...info },
});
const sessions = [
  session("plain", { place: { id: "github.com/example-labs/atlas", name: "atlas" } }),
  session("review", { pull }),
  session("yours", { own: { ...pull, repositoryId: "42", organization: "example-labs", repository: "atlas" } }),
];
const inbox = { state: "synced", pulls: [{ ...pull, project: "Map" }] } as unknown as Inbox;
const none: Inbox = { state: "syncing" };
const inIt = (id: string): Entry => ({
  ...{ sessionId: id, since: 0 },
  card: { id: `ask-${id}`, kind: "approval", tool: "Bash", detail: "ls", rule: null },
});
const ATLAS = "github.com/example-labs/atlas";
const MAP = "dev.azure.com/harbor/map";
const idOf = (entry: Entry, read = inbox) => belongsTo(entry, read, sessions)?.id ?? null;

it("puts what a session asks in its folder's place, or in that of its pull request", () => {
  expect(["plain", "review", "yours", "gone"].map((id) => idOf(inIt(id)))).toEqual([ATLAS, MAP, ATLAS, null]);
  // Only the list knows the project of a pull request in Azure DevOps.
  expect(["review", "yours"].map((id) => idOf(inIt(id), none))).toEqual([null, ATLAS]);
  const plan = { sessionId: "plain", plan: "Dates", state: "stopped", phase: 1, at: 0 } as PlanNeed;
  const asked = { sessionId: "plain", question: "Which column?", at: 0 };
  for (const entry of [planEntry(plan), askedEntry(asked), decidedEntry({ sessionId: "plain", count: 2, at: 0 })])
    expect(idOf(entry)).toBe(ATLAS);
});

it("puts a mention, a build, a push, comments and a cloud session where each says it is", () => {
  const mention = { organization: "harbor", project: "Map", id: 1, comment: { id: 2, created: at } } as Discussion;
  const issue = { ...mention, organization: "example-labs/atlas", project: "atlas" };
  const build = {
    ...{ organization: "harbor", project: "Map", repository: "api", id: 5, finished: at },
  } as ExplainedBuild;
  const comment = { organization: "harbor", repositoryId: "r1", pull: 7, published: at } as NewComment;
  const push = { iteration: 3, answered: 1, threads: 1, by: null, at };
  const cloud = (repository: string) =>
    ({ cloud: { repository }, card: { id: "c", kind: "cloud" }, since: 0 }) as CloudEntry;
  const comments = commentEntries([comment]);
  expect([mentionEntry(mention), buildEntry(build), ...comments].map((e) => idOf(e))).toEqual([MAP, MAP, MAP]);
  expect(idOf(mentionEntry(issue))).toBe(ATLAS);
  expect(idOf(pushEntry({ sessionId: "review", name: "Zoom", push }))).toBe(MAP);
  expect(comments.map((e) => idOf(e, none))).toEqual([null]);
  expect(idOf(cloud("Example-Labs/atlas"))).toBe(ATLAS);
  expect(idOf(cloud("dev.azure.com/harbor/Map/tiles"))).toBe(MAP);
});

it("splits what waits by the place that shows, with what nobody can place among the rest", () => {
  const waiting = ["plain", "review", "gone"].map(inIt);
  const ids = (entries: readonly Entry[]) => entries.map((e) => e.card.id);
  const { here, away } = splitAt({ id: ATLAS, name: "atlas" }, waiting, inbox, sessions);
  expect([ids(here), ids(away)]).toEqual([["ask-plain"], ["ask-review", "ask-gone"]]);
  expect(splitAt(null, waiting, inbox, sessions)).toEqual({ here: waiting, away: [] });
});
