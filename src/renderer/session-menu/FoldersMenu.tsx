// The folders a running session works in, in a menu beside the session menu (board ST-folders, #2375): the one it started
// in, which stays, and a box for each other one.

import type { RecentFolder } from "@moonvane/core/protocol";
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { useState } from "react";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { AlsoBox, FolderIcon, FolderWords, inFolders } from "../home/FolderRow.js";

export function FoldersMenu(props: {
  session: { id: string; cwd: string; folders?: string[] };
  onError: (message: string) => void;
}) {
  const { session, onError } = props;
  const [recent, setRecent] = useState<RecentFolder[]>([]);
  // What was asked for last, until main says so too: a second tick right after the first has to keep that one.
  const [asked, setAsked] = useState<string[] | null>(null);
  const others = asked ?? session.folders ?? [];
  // One that is ticked off stays in the menu while it is open, to tick again.
  const [listed, setListed] = useState<string[]>([]);
  const rows = [...new Set([...recent.map((f) => f.path), ...listed, ...others])].filter((p) => p !== session.cwd);
  const read = () => {
    setListed(others);
    bridge()
      .recentFolders()
      .then(setRecent, (err: unknown) => onError(`Couldn't read recent folders: ${errorText(err)}`));
  };
  const change = (next: string[]) => {
    setAsked(next);
    bridge()
      .setFolders(session.id, next)
      .catch((err: unknown) => onError(`Couldn't change the session's folders: ${errorText(err)}`))
      .finally(() => setAsked((now) => (now === next ? null : now)));
  };
  const browse = () =>
    void bridge()
      .pickFolder()
      .then(
        (picked) => {
          if (picked && picked !== session.cwd && !others.includes(picked)) change([...others, picked]);
        },
        (err: unknown) => onError(`Couldn't choose a folder: ${errorText(err)}`),
      );
  return (
    <Menu onOpenChange={(open) => open && read()}>
      <MenuTrigger className="kd-session-menu-item" title={[session.cwd, ...others].join("\n")}>
        <span>Works in</span>
        <span className="kd-session-menu-hint">{inFolders(session.cwd, others)}</span>
        <span aria-hidden="true">›</span>
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-home-folders"
        aria-label="Works in"
        side="left"
        align="end"
        sideOffset={8}
        // The menu is over the window, whose own keys these would be too.
        onKeyDown={(e) => {
          if (!(e.metaKey || e.ctrlKey || e.altKey)) e.stopPropagation();
        }}
      >
        <MenuGroup>
          <MenuGroupLabel className="kd-folder-heading">Works in</MenuGroupLabel>
          <div className="kd-ctx-item" title={session.cwd}>
            <FolderIcon />
            <FolderWords path={session.cwd} />
            <span className="kd-home-gap" />
            <span className="kd-folder-starts">started here</span>
          </div>
        </MenuGroup>
        {rows.length > 0 && (
          <MenuGroup>
            <MenuGroupLabel className="kd-folder-heading">Also works in</MenuGroupLabel>
            {rows.map((path) => (
              <MenuCheckboxItem
                key={path}
                className="kd-ctx-item"
                value={path}
                title={path}
                checked={others.includes(path)}
                onCheckedChange={(on) => change(on ? [...others, path] : others.filter((one) => one !== path))}
              >
                <AlsoBox on={others.includes(path)} />
                <FolderWords path={path} />
                <span className="kd-home-gap" />
              </MenuCheckboxItem>
            ))}
          </MenuGroup>
        )}
        <MenuSeparator className="kd-ctx-rule" />
        <MenuItem className="kd-ctx-item" value="browse" onSelect={browse}>
          <span>Choose another folder…</span>
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
