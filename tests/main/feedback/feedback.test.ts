import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type FeedbackReport,
  folderName,
  parseReport,
  redact,
  saveFeedback,
  titleOf,
} from "../../../src/main/feedback/feedback.js";

const PNG = `data:image/png;base64,${Buffer.from("png bytes").toString("base64")}`;
const report: FeedbackReport = {
  summary: "The count is off by one",
  view: "Review · Fix sheet height",
  marks: [
    { kind: "pin", x: 10, y: 20, w: 0, h: 0, note: "Should say the title" },
    { kind: "box", x: 5, y: 6, w: 100, h: 40, note: "" },
    {
      kind: "pen",
      points: [
        [30, 40],
        [90, 20],
        [60, 70],
      ],
      note: "Too tight",
    },
    { kind: "arrow", from: [200, 100], to: [150, 60], note: "" },
  ],
  marked: PNG,
  original: null,
  more: [],
  version: true,
  logs: true,
};
const ctx = {
  version: "MoonVane 0.4.0, commit d0616af",
  diagnostics: "Sessions:\n  1 running in /Users/me/work/a\nAuthorization: Bearer abcdefghijklmnopqrstuvwxyz\n",
  home: "/Users/me",
};
const at = new Date("2026-12-16T14:26:01.123Z");

describe("redact", () => {
  it("shows the home folder as ~", () => {
    expect(redact("opened /Users/me/work/a and /Users/me", "/Users/me")).toBe("opened ~/work/a and ~");
  });

  it("takes out tokens and keeps what says where they were", () => {
    const text = [
      "gh ghp_0123456789abcdefghijABCDEFGHIJ",
      "claude sk-ant-api03-abcdefghijklmnopqrstuvwxyz",
      "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload",
      'pat="abcdefgh12345678"',
      `devops ${"a1".repeat(26)}`,
    ].join("\n");
    expect(redact(text, "/Users/me")).toBe(
      [
        "gh [removed]",
        "claude [removed]",
        "Authorization: Bearer [removed]",
        'pat="[removed]"',
        "devops [removed]",
      ].join("\n"),
    );
  });

  it("leaves commits, ids and ordinary words alone", () => {
    const text = "commit d0616af5e2b8c4a1f0e9d8c7b6a5f4e3d2c1b0a9 session 3f2a key chips";
    expect(redact(text, "/Users/me")).toBe(text);
  });
});

describe("parseReport", () => {
  it("takes a report the view sent, trimming what happened", () => {
    expect(parseReport({ ...report, summary: "  The count is off by one\n" })).toEqual(report);
  });

  it("takes a report with nothing on what happened when a mark's note says it", () => {
    expect(parseReport({ ...report, summary: " " })).toEqual({ ...report, summary: "" });
  });

  it("takes pen strokes and arrows by their points, and refuses a stroke of one point or an arrow with three", () => {
    const pen = {
      kind: "pen",
      points: [
        [1, 2],
        [3, 4],
        [5, 9],
      ],
      note: "",
    };
    const arrow = { kind: "arrow", from: [10, 10], to: [40, 20], note: "here" };
    expect(parseReport({ ...report, marks: [pen, arrow] }).marks).toEqual([pen, arrow]);
    expect(() => parseReport({ ...report, marks: [{ ...pen, points: [[1, 2]] }] })).toThrow("not a pin, box");
    expect(() => parseReport({ ...report, marks: [{ ...arrow, to: [1, 2, 3] }] })).toThrow("not a pin, box");
  });

  it("refuses a report that says nothing, a screenshot that isn't a PNG, or a mark it doesn't know", () => {
    const blank = report.marks.map((m) => ({ ...m, note: " " }));
    expect(() => parseReport({ ...report, summary: " ", marks: blank })).toThrow("says nothing");
    expect(() => parseReport({ ...report, summary: " ", marks: [] })).toThrow("says nothing");
    expect(() => parseReport({ ...report, marked: "data:text/html,<b>" })).toThrow("not a PNG");
    expect(() => parseReport({ ...report, more: [PNG, "data:image/jpeg;base64,AA=="] })).toThrow(
      "One of the other screenshots is not a PNG",
    );
    expect(() => parseReport({ ...report, more: undefined })).toThrow("other screenshots are not a list");
    expect(() => parseReport({ ...report, marks: [{ kind: "circle", x: 1, y: 1, w: 1, h: 1, note: "" }] })).toThrow(
      "not a pin, box, pen stroke or arrow",
    );
  });
});

