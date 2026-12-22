import { expect, it } from "vitest";
import { readTeams } from "../src/sprint.js";

it("lists your teams first, with their sprint and size, and the others by name", async () => {
  const team = (id: string, name: string) => ({ id, name, projectId: "p1", projectName: "Payments" });
  const get = (async (url: string) => {
    if (url.includes("$mine=true")) return Response.json({ value: [team("c", "Platform"), team("b", "Checkout")] });
    if (url.includes("/_apis/teams?"))
      return Response.json({
        value: [team("d", "Web"), team("c", "Platform"), team("a", "Apps"), team("b", "Checkout")],
      });
    if (url.includes("/members?")) return Response.json({ value: [{}, {}, {}] });
    const sprints = url.includes("/b/") ? [{ id: "s", name: "Sprint 51", attributes: { timeFrame: "current" } }] : [];
    return Response.json({ value: sprints });
  }) as unknown as typeof fetch;
  const { teams } = await readTeams(["shop"], "Basic x", get);
  expect(teams.map((t) => [t.name, t.yours])).toEqual([
    ["Checkout", { sprint: "Sprint 51", people: 3 }],
    ["Platform", { sprint: null, people: 3 }],
    ["Apps", null],
    ["Web", null],
  ]);
});

it("names the coming sprint between two, and the last one after them all", async () => {
  const sprints: Record<string, [string, string][]> = {
    between: [
      ["Sprint 50", "past"],
      ["Sprint 51", "future"],
      ["Sprint 52", "future"],
    ],
    over: [
      ["Sprint 8", "past"],
      ["Sprint 9", "past"],
    ],
  };
  const get = (async (url: string) => {
    if (url.includes("/_apis/teams?"))
      return Response.json({
        value: Object.keys(sprints).map((id) => ({ id, name: id, projectId: "p1", projectName: "Payments" })),
      });
    if (url.includes("/members?")) return Response.json({ value: [{}] });
    const [, list = []] = Object.entries(sprints).find(([id]) => url.includes(`/${id}/`)) ?? [];
    return Response.json({ value: list.map(([name, timeFrame]) => ({ name, attributes: { timeFrame } })) });
  }) as unknown as typeof fetch;
  const { teams } = await readTeams(["shop"], "Basic x", get);
  expect(teams.map((t) => t.yours)).toMatchObject([{ sprint: "Sprint 51" }, { sprint: "Sprint 9" }]);
});

it("lists a team of yours that the cut list of every team leaves out", async () => {
  const get = (async (url: string) => {
    if (url.includes("$mine=true"))
      return Response.json({ value: [{ id: "a", name: "Payments", projectId: "p1", projectName: "shop" }] });
    return Response.json({ value: [] });
  }) as unknown as typeof fetch;
  const { teams } = await readTeams(["shop"], "Basic x", get);
  expect(teams.map((t) => t.name)).toEqual(["Payments"]);
});

it("still lists the rest when an organization refuses or a team's sprint can't be read", async () => {
  const get = (async (url: string) => {
    if (url.includes("/closed/")) return new Response("", { status: 401 });
    if (url.includes("/_apis/teams?"))
      return Response.json({ value: [{ id: "a", name: "Payments", projectId: "p1", projectName: "shop" }] });
    return new Response("", { status: 503 });
  }) as unknown as typeof fetch;
  expect(await readTeams(["closed", "shop"], "Basic x", get)).toMatchObject({
    teams: [{ name: "Payments", yours: { error: expect.stringContaining("503") } }],
    failures: [{ organization: "closed", error: "The sign-in needs Project and Team (Read)." }],
  });
});
