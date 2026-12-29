// GitHub standing in, with one issue that keeps what is written to it.

const list = (nodes: unknown[]) => ({ nodes });
const repository = { databaseId: 501, name: "web", owner: { login: "harbor" } };

const STATUSES = [
  ["s-todo", "Todo", "planned", "OPEN"],
  ["s-doing", "In progress", "started", "OPEN"],
  ["s-done", "Done", "completed", "CLOSED"],
  ["s-dropped", "Won't do", "not_planned", "CLOSED"],
  ["s-duplicate", "Duplicate", "duplicate", "CLOSED"],
].map(([id, name, key, state]) => ({ id, name, category: { key, state } }));

export const ISSUE = { organization: "harbor/web", id: 187 };

const EVERYONE = [
  { id: "U_1", login: "sam-l", name: "Sam Lind" },
  { id: "U_2", login: "mira", name: "Mira K." },
];
const MILESTONES = [
  { id: "M_24", title: "v2.4" },
  { id: "M_25", title: "v2.5" },
];

/** Those who can get an issue, on two pages. */
const assignable = (after: unknown) =>
  after
    ? { pageInfo: { hasNextPage: false }, ...list(EVERYONE.slice(0, 1)) }
    : { pageInfo: { hasNextPage: true, endCursor: "next" }, ...list(EVERYONE.slice(1)) };

/** What becomes of the next change: it isn't answered, `made` or not; GitHub refuses it; or there is no network. */
type Next = "goes through" | "lost, made" | "lost" | "offline" | "cut off" | { type?: string; message: string };

