// Links between pull requests and work items (issue 1805): one MoonVane can show opens here, and Esc there comes back.
// Any other opens in Azure DevOps or on GitHub, and says so with ↗.

import type { Reference, WorkItemKey } from "@moonvane/azure-devops/protocol";
import { createContext, type ReactNode, type Ref, useContext } from "react";
import type { OpenItem } from "./devops/item/WorkItemPage.js";
import type { LinkPlace, PullKey } from "./window/came-from.js";
import type { To } from "./window/route.js";
import "./linked.css";

/** Where a text is written, which says what a bare number in it is of. */
export type Within = Pick<WorkItemKey, "organization"> | PullKey;

export type Links = {
  /** `on`: the pull request the link stands on, if it stands on one. `written`: its address, where a text holds it. */
  onItem: (item: OpenItem, on?: PullKey, written?: string) => void;
  /**
   * Opens a pull request; null for one that isn't in the inbox, such as an abandoned one, and for `on` itself. An
   * address in a text doesn't have the repository's id: Azure DevOps numbers pull requests across the organization, and
   * one on GitHub has the `repository`'s name. `place`: what in it the address is of.
   */
  toPull: (
    pull: Omit<PullKey, "repositoryId"> & Partial<PullKey> & { repository?: string; place?: LinkPlace | null },
    on?: PullKey,
    written?: string,
  ) => (() => void) | null;
  /** An issue on GitHub that Work has, by its `owner/repository`; null for any other, which could be a pull request. */
  issueOf: (repository: string, id: number) => OpenItem | null;
  /**
   * The address of what `#12` or `!12` means in a text that is written `within` an organization, an issue's
   * `owner/repository` or a pull request; null when that can't be told.
   */
  addressOf: (number: Pick<Reference, "sign" | "id">, within: Within) => string | null;
  onBack: (to: To) => void;
  /** The pull request, by key, that Esc over a link has just come back to: only then its review is as it was left. */
  returned?: string | undefined;
  /** The work item you came back from, or the address of the written link you followed: that link gets the focus. */
  backFrom?: number | string | null;
};

/** Null outside the window, as in the gallery, where every link goes to the browser. */
export const Linked = createContext<Links | null>(null);

/**
 * The organizations the sign-in reaches: a link that someone wrote to any other opens outside the app. It is here and
 * not in `written.tsx`, so that the window's first paint doesn't load what draws those links.
 */
export const SignedIn = createContext<readonly string[]>([]);

function Way(props: {
  open: (() => void) | null;
  url: string;
  focus?: Ref<HTMLButtonElement>;
  /** You came back to it, so the view it is in opens with the focus on it. */
  back?: boolean;
  children: ReactNode;
}) {
  const { open, url, focus, back, children } = props;
  if (open)
    return (
      <button ref={focus} type="button" className="kd-linked" data-view-focus={back || undefined} onClick={open}>
        {children}
      </button>
    );
  return (
    <a className="kd-linked" href={url} target="_blank" rel="noreferrer noopener">
      {children} ↗
    </a>
  );
}

/** A linked work item. `on`: the pull request it stands on. */
export function ItemLink(props: {
  item: WorkItemKey & { title: string | null };
  url: string;
  on?: PullKey;
  children: ReactNode;
}) {
  const { item, url, on, children } = props;
  const links = useContext(Linked);
  const { organization, id, title } = item;
  return (
    <Way
      url={url}
      back={links?.backFrom === id}
      open={links && (() => links.onItem({ organization, id, title: title ?? "" }, on))}
    >
      {children}
    </Way>
  );
}

/** A linked pull request. `focus`: gets its button, where it opens here. */
export function PullLink(props: { pull: PullKey; url: string; focus?: Ref<HTMLButtonElement>; children: ReactNode }) {
  const { pull, ...rest } = props;
  return <Way open={useContext(Linked)?.toPull(pull) ?? null} {...rest} />;
}
