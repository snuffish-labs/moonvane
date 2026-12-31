// What the demonstrations of the group Starting a session start from.

import type { SessionInfo } from "../../../main/sessions/sessions.js";
import type { MoonVaneBridge, PastSession } from "../../../shared/ipc.js";
import { nextOf, type Schedules } from "../../../shared/schedule.js";
import { FOLDER, hello, started, start as three } from "../demo-data.js";
import { failedBuild } from "../devops-data.js";
import { ITEMS, work } from "../item-data.js";
import { type Chunk, calls, came, playedSession, writes } from "../played-session.js";
import { blank, home, shopWeb, trust } from "../session-data.js";
import { projects } from "../settings-data.js";
import { list, type Start, say } from "../start.js";
import { shopTemplates } from "../templates-data.js";

const now = Date.now();
const MIN = 60_000;
const WORKTREE =
  "/Users/me/Library/Application Support/MoonVane/worktrees/shop-web-1a2b3c4d/round-the-order-total-once";

/** Files git ignores in shop-web, where Refund emails is at work. */
const offer = {
  ...{ always: false, beside: ["1"], brings: { names: [], more: 0 } },
  misses: { names: [".env", "node_modules"], more: 0 },
};
const inWorktree: SessionInfo = {
  ...{ ...started, title: "Round the order total once", cwd: WORKTREE },
  worktreeOf: { checkout: FOLDER, folder: FOLDER },
  branch: { name: "round-the-order-total-once", pushed: false },
};

/** A conversation as it was left: what was asked, and Claude's last answer. */
const left = (cwd: string, asked: string, answer: string) => {
  const was = hello(cwd, asked, 52_000, false);
  return [
    {
      ...was,
      messages: [...was.messages, { id: "m1", role: "assistant", parts: [{ type: "text", content: answer }] }],
    },
  ];
};

/** Goes on with a past session, as main does: it is one of the sessions again, `info` when it is the one named so. */
const reopens = (info: SessionInfo) => (bridge: MoonVaneBridge) => {
  startsThere(bridge);
  bridge.history.reopen = async (id) => {
    const was = home.past.find((s) => s.sessionId === id);
    const opened = was ? { ...info, id: "6", title: was.title, cwd: was.cwd } : info;
    list([...three.sessions, opened]);
    return opened.id;
  };
};
/** A new session runs in the folder that was picked, or in a worktree of it. */
function startsThere(bridge: MoonVaneBridge): void {
  bridge.start = async (cwd, _mode, _model, _item, _coordinate, worktree) => {
    const own = cwd === FOLDER ? started : { ...started, title: cwd.split("/").at(-1) ?? cwd, cwd };
    const info = worktree === undefined ? own : inWorktree;
    list([...three.sessions, info]);
    return info.id;
  };
}

const fromTerminal: PastSession = {
  ...{ sessionId: "5e1f7a3c-2b4d-4c6e-9f80-1a2b3c4d5e6f", title: "Speed up the product search", cwd: FOLDER },
  ...{ lastModified: now - 40 * MIN, gitBranch: "main", screens: 0, decisions: 0, repository: FOLDER, place: null },
};

/** A folder with nothing in it to go on with, for all but shop-web. */
const otherFolders = (bridge: MoonVaneBridge) => {
  startsThere(bridge);
  bridge.folderAt = async (cwd) =>
    cwd === FOLDER ? shopWeb : { branch: "main", uncommitted: 0, files: [], earlier: 0, last: null };
};

/** What you schedule is on the list, though nothing starts it here. */
function schedules(bridge: MoonVaneBridge): void {
  let tell: (schedules: Schedules) => void = () => undefined;
  bridge.schedules.on = (fn) => {
    tell = fn;
    return () => undefined;
  };
  bridge.schedules.add = async (ask) => {
    const next = nextOf(ask.when, Date.now());
    tell({ list: [{ ...ask, id: "scheduled", mode: ask.mode ?? "default", next }] });
    return null;
  };
}

/** Claude gets the first message of the session that started, and begins. */
const works = (...chunks: Chunk[]) => ({
  "Claude gets to work": () => playedSession(started.id).answers(chunks),
});

