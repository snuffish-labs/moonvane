// Moving an item to another state or sprint (plan DO12, decision 0059): the menu, and the sheet that shows all that is sent. Only
// the sheet's Send sends it.

import {
  type AskedField,
  type Move,
  type Moved,
  mentionsIn,
  type SprintChoice,
  type StateChoice,
  type WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { StatusRing } from "../../../ui/components/StatusRing.js";
import { isMac, modKey } from "../../keys.js";
import { errorText } from "../../window/actions.js";
import { sprintOf } from "../groups.js";
import { Named, peopleOf, sendKey } from "./Reply.js";
import "./move.css";

/** Where an item can go, or why nothing can be picked. */
type Choices =
  | { item: WorkItemDetails; states: StateChoice[]; sprints: SprintChoice[] | { error: string } | null }
  | { error: string };

/** A move to ask about: from and to as Azure DevOps has them, and by the names people read. */
type Target = Pick<Move, "what" | "from" | "to"> & {
  name: string;
  /** Whether its tasks should be done by then. */
  finishes: boolean;
};
type Asking = { item: WorkItemDetails; to: Target };

/** What people call a state, or a sprint by its path. */
const calledOf = (what: Move["what"], value: string) =>
  what === "state" ? value : (sprintOf({ sprint: value }) ?? "no sprint");

const SPRINT_KEYS: Record<SprintChoice["kind"], string> = { sprint: "N", backlog: "B" };

/** The button that M opens to where an item can go (boards item-move, sprint-board-move). */
export function MoveMenu(props: {
  /** What the button says. */
  children: ReactNode;
  items: Pick<ItemsBridge, "states" | "sprints">;
  button: RefObject<HTMLButtonElement | null>;
  disabled?: boolean;
  /** The item as it is now, asked for each time the menu opens. */
  load: () => Promise<WorkItemDetails>;
  /** Another state or sprint than its own was picked: `useMoveSheet` asks before it is sent. */
  onPick: (asking: Asking) => void;
  /** The menu is gone with nothing picked. */
  onClosed: () => void;
}) {
  const { children, items, button, disabled, load, onPick, onClosed } = props;
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Choices | null>(null);
  // Only what the menu that is open now asked for counts.
  const turn = useRef(0);
  const read = async (show: (found: Choices) => void) => {
    const item = await load();
    if (item.readOnly === "any")
      return show({ error: "Your sign-in lacks Work Items (Read & write), so moves are off." });
    const reading = items
      .sprints(item)
      .catch((err: unknown) => ({ error: `Couldn't read the sprints. ${errorText(err)}` }));
    const states = await items.states(item);
    show({ item, states, sprints: null });
    show({ item, states, sprints: await reading });
  };
  const openIt = () => {
    turn.current += 1;
    const mine = turn.current;
    setOpen(true);
    setChoices(null);
    const show = (found: Choices) => mine === turn.current && setChoices(found);
    read(show).catch((err: unknown) => show({ error: `Couldn't read where it can go. ${errorText(err)}` }));
  };
  const picked = useRef(false);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open && !picked.current) onClosed();
    wasOpen.current = open;
    picked.current = false;
  }, [open, onClosed]);
  // It opens before there is an item in it to take the focus.
  const menu = useRef<HTMLDivElement>(null);
  const ready = choices !== null;
  useEffect(() => {
    if (open && ready) menu.current?.focus();
  }, [open, ready]);
  const found = choices && "states" in choices ? choices : null;
  const listed = found?.states ?? [];
  const sprints = Array.isArray(found?.sprints) ? found.sprints : [];
  const pick = (to: Omit<Target, "from">) => {
    setOpen(false);
    const from = found?.item[to.what];
    if (!found || from === undefined || to.to === from) return;
    picked.current = true;
    onPick({ item: found.item, to: { ...to, from } });
  };
  const toState = ({ name, category }: StateChoice) =>
    pick({ what: "state", to: name, name, finishes: category === "resolved" || category === "finished" });
  const toSprint = ({ name, path }: SprintChoice) => pick({ what: "sprint", to: path, name, finishes: false });
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const state = /^[1-9]$/.test(e.key) ? listed[Number(e.key) - 1] : undefined;
    const sprint = sprints.find((s) => SPRINT_KEYS[s.kind].toLowerCase() === e.key);
    if (!state && !sprint) return;
    e.preventDefault();
    e.stopPropagation();
    if (state) toState(state);
    else if (sprint) toSprint(sprint);
  };
  return (
    <Menu open={open} onOpenChange={(next) => (next ? openIt() : setOpen(false))}>
      <MenuTrigger ref={button} className="kd-button" data-variant="secondary" disabled={disabled ?? false}>
        {children}
        <Kbd keys="M" />
      </MenuTrigger>
      <MenuContent
        className="kd-ctx"
        aria-label="Move to"
        align="end"
        sideOffset={4}
        finalFocus="none"
        ref={menu}
        onKeyDown={onKeyDown}
      >
        <div className="kd-ctx-title" aria-hidden="true">
          Move to
        </div>
        {listed.map((to, i) => (
          <MenuItem
            key={to.name}
            className="kd-ctx-item"
            value={to.name}
            label={to.name}
            aria-current={to.name === found?.item.state || undefined}
            onSelect={() => toState(to)}
          >
            <span className="kd-move-to">
              {to.name}
              {to.name === found?.item.state ? <span aria-hidden="true">✓</span> : "…"}
            </span>
            {i < 9 && <Kbd keys={String(i + 1)} />}
          </MenuItem>
        ))}
        {sprints.length > 0 && <MenuSeparator className="kd-ctx-rule" />}
        {sprints.map((to) => (
          <MenuItem key={to.kind} className="kd-ctx-item" value={to.path} label={to.name} onSelect={() => toSprint(to)}>
            {to.name}…
            <Kbd keys={SPRINT_KEYS[to.kind]} />
          </MenuItem>
        ))}
        {found?.sprints === null && (
          <p className="kd-move-note" role="status">
            Reading the sprints…
          </p>
        )}
        {found?.sprints && "error" in found.sprints && (
          <p className="kd-move-note" role="alert">
            {found.sprints.error}
          </p>
        )}
        {!found && (
          <p className="kd-move-note" role={choices ? "alert" : "status"}>
            {choices && "error" in choices ? choices.error : "Reading where it can go…"}
          </p>
        )}
      </MenuContent>
    </Menu>
  );
}

