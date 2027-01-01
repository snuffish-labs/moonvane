import { describe, expect, it } from "vitest";
import {
  answerMsgOf,
  appAnsweredMsgOf,
  asksOf,
  contextMsgOf,
  coordinatedMsgOf,
  feedMsgOf,
  hostMsgOf,
  isSignIn,
  phaseDoneReplyMsgOf,
  poolHostMsgOf,
  poolMainMsgOf,
  proposedMsgOf,
  reportOf,
  sayMsgOf,
  startedMsgOf,
  trustedMsgOf,
  unsayMsgOf,
} from "../src/protocol.js";

describe("protocol edge parsers", () => {
  it("parses valid HostMsg variants and rejects malformed payloads", () => {
    const card = { id: "c1", kind: "approval" as const, tool: "Bash", detail: "ls", rule: null };
    expect(hostMsgOf({ type: "ready" })).toEqual({ type: "ready" });
    expect(hostMsgOf({ type: "session", id: "abc" })).toEqual({ type: "session", id: "abc" });
    expect(hostMsgOf({ type: "session", id: null })).toEqual({ type: "session", id: null });
    expect(hostMsgOf({ type: "told", id: "c2" })).toEqual({ type: "told", id: "c2" });
    expect(hostMsgOf({ type: "started", pid: 71, claude: true })).toEqual({ type: "started", pid: 71, claude: true });
    expect(hostMsgOf({ type: "turn" })).toEqual({ type: "turn" });
    expect(hostMsgOf({ type: "idle" })).toEqual({ type: "idle" });
    const shell = { id: "b1", kind: "shell", description: "", startedAt: 1 };
    const background = { type: "background", tasks: [shell, { ...shell, server: true }] };
    expect(hostMsgOf(background)).toEqual(background);
    const commands = [{ name: "review", description: "Review the diff", argumentHint: "" }];
    expect(hostMsgOf({ type: "commands", commands })).toEqual({ type: "commands", commands });
    expect(hostMsgOf({ type: "commands", commands: [...commands, { name: "init" }] })).toBeNull();
    expect(hostMsgOf({ type: "doing", call: null })).toEqual({ type: "doing", call: null });
    const call = { name: "Bash", description: "Run the tests" };
    expect(hostMsgOf({ type: "doing", call })).toEqual({ type: "doing", call });
    expect(hostMsgOf({ type: "phase-done" })).toEqual({ type: "phase-done" });
    expect(hostMsgOf({ type: "phase-done", ask: 3 })).toEqual({ type: "phase-done", ask: 3 });
    expect(hostMsgOf({ type: "phase-done", ask: "3" })).toBeNull();
    expect(phaseDoneReplyMsgOf({ type: "phase-done-reply", ask: 1, ok: true })).toEqual({
      type: "phase-done-reply",
      ask: 1,
      ok: true,
    });
    const refused = {
      type: "phase-done-reply",
      ask: 2,
      ok: false,
      phase: 2,
      name: "Checkout screens",
      file: "docs/plan.md",
      open: ["Cart", "Pay"],
    };
    expect(phaseDoneReplyMsgOf({ ...refused, extra: 1 })).toEqual(refused);
    for (const bad of [
      null,
      { type: "phase-done-reply", ask: "1", ok: true },
      { ...refused, open: [1] },
      { ...refused, phase: "2" },
    ]) {
      expect(phaseDoneReplyMsgOf(bad)).toBeNull();
    }
    expect(hostMsgOf({ type: "work" })).toEqual({ type: "work" });
    expect(hostMsgOf({ type: "sent", text: "Do phase 2" })).toEqual({ type: "sent", text: "Do phase 2" });
    const images = [{ mimeType: "image/png", data: "aGk=" }];
    expect(hostMsgOf({ type: "sent", text: "", images })).toEqual({ type: "sent", text: "", images });
    expect(hostMsgOf({ type: "work-done" })).toEqual({ type: "work-done" });
    expect(hostMsgOf({ type: "interrupted" })).toEqual({ type: "interrupted" });
    const report = { type: "report", done: "The export", left: "", learned: "" };
    expect(hostMsgOf({ ...report, more: 1 })).toEqual(report);
    expect(hostMsgOf({ ...report, done: " " })).toBeNull();
    expect(hostMsgOf({ ...report, left: undefined })).toBeNull();
    const drew = { type: "template-draft", surface: "late", dsl: 'surface "late" { text $data.note }' };
    expect(hostMsgOf({ ...drew, data: { note: "Hi" } })).toEqual(drew);
    expect(hostMsgOf({ ...drew, edit: "1" })).toEqual({ ...drew, edit: "1" });
    expect(hostMsgOf({ ...drew, dsl: 1 })).toBeNull();
    expect(hostMsgOf({ ...drew, surface: undefined })).toBeNull();
    const sets = { type: "template-examples", shown: "Last week", others: [{ name: "No orders", data: { late: 0 } }] };
    expect(hostMsgOf(sets)).toEqual(sets);
    expect(hostMsgOf({ ...sets, shown: 7 })).toBeNull();
    expect(hostMsgOf({ ...sets, others: null })).toBeNull();
    for (const bad of [{ name: "No orders" }, { name: 1, data: {} }, { name: "No orders", data: [5] }, null])
      expect(hostMsgOf({ ...sets, others: [bad] })).toBeNull();
    const asks = { question: "Change both?", answers: ["Yes, change both", "No, leave them"] };
    expect(hostMsgOf({ ...report, asks })).toEqual({ ...report, asks });
    expect(hostMsgOf({ type: "asked", asked: { ...asks, at: 5 } })).toEqual({
      type: "asked",
      asked: { ...asks, at: 5 },
    });
    const asked = { question: "Which?", at: 5 };
    expect(hostMsgOf({ type: "asked", asked })).toEqual({ type: "asked", asked });
    expect(hostMsgOf({ type: "asked", asked: null })).toEqual({ type: "asked", asked: null });
    const spent = { type: "spent", usd: 0.42, tokens: 1200 };
    expect(hostMsgOf(spent)).toEqual(spent);
    const reading = { window: "five_hour", utilization: 80, resetsAt: null, status: "allowed" };
    const read = { type: "rate-limits", rateLimits: [reading, { ...reading, utilization: null, resetsAt: 5 }] };
    expect(hostMsgOf(read)).toEqual(read);
    expect(hostMsgOf({ type: "trust", cwd: "/a", fingerprint: "fp" })).toEqual({
      type: "trust",
      cwd: "/a",
      fingerprint: "fp",
    });
    expect(hostMsgOf({ type: "cards", cards: [card] })).toEqual({ type: "cards", cards: [card] });
    expect(hostMsgOf({ type: "card", card })).toEqual({ type: "card", card });
    expect(hostMsgOf({ type: "card-closed", id: "c1", outcome: { cancelled: "stopped" } })).toEqual({
      type: "card-closed",
      id: "c1",
      outcome: { cancelled: "stopped" },
    });
    expect(hostMsgOf({ type: "card-closed", id: "c1", outcome: "bad" })).toEqual({ type: "card-closed", id: "c1" });

    for (const bad of [
      null,
      "ready",
      { type: "unknown" },
      { type: "session", id: 1 },
      { type: "told" },
      { type: "started", pid: "71", claude: true },
      { type: "started", pid: 71 },
      { type: "sent" },
      { type: "sent", text: "See", images: "one" },
      { type: "sent", text: "See", images: [null] },
      { type: "sent", text: "See", images: [{ mimeType: "text/html", data: "aGk=" }] },
      { type: "asked" },
      { type: "background" },
      { type: "background", tasks: [{ id: "b1", kind: "shell", description: "Run the tests" }] },
      { type: "doing" },
      { type: "doing", call: { description: "No tool" } },
      { type: "asked", asked: { question: "Which?" } },
      { type: "spent", usd: 0, tokens: 1 },
      { type: "spent", usd: Number.NaN, tokens: 1 },
      { type: "spent", usd: -1, tokens: 1 },
      { type: "spent", usd: 1 },
      { type: "spent", usd: 1, tokens: -1 },
      { type: "rate-limits" },
      { type: "rate-limits", rateLimits: [{ window: "five_hour", utilization: "80", resetsAt: 5, status: "allowed" }] },
      { type: "rate-limits", rateLimits: [{ window: "five_hour", utilization: 80, resetsAt: 5, status: "fine" }] },
      { type: "trust", cwd: "/a" },
      { type: "always", kinds: [{ key: "a" }] },
      { type: "cards", cards: "none" },
      { type: "card", card: null },
      { type: "card-closed" },
    ]) {
      expect(hostMsgOf(bad)).toBeNull();
    }
  });

  it("parses a feed's ask and answer, for the feeds main reads alone", () => {
    const ask = { type: "feed", ask: 1, name: "azdo.prChecks" };
    expect(hostMsgOf({ ...ask, extra: 1 })).toEqual(ask);
    expect(hostMsgOf({ ...ask, name: "git.status" })).toBeNull();
    expect(hostMsgOf({ ...ask, ask: "1" })).toBeNull();
    const msg = { type: "feed", ask: 1, value: { pulls: [] } };
    expect(feedMsgOf(msg)).toEqual(msg);
    for (const bad of [null, { ...msg, ask: null }, { ...msg, value: null }, { ...msg, value: [] }]) {
      expect(feedMsgOf(bad)).toBeNull();
    }
  });

  it("parses what broke a turn or Claude Code", () => {
    const failed = { type: "failed", error: "API Error: 529", tries: 3, gone: false };
    expect(hostMsgOf({ ...failed, extra: 1 })).toEqual(failed);
    for (const bad of [{ error: null }, { tries: "3" }, { gone: undefined }]) {
      expect(hostMsgOf({ ...failed, ...bad })).toBeNull();
    }
  });

  it("parses a coordinator's ask and main's answer to it", () => {
    const ask = { type: "coordinate", ask: 1, call: { tool: "read_session", id: "2" } };
    expect(hostMsgOf({ ...ask, extra: 1 })).toEqual(ask);
    const list = { ...ask, call: { tool: "list_sessions" } };
    expect(hostMsgOf({ ...list, call: { tool: "list_sessions", id: "2" } })).toEqual(list);
    for (const call of [null, "list_sessions", { tool: "read_session" }, { tool: "stop_session", id: "2" }]) {
      expect(hostMsgOf({ ...ask, call })).toBeNull();
    }
    expect(hostMsgOf({ ...ask, ask: "1" })).toBeNull();

    const value = { type: "coordinated", ask: 1, value: { sessions: [] } };
    expect(coordinatedMsgOf({ ...value, extra: 1 })).toEqual(value);
    const refused = { type: "coordinated", ask: 1, error: "No session 2" };
    expect(coordinatedMsgOf(refused)).toEqual(refused);
    for (const bad of [null, { ...value, ask: "1" }, { ...value, value: [] }, { type: "coordinated", ask: 1 }]) {
      expect(coordinatedMsgOf(bad)).toBeNull();
    }
  });

  it("parses what a coordinator asks of words, and what is left of one that was rewound", () => {
    const ask = { type: "coordinate", ask: 1 };
    const message = {
      tool: "message_session",
      session: "3b60ae15",
      text: "Go on.",
      word: "0a1b2c3d",
      summary: "Told it.",
    };
    const passed = { tool: "pass_on", session: "3b60ae15", question: "Add it?", why: "nothing covers it", rule: "" };
    for (const call of [{ tool: "note_word", quote: "#4211 goes first" }, { tool: "list_words" }, message, passed])
      expect(hostMsgOf({ ...ask, call: { ...call, extra: 1 } })).toEqual({ ...ask, call });
    for (const call of [
      { tool: "note_word" },
      { tool: "toString" },
      ...["session", "text", "word", "summary"].map((part) => ({ ...message, [part]: undefined })),
      ...["session", "question", "why", "rule"].map((part) => ({ ...passed, [part]: undefined })),
    ])
      expect(hostMsgOf({ ...ask, call })).toBeNull();
    const copied = { type: "copied", ids: [["m1", "m2"]] };
    expect(hostMsgOf({ ...copied, extra: 1 })).toEqual(copied);
    for (const ids of [undefined, ["m1"], [["m1"]], [["m1", 2]]]) expect(hostMsgOf({ ...copied, ids })).toBeNull();
    expect(hostMsgOf({ type: "begins", id: "m1", extra: 1 })).toEqual({ type: "begins", id: "m1" });
    expect(hostMsgOf({ type: "begins", id: null })).toBeNull();
    const rewound = { type: "rewound", left: ["Do #4211."] };
    expect(hostMsgOf({ ...rewound, extra: 1 })).toEqual(rewound);
    for (const left of [undefined, "Do #4211.", [1]]) expect(hostMsgOf({ ...rewound, left })).toBeNull();
    const spans = [
      { from: 1, to: 2 },
      { from: 3, to: null },
    ];
    const removed = { said: ["Do #4212."], spans };
    expect(hostMsgOf({ ...rewound, removed })).toEqual({ ...rewound, removed });
    for (const wrong of [spans, { spans }, { said: [1], spans }, { said: [], spans: [{ from: 1 }] }])
      expect(hostMsgOf({ ...rewound, removed: wrong })).toBeNull();
  });

  it("takes a reported question only when it can stand whole over the message box and its answers are messages", () => {
    const asks = { question: "Change both?", answers: ["Yes", "No"] };
    expect(asksOf(asks)).toEqual(asks);
    expect(asksOf({ ...asks, answers: [] })).toEqual({ ...asks, answers: [] });
    expect(asksOf({ ...asks, stuck: true })).toEqual({ ...asks, stuck: true });
    expect(asksOf({ ...asks, stuck: false })).toEqual(asks);
    expect(asksOf({ ...asks, stuck: "yes" })).toBeNull();
    for (const wrong of [
      { question: " " },
      { question: "One?\nTwo?" },
      { question: "a".repeat(201) },
      { answers: undefined },
      { answers: ["1", "2", "3", "4"] },
      { answers: ["Yes", "Yes"] },
      { answers: ["Yes", ""] },
      { answers: ["a".repeat(41)] },
      { answers: ["/clear"] },
      { answers: [" !git push"] },
    ])
      expect(asksOf({ ...asks, ...wrong })).toBeNull();
    expect(reportOf({ done: "It", left: "", learned: "", asks: { ...asks, question: "" } })).toBeNull();
  });

  it("parses what is asked of the notes", () => {
    const ask = { type: "coordinate", ask: 1 };
    const note = { tool: "write_note", subject: "Reports", line: "The tests take 4 minutes.", session: "3b60ae15" };
    for (const call of [note, { tool: "read_notes" }, { tool: "read_notes", subject: "Reports" }])
      expect(hostMsgOf({ ...ask, call: { ...call, extra: 1 } })).toEqual({ ...ask, call });
    for (const call of [
      { tool: "read_notes", subject: null },
      ...["subject", "line", "session"].map((part) => ({ ...note, [part]: undefined })),
    ])
      expect(hostMsgOf({ ...ask, call })).toBeNull();
  });

  it("parses what a session should know, and refuses one whose writer it can't read", () => {
    const context = { type: "context", id: "first-read", text: "Push 2 came" };
    expect(contextMsgOf({ ...context, extra: 1 })).toEqual(context);
    const signed = { ...context, by: { who: "moonvane", label: "notes" } };
    expect(contextMsgOf(signed)).toEqual(signed);
    for (const bad of [{ id: 1 }, { text: null }, { by: null }, { by: { who: "you", label: "notes" } }])
      expect(contextMsgOf({ ...context, ...bad })).toBeNull();
  });

  it("parses a proposal's ask, its card and its start, and refuses a session that isn't whole", () => {
    const session = { name: "#4211 Date filter", brief: "Fix it.", folder: "/shop-web", branch: "4211", owns: "a" };
    const ask = { type: "coordinate", ask: 1, call: { tool: "start_sessions", sessions: [session] } };
    expect(hostMsgOf({ ...ask, call: { ...ask.call, sessions: [{ ...session, extra: 1 }] } })).toEqual(ask);
    const kept = { ...ask.call, sessions: [{ ...session, uncommitted: true, images: [1, 3] }] };
    expect(hostMsgOf({ ...ask, call: kept })).toEqual({ ...ask, call: kept });
    for (const sessions of [
      undefined,
      "all",
      [null],
      [session, { ...session, brief: 1 }],
      [{ ...session, images: ["1"] }],
    ]) {
      expect(hostMsgOf({ ...ask, call: { ...ask.call, sessions } })).toBeNull();
    }

    const card = { id: "p1", kind: "proposal", mode: null, model: null, sessions: [] };
    expect(proposedMsgOf({ type: "proposed", ask: 1, card, extra: 1 })).toEqual({ type: "proposed", ask: 1, card });
    for (const bad of [null, { ...card, kind: "approval" }, { ...card, id: 1 }]) {
      expect(proposedMsgOf({ type: "proposed", ask: 1, card: bad })).toBeNull();
    }
    const started = { type: "started", id: "p1", start: ["Fix it."] };
    expect(startedMsgOf({ ...started, extra: 1 })).toEqual(started);
    for (const start of [undefined, "Fix it.", [1]]) expect(startedMsgOf({ ...started, start })).toBeNull();
  });

  it("parses SayMsg and refuses one that doesn't say who speaks", () => {
    const say = { type: "say", text: "Fix the date filter.", by: { who: "coordinator", label: "brief" } };
    const images = [{ mimeType: "image/png", data: "aGk=" }];
    expect(sayMsgOf({ ...say, images })).toEqual({ ...say, images });
    expect(sayMsgOf({ ...say, images: [{ mimeType: "image/svg+xml", data: "aGk=" }] })).toBeNull();
    expect(sayMsgOf({ ...say, extra: 1 })).toEqual(say);
    const wake = { at: 1, headline: "#4220 ended a turn", more: 2 };
    const waking = { ...say, by: { who: "moonvane", label: "wake", wake } };
    expect(sayMsgOf(waking)).toEqual(waking);
    const sent = { ...waking, by: { ...waking.by, wake: { ...wake, sent: 3 } } };
    expect(sayMsgOf(sent)).toEqual(sent);
    const opened = { ...sent, by: { ...sent.by, wake: { ...sent.by.wake, closedAt: 2 } } };
    expect(sayMsgOf(opened)).toEqual(opened);
    const again = { at: 2, error: "API Error: 529", tries: 3, left: "14 turns in", cut: true };
    for (const by of [
      { ...waking.by, again },
      { who: "moonvane", label: "restart", again: { at: 2 } },
    ]) {
      expect(sayMsgOf({ ...say, by })).toEqual({ ...say, by });
    }
    const under = { ...say, by: { who: "coordinator", label: "decided without you", word: "#4211 goes first" } };
    expect(sayMsgOf(under)).toEqual(under);
    const rule = { ...say, by: { ...under.by, word: "Go on after a restart", rule: true } };
    expect(sayMsgOf(rule)).toEqual(rule);
    expect(sayMsgOf({ ...under, by: { ...under.by, rule: "yes" } })).toEqual(under);
    const answer = { ...say, by: { who: "coordinator", label: "your answer", answered: 5 } };
    expect(sayMsgOf(answer)).toEqual(answer);
    for (const bad of [
      null,
      ...[null, "08:58", { ...wake, at: "08:58" }, { ...wake, more: undefined }].map((w) => ({
        ...waking,
        by: { ...waking.by, wake: w },
      })),
      { ...say, by: { ...waking.by, again: { error: "API Error: 529" } } },
      { ...say, text: 1 },
      { type: "say", text: "Hi" },
      { ...say, by: { who: "you", label: "brief" } },
      { ...say, by: { who: "moonvane" } },
      { ...under, by: { ...under.by, word: 1 } },
      { ...answer, by: { ...answer.by, answered: "13:22" } },
    ]) {
      expect(sayMsgOf(bad)).toBeNull();
    }
  });

  it("parses what takes a message back, and what a host says of the messages it was sent", () => {
    const by = { who: "moonvane", label: "taken back", takenBack: 5 };
    const say = { type: "say", text: "It no longer stands.", by, id: "d1-back" };
    expect(sayMsgOf({ ...say, extra: 1 })).toEqual(say);
    const unsay = { type: "unsay", id: "d1", instead: say };
    expect(unsayMsgOf({ ...unsay, extra: 1 })).toEqual(unsay);
    for (const bad of [
      { ...unsay, id: undefined },
      { ...unsay, instead: "It no longer stands." },
      { ...unsay, instead: { ...say, id: 1 } },
      { ...unsay, instead: { ...say, by: { ...by, takenBack: "12:12" } } },
    ])
      expect(unsayMsgOf(bad)).toBeNull();
    for (const told of [{ type: "said" }, { type: "said", id: "d1" }, { type: "withdrawn", id: "d1" }])
      expect(hostMsgOf({ ...told, extra: 1 })).toEqual(told);
    expect(hostMsgOf({ type: "withdrawn" })).toBeNull();
    expect(hostMsgOf({ type: "mode", mode: "auto", extra: 1 })).toEqual({ type: "mode", mode: "auto" });
    expect(hostMsgOf({ type: "mode", mode: null })).toEqual({ type: "mode", mode: null });
    expect(hostMsgOf({ type: "mode", mode: "bypassPermissions" })).toBeNull();
  });

  it("parses AnswerMsg and drops extra fields or wrong shapes", () => {
    const answer = { type: "answer", id: "a", answer: { decision: "allow" } };
    expect(answerMsgOf({ ...answer, extra: 1 })).toEqual(answer);
    for (const bad of [null, "x", { ...answer, type: "send" }, { ...answer, id: 1 }, { ...answer, answer: null }]) {
      expect(answerMsgOf(bad)).toBeNull();
    }
  });

  it("takes a sign-in that is a token or Claude Code's own login, never both or an empty folder", () => {
    for (const good of [{ token: "tok" }, { noProfiles: "/empty" }]) expect(isSignIn(good)).toBe(true);
    for (const bad of [
      null,
      "tok",
      {},
      { token: "tok", noProfiles: "/empty" },
      { noProfiles: "" },
      { noProfiles: 1 },
    ]) {
      expect(isSignIn(bad)).toBe(false);
    }
  });

  it("parses PoolMainMsg and rejects malformed control messages", () => {
    expect(poolMainMsgOf({ type: "stop", id: "1", extra: true })).toEqual({ type: "stop", id: "1" });
    expect(poolMainMsgOf({ type: "spawn", id: "2", cwd: "/a", args: ["--mode=plan"], trusted: "{}" })).toEqual({
      type: "spawn",
      id: "2",
      cwd: "/a",
      args: ["--mode=plan"],
      trusted: "{}",
    });
    expect(
      poolMainMsgOf({
        type: "spawn",
        id: "2",
        cwd: "/a",
        args: ["--mode=plan"],
        trusted: "{}",
        signIn: { token: "tok-123" },
      }),
    ).toEqual({
      type: "spawn",
      id: "2",
      cwd: "/a",
      args: ["--mode=plan"],
      trusted: "{}",
      signIn: { token: "tok-123" },
    });
    for (const bad of [
      null,
      "stop",
      { type: "stop", id: 1 },
      { type: "spawn", id: "1", cwd: "/a", args: [1], trusted: "{}" },
      { type: "spawn", id: "1", cwd: "/a", args: [], trusted: null },
      { type: "spawn", id: "1", cwd: "/a", args: [], trusted: "{}", signIn: { token: 42 } },
      { type: "spawn", id: "1", args: [], trusted: "{}" },
      { type: "other", id: "1" },
    ]) {
      expect(poolMainMsgOf(bad)).toBeNull();
    }
  });

  it("parses PoolHostMsg and rejects malformed pool replies", () => {
    expect(poolHostMsgOf({ type: "log", id: "1", stream: "stdout", text: "hi\n" })).toEqual({
      type: "log",
      id: "1",
      stream: "stdout",
      text: "hi\n",
    });
    expect(poolHostMsgOf({ type: "log", id: "1", stream: "stderr", text: "err\n" })).toEqual({
      type: "log",
      id: "1",
      stream: "stderr",
      text: "err\n",
    });
    expect(poolHostMsgOf({ type: "exit", id: "1", code: 0 })).toEqual({ type: "exit", id: "1", code: 0 });
    for (const bad of [
      null,
      "exit",
      { type: "log", id: "1", stream: "other", text: "hi" },
      { type: "log", id: "1", stream: "stdout", text: 5 },
      { type: "exit", id: "1", code: "0" },
      { type: "exit", id: "1", code: Number.POSITIVE_INFINITY },
      { type: "exit", id: 1, code: 0 },
    ]) {
      expect(poolHostMsgOf(bad)).toBeNull();
    }
  });

  it("parses queued HostMsg counts and rejects invalid counts", () => {
    expect(hostMsgOf({ type: "queued", count: 0 })).toEqual({ type: "queued", count: 0 });
    expect(hostMsgOf({ type: "queued", count: 3, extra: true })).toEqual({ type: "queued", count: 3 });
    for (const bad of [
      { type: "queued" },
      { type: "queued", count: -1 },
      { type: "queued", count: 1.5 },
      { type: "queued", count: "2" },
    ]) {
      expect(hostMsgOf(bad)).toBeNull();
    }
  });

  it("parses plan-scoped trust fields on trust, trusted, and spawn messages (PL7)", () => {
    expect(hostMsgOf({ type: "trust", cwd: "/repo", fingerprint: "fp1" })).toEqual({
      type: "trust",
      cwd: "/repo",
      fingerprint: "fp1",
    });
    expect(hostMsgOf({ type: "trust", cwd: "/repo", fingerprint: "fp1", remember: true })).toEqual({
      type: "trust",
      cwd: "/repo",
      fingerprint: "fp1",
      remember: true,
    });
    expect(hostMsgOf({ type: "trust", cwd: "/repo", fingerprint: "fp1", remember: false })).toEqual({
      type: "trust",
      cwd: "/repo",
      fingerprint: "fp1",
      remember: false,
    });
    expect(hostMsgOf({ type: "trust", cwd: "/repo", fingerprint: "fp1", remember: "yes" })).toBeNull();
    const remembered = { type: "trust", cwd: "/repo", fingerprint: "fp1", remember: true };
    const own = { cwd: "/tree", fingerprint: "fp2" };
    expect(hostMsgOf({ ...remembered, own })).toEqual({ ...remembered, own });
    expect(hostMsgOf({ ...remembered, own: { cwd: "/tree" } })).toBeNull();

    expect(trustedMsgOf({ type: "trusted", folders: { "/a": "fp1" } })).toEqual({
      type: "trusted",
      folders: { "/a": "fp1" },
    });
    expect(trustedMsgOf({ type: "trusted", folders: {}, planFolders: { "/b": "fp2" } })).toEqual({
      type: "trusted",
      folders: {},
      planFolders: { "/b": "fp2" },
    });
    for (const bad of [
      { type: "trusted", folders: [] },
      { type: "trusted", folders: {}, planFolders: null },
      { type: "trusted", folders: {}, planFolders: [] },
      { type: "trusted", folders: {}, planFolders: { "/b": 123 } },
      { type: "trusted", folders: {}, planFolders: { "/b": null } },
    ]) {
      expect(trustedMsgOf(bad)).toBeNull();
    }

    expect(
      poolMainMsgOf({
        type: "spawn",
        id: "3",
        cwd: "/repo",
        args: [],
        trusted: "{}",
        planTrusted: '{"/repo":"fp1"}',
      }),
    ).toEqual({
      type: "spawn",
      id: "3",
      cwd: "/repo",
      args: [],
      trusted: "{}",
      planTrusted: '{"/repo":"fp1"}',
    });
    expect(
      poolMainMsgOf({ type: "spawn", id: "3", cwd: "/repo", args: [], trusted: "{}", planTrusted: 42 }),
    ).toBeNull();
  });
});

