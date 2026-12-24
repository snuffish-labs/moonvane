import { expect, it } from "vitest";
import { PhoneFollows } from "../../../src/main/phone/phone-follows.js";

it("has a session tell its last turn while a phone shows it, also after it was started again", () => {
  const sent: [string, boolean][] = [];
  let changes = 0;
  const follows = new PhoneFollows(
    (id, { on }) => sent.push([id, on]),
    () => {
      changes += 1;
    },
  );
  const turn = { words: [{ from: "you" as const, text: "Round once" }], waiting: [] };
  follows.heard("1", { type: "latest", turn });
  expect([follows.latest("1"), changes]).toEqual([null, 0]);
  follows.want(new Set(["1"]));
  follows.want(new Set(["1", "2"]));
  follows.heard("1", { type: "latest", turn });
  expect([follows.latest("1"), changes]).toEqual([turn, 1]);
  follows.heard("1", { type: "ready" });
  follows.heard("3", { type: "ready" });
  follows.want(new Set(["2"]));
  expect(follows.latest("1")).toBeNull();
  expect(sent).toEqual([
    ["1", true],
    ["2", true],
    ["1", true],
    ["1", false],
  ]);
});
