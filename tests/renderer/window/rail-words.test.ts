import { describe, expect, it } from "vitest";
import { railWords } from "../../../src/renderer/window/rail-words.js";

const session = (id: string, name: string, path = "~/code/shop-web") => ({ id, name, path });
const words = (...sessions: ReturnType<typeof session>[]) => [...railWords(sessions).values()].map((w) => w.word);

describe("the rail's words", () => {
  it("are the first of each name that says something", () => {
    expect(
      words(
        session("1", "Fix the login loop"),
        session("2", "Coordinator · payments"),
        session("3", "!1482 Retry webhooks"),
        session("4", "2FA codes"),
        session("5", "Överblick"),
      ),
    ).toEqual(["Login", "Payments", "Retry", "Codes", "Överblick"]);
  });

  it("are a later word, then the folder's, then a number where the word is another session's", () => {
    expect(
      words(
        session("1", "Date filter"),
        session("2", "Date picker"),
        session("3", "Date", "~/code/reports"),
        session("4", "date", "~/code/reports"),
        session("5", "Date", "~/code/reports"),
      ),
    ).toEqual(["Date", "Picker", "Reports", "2 date", "3 Date"]);
  });

  it("are whole words, with their apostrophes and marks, and no single letters", () => {
    const [accented, hindi] = ["Re\u0301sume\u0301 parser", "हिन्दी अनुवाद"];
    expect(words(session("1", "Can't log in"), session("2", "Can't save cart"), session("3", "X axis"))).toEqual([
      "Can't",
      "Save",
      "Axis",
    ]);
    expect(words(session("1", accented), session("2", hindi))).toEqual(["Re\u0301sume\u0301", "हिन्दी"]);
  });

  it("are a plain word, the folder's or the whole name where the name has nothing better", () => {
    expect(words(session("1", "Update"), session("2", "#12", "~/code/api"), session("3", "42", "/"))).toEqual([
      "Shop",
      "Api",
      "42",
    ]);
    expect(words(session("1", "Update", "/"))).toEqual(["Update"]);
  });

  it("stay with their sessions while others come, go and change places, until the name changes", () => {
    const [filter, picker] = [session("1", "Date filter"), session("2", "Date picker")];
    const before = railWords([filter, picker]);
    const after = railWords([session("3", "Date math"), picker, filter], before);
    expect(["1", "2", "3"].map((id) => after.get(id)?.word)).toEqual(["Date", "Picker", "Math"]);
    const alone = railWords([picker], after);
    expect(alone.get("2")?.word).toBe("Picker");
    expect(railWords([session("2", "Date range")], alone).get("2")?.word).toBe("Date");
  });
});