describe("saveFeedback", () => {
  it("writes what happened with each mark by number, the screenshot and the cleaned context", async () => {
    const dir = await mkdtemp(join(tmpdir(), "feedback-"));
    const { folder, context } = await saveFeedback(dir, report, ctx, at);
    expect(folder).toBe(join(dir, "2026-12-16-14-26-01"));
    expect(context).toBe("Sessions:\n  1 running in ~/work/a\nAuthorization: Bearer [removed]\n");
    expect((await readdir(folder)).sort()).toEqual(["context.txt", "feedback.md", "screenshot.png"]);
    const md = await readFile(join(folder, "feedback.md"), "utf8");
    expect(md).toContain("The count is off by one\n\nView: Review · Fix sheet height\nVersion: MoonVane 0.4.0");
    expect(md).toContain(
      [
        "1. Pin at 10, 20: Should say the title",
        "2. Box 100×40 at 5, 6: (no note)",
        "3. Pen over 60×50 at 30, 20: Too tight",
        "4. Arrow from 200, 100 to 150, 60: (no note)",
      ].join("\n"),
    );
    expect(await readFile(join(folder, "screenshot.png"), "utf8")).toBe("png bytes");
    expect(await readFile(join(folder, "context.txt"), "utf8")).toBe(
      "Sessions:\n  1 running in ~/work/a\nAuthorization: Bearer [removed]\n",
    );
  });

  it("leaves out what the user unticked, and adds the unmarked screenshot when asked", async () => {
    const dir = await mkdtemp(join(tmpdir(), "feedback-"));
    const { folder } = await saveFeedback(
      dir,
      { ...report, view: null, version: false, logs: false, original: PNG },
      ctx,
      at,
    );
    expect((await readdir(folder)).sort()).toEqual(["feedback.md", "original.png", "screenshot.png"]);
    const md = await readFile(join(folder, "feedback.md"), "utf8");
    expect(md).not.toContain("View:");
    expect(md).not.toContain("Version:");
    expect(md).not.toContain("context.txt");
  });

  it("leaves out what happened when it is empty, and goes straight to the view", async () => {
    const dir = await mkdtemp(join(tmpdir(), "feedback-"));
    const { markdown } = await saveFeedback(dir, { ...report, summary: "" }, ctx, at);
    expect(markdown).toContain("# Feedback, 2026-12-16T14:26:01.123Z\n\nView: Review · Fix sheet height\n");
  });

  it("saves the other screenshots after the marked one, and lists them in feedback.md", async () => {
    const dir = await mkdtemp(join(tmpdir(), "feedback-"));
    const two = `data:image/png;base64,${Buffer.from("second").toString("base64")}`;
    const three = `data:image/png;base64,${Buffer.from("third").toString("base64")}`;
    const { folder, markdown } = await saveFeedback(dir, { ...report, logs: false, more: [two, three] }, ctx, at);
    expect((await readdir(folder)).sort()).toEqual([
      "feedback.md",
      "screenshot-2.png",
      "screenshot-3.png",
      "screenshot.png",
    ]);
    expect(await readFile(join(folder, "screenshot-3.png"), "utf8")).toBe("third");
    expect(markdown).toContain(
      "## More screenshots\n\nAs they were added, without marks:\n\n- `screenshot-2.png`\n- `screenshot-3.png`\n",
    );
  });

  it("names the folder by the time it was sent", () => {
    expect(folderName(at)).toBe("2026-12-16-14-26-01");
  });
});

describe("titleOf", () => {
  it("cleans the line before it cuts it, so a cut doesn't keep part of a token or the home folder", () => {
    const summary = `${"x".repeat(60)} /Users/me/a ${"a1".repeat(26)}`;
    expect(titleOf({ ...report, summary }, "/Users/me")).toBe(`${"x".repeat(60)} ~/a [removed]`);
  });

  it("is the first line of what happened, else of the first mark with a note", () => {
    expect(titleOf({ ...report, summary: "The count is off by one\nand more" }, "/Users/me")).toBe(
      "The count is off by one",
    );
    const marks = [
      { ...report.marks[1], note: " " },
      { ...report.marks[2], note: " Too tight\nhere" },
    ] as FeedbackReport["marks"];
    expect(titleOf({ ...report, summary: "", marks }, "/Users/me")).toBe("Too tight");
  });
});