export const starts: Record<string, () => Start> = {
  "home, with a clock": () => ({
    data: home,
    answers: (bridge) => {
      otherFolders(bridge);
      schedules(bridge);
    },
  }),
  "home, with templates": () => ({ data: { ...home, templates: shopTemplates() } }),
  home: () => ({
    data: home,
    answers: otherFolders,
    happens: works(
      ...calls("t1", "Read", { file_path: `${FOLDER}/src/settings/Settings.tsx` }),
      came("t1"),
      ...calls("t2", "Grep", { pattern: "theme", path: `${FOLDER}/src` }),
      came("t2"),
      ...writes("m1", "The theme is read in one place, so the switch can sit beside it in Appearance."),
      ...calls("t3", "Read", { file_path: `${FOLDER}/src/settings/Appearance.tsx` }),
    ),
  }),
  "a session from a terminal": () => ({
    data: {
      ...home,
      past: [fromTerminal, ...home.past],
      preview: {
        first: "Search takes two seconds on the product list. Find out why.",
        recent: [],
      },
      said: {
        ...home.said,
        "6": left(FOLDER, "Is the readme still right?", "Yes. Every command in it runs."),
        "5": left(
          FOLDER,
          "Search takes two seconds on the product list. Find out why.",
          "Every key you press reads all products again. An index on the name brings it down to 40 ms.",
        ),
      },
    },
    answers: reopens({ ...started, id: "5", title: "Speed up the product search" }),
  }),
  "a folder in git": () => ({
    data: {
      ...home,
      folder: { ...shopWeb, worktree: offer },
      starts: inWorktree,
      said: { ...home.said, [started.id]: [blank(WORKTREE)] },
    },
    answers: startsThere,
    happens: works(
      ...calls("t1", "Grep", { pattern: "round(", path: `${WORKTREE}/src/cart` }),
      came("t1"),
      ...calls("t2", "Read", { file_path: `${WORKTREE}/src/cart/total.ts` }),
    ),
  }),
  "two projects": () => {
    let own = projects.map((p, i) => ({ ...p, path: ["/Users/me/Projects/docs-site", FOLDER][i] ?? p.path }));
    own = own.map((p) => ({ ...p, name: p.path.split("/").at(-1) ?? p.name, lastUsed: now - 9 * MIN }));
    const always = () => own.some((p) => p.path === FOLDER && p.newWorktree);
    const folder = async () => ({ ...shopWeb, worktree: { ...offer, always: always() } });
    return {
      data: home,
      answers: (bridge) => {
        startsThere(bridge);
        bridge.folderAt = folder;
        bridge.settings.projects = async () => own;
        bridge.settings.setProject = async (path, _, value) => {
          own = own.map((p) => (p.path === path ? { ...p, newWorktree: value === "on" } : p));
          return own;
        };
      },
    };
  },
  "a work item": () => {
    const { organization, project, id, title } = ITEMS.item;
    const its = { ...started, title: "Retry declined card payments", item: { organization, project, id, title } };
    return {
      data: { ...home, work, items: { [id]: { ...ITEMS.item, related: { parent: null, children: [] } } }, starts: its },
    };
  },
  "a failed build": () => ({
    data: { ...home, builds: failedBuild(now), starts: { ...started, title: "Mask card numbers in the log" } },
    happens: works(
      ...calls("t1", "Read", { file_path: `${FOLDER}/src/refundWebhook.ts` }),
      came("t1"),
      ...writes("m1", "The error path logs the whole answer, so I'll mask it there too."),
    ),
  }),
  "an earlier session": () => ({
    data: {
      ...home,
      said: {
        ...home.said,
        "6": left(FOLDER, "Is the readme still right?", "Yes. Every command in it runs."),
        "5": left(
          FOLDER,
          "Why is the cart total one öre off?",
          "The order total is now rounded once.\n\nThe receipt lines always add up to it.",
        ),
      },
    },
    answers: reopens({ ...started, id: "5", title: "Cart total rounding" }),
  }),

  "a folder is dropped": () => {
    const drag = (type: string) => {
      const files = new DataTransfer();
      files.items.add(new File([], "docs-site"));
      const over = document.querySelector(".kd-folder-drop > *");
      over?.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: files }));
    };
    return {
      data: home,
      answers: (bridge) => {
        otherFolders(bridge);
        bridge.pathOf = () => "/Users/me/Projects/docs-site";
      },
      happens: { "A folder is dragged over the window": () => drag("dragenter"), "It is dropped": () => drag("drop") },
    };
  },
  "a folder with settings": () => ({
    data: {
      ...home,
      waiting: [],
      said: { ...home.said, "1": [{ ...blank(FOLDER), auth: "starting", cards: [trust] }] },
    },
    happens: {
      "The session starts": () =>
        say(
          "1",
          { type: "card-closed", id: trust.id },
          { type: "project-settings", loaded: true },
          { type: "auth", auth: "subscription" },
        ),
    },
  }),
};
