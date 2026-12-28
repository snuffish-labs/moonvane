// Naming someone in a comment on a work item: whom it can name, and the list that `@` opens (board item-mention), or
// `#` and `!` for what it can link (board item-link).

import {
  ambiguousMentionsIn,
  type ItemComment,
  type Linkable,
  type Mention,
  mentionsIn,
  outsideCode,
  type Person,
  type Teammate,
  type WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import {
  type TextEditorAdapter,
  type TriggerDefinition,
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuList,
  TriggerMenuStatus,
} from "@ui-sdk/react/trigger-menu";
import { GitPullRequest } from "lucide-react";
import { type ComponentProps, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Found } from "../../../ui/components/Found.js";
import { errorText } from "../../error-text.js";
import { fuzzyMatch, ranked } from "../../fuzzy.js";
import type { Signs } from "../../markdown/Field.js";
import { Avatar } from "../../parts/Avatar.js";
import { sendKey } from "../../parts/SendFrame.js";
import { TypeIcon } from "../../parts/TypeIcon.js";
import { onGitHub } from "../host.js";
import type { LinkSearch } from "./Links.js";
import "./mention.css";

type Team = Teammate[] | "reading" | { error: string };

/** Whom a comment can name. `team`: whether the team is read yet, or why it couldn't be. */
export type People = {
  all: Teammate[];
  team: "reading" | "read" | { error: string };
  /** They go by their logins, and a text can name anyone's: GitHub tells whoever stands after an `@`. */
  logins?: true;
  /** People already on the item (assigned, creator, commenters), used to break ties only when none was explicitly picked. */
  ownIds?: ReadonlySet<string>;
  /** Explicit picks made from the `@` list, keyed by lowercase display name -> person id. */
  picked?: ReadonlyMap<string, string>;
  /** Records an explicit pick from the `@` list. */
  pick?: (person: Teammate) => void;
};

/** Who is on the item: who made it, who has it, and who wrote in its discussion. */
function onItem(item: WorkItemDetails, comments: readonly ItemComment[]): Teammate[] {
  const people = [item.assigned, item.createdBy, ...comments.map((c) => c.author)].flatMap((p) =>
    p?.id
      ? [
          {
            id: p.id,
            name: onGitHub(item) ? p.id : p.name,
            ...(p.avatar && { avatar: p.avatar }),
            ...(p.email && { email: p.email }),
          },
        ]
      : [],
  );
  return people.filter((p, i) => people.findIndex((q) => q.id === p.id) === i);
}

const sameName = (a: Person, b: Person) => a.name.toLowerCase() === b.name.toLowerCase();

const hasSameName = (person: Person, people: readonly Person[]) =>
  people.some((other) => other.id !== person.id && sameName(person, other));

/** Who is on the item, then the rest of the team, which is read once `text` has an `@`. */
export function usePeople(
  item: WorkItemDetails | null,
  comments: readonly ItemComment[],
  text: string,
  items: Pick<ItemsBridge, "people">,
): People {
  const [read, setRead] = useState<{ of: string; team: Team } | null>(null);
  const [picked, setPicked] = useState<{ of: string; byName: Map<string, string> }>({ of: "", byName: new Map() });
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
  const pick = useCallback(
    (person: Teammate) => {
      setPicked((was) => {
        const next = was.of === of ? new Map(was.byName) : new Map<string, string>();
        next.set(person.name.toLowerCase(), person.id);
        return { of, byName: next };
      });
    },
    [of],
  );
  const own = item ? onItem(item, comments) : [];
  const ownIds = useMemo(() => new Set(own.map((p) => p.id)), [own]);
  const activePicked = picked.of === of ? picked.byName : new Map<string, string>();
  const team = read?.of === of ? read.team : "reading";
  const logins = item && onGitHub(item) ? ({ logins: true } as const) : {};
  if (!Array.isArray(team)) return { all: own, team, ...logins, ownIds, picked: activePicked, pick };
  const teamById = new Map(team.map((p) => [p.id, p]));
  const mergedOwn = own.map((o) => {
    const t = teamById.get(o.id);
    return t ? { ...o, ...(t.avatar && { avatar: t.avatar }), ...(t.email && { email: t.email }) } : o;
  });
  return {
    all: [...mergedOwn, ...team.filter((p) => !ownIds.has(p.id))],
    team: "read",
    ...logins,
    ownIds,
    picked: activePicked,
    pick,
  };
}

/** `text` with spaces for its code as GitHub reads it, where it tells nobody and links nothing. */
export const outsideGitHubCode = (text: string): string =>
  text.replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`/g, (code) => " ".repeat(code.length));

/** Every login or team after an `@` that GitHub tells of a text. It tells nobody named in code. A company's logins end in `_` and its name. */
export function loginsIn(text: string): Mention[] {
  return [
    ...outsideGitHubCode(text).matchAll(/(?<![\w@/.-])@([a-z\d](?:[-_]?[a-z\d]){0,38}(?:\/[a-z\d][\w-]*)?)(?![\w-])/gi),
  ].map((found) => ({
    ...{ id: found[1] ?? "", name: found[1] ?? "", at: found.index },
  }));
}

/** Whom `text` names, and whether that can still change as the team is read. */
export const namedIn = (text: string, people: People): { mentions: Mention[]; reading: boolean } =>
  people.logins
    ? { mentions: loginsIn(text), reading: false }
    : {
        mentions: mentionsIn(outsideCode(text), people.all, people.picked, people.ownIds),
        reading: text.includes("@") && people.team === "reading",
      };

// A name has a few words. The list draws the matches itself, so nothing is left to filter.
const AT: TriggerDefinition = { char: "@", spaces: 3, pattern: /\S/, filter: false };

/** One the list shows: its value is its sign and number, and `query` is what found it. */
type Listed = { value: string; label: string; linkable: Linkable; query: string };

const listed = (linkable: Linkable, query: string): Listed => ({
  value: `${linkable.sign}${linkable.id}`,
  label: String(linkable.id),
  linkable,
  query,
});

/** Opens the list of what `sign` links, with what its words or number find. */
const linkTrigger = (sign: "#" | "!", { find }: Pick<LinkSearch, "find">): TriggerDefinition => ({
  char: sign,
  spaces: 3,
  pattern: /\S/,
  items: async (query) => (await find(sign, query)).map((one) => listed(one, query)),
});

/** An item or a pull request in the list: what it is, its number and its title. */
function LinkRow({ value, label, linkable, query }: Listed) {
  const at = fuzzyMatch(query, [linkable.title])?.marks[0];
  return (
    <TriggerMenuItem value={value} label={label} className="kd-mention-row">
      {linkable.sign === "#" ? (
        <TypeIcon type={linkable.type} />
      ) : (
        <GitPullRequest size={14} role="img" aria-label="Pull request" />
      )}
      <span className="kd-mention-id">{value}</span>
      <span>
        <Found text={linkable.title} at={at} from={0} />
      </span>
    </TriggerMenuItem>
  );
}

const LISTS: Record<string, string> = { "@": "People", "#": "Work items", "!": "Pull requests" };
const LISTS_ON_GITHUB: Record<string, string> = { "@": "People", "#": "Issues and pull requests" };

/** Who `query` could mean, best first; closes once `query` uniquely matches one person's whole name. */
function suggested(query: string, people: readonly Teammate[]): Teammate[] {
  const typed = query.trim().toLowerCase();
  const exact = people.filter((p) => p.name.toLowerCase() === typed);
  if (exact.length === 1) return [];
  return ranked(people, query, (p) => (p.email ? `${p.name} ${p.email}` : p.name));
}

/** What `@`, `#` and `!` list around a field, or in `editor`. While a list is open, the arrows, ↵, ⇥ and Esc are its own. */
function Lists(props: {
  people: People;
  links: LinkSearch;
  editor?: TextEditorAdapter;
  onOpen?: (open: boolean) => void;
  /** The text may have a sign in it. */
  signed: boolean;
  children?: ReactNode;
}) {
  const { people, links, editor, onOpen, signed, children } = props;
  const { find } = links;
  const { logins } = people;
  // On GitHub a pull request is found by `#`, as an issue is.
  const triggers = useMemo(
    () => [AT, linkTrigger("#", { find }), ...(logins ? [] : [linkTrigger("!", { find })])],
    [find, logins],
  );
  const [sign, setSign] = useState("@");
  return (
    <TriggerMenu
      triggers={triggers}
      {...(editor && { editor })}
      onOpenChange={(open) => onOpen?.(open)}
      onQueryChange={(_, { trigger }) => setSign(trigger)}
      onSelect={(value, chosen) => {
        // Until the list has what was typed since, ↵ mustn't put what an earlier number or word found in its place.
        if ("query" in chosen.item && chosen.item.query !== chosen.match.query) {
          chosen.preventDefault();
          return;
        }
        if (chosen.match.trigger === "@") {
          const picked = people.all.find((p) => p.id === value);
          if (picked) people.pick?.(picked);
        }
      }}
    >
      {children}
      {signed && (
        <div className="kd-sr-only">
          <TriggerMenuStatus />
        </div>
      )}
      <TriggerMenuContent className="kd-mention" side="bottom" align="start" sideOffset={8}>
        <TriggerMenuList aria-label={(logins ? LISTS_ON_GITHUB : LISTS)[sign]}>
          {({ trigger, query, items }) =>
            trigger !== "@"
              ? (items as Listed[]).map((one) => <LinkRow key={one.value} {...one} />)
              : suggested(query, people.all).map((p) => {
                  const collides = hasSameName(p, people.all);
                  return (
                    <TriggerMenuItem key={p.id} value={p.id} label={p.name} className="kd-mention-row">
                      <Avatar name={p.name} avatar={p.avatar} />
                      <span className="kd-mention-person">
                        <span>
                          <Found text={p.name} at={fuzzyMatch(query, [p.name])?.marks[0]} from={0} />
                        </span>
                        {collides && p.email && <span className="kd-mention-email">{p.email}</span>}
                      </span>
                    </TriggerMenuItem>
                  );
                })
          }
        </TriggerMenuList>
      </TriggerMenuContent>
    </TriggerMenu>
  );
}

const SIGNS = /[@#!]/;

/** A comment's field as markdown, with its lists. */
function MentionField({ people, links, onKeyDown, ...field }: ComponentProps<typeof TriggerMenuInput> & Listing) {
  // A ref, not state: the menu's own key handler may close it before ours runs in the same event.
  const open = useRef(false);
  return (
    <Lists {...{ people, links }} signed={SIGNS.test(String(field.value))} onOpen={(next) => (open.current = next)}>
      <TriggerMenuInput
        {...field}
        onKeyDown={(e) => {
          if (open.current && !sendKey(e) && ["Escape", "Enter", "Tab"].includes(e.key)) e.preventDefault();
          onKeyDown?.(e);
        }}
      />
    </Lists>
  );
}

type Listing = { people: People; links: LinkSearch };

/** The lists of a comment's field in both ways it shows, and whom it marks as named. */
export const signsOf = ({ people, links }: Listing, text: string): Signs => ({
  input: (field) => <MentionField {...field} {...{ people, links }} />,
  lists: (editor) => <Lists {...{ people, links, editor }} signed={SIGNS.test(text)} />,
  marked: (said) => namedIn(said, people).mentions.map(({ at, name }) => ({ from: at, to: at + 1 + name.length })),
});

/** Why only people on the item can be named, once `text` may name someone; null when the team is read or on its way. */
const unreadTeam = (text: string, { team, logins }: People): string | null => {
  if (!text.includes("@") || typeof team !== "object") return null;
  return logins
    ? `Who is in the repository couldn't be read, so write a login in full: ${team.error}`
    : `Only people on the item can be named, since the team couldn't be read: ${team.error}`;
};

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
  const named = [
    ...new Set(
      mentions.map((m) => {
        const person = people.all.find((p) => p.id === m.id);
        return person && hasSameName(person, people.all) && person.email
          ? `@${m.name} (${person.email})`
          : `@${m.name}`;
      }),
    ),
  ];
  const ambiguous = people.logins
    ? []
    : ambiguousMentionsIn(outsideCode(text), people.all, people.picked, people.ownIds);
  const unread = unreadTeam(text, people);
  return (
    <>
      {named.length === 0 ? (
        "Nobody"
      ) : (
        <>
          <b>{new Intl.ListFormat("en").format(named)}</b>, who {named.length === 1 ? "gets" : "get"}{" "}
          {people.logins ? "a notification from GitHub" : "an email from Azure DevOps"}
        </>
      )}
      {ambiguous.map(({ name, count }) => (
        <span key={name}>
          . @{name} matches {count} people — pick one from the @ list
        </span>
      ))}
      {unread && `. ${unread}`}
    </>
  );
}
