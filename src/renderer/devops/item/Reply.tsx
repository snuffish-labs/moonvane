// Writing in an item's discussion (plan DO11, decision 0059): the box, and the sheet that shows all that is sent. Only
// the sheet's Send sends it.

import {
  escaped,
  type ItemComment,
  type Link,
  type Mention,
  type Sent,
  typedHtml,
  typedPlain,
  type WorkItemDetails,
  type WorkItemKey,
} from "@moonvane/azure-devops/protocol";
import { type ReactNode, type RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { ShortcutId } from "../../../shared/default-keys.js";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { Spark } from "../../../ui/components/Spark.js";
import { actOf, useKeys } from "../../bound-keys.js";
import { errorText } from "../../error-text.js";
import { isMac, modKey, typing } from "../../keys.js";
import { useRestingField } from "../../markdown/Resting.js";
import { SendFrame, sendKey } from "../../parts/SendFrame.js";
import { useGone } from "../../use-gone.js";
import { WrittenOn } from "../../written.js";
import { hostOf, isClosedToYou, onGitHub, whereOf } from "../host.js";
import { pressedIn } from "../ours.js";
import { Claude } from "../with-claude.js";
import { Linked, type LinkSearch, marksFor, UnreadLinks, useLinkSearch, useLinks } from "./Links.js";
import { Named, namedIn, type People, signsOf, UnreadTeam, usePeople } from "./Mention.js";
import { RichText } from "./RichText.js";
import "./reply.css";

/** Claude's part in a draft: what it goes by, or why nothing waits for you, and the last comment it knew. */
type ByClaude =
  | { state: "writing" }
  | { state: "failed"; error: string }
  | { state: "nothing"; after: number; why: string }
  | { state: "drafted"; after: number; from: string | null };

/** What you are writing to an item. `id` stays while the same comment is tried again, so that it is sent once. */
export type Draft = { id: string; text: string; claude?: ByClaude };

/** Whether Claude wrote it, and there is something left of it. */
export const isDrafted = (draft: Draft | undefined): boolean =>
  draft?.claude?.state === "drafted" && draft.text.trim() !== "";

/** Whether Claude already said nothing waits for you on the latest comment shown. */
const isNothingNow = (claude: ByClaude | undefined, comments: readonly ItemComment[]): boolean =>
  claude?.state === "nothing" && !comments.some((c) => c.id > claude.after);

/** Your draft to the item that shows, which the window keeps while another view shows. */
export type Drafting = {
  draft: Draft | undefined;
  onDraft: (change: (was: Draft | undefined) => Draft | undefined) => void;
  /** Why a comment wasn't sent, or may not have been, when its sheet was gone by then. */
  onLate: (why: string) => void;
};

/** The page's keys for the reply: `acts` by their shortcuts, and ⌘↵ to `post` what shows. */
function useReplyKeys(
  root: RefObject<HTMLElement | null>,
  acts: Partial<Record<ShortcutId, (() => void) | null>>,
  post: (() => void) | null,
) {
  // On the window: the focus is in the page around it. Before the paint, so a key works as soon as its button shows.
  useLayoutEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const { target } = e;
      const here = target === document.body || (target instanceof Node && root.current?.contains(target));
      // The field and the sheet have ⌘↵ for themselves.
      const act = sendKey(e) && here && !typing(target) ? post : pressedIn(e, root.current) && actOf(e, acts);
      if (!act || e.repeat || e.defaultPrevented) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
}

/** Claude's draft before you edit it, what it goes by, or a quiet note when nothing waits for you. */
function ClaudeSays({
  claude,
  comments,
  onDraftAnyway,
}: {
  claude: ByClaude;
  comments: readonly ItemComment[];
  onDraftAnyway: (() => void) | null;
}) {
  if (claude.state === "failed")
    return (
      <p className="kd-write-by" data-failed role="alert">
        Claude couldn't draft a reply: {claude.error}
      </p>
    );
  if (claude.state === "nothing") {
    const old = comments.some((c) => c.id > claude.after);
    return (
      <div className="kd-write-nothing" role="status">
        <p className="kd-write-nothing-text">
          <Spark size={12} spinner="none" />
          <span>
            <strong>Nothing waits for you.</strong> {claude.why}
            {old ? " Checked before the last comment." : ""}
          </span>
        </p>
        {onDraftAnyway && (
          <Button variant="quiet" onClick={onDraftAnyway}>
            Draft anyway
          </Button>
        )}
      </div>
    );
  }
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
function draftWithClaude(items: ItemsBridge, item: WorkItemDetails, onDraft: Drafting["onDraft"], anyway = false) {
  const id = crypto.randomUUID();
  // What you write meanwhile is yours: only a draft that still waits for Claude takes what comes.
  const come = (next: Omit<Draft, "id">) =>
    onDraft((was) => (was?.id === id && was.claude?.state === "writing" ? { id, ...next } : was));
  onDraft(() => ({ id, text: "", claude: { state: "writing" } }));
  items.draft(item, anyway).then(
    (draft) =>
      draft.text === null
        ? come({ text: "", claude: { state: "nothing", after: draft.after, why: draft.why } })
        : come({ text: typedPlain(draft.text), claude: { state: "drafted", after: draft.after, from: draft.from } }),
    (err: unknown) => come({ text: "", claude: { state: "failed", error: errorText(err) } }),
  );
}

function claudeAsks(p: {
  off: boolean;
  empty: boolean;
  comments: readonly ItemComment[];
  draft: Draft | undefined;
  items: ItemsBridge;
  item: WorkItemDetails | null;
  onDraft: Drafting["onDraft"];
}): { askClaude: (() => void) | null; draftAnyway: (() => void) | null } {
  const { off, empty, comments, draft, items, item, onDraft } = p;
  if (off || !item || !empty || comments.length === 0 || draft?.claude?.state === "writing") {
    return { askClaude: null, draftAnyway: null };
  }
  if (isNothingNow(draft?.claude, comments)) {
    return { askClaude: null, draftAnyway: () => draftWithClaude(items, item, onDraft, true) };
  }
  return { askClaude: () => draftWithClaude(items, item, onDraft), draftAnyway: null };
}

type Shows = "empty" | "yours" | "draft" | "edited";

/** What there is to post, and whose it is. */
function standing(draft: Draft | undefined, editing: boolean): { text: string; empty: boolean; shows: Shows } {
  const text = draft?.text ?? "";
  const empty = text.trim() === "";
  if (isDrafted(draft)) return { text, empty, shows: editing ? "edited" : "draft" };
  return { text, empty, shows: empty ? "empty" : "yours" };
}

/** The sheet of the draft that was posted, and where the focus goes as it closes. */
function useSheet(field: RefObject<HTMLElement | null>, onLeave: () => void) {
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
  /** How the text shows, while you write. */
  markdownSwitch: ReactNode;
  onEdit: () => void;
  onDone: () => void;
}) {
  const { id, shows, onPost, postShown, askClaude, draftKey, notNow, markdownSwitch, onEdit, onDone } = props;
  const chips = useKeys();
  if (!postShown && !askClaude && !markdownSwitch) return null;
  return (
    <div className="kd-write-actions">
      {askClaude && (
        <Button variant="secondary" {...(draftKey && { kbd: chips("devops.draft") })} onClick={askClaude}>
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
        <Button variant="secondary" kbd={chips("devops.editDraft")} onClick={onEdit}>
          Edit
        </Button>
      )}
      {shows === "edited" && (
        <Button variant="secondary" kbd="Esc" onClick={onDone}>
          Done editing
        </Button>
      )}
      {shows === "draft" && notNow && (
        <Button variant="quiet" kbd={chips("devops.notNow")} onClick={notNow}>
          Not now
        </Button>
      )}
      {shows !== "draft" && markdownSwitch}
    </div>
  );
}

/** The field you write in, with its lists for people, items and pull requests. */
function useWriting(props: {
  to: WorkItemKey;
  field: RefObject<HTMLElement | null>;
  text: string;
  placeholder: string;
  disabled: boolean;
  people: People;
  links: LinkSearch;
  onDraft: Drafting["onDraft"];
  onWriting: (writing: boolean) => void;
  onSend: () => void;
  onLeave: () => void;
}) {
  const { to, text, placeholder, people, links, onDraft, ...rest } = props;
  const chips = useKeys();
  return useRestingField({
    ...{ ...rest, value: text, hint: placeholder, lines: !onGitHub(to) },
    label: `Write to the team on #${to.id}`,
    aside: <Kbd keys={chips("devops.reply")} />,
    signs: signsOf({ people, links }, text),
    onChange: (next) =>
      onDraft((was) => ({
        id: was?.id ?? crypto.randomUUID(),
        text: next,
        ...(isDrafted(was) && next.trim() !== "" && was?.claude && { claude: was.claude }),
      })),
  });
}

/** What an empty field asks for: on GitHub `#` links pull requests too. */
const asksFor = (to: WorkItemKey) => `Write to the team, @ to name someone, ${onGitHub(to) ? "#" : "# or !"} to link`;

export function Reply(
  props: Drafting & {
    organization: string;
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
    /** A key asks for Claude's draft; a page that has its key for something else leaves it out. */
    draftKey?: boolean;
    /** Not now, beside Claude's draft. */
    notNow?: () => void;
    /** The discussion has changed, or what you may do here. */
    onChanged: () => void;
    /** Esc leaves the field. */
    onLeave: () => void;
  },
) {
  const { organization, id, item, comments, draft, onDraft, onLate, items, root, onChanged, onLeave, notNow } = props;
  const to = { organization, id };
  const { placeholder = asksFor(to), postShown = false, draftKey = false } = props;
  const claude = useContext(Claude);
  const field = useRef<HTMLElement>(null);
  const [editing, setEditing] = useState(false);
  const { asking, setAsking, onClose } = useSheet(field, onLeave);
  const { text, empty, shows } = standing(draft, editing);
  const people = usePeople(item, comments, text, items);
  const links = useLinkSearch(item, items);
  const closed = item !== null && isClosedToYou(item);
  const off = !item || closed;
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
  const { askClaude, draftAnyway } = claudeAsks({
    // Claude reads the discussion of an item of Azure DevOps only.
    off: off || onGitHub(item) || claude?.readDiscussions === false,
    empty,
    comments,
    draft,
    items,
    item,
    onDraft,
  });
  // Claude's draft stands as text until you edit it.
  const reads = shows === "draft";
  const acts = {
    "devops.reply": closed ? null : edit,
    "devops.editDraft": reads ? edit : null,
    "devops.draft": draftKey ? askClaude : null,
  };
  useReplyKeys(root, acts, reads ? post : null);
  const { written, markdownSwitch, around } = useWriting({
    ...{ to, field, text, placeholder, people, links, onDraft },
    disabled: closed,
    onWriting: setEditing,
    onSend: () => post?.(),
    onLeave: leave,
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the field's keys and focus, and those of its switch
    <div className="kd-write" data-claude={reads || shows === "edited" || undefined} {...around}>
      {draft?.claude && shows !== "yours" && (
        <ClaudeSays claude={draft.claude} comments={comments} onDraftAnyway={draftAnyway} />
      )}
      {reads ? (
        <CommentText item={to} text={text} />
      ) : (
        <>
          {written}
          <UnreadTeam text={text} people={people} />
          <UnreadLinks error={links.error} />
        </>
      )}
      {shows === "edited" && <p className="kd-write-by">#{id} gets exactly this text, as you.</p>}
      <Actions
        {...{ id, shows, askClaude, draftKey, notNow, markdownSwitch }}
        onPost={post}
        postShown={postShown || !empty}
        onEdit={edit}
        onDone={leave}
      />
      {asking && item && (
        <SendSheet
          {...{ item, people, onDraft, onLate, onChanged }}
          items={items}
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
function saidOf(answer: Answer, host: string): string {
  switch (answer.state) {
    case "failed":
      return `This wasn't sent. ${answer.error}`;
    case "refused":
      return answer.mayNot
        ? `This wasn't sent. ${host} doesn't let this sign-in change ${answer.mayNot === "any" ? "work items here" : "this item"}.`
        : `This wasn't sent. ${answer.error}`;
    case "arrived":
      return "This wasn't sent, because an earlier try of it had arrived after all. It is in the discussion now.";
    case "unsure":
      return `No answer came, so it may have arrived. ${answer.error}. Try again looks for it first, and sends it only when it isn't there.`;
  }
}

/** A comment as it will look, with whom it names and what it links marked. */
export function CommentText(props: { item: WorkItemKey; text: string; mentions?: Mention[]; links?: Link[] }) {
  const { item, text, mentions = [], links = [] } = props;
  const marks = [
    ...mentions.map(({ at, name }) => ({ at, words: text.slice(at, at + 1 + name.length) })),
    ...links.map(({ at, id }) => ({ at, words: text.slice(at, at + 1 + String(id).length) })),
  ].sort((a, b) => a.at - b.at);
  const html = () =>
    typedHtml(
      text,
      marks.map((mark) => ({ ...mark, html: `<b>${escaped(mark.words)}</b>` })),
    );
  return (
    <WrittenOn on={null}>
      <RichText text={onGitHub(item) ? { format: "markdown", text } : { format: "html", text: html() }} />
    </WrittenOn>
  );
}

/** Mounted while open (board item-send). It sends what it showed when it opened, also when the item is read meanwhile. */
function SendSheet(
  props: Omit<Drafting, "draft"> & {
    item: WorkItemDetails;
    people: People;
    draft: Draft;
    items: ItemsBridge;
    onChanged: () => void;
    onClose: (how: "sent" | "unsent") => void;
  },
) {
  const { item, draft, onDraft, onLate, items, onChanged, onClose } = props;
  const text = draft.text.trim();
  // Only the team can still come: anyone new on the item isn't whom you saw it name.
  const [people, setPeople] = useState(props.people);
  if (people.team === "reading" && props.people.team !== "reading") setPeople(props.people);
  const { mentions, reading: readingTeam } = namedIn(text, people);
  const { numbered, links, reading: readingLinks } = useLinks(item, text, mentions, items);
  const reading = readingTeam || readingLinks;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  // Nothing more can come of this sheet: Send goes, and Close is left.
  const over = answer?.state === "arrived" || (answer?.state === "refused" && answer.mayNot !== null);
  const gone = useGone();

  const answered = (next: Answer) => {
    if (gone.current) onLate(`Your comment on ${whereOf(item)} #${item.id}: ${saidOf(next, hostOf(item))}`);
    setBusy(false);
    setAnswer(next);
  };
  const send = () => {
    if (busy || over || reading) return;
    setBusy(true);
    setAnswer(null);
    items.comment(item, { draft: draft.id, text, ...marksFor(item, mentions, links) }).then(
      (sent) => {
        // What waits is listed over the page.
        if (sent.state === "sent" || sent.state === "waits") {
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
  return (
    <SendFrame
      title={{ before: "Comment on", place: whereOf(item), after: `#${item.id}` }}
      {...{ busy, over }}
      note="This is everything that is sent, as you."
      send={busy ? "Sending…" : answer ? "Try again" : "Send"}
      disabled={reading}
      onSend={send}
      onClose={() => onClose("unsent")}
    >
      <dl className="kd-send-facts">
        <dt>Item</dt>
        <dd>
          #{item.id} {item.title}
        </dd>
        <dt>Comment</dt>
        <dd className="kd-send-comment">
          <CommentText {...{ item, text, mentions, links }} />
        </dd>
        <dt>Mentions</dt>
        <dd>
          <Named {...{ text, people }} />
        </dd>
        <Linked numbered={numbered} />
      </dl>
      {answer && (
        <p className="kd-sheet-note kd-sheet-error" role="alert">
          {saidOf(answer, hostOf(item))}
        </p>
      )}
    </SendFrame>
  );
}
