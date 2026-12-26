// @vitest-environment jsdom
import type { Inbox, InboxPull, PostOutcome } from "@moonvane/azure-devops/protocol";
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useRefused } from "../../../src/renderer/pulls/refused.js";
import type { YoursActions } from "../../../src/renderer/pulls/YourPull.js";

afterEach(cleanup);

const pull = (id: number) => ({ organization: "contoso", repositoryId: "web", id }) as InboxPull;
const synced = (at: string, ...ids: number[]) => ({ state: "synced", at, pulls: ids.map(pull) }) as unknown as Inbox;
const ANEW: Inbox = { state: "syncing" };
const WHY = "signed in as someone else, so nothing was sent.";
// As Electron rejects a call main threw in.
const no = () => Promise.reject(new Error(`Error invoking remote method 'pulls:post': Error: ${WHY}`));

function start() {
  const say = vi.fn();
  const hook = renderHook((inbox: Inbox) => useRefused(inbox, say), { initialProps: synced("10:00", 1, 2) });
  const refused = () => hook.result.current;
  return { say, refused, inbox: (now: Inbox) => hook.rerender(now) };
}

type Refused = ReturnType<typeof useRefused>;
const yours = { reply: no, push: no, askReReview: no } as unknown as YoursActions;

it.each<[what: string, send: (r: Refused) => Promise<unknown>]>([
  ["Your review of", (r) => r.post(no)(pull(1))],
  ["Your reply on", (r) => r.yours(yours).reply(pull(1), { thread: 1, text: "Fixed", resolve: false })],
  ["Your push to", (r) => r.yours(yours).push(pull(1), "c1")],
  ["Your ask for a new look at", (r) => r.yours(yours).askReReview(pull(1), "Look again")],
])("says why once more when the inbox starts anew: %s", async (what, send) => {
  const { say, refused, inbox } = start();
  // The view still hears it, and says it where you sent from.
  await expect(send(refused())).rejects.toThrow(WHY);
  expect(say).not.toHaveBeenCalled();
  inbox(ANEW);
  expect(say).toHaveBeenCalledExactlyOnceWith(`${what} !1: ${WHY}`);
  inbox(synced("10:01", 2));
  expect(say).toHaveBeenCalledOnce();
});

it("says what a post left undone when the pull request was completed meanwhile", async () => {
  const { say, refused, inbox } = start();
  const outcome: PostOutcome = { posted: 1, settled: 0, error: "HTTP 400: stopped at the vote.", unsure: false };
  expect(await refused().post(async () => outcome)(pull(1))).toBe(outcome);
  inbox(synced("10:01", 2));
  expect(say).toHaveBeenCalledExactlyOnceWith("Your review of !1: HTTP 400: stopped at the vote.");
});

it("says it of each pull request, also when you sent something for another one since", async () => {
  const { say, refused, inbox } = start();
  await expect(refused().post(no)(pull(1))).rejects.toThrow(WHY);
  await expect(refused().yours(yours).push(pull(2), "c1")).rejects.toThrow(WHY);
  inbox(ANEW);
  expect(say.mock.calls).toEqual([[`Your review of !1: ${WHY}`], [`Your push to !2: ${WHY}`]]);
});

it("says it at once when the pull request had left the inbox by then", async () => {
  const { say, refused, inbox } = start();
  let refuse: () => void = () => undefined;
  const sent = refused().post(() => new Promise((_, reject) => (refuse = () => reject(new Error(WHY)))))(pull(1));
  inbox(ANEW);
  refuse();
  await expect(sent).rejects.toThrow(WHY);
  expect(say).toHaveBeenCalledExactlyOnceWith(`Your review of !1: ${WHY}`);
});

it("says nothing when the next read still has it, or it went out after all", async () => {
  const { say, refused, inbox } = start();
  await expect(refused().post(no)(pull(1))).rejects.toThrow(WHY);
  inbox(synced("10:01", 1, 2));
  inbox(ANEW);
  inbox(synced("10:02", 1, 2));
  await expect(refused().post(no)(pull(1))).rejects.toThrow(WHY);
  await refused().post(async () => ({ posted: 0, settled: 0, error: null, unsure: false }))(pull(1));
  inbox(ANEW);
  expect(say).not.toHaveBeenCalled();
});
