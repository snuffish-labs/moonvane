// Dropping a task in another column of the sprint's board (plan BD2, decision 2245): where one can go by the team's
// process, and what became of it. A drop is sent at once, and Undo sends it back.

import type { AskedField, Drop, Dropped, Sprint, SprintItem, SprintWork, Waits } from "@moonvane/azure-devops/protocol";
import { useEffect, useRef, useState } from "react";
import type { SprintBridge } from "../../../shared/ipc.js";
import { errorText } from "../../error-text.js";
import { useGone } from "../../use-gone.js";
import type { Sending, useMoves } from "../moves.js";

/** `name` is the column's; `column` is it too where the state alone doesn't bring a task there. */
export type Way = Pick<Drop, "to" | "column"> & { name: string };

/** Where a task goes when it is dropped in the column `name`, or why it can't. */
export function wayTo({ columns, next }: Sprint, task: SprintWork, name: string): Way | { why: string } {
  const stateIn = (c: Sprint["columns"][number] | undefined) => c?.takes?.[task.type];
  const to = stateIn(columns.find((c) => c.name === name));
  if (to === undefined) return { why: `Takes no ${task.type}` };
  if (to !== task.state && !next?.[task.type]?.[task.state]?.includes(to)) return { why: `Not from ${task.state}` };
  const alone = to !== task.state && columns.filter((c) => stateIn(c) === to).length === 1;
  return { name, to, column: alone ? null : name };
}

/** Where a task stands until the sprint is read again. `sent`: Azure DevOps has it there. */
type Placed = { column: string; state: string; sent: boolean };

/** The items with each task where it was dropped. */
export function withPlaced(items: SprintItem[], placed: Readonly<Record<number, Placed>>): SprintItem[] {
  const at = <T extends SprintWork>(work: T): T => {
    const to = placed[work.id];
    return to ? { ...work, column: to.column, state: to.state } : work;
  };
  return items.map((i) => ({ ...at(i), tasks: i.tasks.map(at) }));
}

/** What the notice at the foot of the board says. `undo` is absent when there is nothing to take back. */
export type Said = { text: string; undo?: () => void };
/** Why a card is back where it was. `asks`: the fields that its new state wants, which the sheet can fill in. */
export type NotMoved = { task: SprintWork; way: Way; why: string; asks: AskedField[] };

/** Where a read of the sprint has a task. */
function standsAt({ items }: Sprint, id: number): string {
  const task = items.flatMap((i): SprintWork[] => [i, ...i.tasks]).find((t) => t.id === id);
  return JSON.stringify([task?.column, task?.state]);
}

/** Only the state waits, so a column that isn't given by it is left for you. */
const waitsText = (id: number, { name, to, column }: Way) =>
  `#${id} waits to go to ${to} with your other changes${column === null ? "" : `. Drop it in ${name} after that`}`;

/** Why a task isn't in its new column, when Azure DevOps answered something else than that it is. */
function whyNot(answer: Exclude<Dropped, { state: "sent" }>, { from, way }: { from: string; way: Way }): string {
  switch (answer.state) {
    case "changed":
      return answer.now === from
        ? "Not moved. Someone changed it just now."
        : `Not moved. Someone moved it to ${answer.now}.`;
    case "refused":
      if (answer.mayNot)
        return `Not moved. This sign-in may not change ${answer.mayNot === "any" ? "work items here" : "this item"}.`;
      return `Not moved. ${answer.error}`;
    case "misplaced":
      return `It is ${way.to}, but not in ${way.name}. ${answer.error}`;
    case "arrived":
      return "Not moved. An earlier try had arrived after all.";
    case "unsure":
      return `No answer came, so it may have moved to ${way.name}. ${answer.error}`;
  }
}

/**
 * Drops on the board, one state for all of its columns. `drop` sends one at once, or asks on the sheet first when the
 * process has no way back from there, since Undo couldn't take it back. `ask` opens that sheet.
 */