/** The sheet a picked state or sprint opens, in `sheet`, and `ask`, which opens it. What was written stays with its item until it is sent. */
export function useMoveSheet(props: {
  move: ItemsBridge["move"];
  /** The item has changed, or is not as it shows. */
  onChanged: (item: WorkItemDetails) => void;
  /** Why it wasn't moved, or may not have been, when the sheet was gone by then. */
  onLate: (why: string) => void;
  onClosed: () => void;
}): { ask: (asking: Asking) => void; sheet: ReactNode } {
  const { move, onChanged, onLate, onClosed } = props;
  const [asking, ask] = useState<Asking | null>(null);
  const [texts, setTexts] = useState<Record<number, string>>({});
  const closed = useRef(false);
  // Not before the sheet is gone: until then nothing under it takes the focus.
  useEffect(() => {
    if (asking || !closed.current) return;
    closed.current = false;
    onClosed();
  });
  if (!asking) return { ask, sheet: null };
  const { id } = asking.item;
  const onText = (text: string) => setTexts((was) => ({ ...was, [id]: text }));
  const sheet = (
    <MoveSheet
      {...asking}
      {...{ move, onText, onLate }}
      text={texts[id] ?? ""}
      onChanged={() => onChanged(asking.item)}
      onClose={(how) => {
        if (how === "sent") onText("");
        closed.current = true;
        ask(null);
      }}
    />
  );
  return { ask, sheet };
}

/** What Azure DevOps calls the comment that goes with a change. */
const COMMENT = "System.History";

type Answer = Exclude<Moved, { state: "sent" }> | { state: "failed"; error: string };

