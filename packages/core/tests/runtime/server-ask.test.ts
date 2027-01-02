// What a server takes from its command's socket and from MoonVane's line: each ask whole, or none of it.
import { expect, it } from "vitest";
import { askOf } from "../../src/runtime/server-control.js";

it("takes each ask that is whole", () => {
  for (const ask of [
    { word: "pause" },
    { word: "look", session: null },
    { word: "stop", session: "s1" },
    { word: "forget", repository: "acme/api" },
    { word: "sign-out", account: "antigravity" },
    { word: "sign-out", account: "github" },
    { word: "unpair", phone: "1" },
    { word: "limits", limits: { atOnce: 2 } },
    { word: "alerts", alerts: { sessions: false, server: true } },
    { word: "provider", provider: "antigravity" },
    { word: "clone", address: "https://github.com/acme/api" },
    { word: "delete", repository: "acme/api", sure: false },
    { word: "start", repository: "acme/api", task: "Fix it", mode: "plan", model: null },
    { word: "start", repository: "acme/api", task: "Fix it", mode: null, model: null, provider: "antigravity" },
    { word: "review", session: "s1", call: "files", given: [] },
    { word: "home", session: "s1", at: 0 },
    { word: "left", session: "s1" },
    { word: "stays" },
  ])
    expect(askOf({ ...ask, more: "is left out" })).toEqual(ask);
});

it("takes none that lacks something, or has what can't be", () => {
  for (const ask of [
    "pause",
    { word: "toString" },
    { word: "stop" },
    { word: "forget" },
    { word: "sign-out", account: "someone" },
    { word: "unpair", phone: 1 },
    { word: "limits", limits: { atOnce: -1 } },
    { word: "alerts", alerts: { server: "off" } },
    { word: "provider", provider: "openai" },
    { word: "clone" },
    { word: "delete", repository: "acme/api" },
    { word: "start", repository: "acme/api", task: "Fix it", mode: "do anything" },
    { word: "start", repository: "acme/api", task: "Fix it", model: 1 },
    { word: "start", repository: "acme/api", task: "Fix it", provider: "openai" },
    { word: "review", session: "s1", call: "files" },
    { word: "home", session: "s1" },
    { word: "left" },
  ])
    expect(askOf(ask)).toBeNull();
});
