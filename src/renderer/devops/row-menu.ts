import type { WorkItemKey } from "@moonvane/azure-devops/protocol";
import type { MenuAction, MenuTop } from "../../ui/components/Menu.js";
import { useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { sessionFor } from "./groups.js";
import { useClaude, useStart } from "./with-claude.js";

/** The item of a menu that copies a link; `onError` says why it couldn't. */
export const copyLink = (url: string, onError: (message: string) => void): MenuAction => ({
  label: "Copy link",
  onSelect: () => {
    if (!navigator.clipboard?.writeText) {
      onError("Couldn't copy the link: the clipboard isn't available.");
      return;
    }
    void navigator.clipboard
      .writeText(url)
      .catch((err: unknown) => onError(`Couldn't copy the link: ${errorText(err)}`));
  },
});

/** Builds the right-click context menu (`Open`, `Start with Claude`, `Move`, `Copy link`) for an item in one of Work's lists. */
export function useRowMenu(onError: (message: string) => void) {
  const { sessions } = useClaude();
  const start = useStart();
  const chips = useKeys();
  return (opts: {
    item: WorkItemKey & { url: string };
    /** Where it stands, which the menu's title says. */
    at: string;
    onOpen: () => void;
    /** Left out where an item can't be moved from its row. */
    onMove?: () => void;
    /** What only this row offers. */
    own?: readonly MenuAction[];
    /** Whether the key that starts a session does so on this row. */
    startKeyed?: boolean;
  }): { top: MenuTop; groups: readonly (readonly MenuAction[])[] } => {
    const { item, at, onOpen, onMove, own = [], startKeyed = true } = opts;
    const openSession = sessionFor(item, sessions);
    return {
      top: { kind: "title", title: `#${item.id}`, at },
      groups: [
        [
          { label: "Open", keys: "↵", onSelect: onOpen },
          {
            label: openSession ? "Go to the session" : "Start with Claude",
            ...(startKeyed && { keys: chips("devops.start") }),
            onSelect: () => start(item),
          },
          ...(onMove ? [{ label: "Move", keys: chips("devops.move"), onSelect: onMove }] : []),
        ],
        ...(own.length > 0 ? [own] : []),
        [copyLink(item.url, onError)],
      ],
    };
  };
}