export function useDrops(props: {
  organization: string;
  sprint: Sprint;
  send: SprintBridge["drop"];
  sending: Sending;
  /** A card is back where it was, and says why. */
  onBack: (task: SprintWork) => void;
  ask: ReturnType<typeof useMoves>["ask"];
}) {
  const { organization, sprint, send, sending, onBack, ask } = props;
  const [placed, setPlaced] = useState<Readonly<Record<number, Placed>>>({});
  const [said, setSaid] = useState<Said | null>(null);
  const [notMoved, setNotMoved] = useState<(NotMoved & { at?: string }) | null>(null);
  const gone = useGone();
  // What was read since says where they are.
  const read = useRef(sprint);
  useEffect(() => {
    if (read.current === sprint) return;
    read.current = sprint;
    setPlaced((was) => Object.fromEntries(Object.entries(was).filter(([, { sent }]) => !sent)));
    // The first read after the drop shows where it ended; why it isn't elsewhere is old once it has moved from there.
    setNotMoved((was) => {
      if (!was) return null;
      const at = standsAt(sprint, was.task.id);
      return was.at === undefined || was.at === at ? { ...was, at } : null;
    });
  }, [sprint]);

  const put = (id: number, at: Placed | null) =>
    setPlaced(({ [id]: _, ...others }) => (at ? { ...others, [id]: at } : others));

  /** `before`: where an earlier drop put it, which it goes back to. `back`: where Undo takes it. */
  const goes = (task: SprintWork, way: Way, to: { before: Placed | null; back: Way | null; undoes?: true }) => {
    const { before, back, undoes } = to;
    const at = { column: way.name, state: way.to };
    const undoTo = (to: Way) => ({
      undo: () => goes({ ...task, ...at }, to, { before: { ...at, sent: true }, back: null, undoes: true }),
    });
    const failed = (why: string, asks: AskedField[] = []) => {
      put(task.id, before);
      if (gone.current) sending.onLate(`#${task.id}: ${why}`);
      else {
        setNotMoved({ task, way, why, asks });
        onBack(task);
      }
    };
    const answered = (answer: Dropped | Waits) => {
      if (answer.state === "waits") {
        put(task.id, before);
        setSaid({ text: waitsText(task.id, way) });
        return;
      }
      sending.onSent();
      if (answer.state !== "sent")
        return failed(whyNot(answer, { from: task.state, way }), answer.state === "refused" ? answer.asks : []);
      put(task.id, { ...at, sent: true });
      setSaid({ text: `#${task.id} is ${undoes ? "back" : "now"} in ${way.name}`, ...(back && undoTo(back)) });
    };
    setSaid(null);
    setNotMoved(null);
    put(task.id, { ...at, sent: false });
    const drop = { sprint: sprint.id, from: task.state, to: way.to, column: way.column };
    send({ organization, id: task.id }, drop).then(answered, (err: unknown) => {
      sending.onSent();
      failed(`Not moved. ${errorText(err)}`);
    });
  };

  const onSheet = (task: SprintWork, way: Way, asks: AskedField[]) => {
    const { name, to, column } = way;
    // The sheet moves it to the state, which leaves the column.
    const toColumn = () =>
      goes({ ...task, state: to }, { ...way, column: name }, { before: placed[task.id] ?? null, back: null });
    const finishes = sprint.columns.some((c) => c.name === name && c.done);
    sending.items.read({ organization, id: task.id }).then(
      (item) => {
        if (item.state === to) return toColumn();
        const move = { what: "state", from: item.state, to, name: to, finishes, asks } as const;
        ask({ item, to: move, ...(column !== null && { onMoved: toColumn }) });
      },
      (err: unknown) => sending.onLate(`Couldn't read #${task.id}: ${errorText(err)}`),
    );
  };

  return {
    placed,
    said,
    notMoved,
    drop: (task: SprintWork, way: Way) => {
      const back = wayTo(sprint, { ...task, state: way.to }, task.column ?? "");
      const before = placed[task.id] ?? null;
      if (!("why" in back)) goes(task, way, { before, back });
      else if (way.to === task.state) goes(task, way, { before, back: null });
      else onSheet(task, way, []);
    },
    /** Opens the sheet with the fields that a refused drop wants. */
    fill: ({ task, way, asks }: NotMoved) => {
      setNotMoved(null);
      onSheet(task, way, asks);
    },
    /** The notice has been there long enough. */
    onSeen: () => setSaid(null),
  };
}
