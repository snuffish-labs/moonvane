// Moving an item to another state (plan DO12, decision 0059): the menu, and the sheet that shows all that is sent. Only
// the sheet's Send sends it.

import {
  type AskedField,
  type Move,
  type Moved,
  mentionsIn,
  type StateChoice,
  type WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { StatusRing } from "../../../ui/components/StatusRing.js";
import { isMac, modKey } from "../../keys.js";
import { errorText } from "../../window/actions.js";
import { Named, peopleOf, sendKey } from "./Reply.js";
import "./move.css";

/** Where an item can go, or why nothing can be picked. */
type Choices = { item: WorkItemDetails; states: StateChoice[] } | { error: string };
type Asking = { item: WorkItemDetails; to: StateChoice };

/** The button that M opens to where an item can go (boards item-move, sprint-board-move). */
export function MoveMenu(props: {
  /** What the button says. */
  children: ReactNode;
  states: ItemsBridge["states"];
  button: RefObject<HTMLButtonElement | null>;
  disabled?: boolean;
  /** The item as it is now, asked for each time the menu opens. */
  load: () => Promise<WorkItemDetails>;
  /** Another state than its own was picked: `useMoveSheet` asks before it is sent. */
  onPick: (asking: Asking) => void;
  /** The menu is gone with nothing picked. */
  onClosed: () => void;
}) {
  const { children, states, button, disabled, load, onPick, onClosed } = props;
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Choices | null>(null);
  // Only what the menu that is open now asked for counts.
  const turn = useRef(0);
  const read = async (): Promise<Choices> => {
    const item = await load();
    if (item.readOnly === "any") return { error: "Your sign-in lacks Work Items (Read & write), so moves are off." };
    return { item, states: await states(item) };
  };
  const openIt = () => {
    turn.current += 1;
    const mine = turn.current;
    setOpen(true);
    setChoices(null);
    void read()
      .catch((err: unknown) => ({ error: `Couldn't read where it can go. ${errorText(err)}` }))
      .then((found) => mine === turn.current && setChoices(found));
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
  useEffect(() => {
    if (open && choices) menu.current?.focus();
  }, [open, choices]);
  const found = choices && "states" in choices ? choices : null;
  const listed = found?.states ?? [];
  const pick = (to: StateChoice) => {
    setOpen(false);
    if (!found || to.name === found.item.state) return;
    picked.current = true;
    onPick({ item: found.item, to });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const to = /^[1-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey ? listed[Number(e.key) - 1] : undefined;
    if (!to) return;
    e.preventDefault();
    e.stopPropagation();
    pick(to);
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
            onSelect={() => pick(to)}
          >
            <span className="kd-move-to">
              {to.name}
              {to.name === found?.item.state ? <span aria-hidden="true">✓</span> : "…"}
            </span>
            {i < 9 && <Kbd keys={String(i + 1)} />}
          </MenuItem>
        ))}
        {!found && (
          <p className="kd-move-note" role={choices ? "alert" : "status"}>
            {choices && "error" in choices ? choices.error : "Reading where it can go…"}
          </p>
        )}
      </MenuContent>
    </Menu>
  );
}

/** The sheet a picked state opens, in `sheet`, and `ask`, which opens it. What was written stays with its item until it is sent. */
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
function saidOf(answer: Answer, { from }: Pick<Move, "from">): { head: string; why: string } {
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
            : `Someone moved it to ${answer.now}. Nothing was sent.`,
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

/** Which of its tasks stay as they are when the item is resolved or finished. */
function openTasks(item: WorkItemDetails, to: StateChoice): string | null {
  if ((to.category !== "resolved" && to.category !== "finished") || "error" in item.related) return null;
  // One whose state couldn't be told may well be done.
  const open = item.related.children.filter((c) => c.category !== null && c.category !== "finished");
  if (open.length === 0) return null;
  const named = new Intl.ListFormat("en").format(open.map((c) => `#${c.id}`));
  return open.length === 1
    ? `One of its tasks isn't done: ${named}. It stays open.`
    : `${open.length} of its tasks aren't done: ${named}. They stay open.`;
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

/** Sends the move from the state the item had when the sheet opened, and keeps what came of it. */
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
      const { head, why } = saidOf(next, { from: item.state });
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
      ...{ rev: item.rev, from: item.state, to: to.name, comment },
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
  const wrong = answer && saidOf(answer, { from: item.state });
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
            <dt>State</dt>
            <dd className="kd-move-state">
              <del>{item.state}</del> to <strong>{to.name}</strong>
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
