import type { FeatureGroup } from "./feature.js";

export const SIDEBAR: FeatureGroup = {
  name: "Sidebar and workspaces",
  starts: async () => (await import("../../example/starts/sidebar.js")).starts,
  features: [
    {
      id: "workspaces",
      name: "Workspaces",
      does: "Sessions you keep together share a row, and are laid out as you left them when you come back.",
      wayIn: "The rows under WORKSPACES.",
      keys: "⌘1–9 · {leader} 1–9",
      shortcuts: ["Everywhere: Show workspace 1 to 9", "Space: Workspace 1 to 9"],
      line: ["session"],
      place: "session",
      demonstration: {
        from: "several workspaces",
        steps: [
          {
            says: "Each row under WORKSPACES is one workspace. The first keeps two sessions together.",
            does: [],
            shows: "group · 2",
          },
          {
            says: "⌘3 shows the third row, with its three sessions laid out as you left them.",
            does: [{ press: "⌘3" }],
            shows: { picked: "Stock count" },
          },
          {
            says: "{leader} 1 goes back to the first.",
            does: [{ press: "{leader} 1" }],
            shows: "Say why in the refund email",
          },
        ],
      },
    },
    {
      id: "session-above-or-below",
      name: "The session above or below",
      does: "Go through every session in the sidebar without the mouse, also those under a coordinator and in a group.",
      wayIn: "{window.sessionBelow} and {window.sessionAbove}, from anywhere in the window.",
      keys: "{window.sessionBelow} · {window.sessionAbove}",
      shortcuts: [
        "Everywhere: Show the session below, in the sidebar",
        "Everywhere: Show the session above, in the sidebar",
      ],
      place: "session",
      demonstration: {
        from: "several workspaces",
        steps: [
          {
            says: "The first row keeps two sessions together. {window.sessionBelow} shows the second of them.",
            does: [{ press: "{window.sessionBelow}" }],
            shows: "Plan how gift cards work",
          },
          {
            says: "Once more goes on to the next row.",
            does: [{ press: "{window.sessionBelow}" }],
            shows: "Retry webhooks that fail",
          },
          {
            says: "{window.sessionAbove} goes back up.",
            does: [{ press: "{window.sessionAbove}" }],
            shows: "Plan how gift cards work",
          },
        ],
      },
    },
    {
      id: "sessions-it-started",
      name: "What a session started",
      does: "The review a skill makes of a session's changes, and the session you hand off to, stand under it in one line each, a step in for each level. Folded, one that needs you still shows.",
      wayIn: "The rows under a session's in the sidebar, and the arrow on it that folds them.",
      keys: "← · → on the rows",
      place: "session",
      demonstration: {
        from: "what a session started",
        steps: [
          {
            says: "The review of a session stands under it, and so does the session it handed off to, with a review of its own.",
            does: [],
            shows: "Gift cards",
          },
          {
            says: "A click opens one, as on any row.",
            does: [{ click: "Gift cards", in: "Sessions" }],
            shows: "Plan how gift cards work",
          },
          {
            says: "The arrow folds them under its row, where one that needs you still shows.",
            does: [{ click: "Fold its sessions", in: "Sessions" }],
            shows: "Show its sessions",
          },
          {
            says: "Another click shows them all.",
            does: [{ click: "Show its sessions", in: "Sessions" }],
            shows: "Fold its sessions",
          },
        ],
      },
    },
    {
      id: "panes",
      name: "Panes side by side",
      does: "Several sessions in sight at once, beside and over each other, each pane with tabs of its own.",
      wayIn: "Drag a session onto a pane's edge or its middle.",
      place: "session",
      demonstration: {
        from: "three sessions",
        steps: [
          { says: "One session fills the view.", does: [], shows: "Say why in the refund email" },
          {
            says: "Drag another onto its right edge, or press V on its row, and they stand side by side.",
            does: [{ press: "{leader} {space.paneLeft} J V" }],
            shows: "2 panes",
          },
          {
            says: "Dropped on the middle of a pane it is a tab there. As a tab, in its row's right-click menu, does the same.",
            does: [{ menu: "Cart totals" }, { click: "Place in this workspace" }, { click: "As a tab" }],
            shows: "+2",
          },
        ],
      },
    },
    {
      id: "pane-keys",
      name: "Pane keys",
      does: "Move between panes, move a session to another, split one out or make them even.",
      wayIn: "{leader}, then W: a panel lists the keys that follow.",
      keys: "{leader} W, then H J K L · M · V · S · X · =",
      needs: "Vim keys on, and a session showing.",
      shortcuts: [
        "Space: Focus the pane on the left",
        "Space: Focus the pane on the right",
        "Space: Pane keys",
        "Space: Focus the pane that way",
        "Space: Move the session to that side of the layout",
        "Space: Move the session into the pane that way, as a tab",
        "Space: Split the pane's tab out to the right, or below",
        "Space: Move the session to a row of its own",
        "Space: Even out the pane sizes",
      ],
      settings: ["hlPanes"],
      place: "session",
      demonstration: {
        from: "several workspaces",
        steps: [
          { says: "Three sessions share this workspace.", does: [{ press: "⌘3" }], shows: { picked: "Stock count" } },
          {
            says: "{leader} W lists the keys for its panes.",
            does: [{ press: "{leader} W" }],
            shows: "The pane on the right",
          },
          { says: "L goes to the pane on the right.", does: [{ press: "L" }], shows: "Stock count +2" },
          {
            says: "{leader} W X gives that session a row of its own.",
            does: [{ press: "{leader} W X" }],
            shows: "2 panes",
          },
        ],
      },
    },
    {
      id: "place-a-session",
      name: "Place a session beside another",
      does: "Puts a session beside, below or as a tab of the one you are looking at.",
      wayIn: "Place in this workspace, in a session row's right-click menu.",
      keys: "V · S · T on a row",
      shortcuts: ["Everywhere: Place the sidebar's session beside, below or as a tab of the shown one"],
      place: "session",
      demonstration: {
        from: "three sessions",
        steps: [
          { says: "One session is in front of you.", does: [], shows: "Say why in the refund email" },
          {
            says: "Right-click another one's row, and pick Place in this workspace.",
            does: [{ menu: "Webhook retries" }, { click: "Place in this workspace" }],
            shows: "Below",
          },
          {
            says: "Below puts it under the one you were looking at. On its row, S does the same.",
            does: [{ click: "Below" }],
            shows: "2 panes",
          },
        ],
      },
    },
    {
      id: "maximize-a-pane",
      name: "Maximize a pane",
      does: "One pane fills the workspace until you restore it. The others go on meanwhile.",
      wayIn: "Maximize in the pane's tab strip.",
      keys: "{leader} W Z",
      needs: "A workspace with several panes.",
      shortcuts: ["Space: Maximize the pane, or restore it"],
      commands: ["maximize-pane"],
      line: ["maximize-pane"],
      place: "session",
      demonstration: {
        from: "several workspaces",
        steps: [
          {
            says: "Three sessions share this workspace.",
            does: [{ press: "⌘3" }],
            shows: "Maximize the Cart totals pane",
          },
          {
            says: "{leader} W Z, or Maximize in a pane's tab strip, has that pane fill the workspace. The others go on meanwhile.",
            does: [{ press: "{leader} W Z" }],
            shows: "Restore the Cart totals pane",
          },
          {
            says: "The same keys, or Esc, put the others back.",
            does: [{ press: "{leader} W Z" }],
            shows: "Maximize the Stock count pane",
          },
        ],
      },
    },
    {
      id: "fold-the-sidebar",
      name: "Fold the sidebar",
      does: "The sidebar becomes a rail of icons with a word for each session, and the view gets the room.",
      wayIn: "Fold sidebar in More, the menu at its foot, or drag its edge all the way in.",
      keys: "{window.sidebar} · {leader} {space.sidebar}",
      shortcuts: ["Everywhere: Fold the sidebar to a rail of icons, or unfold it", "Space: Fold or unfold the sidebar"],
      commands: ["sidebar"],
      line: ["sidebar"],
      place: "session",
      demonstration: {
        from: "several workspaces",
        steps: [
          { says: "The sidebar has a row for each workspace.", does: [], shows: "Workspaces" },
          {
            says: "{window.sidebar} folds it to a rail of icons, with a word for each session.",
            does: [{ press: "{window.sidebar}" }],
            shows: { gone: "Workspaces" },
          },
          {
            says: "{window.sidebar} again brings it back.",
            does: [{ press: "{window.sidebar}" }],
            shows: "Workspaces",
          },
        ],
      },
    },
    {
      id: "resize",
      name: "Resize the sidebar and panels",
      does: "Give any part more room. The sizes are kept.",
      wayIn: "Drag an edge; double-click it to put it back.",
      keys: "← → on a focused edge",
      place: "session",
      demonstration: {
        from: "three sessions",
        steps: [
          { says: "The sidebar's edge can be dragged, as can the edge of any panel.", does: [], shows: "Workspaces" },
          {
            says: "← and → on the focused edge do the same. All the way in, the sidebar becomes a rail.",
            does: [{ click: "Resize sidebar" }, { press: "← ← ← ←" }],
            shows: { gone: "Workspaces" },
          },
          {
            says: "A double-click on the edge puts it back.",
            does: [{ click: "Resize sidebar", twice: true }],
            shows: "Workspaces",
          },
        ],
      },
    },
    {
      id: "sort-workspaces",
      name: "Sort workspaces",
      does: "By where something last happened, or in your own order.",
      wayIn: "Sort, in the menu of the button at the WORKSPACES heading.",
      place: "session",
      demonstration: {
        from: "sessions at different times",
        steps: [
          { says: "The rows are in your own order.", does: [], shows: "Refund emails⌘1" },
          {
            says: "The button at WORKSPACES has the other order.",
            does: [{ click: "List view" }],
            shows: "Recent activity",
          },
          {
            says: "Recent activity puts the session where something last happened first.",
            does: [{ click: "Recent activity" }],
            shows: "Cart totals⌘1",
          },
        ],
      },
    },
    {
      id: "group-workspaces",
      name: "Group workspaces by project",
      does: "A heading for each repository, and one for a branch that several sessions share. They fold.",
      wayIn: "Group by, in the menu of the button at the WORKSPACES heading.",
      keys: "← → on a heading",
      place: "session",
      demonstration: {
        from: "sessions in two projects",
        steps: [
          { says: "Three workspaces, each with its repository.", does: [], shows: "Refund emails⌘1" },
          {
            says: "The button at WORKSPACES can group them.",
            does: [{ click: "List view" }],
            shows: "Group by",
          },
          {
            says: "Each project has a heading, and two sessions on one branch stand under it.",
            does: [{ click: "Project" }, { press: "Escape" }],
            shows: "refund-emails",
          },
          { says: "A click on a heading folds it.", does: [{ click: "shop-web" }], shows: "Cart totals⌘1" },
        ],
      },
    },
    {
      id: "groups-of-your-own",
      name: "Groups of your own",
      does: "Headings you make and name, over the workspaces you put under them, of any repository. They stay across launches.",
      wayIn: "Move to group, in a row's right-click menu. Then drag rows onto the group.",
      keys: "← → · ⌥↑ · ⌥↓ on a heading",
      place: "session",
      demonstration: {
        from: "three sessions",
        steps: [
          { says: "Three workspaces under no heading.", does: [], shows: "Cart totals" },
          {
            says: "A row's right-click menu can put it in a group.",
            does: [{ menu: "Cart totals" }, { click: "Move to group" }],
            shows: "New group…",
          },
          {
            says: "A new group has the workspace in it from the start, and you write its name where it stands.",
            does: [{ click: "New group…" }, { write: "Before release" }, { press: "Enter" }],
            shows: "Before release",
          },
          {
            says: "Right-click its heading to rename, move or remove it. Removing it closes nothing.",
            does: [{ menu: "Before release" }],
            shows: "Remove group",
          },
        ],
      },
    },
    {
      id: "show-some-workspaces",
      name: "Show only some workspaces",
      does: "Lists only the sessions that work, that have unsent changes or that need you. What needs you is always listed.",
      wayIn: "Show, in the menu of the button at the WORKSPACES heading.",
      place: "session",
      demonstration: {
        from: "sessions in two projects",
        steps: [
          {
            says: "The button at WORKSPACES picks what the list shows.",
            does: [{ click: "List view" }],
            shows: "Working",
          },
          {
            says: "Only those that work, those that need you and the one you have open are listed.",
            does: [{ click: "Working" }, { press: "Escape" }],
            shows: "Only working",
          },
          { says: "Press what it says to have all back.", does: [{ click: "Only working" }], shows: "Cart totals⌘3" },
        ],
      },
    },
    {
      id: "fold-idle-sessions",
      name: "Fold away idle sessions",
      does: "Those where nothing happened for a day stand under one line at the end of the list. Nothing is archived.",
      wayIn: "The line at the bottom of the sidebar's list, and Fold away idle for a day in the menu at WORKSPACES.",
      keys: "← → on the line",
      place: "session",
      demonstration: {
        from: "a session idle for days",
        steps: [
          {
            says: "One session has been idle for days, so it stands under a line.",
            does: [],
            shows: "1 idle for over a day",
          },
          {
            says: "A click opens the line, and another folds it.",
            does: [{ click: "1 idle for over a day" }],
            shows: "Cart totals⌘3",
          },
        ],
      },
    },
    {
      id: "clear-sessions",
      name: "Clear sessions",
      does: "Archive the sessions you are done with, all at once: finished ones, those you never used, and idle ones you tick. One that works, needs you, is pinned or has unsent changes is never listed.",
      wayIn:
        "Clear sessions, in the menu of the button at the WORKSPACES heading, and in the right-click menu of a session with others under it, then for only those.",
      commands: ["clear"],
      place: "session",
      demonstration: {
        from: "sessions you are done with",
        steps: [
          {
            says: "The button at WORKSPACES says how many you can clear at once.",
            does: [{ click: "List view" }],
            shows: "Clear sessions…",
          },
          {
            says: "What you are done with is ticked. One that is only idle isn't.",
            does: [{ click: "Clear sessions…" }],
            shows: "Never used",
          },
          {
            says: "↵ archives those ticked. History can reopen them.",
            does: [{ press: "↵" }],
            shows: { gone: "Webhook retries" },
          },
        ],
      },
    },
    {
      id: "order-workspaces",
      name: "Order workspaces by hand",
      does: "Put the rows in the order you like, by dragging or with keys. The order is kept.",
      wayIn: "Drag a row up or down the list, or Move up and Move down in its right-click menu.",
      keys: "⌥↑ · ⌥↓ on a row",
      shortcuts: ["Everywhere: Move the workspace up or down, on its row in the sidebar"],
      place: "session",
      demonstration: {
        from: "three sessions",
        steps: [
          { says: "Three workspaces, in the order they started.", does: [], shows: "Cart totals⌘3" },
          {
            says: "Right-click a row to move it. The menu shows the keys that do the same on the row in focus.",
            does: [{ menu: "Cart totals" }],
            shows: "Move up",
          },
          {
            says: "It goes one place up. Dragging the row takes it further at once.",
            does: [{ click: "Move up" }],
            shows: "Cart totals⌘2",
          },
        ],
      },
    },
    {
      id: "pin-a-workspace",
      name: "Pin a workspace",
      does: "A pinned row stays on top, so its number stays the same.",
      wayIn: "Pin workspace, in its row's right-click menu.",
      place: "session",
      demonstration: {
        from: "three sessions",
        steps: [
          { says: "Three workspaces, numbered from the top.", does: [], shows: "Refund emails⌘1" },
          { says: "Right-click a row to pin its workspace.", does: [{ menu: "Cart totals" }], shows: "Pin workspace" },
          {
            says: "It goes to the top and stays there, so ⌘1 is always this one.",
            does: [{ click: "Pin workspace" }],
            shows: "Cart totals⌘1",
          },
        ],
      },
    },
    {
      id: "step-into-a-workspace",
      name: "Step into a workspace",
      does: "Its sessions slide out beside the row, so you can open the one you want.",
      wayIn: "Point at a row that has several sessions.",
      keys: "L in · H out",
      needs: "A workspace with several sessions.",
      shortcuts: [
        "Everywhere: Step into a workspace's sessions in the sidebar, History's preview or Needs you's open card, or back out",
      ],
      place: "session",
      demonstration: {
        from: "several workspaces",
        steps: [
          { says: "The first row holds two sessions.", does: [], shows: "group · 2" },
          {
            says: "Point at it and they slide out beside it. L on the row steps in, and H steps back out.",
            does: [{ point: "Refund emails +1" }],
            shows: "Drag onto a pane to place it",
          },
          {
            says: "A click opens the one you want.",
            does: [{ click: "Gift cards", in: "Sessions" }],
            shows: "Gift cards +1",
          },
        ],
      },
    },
    {
      id: "work-left",
      name: "Files and commits left",
      does: "Counts the files not committed and the commits not pushed in each session's folder.",
      wayIn: "The path line of each row.",
      needs: "A git repository.",
      place: "session",
      demonstration: {
        from: "work not committed",
        steps: [
          {
            says: "The end of a row's path line counts what is left in its folder: here three files not committed, and two commits not pushed.",
            does: [],
            shows: "shop-web32",
          },
          {
            says: "Claude commits the files. Now only commits are left, for you to push.",
            does: [{ happens: "Claude commits" }],
            shows: "shop-web4",
          },
        ],
      },
    },
    {
      id: "changed-since-you-looked",
      name: "What changed since you looked",
      does: "The lines and turns since you last had the session in front of you, and how many sessions moved.",
      wayIn: "Under a row's status, and at the WORKSPACES heading.",
      place: "session",
      demonstration: {
        from: "changes since you looked",
        steps: [
          {
            says: "Two sessions went on while you were elsewhere, and the line under WORKSPACES says so.",
            does: [],
            shows: "2 moved since",
          },
          {
            says: "Each of their rows has the lines and turns since you last looked.",
            does: [],
            shows: "since you looked · 2 turns",
          },
          {
            says: "⌘2 shows one of them, with a button for only those changes.",
            does: [{ press: "⌘2" }],
            shows: "Diff since I looked",
          },
        ],
      },
    },
    {
      id: "merge-forecast",
      name: "Merge forecast",
      does: "Two sessions whose work would collide say so on their rows, with the file, before you merge.",
      wayIn: "“Would conflict with …” on a row; press it to see the file.",
      needs: "Two sessions in one repository, each in a checkout of its own.",
      place: "session",
      demonstration: {
        from: "two sessions on one file",
        steps: [
          {
            says: "Two sessions changed the same file, each on a branch of its own. Their rows say so before you merge.",
            does: [],
            shows: "Would conflict with Cart totals · total.ts",
          },
          {
            says: "Press the line to see the file in Review, in what this session changed since the two parted.",
            does: [{ click: "Would conflict with Cart totals" }],
            shows: { picked: "Since they parted" },
          },
        ],
      },
    },
    {
      id: "lands-on",
      name: "Lands on",
      does: "Says which branch a session's work goes into, for the forecast to compare with, or that it isn't merged anywhere.",
      wayIn: "Lands on, in a session row's right-click menu.",
      needs: "A session on a branch of its own.",
      place: "session",
      demonstration: {
        from: "a fix for a release",
        steps: [
          {
            says: "This fix goes into release/2.4, but its row compares it with main.",
            does: [],
            shows: "Would conflict with main since PR 214 · total.ts",
          },
          {
            says: "Right-click its row, and pick Lands on for the branches it can go into.",
            does: [{ menu: "Refund emails" }, { click: "Lands on" }],
            shows: "Another branch…",
          },
          {
            says: "Pick release/2.4, and the line about main goes. MoonVane keeps it for the branch.",
            does: [{ click: "release/2.4" }],
            shows: { gone: "Would conflict with main" },
          },
        ],
      },
    },
    {
      id: "right-click-menus",
      name: "Right-click menus",
      does: "Rows, tabs, files, diff lines, code blocks, cards and messages each have one.",
      wayIn: "Right-click, or focus it and press the key.",
      keys: "⇧F10 · Menu",
      shortcuts: ["Everywhere: Open the right-click menu for the focused row"],
      place: "session",
      demonstration: {
        from: "several workspaces",
        steps: [
          {
            says: "Right-click a session's row for what you can do with it. ⇧F10 opens the same menu on the focused row.",
            does: [{ menu: "Webhook retries" }],
            shows: "New session in this folder",
          },
          {
            says: "Each item shows its key, for the next time. Esc closes the menu.",
            does: [{ press: "Esc" }, { press: "⌘3" }],
            shows: { picked: "Stock count" },
          },
          {
            says: "A pane's tab has a menu too.",
            does: [{ menu: "Cart totals", in: "Sessions in this pane" }],
            shows: "New session in this folder",
          },
        ],
      },
    },
  ],
};
