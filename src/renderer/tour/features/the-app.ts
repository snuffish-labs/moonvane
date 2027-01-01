import type { FeatureGroup } from "./feature.js";

export const THE_APP: FeatureGroup = {
  name: "Settings and the app",
  starts: async () => (await import("../../example/starts/the-app.js")).starts,
  features: [
    {
      id: "settings",
      name: "Settings",
      does: "Every setting on one page, with a list that follows as you scroll, and a search over all of them. A change is saved as you make it.",
      wayIn: "Settings in More, the menu at the foot of the sidebar.",
      keys: "{window.settings} · {leader} {space.settings}",
      shortcuts: ["Everywhere: Open Settings", "Space: Settings"],
      commands: ["settings"],
      line: ["settings"],
      views: ["settings"],
      place: "settings:general",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Settings, in the menu at the foot of the sidebar, opens every setting, on one page you scroll.",
            does: [{ click: "More" }, { click: "Settings", in: "More" }],
            shows: "Open at launch",
          },
          {
            says: "The list says where you are, and shows that section's groups. A click in it goes there.",
            does: [{ click: "Needs you", in: "Settings sections" }],
            shows: { picked: "Needs you" },
          },
          {
            says: "{window.find} and a word leave the settings it fits, and the list counts them.",
            does: [{ press: "{window.find}" }, { write: "quiet" }],
            shows: { gone: "Open at launch" },
          },
          {
            says: "A change is saved as you make it. This example keeps it to itself: your own settings stay as they are.",
            does: [{ click: "22–08" }],
            shows: { picked: "22–08" },
          },
        ],
      },
    },
    {
      id: "setup",
      name: "Set up MoonVane",
      does: "Signs you in to Claude, GitHub and Azure DevOps, one step at a time. It opens by itself on a new computer.",
      wayIn: "“setup” in {window.palette}.",
      commands: ["setup"],
      line: ["setup"],
      place: "home",
      noDemonstration: "It signs in for real, so made-up accounts have nothing to show.",
    },
    {
      id: "look",
      name: "Accent, density and type",
      does: "The colour of the buttons, how much fits on screen, how large the text is and which font code has.",
      wayIn: "Settings › Appearance.",
      settings: ["accent", "density", "textSize", "codeFont"],
      place: "settings:appearance",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Settings › Appearance has the colour, the room between rows, the text size and the font of code.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Appearance", in: "Settings sections" },
            ],
            shows: "Waiting stays peach in every accent",
          },
          {
            says: "Pick Teal, and buttons and picks turn teal at once.",
            does: [{ click: "Teal" }],
            shows: { picked: "Teal" },
          },
          {
            says: "Compact makes rows lower, so more fits on screen.",
            does: [{ click: "Compact" }],
            shows: { picked: "Compact" },
          },
        ],
      },
    },
    {
      id: "light-or-dark",
      name: "Light or dark",
      does: "Switch at once, or have it follow your computer.",
      wayIn: "The moon in the title bar, or Settings › Appearance.",
      keys: "{leader} {space.theme}",
      shortcuts: ["Space: Light or dark"],
      settings: ["theme"],
      commands: ["theme"],
      line: ["theme"],
      place: "settings:appearance",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "The theme follows your computer until you pick one.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Appearance", in: "Settings sections" },
            ],
            shows: "Follows your system unless you pick one",
          },
          { says: "Latte is the light one.", does: [{ click: "Latte", in: "Theme" }], shows: { picked: "Latte" } },
          { says: "Mocha is the dark one.", does: [{ click: "Mocha", in: "Theme" }], shows: { picked: "Mocha" } },
          {
            says: "The moon in the title bar switches from any view, and so does {leader} {space.theme}.",
            does: [{ click: "Switch light or dark" }],
            shows: { picked: "Latte" },
          },
        ],
      },
    },
    {
      id: "motion-and-icon",
      name: "Spinner, motion and icon",
      does: "How the mark moves while a session works, less motion everywhere, and the Dock icon's look.",
      wayIn: "Settings › Appearance.",
      settings: ["dockIcon", "workingSpinner", "reduceMotion"],
      place: "settings:appearance",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Settings › Appearance has how the mark moves while a session works. The Dock icon's look is here too.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Appearance", in: "Settings sections" },
            ],
            shows: "How the Crescent Vane moves while a session works.",
          },
          {
            says: "On makes the mark stand still and stops other motion, whatever your computer says.",
            does: [{ click: "On", in: "Reduce motion" }],
            shows: { picked: "On", in: "Reduce motion" },
          },
        ],
      },
    },
    {
      id: "how-code-shows",
      name: "How code shows in reviews",
      does: "One column or two, the code's size, wrapped lines and the width of a tab, with a diff that follows each pick.",
      wayIn: "Settings › Code and diffs.",
      settings: ["diffLayout", "codeSize", "wrapLines", "tabWidth"],
      place: "settings:code",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "A small diff stands over the settings, drawn as a review draws it.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Code and diffs", in: "Settings sections" },
            ],
            shows: "MaxCratesPerPallet",
          },
          {
            says: "Split sets the old code beside the new. The diff follows each pick.",
            does: [{ click: "Split" }],
            shows: { picked: "Split" },
          },
          { says: "Code size makes the code larger or smaller.", does: [{ click: "16" }], shows: { picked: "16" } },
        ],
      },
    },
    {
      id: "at-launch",
      name: "What opens at launch",
      does: "New session, the last session or Needs you. MoonVane can also open when you log in.",
      wayIn: "Settings › General.",
      settings: ["openAt", "launchAtLogin"],
      place: "settings:general",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Settings › General says what the window shows when MoonVane starts.",
            does: [{ click: "More" }, { click: "Settings", in: "More" }],
            shows: "Open at launch",
          },
          {
            says: "Pick Needs you, and each start begins with what waits on you.",
            does: [{ click: "Needs you", in: "Open at launch" }],
            shows: { picked: "Needs you" },
          },
          {
            says: "Launch at login opens MoonVane when you log in. In this example the switch changes nothing on your computer.",
            does: [{ click: "Launch at login" }],
            shows: { picked: "Launch at login" },
          },
        ],
      },
    },
    {
      id: "session-defaults",
      name: "What a session starts with",
      does: "The model, the effort and the permission mode, shared with Claude Code in your terminal.",
      wayIn: "Settings › Sessions.",
      settings: ["model", "effort", "defaultMode"],
      place: "settings:sessions",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "What each new session starts with. Claude Code in your terminal uses the same.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Sessions", in: "Settings sections" },
            ],
            shows: "Defaults for new sessions",
          },
          {
            says: "Pick Sonnet, and new sessions start with it.",
            does: [{ click: "Sonnet" }],
            shows: { picked: "Sonnet" },
          },
          {
            says: "Low effort answers sooner. Claude Code keeps it for each model.",
            does: [{ click: "Low" }],
            shows: { picked: "Low" },
          },
          {
            says: "With Accept edits, Claude changes files without asking first.",
            does: [{ click: "Accept edits" }],
            shows: { picked: "Accept edits" },
          },
        ],
      },
    },
    {
      id: "what-counts",
      name: "What counts in Needs you",
      does: "Whether surfaces, mentions, comments and failed builds join the queue, and how it sorts.",
      wayIn: "Settings › Needs you & alerts.",
      settings: ["countScreens", "countComments", "countMentions", "countBuilds", "queueOrder"],
      place: "settings:needs-you",
      demonstration: {
        from: "a build and a mention",
        steps: [
          {
            says: "A mention and a failed build wait on you.",
            does: [{ press: "{window.needsYou}" }],
            shows: "a test found card digits in the log",
          },
          {
            says: "Settings › Needs you & alerts says what counts.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Needs you", in: "Settings sections" },
            ],
            shows: "When a build, or a check on GitHub, fails on a branch of yours",
          },
          {
            says: "Turn Failed builds off. The count in the title bar goes from 2 to 1.",
            does: [{ click: "Failed builds" }],
            shows: "waiting 1",
          },
          { says: "Back in Needs you, only the mention is left.", does: [{ press: "Esc" }], shows: "Open the item" },
        ],
      },
    },
    {
      id: "what-claude-is-told-of-templates",
      name: "What Claude is told of your templates",
      does: "Which templates a new session's prompt lists and how many, and whether Claude offers to save a surface it draws again.",
      wayIn: "Settings › Surfaces.",
      settings: ["templatesTold", "templatesToldMost", "offerToSaveTemplate"],
      place: "settings:surfaces",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Surfaces says what the Library holds, and where your own templates are kept.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Surfaces", in: "Settings sections" },
            ],
            shows: "Your own templates are kept in",
          },
          {
            says: "All tells Claude of every template, also of those you switched off one by one.",
            does: [{ click: "All", in: "Templates in a new session" }],
            shows: { picked: "All", in: "Templates in a new session" },
          },
          {
            says: "At most is how many a session's prompt lists. Past it, the ones used last come first.",
            does: [{ click: "40", in: "At most" }],
            shows: { picked: "40", in: "At most" },
          },
        ],
      },
    },
    {
      id: "alerts",
      name: "Alerts and quiet hours",
      does: "Hear when a session finishes too, and set the hours when only the badge changes.",
      wayIn: "Settings › Needs you & alerts.",
      settings: ["finishNotices", "quietHours"],
      place: "settings:needs-you",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Settings › Needs you & alerts says when MoonVane tells you something.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Needs you", in: "Settings sections" },
            ],
            shows: "Tell me when a session finishes",
          },
          {
            says: "Turn this on to hear when Claude is done too, not only when it asks.",
            does: [{ click: "Tell me when a session finishes" }],
            shows: { picked: "Tell me when a session finishes" },
          },
          {
            says: "In quiet hours only the badge changes: no notification and no sound.",
            does: [{ click: "22–08" }],
            shows: { picked: "22–08" },
          },
        ],
      },
    },
    {
      id: "permission-rules",
      name: "Permission rules",
      does: "What Claude may run without asking, always asks for or never does, and the folders you trust. Remove any of them here.",
      wayIn: "Settings › Permissions.",
      settings: ["permissions"],
      place: "settings:permissions",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Claude Code's rules: what runs without asking, what always asks and what never runs.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Permissions", in: "Settings sections" },
            ],
            shows: "Bash(rm -rf:*)",
          },
          {
            says: "Remove takes a rule out. No command is refused now.",
            does: [{ click: "Remove Bash(rm -rf:*)" }],
            shows: "No tool is refused by a rule.",
          },
          {
            says: "Forget a folder you trusted, and MoonVane asks again before a session uses its settings.",
            does: [{ click: "Forget /home/me/Projects/shop-api" }],
            shows: "No folder is remembered.",
          },
        ],
      },
    },
    {
      id: "allow-a-group",
      name: "Allow a group of commands",
      does: "A command's first words and a * let every command that starts so run without asking, in one repository.",
      wayIn: "The field under Always allowed, in Settings › Permissions.",
      place: "settings:permissions",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Edit changes a pattern in its row.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Permissions", in: "Settings sections" },
              { click: "Edit npm run *" },
            ],
            shows: "Cancel",
          },
          {
            says: "Without the *, npm run build is all it covers.",
            does: [{ write: "npm run build" }, { click: "Save" }],
            shows: "npm run build",
          },
        ],
      },
    },
    {
      id: "projects",
      name: "Projects",
      does: "The folders Claude Code worked in, each with a model and a mode of its own if you want.",
      wayIn: "Settings › Projects.",
      settings: ["projects"],
      place: "settings:projects",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "The folders Claude Code worked in. shop-api has a model of its own.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Projects", in: "Settings sections" },
            ],
            shows: "Uses your defaults",
          },
          {
            says: "Change opens what a project sets for itself.",
            does: [{ click: "Change kladler" }],
            shows: "Its sessions start with this model.",
          },
          {
            says: "Pick Haiku, and sessions in kladler start with it.",
            does: [{ click: "Haiku" }],
            shows: { picked: "Haiku" },
          },
        ],
      },
    },
    {
      id: "subscription-token",
      name: "Your Claude sign-in",
      does: "The subscription token your sessions run on, checked with Claude Code and kept encrypted, or Claude Code's own login.",
      wayIn: "Settings › Accounts.",
      place: "settings:accounts",
      demonstration: {
        from: "signed out of Claude",
        steps: [
          {
            says: "Without a token, Settings › Accounts says how to get one from Claude Code.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Accounts", in: "Settings sections" },
            ],
            shows: "Sessions use your Claude subscription",
          },
          {
            says: "Paste the token and save it. The answer here is made up: the example checks nothing with Claude.",
            does: [{ click: "Subscription token" }, { write: "a-made-up-token" }, { click: "Save token" }],
            shows: "sam@example.com",
          },
        ],
      },
    },
    {
      id: "claude-ai-connectors",
      name: "Your claude.ai connectors",
      does: "Sessions sign in with Claude Code's own login, and the connectors you have on claude.ai come with it.",
      wayIn: "Settings › Accounts › Sessions sign in with.",
      needs: "Claude Code signed in with your subscription.",
      place: "settings:accounts",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Sessions sign in with MoonVane's token, which claude.ai's connectors don't come with.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Accounts", in: "Settings sections" },
            ],
            shows: "Your claude.ai connectors come only with Claude Code's login.",
          },
          {
            says: "Pick Claude Code's login. The answer here is made up: the example asks nothing of Claude Code.",
            does: [{ click: "Claude Code's login" }],
            shows: "5 connectors",
          },
        ],
      },
    },
    {
      id: "add-servers-and-plugins",
      name: "Add MCP servers and plugins",
      does: "Paste a server's address, command, claude mcp add line or JSON block, or find a plugin. See each you have, turn a plugin off or remove one.",
      wayIn: "Settings › Servers and plugins.",
      settings: ["servers"],
      place: "settings:servers",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Settings lists the MCP servers and plugins Claude Code has, in a terminal too.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Servers and plugins", in: "Settings sections" },
            ],
            shows: "playwright",
          },
          {
            says: "Paste a server's address. It says what that is before you add it.",
            does: [{ click: "Add an MCP server" }, { write: "https://mcp.linear.app/mcp" }],
            shows: "It gets what Claude sends it.",
          },
          {
            says: "Find a plugin by what it does.",
            does: [{ click: "Find a plugin or add a marketplace" }, { write: "review" }],
            shows: "code-review",
          },
        ],
      },
    },
    {
      id: "what-claude-can-read",
      name: "What Claude can read",
      does: "Keep Claude from the code of your pull requests or from discussions, everywhere or for one repository.",
      wayIn: "Settings › Accounts.",
      needs: "An Azure DevOps sign-in, or repositories you track on GitHub.",
      settings: ["readCode", "readDiscussions"],
      place: "settings:accounts",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Two switches say if Claude reads the code of pull requests, and the discussions under work items.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Accounts", in: "Settings sections" },
            ],
            shows: "Code in PRs and branches",
          },
          {
            says: "You can also keep it out of one repository. Add repo lists them.",
            does: [{ click: "Add repo" }],
            shows: "Never read",
          },
          {
            says: "Claude never reads shop-api from now on. Read again takes that back.",
            does: [{ click: "Never read contoso / shop / shop-api" }],
            shows: "Read again",
          },
        ],
      },
    },
    {
      id: "usage-meters",
      name: "Usage meters",
      does: "How much of your plan's 5-hour and weekly windows is used, and by which session.",
      wayIn: "The foot of the sidebar; click for the details.",
      settings: ["usageWarning"],
      place: "session",
      demonstration: {
        from: "a day's work",
        steps: [
          {
            says: "The foot of the sidebar has how much of your plan is used: the 5-hour window and the week.",
            does: [],
            shows: "5h limit 34%",
          },
          {
            says: "Click it for when each resets, and what each session and each day used.",
            does: [{ click: "Usage and limits" }],
            shows: "By session",
          },
          {
            says: "Claude works on. From 80% the meter turns amber, or from where you set it.",
            does: [{ happens: "Claude works on" }],
            shows: "5h limit 83%",
          },
        ],
      },
    },
    {
      id: "at-the-limit",
      name: "A banner at the limit",
      does: "Says when your sessions go on. You can read, review and answer meanwhile.",
      wayIn: "Shows by itself.",
      place: "session",
      demonstration: {
        from: "near the limit",
        steps: [
          { says: "Three sessions share your plan's limits.", does: [], shows: "5h limit 34%" },
          {
            says: "The 5-hour window is used up. A banner says when your sessions go on.",
            does: [{ happens: "the plan refuses" }],
            shows: "You've reached your 5-hour limit.",
          },
          {
            says: "Answering still works meanwhile: {window.needsYou}, 2 and ⌘↵.",
            does: [{ press: "{window.needsYou} 2 ⌘↵" }],
            shows: "Held · Retry failed webhooks",
          },
        ],
      },
    },
    {
      id: "performance",
      name: "Performance",
      does: "How much CPU and memory each session and each part of MoonVane uses, now and up to seven days back, and when MoonVane stood still. Improve MoonVane with Claude starts a session in your checkout of it with those readings.",
      wayIn: "The CPU line at the foot of the sidebar; point at it for the busiest sessions. Also in More.",
      keys: "H L earlier, later · [ ] slow moments · {performance.open} processes · {performance.memory} memory · {performance.now} now · {performance.improve} improve",
      shortcuts: [
        "Everywhere: Go to a time before or after, in Performance; ← and → too",
        "Everywhere: Go to the slow moment before or after, in Performance",
        "Everywhere: Go back to now, in Performance",
        "Everywhere: Show memory or CPU over time, in Performance",
        "Everywhere: Open a row to its processes, in Performance",
        "Everywhere: Improve MoonVane with Claude, in Performance",
      ],
      commands: ["performance"],
      line: ["performance"],
      views: ["performance"],
      place: "performance",
      demonstration: {
        from: "a slow afternoon",
        steps: [
          {
            says: "The line at the foot of the sidebar has what all of MoonVane uses. 200 % is two busy cores. A press opens the view.",
            does: [{ click: "Performance: CPU" }],
            shows: "The lanes show CPU",
          },
          {
            says: "[ goes back to the last time something stood still. The numbers are then those of that moment.",
            does: [{ press: "[" }],
            shows: "The numbers are those at the line",
          },
          {
            says: "{performance.now} is now again, and {performance.open} opens a session to what it runs: here its tests take most.",
            does: [
              { click: "Cart total rounding", in: "Performance" },
              { press: "{performance.now} {performance.open}" },
            ],
            shows: "vitest",
          },
        ],
      },
    },
    {
      id: "stop-a-runaway-process",
      name: "Stop a runaway process",
      does: "Warns when a session's child process stays at high CPU or keeps growing in memory, and lets you stop it from Performance while Claude Code stays running.",
      wayIn:
        "The warning strip over Performance's lanes, the Stop button or right-click menu on a session's child process, or the warning on the sidebar's Performance line.",
      place: "performance",
      noDemonstration:
        "Warnings appear only when a session's child process stays over the CPU or memory limit across readings.",
    },
    {
      id: "newer-build",
      name: "A newer build",
      does: "Says when there is a newer MoonVane, what is new in it and where to download it.",
      wayIn: "Shows by itself at the foot of the sidebar.",
      needs: "A MoonVane you downloaded, not one you started from its code.",
      place: "session",
      demonstration: {
        from: "a newer build",
        steps: [
          {
            says: "Newer build stands at the foot of the sidebar once there is one, with how many changes it has.",
            does: [],
            shows: "12 changes",
          },
          {
            says: "Click it for the newest changes. Get it opens the release's page on GitHub, which has the files.",
            does: [{ click: "Newer build" }],
            shows: "A newer MoonVane",
          },
          {
            says: "Not this one puts it away until there is a release after it.",
            does: [{ click: "Not this one" }],
            shows: { gone: "12 changes" },
          },
        ],
      },
    },
    {
      id: "send-feedback",
      name: "Send feedback",
      does: "Mark what is wrong on a picture of the window, and file it as an issue.",
      wayIn: "Help › Send feedback….",
      keys: "{window.feedback} · {leader} {space.feedback}",
      shortcuts: ["Everywhere: Send feedback", "Space: Send feedback"],
      commands: ["feedback"],
      line: ["send-feedback"],
      place: "session",
      demonstration: {
        from: "feedback to give",
        steps: [
          {
            says: "{leader} {space.feedback} opens Send feedback, with a picture of the window as it was.",
            does: [{ press: "{leader} {space.feedback}" }],
            shows: "What happened?",
          },
          {
            says: "Click on the picture where something is wrong, and write what.",
            does: [{ click: "The window when you asked" }, { write: "It says Starting and nothing more" }],
            shows: "It says Starting and nothing more",
          },
          {
            says: "⌘↵ sends it: a folder on your computer and an issue. This one is made up, and nothing left the example.",
            does: [{ press: "⌘↵" }],
            shows: "filed as issue #12",
          },
        ],
      },
    },
    {
      id: "logs-and-diagnostics",
      name: "Logs and diagnostics",
      does: "Shows the log files, or copies versions and the end of the log for a bug report.",
      wayIn: "Settings › Advanced, or the Help menu.",
      settings: ["advanced"],
      place: "settings:advanced",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Reveal logs shows the log files in your file manager.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Advanced", in: "Settings sections" },
            ],
            shows: "Reveal logs",
          },
          {
            says: "Copy diagnostics puts versions and the end of the log on the clipboard. In this example your clipboard stays as it is.",
            does: [{ click: "Copy diagnostics" }],
            shows: "Copied to the clipboard.",
          },
        ],
      },
    },
    {
      id: "zoom",
      name: "Zoom and full screen",
      does: "Make the whole app larger or smaller from any view.",
      wayIn: "The View menu.",
      keys: "⌘+ · ⌘−",
      shortcuts: ["Everywhere: Zoom the whole app in or out"],
      commands: ["zoom-in", "zoom-out", "zoom-reset"],
      line: ["zoom-in", "zoom-out", "zoom-reset"],
      place: "settings:appearance",
      noDemonstration: "It makes the whole window larger or smaller, and an example is only a part of that window.",
    },
    {
      id: "a-view-that-failed",
      name: "A view that couldn't be shown",
      does: "The rest of the window goes on. Show it again tries once more, and What went wrong has the error.",
      wayIn: "In the view's place.",
      place: "session",
      demonstration: {
        from: "a view that fails",
        steps: [
          {
            says: "History fails to draw here, on purpose. It says so in its place, and the sidebar still works.",
            does: [{ press: "{window.history}" }],
            shows: "History couldn't be shown",
          },
          {
            says: "What went wrong has the error.",
            does: [{ click: "▸ What went wrong" }],
            shows: "Cannot read properties of undefined",
          },
          {
            says: "Show it again tries once more. This time it works.",
            does: [{ click: "Show it again" }],
            shows: "Started with",
          },
        ],
      },
    },
    {
      id: "empty-states",
      name: "Empty views",
      does: "A view with nothing in it says what fills it, with the button that does.",
      wayIn: "Any view with nothing in it.",
      place: "needs-you",
      demonstration: {
        from: "nothing yet",
        steps: [
          {
            says: "Nothing waits on you. Needs you says what lands here, with a button that starts a session.",
            does: [{ press: "{window.needsYou}" }],
            shows: "Nothing needs you. Questions, approvals and surfaces",
          },
          {
            says: "Work has nothing of yours, and offers the sprint.",
            does: [{ press: "{window.devops}" }],
            shows: "Nothing in Azure DevOps is yours right now",
          },
          {
            says: "Its button takes you there.",
            does: [{ click: "See the sprint" }],
            shows: "Saved cards for returning customers",
          },
        ],
      },
    },
  ],
};
