import { describe, expect, it } from "vitest";
import { ambiguousMentionsIn, mentionsIn } from "../../src/work/mentions.js";

const anna = { id: "a1", name: "Anna" };
const annaL = { id: "a2", name: "Anna L." };
const sam = { id: "s1", name: "Sam Lind" };
const otherSam = { id: "s2", name: "Sam Lind" };

describe("who a comment names", () => {
  it("is the longest name written after an @, in capitals or not, and never part of a word or an address", () => {
    const text = "@anna and @Anna L. know. Not anna@shop.example, @Anna-Lena or @Jonas.";
    expect(mentionsIn(text, [anna, annaL])).toEqual([
      { id: "a1", name: "anna", at: 0 },
      { id: "a2", name: "Anna L.", at: 10 },
    ]);
  });

  it("is nobody when two share the name, until you pick one or only one of them is on the item", () => {
    const people = [sam, otherSam, sam];
    const text = "@Sam Lind, please look. Thanks @sam lind";
    expect(mentionsIn(text, people)).toEqual([]);
    expect(ambiguousMentionsIn(text, people)).toEqual([{ name: "Sam Lind", count: 2 }]);

    const pick = new Map([["sam lind", "s2"]]);
    expect(mentionsIn(text, people, pick).map((m) => m.id)).toEqual(["s2", "s2"]);
    expect(ambiguousMentionsIn(text, people, pick)).toEqual([]);

    const onItem = new Set(["s1"]);
    expect(mentionsIn(text, people, undefined, onItem).map((m) => m.id)).toEqual(["s1", "s1"]);
    expect(ambiguousMentionsIn(text, people, undefined, onItem)).toEqual([]);
  });

  it("asks nothing about a name only one person has", () => {
    expect(ambiguousMentionsIn("@Anna, look", [anna, sam, otherSam])).toEqual([]);
  });
});
