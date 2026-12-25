// Naming someone in a comment on a work item: whom it can name, and the list that `@` opens (board item-mention).

import {
  type ItemComment,
  type Mention,
  mentionsIn,
  type Person,
  type Teammate,
  type WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import {
  type TriggerDefinition,
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuList,
  TriggerMenuStatus,
} from "@ui-sdk/react/trigger-menu";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Found } from "../../../ui/components/Found.js";
import { errorText } from "../../error-text.js";
import { fuzzyMatch, ranked } from "../../fuzzy.js";
import { Avatar } from "../../pulls/Avatar.js";
import { sendKey } from "./SendFrame.js";
import "./mention.css";

type Team = Teammate[] | "reading" | { error: string };

/** Whom a comment can name. `team`: whether the team is read yet, or why it couldn't be. */
export type People = { all: Teammate[]; team: "reading" | "read" | { error: string } };

/** Who is on the item: who made it, who has it, and who wrote in its discussion. */
function onItem(item: WorkItemDetails, comments: readonly ItemComment[]): Teammate[] {
  const people = [item.assigned, item.createdBy, ...comments.map((c) => c.author)].flatMap((p) =>
    p?.id ? [{ id: p.id, name: p.name, ...(p.avatar && { avatar: p.avatar }) }] : [],
  );
  return people.filter((p, i) => people.findIndex((q) => q.id === p.id) === i);
}

const sameName = (a: Person, b: Person) => a.name.toLowerCase() === b.name.toLowerCase();

/** Who is on the item, then the rest of the team, which is read once `text` has an `@`. */
export function usePeople(
  item: WorkItemDetails | null,
  comments: readonly ItemComment[],
  text: string,
  items: Pick<ItemsBridge, "people">,
): People {
  const [read, setRead] = useState<{ of: string; team: Team } | null>(null);
  const { organization, id } = item ?? {};
  const of = `${organization}/${id}`;
  const asks = text.includes("@");
  useEffect(() => {
    if (!asks || organization === undefined || id === undefined) return;
    let shown = true;
    const keep = (team: Team) => shown && setRead({ of: `${organization}/${id}`, team });
    items.people({ organization, id }).then(keep, (err: unknown) => keep({ error: errorText(err) }));
    return () => {
      shown = false;
    };
  }, [items, organization, id, asks]);
  const own = item ? onItem(item, comments) : [];
  const team = read?.of === of ? read.team : "reading";
  if (!Array.isArray(team)) return { all: own, team };
  // Someone on the item is who a name they share means.
  return { all: [...own, ...team.filter((p) => !own.some((o) => o.id === p.id || sameName(o, p)))], team: "read" };
}

/** Whom `text` names, and whether that can still change as the team is read. */
export const namedIn = (text: string, people: People): { mentions: Mention[]; reading: boolean } => ({
  mentions: mentionsIn(text, people.all),
  reading: text.includes("@") && people.team === "reading",
});

// A name has a few words. The list draws the matches itself, so nothing is left to filter.
const AT: TriggerDefinition[] = [{ char: "@", spaces: 3, pattern: /\S/, filter: false }];

/** Who `query` could mean, best first; nobody once it is someone's whole name, or a name that two of them have. */
function suggested(query: string, people: readonly Teammate[]): Teammate[] {
  const typed = query.trim().toLowerCase();
  if (people.some((p) => p.name.toLowerCase() === typed)) return [];
  const one = people.filter((p) => !people.some((q) => q.id !== p.id && sameName(p, q)));
  return ranked(one, query, (p) => p.name);
}

/** The field of a comment. While its list is open, the arrows, ↵, ⇥ and Esc are the list's. */
export function MentionField(props: ComponentProps<typeof TriggerMenuInput> & { people: People }) {
  const { people, onKeyDown, ...field } = props;
  // A ref, not state: the menu's own key handler may close it before ours runs in the same event.
  const open = useRef(false);
  return (
    <TriggerMenu triggers={AT} onOpenChange={(next) => (open.current = next)}>
      <TriggerMenuInput
        {...field}
        onKeyDown={(e) => {
          if (open.current && !sendKey(e) && ["Escape", "Enter", "Tab"].includes(e.key)) return;
          onKeyDown?.(e);
        }}
      />
      {String(field.value).includes("@") && (
        <div className="kd-sr-only">
          <TriggerMenuStatus />
        </div>
      )}
      <TriggerMenuContent className="kd-mention" side="bottom" align="start" sideOffset={8}>
        <TriggerMenuList aria-label="People">
          {({ query }) =>
            suggested(query, people.all).map((p) => (
              <TriggerMenuItem key={p.id} value={p.id} label={p.name} className="kd-mention-row">
                <Avatar name={p.name} avatar={p.avatar} />
                <span>
                  <Found text={p.name} at={fuzzyMatch(query, [p.name])?.marks[0]} from={0} />
                </span>
              </TriggerMenuItem>
            ))
          }
        </TriggerMenuList>
      </TriggerMenuContent>
    </TriggerMenu>
  );
}

/** Why only people on the item can be named, once `text` may name someone; null when the team is read or on its way. */
const unreadTeam = (text: string, { team }: People): string | null =>
  text.includes("@") && typeof team === "object"
    ? `Only people on the item can be named, since the team couldn't be read: ${team.error}`
    : null;

/** Says so under the field when the team can't be read. */
export function UnreadTeam(props: { text: string; people: People }) {
  const why = unreadTeam(props.text, props.people);
  return (
    why && (
      <p className="kd-write-by" role="status">
        {why}
      </p>
    )
  );
}

/** Whom a comment names, and what they get. */
export function Named({ text, people }: { text: string; people: People }) {
  const { mentions, reading } = namedIn(text, people);
  if (reading) return "Reading who is in the team…";
  const named = [...new Set(mentions.map((m) => `@${m.name}`))];
  const unread = unreadTeam(text, people);
  return (
    <>
      {named.length === 0 ? (
        "Nobody"
      ) : (
        <>
          <b>{new Intl.ListFormat("en").format(named)}</b>, who {named.length === 1 ? "gets" : "get"} an email from
          Azure DevOps
        </>
      )}
      {unread && `. ${unread}`}
    </>
  );
}