describe("the findings of a review", () => {
  const finding = {
    ...{ path: "src/pay.ts", line: 4, text: "Could this wait?", severity: "blocking", verified: true },
    ...{ title: "Charged twice", happens: "It charges again.", proof: "Ran it.", fix: "Wait." },
  };
  const call = { tool: "hand_in_findings", pull: 7, commit: "abc", by: "team-review", findings: [finding] };

  it("come through whole, also when there are none", () => {
    expect(hostMsgOf({ type: "app", ask: "a", call: { ...call, extra: 1 } })).toEqual({ type: "app", ask: "a", call });
    expect(hostMsgOf({ type: "app", ask: "a", call: { ...call, findings: [] } })).toMatchObject({
      call: { findings: [] },
    });
  });

  it("don't come through when one of them isn't whole", () => {
    for (const wrong of [{ severity: "huge" }, { line: 0 }, { line: 1.5 }, { verified: "yes" }, { fix: undefined }])
      expect(
        hostMsgOf({ type: "app", ask: "a", call: { ...call, findings: [finding, { ...finding, ...wrong }] } }),
      ).toBeNull();
    for (const wrong of [{ pull: "7" }, { commit: null }, { by: 1 }, { findings: "none" }])
      expect(hostMsgOf({ type: "app", ask: "a", call: { ...call, ...wrong } })).toBeNull();
  });

  it("come through without a pull request, for the session's own changes", () => {
    const own = { tool: "hand_in_findings", by: "team-review", findings: [finding] };
    expect(hostMsgOf({ type: "app", ask: "a", call: own })).toEqual({ type: "app", ask: "a", call: own });
  });
});

