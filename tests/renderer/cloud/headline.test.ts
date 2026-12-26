import { describe, expect, it } from "vitest";
import { cloudHeadline } from "../../../src/renderer/cloud/headline.js";

const headline = (text: string) => cloudHeadline({ what: "asks", text });

describe("cloudHeadline (plan CF13)", () => {
  it("takes the first sentence as plain text, and leaves the rest in Markdown", () => {
    const table = "| | Rows |\n| --- | --- |\n| With them | 41 200 |";
    expect(headline(`**Should \`archived\` reports be in?** They are 40% of the *rows*.\n\n${table}`)).toEqual({
      title: "Should archived reports be in?",
      rest: `They are 40% of the *rows*.\n\n${table}`,
    });
    expect(headline("The list has a CSV export. It took\ntwo tries.")).toEqual({
      title: "The list has a CSV export.",
      rest: "It took\ntwo tries.",
    });
    expect(headline("Which format?")).toEqual({ title: "Which format?", rest: "" });
  });

  it("stops at a heading's line, and at a list or a table right under the words", () => {
    expect(headline("## Which format\nCSV is smaller.")).toEqual({ title: "Which format", rest: "CSV is smaller." });
    expect(headline("Pick one\n- CSV\n- TSV")).toEqual({ title: "Pick one", rest: "- CSV\n- TSV" });
  });

  it("loses no word where the marks go on past the sentence", () => {
    expect(headline("**Is it in? It is large.** Yes or no.")).toEqual({
      title: "Is it in?",
      rest: "It is large. Yes or no.",
    });
  });

  it("says that Claude waits or is done over a comment that starts with a list, a table or code, or is empty", () => {
    for (const text of ["- CSV\n- TSV", "| a |\n| --- |\n| b |", "```\nnpm test\n```", "> quoted"])
      expect(headline(text)).toEqual({ title: "Claude waits for you.", rest: text });
    expect(headline(" \n")).toEqual({ title: "Claude waits for you.", rest: "" });
    expect(cloudHeadline({ what: "done", text: "- CSV" })).toEqual({ title: "Claude is done.", rest: "- CSV" });
  });
});