export function issueOnGitHub({
  statuses = true,
  may = true,
  mayEdit = may,
}: {
  statuses?: boolean;
  may?: boolean;
  mayEdit?: boolean;
} = {}) {
  const issue = {
    ...{ title: "Paste coordinates", body: "One.\r\nTwo.", state: "OPEN", status: statuses ? "Todo" : null },
    stateReason: null as string | null,
    updatedAt: Date.parse("2026-12-21T09:00:00Z"),
    milestone: "v2.4" as string | null,
    assignees: [{ id: "U_3", login: "tove", name: "Tove N." }],
    comments: [{ fullDatabaseId: "31", body: "First", author: { login: "tove", name: "Tove N." } }],
  };
  /** Who the CLI is signed in as. */
  const hub = { me: "sam-l" };
  const sent: Record<string, unknown>[] = [];
  /** What becomes of what is asked next, a question or a change, first to last. */
  const next: Next[] = [];
  const subIssues: { number: number; title: string; body?: string; who?: unknown; author: { login: string } }[] = [];
  const offline = () => {
    throw new TypeError("fetch failed", { cause: Object.assign(new Error("no such host"), { code: "ENOTFOUND" }) });
  };

  const shown = () => ({
    ...{ id: "I_187", number: 187, title: issue.title, body: issue.body, state: issue.state, issueType: null },
    stateReason: issue.stateReason,
    ...{ repository, status: STATUSES.find((s) => s.name === issue.status) ?? null, parent: null },
    milestone: issue.milestone === null ? null : { title: issue.milestone },
    ...{ viewerCanAssign: may, viewerCanSetMilestone: may },
    ...{
      closedByPullRequestsReferences: list([]),
      assignees: list(issue.assignees),
      subIssues: list([]),
      linkedBranches: list([]),
    },
    ...{ pulls: { totalCount: 0, nodes: [] }, url: "https://github.com/harbor/web/issues/187" },
    ...{ createdAt: "2026-12-20T09:00:00Z", updatedAt: new Date(issue.updatedAt).toISOString() },
    author: { login: "tove", name: "Tove N." },
    ...{ viewerCanUpdate: mayEdit, viewerCanSetStatus: may && statuses, viewerCanClose: may, viewerCanReopen: may },
    comments: {
      pageInfo: { hasNextPage: false },
      nodes: issue.comments.map((c) => ({ ...c, createdAt: "2026-12-21T09:00:00Z", lastEditedAt: null })),
    },
  });

  function update(mutation: string, v: Record<string, unknown>) {
    if (mutation.includes("assigneeIds"))
      issue.assignees = [...EVERYONE, ...issue.assignees].filter((one) => (v.people as string[]).includes(one.id));
    else if (mutation.includes("milestoneId"))
      issue.milestone = MILESTONES.find((one) => one.id === v.milestone)?.title ?? null;
    else if (mutation.includes("title: $to")) issue.title = String(v.to);
    else issue.body = String(v.to);
  }

  function make(mutation: string, v: Record<string, unknown>) {
    issue.updatedAt += 1000;
    if (mutation.includes("createIssue")) {
      const number = 188 + subIssues.length;
      subIssues.push({ number, title: String(v.title), body: String(v.body), who: v.who, author: { login: hub.me } });
      return Response.json({ data: { done: { issue: { number } } } });
    }
    if (mutation.includes("addComment"))
      issue.comments.push({
        ...{ fullDatabaseId: String(31 + issue.comments.length), body: String(v.body) },
        author: { login: hub.me, name: "Sam Lind" },
      });
    else if (mutation.includes("setIssueStatus")) {
      const status = STATUSES.find((s) => s.id === v.status);
      issue.status = status?.name ?? null;
      issue.state = status?.category.state ?? "OPEN";
    } else if (mutation.includes("closeIssue"))
      Object.assign(issue, { state: "CLOSED", stateReason: String(v.reason) });
    else if (mutation.includes("reopenIssue")) issue.state = "OPEN";
    else update(mutation, v);
    return Response.json({ data: { done: { issue: { updatedAt: new Date(issue.updatedAt).toISOString() } } } });
  }

  function change(query: string, variables: Record<string, unknown>) {
    sent.push({ does: /done: (\w+)/.exec(query)?.[1], ...variables });
    const what = next.shift();
    if (what === "offline") return offline();
    if (typeof what === "object") return Response.json({ data: { done: null }, errors: [what] });
    if (what === "cut off")
      throw new TypeError("fetch failed", {
        cause: Object.assign(new Error("read ETIMEDOUT"), { code: "ETIMEDOUT", syscall: "read" }),
      });
    const answer = what === "lost" ? null : make(query, variables);
    if (what?.startsWith("lost") || !answer)
      throw new TypeError("fetch failed", { cause: new Error("socket hang up") });
    return answer;
  }

  const get = (async (url: string, init?: RequestInit) => {
    if (url.endsWith("/user")) return Response.json({ id: 7, login: hub.me, name: "Sam Lind" });
    const { query, variables } = JSON.parse(String(init?.body));
    if (query.startsWith("mutation")) return change(query, variables);
    if (next[0] === "offline") {
      next.shift();
      return offline();
    }
    const under = list(subIssues.map((one) => ({ ...one, repository: { nameWithOwner: "harbor/web" } })));
    if (query.includes("milestones("))
      return Response.json({
        data: { repository: { milestones: { pageInfo: { hasNextPage: false }, ...list(MILESTONES) } } },
      });
    if (query.includes("assignableUsers"))
      return Response.json({
        data: {
          viewer: { login: hub.me },
          repository: {
            assignableUsers: assignable(variables.after),
          },
        },
      });
    if (query.includes("nameWithOwner"))
      return Response.json({
        data: { viewer: { login: hub.me }, repository: { id: "R_1", issue: { id: "I_187", subIssues: under } } },
      });
    const found = { 187: shown(), 12: { id: "I_12" } }[Number(variables.number)] ?? null;
    return Response.json({
      data: {
        viewer: { login: hub.me },
        repository: { planningStatuses: statuses ? list(STATUSES) : null, issue: found },
      },
    });
  }) as unknown as typeof fetch;
  return Object.assign(hub, { issue, sent, next, subIssues, get });
}
