// The board's picked task beside its columns (board sprint-board): what it says, what starts and moves it, and what the
// item it is part of has to make true.

import type { NearItem, SprintWork, RichText as Text, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import type { ReactNode } from "react";
import { Button } from "../../../ui/components/Button.js";
import { listOf, RichText } from "../item/RichText.js";
import { CriterionRing, SETTLE_MS, useItem } from "../item/WorkItemPage.js";
import { StateRing } from "../StateRing.js";
import { ItemMark, StartButton } from "../with-claude.js";
import type { Sending } from "./Board.js";
import { Blocked, Person } from "./TaskCard.js";
import "./task-panel.css";

type Opens = Pick<SprintWork, "id" | "title">;

function Parent({ parent, onOpen }: { parent: NearItem & { criteria: Text | null }; onOpen: (item: Opens) => void }) {
  const { id, title, criteria } = parent;
  const wanted = criteria && (listOf(criteria) ?? [criteria]);
  return (
    <section>
      <h3 className="kd-item-caps">From #{id}</h3>
      <button type="button" className="kd-item-link" onClick={() => onOpen({ id, title })}>
        {title}
      </button>
      {wanted && (
        <ul aria-label="What it has to make true">
          {wanted.map((text, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two criteria may say the same, and they don't move.
            <li key={i}>
              <CriterionRing state="notStarted" />
              <RichText text={text} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** What the task's read adds to what the sprint says of it. */
function Said({ item, onOpen }: { item: WorkItemDetails; onOpen: (item: Opens) => void }) {
  const { description, related } = item;
  return (
    <>
      {description ? <RichText text={description} /> : <p className="kd-item-note">No description.</p>}
      {"error" in related ? (
        <p className="kd-item-error">Couldn't read what it belongs to: {related.error}</p>
      ) : (
        related.parent && <Parent parent={related.parent} onOpen={onOpen} />
      )}
    </>
  );
}

/** The keys stay the board's. */
export function TaskPanel(props: {
  organization: string;
  task: SprintWork;
  items: Sending["items"];
  /** When the sprint was read, so the task is as new as its card. */
  readAt: string;
  /** What moves it. */
  move: ReactNode;
  onOpen: (item: Opens) => void;
  /** A click anywhere in it gives the focus back to the board. */
  onRest: () => void;
}) {
  const { organization, task, items, readAt, move, onOpen, onRest } = props;
  const key = { organization, id: task.id };
  const { item, error } = useItem(key, items, SETTLE_MS, readAt);
  return (
    <aside
      className="kd-board-panel"
      aria-label={`#${task.id}`}
      tabIndex={-1}
      // Once the press is over, wherever it ends: focus that moves as it starts would undo the marking of text.
      onMouseDown={() => window.addEventListener("mouseup", onRest, { once: true })}
    >
      <header>
        <ItemMark item={key}>
          <StateRing category={task.category} size={14} />
        </ItemMark>
        <span className="kd-list-number">#{task.id}</span>
        <Button variant="quiet" kbd="↵" onClick={() => onOpen(task)}>
          Open
        </Button>
      </header>
      <h2>{task.title}</h2>
      <p className="kd-board-who">
        {task.assigned ? (
          <>
            <Person person={task.assigned} />
            <span aria-hidden="true">{task.assigned.me ? "You" : task.assigned.name}</span>
          </>
        ) : (
          "Nobody has it"
        )}
        {task.blocked && <Blocked />}
      </p>
      <div className="kd-board-does">
        <StartButton item={key} />
        {move}
      </div>
      {error && <p className="kd-item-error">Couldn't read what it says: {error}</p>}
      {item ? <Said item={item} onOpen={onOpen} /> : !error && <p className="kd-item-note">Reading what it says…</p>}
    </aside>
  );
}
