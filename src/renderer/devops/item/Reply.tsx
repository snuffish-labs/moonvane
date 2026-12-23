// Writing in an item's discussion (plan DO11, decision 0059): the box, and the sheet that shows all that is sent. Only
// the sheet's Send sends it.

import {
  type ItemComment,
  type Mention,
  mentionsIn,
  type Person,
  type ReplyDraft,
  type Sent,
  type WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { Spark } from "../../../ui/components/Spark.js";
import { isMac, modKey, typing } from "../../keys.js";
import { errorText } from "../../window/actions.js";
import { isOurs } from "../ours.js";
import "./reply.css";

/** Claude's part in a draft: what it goes by, and the last comment it knew. */
type ByClaude =
  { state: "writing" } | { state: "failed"; error: string } | ({ state: "drafted" } & Omit<ReplyDraft, "text">);

/** What you are writing to an item. `id` stays while the same comment is tried again, so that it is sent once. */
export type Draft = { id: string; text: string; claude?: ByClaude };

/** Whether Claude wrote it, and there is something left of it. */
export const isDrafted = (draft: Draft | undefined): boolean =>
  draft?.claude?.state === "drafted" && draft.text.trim() !== "";

/** Your draft to the item that shows, which the window keeps while another view shows. */
export type Drafting = {
  draft: Draft | undefined;
  onDraft: (change: (was: Draft | undefined) => Draft | undefined) => void;
  /** Why a comment wasn't sent, or may not have been, when its sheet was gone by then. */
  onLate: (why: string) => void;
};

/** Everyone the item and its discussion show, whom a comment can name. */
export function peopleOf(item: WorkItemDetails, comments: readonly ItemComment[]): Person[] {
  return [item.createdBy, item.assigned, ...comments.map((c) => c.author)].flatMap((p) =>
    p?.id ? [{ id: p.id, name: p.name }] : [],
  );
}

export const sendKey = (e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey">) =>
  e.key === "Enter" && (e.metaKey || e.ctrlKey);

/** The page's keys for the reply: R or E to write, D for Claude's draft, and ⌘↵ to post what shows. */
function useKeys(root: RefObject<HTMLElement | null>, keys: Record<"r" | "e" | "d" | "post", (() => void) | null>) {
  // On the window: the focus is in the page around it. Before the paint, so a key works as soon as its button shows.
  useLayoutEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const { target } = e;
      const here = target === document.body || (target instanceof Node && root.current?.contains(target));
      // The field and the sheet have ⌘↵ for themselves.
      const post = sendKey(e) && here && !typing(target);
      const act = post ? keys.post : Object.hasOwn(keys, e.key) && isOurs(e, root.current) && keys[e.key as "r"];
      if (!act || e.repeat || e.defaultPrevented) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
}

/** Claude's draft before you edit it, and what it goes by. */
function ClaudeSays({ claude, comments }: { claude: ByClaude; comments: readonly ItemComment[] }) {
  if (claude.state === "failed")
    return (
      <p className="kd-write-by" data-failed role="alert">
        Claude couldn't draft a reply: {claude.error}
      </p>
    );
  // Claude read the item, which can be newer than the discussion that shows.
  const old = claude.state === "drafted" && comments.some((c) => c.id > claude.after);
  return (
    <p className="kd-write-by" role="status">
      <Spark size={12} spinner={claude.state === "writing" ? "working" : "none"} />
      {claude.state === "writing"
        ? "Claude is drafting a reply…"
        : `Claude's draft${claude.from ? `, from ${claude.from}` : ""}${old ? ", written before the last comment" : ""}. Only you see it.`}
    </p>
  );
}

/** Has Claude draft a reply, which waits where you write, also while another view shows. */
function draftWithClaude(items: ItemsBridge, item: WorkItemDetails, onDraft: Drafting["onDraft"]) {
  const id = crypto.randomUUID();
  // What you write meanwhile is yours: only a draft that still waits for Claude takes what comes.
  const come = (next: Omit<Draft, "id">) =>
    onDraft((was) => (was?.id === id && was.claude?.state === "writing" ? { id, ...next } : was));
  onDraft(() => ({ id, text: "", claude: { state: "writing" } }));
  items.draft(item).then(
    ({ text, ...by }) => come({ text, claude: { state: "drafted", ...by } }),
    (err: unknown) => come({ text: "", claude: { state: "failed", error: errorText(err) } }),
  );
}

type Shows = "empty" | "yours" | "draft" | "edited";

/** What there is to post, and whose it is. */
function standing(draft: Draft | undefined, editing: boolean): { written: string; empty: boolean; shows: Shows } {
  const written = draft?.text ?? "";
  const empty = written.trim() === "";
  if (isDrafted(draft)) return { written, empty, shows: editing ? "edited" : "draft" };
  return { written, empty, shows: empty ? "empty" : "yours" };
}

/** The sheet of the draft that was posted, and where the focus goes as it closes. */
function useSheet(field: RefObject<HTMLTextAreaElement | null>, onLeave: () => void) {
  const [asking, setAsking] = useState<Draft | null>(null);
  const closed = useRef<"sent" | "unsent" | null>(null);
  // Post may have opened the sheet, and is off once the comment is sent, so the focus can't go back to it.
  useEffect(() => {
    if (asking || !closed.current) return;
    if (closed.current === "unsent") field.current?.focus();
    if (closed.current === "sent" || !field.current || document.activeElement !== field.current) onLeave();
    closed.current = null;
  });
  const onClose = (how: "sent" | "unsent") => {
    closed.current = how;
    setAsking(null);
  };
  return { asking, setAsking, onClose };
}

function Field(props: {
  id: number;
  field: RefObject<HTMLTextAreaElement | null>;
  written: string;
  placeholder: string;
  readOnly: boolean;
  /** Null while there is nothing to post, or no way to. */
  post: (() => void) | null;
  onText: (text: string) => void;
  /** A draft of Claude's that comes, or goes as you empty it, never takes the field away from you. */
  onEditing: (editing: boolean) => void;
  onLeave: () => void;
}) {
  const { id, field, written, placeholder, readOnly, post, onText, onEditing, onLeave } = props;
  const onKeyDown = (e: KeyboardEvent) => {
    // Esc and ↵ belong to an input method's suggestions while they show.
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") onLeave();
    else if (sendKey(e) && !e.repeat) post?.();
    else return;
    e.preventDefault();
  };
  return (
    <div className="kd-write-line">
      <textarea
        ref={field}
        rows={1}
        aria-label={`Write to the team on #${id}`}
        placeholder={placeholder}
        value={written}
        disabled={readOnly}
        onFocus={() => onEditing(true)}
        onBlur={() => written.trim() === "" && onEditing(false)}
        onChange={(e) => onText(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {!written && !readOnly && <Kbd keys="R" />}
    </div>
  );
}

/** The buttons under the field, or under Claude's draft. */
function Actions(props: {
  id: number;
  shows: Shows;
  /** Null while there is nothing to post, or no way to. */
  onPost: (() => void) | null;
  postShown: boolean;
  askClaude: (() => void) | null;
  draftKey: boolean;
  notNow: (() => void) | undefined;
  onEdit: () => void;
  onDone: () => void;
}) {
  const { id, shows, onPost, postShown, askClaude, draftKey, notNow, onEdit, onDone } = props;
  if (!postShown && !askClaude) return null;
  return (
    <div className="kd-write-actions">
      {askClaude && (
        <Button variant="secondary" {...(draftKey && { kbd: "D" })} onClick={askClaude}>
          <Spark size={12} />
          Draft with Claude
        </Button>
      )}
      {postShown && (
        <Button variant="primary" kbd={modKey(isMac(), "↵")} disabled={!onPost} onClick={() => onPost?.()}>
          Post to #{id}
        </Button>
      )}
      {shows === "draft" && (
        <Button variant="secondary" kbd="E" onClick={onEdit}>
          Edit
        </Button>
      )}
      {shows === "edited" && (
        <Button variant="secondary" kbd="Esc" onClick={onDone}>
          Done editing
        </Button>
      )}
      {shows === "draft" && notNow && (
        <Button variant="quiet" kbd="X" onClick={notNow}>
          Not now
        </Button>
      )}
    </div>
  );
}

export function Reply(
  props: Drafting & {
    id: number;
    /** Null until it is read, which writing to it needs. */
    item: WorkItemDetails | null;
    /** The discussion as it shows over the field. */
    comments: readonly ItemComment[];
    items: ItemsBridge;
    /** The page whose keys it answers to. */
    root: RefObject<HTMLElement | null>;
    /** What the empty field asks for. */
    placeholder?: string;
    /** Post shows before there is something to post. */
    postShown?: boolean;
    /** D asks for Claude's draft; a page that has D for something else leaves it out. */
    draftKey?: boolean;
    /** Not now (X), beside Claude's draft. */
    notNow?: () => void;
    /** The discussion has changed, or what you may do here. */
    onChanged: () => void;
    /** Esc leaves the field. */
    onLeave: () => void;
  },
) {
  const { id, item, comments, draft, onDraft, onLate, items, root, onChanged, onLeave, notNow } = props;
  const { placeholder = "Write to the team, @ to name someone", postShown = false, draftKey = false } = props;
  const field = useRef<HTMLTextAreaElement>(null);
  const [editing, setEditing] = useState(false);
  const { asking, setAsking, onClose } = useSheet(field, onLeave);
  const { written, empty, shows } = standing(draft, editing);
  const off = !item || item.readOnly !== undefined;
  const post = draft && !empty && !off ? () => setAsking(draft) : null;
  const edit = () => {
    // The field shows first, so that it can take the focus.
    flushSync(() => setEditing(true));
    field.current?.focus();
  };
  const leave = () => {
    setEditing(false);
    onLeave();
  };
  const mayAsk = !off && empty && comments.length > 0 && draft?.claude?.state !== "writing";
  const askClaude = mayAsk ? () => draftWithClaude(items, item, onDraft) : null;
  // Claude's draft stands as text until you edit it.
  const reads = shows === "draft";
  useKeys(root, {
    r: item?.readOnly ? null : edit,
    e: reads ? edit : null,
    d: draftKey ? askClaude : null,
    post: reads ? post : null,
  });
  return (
    <div className="kd-write" data-claude={reads || shows === "edited" || undefined}>
      {draft?.claude && shows !== "yours" && <ClaudeSays claude={draft.claude} comments={comments} />}
      {reads ? (
        <p className="kd-write-text">{written}</p>
      ) : (
        <Field
          {...{ id, field, written, placeholder, post }}
          readOnly={item?.readOnly !== undefined}
          onEditing={setEditing}
          onLeave={leave}
          onText={(text) =>
            onDraft((was) => ({
              id: was?.id ?? crypto.randomUUID(),
              text,
              ...(isDrafted(was) && text.trim() !== "" && was?.claude && { claude: was.claude }),
            }))
          }
        />
      )}
      {shows === "edited" && <p className="kd-write-by">#{id} gets exactly this text, as you.</p>}
      <Actions
        {...{ id, shows, askClaude, draftKey, notNow }}
        onPost={post}
        postShown={postShown || !empty}
        onEdit={edit}
        onDone={leave}
      />
      {asking && item && (
        <SendSheet
          {...{ item, comments, onDraft, onLate, onChanged }}
          comment={items.comment}
          draft={asking}
          onClose={(how) => {
            onClose(how);
            if (how === "sent") setEditing(false);
          }}
        />
      )}
    </div>
  );
}

type Answer = Exclude<Sent, { state: "sent" }> | { state: "failed"; error: string };

/** What the sheet says when the comment didn't just arrive. */
function saidOf(answer: Answer): string {
  switch (answer.state) {
    case "failed":
      return `This wasn't sent. ${answer.error}`;
    case "refused":
      return answer.mayNot
        ? `This wasn't sent. Azure DevOps doesn't let this sign-in change ${answer.mayNot === "any" ? "work items here" : "this item"}.`
        : `This wasn't sent. ${answer.error}`;
    case "arrived":
      return "This wasn't sent, because an earlier try of it had arrived after all. It is in the discussion now.";
    case "unsure":
      return `No answer came, so it may have arrived. ${answer.error}. Try again looks for it first, and sends it only when it isn't there.`;
  }
}

/** The text with whom it names marked, as it is sent. */
function Marked({ text, mentions }: { text: string; mentions: Mention[] }) {
  const ends = mentions.map((m) => m.at + 1 + m.name.length);
  return (
    <p className="kd-send-text">
      {mentions.map((m, i) => (
        <span key={m.at}>
          {text.slice(ends[i - 1] ?? 0, m.at)}
          <b>@{m.name}</b>
        </span>
      ))}
      {text.slice(ends.at(-1) ?? 0)}
    </p>
  );
}

/** Whom a comment names, and what they get. */
export function Named({ mentions }: { mentions: Mention[] }) {
  const named = [...new Set(mentions.map((m) => `@${m.name}`))];
  if (named.length === 0) return "Nobody";
  return (
    <>
      <b>{new Intl.ListFormat("en").format(named)}</b>, who {named.length === 1 ? "gets" : "get"} an email from Azure
      DevOps
    </>
  );
}

/** Mounted while open (board item-send). It sends what it showed when it opened, also when the item is read meanwhile. */
function SendSheet(
  props: Omit<Drafting, "draft"> & {
    item: WorkItemDetails;
    comments: readonly ItemComment[];
    draft: Draft;
    comment: ItemsBridge["comment"];
    onChanged: () => void;
    onClose: (how: "sent" | "unsent") => void;
  },
) {
  const { item, comments, draft, onDraft, onLate, comment, onChanged, onClose } = props;
  const text = draft.text.trim();
  const [mentions] = useState(() => mentionsIn(text, peopleOf(item, comments)));
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  // Nothing more can come of this sheet: Send goes, and Close is left.
  const over = answer?.state === "arrived" || (answer?.state === "refused" && answer.mayNot !== null);
  // Send takes the focus with it when it is disabled or goes; the keys must keep acting in the dialog.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (busy || over) body.current?.focus();
  }, [busy, over]);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  const answered = (next: Answer) => {
    if (gone.current) onLate(`Your comment on #${item.id}: ${saidOf(next)}`);
    setBusy(false);
    setAnswer(next);
  };
  const send = () => {
    if (busy || over) return;
    setBusy(true);
    setAnswer(null);
    comment(item, { draft: draft.id, text, mentions }).then(
      (sent) => {
        if (sent.state === "sent") {
          // What you have written since is a comment of its own.
          onDraft((was) => (was && was.text !== draft.text ? { id: crypto.randomUUID(), text: was.text } : undefined));
          onChanged();
          return onClose("sent");
        }
        if (sent.state === "arrived") onDraft((was) => was && { id: crypto.randomUUID(), text: was.text });
        if (sent.state !== "unsure") onChanged();
        answered(sent);
      },
      (err: unknown) => {
        // Main sends only to an item it has read with this sign-in, so Try again needs it read.
        onChanged();
        answered({ state: "failed", error: errorText(err) });
      },
    );
  };
  // The page behind it has keys of its own.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (!sendKey(e)) return;
    e.preventDefault();
    // Held down, the press that opened the sheet would send it unread.
    if (!e.repeat) send();
  };

  const title = `Comment on #${item.id}`;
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
          <dl className="kd-send-facts">
            <dt>Item</dt>
            <dd>
              #{item.id} {item.title}
            </dd>
            <dt>Comment</dt>
            <dd>
              <Marked text={text} mentions={mentions} />
            </dd>
            <dt>Mentions</dt>
            <dd>
              <Named mentions={mentions} />
            </dd>
          </dl>
          {answer && (
            <p className="kd-sheet-note kd-sheet-error" role="alert">
              {saidOf(answer)}
            </p>
          )}
        </div>
        {!over && (
          <footer className="kd-sheet-actions">
            <p className="kd-sheet-note">This is everything that is sent, as you.</p>
            <Button variant="secondary" disabled={busy} onClick={() => onClose("unsent")}>
              Cancel
            </Button>
            <Button variant="primary" kbd={modKey(isMac(), "↵")} disabled={busy} onClick={send}>
              {busy ? "Sending…" : answer ? "Try again" : "Send"}
            </Button>
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
}
