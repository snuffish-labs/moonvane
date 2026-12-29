// The folder in home's message box and its menu (board New-session-folders): where the session starts, and what else it
// may work in (#2375). A row starts there; the box at its left, or Space, adds its folder to the one it starts in.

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
import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import type { ShortcutId } from "../../shared/default-keys.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { isKey, useKeys } from "../bound-keys.js";
import { AlsoBox, FolderIcon, FolderWords, inFolders } from "./FolderRow.js";

/** Rows that get a number key (1–4) in the folder menu. */
const KEYED = 4;

/** The folders a session works in beside the one it starts in, and how the menu changes them. */
export type Others = {
  /** Whether it can have any: a coordinator gets its own on its page, and claude.ai clones one repository. */
  can: boolean;
  others: readonly string[];
  /** Folders to list after the recent ones: those picked in the system's picker, and any other one that is ticked. */
  more: readonly string[];
  /** Ticks a folder, or takes the tick off. */
  tick: (path: string) => void;
};

/** Whether what chose a row was on its box. */
const onBox = (event: Event | undefined) =>
  event?.target instanceof Element && event.target.closest(".kd-folder-box") !== null;

/** The folder in the message box, and its menu (⌘O): folders on 1–4, any other (⌘O again) and the CLI's. */
export function FolderMenu(props: {
  mac: boolean;
  folder: string | null;
  /** The folders it works in too, and whether it can. */
  works: Others;
  recent: readonly RecentFolder[];
  /** The button, which home's ⌘O presses. */
  button: RefObject<HTMLButtonElement | null>;
  onPick: (path: string) => void;
  onBrowse: () => void;
  onResume: () => void;
}) {
  const { mac, folder, recent, works, onBrowse, onResume } = props;
  const chips = useKeys(mac);
  // A pick goes on to the message, so the closing menu leaves the focus alone; Esc goes back to where it was.
  const [went, setWent] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) setWent(false);
  }, [open]);
  const onPick = (path: string) => {
    setWent(true);
    props.onPick(path);
  };
  const others = folder === null || !works.can ? null : works.others;
  const rest = [...new Set([...recent.map((f) => f.path), ...works.more])].filter((path) => path !== folder);
  // As they stand in the menu, so a number is its row's.
  const keyed = [...(folder === null ? [] : [folder]), ...rest].slice(0, KEYED);
  // The menu chooses a row on Space as on Enter, once it knows the Space isn't in a name being typed.
  const spaceDown = useRef(false);
  // The menu is over the window, whose own keys these would be too.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    const is = (id: ShortcutId) => isKey(e.nativeEvent, id, mac);
    const at = e.metaKey || e.ctrlKey || e.altKey ? undefined : keyed[Number(e.key) - 1];
    const act = is("home.folder") ? onBrowse : is("home.resume") ? onResume : at && (() => onPick(at));
    if (!act) return;
    e.preventDefault();
    setOpen(false);
    act();
  };
  const chip = (path: string) => {
    const at = keyed.indexOf(path);
    return at < 0 ? <span className="kd-home-unkeyed" /> : <Kbd keys={String(at + 1)} />;
  };
  const words = (path: string) => (
    <>
      <FolderWords path={path} />
      <span className="kd-home-gap" />
      <span className="kd-folder-start">Start here</span>
      {chip(path)}
    </>
  );
  const rows = rest.map((path) => {
    const shown = { className: "kd-ctx-item", value: path, title: path };
    if (!others)
      return (
        <MenuItem key={path} {...shown} onSelect={() => onPick(path)}>
          <FolderIcon />
          {words(path)}
        </MenuItem>
      );
    const on = others.includes(path);
    return (
      <MenuCheckboxItem
        key={path}
        {...shown}
        checked={on}
        onCheckedChange={(_, { event }) => {
          // Ticking leaves the menu open, for the next one.
          if (onBox(event) || spaceDown.current) return works.tick(path);
          setOpen(false);
          onPick(path);
        }}
      >
        <AlsoBox on={on} />
        {words(path)}
      </MenuCheckboxItem>
    );
  });
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        ref={props.button}
        className="kd-button kd-home-folder"
        data-variant="secondary"
        title={folder === null ? undefined : [folder, ...(others ?? [])].join("\n")}
      >
        <FolderIcon />
        <span>{folder ? inFolders(folder, others ?? []) : "Choose folder…"}</span>
        <Kbd keys={chips("home.folder")} />
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-home-folders"
        aria-label="Folder"
        align="start"
        sideOffset={4}
        finalFocus={went ? "none" : "trigger"}
        onKeyDownCapture={(e) => {
          spaceDown.current = e.key === " ";
        }}
        onKeyUp={() => {
          spaceDown.current = false;
        }}
        onKeyDown={onKeyDown}
      >
        {folder !== null && (
          <MenuGroup>
            <MenuGroupLabel className="kd-folder-heading">Works in</MenuGroupLabel>
            <MenuItem className="kd-ctx-item" value={folder} title={folder} onSelect={() => onPick(folder)}>
              <FolderIcon />
              <FolderWords path={folder} />
              <span className="kd-home-gap" />
              <span className="kd-folder-starts">starts here</span>
              {chip(folder)}
            </MenuItem>
          </MenuGroup>
        )}
        {rows.length > 0 && (
          <MenuGroup>
            {folder !== null && (
              <MenuGroupLabel className="kd-folder-heading">
                {others ? "Also works in" : "Other folders"}
              </MenuGroupLabel>
            )}
            {rows}
          </MenuGroup>
        )}
        {(folder !== null || rows.length > 0) && <MenuSeparator className="kd-ctx-rule" />}
        <MenuItem className="kd-ctx-item" value="browse" onSelect={onBrowse}>
          <span>Choose another folder…</span>
          <Kbd keys={chips("home.folder")} />
        </MenuItem>
        <MenuItem className="kd-ctx-item" value="resume" onSelect={onResume}>
          <span>Resume a CLI session…</span>
          <Kbd keys={chips("home.resume")} />
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
