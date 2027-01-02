import type { FeatureGroup } from "./feature.js";

export const STARTING: FeatureGroup = {
  name: "Starting a session",
  starts: async () => (await import("../../example/starts/starting.js")).starts,
  features: [
    {
      id: "new-session",
      name: "New session",
      does: "One screen starts every session: write what it should do, or press ↵ while the box is empty to open the session first, and pick the folder, the mode, the model and where it runs. Claude Code starts as you write, so it is ready when you send.",
      wayIn: "The + beside WORKSPACES in the sidebar, or “new” in {window.palette}.",
      keys: "{window.newSession} · {window.home} · {leader} {space.newSession}",
      shortcuts: [
        "Everywhere: Start a session",
        "Everywhere: Show home, where a session starts",
        "Space: Start a session",
        "Space: Home",
      ],
      commands: ["new", "home"],
      line: ["new", "home"],
      views: ["home"],
      place: "home",
      demonstration: {
        from: "home",
        steps: [
          {
            says: "You are in a session. New session stands on top of the sidebar.",
            does: [{ press: "⌘3" }],
            shows: "Take the docs screenshots again",
          },
          {
            says: "{window.newSession} opens it. The folder, the mode, the model and where it runs stand under the message box.",
            does: [{ press: "{window.newSession}" }],
            shows: "What’s next in",
          },
          {
            says: "Write what the session should do.",
            does: [{ write: "Add a dark mode switch to Settings" }],
            shows: "Add a dark mode switch to Settings",
          },
          {
            says: "↵ starts it. The session gets a row in the sidebar, and Claude begins.",
            does: [{ press: "↵" }, { happens: "Claude gets to work" }],
            shows: "The theme is read in one place",
          },
        ],
      },
    },
    {
      id: "pick-a-folder",
      name: "Pick a recent folder",
      does: "The folder in the message box opens a list of the folders Claude Code worked in. The first four have a number.",
      wayIn: "The folder in the message box on New session.",
      keys: "{home.folder}, then 1–4",
      shortcuts: ["Everywhere: Pick or choose a folder, on home"],
      place: "home",
      demonstration: {
        from: "home",
        steps: [
          {
            says: "New session starts in shop-web, the folder you worked in last.",
            does: [{ press: "{window.newSession}" }],
            shows: "What’s next in",
          },
          {
            says: "{home.folder} opens the folders Claude Code worked in.",
            does: [{ press: "{home.folder}" }],
            shows: "Choose another folder…",
          },
          {
            says: "3 picks the third one. The session will start there.",
            does: [{ press: "3" }],
            shows: "What’s next in docs-site?",
          },
        ],
      },
    },
    {
      id: "more-folders",
      name: "Work in more folders",
      does: "Tick other folders, and Claude reads and changes files there too. It takes only their files, never their settings.",
      wayIn:
        "The boxes in the folder's menu on New session. In a session that runs already, Works in, in the session menu.",
      keys: "{home.folder}, then Space on a folder",
      place: "home",
      demonstration: {
        from: "home",
        steps: [
          {
            says: "{home.folder} on New session opens the folder's menu. The session starts in the first one.",
            does: [{ press: "{window.newSession}" }, { press: "{home.folder}" }],
            shows: "Also works in",
          },
          {
            says: "Space ticks the next folder, as a click on its box does. The button counts it.",
            does: [{ press: "↓" }, { press: "Space" }],
            shows: "shop-web + 1",
          },
          {
            says: "Space again takes it back.",
            does: [{ press: "Space" }],
            shows: { gone: "shop-web + 1" },
          },
        ],
      },
    },
    {
      id: "start-on-a-schedule",
      name: "Start on a schedule",
      does: "A session starts by itself, once or on the days you pick, while MoonVane is open. What it may not do by itself waits in Needs you.",
      wayIn: "The clock beside Send on New session. What is scheduled stands under your workspaces.",
      place: "home",
      demonstration: {
        from: "home, with a clock",
        steps: [
          {
            says: "Write what Claude should do each time.",
            does: [{ press: "{window.newSession}" }, { write: "Read new crash reports" }],
            shows: "Read new crash reports",
          },
          {
            says: "The clock beside Send has when it starts. 4 picks weekdays, at 08:00 until you write another time.",
            does: [{ click: "When it starts" }, { press: "4" }],
            shows: ", weekdays at",
          },
          {
            says: "↵ goes back to your message, and Send now says Schedule.",
            does: [{ press: "↵" }],
            shows: { gone: "Runs while MoonVane is open." },
          },
          {
            says: "↵ again schedules it. The sidebar has it, and when it is next.",
            does: [{ press: "↵" }],
            shows: "Scheduled",
          },
        ],
      },
    },
    {
      id: "resume-a-cli-session",
      name: "Resume a CLI session",
      does: "Go on here with a session you ran in a terminal. History opens with every one Claude Code knows.",
      wayIn: "Resume a CLI session, in the folder's menu on New session.",
      keys: "{home.resume}",
      needs: "A session from the CLI.",
      shortcuts: ["Everywhere: Resume a CLI session, on home"],
      place: "home",
      demonstration: {
        from: "a session from a terminal",
        steps: [
          {
            says: "{window.newSession} opens New session.",
            does: [{ press: "{window.newSession}" }],
            shows: "What’s next in",
          },
          {
            says: "{home.folder} opens the folder's menu, which has Resume a CLI session.",
            does: [{ press: "{home.folder}" }],
            shows: "Resume a CLI session…",
          },
          {
            says: "{home.resume} opens History, with every session Claude Code knows. The newest one ran in a terminal.",
            does: [{ press: "{home.resume}" }],
            shows: "Speed up the product search",
          },
          {
            says: "↵ goes on with it here, with all that was said.",
            does: [{ press: "↵" }],
            shows: "Every key you press reads all products again.",
          },
        ],
      },
    },
    {
      id: "start-in-the-same-folder",
      name: "Start in the shown session's folder",
      does: "Opens New session with the folder of the session you are looking at.",
      wayIn: "New session in this folder, in a session row's right-click menu.",
      keys: "{window.sessionHere}",
      needs: "A session.",
      shortcuts: ["Everywhere: Start a session in the shown session's folder"],
      place: "session",
      demonstration: {
        from: "home",
        steps: [
          {
            says: "You are looking at a session in docs-site.",
            does: [{ press: "⌘3" }],
            shows: "Take the docs screenshots again",
          },
          {
            says: "{window.sessionHere} opens New session with that folder picked.",
            does: [{ press: "{window.sessionHere}" }],
            shows: "What’s next in docs-site?",
          },
        ],
      },
    },
    {
      id: "new-worktree",
      name: "Start in a new worktree",
      does: "The session gets a folder and a branch of its own, so two sessions in one repository don't change each other's files.",
      wayIn: "Where it runs, in the message box on New session, then New worktree (3).",
      keys: "{home.worktree}",
      needs: "A git repository.",
      shortcuts: ["Everywhere: Pick New worktree on home, or take it off"],
      place: "home",
      demonstration: {
        from: "a folder in git",
        steps: [
          {
            says: "Refund emails is at work in shop-web, so New session suggests a new worktree.",
            does: [{ press: "{window.newSession}" }],
            shows: "A new worktree keeps the two apart.",
          },
          {
            says: "{home.worktree} picks it. You read what the worktree won't have, such as the files not committed.",
            does: [{ press: "{home.worktree}" }],
            shows: "Not in the worktree:",
          },
          {
            says: "Write what to do, and ↵ starts it. The session has a branch of its own, named after your message.",
            does: [{ write: "Round the order total once" }, { press: "↵" }, { happens: "Claude gets to work" }],
            shows: "shop-web @ round-the-order-total-once",
          },
        ],
      },
    },
    {
      id: "always-a-new-worktree",
      name: "Always a new worktree, per project",
      does: "New session then has New worktree picked in that project. You can still pick another for one session.",
      wayIn: "Settings › Projects.",
      needs: "A git repository.",
      place: "settings:projects",
      demonstration: {
        from: "two projects",
        steps: [
          {
            says: "Projects in Settings lists the folders Claude Code worked in.",
            does: [{ click: "More" }, { click: "Settings", in: "More" }, { click: "Projects" }],
            shows: "The folders Claude Code worked in.",
          },
          {
            says: "Change opens what a project sets for itself.",
            does: [{ click: "Change shop-web" }],
            shows: "Always start in a new worktree",
          },
          {
            says: "Switch it on for shop-web.",
            does: [{ click: "Always start in a new worktree" }],
            shows: { picked: "Always start in a new worktree" },
          },
          {
            says: "New session now has New worktree picked in shop-web.",
            does: [{ press: "{window.newSession}" }],
            shows: "On a new branch named after your message.",
          },
        ],
      },
    },
    {
      id: "worktree-from-default",
      name: "Branch a worktree from main",
      does: "Start a new worktree from the latest default branch instead of HEAD, run a new plan's phases in a worktree, or switch your folder to a past session's branch from History.",
      wayIn:
        "The branch base picker beside New worktree on New session, Start in a new worktree in the New plan sheet, or Switch folder to branch in History.",
      needs: "A git repository.",
      place: "home",
      noDemonstration: "It fetches and switches real git branches on your disk, and the example has none.",
    },
    {
      id: "start-from-a-work-item",
      name: "Start from a work item",
      does: "New session opens with the item's folder and task filled in, and says what Claude gets to read of it.",
      wayIn: "{devops.start} on an item in Work or on its page, or ⌘↵ on an item in {window.palette}.",
      keys: "{devops.start} · ⌘↵ in {window.palette}",
      needs: "An Azure DevOps sign-in, or repositories you track on GitHub.",
      shortcuts: [
        "Work: Start a session from the work item, fix its failed build or run, or go to the session that is open",
      ],
      place: "devops",
      demonstration: {
        from: "a work item",
        steps: [
          {
            says: "Work lists the work items that are yours.",
            does: [{ press: "{window.devops}" }],
            shows: "Retry declined card payments",
          },
          {
            says: "{devops.start} on one opens New session with its task filled in, and lists what Claude gets to read.",
            does: [{ press: "{devops.start}" }],
            shows: "Claude reads these.",
          },
        ],
      },
    },
    {
      id: "fix-a-failed-build",
      name: "Fix a failed build in a session",
      does: "Starts a session that has the cause as Claude read it, the log and the branch.",
      wayIn: "Fix in a session, on the build's card in Needs you or on its row in My work.",
      keys: "⌘↵ on the card · {devops.start} on the row",
      needs: "An Azure DevOps sign-in, or repositories you track on GitHub.",
      place: "devops",
      demonstration: {
        from: "a failed build",
        steps: [
          {
            says: "A build on your branch failed. Claude read its log and says why.",
            does: [{ press: "{window.needsYou}" }],
            shows: "a test found card digits in the log",
          },
          {
            says: "⌘↵ starts a session in the branch's repository, told of the cause, the log and the branch.",
            does: [{ press: "⌘↵" }, { happens: "Claude gets to work" }],
            shows: "mask it there too",
          },
        ],
      },
    },
    {
      id: "continue-the-last-session",
      name: "Continue the folder's last session",
      does: "Goes on with the last conversation in the folder, with how it ended shown beside the button.",
      wayIn: "Continue, under the message box on New session.",
      needs: "An earlier session in the folder.",
      place: "home",
      demonstration: {
        from: "an earlier session",
        steps: [
          {
            says: "Under the message box is the folder's last session, and how it ended.",
            does: [{ press: "{window.newSession}" }],
            shows: "Continue",
          },
          {
            says: "Continue goes on with it, with all that was said.",
            does: [{ click: "Continue Cart total rounding" }],
            shows: "The receipt lines always add up to it.",
          },
        ],
      },
    },
    {
      id: "review-before-you-start",
      name: "Review files not committed",
      does: "Opens the changes that are already in the folder, before you ask Claude for more.",
      wayIn: "Review, under the message box on New session.",
      needs: "A git repository with files not committed.",
      place: "home",
      demonstration: {
        from: "home",
        steps: [
          {
            says: "shop-web has four files that aren't committed.",
            does: [{ press: "{window.newSession}" }],
            shows: "4 files not committed",
          },
          {
            says: "Review opens their changes, in a session of its own.",
            does: [{ click: "Review the files not committed" }],
            shows: "0 of 4 viewed",
          },
        ],
      },
    },
    {
      id: "starters",
      name: "Starters",
      does: "Three suggestions that fill the message box, for you to change and send.",
      wayIn: "The three buttons under an empty message box.",
      place: "home",
      demonstration: {
        from: "home",
        steps: [
          {
            says: "Three starters stand under the empty message box.",
            does: [{ press: "{window.newSession}" }],
            shows: "Help me debug",
          },
          {
            says: "One fills the message box. Finish the sentence and send it.",
            does: [{ click: "Help me debug" }, { write: "Help me trace why the cart is empty after a sign-in" }],
            shows: "Help me trace why the cart is empty after a sign-in",
          },
        ],
      },
    },
    {
      id: "start-from-a-template",
      name: "Start from a template",
      does: "The three templates you used last stand where the starters do. The session's surface starts from the one you pick.",
      wayIn:
        "Under New session's message box, once you have used a template. Its chip on the message box takes it off again.",
      settings: ["templatesOnNewSession"],
      place: "home",
      demonstration: {
        from: "home, with templates",
        steps: [
          {
            says: "Once you have used a template, the three you used last stand under the message box.",
            does: [{ press: "{window.newSession}" }],
            shows: "Start from a template",
          },
          {
            says: "Pick one and it goes on the message box. Write what this case is about, and send.",
            does: [{ click: "Late orders by week" }, { write: "For week 52" }],
            shows: "Start without Late orders by week",
          },
        ],
      },
    },
    {
      id: "drop-a-folder",
      name: "Drop a folder to start in it",
      does: "New session opens with the folder you dropped.",
      wayIn: "Drag a folder from your file manager onto the window or the sidebar.",
      place: "home",
      demonstration: {
        from: "a folder is dropped",
        steps: [
          {
            says: "You are in a session, and drag a folder over the window from your file manager.",
            does: [{ press: "⌘3" }, { happens: "A folder is dragged over the window" }],
            shows: "Drop folder to start a new session",
          },
          {
            says: "Let go, and New session opens with it.",
            does: [{ happens: "It is dropped" }],
            shows: "What’s next in docs-site?",
          },
        ],
      },
    },
    {
      id: "trust-a-folder",
      name: "Trust a folder",
      does: "Lists the hooks, MCP servers and CLAUDE.md a folder would load, before it loads them. You can start without them.",
      wayIn: "A card on the first session in a folder with settings of its own, and on your own pull request's page.",
      keys: "⌘↵ trusts and loads",
      needs: "A folder with Claude Code settings.",
      place: "session",
      demonstration: {
        from: "a folder with settings",
        steps: [
          {
            says: "The first session in shop-web asks before it loads the folder's own hooks and MCP servers.",
            does: [],
            shows: "Load this folder's settings?",
          },
          {
            says: "Trust and load loads them, and the session starts.",
            does: [{ click: "Trust and load" }, { happens: "The session starts" }],
            shows: "/ commands",
          },
        ],
      },
    },
    {
      id: "setup-checks",
      name: "Setup checks",
      does: "Says whether Claude Code is found and signed in, whether sessions can start and whether alerts reach you.",
      wayIn: "The foot of the sidebar, while New session shows.",
      place: "home",
      demonstration: {
        from: "home",
        steps: [
          { says: "You are in a session.", does: [{ press: "⌘3" }], shows: "Take the docs screenshots again" },
          {
            says: "On New session the sidebar's foot says whether all is set up. Here all but one thing is.",
            does: [{ press: "{window.newSession}" }],
            shows: "Claude Code found, signed in",
          },
        ],
      },
    },
    {
      id: "pick-a-provider",
      name: "Use another provider",
      does: "Start a session on Antigravity (agy) or Claude Code from the grouped Model menu, or switch your default provider in Settings › Accounts.",
      wayIn: "The Model menu on New session, or Settings › Accounts › Default provider.",
      needs: "Antigravity CLI (agy) signed in for Antigravity sessions.",
      place: "home",
      demonstration: {
        from: "home",
        steps: [
          {
            says: "New session opens with your default provider. Open the Model menu under the message box.",
            does: [{ press: "{window.newSession}" }, { click: "Model:" }],
            shows: "ANTIGRAVITY",
          },
          {
            says: "Pick an Antigravity model. The Model button shows an Antigravity pill while a non-default provider is picked.",
            does: [{ click: "Gemini 3 Pro" }],
            shows: "Message Antigravity",
          },
        ],
      },
    },
  ],
};