/** What the sheet says when the item didn't just move. */
function saidOf(answer: Answer, { what, from }: Target): { head: string; why: string } {
  switch (answer.state) {
    case "failed":
      return { head: "It wasn't moved", why: answer.error };
    case "refused":
      return {
        head: "Azure DevOps didn't take it",
        why: answer.mayNot
          ? `This sign-in may not change ${answer.mayNot === "any" ? "work items here" : "this item"}.`
          : answer.error,
      };
    case "changed":
      return {
        head: "It changed since you opened this",
        why:
          answer.now === from
            ? "Nothing was sent. Close this and look at it before you move it."
            : `Someone moved it to ${calledOf(what, answer.now)}. Nothing was sent.`,
      };
    case "arrived":
      return { head: "An earlier try had arrived after all", why: "This one wasn't sent. Close this to see the item." };
    case "unsure":
      return {
        head: "No answer came, so it may have moved",
        why: `${answer.error}. Try again looks first, and moves it only when it hasn't.`,
      };
  }
}

/** Which of its tasks stay as they are when the item is resolved or finished, or goes to another sprint. */
function openTasks(item: WorkItemDetails, { what, finishes }: Target): string | null {
  if ((what === "state" && !finishes) || "error" in item.related) return null;
  // One whose state couldn't be told may well be done.
  const open = item.related.children.filter((c) => c.category !== null && c.category !== "finished");
  if (open.length === 0) return null;
  const named = new Intl.ListFormat("en").format(open.map((c) => `#${c.id}`));
  const [one, more] = what === "state" ? ["open", "open"] : ["in its sprint", "in their sprint"];
  return open.length === 1
    ? `One of its tasks isn't done: ${named}. It stays ${one}.`
    : `${open.length} of its tasks aren't done: ${named}. They stay ${more}.`;
}

