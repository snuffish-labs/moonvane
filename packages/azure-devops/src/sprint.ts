// The teams whose sprint you can follow (plan DO3), each with the sprint it is in. No Electron import, so tests pass
// `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { getJson, type Json, SignInRefused } from "./get.js";
import type { Team, TeamChoice, TeamChoices } from "./protocol.js";

const API = "api-version=7.1";
/** The teams list is only in preview, in every version of the API. */
const TEAMS_API = "api-version=7.1-preview.3";
const MOST_TEAMS = 1000;

const at = (s: string) => encodeURIComponent(s);
const orgUrl = (organization: string) => `https://dev.azure.com/${at(organization)}`;
const teamUrl = (t: Team) => `${orgUrl(t.organization)}/${at(t.projectId)}/${at(t.id)}/_apis/work`;

function listOf(answer: Json, key: string, what: string): Json[] {
  const list = answer[key];
  if (!Array.isArray(list)) throw new Error(`Azure DevOps sent no ${what}`);
  return list.filter(isObject);
}

function textOf(from: Json, key: string, what: string): string {
  const value = from[key];
  if (typeof value !== "string") throw new Error(`Azure DevOps sent ${what} without ${key}`);
  return value;
}

type Iteration = { name: string; frame: unknown };

/** The team's sprints, the first one first. */
async function iterationsOf(team: Team, auth: string, get: typeof fetch): Promise<Iteration[]> {
  const answer = await getJson(`${teamUrl(team)}/teamsettings/iterations?${API}`, auth, get);
  return listOf(answer, "value", "sprints").map((i) => ({
    name: textOf(i, "name", "a sprint"),
    frame: isObject(i.attributes) ? i.attributes.timeFrame : null,
  }));
}

/** The sprint the team is in; between two, the coming one, and after the last, that one. */
const currentOf = (all: Iteration[]) =>
  all.find((i) => i.frame === "current") ?? all.find((i) => i.frame === "future") ?? all.at(-1);

async function aboutTeam(team: Team, auth: string, get: typeof fetch) {
  const members = `${orgUrl(team.organization)}/_apis/projects/${at(team.projectId)}/teams/${at(team.id)}/members`;
  const [sprints, people] = await Promise.all([
    iterationsOf(team, auth, get),
    getJson(`${members}?$top=${MOST_TEAMS}&${API}`, auth, get),
  ]);
  return { sprint: currentOf(sprints)?.name ?? null, people: listOf(people, "value", "team members").length };
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The teams you can follow in an organization: yours first, with their sprint and size, then the others by name. */
async function teamsOf(organization: string, auth: string, get: typeof fetch): Promise<TeamChoice[]> {
  const url = `${orgUrl(organization)}/_apis/teams?$top=${MOST_TEAMS}`;
  const [mine, all] = await Promise.all([
    getJson(`${url}&$mine=true&${TEAMS_API}`, auth, get),
    getJson(`${url}&${TEAMS_API}`, auth, get),
  ]);
  const teamOf = (t: Json): Team => ({
    organization,
    projectId: textOf(t, "projectId", "a team"),
    project: textOf(t, "projectName", "a team"),
    id: textOf(t, "id", "a team"),
    name: textOf(t, "name", "a team"),
  });
  const byName = (a: Team, b: Team) => a.project.localeCompare(b.project) || a.name.localeCompare(b.name);
  const yours = listOf(mine, "value", "teams").map(teamOf).sort(byName);
  // From their own answer: a large organization's list of every team is cut, and may leave yours out.
  const others = listOf(all, "value", "teams")
    .map(teamOf)
    .filter((t) => !yours.some((y) => y.id === t.id))
    .sort(byName);
  const about = yours.map(async (t) => ({
    ...t,
    yours: await aboutTeam(t, auth, get).catch((err: unknown) => ({ error: messageOf(err) })),
  }));
  return [...(await Promise.all(about)), ...others.map((t) => ({ ...t, yours: null }))];
}

/** The teams you can follow in every organization; one that fails is named, and the others' still come. */
export async function readTeams(
  organizations: readonly string[],
  auth: string,
  get: typeof fetch,
): Promise<TeamChoices> {
  const failures: TeamChoices["failures"] = [];
  const read = organizations.map((organization) =>
    teamsOf(organization, auth, get).catch((err: unknown) => {
      const error = err instanceof SignInRefused ? "The sign-in needs Project and Team (Read)." : messageOf(err);
      failures.push({ organization, error });
      return [];
    }),
  );
  return { teams: (await Promise.all(read)).flat(), failures };
}
