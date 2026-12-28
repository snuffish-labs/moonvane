import { expect, it } from "vitest";
import { heeding } from "../../src/api/retry-after.js";

const now = Date.parse("2026-01-20T09:12:00Z");
const answering = (...waits: (string | null)[]) =>
  (async () => {
    const wait = waits.shift();
    return new Response("", { status: 503, headers: wait ? { "retry-after": wait } : {} });
  }) as typeof fetch;

async function waitAfter(...waits: (string | null)[]) {
  const heed = heeding(answering(...waits), () => now);
  for (const _ of [...waits]) await heed.get("https://dev.azure.com/shop");
  return heed.wait();
}

it("remembers the longest wait Azure DevOps asked for, in seconds or as a time", async () => {
  expect(await waitAfter("40", "90", "5", null)).toBe(90_000);
  expect(await waitAfter("Tue, 20 Jan 2026 09:14:00 GMT")).toBe(120_000);
});

it("asks for no wait when Azure DevOps didn't, or when the time has passed", async () => {
  expect(await waitAfter(null)).toBe(0);
  expect(await waitAfter("Tue, 20 Jan 2026 09:00:00 GMT")).toBe(0);
  expect(await waitAfter("soon")).toBe(0);
});
