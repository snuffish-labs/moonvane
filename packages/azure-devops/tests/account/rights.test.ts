import { expect, it, vi } from "vitest";
import { tokenRights } from "../../src/account/rights.js";

const project = { value: [{ id: "p1" }] };

it("tells a right the token lacks from one Azure DevOps couldn't be asked about", async () => {
  const get = (async (url: string, init: RequestInit) => {
    expect(init.method ?? "GET").toBe("GET");
    if (url.includes("/_apis/projects?")) return Response.json(project);
    if (url.includes("/p1/_apis/build/")) return new Response("", { status: 401 });
    if (url.includes("/_apis/teams?")) return new Response("", { status: 403 });
    if (url.includes("/_apis/identities?")) return new Response("", { status: 503 });
    return Response.json({});
  }) as typeof fetch;
  expect(await tokenRights("shop", "me", "Basic x", get)).toEqual({
    workItems: "has",
    teams: "missing",
    builds: "missing",
    code: "has",
    identity: "unknown",
  });
});

it("doesn't call builds and code missing when there is no project to look in", async () => {
  const get = (async () => Response.json({ value: [] })) as unknown as typeof fetch;
  expect(await tokenRights("shop", "me", "Basic x", get)).toMatchObject({ builds: "unknown", code: "unknown" });
});

it("gives up on a read that hangs, and says it couldn't check", async () => {
  const limit = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
  const get = (async (url: string, init: RequestInit) => {
    if (url.includes("/_apis/identities?")) init.signal?.throwIfAborted();
    return Response.json(project);
  }) as typeof fetch;
  expect(await tokenRights("shop", "me", "Basic x", get)).toMatchObject({ teams: "has", identity: "unknown" });
  expect(limit).toHaveBeenCalledWith(10_000);
  limit.mockRestore();
});