describe("the answers to your review", () => {
  const answer = { comment: 2, state: "fixed", text: "It waits now.", changed: [{ path: "src/pay.ts", line: 4 }] };
  const call = { tool: "answer_comments", answers: [answer] };

  it("come through whole, also with no place to look", () => {
    expect(hostMsgOf({ type: "app", ask: "a", call: { ...call, extra: 1 } })).toEqual({ type: "app", ask: "a", call });
    expect(
      hostMsgOf({ type: "app", ask: "a", call: { ...call, answers: [{ ...answer, changed: [] }] } }),
    ).toMatchObject({
      call: { answers: [{ changed: [] }] },
    });
  });

  it("don't come through when one of them isn't whole", () => {
    for (const wrong of [
      { state: "maybe" },
      { comment: 0 },
      { comment: "2" },
      { text: null },
      { changed: "src/pay.ts" },
      { changed: [{ path: "src/pay.ts", line: 1.5 }] },
    ])
      expect(
        hostMsgOf({ type: "app", ask: "a", call: { ...call, answers: [answer, { ...answer, ...wrong }] } }),
      ).toBeNull();
    expect(hostMsgOf({ type: "app", ask: "a", call: { ...call, answers: null } })).toBeNull();
  });
});

describe("the tools for the running app", () => {
  it("takes a call only when it is whole", () => {
    const step = { do: "fill", on: 4, name: "Why", text: "Broken" };
    for (const call of [
      { tool: "look_at_app", show: ["page", "picture"], size: "phone", server: "web" },
      {
        tool: "use_app",
        steps: [step, { do: "click", on: 5, name: "" }, { do: "press", key: "Enter" }, { do: "back" }],
      },
      { tool: "start_app", server: "web", command: "npm run dev" },
      { tool: "stop_app", server: "web" },
    ]) {
      expect(hostMsgOf({ type: "app", ask: "a", call: { ...call, extra: 1 } })).toEqual({
        type: "app",
        ask: "a",
        call,
      });
      expect(hostMsgOf({ type: "app", ask: 1, call })).toBeNull();
    }
    for (const bad of [
      { tool: "look_at_app", show: ["everything"] },
      { tool: "look_at_app", show: [], size: "watch" },
      { tool: "use_app", steps: [step, { ...step, on: "4" }] },
      { tool: "use_app", steps: [{ do: "toString" }] },
      { tool: "start_app", server: "web" },
      { tool: "constructor" },
      null,
    ]) {
      expect(hostMsgOf({ type: "app", ask: "a", call: bad })).toBeNull();
    }
  });

  it("takes a call for another app on the computer only when it is whole", () => {
    const calculator = { id: "com.apple.calculator", name: "Calculator" };
    const part = { on: 3, name: "7" };
    for (const call of [
      { tool: "find_other_app", what: "Calculator" },
      { tool: "open_other_app", ...calculator, path: "/Applications/Calculator.app" },
      { tool: "look_at_other_app", ...calculator, show: ["window", "picture"] },
      {
        ...{ tool: "use_other_app", ...calculator, look: 5 },
        steps: [
          { do: "click", ...part },
          { do: "type", text: "8" },
          { do: "scroll", ...part, pages: -1 },
        ],
      },
    ]) {
      expect(hostMsgOf({ type: "app", ask: "a", call })).toEqual({ type: "app", ask: "a", call });
    }
    for (const bad of [
      { tool: "open_other_app", id: "com.apple.calculator" },
      { tool: "look_at_other_app", ...calculator, show: ["screen"] },
      { tool: "use_other_app", ...calculator, look: 5, steps: [{ do: "open", address: "example.com" }] },
      { tool: "use_other_app", ...calculator, look: 5, steps: [{ do: "scroll", ...part }] },
      { tool: "use_other_app", ...calculator, steps: [{ do: "click", ...part }] },
    ]) {
      expect(hostMsgOf({ type: "app", ask: "a", call: bad })).toBeNull();
    }
  });

  it("takes main's answer as words, a picture with them, or why not", () => {
    const seen = { type: "app-answered", ask: "a", text: "Done.", picture: "iVBO" };
    expect(appAnsweredMsgOf(seen)).toEqual(seen);
    expect(appAnsweredMsgOf({ ...seen, error: "No page" })).toEqual({
      type: "app-answered",
      ask: "a",
      error: "No page",
    });
    expect(appAnsweredMsgOf({ type: "app-answered", ask: "a" })).toBeNull();
  });
});
