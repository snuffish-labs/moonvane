// What the demonstrations of the group Work items start from.

import {
  type FoundItem,
  type ItemChange,
  type SprintFound,
  type StateChoice,
  shownMarkdown,
  UNREACHABLE,
  type Unsent,
  type WorkItemDetails,
  type WorkItemRow,
} from "@moonvane/azure-devops/protocol";
import { TURN_FLAG } from "@moonvane/core/protocol";
import type { GitHubState } from "@moonvane/github/protocol";
import type { SessionInfo } from "../../../main/sessions/sessions.js";
import type { MoonVaneBridge, SettingsSnapshot } from "../../../shared/ipc.js";
import type { BridgeData } from "../bridge.js";
import { hello, start } from "../demo-data.js";
import {
  failedBuild,
  foundWork,
  myWork,
  SIZES,
  SPLIT,
  sprint50,
  sprint51,
  sprint52,
  standUp,
  TEAMMATES,
} from "../devops-data.js";
import { ITEMS, itemData, LONG_DESCRIPTION, readsOf } from "../item-data.js";
import { FAILED_JOBS, FAILED_LOG, pipelineRuns } from "../pipelines-data.js";
import { claudeAccount, devOpsAccount, gitHubRepositories, gitHubState, settings, teams } from "../settings-data.js";
import { type Start, say } from "../start.js";
import { DRAFT, discussions, SUMMARY, THREADS } from "../thread-data.js";

const now = Date.now();
const you = { name: "Sam N.", you: true } as const;

/** The change a demonstration here makes: none of its items is an issue, so none is given to several people. */
function moveIn(move: Parameters<MoonVaneBridge["items"]["move"]>[1]) {
  if (move.what === "assigned") throw new Error("The example has no issues on GitHub");
  return move;
}

/** Every item a list here has, as its page shows it. */
const pages = (): Record<number, WorkItemDetails> => {
  const sprints: SprintFound[] = [sprint50(now), sprint51(now), sprint52(now)];
  const inSprints = sprints.flatMap((of) => of.sprint?.items ?? []);
  const read: Record<number, WorkItemDetails> = {
    ...readsOf(foundWork(now).items),
    ...readsOf(inSprints.flatMap((i) => i.tasks)),
    ...readsOf(inSprints),
    ...readsOf(myWork(now).items),
  };
  for (const { id } of sprints[2]?.sprint?.items ?? []) {
    const item = read[id];
    if (item) read[id] = { ...item, sprint: "Payments\\Sprint 52" };
  }
  for (const { id, type, title, comments } of THREADS) {
    const item = read[id] ?? readsOf([{ id, type, title, state: "Active", category: "inProgress" }])[id];
    if (item) read[id] = { ...item, comments };
  }
  return { ...read, ...itemData.items, 90402: { ...ITEMS["item-task"], id: 90402 } };
};

const team = (over: Partial<BridgeData> = {}): BridgeData => ({
  ...{ ...start, ...itemData, past: start.past, inbox: start.inbox, sessions: start.sessions },
  work: myWork(now),
  discussions: discussions(THREADS),
  sprint: sprint51(now),
  sprintSizes: SIZES,
  items: pages(),
  drafts: { 9012: DRAFT },
  summaries: { 9040: SUMMARY },
  standUp: standUp(now),
  ...over,
});

/** What tells the window anew of something it follows, as main does after each change. */
function tells<T>(on: { onChange(fn: (now: T) => void, onError: (err: Error) => void): () => void }) {
  const told = new Set<(now: T) => void>();
  const { onChange } = on;
  on.onChange = (fn, onError) => {
    told.add(fn);
    return onChange(fn, onError);
  };
  return (now: T) => {
    for (const fn of told) fn(now);
  };
}

const STORY: StateChoice[] = itemData.states ?? [];
const TASK: StateChoice[] = [
  { name: "To do", category: "proposed" },
  { name: "Doing", category: "inProgress" },
  { name: "In review", category: "resolved" },
  { name: "Done", category: "finished" },
];

