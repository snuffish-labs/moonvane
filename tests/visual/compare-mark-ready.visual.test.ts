import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { Page } from "playwright-core";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { orderDiffs, pullList } from "../../src/renderer/example/pull-list-data.js";
import { builtWindow, writesBesideBoards } from "./compare-boards.js";
import { HOUR, inboxOf, now, past } from "./compare-data.js";

/** Marking your own draft ready for review, beside its boards, part of `npm run compare`. */
builtWindow(4453);

const NAME = "Saved cards: remove a card";
const pulls = pullList(now);
const built = pulls.find((p) => p.id === 1477)?.checks ?? { error: "no such pull request" };
const asked = (id: string, name: string) => ({ id, name, vote: 0 as const, required: false });
const drafted = (p: InboxPull): InboxPull =>
  p.title === NAME ? { ...p, checks: built, reviewers: [asked("anna", "Anna L."), asked("jonas", "Jonas B.")] } : p;
const inbox = pulls.map(drafted);
const draft = inbox.find((p) => p.title === NAME);

const data: BridgeData = {
  ...{ past, waiting: [], diffs: [], pullDiffs: orderDiffs, inbox: inboxOf(inbox) },
  sessions: [
    {
      ...{ id: "1", title: "Remove a saved card", cwd: "/Users/me/work/shop-web", state: "running" },
      ...{ startedAt: now - HOUR, workBranch: "feature/remove-card", workLeft: { files: 0, commits: 0 } },
    },
  ],
  ...(draft && {
    sessionPull: {
      open: {
        key: { organization: draft.organization, repositoryId: draft.repositoryId, id: draft.id },
        draft: true,
      },
    },
  }),
};

const pickDraft = async (p: Page) => {
  await p.getByRole("button", { name: "2 drafts of yours" }).click();
  await p.getByRole("button", { name: NAME }).click();
  await p.mouse.move(5, 5);
};

writesBesideBoards([
  { board: "PL-draft", keys: ["Meta+Shift+p"], open: pickDraft, data },
  {
    board: "PL-mark-ready",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await pickDraft(p);
      await p.keyboard.press("m");
      await p.getByRole("dialog", { name: "Mark !1485 ready for review?" }).waitFor();
      await p.getByText("Everything in the branch is pushed").waitFor();
    },
    data,
  },
]);
