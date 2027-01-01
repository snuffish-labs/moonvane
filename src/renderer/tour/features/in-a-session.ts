import type { FeatureGroup } from "./feature.js";

export const IN_A_SESSION: FeatureGroup = {
  name: "In a session",
  starts: async () => (await import("../../example/starts/in-a-session.js")).starts,
  features: [
    {
      id: "two-sides",
      name: "The conversation in two sides",
      does: "Your words stand at the left and what Claude did at the right, one row per turn.",
      wayIn: "Any session in the sidebar.",
      views: ["session"],
      place: "session",
      demonstration: {
        from: "a day of turns",
        steps: [
          {
            says: "Your words stand at the left. What Claude does and answers stands at the right, one row per turn.",
            does: [],
            shows: "The new test fails on order 10482",
          },
          {
            says: "Click a turn from before to see all of it, with your words still beside what came of them.",
            does: [{ click: "Write a failing test for it" }],
            shows: "Fold this turn",
          },
        ],
      },
    },
    {
      id: "receipt",
      name: "What a turn did",
      does: "Each turn says what it changed, ran, asked and read. Every step, with all that came back, is a click away.",
      wayIn: "Under each turn.",
      keys: "J / K next or previous step · {steps.nextFailure} next failure",
      shortcuts: ["Session: Go to the next step that failed, in a turn's steps"],
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          {
            says: "Under what Claude answered is what the turn changed, ran, asked and read.",
            does: [],
            shows: "Changed 5 files",
          },
          {
            says: "Click a file or a command to see what changed or what came back, right at its row.",
            does: [{ click: "npm test -- cart refund" }],
            shows: "61 passed (61)",
          },
          {
            says: "All steps opens every one in the order they happened, with all that the picked one did beside it.",
            does: [{ click: "All steps" }],
            shows: "What this turn did",
          },
        ],
      },
    },
    {
      id: "checklist",
      name: "Checklist and choices",
      does: "Work in several steps has a list on top of the turn that follows it. Beside it are the choices Claude made for you.",
      wayIn: "On top of a turn, by itself, when the work takes three steps or more.",
      place: "session",
      demonstration: {
        from: "Claude keeps a checklist",
        steps: [
          {
            says: "When the work takes several steps, Claude lists them on top of the turn: what is done, under way and left.",
            does: [],
            shows: "4 of 8",
          },
          {
            says: "The list follows the work.",
            does: [{ happens: "The refund screen is done" }],
            shows: "5 of 8",
          },
          {
            says: "Beside it is what Claude chose for you, and what it chose that over. Write to it if you want the other.",
            does: [],
            shows: "Orders already paid keep their old receipts",
          },
          {
            says: "Once all of it is done the list folds. Show all 8 opens it.",
            does: [{ happens: "All of it is done" }, { click: "Show all 8" }],
            shows: "Fold the list",
          },
        ],
      },
    },
    {
      id: "message-box",
      name: "Message box",
      does: "Write to Claude, and bring back what you sent before with the arrow up.",
      wayIn: "The foot of a session.",
      keys: "{session.message} · {leader} {space.message} · ↵ sends · ↑ ↓ earlier messages",
      shortcuts: [
        "Session: Send the message",
        "Session: Step through messages you sent",
        "Session: Focus the message box",
        "Space: Message box",
      ],
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          { says: "The message box stands at the foot of the session.", does: [], shows: "Message Claude" },
          {
            says: "{session.message} goes to it, and ↑ brings back what you sent last.",
            does: [{ press: "{session.message} ↑" }],
            shows: "Check every place that shows money",
          },
          {
            says: "Write something else instead.",
            does: [{ write: "Does the refund email add up too?" }],
            shows: "Does the refund email add up too?",
          },
          {
            says: "↵ sends it, and Claude answers.",
            does: [{ press: "↵" }, { happens: "Claude answers" }],
            shows: "so its VAT adds up too.",
          },
        ],
      },
    },
    {
      id: "slash-commands",
      name: "Slash commands",
      does: "Lists Claude Code's commands and your skills as you type.",
      wayIn: "/ anywhere in the message box, in a session and on New session.",
      keys: "/",
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          { says: "The message box stands at the foot of the session.", does: [], shows: "Message Claude" },
          {
            says: "/ in it lists Claude Code's commands and your skills.",
            does: [{ press: "{session.message}" }, { write: "/" }],
            shows: "Sum up the conversation to free context",
          },
          {
            says: "Go on typing to find one. A few of its letters are enough.",
            does: [{ write: "/rn" }],
            shows: { picked: "/release-notes" },
          },
          {
            says: "Tab writes it in the box. Add what it needs, and ↵ sends it.",
            does: [{ press: "Tab" }, { write: "/release-notes 2.4" }],
            shows: "/release-notes 2.4",
          },
        ],
      },
    },
    {
      id: "name-a-file",
      name: "Name a file with @",
      does: "Finds a file or folder in the session's folder by a few letters, the ones Claude changed first. Claude reads what you name.",
      wayIn: "@ in the message box, in a session and on New session.",
      keys: "@",
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          { says: "The message box stands at the foot of the session.", does: [], shows: "Message Claude" },
          {
            says: "@ and a few letters list the files they could mean. Those Claude changed here come first.",
            does: [{ press: "{session.message}" }, { write: "Does @tot" }],
            shows: "RefundTotals.tsx",
          },
          {
            says: "Tab writes the first one's path in the box. Go on with your message.",
            does: [{ press: "Tab" }],
            shows: "Does @src/cart/total.ts",
          },
        ],
      },
    },
    {
      id: "shell-command",
      name: "Run a command in your own shell",
      does: "Runs in the session's folder and shows what it printed. Claude can read it too.",
      wayIn: "! and the command, in the message box.",
      keys: "!",
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          { says: "The message box stands at the foot of the session.", does: [], shows: "Message Claude" },
          {
            says: "Start with ! and it turns into your own shell.",
            does: [{ press: "{session.message}" }, { write: "! git status --short" }],
            shows: "Shell mode.",
          },
          {
            says: "↵ runs it in the session's folder. What it printed stands under your words, and Claude can read it.",
            does: [{ press: "↵" }, { happens: "The command has run" }],
            shows: "M src/cart/total.ts",
          },
        ],
      },
    },
    {
      id: "attach-files",
      name: "Attach files",
      does: "A file goes to Claude by its path, as a chip in the message box that you can take off again.",
      wayIn: "Attach files under the message box, or drop or paste a file on it.",
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          {
            says: "Attach files stands under the message box. You can also drop or paste a file on it.",
            does: [],
            shows: "Attach files",
          },
          {
            says: "In your app it opens the file picker. Here it answers with orders.csv, which waits as a chip.",
            does: [{ happens: "The file picker answers" }],
            shows: "orders.csv",
          },
          {
            says: "Write what it is for. Claude gets the file's path with your message.",
            does: [{ press: "{session.message}" }, { write: "Check these orders too." }],
            shows: "Check these orders too.",
          },
        ],
      },
    },
    {
      id: "draw-on-an-image",
      name: "Draw on a pasted image",
      does: "Paste a picture, then mark on it what you mean. Claude gets the drawn one.",
      wayIn: "Paste an image in the message box and click it.",
      keys: "⌘V · P pen · A arrow · ⌘↵ done",
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          {
            says: "You have a picture to show Claude. Here it is a made-up receipt.",
            does: [],
            shows: "Message Claude",
          },
          {
            says: "⌘V puts it in the message box. Click it, and it opens to draw on.",
            does: [
              { press: "{session.message}" },
              { happens: "You paste a picture" },
              { click: "View Pasted image 1" },
            ],
            shows: "Pen",
          },
          {
            says: "A picks the arrow. Draw one to what you mean.",
            does: [{ press: "A" }, { happens: "You draw an arrow" }],
            shows: { picked: "Arrow" },
          },
          {
            says: "⌘↵ puts the drawn picture in the message, for Claude to see.",
            does: [{ press: "⌘↵" }],
            shows: { gone: "Pen" },
          },
          {
            says: "Write what you mean by it, and both go to Claude.",
            does: [{ press: "{session.message}" }, { write: "This total is one öre too high." }],
            shows: "This total is one öre too high.",
          },
        ],
      },
    },
    {
      id: "queue-a-message",
      name: "Queue a message",
      does: "What you send while Claude works, or while Claude Code starts, waits over the message box. Send now puts it in the running turn and closes what waits for you, Delete drops it.",
      wayIn: "Send a message during a turn.",
      place: "session",
      demonstration: {
        from: "Claude works",
        steps: [
          // The sidebar says Working before the chat is there to hear the next step's key.
          { says: "Claude is at work in this session.", does: [], shows: "Message Claude" },
          {
            says: "What you send now waits over the message box, until Claude is done.",
            does: [{ press: "{session.message}" }, { write: "Keep the refund test as it is." }, { press: "↵" }],
            shows: "Queued, goes in when Claude finishes",
          },
          {
            says: "Send now puts it in the running turn, and Claude takes it in.",
            does: [{ click: "Send now" }, { happens: "Claude reads it" }],
            shows: "add one for discounts beside it.",
          },
        ],
      },
    },
    {
      id: "stop-claude",
      name: "Stop Claude",
      does: "Ends the turn where it is. What Claude did so far stays.",
      wayIn: "Stop, under your words while Claude works.",
      keys: "{session.stop}",
      shortcuts: ["Session: Stop Claude"],
      place: "session",
      demonstration: {
        from: "Claude works",
        steps: [
          // The sidebar says Working before the chat is there to hear the next step's key.
          { says: "Claude is at work. Stop stands under your words.", does: [], shows: "Stop" },
          {
            says: "{session.stop} ends the turn. What Claude did so far stays.",
            does: [{ press: "{session.stop}" }, { happens: "The turn ends" }],
            shows: "You stopped",
          },
        ],
      },
    },
    {
      id: "rewind",
      name: "Rewind to here",
      does: "Takes a message and all after it out of the conversation, and puts its text back in the message box. When files have changed since, it asks which of them go back too. Copy stands beside it.",
      wayIn: "Point at one of your messages, or right-click it.",
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          { says: "The last message asked for a lot at once.", does: [], shows: "The order total is now rounded once" },
          {
            says: "Point at it, and Rewind to here and Copy show under it.",
            does: [{ point: "1 more paragraph" }],
            shows: "Rewind to here",
          },
          {
            says: "Files have changed since, so it asks which go back too. The one you changed yourself has no tick.",
            does: [{ click: "Rewind to here" }],
            shows: "Put the files back too?",
          },
          {
            says: "The files go back, and your message and Claude's answer go out. Your words are in the message box again.",
            does: [{ click: "Rewind and put 2 back" }, { happens: "The session goes back" }],
            shows: "Check every place that shows money",
          },
        ],
      },
    },
    {
      id: "remove-a-turn",
      name: "Remove a turn",
      does: "Takes one turn out of the conversation and out of what Claude knows, and keeps those after it. Files it changed stay as they are.",
      wayIn: "Right-click a turn's row, or your message in it.",
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          {
            says: "Right-click a turn you no longer want Claude to go by.",
            does: [{ menu: "Write a failing test" }],
            shows: "Remove this turn",
          },
          {
            says: "It asks first, and says what stays.",
            does: [{ click: "Remove this turn" }],
            shows: "Claude forgets it",
          },
          {
            says: "Until your next message, Put back brings the turn back.",
            does: [{ click: "Remove" }, { happens: "The turn is removed" }],
            shows: "Turn removed",
          },
          {
            says: "Claude then knows it again.",
            does: [{ click: "Put back" }, { happens: "The turn is back" }],
            shows: "The new test fails on order 10482",
          },
        ],
      },
    },
    {
      id: "note-on-text",
      name: "Note on selected text",
      does: "Quote a part of the conversation and write what you think of it. Notes go with your next message, or by themselves.",
      wayIn: "Select text in a turn, then Note.",
      keys: "{session.note} · ↵ adds it · ⌘↵ sends it now",
      shortcuts: [
        "Session: Write a note on the text selected in the chat",
        "Session: Attach the note to the message",
        "Session: Send the note now, by itself",
      ],
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          {
            says: "Claude is done, and you have something to say about a part of the answer.",
            does: [],
            shows: "Stripe amounts are untouched.",
          },
          {
            says: "Select it, and {session.note} opens a note on it.",
            does: [{ select: "Stripe amounts are untouched." }, { press: "{session.note}" }],
            shows: "Cancel",
          },
          {
            says: "Write what you think, and ↵ adds it to your next message, with what it is about.",
            does: [{ write: "Add a test that keeps them so." }, { press: "↵" }],
            shows: "Add a test that keeps them so.",
          },
        ],
      },
    },
    {
      id: "folded-turns",
      name: "Folded older turns",
      does: "An older turn is one line that says how it went. Jump to latest brings you back to the newest.",
      wayIn: "Click a folded turn; Jump to latest shows over the message box when a turn ends below the ones you read.",
      place: "session",
      demonstration: {
        from: "a day of turns",
        steps: [
          {
            says: "Each older turn is one line, with how it went.",
            does: [],
            shows: "The new test fails on order 10482",
          },
          {
            says: "Click one to open it, and again to fold it.",
            does: [{ click: "Type the money amounts" }],
            shows: "Fold this turn",
          },
          {
            says: "Claude is done meanwhile, and you stay where you are.",
            does: [{ happens: "The turn ends" }],
            shows: "Jump to latest",
          },
          { says: "Jump to latest goes to the new answer.", does: [{ click: "Jump to latest" }], shows: "/ commands" },
        ],
      },
    },
    {
      id: "waiting-band",
      name: "What waits on you, in the session",
      does: "An approval, a question or a folder to trust stands over the message box until you answer, wherever you scroll. What you write instead denies an approval and closes a question.",
      wayIn: "Shows by itself when Claude asks.",
      keys: "⌘↵ allows",
      shortcuts: ["Session: Allow what the card over the message box asks, also while you write"],
      place: "session",
      demonstration: {
        from: "Claude works",
        steps: [
          { says: "Claude is at work in this session.", does: [], shows: "Working" },
          {
            says: "It asks to push. The question stands over the message box, wherever you scroll.",
            does: [{ happens: "Claude asks" }],
            shows: "git push -u origin cart-rounding",
          },
          {
            says: "⌘↵ allows it, also while you write, and Claude goes on.",
            does: [{ press: "⌘↵" }, { happens: "Claude goes on" }],
            shows: "The branch is pushed.",
          },
        ],
      },
    },
    {
      id: "always-allow",
      name: "Allow a kind of call for good",
      does: "Always on an approval lets later calls of that kind go without one, in every session in the repository. For a command you pick how much it covers.",
      wayIn: "Always on an approval. Settings › Permissions changes it or takes it back.",
      place: "session",
      demonstration: {
        from: "Claude works",
        steps: [
          {
            says: "Claude asks to push. The card says what Always would allow, and for how long.",
            does: [{ happens: "Claude asks" }],
            shows: "until you remove it in Settings",
          },
          {
            says: "Press Always, and Claude goes on. The next push of a session's own branch doesn't ask.",
            does: [{ click: "Always" }, { happens: "Claude goes on" }],
            shows: "The branch is pushed.",
          },
        ],
      },
    },
    {
      id: "model-effort-mode",
      name: "Model, effort and mode",
      does: "Change them for this session only. Reset to my settings takes them back.",
      wayIn: "The session menu, at the right end of the status bar.",
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          {
            says: "The right end of the status bar says which model the session runs, and opens its menu.",
            does: [{ click: "Model, effort and mode" }],
            shows: "Reset to my settings",
          },
          {
            says: "Pick Sonnet 5 for this session only.",
            does: [{ click: "Sonnet 5" }, { happens: "The session takes the model" }],
            shows: "Sonnet 5 · high",
          },
          {
            says: "Accept edits lets Claude change files without asking. The status bar says so.",
            does: [{ click: "Accept edits" }, { happens: "The session takes the mode" }],
            shows: "Sonnet 5 · high · Accept edits",
          },
        ],
      },
    },
    {
      id: "compact-context",
      name: "Compact context",
      does: "Has Claude Code sum up the conversation, so there is room to go on. The chat says so while it runs.",
      wayIn: "The session menu.",
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          {
            says: "The conversation fills 21% of what Claude can keep in mind.",
            does: [{ click: "Model, effort and mode" }],
            shows: "Compact context",
          },
          {
            says: "Compact context has Claude Code sum it up. Now it fills 2%, and a row in the chat has the summary.",
            does: [{ click: "Compact context" }, { happens: "Claude Code sums it up" }],
            shows: "24k · 2%",
          },
        ],
      },
    },
    {
      id: "compacted-row",
      name: "What Claude goes on from",
      does: "Where a conversation was compacted, a row opens the summary Claude goes on from. What came before stays above it.",
      wayIn: "Click Compacted in a session's chat.",
      place: "session",
      demonstration: {
        from: "it was compacted",
        steps: [
          {
            says: "Claude Code summed the conversation up here. Your earlier turns are still above.",
            does: [],
            shows: "142k tokens became 18k",
          },
          {
            says: "Click the row to read the summary.",
            does: [{ click: "Compacted" }],
            shows: "What Claude goes on from",
          },
          {
            says: "Click it again to fold it.",
            does: [{ click: "Fold the summary" }],
            shows: "Claude goes on from a summary",
          },
        ],
      },
    },
    {
      id: "rename-done-archive",
      name: "Rename, mark done, archive",
      does: "Give a session a name of your own, say that it is finished, or take it out of the sidebar, which asks first while Claude works. History can reopen it.",
      wayIn: "The session menu, or a session row's right-click menu.",
      keys: "{session.rename} · {session.done} · {session.archive}",
      shortcuts: [
        "Session: Rename the session",
        "Session: Mark the session done, or not done",
        "Session: Archive the session",
        "Session: Stop the turn and archive, when Archive asks",
        "Session: Archive or go to a terminal once the turn ends, when asked",
        "Session: Keep the session, when Archive asks",
      ],
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          { says: "The session is called Cart total rounding.", does: [], shows: "Cart total rounding" },
          {
            says: "{session.rename} opens a box for a name of your own.",
            does: [{ press: "{session.rename}" }],
            shows: "Rename the session",
          },
          {
            says: "Write one, and ↵ gives it to the session.",
            does: [{ write: "VAT that adds up" }, { press: "↵" }],
            shows: "VAT that adds up",
          },
          {
            says: "{session.done} marks it done. Its row says so, and whether tests ran.",
            does: [{ press: "{session.done}" }],
            shows: "tests ran after the last edit",
          },
          {
            says: "{session.archive} takes it out of the sidebar. History can reopen it.",
            does: [{ press: "{session.archive}" }],
            shows: "Archived VAT that adds up.",
          },
        ],
      },
    },
    {
      id: "back-to-cli",
      name: "Back to CLI",
      does: "Copies the command that goes on with the conversation in a terminal, and archives the session here.",
      wayIn: "The session menu, or a session row's right-click menu.",
      keys: "{session.terminal}",
      shortcuts: ["Session: Go on with the session in a terminal"],
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          {
            says: "You want to go on with this session in a terminal.",
            does: [],
            shows: "The order total is now rounded once",
          },
          {
            says: "{session.terminal} copies the command for that and archives the session here. The example leaves your clipboard alone.",
            does: [{ press: "{session.terminal}" }],
            shows: "Paste it in a terminal to go on there.",
          },
        ],
      },
    },
    {
      id: "context-meter",
      name: "Context meter",
      does: "Says how full the conversation is, with a mark where Claude Code compacts by itself, and lists what fills it.",
      wayIn: "Click Context over the session. The session menu's button at the status bar has the percent too.",
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          {
            says: "Context on top says how full the conversation is. The mark is where Claude Code compacts by itself.",
            does: [],
            shows: "210k · 21%",
          },
          {
            says: "Claude read a lot, and now it is nearly there.",
            does: [{ happens: "Claude reads a lot" }],
            shows: "780k · 78%",
          },
          {
            says: "Click it to see what fills it, such as what each tool gave back.",
            does: [{ click: "Context 780k · 78%" }],
            shows: "What tools gave back",
          },
        ],
      },
    },
    {
      id: "subagents",
      name: "Subagents",
      does: "Each one Claude starts says what it does and what it came to, and can be stopped by itself.",
      wayIn: "The rows under Asked in a turn; the pane beside the chat lists them all.",
      keys: "{session.subagents} · {leader} {space.subagents} · {subagents.stop} stops all",
      shortcuts: [
        "Session: Show the subagents",
        "Session: Stop every running subagent, in the subagents pane",
        "Session: Go back to every subagent, in the subagents pane",
        "Session: Go to what a subagent waits for, in the subagents pane",
        "Session: Close the subagents pane",
        "Space: Subagents",
      ],
      place: "session",
      demonstration: {
        from: "two subagents",
        steps: [
          { says: "Claude has two subagents at work beside it.", does: [], shows: "1 more subagent running" },
          {
            says: "{session.subagents} lists them beside the chat, with what each does now.",
            does: [{ press: "{session.subagents}" }],
            shows: "2 work",
          },
          {
            says: "Open one to read every step it takes.",
            does: [{ click: "Check that refunds" }],
            shows: "Refunds read the lines from the order",
          },
          {
            says: "A click on a step quotes it in a note to Claude about this agent.",
            does: [{ click: "Quote Refunds read the lines", in: "Subagents" }],
            shows: "quoted",
          },
          {
            says: "Stop ends this one. Claude and the other one go on.",
            does: [{ click: "Stop", in: "Subagents" }, { happens: "It has stopped" }],
            shows: "stopped after",
          },
        ],
      },
    },
    {
      id: "running-app",
      name: "The running app",
      does: "Starts your project's own server and shows its page beside the chat, so you see what Claude changed. Claude can look at it, use it and read its console too. Only addresses on this computer open there.",
      wayIn: "App in the title bar, beside Review.",
      keys: "{session.app} · {leader} {space.app}",
      shortcuts: ["Session: Show the running app beside the chat, or put it away", "Space: The running app"],
      commands: ["app"],
      line: ["app"],
      place: "session",
      demonstration: {
        from: "a shop you can start",
        steps: [
          {
            says: "{session.app} lists the servers your project names in .claude/launch.json.",
            does: [{ press: "{session.app}" }],
            shows: "npm run dev",
          },
          {
            says: "Start runs one of them. Its page opens once it answers.",
            does: [{ click: "Start: web", in: "Servers" }],
            shows: "Runs on localhost:5173",
          },
          {
            says: "See the page as on a phone, a tablet or a wide screen.",
            does: [{ click: "Screen size" }, { click: "Phone", in: "Screen size" }],
            shows: "Phone",
          },
          {
            says: "Stop ends the server and closes the page.",
            does: [{ click: "Stop" }],
            shows: "npm run dev",
          },
        ],
      },
    },
    {
      id: "other-app",
      name: "Let Claude use another app",
      does: "Claude opens, sees, clicks and types in an app on your computer, such as one you built and want tested. You allow each app by name, and its window shows beside the chat while Claude works in it: a picture on a Mac, and what it holds in words on Linux.",
      wayIn: 'Ask Claude for it in a message, such as "Try it in Calculator".',
      keys: "⌃⌥⎋ stops Claude, from any program",
      needs:
        "On a Mac, MoonVane installed as an app and two permissions that macOS asks for. On Linux, a desktop that gives MoonVane the key that stops Claude, such as GNOME 48 or later.",
      place: "session",
      demonstration: {
        from: "Claude tests an app",
        steps: [
          {
            says: "Claude wants to work out the total in Calculator. The card names the app and says what you allow.",
            does: [{ happens: "Claude asks for Calculator" }],
            shows: "Let Claude use Calculator?",
          },
          {
            says: "Allow it, and the app's window shows beside the chat, with a ring where Claude clicks.",
            does: [{ click: "Allow" }, { happens: "Claude uses it" }],
            shows: "clicks %",
          },
          {
            says: "Stop ends Claude's turn. ⌃⌥⎋ does the same while you are in another program.",
            does: [{ click: "Stop", in: "Surface stage" }],
            shows: "no longer uses Calculator",
          },
        ],
      },
    },
    {
      id: "share-an-apps-picture",
      name: "See the app live on Linux",
      does: "While Claude uses another app, share its window and see it live beside the chat, in place of what Claude reads in it. It shows only when that is surely the window Claude uses. Claude doesn't get the picture.",
      wayIn: "Share its picture, above what Claude reads in the app.",
      needs: "GNOME, as other desktops don't say which window you picked, and GStreamer with its PipeWire part.",
      place: "session",
      noDemonstration:
        "The desktop itself asks which window you share, outside MoonVane's, so the Tour can't play it here.",
    },
    {
      id: "aside",
      name: "Ask on the side",
      does: "Ask about the session without a turn in it: the answer stays out of the conversation, and Claude goes on with its work. Ask more about it there, put it in your message, or move it beside the chat, where all you asked on the side stands.",
      wayIn: "Ask on the side in the message box, or /btw and your question.",
      keys: "⌥↵",
      shortcuts: ["Session: Ask on the side, outside the conversation", "Session: Close what you asked on the side"],
      place: "session",
      demonstration: {
        from: "Claude works",
        steps: [
          {
            says: "Claude works, and you wonder about something. Write it, and press ⌥↵ instead of ↵.",
            // A click waits for the message box. {session.message} does nothing before the chat is there.
            does: [{ click: "Message Claude" }, { write: "Which files round money today?" }, { press: "⌥↵" }],
            shows: "Claude is answering",
          },
          {
            says: "The answer opens over the message box. Neither goes into the conversation.",
            does: [{ happens: "Claude answers it on the side" }],
            shows: "Only total.ts should after this change.",
          },
          {
            says: "Beside the chat gives it more room. The button there brings it back.",
            does: [{ click: "Beside the chat" }],
            shows: "On the side",
          },
          {
            says: "Esc closes it, and Claude forgets that you asked.",
            does: [{ press: "Esc" }],
            shows: { gone: "On the side" },
          },
        ],
      },
    },
    {
      id: "terminal",
      name: "The terminal",
      does: "Your own shell in the session's folder, under the conversation, for what asks you for something: a sign-in, git add -p, a new project's questions. It goes on while it is folded. Claude can't type in it, and reads it only when you give it what it shows.",
      wayIn: "Its key, or Open the terminal in the palette.",
      keys: "{session.shell} · {leader} {space.shell}",
      shortcuts: [
        "Session: Open the terminal under the conversation or go to it, or fold it from inside",
        "Space: The terminal",
      ],
      commands: ["terminal"],
      line: ["terminal"],
      place: "session",
      demonstration: {
        from: "a shell",
        steps: [
          {
            says: "{session.shell} opens your shell under the conversation, in the session's folder.",
            does: [{ press: "{session.shell}" }],
            shows: "fix/cart-rounding $",
          },
          {
            says: "A command can ask you something, as in any terminal.",
            does: [{ write: "git add -p" }, { press: "↵" }],
            shows: "Stage this hunk",
          },
          {
            says: "Give to Claude puts what it shows, or what you selected in it, in your message.",
            does: [{ click: "Give to Claude", in: "Terminal" }],
            shows: "Remove code block",
          },
          {
            says: "The same key folds it from inside, or goes back to it. What runs in it goes on.",
            does: [{ press: "{session.shell}" }, { press: "{session.shell}" }],
            shows: { gone: "Give to Claude" },
          },
        ],
      },
    },
    {
      id: "mcp-servers",
      name: "MCP servers",
      does: "Says whether each of the session's MCP servers works, and why not. Try one again, sign in, turn it off, look through its tools, or add one.",
      wayIn: "MCP at the status bar, beside the model.",
      keys: "{session.mcp}",
      shortcuts: [
        "Session: Show the MCP servers",
        "Session: Find a tool, in an MCP server's menu",
        "Session: Go back to every MCP server, in an MCP server's menu",
      ],
      place: "session",
      demonstration: {
        from: "MCP servers",
        steps: [
          { says: "The bar says that two of five servers need you.", does: [], shows: "2 of 5 need you" },
          {
            says: "{session.mcp} lists them: one didn't start, one needs you to sign in.",
            does: [{ press: "{session.mcp}" }],
            shows: "Needs you to sign in",
          },
          {
            says: "Sign in opens the server's own page in your browser. Then it works.",
            does: [{ happens: "You have signed in" }],
            shows: "14 tools",
          },
          {
            says: "Open a server to see its tools, and which of them can change things.",
            does: [{ click: "playwright" }],
            shows: "yours, in every folder",
          },
        ],
      },
    },
    {
      id: "tests-after-the-last-edit",
      name: "Whether tests ran",
      does: "A session that is done says whether tests ran after its last edit, and how they went. MoonVane counts it itself.",
      wayIn: "The session's row in the sidebar.",
      place: "session",
      demonstration: {
        from: "Claude works",
        steps: [
          { says: "Claude is at work in Cart total rounding.", does: [], shows: "Working" },
          {
            says: "The session is done. Its row says that tests ran after the last edit, and that 61 passed.",
            does: [{ happens: "The session is done" }],
            shows: "tests ran after the last edit, 61 passed",
          },
        ],
      },
    },
    {
      id: "marks-itself-done",
      name: "A session marks itself done",
      does: "Once Claude says all is finished, nothing waits and nothing is left to commit or push, its row says Done.",
      wayIn: "Happens by itself.",
      place: "session",
      demonstration: {
        from: "Claude works",
        steps: [
          { says: "Claude is on the last part of Cart total rounding.", does: [], shows: "Working" },
          {
            says: "Claude says all is finished, and nothing is left to commit or push. The row says Done by itself.",
            does: [{ happens: "The session is done" }],
            shows: "Done · now",
          },
        ],
      },
    },
    {
      id: "open-pr-from-a-session",
      name: "Open PR",
      does: "Opens a draft pull request from the branch a session pushed, once you have read its title and description. After that it says how the pull request is doing, and once it is merged the session is marked done.",
      wayIn: "Open PR over the session's conversation.",
      needs: "A branch on GitHub or in Azure DevOps, and your sign-in there.",
      place: "session",
      demonstration: {
        from: "its branch is pushed",
        steps: [
          {
            says: "The session pushed its branch, which has no pull request yet. The strip over the conversation has Open PR.",
            does: [],
            shows: "Open PR",
          },
          {
            says: "Open PR shows what will be sent. You can change the title and the description, and nothing goes out before ⌘↵.",
            does: [{ click: "Open PR" }],
            shows: "Opens as a draft on GitHub, as you.",
          },
        ],
      },
    },
    {
      id: "a-turn-that-broke",
      name: "A turn that broke",
      does: "A band says what happened and what you can do. A session that stopped can be started again.",
      wayIn: "On top of the turn that an error ended.",
      keys: "{session.restart} starts it again",
      shortcuts: ["Session: Start a session that stopped again"],
      place: "session",
      demonstration: {
        from: "an error ended the turn",
        steps: [
          {
            says: "An error ended Claude's turn. The band says what happened and what you can do.",
            does: [],
            shows: "or rewind and ask again.",
          },
          {
            says: "This time Claude Code itself ended, so the whole session stopped.",
            does: [{ happens: "Claude Code ends" }],
            shows: "Claude Code ran out of memory.",
          },
          {
            says: "{session.restart} starts the session again, with the conversation as it was.",
            does: [{ press: "{session.restart}" }],
            shows: "or rewind and ask again.",
          },
        ],
      },
    },
    {
      id: "images-claude-names",
      name: "Images in an answer",
      does: "A screenshot or another image on your computer that Claude names shows in its answer. Click it for full size.",
      wayIn: "Ask Claude for a screenshot. Right-click an image to copy it or its path.",
      place: "session",
      demonstration: {
        from: "Claude names an image",
        steps: [
          {
            says: "Claude was asked for a screenshot. It stands in the answer, where Claude wrote its path.",
            does: [],
            shows: "calculator-result.png",
          },
          {
            says: "Click it to see it at full size. Esc closes it.",
            does: [{ click: "View calculator-result.png" }],
            shows: "CloseEsc",
          },
        ],
      },
    },
    {
      id: "code-blocks",
      name: "Code blocks",
      does: "Wrap one, open it large or copy it.",
      wayIn: "The buttons on a code block's head, or right-click it.",
      keys: "{code.wrap} wraps · ↵ opens it",
      shortcuts: [
        "Everywhere: Wrap the code block the focus is in",
        "Everywhere: Open the code block the focus is in, large",
      ],
      place: "session",
      demonstration: {
        from: "Claude is done",
        steps: [
          {
            says: "Claude's code has Copy, Wrap and Open on its head.",
            does: [],
            shows: "export function splitVat(vat: Ore, lines: Line[]) {",
          },
          {
            says: "Wrap breaks its long lines, so you needn't scroll sideways.",
            does: [{ click: "Wrap", in: "ts, 8 lines" }],
            shows: { picked: "Wrap" },
          },
          {
            says: "Open shows it large. Esc closes it.",
            does: [{ click: "Open", in: "ts, 8 lines" }],
            shows: "CloseEsc",
          },
        ],
      },
    },
  ],
};