/** Takes what you send for an item, and gives it back from then on, as Azure DevOps would: nothing leaves the example. */
function takes(data: BridgeData, bridge: MoonVaneBridge) {
  const [tellWork, tellDiscussions] = [tells(bridge.work), tells(bridge.discussions)];
  const items = data.items ?? {};
  const histories = data.histories ?? {};
  const saved = (id: number, change: Partial<WorkItemDetails>, did: Partial<ItemChange>) => {
    const item = items[id];
    if (!item) throw new Error(`No #${id}`);
    items[id] = { ...item, ...change, rev: item.rev + 1 };
    const save = { id: item.rev + 1, by: you, at: new Date().toISOString(), fields: [], links: [], ...did };
    histories[id] = { before: null, changes: [save, ...(histories[id]?.changes ?? [])] };
  };
  bridge.work.readNow = async () => data.work && tellWork(data.work);
  bridge.discussions.readNow = async () => data.discussions && tellDiscussions(data.discussions);
  bridge.items.states = async ({ id }) => (items[id]?.type === "Task" ? TASK : STORY);
  bridge.items.comment = async ({ id }, { text }) => {
    const had = items[id]?.comments;
    const comments = Array.isArray(had) ? had : [];
    const created = new Date().toISOString();
    const comment = {
      ...{ id: comments.length + 1, author: you, created, edited: false },
      text: { format: "markdown" as const, text },
    };
    saved(id, { comments: [...comments, comment] }, { commented: true });
    if (data.discussions?.state === "synced") {
      data.discussions = {
        ...data.discussions,
        items: data.discussions.items.map((d) =>
          d.id === id
            ? {
                ...{ ...d, comments: [...d.comments, comment], waits: "others" as const, mention: null },
                comment: { id: comment.id, author: you, text, created },
              }
            : d,
        ),
      };
      tellDiscussions(data.discussions);
    }
    return { state: "sent" };
  };
  bridge.items.move = async ({ id }, move) => {
    const { what, from, to, unassign } = moveIn(move);
    const state = [...STORY, ...TASK].find((s) => s.name === to);
    const change = what === "state" ? { state: to, category: state?.category ?? null } : { sprint: to };
    saved(
      id,
      { ...change, ...(unassign && { assigned: null }) },
      {
        fields: [{ field: what === "state" ? "state" : "iteration path", before: from, after: to }],
      },
    );
    const isOpen = !unassign && state?.category !== "finished";
    if (data.work?.state === "synced")
      data.work = {
        ...data.work,
        items: data.work.items
          .filter((i) => i.id !== id || isOpen)
          .map((i) => (i.id === id ? { ...i, ...change, changed: new Date().toISOString() } : i) as WorkItemRow),
      };
    if (data.sprint?.sprint && state) {
      const moved = { state: to, column: to, category: state.category ?? "proposed" };
      const inSprint = data.sprint.sprint.items.map((i) => ({
        ...i,
        tasks: i.tasks.map((t) => (t.id === id ? { ...t, ...moved } : t)),
      }));
      data.sprint = { ...data.sprint, sprint: { ...data.sprint.sprint, items: inSprint } };
    }
    if (data.work) tellWork(data.work);
    return { state: "sent" };
  };
  bridge.sprint.read = async () => data.sprint ?? { team: null, sprints: [], sprint: null };
  bridge.items.edit = async ({ id }, { what, from, to, markdown }) => {
    const format = markdown ? "markdown" : "html";
    saved(
      id,
      what === "title" ? { title: to } : { [what]: format === "markdown" ? shownMarkdown(to) : { format, text: to } },
      {
        fields: [{ field: what, before: from, after: to }],
      },
    );
    return { state: "sent" };
  };
  return { tellWork };
}

const SHOP_API = "/Users/me/Projects/shop-api";
/** The session main starts from an item. */
const from = (id: number, title: string): Pick<BridgeData, "starts" | "said"> => {
  const starts: SessionInfo = {
    ...{ id: "8", cwd: SHOP_API, state: "running", startedAt: now },
    item: { organization: "shop", project: "Payments", id, title },
  };
  return { starts, said: { ...start.said, [starts.id]: [{ ...hello(SHOP_API, "", 18_000, false), messages: [] }] } };
};

