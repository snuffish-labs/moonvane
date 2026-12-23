import { describe, expect, it } from "vitest";
import { bothOf, versionsOf } from "../../../src/renderer/devops/item/both.js";

describe("both versions as one text", () => {
  it("has each change once, wherever it was made", () => {
    const text = (first: string, last: string) => `${first} card\nis tried again\nbefore we ${last}`;
    expect(bothOf(text("A", "stop"), text("A", "give up"), text("The", "stop"))).toBe(text("The", "give up"));
    expect(bothOf("Try it now", "Try it later", "Please try it now")).toBe("Please try it later");
    expect(bothOf("One\nTwo", "One\nTwo\nMine", "Theirs\nOne\nTwo")).toBe("Theirs\nOne\nTwo\nMine");
  });

  it("has theirs and then yours where both changed the same words, and never glues two together", () => {
    expect(
      bothOf("Try again before we stop.", "Try for three days before we stop.", "Try three times before we stop."),
    ).toBe("Try three times for three days before we stop.");
    expect(bothOf("Try the card again before.", "Try the card before.", "Try the card three times before.")).toBe(
      "Try the card three times before.",
    );
    expect(bothOf("We give up.", "We give up. Mine.", "We give up. Theirs.")).toBe("We give up. Theirs. Mine.");
  });

  it("keeps every line's mark in a list", () => {
    expect(bothOf("- A\n- C", "- A\n- Mine\n- C", "- A\n- Theirs\n- C")).toBe("- A\n- Theirs\n- Mine\n- C");
    expect(bothOf("- A", "- A\n- Mine", "- A\n- Theirs")).toBe("- A\n- Theirs\n- Mine");
  });

  it("is what both wrote when they wrote the same, or one of them nothing", () => {
    expect(bothOf("One", "Two", "Two")).toBe("Two");
    expect(bothOf("", "Mine", "Theirs")).toBe("Theirs Mine");
    expect(bothOf("One", "", "One")).toBe("");
  });
});

it("marks the words only one has, and leaves out what is far from them", () => {
  const { mine, theirs } = versionsOf("Try the card for days before", "Try the card three times before");
  expect(mine.filter((p) => p.differs).map((p) => p.text)).toEqual(["for days"]);
  expect(theirs.filter((p) => p.differs).map((p) => p.text)).toEqual(["three times"]);
  const far = Array.from({ length: 60 }, (_, i) => i).join(" ");
  const [before, , after] = versionsOf(`${far} a ${far}`, `${far} b ${far}`).mine;
  expect(before?.text).toMatch(/^… ?48 .* 59 $/);
  expect(after?.text).toMatch(/^ 0 .* 11…$/);
});
