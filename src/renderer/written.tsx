// Links that someone wrote in a description or a discussion (issue 1811): one to a work item or a pull request that
// MoonVane can show opens here, as those of `linked.tsx` do, and any other opens outside the app.

import type { WorkItemKey } from "@moonvane/azure-devops/protocol";
import {
  type AnchorHTMLAttributes,
  createContext,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { OpenItem } from "./devops/item/WorkItemPage.js";
import { Linked, type Links, type Within } from "./linked.js";
import type { LinkPlace, PullKey } from "./window/came-from.js";

/** The organizations the sign-in reaches: a link to any other opens outside the app. */
export const SignedIn = createContext<readonly string[]>([]);

/**
 * What a text is written on. `onItem` opens another item from there; a pull request's opens over the window's links. In
 * a `list` you aren't on what the text is about, so a link to that opens too; it says what the text is within.
 */
type On = { item: WorkItemKey; onItem: (item: OpenItem) => void } | { pull: PullKey } | { list: Within };

/** `back`: the address of the link you came back to, until it has had the focus. */
const Written = createContext<{ on: On; back: RefObject<string | null> } | null>(null);

/** Around texts whose links may open here. `on` is null for a text that only shows what you are about to send. */
export function WrittenOn(props: { on: On | null; back?: number | string | null; children: ReactNode }) {
  const { on, back, children } = props;
  const to = useRef(typeof back === "string" ? back : null);
  return <Written value={on && { on, back: to }}>{children}</Written>;
}

/** The address of the written link you came back to, for what folds it away; null once it has had the focus. */
export const useWrittenBack = (): string | null => useContext(Written)?.back.current ?? null;

const ITEM = /^\/([^/]+)\/(?:[^/]+\/)?_workitems\/edit\/([1-9]\d{0,9})\/?$/i;
const PULL = /^\/([^/]+)\/(?:[^/]+\/)?_git\/[^/]+\/pullrequest\/([1-9]\d{0,9})\/?$/i;

/** An organization's own host, its older address. The whole host must match, so that no other site can pass for it. */
const OLD_HOST = /^([a-z\d-]+)\.visualstudio\.com$/;

/** An address's path as `dev.azure.com` has it, with the organization first; null when it isn't in Azure DevOps. */
function pathOf({ protocol, host, pathname }: URL): string | null {
  if (protocol !== "https:") return null;
  if (host === "dev.azure.com") return pathname;
  const [, organization] = OLD_HOST.exec(host) ?? [];
  // Older addresses may name the collection before the project.
  return organization ? `/${organization}${pathname.replace(/^\/DefaultCollection(?=\/)/i, "")}` : null;
}

/** A pull request on GitHub, also its files, where a comment on them can be linked to. */
const GITHUB_PULL = /^\/([^/]+)\/([^/]+)\/pull\/([1-9]\d{0,9})(?:\/(?:files|changes))?\/?$/;

/** An issue on GitHub, or a pull request by an issue's address: the two share their numbers. */
const GITHUB_ISSUE = /^\/([^/]+)\/([^/]+)\/issues\/([1-9]\d{0,9})\/?$/;

/** The one comment a pull request's address on GitHub is of. A comment's number there has outgrown ten digits. */
const GITHUB_COMMENT = /^#(?:issuecomment-|discussion_r|r)([1-9]\d{0,14})$/;

/** The comment or the file in a pull request that an address is of. Whether there is such a one, the review finds out. */
function placeIn(query: URLSearchParams): LinkPlace | null {
  const thread = query.get("discussionId") ?? "";
  if (/^[1-9]\d{0,9}$/.test(thread)) return { thread: Number(thread) };
  const path = query.get("_a") === "files" && query.get("path")?.replace(/^\//, "");
  // A folder's may end with a slash.
  return path && !path.endsWith("/") ? { path } : null;
}

/** `repository`: by its name on GitHub, where `organization` is its owner. */
type Target = {
  kind: "item" | "pull" | "issue";
  organization: string;
  repository?: string;
  id: number;
  place?: LinkPlace;
};

/** The pull request or the issue an address on GitHub is of; null for any other page there. */
function onGitHubOf({ pathname, hash }: URL): Target | null {
  const issue = GITHUB_ISSUE.exec(pathname);
  const [, organization, repository, id] = issue ?? GITHUB_PULL.exec(pathname) ?? [];
  if (organization === undefined || repository === undefined) return null;
  const [, comment] = GITHUB_COMMENT.exec(hash) ?? [];
  const place = comment === undefined ? {} : { place: { thread: Number(comment) } };
  return { kind: issue ? "issue" : "pull", organization, repository, id: Number(id), ...place };
}

/** The work item or the pull request an address in Azure DevOps or on GitHub is of; null for any other address. */
export function targetOf(href: string): Target | null {
  if (!URL.canParse(href)) return null;
  const url = new URL(href);
  if (url.origin === "https://github.com") return onGitHubOf(url);
  const path = pathOf(url);
  if (path === null) return null;
  const item = ITEM.exec(path);
  const [, organization, id] = item ?? PULL.exec(path) ?? [];
  if (organization === undefined) return null;
  const place = item ? null : placeIn(url.searchParams);
  return { kind: item ? "item" : "pull", organization, id: Number(id), ...(place && { place }) };
}

/** What opens the address here; null when it opens outside the app, as one of what the text is written on does. */
function openerOf(href: string, on: On, links: Links, organizations: readonly string[]): (() => void) | null {
  const target = targetOf(href);
  if (!target) return null;
  const { kind, id, place = null, repository } = target;
  const pull = "pull" in on ? on.pull : undefined;
  const toItem = (item: OpenItem) => {
    if (!("item" in on)) return () => links.onItem(item, pull, href);
    const itself = on.item.organization === item.organization && on.item.id === item.id;
    return itself ? null : () => on.onItem({ ...item, link: href });
  };
  // The inbox has only repositories you track, so it says which are yours to open.
  if (repository !== undefined) {
    const open = links.toPull({ organization: target.organization, repository, id, place }, pull, href);
    const issue = kind === "issue" ? links.issueOf(`${target.organization}/${repository}`, id) : null;
    return issue ? toItem(issue) : open;
  }
  // Azure DevOps ignores case in it. From here on it is spelled as the sign-in has it, as everything read is.
  const organization = organizations.find((one) => one.toLowerCase() === target.organization.toLowerCase());
  if (organization === undefined) return null;
  if (kind === "pull") return links.toPull({ organization, id, place }, pull, href);
  return toItem({ organization, id, title: "" });
}

/** A link in a text. With a modifier key it opens outside the app, wherever it leads. */
export function WrittenLink({ href = "", ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  const at = useContext(Written);
  const links = useContext(Linked);
  const organizations = useContext(SignedIn);
  const open = at && links && openerOf(href, at.on, links, organizations);
  const link = useRef<HTMLAnchorElement>(null);
  const [back] = useState(() => at?.back.current === href);
  useEffect(() => {
    if (!back || at?.back.current !== href) return;
    at.back.current = null;
    // A link in a closed fold can't take the focus.
    for (let fold = link.current?.closest("details"); fold; fold = fold.parentElement?.closest("details"))
      fold.open = true;
    link.current?.focus();
  }, [back, at, href]);
  const onClick = (e: MouseEvent) => {
    if (!open || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    open();
  };
  return (
    <a
      {...rest}
      ref={link}
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      data-here={open ? "" : undefined}
      data-view-focus={back || undefined}
      onClick={onClick}
    />
  );
}

const withinOf = (on: On): Within => ("item" in on ? on.item : "pull" in on ? on.pull : on.list);

/** A bare number in a text: a link to what it is of, or only the number where that can't be told. */
export function WrittenNumber({ sign, number, children }: { sign?: string; number?: string; children?: ReactNode }) {
  const at = useContext(Written);
  const links = useContext(Linked);
  const said = { sign: sign === "!" ? ("!" as const) : ("#" as const), id: Number(number) };
  const href = at && links?.addressOf(said, withinOf(at.on));
  return href ? <WrittenLink href={href}>{children}</WrittenLink> : children;
}
