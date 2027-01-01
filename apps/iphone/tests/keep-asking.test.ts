import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AGAIN_MS, ANSWER_MS, keepAsking } from "../src/keep-asking";

const HOST = "studio-mac.example.ts.net";
const ask = vi.fn<typeof fetch>();
const reached = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", ask);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

/** A computer that sleeps: nothing comes back until the app gives up. */
const silent: typeof fetch = (_, init) =>
  new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));

it("asks again until the computer answers, and says so once", async () => {
  ask.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(new Response());
  keepAsking(HOST, reached);
  await vi.advanceTimersByTimeAsync(AGAIN_MS);
  expect(ask).toHaveBeenCalledWith(`https://${HOST}/`, expect.anything());
  expect(reached).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10 * AGAIN_MS);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(reached).toHaveBeenCalledTimes(1);
});

it("doesn't take Tailscale's own error for MoonVane", async () => {
  ask.mockResolvedValue(new Response(null, { status: 502 }));
  keepAsking(HOST, reached);
  await vi.advanceTimersByTimeAsync(2 * AGAIN_MS);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(reached).not.toHaveBeenCalled();
});

it("gives up on a computer that sleeps, and asks it again", async () => {
  ask.mockImplementation(silent);
  keepAsking(HOST, reached);
  await vi.advanceTimersByTimeAsync(AGAIN_MS + ANSWER_MS + AGAIN_MS);
  expect(ask).toHaveBeenCalledTimes(2);
});

it("asks at once when told to, in place of the one under way", async () => {
  ask.mockImplementationOnce(silent).mockResolvedValue(new Response());
  const asking = keepAsking(HOST, reached);
  await vi.advanceTimersByTimeAsync(AGAIN_MS);
  await asking.now();
  expect(reached).toHaveBeenCalledTimes(1);
});

it("says nothing after it is stopped", async () => {
  ask.mockResolvedValue(new Response());
  const asking = keepAsking(HOST, reached);
  const answered = asking.now();
  asking.stop();
  await answered;
  await vi.advanceTimersByTimeAsync(10 * AGAIN_MS);
  expect(reached).not.toHaveBeenCalled();
});
