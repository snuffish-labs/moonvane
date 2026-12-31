import type { FeatureGroup } from "./feature.js";

const VIM = "Vim keys on. They are at first.";

export const FINDING: FeatureGroup = {
  name: "Finding things and the keyboard",
  starts: async () => (await import("../../example/starts/finding.js")).starts,
  features: [
    {
      id: "palette",
      name: "Palette",
      does: "One search over cards, sessions, surfaces, decisions, pull requests, work items, commands and settings.",
      wayIn: "The search in the title bar.",
      keys: "{window.palette} · ⇥ steps the tabs",
      shortcuts: ["Everywhere: Jump with the palette"],
      place: "palette",
      demonstration: {
        steps: [
          {
            says: "{window.palette} opens the palette over any view. What waits on you comes first.",
            does: [{ press: "{window.palette}" }],
            shows: "Jump to a card, a session",
          },
          {
            says: "Type a part of a name. Pull requests, work items and all else with “card” in it are left.",
            does: [{ write: "card" }],
            shows: { gone: "Order history: load more orders" },
          },
          {
            says: "⇥ goes through the tabs, which each leave one kind.",
            does: [{ press: "Tab" }],
            shows: { picked: "Pull requests" },
          },
          { says: "↵ opens the first one.", does: [{ press: "↵" }], shows: "0 of 3 viewed" },
        ],
      },
    },
    {
      id: "settings-in-the-palette",
      name: "Every setting in {window.palette}",
      does: "Type a setting's name, and Settings opens on its row.",
      wayIn: "A setting's name, in {window.palette}.",
      keys: "{window.palette}",
      place: "palette",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "{window.palette} finds settings too, not only sessions.",
            does: [{ press: "{window.palette}" }],
            shows: "Jump to a card, a session",
          },
          {
            says: "Type a part of a setting's name.",
            does: [{ write: "density" }],
            shows: { gone: "Order history: load more orders" },
          },
          {
            says: "↵ opens Settings on its row, where you change it.",
            does: [{ press: "↵" }],
            shows: "Compact fits more session rows",
          },
        ],
      },
    },
    {
      id: "back-and-forward",
      name: "Back and forward",
      does: "Goes through the views you have been on, as in a browser. What you wrote stays, and what is gone is skipped.",
      wayIn: "The arrows in the title bar, the side buttons of your mouse, or the keys.",
      keys: "⌃⌘← back · ⌃⌘→ forward",
      shortcuts: ["Everywhere: Go back to where you were, or forward again; the mouse's side buttons too"],
      ...{ commands: ["back", "forward"], line: ["back", "forward"] },
      place: "session",
      demonstration: {
        steps: [
          {
            says: "You leave a session to look something up in History.",
            does: [{ press: "{window.history}" }],
            shows: "Search titles, transcripts and handoffs",
          },
          {
            says: "⌃⌘← goes back to the session, as the mouse's back button does.",
            does: [{ press: "⌃⌘←" }],
            shows: { gone: "Search titles, transcripts and handoffs" },
          },
          {
            says: "⌃⌘→ goes forward to History again.",
            does: [{ press: "⌃⌘→" }],
            shows: "Search titles, transcripts and handoffs",
          },
        ],
      },
    },
    {
      id: "find-in-view",
      name: "Find in what you look at",
      does: "Marks every match in a conversation, a diff or an item, also in what is folded, and counts them.",
      wayIn: "The key in any view. Lists with a field of their own go to that.",
      keys: "{window.find} · ↵ next · ⇧↵ previous",
      shortcuts: [
        "Everywhere: Find in what you are looking at; ↵ goes to the next match, ⇧↵ to the previous one, Esc closes",
      ],
      place: "session",
      demonstration: {
        from: "a long answer",
        steps: [
          {
            says: "A conversation about webhooks.",
            does: [{ press: "⌘2" }],
            shows: "Why do some webhooks never arrive?",
          },
          {
            says: "{window.find} and a word mark every match, and the box counts them.",
            does: [{ press: "{window.find}" }, { write: "webhook" }],
            shows: "4 of 6",
          },
          { says: "↵ goes to the next one, and ⇧↵ to the one before.", does: [{ press: "↵" }], shows: "5 of 6" },
        ],
      },
    },
    {
      id: "history",
      name: "History",
      does: "Search the titles and words of every past session, its handoffs and its surfaces.",
      wayIn: "History in More, the menu at the foot of the sidebar.",
      keys: "{window.history} · {leader} {space.history}",
      shortcuts: [
        "Everywhere: Show History",
        "Everywhere: Continue a past session or handoff, in History",
        "Space: History",
      ],
      commands: ["history"],
      line: ["search", "history"],
      views: ["history"],
      place: "history",
      demonstration: {
        from: "past sessions",
        steps: [
          {
            says: "{window.history} opens History: every past session, the newest first. The picked one shows how it began and ended.",
            does: [{ press: "{window.history}" }],
            shows: "Take the docs screenshots again for the new theme.",
          },
          {
            says: "Search for words from a conversation, and the session they are in is found.",
            does: [{ press: "{window.find}" }, { write: "pins follow" }],
            shows: "the pins follow the scroll",
          },
        ],
      },
    },
    {
      id: "reopen-a-session",
      name: "Reopen a past session",
      does: "Go on in the same conversation, or in a new one from a copy of it. Archive hides one from the list.",
      wayIn: "The buttons beside a session in History.",
      keys: "↵ · ⌘↵ in a new one",
      place: "history",
      demonstration: {
        from: "past sessions",
        steps: [
          {
            says: "The picked session has its buttons on the right.",
            does: [{ press: "{window.history}" }],
            shows: "Continue in a new session",
          },
          {
            says: "↵ reopens it. The conversation goes on where it ended.",
            does: [{ press: "↵" }],
            shows: "Message Claude",
          },
        ],
      },
    },
    {
      id: "kept-worktrees",
      name: "Worktrees that stayed",
      does: "Lists the worktrees that archiving left behind, each with why: files not committed, or a program that runs.",
      wayIn: "Worktrees kept, over the list in History.",
      needs: "A worktree that stayed.",
      place: "history",
      noDemonstration: "It lists real folders on your disk, and the example has none.",
    },
    {
      id: "decisions",
      name: "Decisions",
      does: "Every surface you answered, found by what you picked, the options, why or your note.",
      wayIn: "Decisions, over the list in History.",
      needs: "A surface you have answered.",
      place: "history:decisions",
      demonstration: {
        from: "past decisions",
        steps: [
          {
            says: "Decisions in History has every surface you answered, with what you picked.",
            does: [{ press: "{window.history}" }, { click: "Decisions", in: "Show" }],
            shows: "Surface snapshot",
          },
          {
            says: "Search for anything you remember of it. Here it is why Claude recommended it.",
            does: [{ press: "{window.find}" }, { write: "look for it" }],
            shows: { gone: "How long a failed payment is tried again" },
          },
        ],
      },
    },
    {
      id: "copy-as-decision-record",
      name: "Copy as decision record",
      does: "Copies a decision as Markdown, for the folder where your repository keeps its own.",
      wayIn: "Beside a decision in History.",
      needs: "A surface you have answered.",
      place: "history:decisions",
      demonstration: {
        from: "past decisions",
        steps: [
          {
            says: "A decision, with what you picked and your note.",
            does: [{ press: "{window.history}" }, { click: "Decisions", in: "Show" }],
            shows: "Tell the customer that we try again.",
          },
          {
            says: "This copies it as Markdown. In your app it is on the clipboard then; the example leaves yours alone.",
            does: [{ click: "Copy as decision record" }],
            shows: "Copied. Paste it where your repository keeps its decisions.",
          },
        ],
      },
    },
    {
      id: "show-a-surface-again",
      name: "Show a past surface again",
      does: "Has Claude open a surface from an earlier session in a new one, or in the one you were in last.",
      wayIn: "Open in a new session, under a surface or a decision in History.",
      needs: "A session that showed a surface.",
      place: "history:decisions",
      demonstration: {
        from: "past decisions",
        steps: [
          {
            says: "Under a decision is the surface as Claude drew it then.",
            does: [{ press: "{window.history}" }, { click: "Decisions", in: "Show" }],
            shows: "Surface snapshot",
          },
          {
            says: "Open in a new session starts one that asks Claude to show it again.",
            does: [{ click: "Open in a new session" }],
            shows: "Show this surface again",
          },
          {
            says: "Claude shows it on the stage, and you go on from there.",
            does: [{ happens: "Claude shows it" }],
            shows: "Claude recommends For a day",
          },
        ],
      },
    },
    {
      id: "shortcuts-sheet",
      name: "Shortcuts sheet",
      does: "Every key, by where it works, with a search over them all.",
      wayIn: "“shortcuts” in {window.palette}, or the key outside a text field.",
      keys: "{window.shortcuts} · {leader} {space.shortcuts}",
      shortcuts: ["Everywhere: Show keyboard shortcuts", "Space: Every key"],
      commands: ["shortcuts"],
      line: ["shortcuts"],
      place: "shortcuts",
      demonstration: {
        steps: [
          {
            says: "{window.shortcuts} shows every key, by where it works.",
            does: [{ press: "{window.shortcuts}" }],
            shows: "Keyboard shortcuts",
          },
          {
            says: "Type what you want to do, and it looks in all of them at once.",
            does: [{ write: "light" }],
            shows: "Light or dark",
          },
        ],
      },
    },
    {
      id: "change-a-shortcut",
      name: "Change any shortcut",
      does: "Give a shortcut another key. It works at once, and its buttons and the shortcuts sheet show it. A key that another shortcut has is refused, and it says which one.",
      wayIn: "Settings › Keyboard.",
      place: "settings:keyboard",
      demonstration: {
        from: "your settings, with no key changed",
        steps: [
          {
            says: "Settings › Keyboard has every shortcut, under the names of the shortcuts sheet's tabs.",
            does: [{ click: "More" }, { click: "Settings", in: "More" }, { click: "Keyboard" }],
            shows: "Press a key's box to change it",
          },
          {
            says: "Press the box of Rename the session, and it waits for a key.",
            does: [{ click: "Session", in: "Keyboard" }, { click: "Rename the session:" }],
            shows: "Press the new key",
          },
          {
            says: "This one is taken. The row says by what, and waits for another.",
            does: [{ press: "{window.nextCard}" }],
            shows: "is taken",
          },
          {
            says: "F2 is free, so it renames the session from now on in this example.",
            does: [{ press: "F2" }],
            shows: "1 changed",
          },
          { says: "Esc goes back to the session.", does: [{ press: "Esc" }], shows: { gone: "1 changed" } },
          { says: "There, F2 opens the box for its name.", does: [{ press: "F2" }], shows: "Rename the session" },
        ],
      },
    },
    {
      id: "leader",
      name: "The {leader} panel",
      does: "Press it and wait: a panel lists the keys that can follow, for every view and the shown session.",
      wayIn: "The key outside a text field.",
      keys: "{leader}",
      needs: VIM,
      shortcuts: ["Everywhere: Show the keys that can follow, at the view's foot"],
      settings: ["leaderPause"],
      place: "settings:vim",
      demonstration: {
        steps: [
          {
            says: "You are in a view, and no text field has the keyboard.",
            does: [{ press: "{window.needsYou}" }],
            shows: "Your sessions",
          },
          {
            says: "Press {leader} and wait. The panel says what each key does next.",
            does: [{ press: "{leader}" }],
            shows: "What next?",
          },
          {
            says: "{space.history} goes to History. When you know the key, you needn't wait for the panel.",
            does: [{ press: "{space.history}" }],
            shows: "Search titles, transcripts and handoffs",
          },
        ],
      },
    },
    {
      id: "hints",
      name: "Hints",
      does: "Puts a letter on everything you can click. Type it to click.",
      wayIn: "The key outside a text field.",
      keys: "{hints}",
      needs: VIM,
      shortcuts: ["Everywhere: Label what you can click; type a label to click it"],
      settings: ["hintLetters"],
      place: "settings:vim",
      demonstration: {
        steps: [
          { says: "Needs you, with much to click.", does: [{ press: "{window.needsYou}" }], shows: "Your sessions" },
          { says: "{hints} puts letters on everything you can click.", does: [{ press: "{hints}" }], shows: "HINTS" },
          {
            says: "Type the letters on something to click it. Here they are those on Pull requests.",
            does: [{ hint: "Pull requests" }],
            shows: "Review Mikael's order history next.",
          },
        ],
      },
    },
    {
      id: "command-line",
      name: "Command line",
      does: "Run a command by a part of its name, or go to a session with “session” and its name.",
      wayIn: "The key outside a text field.",
      keys: "{command} · {leader} {space.command}",
      needs: VIM,
      shortcuts: ["Everywhere: Open the command line at the status bar", "Space: Command line"],
      place: "settings:vim",
      demonstration: {
        from: "at work",
        steps: [
          {
            says: "{command} opens a line at the bottom, with every command over it.",
            does: [{ press: "{window.needsYou} {command}" }],
            shows: "COMMAND",
          },
          {
            says: "“session” and a part of a session's name finds it.",
            does: [{ write: "session docs" }],
            shows: { gone: ":settings" },
          },
          { says: "↵ goes there.", does: [{ press: "↵" }], shows: "Take the docs screenshots again" },
        ],
      },
    },
    {
      id: "mode-chip",
      name: "Mode chip",
      does: "Says whether your keys type or act: INSERT, NORMAL, VISUAL, SPACE, HINTS, HELP or COMMAND.",
      wayIn: "The left end of the status bar.",
      needs: VIM,
      settings: ["modeChip"],
      place: "settings:vim",
      demonstration: {
        from: "at work",
        steps: [
          {
            says: "At the bottom left it says NORMAL: your keys act.",
            does: [{ press: "⌘3" }],
            shows: "Take the docs screenshots again",
          },
          {
            says: "{session.message} goes to the message box. It says INSERT now, and your keys type.",
            does: [{ press: "{session.message}" }],
            shows: "INSERT",
          },
          {
            says: "Esc leaves the box. After {leader} it says SPACE and waits for the next key.",
            does: [{ press: "Esc {leader}" }],
            shows: "SPACE",
          },
        ],
      },
    },
    {
      id: "list-keys",
      name: "List keys",
      does: "Go through any list without the mouse: the sidebar, History, Performance, pull requests and Work.",
      wayIn: "The keys in a list.",
      keys: "J K · gg G · ↵",
      needs: VIM,
      shortcuts: [
        "Everywhere: Move through the list: the sidebar, History, the Library, Performance, pull requests, Work, a turn's steps",
        "Everywhere: Go to the list's first or last row",
      ],
      settings: ["listWrap"],
      place: "settings:vim",
      demonstration: {
        from: "past sessions",
        steps: [
          {
            says: "History opens with its first row picked.",
            does: [{ press: "{window.history}" }],
            shows: "~/Projects/visual-companion · 24m",
          },
          { says: "J goes a row down, and K a row up.", does: [{ press: "J" }], shows: "~/dotfiles · 1h" },
          { says: "G with Shift goes to the last row.", does: [{ press: "⇧G" }], shows: "~/Projects/kladler · 5d" },
          {
            says: "G twice goes back to the first. ↵ opens the picked one.",
            does: [{ press: "G G" }],
            shows: "~/Projects/visual-companion · 24m",
          },
        ],
      },
    },
    {
      id: "earlier-messages",
      name: "What the status bar said",
      does: "Lists the messages that went by, the newest first.",
      wayIn: "Click the words in the status bar.",
      keys: "{leader} {space.earlier}",
      shortcuts: ["Space: Earlier messages"],
      commands: ["messages"],
      line: ["messages"],
      place: "session",
      demonstration: {
        from: "at work",
        steps: [
          {
            says: "{leader} W L asks for the pane on the right. There is none, and the status bar says so.",
            does: [{ press: "⌘3 {leader} W L" }],
            shows: "No pane that way",
          },
          {
            says: "Elsewhere the bar says something else.",
            does: [{ press: "{leader} {space.newSession}" }],
            shows: { gone: "No pane that way" },
          },
          {
            says: "{leader} {space.earlier}, or a click on the bar's words, lists what it said before, with the time.",
            does: [{ press: "{window.needsYou} {leader} {space.earlier}" }],
            shows: "No pane that way",
          },
        ],
      },
    },
    {
      id: "change-the-keys",
      name: "Change the Vim keys",
      does: "Bind the leader, the hints and the command line to other keys, add a way out of text fields, or turn them all off.",
      wayIn: "Settings › Vim.",
      settings: ["vimKeys", "leaveField", "leader", "command", "hints"],
      place: "settings:vim",
      demonstration: {
        from: "your settings, with no key changed",
        steps: [
          {
            says: "Settings › Vim has the keys that need no ⌘.",
            does: [{ click: "More" }, { click: "Settings", in: "More" }, { click: "Vim" }],
            shows: "Starts a two-key command",
          },
          {
            says: "Press a key's box, and it waits for a new one.",
            does: [{ click: "Leader key:" }],
            shows: "Press the new key",
          },
          {
            says: "It gets a comma, which is the leader from now on in this example.",
            does: [{ press: "," }],
            shows: { gone: "Press the new key" },
          },
          { says: "Back in a view, the comma opens the panel.", does: [{ press: "Esc ," }], shows: "What next?" },
        ],
      },
    },
  ],
};