/** What the window said to each session, by its id, as the example's bridge keeps it. */
const told = window as unknown as { heard: [session: string, msg: { type: string; text?: string }][] };

/** Claude gets the first message, once the window has sent it, and says what it does first. */
function begins(session: string, answer: string): void {
  const text = told.heard.find(([to, { type }]) => to === session && type === "send")?.[1].text;
  if (text === undefined) {
    setTimeout(() => begins(session, answer), 50);
    return;
  }
  const [runId, messageId] = [`run-${session}`, `answer-${session}`];
  const asked = { id: runId, role: "user", parts: [{ type: "text", content: text }] };
  const events = [
    { type: "MESSAGES_SNAPSHOT", messages: [{ ...asked, metadata: { [TURN_FLAG]: { startedAt: Date.now() } } }] },
    { type: "RUN_STARTED", runId, threadId: session },
    { type: "TEXT_MESSAGE_START", messageId, role: "assistant" },
    { type: "TEXT_MESSAGE_CONTENT", messageId, delta: answer },
    { type: "TEXT_MESSAGE_END", messageId },
  ];
  say(session, { type: "busy", busy: true }, ...events.map((chunk) => ({ type: "agui", chunk })));
}

/** The team's sprints before and after the current one, by their ids. */
const bySprint = (bridge: MoonVaneBridge) => {
  const others: Record<string, SprintFound> = { s50: sprint50(now), s52: sprint52(now) };
  const { read } = bridge.sprint;
  bridge.sprint.read = async (id) => (id && others[id]) || read(null);
  return others;
};

/** Long enough to see that Claude or Azure DevOps is at it. */
const soon = () => new Promise((done) => setTimeout(done, 600));

const signedOut = (): Start => {
  const data = team({ work: { state: "signed-out" }, discussions: { state: "signed-out" } });
  const follows = { ...settings, team: null };
  return {
    data: { ...data, settings: follows },
    answers: (bridge) => {
      const tell = tells(bridge.settings);
      bridge.settings.claude.account = async () => ({
        ...{ state: "signed-in", via: "keychain" },
        account: { email: "sam@example.com", organization: null, subscriptionType: "max" },
      });
      bridge.settings.devOps = {
        account: async () => ({ state: "signed-out" }),
        // Any token will do, since nothing here asks Azure DevOps.
        signIn: async ({ kind }) => ({
          ...{ state: "signed-in", via: kind, sync: null, stops: false },
          account: { id: "u-sam", name: "Sam Nord", email: "sam@example.com", organizations: ["contoso"] },
          rights: { workItems: "has", teams: "has", builds: "has", code: "has", identity: "has" },
        }),
        signOut: async () => 0,
        teams: async () => ({ teams, failures: [] }),
      };
      bridge.settings.follow = async (team) => tell({ ...follows, team });
    },
  };
};

/** The GitHub CLI is signed in, and MoonVane doesn't use it yet. */
const gitHubOff = (): Start => ({
  data: team(),
  answers: ({ settings: on }) => {
    on.claude.account = async () => claudeAccount;
    on.devOps.account = async () => devOpsAccount;
    on.devOps.teams = async () => ({ teams, failures: [] });
    let tracked: Record<string, string> = {};
    let used = false;
    let given = settings;
    const { onChange } = on;
    onChange((now) => {
      given = now;
    })();
    const now = (): SettingsSnapshot => ({ ...given, gitHub: used, trackedRepositories: tracked });
    const read = (): GitHubState => {
      const all = gitHubState();
      if (!used || all.state === "off" || !all.read) return { state: "off" };
      const issues = all.read.issues.filter((i) => i.repositoryId in tracked);
      return { ...all, read: { ...all.read, issues } };
    };
    on.onChange = (fn) => {
      fn(now());
      return () => undefined;
    };
    on.gitHub.onChange = (fn) => {
      fn(read());
      return () => undefined;
    };
    const [tellSettings, tellGitHub] = [tells(on), tells(on.gitHub)];
    const tell = () => {
      tellSettings(now());
      tellGitHub(read());
    };
    on.gitHub.repositories = async () => gitHubRepositories();
    on.gitHub.use = async () => {
      used = true;
      tell();
    };
    on.gitHub.track = async ({ id, name }) => {
      tracked = { ...tracked, [id]: name };
      tell();
    };
  },
});

