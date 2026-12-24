import { expect, it } from "vitest";
import { phoneListOf } from "../../../src/main/phone/phone-list.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import type { Entry } from "../../../src/shared/cards.js";

const session = (id: string, more: Partial<SessionInfo> = {}): SessionInfo => ({
  id,
  cwd: "/work/shop-web",
  state: "running",
  startedAt: 1,
  ...more,
});
const from = (sessions: SessionInfo[], entries: Entry[] = [], busy: string[] = []) =>
  phoneListOf({
    entries,
    sessions,
    nameOf: (id) => `Session ${id}`,
    working: (id) => busy.includes(id),
    doing: new Map([
      ["a", { name: "Bash", description: "Run the tests" }],
      ["b", { name: "mcp__github__get_issue" }],
      ["c", { name: "mcp__kladler-phase__report" }],
    ]),
  });

it("puts what needs you on top in Needs you's order, and lists its session once", () => {
  const approval = { id: "c1", kind: "approval", tool: "Bash", detail: "git push origin refund-table" };
  const question = { id: "c2", kind: "question", questions: [{ question: "Which layout?", options: [] }] };
  const entries = [
    { sessionId: "2", card: question, since: 5 },
    { sessionId: "1", card: approval, since: 9 },
    { card: { id: "asked:3/1", kind: "asked" }, since: 1, asked: { sessionId: "3", question: "Go on?", at: 1 } },
  ] as unknown as Entry[];
  const { waiting, sessions } = from([session("1"), session("2"), session("3")], entries);
  expect(waiting).toEqual([
    { id: "c2", name: "Session 2", line: "Which layout?", ring: "waiting", at: 5 },
    { id: "c1", name: "Session 1", line: "Approve Bash: git push origin refund-table", ring: "waiting", at: 9 },
  ]);
  expect(sessions.map((s) => s.id)).toEqual(["3"]);
});

it("says what each session does, the latest first", () => {
  const all = [
    session("idle", { activeAt: 3 }),
    session("done", { activeAt: 8, done: true, checked: { tests: "passed", count: 12 } }),
    session("stopped", { activeAt: 2, state: "stopped" }),
    ...["a", "b", "c", "d"].map((id, i) => session(id, { activeAt: 20 - i })),
  ];
  expect(from(all, [], ["a", "b", "c", "d"]).sessions.map(({ id, ring, line }) => [id, ring, line])).toEqual([
    ["a", "working", "Run the tests"],
    ["b", "working", "Running get_issue"],
    ["c", "working", "Working"],
    ["d", "working", "Working"],
    ["done", "done", "Done, tests ran"],
    ["idle", "idle", "Idle"],
    ["stopped", "idle", "Stopped"],
  ]);
});
