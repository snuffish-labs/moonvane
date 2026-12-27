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
import { Linked, type Links } from "./linked.js";
import type { PullKey } from "./window/came-from.js";

/** The organizations the sign-in reaches: a link to any other opens outside the app. */
export const SignedIn = createContext<readonly string[]>([]);

/** What a text is written on. `onItem` opens another item from there; a pull request's opens over the window's links. */
type On = { item: WorkItemKey; onItem: (item: OpenItem) => void } | { pull: PullKey };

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

/** The work item or the pull request an address in Azure DevOps is of; null for any other address. */
export function targetOf(href: string): { kind: "item" | "pull"; organization: string; id: number } | null {
  if (!URL.canParse(href)) return null;
  const { origin, pathname } = new URL(href);
  if (origin !== "https://dev.azure.com") return null;
  const item = ITEM.exec(pathname);
  const [, organization, id] = item ?? PULL.exec(pathname) ?? [];
  if (organization === undefined) return null;
  return { kind: item ? "item" : "pull", organization, id: Number(id) };
}

/** What opens the address here; null when it opens outside the app, as one of what the text is written on does. */
function openerOf(href: string, on: On, links: Links, organizations: readonly string[]): (() => void) | null {
  const target = targetOf(href);
  if (!target || !organizations.includes(target.organization)) return null;
  const { kind, organization, id } = target;
  const from = "pull" in on ? on.pull : on.item;
  const its = "pull" in on ? "pull" : "item";
  if (kind === its && from.organization === organization && from.id === id) return null;
  const pull = "pull" in on ? on.pull : undefined;
  if (kind === "pull") return links.toPull({ organization, id }, pull, href);
  const item = { organization, id, title: "" };
  return "pull" in on ? () => links.onItem(item, pull, href) : () => on.onItem(item);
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