/** Work of a project on Azure DevOps beside issues of a repository on GitHub. */
const twoPlaces = (): Start => ({
  data: team({
    gitHub: gitHubState(),
    settings: { ...settings, gitHub: true, trackedRepositories: { "501": "example-labs/atlas" } },
  }),
});

/** A teammate asks you something on a task of yours. */
const asks = (): Start => {
  const happens: Start["happens"] = {};
  const [like, ...rest] = THREADS;
  if (!like) throw new Error("No discussion to go by");
  const { title } = ITEMS["item-task"];
  const text = "Can this email wait until the new receipt is live?";
  const created = new Date().toISOString();
  const comment = { id: 1, author: { name: "Mikael R." }, text: { format: "markdown" as const, text }, created };
  const asked = {
    ...{ ...like, id: 9108, type: "Task", title, comments: [{ ...comment, edited: false }], with: comment.author },
    comment: { ...comment, text },
  };
  return {
    data: team(),
    answers: (bridge) => {
      const tell = tells(bridge.discussions);
      happens["a comment comes"] = () => tell(discussions([asked, like, ...rest]));
    },
    happens,
  };
};

const unchecked = (): Start => ({
  data: team({ checks: {} }),
  answers: (bridge) => {
    const found = itemData.checks?.[9012];
    if (!found) throw new Error("Nothing was found of the criteria");
    bridge.items.check = async () => {
      await soon();
      return { ...found, at: new Date().toISOString() };
    };
  },
});

const toStart = (): Start => ({
  data: team(from(9108, ITEMS["item-task"].title)),
  happens: {
    "Claude begins": () =>
      begins("8", "I'll read how the retries end first. The email goes out where the third try is declined."),
  },
});

const otherSprints = (): Start => {
  const data = team();
  return { data, answers: (bridge) => void bySprint(bridge) };
};

const toSplit = (): Start => {
  const data = team({ split: SPLIT, teammates: TEAMMATES });
  return {
    data,
    answers: (bridge) => {
      const others = bySprint(bridge);
      bridge.items.split = async () => {
        await soon();
        return SPLIT;
      };
      bridge.items.createTasks = async ({ id }, { tasks }) => {
        const next = others.s52;
        const made = tasks.map((_, i) => id * 10 + i);
        const like = sprint51(now).sprint?.items[0]?.tasks[0];
        if (!next?.sprint || !like) throw new Error("No sprint to make tasks in");
        const rows = tasks.map(({ title }, i) => ({
          ...{ ...like, id: made[i] ?? 0, title, state: "To do", column: "To do", category: "proposed" as const },
          assigned: null,
        }));
        const items = next.sprint.items.map((i) => (i.id === id ? { ...i, tasks: rows, missing: null } : i));
        others.s52 = { ...next, sprint: { ...next.sprint, items } };
        return { state: "sent", made };
      };
    },
  };
};

const allItems = (): Start => {
  const found = foundWork(now);
  const [like] = found.items;
  if (!like) throw new Error("No item to go by");
  const done: FoundItem = {
    ...{ ...like, id: 8977, title: "Refund part of an order from the admin", parent: null },
    ...{ state: "Closed", category: "finished", assigned: { name: "Elif Demir" }, sprint: "shop\\Sprint 50" },
  };
  const data = team({ found });
  return {
    data,
    answers: (bridge) => {
      const { find } = bridge.search;
      bridge.search.find = async (search) => {
        const read = await find(search);
        if (!read || "refused" in read) return read;
        // Words find done ones too, as main has it; the list has them only when it is asked for them.
        const finds = search.words === "" ? search.done : done.title.toLowerCase().includes(search.words.toLowerCase());
        return finds ? { ...read, items: [...read.items, done], total: read.total + 1 } : read;
      };
    },
  };
};

const failed = (): Start => ({
  data: team({
    ...from(9052, ITEMS["item-bug"].title),
    builds: failedBuild(now, [9052]),
    discussions: discussions(THREADS.filter((t) => t.id !== 9052)),
  }),
  happens: {
    "Claude begins": () => begins("8", "The mask is only on the normal path, so I'll put it on the error path too."),
  },
});