/** A field that a rule of the team's process asked for. */
function Asked(props: { asked: AskedField; value: string; disabled: boolean; onValue: (value: string) => void }) {
  const { asked, value, disabled, onValue } = props;
  const shared = { "aria-label": asked.name, className: "kd-move-field", value, disabled };
  if (asked.values.length === 0) return <input type="text" {...shared} onChange={(e) => onValue(e.target.value)} />;
  return (
    <span className="kd-select">
      <select {...shared} onChange={(e) => onValue(e.target.value)}>
        <option value="">Pick one</option>
        {asked.values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </span>
  );
}

/** Sends the move from where the item was when the sheet opened, and keeps what came of it. */
function useMoving({ item, to, move, onChanged, onLate, onClose }: SheetProps, comment: Move["comment"]) {
  const [asks, setAsks] = useState<AskedField[]>([]);
  const [filled, setFilled] = useState<Record<string, string>>({});
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  // The comment has a field of its own.
  const [wantsComment, setWantsComment] = useState(false);
  const missing = asks.some(({ field }) => !filled[field]?.trim()) || (wantsComment && !comment);
  // Nothing more can come of this sheet: Send goes, and Close is left.
  const over =
    answer?.state === "changed" ||
    answer?.state === "arrived" ||
    (answer?.state === "refused" && answer.mayNot !== null);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  const answered = (next: Answer) => {
    if (gone.current) {
      const { head, why } = saidOf(next, to);
      onLate(`#${item.id} to ${to.name}: ${head}. ${why}`);
    }
    setBusy(false);
    setAnswer(next);
  };
  const send = () => {
    if (busy || over || missing) return;
    setBusy(true);
    setAnswer(null);
    move(item, {
      ...{ what: to.what, rev: item.rev, from: to.from, to: to.to, comment },
      filled: asks.map(({ field }) => ({ field, value: filled[field]?.trim() ?? "" })),
    }).then(
      (moved) => {
        onChanged();
        if (moved.state === "sent") return onClose("sent");
        // One asked for before stays, since the next answer names only what is still missing.
        if (moved.state === "refused") {
          const fields = moved.asks.filter((a) => a.field !== COMMENT);
          if (fields.length < moved.asks.length) setWantsComment(true);
          setAsks((was) => [...was, ...fields.filter((a) => !was.some((w) => w.field === a.field))]);
        }
        answered(moved);
      },
      (err: unknown) => {
        // Main moves only an item it has read with this sign-in, so Try again needs it read.
        onChanged();
        answered({ state: "failed", error: errorText(err) });
      },
    );
  };
  const fill = (field: string, value: string) => setFilled({ ...filled, [field]: value });
  return { asks, filled, fill, wantsComment, answer, busy, over, missing, send };
}

type SheetProps = Asking & {
  onChanged: () => void;
  onLate: (why: string) => void;
  move: ItemsBridge["move"];
  /** The comment as it is written. */
  text: string;
  onText: (text: string) => void;
  onClose: (how: "sent" | "unsent") => void;
};

/** What the button does: how many changes go out, or the same ones once more. */
function sends(changes: number, busy: boolean, answer: Answer | null): string {
  if (busy) return "Sending…";
  if (answer?.state === "unsure" || answer?.state === "failed") return "Try again";
  return `Send ${changes} ${changes === 1 ? "change" : "changes"}`;
}

/** Mounted while open (boards item-send, item-refused). */
function MoveSheet(props: SheetProps) {
  const { item, to, text, onText, onClose } = props;
  const said = text.trim();
  const mentions = mentionsIn(said, peopleOf(item, "error" in item.comments ? [] : item.comments));
  const moving = useMoving(props, said ? { text: said, mentions } : null);
  const { asks, answer, busy, over, send } = moving;
  // Send takes the focus with it when it is disabled or goes; the keys must keep acting in the dialog.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (busy || over) body.current?.focus();
  }, [busy, over]);
  // The page behind it has keys of its own.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (!sendKey(e)) return;
    e.preventDefault();
    if (!e.repeat) send();
  };

  const title = `Move #${item.id} to ${to.name}`;
  const wrong = answer && saidOf(answer, to);
  const stays = openTasks(item, to);
  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose("unsent")}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent finalFocus="none" className="kd-sheet kd-send" aria-label={title} onKeyDown={onKeyDown}>
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">{title}</h2>
          <Button variant="quiet" kbd="Esc" disabled={busy} onClick={() => onClose("unsent")}>
            Close
          </Button>
        </header>
        <div className="kd-sheet-body" ref={body} tabIndex={-1}>
          {wrong && (
            <div className="kd-move-wrong" role="alert">
              <b>
                <StatusRing state="error" size={14} />
                {wrong.head}
              </b>
              <p>{wrong.why}</p>
            </div>
          )}
          <dl className="kd-send-facts">
            <dt>Item</dt>
            <dd>
              #{item.id} {item.title}
            </dd>
            <dt>{to.what === "state" ? "State" : "Sprint"}</dt>
            <dd className="kd-move-state">
              <del>{calledOf(to.what, to.from)}</del> to <strong>{to.name}</strong>
            </dd>
            {asks.map((asked) => (
              <div key={asked.field} className="kd-move-asked">
                <dt>{asked.name}</dt>
                <dd>
                  <Asked
                    asked={asked}
                    value={moving.filled[asked.field] ?? ""}
                    disabled={busy || over}
                    onValue={(value) => moving.fill(asked.field, value)}
                  />
                </dd>
              </div>
            ))}
            <dt>Comment</dt>
            <dd>
              <textarea
                className="kd-move-field"
                rows={3}
                aria-label="Comment"
                placeholder={moving.wantsComment ? "Needed, @ to name someone" : "Optional, @ to name someone"}
                value={text}
                disabled={busy || over}
                onChange={(e) => onText(e.target.value)}
              />
            </dd>
            <dt>Mentions</dt>
            <dd>
              <Named mentions={mentions} />
            </dd>
          </dl>
          {stays && <p className="kd-move-stays">{stays}</p>}
        </div>
        {!over && (
          <footer className="kd-sheet-actions">
            <p className="kd-sheet-note">This is everything that is sent, as you.</p>
            <Button variant="secondary" disabled={busy} onClick={() => onClose("unsent")}>
              Cancel
            </Button>
            <Button variant="primary" kbd={modKey(isMac(), "↵")} disabled={busy || moving.missing} onClick={send}>
              {sends(1 + asks.length + (said ? 1 : 0), busy, answer)}
            </Button>
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
}
