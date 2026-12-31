// A task on the sprint's board: its title and number, the item it belongs to, and who has it.

import type { SprintWork } from "@moonvane/azure-devops/protocol";
import { type ComponentProps, type HTMLAttributes, type MouseEvent, type ReactNode, useRef } from "react";
import { ContextMenu } from "../../../ui/components/Menu.js";
import { clicks } from "../../list/clicks.js";
import { Avatar } from "../../parts/Avatar.js";
import { ItemMark, useStartKey } from "../with-claude.js";

export function Person({ person }: { person: NonNullable<SprintWork["assigned"]> }) {
  return (
    <span className="kd-sprint-person" data-me={person.me || undefined} title={person.name}>
      <Avatar name={person.name} avatar={person.avatar} />
      <span className="kd-sr-only">{person.name}</span>
    </span>
  );
}

export const Blocked = () => <span className="kd-sprint-blocked">✗ Blocked</span>;

/**
 * A task on the board, whose tasks J and K go through. `of` is the title of the item it belongs to, and `still` the days
 * it has stood still. Its column says its state.
 */
export function TaskCard(props: {
  organization: string;
  task: SprintWork;
  of: string | null;
  still: number | null;
  onOpen: () => void;
  /** What one click does where the task can show beside the board; a double-click and ↵ open. */
  onPick: (() => void) | undefined;
  picked: boolean;
  onFocus: () => void;
  /** What makes it one that can be dragged. */
  drag: Pick<HTMLAttributes<HTMLElement>, "draggable" | "onDragStart" | "onDragEnd"> | undefined;
  menu: Pick<ComponentProps<typeof ContextMenu>, "top" | "groups">;
  /** It is dragged now, and this is where it came from. */
  away: boolean;
  /** Why it is back where it was. */
  children: ReactNode;
}) {
  const { organization, task, of, still, onOpen, onPick, picked, onFocus, drag, menu, away, children } = props;
  const key = { organization, id: task.id };
  const startKey = useStartKey();
  const name = useRef<HTMLButtonElement>(null);
  const pressed = clicks(onOpen, onPick);
  const onFoot = (e: MouseEvent) => {
    // A click here doesn't focus the title as one on it does, and the board's keys act where the focus is.
    if (onPick) name.current?.focus();
    pressed.onClick(e);
  };
  return (
    <ContextMenu
      render={<li />}
      className="kd-sprint-task"
      data-picked={picked || undefined}
      data-away={away || undefined}
      {...drag}
      {...menu}
    >
      <button
        ref={name}
        type="button"
        className="kd-list-title"
        tabIndex={picked ? 0 : -1}
        aria-current={picked || undefined}
        data-view-focus={picked || undefined}
        onFocus={onFocus}
        {...pressed}
        onKeyDown={startKey(key)}
      >
        {task.title}
      </button>
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the title is the control, by key too; who has it stands over its cover for the tooltip, and hands its click on. */}
      <span className="kd-sprint-task-foot" onClick={onFoot} onDoubleClick={pressed.onDoubleClick}>
        <span className="kd-list-number">#{task.id}</span>
        {of !== null && (
          <span className="kd-sprint-task-of" title={of}>
            {of}
          </span>
        )}
        <ItemMark item={key}>{null}</ItemMark>
        {still !== null && <span className="kd-sprint-still">still {still}d</span>}
        {task.blocked && <Blocked />}
        {task.assigned && <Person person={task.assigned} />}
      </span>
      {children}
    </ContextMenu>
  );
}
