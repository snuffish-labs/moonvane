import type { Card, QuestionCard } from "@kladler/core/protocol";
import { describe, expect, it } from "vitest";
import { answerFor, MAX_NOTICE_ACTIONS, noticeFor, trayEntries } from "../src/cards.js";

const approval: Card = { id: "a1", kind: "approval", tool: "Bash", detail: "npm test", rule: "Bash(npm test)" };
const question = (over: Partial<QuestionCard["questions"][number]> = {}, more = 0): QuestionCard => ({
  id: "q1",
  kind: "question",
  questions: [
    {
      question: "Which layout?",
      header: "Layout",
      multiSelect: false,
      options: [
        { label: "Rail left", description: "" },
        { label: "Rail right", description: "" },
      ],
      ...over,
    },
    ...Array.from({ length: more }, (_, i) => ({
      question: `Extra ${i}?`,
      header: "",
      multiSelect: false,
      options: [{ label: "Yes", description: "" }],
    })),
  ],
});

describe("cards.ts noticeFor", () => {
  it("an approval gets Allow and Deny, never Always", () => {
    expect(noticeFor(approval)).toEqual({
      cardId: "a1",
      title: "Claude wants to use Bash",
      body: "npm test",
      actions: ["Allow", "Deny"],
    });
  });

  it("one single-select question gets a button per option", () => {
    const n = noticeFor(question());
    expect(n.title).toBe("Layout");
    expect(n.body).toBe("Which layout?");
    expect(n.actions).toEqual(["Rail left", "Rail right"]);
  });

  it("a held compact opens the window, where Hand off opens the handoff sheet", () => {
    expect(noticeFor({ id: "c", kind: "compact" })).toEqual({
      cardId: "c",
      title: "Hand off or compact?",
      body: "Claude Code held its automatic compact.",
      actions: [],
    });
  });

  it("multi-select, several questions, too many options and trust open the window instead", () => {
    expect(noticeFor(question({ multiSelect: true })).actions).toEqual([]);
    const two = noticeFor(question({}, 1));
    expect(two.actions).toEqual([]);
    expect(two.body).toBe("Which layout? (+1 more)");
    const many = Array.from({ length: MAX_NOTICE_ACTIONS + 1 }, (_, i) => ({ label: `O${i}`, description: "" }));
    expect(noticeFor(question({ options: many })).actions).toEqual([]);
    expect(
      noticeFor({
        id: "t",
        kind: "trust",
        cwd: "/repo",
        settings: { files: [], hooks: [], mcpServers: [], unreadable: [] },
      }),
    ).toMatchObject({
      title: "Trust this folder?",
      body: "/repo",
      actions: [],
    });
  });

  it("a screen's notice names its file and who asked, and only opens the window", () => {
    const screen = {
      kind: "screen",
      id: "sc",
      file: "pick.html",
      asker: "Main",
      confidence: null,
      openedAt: 0,
    } as const;
    expect(noticeFor(screen)).toEqual({
      cardId: "sc",
      title: "Claude shows a screen",
      body: "pick.html · Main",
      actions: [],
    });
    expect(answerFor(screen, 0)).toBeNull();
    expect(trayEntries([{ sessionId: "1", card: screen, since: 0 }], () => "shop")[0]?.label).toBe("shop: pick.html");
  });

  it("cuts long text", () => {
    const n = noticeFor({ ...approval, detail: "x".repeat(500) });
    expect(n.body).toHaveLength(200);
    expect(n.body.endsWith("…")).toBe(true);
  });
});

describe("cards.ts answerFor", () => {
  it("maps approval buttons to allow and deny", () => {
    expect(answerFor(approval, 0)).toEqual({ type: "answer", id: "a1", answer: { decision: "allow" } });
    expect(answerFor(approval, 1)).toEqual({ type: "answer", id: "a1", answer: { decision: "deny" } });
    expect(answerFor(approval, 2)).toBeNull();
  });

  it("answers a question with the option's full label, keyed by the question text", () => {
    expect(answerFor(question(), 1)).toEqual({
      type: "answer",
      id: "q1",
      answer: { answers: { "Which layout?": "Rail right" } },
    });
  });

  it("has no answer for a button the notice did not show", () => {
    expect(answerFor(question(), 2)).toBeNull();
    expect(answerFor(question(), -1)).toBeNull();
    expect(answerFor(question({ multiSelect: true }), 0)).toBeNull();
    expect(
      answerFor(
        { id: "t", kind: "trust", cwd: "/", settings: { files: [], hooks: [], mcpServers: [], unreadable: [] } },
        0,
      ),
    ).toBeNull();
  });
});

describe("cards.ts trayEntries", () => {
  it("lists each waiting card under its session with the answers one click gives, oldest first", () => {
    const trust: Card = {
      id: "t1",
      kind: "trust",
      cwd: "/r",
      settings: { files: [], hooks: [], mcpServers: [], unreadable: [] },
    };
    const waiting = [
      { sessionId: "1", since: 0, card: approval },
      { sessionId: "2", since: 0, card: question() },
      { sessionId: "1", since: 0, card: trust },
    ];
    expect(trayEntries(waiting, (id) => (id === "1" ? "kladler" : "dotfiles"))).toEqual([
      { sessionId: "1", cardId: "a1", label: "kladler: Bash: npm test", answers: ["Allow", "Deny"] },
      { sessionId: "2", cardId: "q1", label: "dotfiles: Which layout?", answers: ["Rail left", "Rail right"] },
      { sessionId: "1", cardId: "t1", label: "kladler: Trust this folder?", answers: [] },
    ]);
  });

  it("shows a multi-line command on one line", () => {
    const multi: Card = { ...approval, detail: "npm test\n  && rm -rf build" };
    expect(trayEntries([{ sessionId: "1", since: 0, card: multi }], () => "kladler")[0]?.label).toBe(
      "kladler: Bash: npm test && rm -rf build",
    );
  });
});
