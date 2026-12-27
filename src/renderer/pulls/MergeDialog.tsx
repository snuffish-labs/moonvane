// Merging your own pull request in Azure DevOps (plan PL12, decision 0061; board *Merge asks first*): what stands behind it, what will
// happen, and the only button that sends it to Azure DevOps.

import type { MergeAsk, WorkItem } from "@moonvane/azure-devops/protocol";
import { useState } from "react";
import { Choice, type Frame, listed, type Merged, MergeFrame } from "./MergeFrame.js";

/** Azure DevOps can also rebase and fast-forward, which MoonVane doesn't offer (decision 0061). */
const WAYS = [
  { value: "squash", label: "Squash and merge" },
  { value: "merge", label: "Merge with a merge commit" },
] as const;

type SelectiveItem = { id: number; label: string; defaultOn: boolean };

function selectiveItemsOf(workItems: readonly WorkItem[]): SelectiveItem[] {
  const fromTasks = workItems.flatMap((w) =>
    (w.openTasks ?? []).map((t) => ({
      id: t.id,
      label: `Close Task #${t.id}${t.title ? ` ${t.title}` : ""}`,
      defaultOn: true,
    })),
  );
  const fromParents = workItems.map((w) => {
    const open = w.openTasks?.length ?? 0;
    const kind = w.type ?? "item";
    return {
      id: w.id,
      label:
        open > 0
          ? `Close ${kind} #${w.id} · ${open} open ${open === 1 ? "task" : "tasks"}`
          : `Close ${kind} #${w.id}${w.title ? ` ${w.title}` : ""}`,
      defaultOn: open === 0 && kind === "Task",
    };
  });
  return [...fromTasks, ...fromParents].filter((item, i, all) => all.findIndex((other) => other.id === item.id) === i);
}

function closeLabelOf(workItems: readonly WorkItem[]): string {
  const tasks = workItems.map((w) => `#${w.id}`);
  const firstType = workItems[0]?.type;
  const singleKind = firstType && workItems.every((w) => w.type === firstType) ? firstType : null;
  if (singleKind && singleKind !== "Task") return `Also close ${singleKind} ${listed(tasks)}`;
  return `Also close ${tasks.length === 1 ? "task" : "tasks"} ${listed(tasks)}`;
}

export function MergeDialog(props: Frame & { merge: (ask: MergeAsk) => Promise<Merged> }) {
  const { merge, ...frame } = props;
  const [pull] = useState(props.pull);
  const [way, setWay] = useState<(typeof WAYS)[number]["value"]>("squash");
  const squash = way === "squash";
  const [deleteBranch, setDeleteBranch] = useState(true);
  const workItems = "error" in pull.about ? [] : pull.about.workItems;
  const hasOpenTasks = workItems.some((w) => (w.openTasks?.length ?? 0) > 0);
  const selectiveItems = hasOpenTasks ? selectiveItemsOf(workItems) : [];
  const [closeTasks, setCloseTasks] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>(() =>
    selectiveItems.filter((item) => item.defaultOn).map((item) => item.id),
  );
  const toggleId = (id: number, on: boolean) =>
    setSelectedIds((was) => (on ? [...new Set([...was, id])] : was.filter((x) => x !== id)));
  const ask: MergeAsk = hasOpenTasks
    ? { head: pull.head, squash, deleteBranch, closeTasks: false, closeIds: selectedIds }
    : { head: pull.head, squash, deleteBranch, closeTasks };
  return (
    <MergeFrame
      {...frame}
      title={`Merge !${pull.id} into ${pull.target}?`}
      action={{ name: "Ways to merge", all: WAYS, way, onWay: setWay }}
      busyAction="Merging…"
      changes={`This changes ${pull.target} in Azure DevOps, and everyone sees it.`}
      stillMerging={`Azure DevOps has taken the merge and is still merging. !${pull.id} leaves the list when it is done.`}
      send={() => merge(ask)}
    >
      {(busy) => (
        <div className="kd-merge-lines">
          <Choice on={deleteBranch} set={setDeleteBranch} busy={busy}>
            Delete the branch {pull.source}
          </Choice>
          {hasOpenTasks
            ? selectiveItems.map((item) => (
                <Choice
                  key={item.id}
                  on={selectedIds.includes(item.id)}
                  set={(on) => toggleId(item.id, on)}
                  busy={busy}
                >
                  {item.label}
                </Choice>
              ))
            : workItems.length > 0 && (
                <Choice on={closeTasks} set={setCloseTasks} busy={busy}>
                  {closeLabelOf(workItems)}
                </Choice>
              )}
        </div>
      )}
    </MergeFrame>
  );
}