const oldItems = (): Start => {
  const data = team();
  return {
    data,
    answers: (bridge) => {
      takes(data, bridge);
      const keeping = { onChange: bridge.work.onKept };
      const tell = tells(keeping);
      bridge.work.onKept = keeping.onChange;
      bridge.work.keep = async ({ organization, id, changed }) => tell({ [`${organization}/${id}`]: changed });
    },
  };
};

const offline = (): Start => {
  const data = team();
  const happens: Start["happens"] = {};
  return {
    data,
    answers: (bridge) => {
      const { tellWork } = takes(data, bridge);
      const tellOutbox = tells(bridge.outbox);
      const { read, comment } = bridge.items;
      let isOffline = false;
      let waiting: Unsent[] = [];
      const wait = (next: Unsent[]) => {
        waiting = next;
        tellOutbox(waiting);
      };
      bridge.items.known = async ({ id }) => {
        const item = data.items?.[id];
        return item ? { at: new Date(now - 4 * 60_000).toISOString(), item } : null;
      };
      bridge.items.read = async (item) => {
        if (isOffline) throw new Error(UNREACHABLE);
        return read(item);
      };
      bridge.items.comment = async (item, reply) => {
        if (!isOffline) return comment(item, reply);
        const { title = "", rev = 0 } = data.items?.[item.id] ?? {};
        wait([...waiting, { ...item, title, rev, key: reply.draft, held: null, approved: { comment: reply } }]);
        return { state: "waits" };
      };
      bridge.outbox.drop = async (key) => wait(waiting.filter((one) => one.key !== key));
      const mine = myWork(now);
      happens["the network goes"] = () => {
        isOffline = true;
        tellWork({ ...mine, error: UNREACHABLE, offline: true });
      };
      happens["the network comes back"] = () => {
        isOffline = false;
        tellWork({ ...mine, at: new Date().toISOString() });
        for (const { approved, organization, id } of waiting)
          if ("comment" in approved) void comment({ organization, id }, approved.comment);
        wait([]);
      };
    },
    happens,
  };
};

/** The last read failed, and a new one brings a task you got since. */
const readBefore = (): Start => {
  const work = myWork(now);
  const at = new Date(now - 25 * 60_000).toISOString();
  const [like] = work.items;
  if (!like) throw new Error("No item to go by");
  const fresh = { ...like, id: 9176, type: "Task", title: "Say in the receipt when a refund arrives" };
  return {
    data: team({
      work: { ...work, at, error: "Azure DevOps answered 503 Service Unavailable for /shop" },
      items: { ...pages(), ...readsOf([fresh]) },
    }),
    answers: (bridge) => {
      const tell = tells(bridge.work);
      bridge.work.readNow = async () => tell({ ...work, at: new Date().toISOString(), items: [fresh, ...work.items] });
    },
  };
};

const pipelines = (): Start => ({
  data: team({
    pipelines: {
      ...{ runs: pipelineRuns(now), jobs: { 3127: FAILED_JOBS }, log: FAILED_LOG },
      why: {
        title: "the price has a point",
        why: "The price formatter now writes a point, and the test in receipt.test.ts wants a comma. It changed in 7c1e09b.",
      },
    },
  }),
});

export const starts: Record<string, () => Start> = {
  "signed out": signedOut,
  "GitHub not used yet": gitHubOff,
  "a team's work": () => {
    const data = team();
    return { data, answers: (bridge) => void takes(data, bridge) };
  },
  "a comment on its way": asks,
  "a long description": () => ({
    data: team({ items: { ...pages(), 9012: { ...ITEMS.item, description: LONG_DESCRIPTION } } }),
  }),
  "criteria nobody checked": unchecked,
  "a task to start": toStart,
  "other sprints": otherSprints,
  "a sprint to come": toSplit,
  "all items": allItems,
  "a pipeline that failed": pipelines,
  "two places": twoPlaces,
  "a failed build": failed,
  "old items": oldItems,
  "a network that goes": offline,
  "a read that failed": readBefore,
};
