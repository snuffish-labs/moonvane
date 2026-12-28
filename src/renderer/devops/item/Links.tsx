// Linking items by `#` and pull requests by `!` in a comment on a work item (board item-link): what the field's list
// finds, and what the sheet says is linked.

import {
  type Link,
  type LinkAsk,
  type Linkable,
  type Mention,
  outsideCode,
  type Reference,
  referencesIn,
  type WorkItemKey,
} from "@moonvane/azure-devops/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { errorText } from "../../error-text.js";
import { ranked } from "../../fuzzy.js";
import { onGitHub } from "../host.js";
import { outsideGitHubCode } from "./Mention.js";

/** As many as are worth going through with the arrows. */
const LISTED = 20;
/** How long typing rests before a sheet asks what a number is. */
const REST = 250;

/** What is sent of whom a comment names and what it links. GitHub reads both in the text itself. */
export const marksFor = (item: WorkItemKey, mentions: Mention[], links: Link[]) =>
  onGitHub(item) ? { mentions: [] } : { mentions, ...(links.length > 0 && { links }) };

/** Finds what a sign and `query` may mean, best first. */
export type LinkSearch = {
  find: (sign: LinkAsk["sign"], query: string) => Promise<Linkable[]>;
  /** Why the last search failed; null when it didn't. */
  error: string | null;
};

type Items = Pick<ItemsBridge, "linkables">;

export function useLinkSearch(item: WorkItemKey | null, items: Items): LinkSearch {
  const { organization, id } = item ?? {};
  const [error, setError] = useState<string | null>(null);
  // Read once: Azure DevOps can't look for pull requests by words, so typing on finds them here.
  const newest = useRef<{ of: string; pulls: Promise<Linkable[]> } | null>(null);
  const find = useCallback(
    async (sign: LinkAsk["sign"], query: string) => {
      const words = query.trim();
      // A sign alone may be only a "!", and after a number comes the rest of the sentence.
      if (organization === undefined || id === undefined || !words || /^\d+\s/.test(query)) return [];
      const ask = (what: string) => items.linkables({ organization, id }, { sign, query: what });
      const pulls = () => {
        const of = `${organization}/${id}`;
        if (newest.current?.of !== of) newest.current = { of, pulls: ask("") };
        return newest.current.pulls;
      };
      try {
        let found = sign === "#" || /^\d+$/.test(words) ? await ask(words) : [];
        // A number that is none may still start one, or be in a title.
        if (sign === "!" && found.length === 0) found = ranked(await pulls(), words, (p) => `${p.id} ${p.title}`);
        setError(null);
        return found.slice(0, LISTED);
      } catch (err) {
        newest.current = null;
        setError(errorText(err));
        return [];
      }
    },
    [items, organization, id],
  );
  return { find, error };
}

/** Says so under the field when the list couldn't be read. */
export const UnreadLinks = ({ error }: Pick<LinkSearch, "error">) =>
  error && (
    <p className="kd-write-by" role="status">
      Items and pull requests couldn't be looked up: {error}
    </p>
  );

type Read = Linkable | "none" | { error: string };

/** A number in a comment, and what it is; undefined until that is read. */
type Numbered = Reference & { is: Read | undefined };

const nameOf = ({ sign, id }: Pick<Reference, "sign" | "id">) => `${sign}${id}`;

/** What the numbers in `text` link, as the sheet shows it before it is sent. */
export function useLinks(item: WorkItemKey, text: string, mentions: readonly Mention[], items: Items) {
  const { organization, id } = item;
  const [read, setRead] = useState<ReadonlyMap<string, Read>>(new Map());
  const references = referencesIn(onGitHub(item) ? outsideGitHubCode(text) : outsideCode(text), mentions);
  const asked = [...new Set(references.map(nameOf))].filter((name) => !read.has(name)).join(" ");
  useEffect(() => {
    if (!asked) return;
    let current = true;
    const look = async (name: string): Promise<[string, Read]> => {
      const [sign, query] = [name.startsWith("#") ? "#" : "!", name.slice(1)] as const;
      try {
        const found = await items.linkables({ organization, id }, { sign, query });
        return [name, found.find((one) => one.id === Number(query)) ?? "none"];
      } catch (err) {
        return [name, { error: errorText(err) }];
      }
    };
    const rest = setTimeout(async () => {
      const now = await Promise.all(asked.split(" ").map(look));
      if (current) setRead((was) => new Map([...was, ...now]));
    }, REST);
    return () => {
      current = false;
      clearTimeout(rest);
    };
  }, [asked, items, organization, id]);
  const numbered: Numbered[] = references.map((r) => ({ ...r, is: read.get(nameOf(r)) }));
  const links = numbered.flatMap(({ at, is }): Link[] => {
    if (!is || is === "none" || "error" in is) return [];
    const { title: _, ...to } = is;
    if (to.sign === "!") return [{ at, ...to }];
    return [{ at, sign: to.sign, id: to.id, project: to.project }];
  });
  return { numbered, links, reading: asked !== "" };
}

function Said({ one }: { one: Numbered }) {
  const name = nameOf(one);
  if (!one.is) return `Reading what ${name} is…`;
  if (one.is === "none")
    return `${name} isn't ${one.sign === "#" ? "an item" : "a pull request"} here, so it stays text`;
  if ("error" in one.is) return `${name} couldn't be read, so it stays text: ${one.is.error}`;
  return (
    <>
      <b>{name}</b> {one.is.title}
    </>
  );
}

/** What a comment links, a line each; nothing when it has no numbers. */
export function Linked({ numbered }: { numbered: readonly Numbered[] }) {
  const once = numbered.filter((one, i) => numbered.findIndex((other) => nameOf(other) === nameOf(one)) === i);
  if (once.length === 0) return null;
  return (
    <>
      <dt>Links</dt>
      <dd>
        {once.map((one) => (
          <div key={nameOf(one)}>
            <Said one={one} />
          </div>
        ))}
      </dd>
    </>
  );
}
