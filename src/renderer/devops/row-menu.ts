import type { WorkItemKey } from "@moonvane/azure-devops/protocol";
import type { MenuAction, MenuTop } from "../../ui/components/Menu.js";
import { errorText } from "../error-text.js";
import { sessionFor } from "./groups.js";
import { useClaude, useStart } from "./with-claude.js";

/** Builds the right-click context menu (`Open`, `Start with Claude`, `Move`, `Copy link`) for a DevOps list row. */
export function useRowMenu(onError: (message: string) => void) {
  const { sessions } = useClaude();
  const start = useStart();
  return (opts: {
    item: WorkItemKey & { state: string; url: string };
    onOpen: () => void;
    onMove: () => void;
  }): { top: MenuTop; groups: readonly (readonly MenuAction[])[] } => {
    const { item, onOpen, onMove } = opts;
    const openSession = sessionFor(item, sessions);
    return {
      top: { kind: "title", title: `#${item.id}`, at: item.state },
      groups: [
        [
          { label: "Open", keys: "↵", onSelect: onOpen },
          {
            label: openSession ? "Go to the session" : "Start with Claude",
            keys: "S",
            onSelect: () => start(item),
          },
          { label: "Move", keys: "M", onSelect: onMove },
        ],
        [
          {
            label: "Copy link",
            onSelect: () => {
              if (!navigator.clipboard?.writeText) {
                onError("Couldn't copy the link: the clipboard isn't available.");
                return;
              }
              void navigator.clipboard
                .writeText(item.url)
                .catch((err: unknown) => onError(`Couldn't copy the link: ${errorText(err)}`));
            },
          },
        ],
      ],
    };
  };
}
