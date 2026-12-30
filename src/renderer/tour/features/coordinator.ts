import type { FeatureGroup } from "./feature.js";

export const COORDINATOR: FeatureGroup = {
  name: "Coordinator",
  starts: async () => (await import("../../example/starts/coordinator.js")).starts,
  features: [
    {
      id: "coordinate",
      name: "Coordinate",
      does: "A session that splits your work into others, watches them and keeps you out of what you have already settled.",
      wayIn: "Where it runs on New session, then Coordinate (2).",
      needs: "A git repository.",
      place: "home",
      demonstration: {
        from: "no coordinator yet",
        steps: [
          {
            says: "{window.newSession} opens New session.",
            does: [{ press: "{window.newSession}" }],
            shows: "What’s next in",
          },
          {
            says: "{home.folder} picks the folder: shop-web.",
            does: [{ press: "{home.folder}" }, { click: "shop-web" }],
            shows: "What’s next in shop-web?",
          },
          {
            says: "Where it runs is a menu. Coordinate starts a session that splits up the work.",
            does: [{ click: "Where it runs" }],
            shows: "a coordinator splits up the work",
          },
          {
            says: "Pick it, and say what you want done.",
            does: [
              { click: "Coordinate" },
              {
                write:
                  "Do #4211, #4215 and #4220 from the sprint. #4211 goes first if two collide. A new lockfile is fine.",
              },
            ],
            shows: "Do #4211, #4215 and #4220 from the sprint.",
          },
          {
            says: "↵ sends it. The coordinator answers with the sessions it would start.",
            does: [{ press: "↵" }, { happens: "The coordinator proposes" }],
            shows: "Start 3 sessions?",
          },
        ],
      },
    },
    {
      id: "its-proposal",
      name: "Its proposal of sessions",
      does: "A coordinator proposes sessions, each with a brief, the paths it owns and a branch. Nothing starts before you press Start.",
      wayIn: "A card in its conversation, and in Needs you.",
      keys: "{briefs.edit} edits a brief · ⌘↵ starts them",
      needs: "A coordinator.",
      shortcuts: [
        "Coordinator: Edit the briefs a coordinator proposes",
        "Coordinator: Start the sessions a coordinator proposes",
      ],
      place: "home",
      demonstration: {
        from: "it proposes three",
        steps: [
          {
            says: "The coordinator proposes three sessions, each with a brief, what it owns and a branch.",
            does: [],
            shows: "Start 3 sessions?",
          },
          {
            says: "{briefs.edit} opens the briefs, to change what a session is told.",
            does: [{ press: "{briefs.edit}" }],
            shows: "Done editing",
          },
          {
            says: "Write in one, and Esc is done with it.",
            does: [
              { write: "Fix the date filter on the report list, with a test for the last day of a month." },
              { press: "Esc" },
            ],
            shows: "with a test for the last day of a month.",
          },
          {
            says: "⌘↵ starts them. Nothing had started before that.",
            does: [{ press: "⌘↵" }, { happens: "They start" }],
            shows: "3 sessions · 3 working",
          },
        ],
      },
    },
    {
      id: "its-phases",
      name: "A session that runs in phases",
      does: "For work too big for one session, or when you ask for phases, the coordinator proposes a session that runs as a plan. Each phase gets a new session, one after another, in the same worktree. They show as one row that says which phase it is on.",
      wayIn: "Ask the coordinator to do something in phases. They stand under the session's brief in the proposal.",
      keys: "{briefs.edit} opens them to read and change",
      needs: "A coordinator.",
      place: "home",
      demonstration: {
        from: "it proposes a plan",
        steps: [
          {
            says: "The other two are ordinary sessions. #4215 runs in five phases, named under its brief.",
            does: [],
            shows: "5 phases: 1 Map the report list",
          },
          {
            says: "{briefs.edit} opens the briefs, with the name and the steps of each phase under them.",
            does: [{ press: "{briefs.edit}" }],
            shows: "Phase 5",
          },
          {
            says: "Write in one to change that phase. One you empty is left out.",
            does: [
              { click: "Phase 5" },
              { write: "Clean up\nTake out the old CSV code\nUpdate the guide, with a picture of the new button" },
            ],
            shows: "with a picture of the new button",
          },
          {
            says: "Esc is done with them. Nothing starts before you press Start.",
            does: [{ press: "Esc" }],
            shows: "Edit a brief",
          },
        ],
      },
    },
    {
      id: "its-pictures",
      name: "A picture for a session it starts",
      does: "The coordinator passes a picture you sent on to the sessions whose work it is about. You see who gets which before you press Start, and can leave one out.",
      wayIn: "Paste a picture in a message to a coordinator. It stands under the session's brief in the proposal.",
      keys: "{briefs.picture} goes to the next picture · ↵ leaves it out",
      needs: "A coordinator.",
      shortcuts: [
        "Coordinator: Go to the next picture a coordinator's proposal passes on",
        "Coordinator: Leave out the picture you are on, in a coordinator's proposal",
      ],
      place: "home",
      demonstration: {
        from: "it passes pictures on",
        steps: [
          {
            says: "You sent two pictures. Each stands under the session that gets it.",
            does: [],
            shows: "Gets image 1",
          },
          {
            says: "{briefs.picture} goes to the × of the first.",
            does: [{ press: "{briefs.picture}" }],
            shows: "Gets image 1×↵",
          },
          {
            says: "{briefs.picture} again goes to the next, and ↵ leaves that one out. #4215 starts without it.",
            does: [{ press: "{briefs.picture} ↵" }],
            shows: { gone: "Gets image 2" },
          },
        ],
      },
    },
    {
      id: "its-sessions",
      name: "Its sessions, each in a worktree",
      does: "Each works in a folder and on a branch of its own, and tells the coordinator how it went. Type “open PR” or “merge it” to the coordinator, and it has the session do that once you allow it.",
      wayIn: "Indented under the coordinator's row in the sidebar.",
      needs: "A coordinator.",
      place: "home",
      demonstration: {
        from: "three at work",
        steps: [
          {
            says: "Its sessions stand under it in the sidebar, each with what it does now.",
            does: [],
            shows: "3 sessions · 3 working",
          },
          {
            says: "Click one to open it. It starts with the brief the coordinator gave it, in a worktree of its own.",
            does: [{ click: "#4211 Date filter", in: "Sessions" }],
            shows: "Coordinator · brief",
          },
          {
            says: "When it is done, it reports to the coordinator what it did and what it learned.",
            does: [{ happens: "#4211 is done" }],
            shows: "Report · to the coordinator",
          },
        ],
      },
    },
    {
      id: "fold-its-sessions",
      name: "Fold its sessions",
      does: "Folds the sessions under a coordinator to its one row in the sidebar, which still counts how they do and says when one needs you. It stays so when you start MoonVane again.",
      wayIn: "The arrow on the coordinator's row in the sidebar.",
      keys: "← · →",
      needs: "A coordinator with sessions.",
      shortcuts: ["Everywhere: Fold a coordinator's sessions under its row in the sidebar, or show them"],
      place: "home",
      demonstration: {
        from: "three at work",
        steps: [
          {
            says: "The arrow folds them to the coordinator's row, which goes on counting them.",
            does: [{ click: "Fold its sessions", in: "Sessions" }],
            shows: "Show its sessions",
          },
          {
            says: "The arrow shows them again.",
            does: [{ click: "Show its sessions", in: "Sessions" }],
            shows: "Fold its sessions",
          },
        ],
      },
    },
    {
      id: "its-overview",
      name: "Overview",
      does: "Its sessions by what they need, and what they cost today. It uses no tokens.",
      wayIn: "Beside the coordinator's conversation.",
      needs: "A coordinator.",
      place: "home",
      demonstration: {
        from: "three at work",
        steps: [
          {
            says: "Overview stands beside the conversation. MoonVane makes it from the sessions' rows, so it costs no tokens.",
            does: [],
            shows: "Working · 3",
          },
          {
            says: "#4211 asks you something, so it moves to Needs you, over the ones that work.",
            does: [{ happens: "#4211 asks" }],
            shows: "Needs you · 1",
          },
          {
            says: "Click a session there to open it.",
            does: [{ click: "#4211 Date filter", in: "Overview" }],
            shows: "A filter that ends on the 31st shows reports from the 31st.",
          },
        ],
      },
    },
    {
      id: "wakes",
      name: "Wakes",
      does: "MoonVane tells the coordinator what happened in its sessions, a minute after. Between wakes it runs nothing.",
      wayIn: "“MoonVane woke it” in its conversation; click for all it was told.",
      needs: "A coordinator.",
      place: "home",
      demonstration: {
        from: "three at work",
        steps: [
          { says: "The coordinator sleeps while its sessions work.", does: [], shows: "until something happens" },
          {
            says: "#4211 puts up a question. The coordinator still sleeps, for up to a minute.",
            does: [{ happens: "#4211 asks" }],
            shows: "Needs you · 1",
          },
          {
            says: "Then MoonVane wakes it. It says how things stand, and sleeps again.",
            does: [{ happens: "A minute has gone" }],
            shows: "#4211 waits for your answer. The other two are working.",
          },
          {
            says: "Click what woke it for all it was told.",
            does: [{ click: "09:30" }],
            shows: "put up a question card for the person",
          },
        ],
      },
    },
    {
      id: "take-back",
      name: "Decided without you, and Take back",
      does: "Lists what it told its sessions on your word, and which word. Take back ends that word, and asks first while the session works on it.",
      wayIn: "Under one of its turns; Take back undoes the newest.",
      keys: "{coordinator.takeBack} takes back the newest",
      needs: "A coordinator.",
      shortcuts: [
        "Coordinator: Take back what a coordinator decided last without you",
        "Coordinator: Stop the session that works on it, when Take back asks",
        "Coordinator: Let that session end its turn first, when Take back asks",
        "Coordinator: Don't take it back, when Take back asks",
      ],
      place: "home",
      demonstration: {
        from: "it decided two things",
        steps: [
          {
            says: "The coordinator told two sessions something on your word. Each line says which word.",
            does: [],
            shows: "Decided without you · 2",
          },
          {
            says: "{coordinator.takeBack} takes back the newest. That session is told to do nothing more on it, and your word no longer counts.",
            does: [{ press: "{coordinator.takeBack}" }],
            shows: "was told the message no longer stands and to wait for you.",
          },
          {
            says: "↵ opens that session. What it had done already is still there, for you to keep or revert.",
            does: [{ press: "↵" }],
            shows: "Coordinator · taken back at 12:12",
          },
        ],
      },
    },
    {
      id: "rules",
      name: "Rules",
      does: "What it may settle without you: your standing rules, your words for this work, and what no rule can change.",
      wayIn: "The Rules tab over its conversation.",
      keys: "{rules.add} adds a rule",
      needs: "A coordinator.",
      shortcuts: ["Coordinator: Add a standing rule, on a coordinator's Rules"],
      place: "home",
      demonstration: {
        from: "it has rules",
        steps: [
          {
            says: "The Rules tab says what the coordinator may settle without you, and what stays yours whatever the rules.",
            does: [{ click: "Rules" }],
            shows: "Push, merge, and anything sent to Azure DevOps or GitHub",
          },
          {
            says: "{rules.add} adds a standing rule, which stays until you remove it.",
            does: [{ press: "{rules.add}" }],
            shows: "What it may do without asking, in one line",
          },
          {
            says: "Write it in one line, and ↵ saves it.",
            does: [{ write: "Fix a lint error a session leaves" }, { press: "↵" }],
            shows: "Fix a lint error a session leaves",
          },
        ],
      },
    },
    {
      id: "reply-to-a-session",
      name: "Reply to a session that asks",
      does: "Answer a question the coordinator left to you, with one press where the session gave answers, or make a rule of it.",
      wayIn: "Under the coordinator's turn.",
      keys: "↵ replies · {coordinator.makeRule} makes it a rule",
      needs: "A coordinator.",
      shortcuts: [
        "Coordinator: Reply to the session that asks, or open the one shown, under a coordinator's turn",
        "Coordinator: Make a standing rule of a session's question, under a coordinator's turn",
      ],
      place: "home",
      demonstration: {
        from: "one asks what no rule covers",
        steps: [
          {
            says: "#4215 asked for a new dependency. Nothing you said covers that, so the coordinator leaves it to you.",
            does: [],
            shows: "#4215 asks something I may not answer.",
          },
          {
            says: "{coordinator.makeRule} makes a rule of it, for the next time. It starts from a draft.",
            does: [{ press: "{coordinator.makeRule}" }],
            shows: "draft, from #4215's question at 12:40",
          },
          {
            says: "Save it, and go back to the conversation.",
            does: [{ click: "Save rule" }, { click: "Conversation" }],
            shows: "It covers the next time, not this one.",
          },
          {
            says: "Reply to #4215 opens it, to answer this one yourself.",
            does: [{ click: "Reply to #4215" }],
            shows: "The export builds its rows now, but nothing writes the file.",
          },
          {
            says: "Write your answer and send it. The session goes on.",
            does: [{ write: "Yes, add it. Pin the version." }, { press: "↵" }, { happens: "#4215 goes on" }],
            shows: "pinned to one version.",
          },
        ],
      },
    },
    {
      id: "coordinator-notes",
      name: "Notes",
      does: "What its sessions learned about the repository, for the next ones to read.",
      wayIn: "The Notes tab over its conversation.",
      keys: "{notes.add} writes one · {notes.edit} edits",
      needs: "A coordinator.",
      shortcuts: [
        "Coordinator: Edit the note you are on, on a coordinator's Notes",
        "Coordinator: Write a note, on a coordinator's Notes",
      ],
      place: "home",
      demonstration: {
        from: "it has notes",
        steps: [
          {
            says: "The Notes tab holds what its sessions learned. Each new session reads the list of subjects first.",
            does: [{ click: "Notes" }],
            shows: "The install fails on the old lockfile after the upgrade.",
          },
          {
            says: "{notes.add} writes one of your own, with a subject.",
            does: [{ press: "{notes.add}" }, { write: "Reports" }],
            shows: "What a later session should know, in one line",
          },
          {
            says: "Write what a later session should know, and ↵ saves it.",
            does: [
              { click: "Note" },
              { write: "The report list has 40,000 rows in production. Test with many." },
              { press: "↵" },
            ],
            shows: "from you",
          },
        ],
      },
    },
    {
      id: "landing",
      name: "Landing",
      does: "The order to push its sessions in, worked out from git, with why each stands where it does. Commit keeps what one left uncommitted.",
      wayIn: "The Landing tab over its conversation.",
      keys: "J K move a session, {landing.commit} commits",
      needs: "A coordinator.",
      shortcuts: [
        "Coordinator: Open Landing, once all of a coordinator's sessions are done",
        "Coordinator: Move the picked session down or up the order, on a coordinator's Landing",
        "Coordinator: Commit what a session left uncommitted, on a coordinator's Landing",
      ],
      place: "home",
      demonstration: {
        from: "all four are done",
        steps: [
          {
            says: "All four sessions are done, and nothing is pushed.",
            does: [],
            shows: "You push them and open their pull requests on Landing.",
          },
          {
            says: "⌘↵ opens Landing: the order to push them in, and why each stands where it does.",
            does: [{ press: "⌘↵" }],
            shows: "built on 2, so it goes after it",
          },
          {
            says: "K moves the last one up. The build fix can go anywhere, so nothing is in its way.",
            does: [{ press: "K" }],
            shows: "your order",
          },
        ],
      },
    },
    {
      id: "push-in-this-order",
      name: "Push and open drafts",
      does: "Pushes each branch after the other, and opens a draft pull request for each on GitHub or in Azure DevOps.",
      wayIn: "The button on Landing.",
      keys: "⌘↵",
      needs: "A coordinator; GitHub or Azure DevOps for the pull requests.",
      shortcuts: ["Coordinator: Push a coordinator's sessions in this order, on its Landing"],
      place: "home",
      demonstration: {
        from: "all four are done",
        steps: [
          {
            says: "Landing has the order, and every session is ready.",
            does: [{ click: "Landing" }],
            shows: "Pushes 4 branches",
          },
          {
            says: "⌘↵ pushes each branch after the other, and opens a draft pull request for each. Here nothing leaves the example.",
            does: [{ press: "⌘↵" }],
            shows: "Opened 4 draft pull requests",
          },
        ],
      },
    },
    {
      id: "leave-one-out",
      name: "Leave a session out",
      does: "A session you untick on Landing stays on your computer, unpushed and without a pull request, until you tick it again.",
      wayIn: "The tick on its row on Landing.",
      needs: "A coordinator.",
      place: "home",
      demonstration: {
        from: "all four are done",
        steps: [
          {
            says: "On Landing every session is ticked, so all four go out.",
            does: [{ click: "Landing" }],
            shows: "Push and open 4 drafts",
          },
          {
            says: "Untick the date filter, and it stays here. The report export is built on it, so it waits.",
            does: [{ click: "Send #4211 Date filter" }],
            shows: "1 stays here, and 1 waits for it.",
          },
          {
            says: "⌘↵ sends the other two.",
            does: [{ press: "⌘↵" }],
            shows: "Opened 2 draft pull requests",
          },
        ],
      },
    },
    {
      id: "several-repositories",
      name: "Several repositories",
      does: "One coordinator can work in more than one, such as an API and the site that calls it.",
      wayIn: "Add a folder, over its conversation.",
      keys: "{coordinator.addFolder}",
      needs: "A coordinator.",
      shortcuts: ["Coordinator: Add a folder a coordinator works in"],
      place: "home",
      demonstration: {
        from: "a second folder",
        steps: [
          {
            says: "The strip over the conversation says where the coordinator works: in shop-web.",
            does: [],
            shows: "3 worktrees",
          },
          {
            says: "{coordinator.addFolder} adds a folder. In your app this opens the folder picker. Here it answers with shop-api.",
            does: [{ press: "{coordinator.addFolder}" }],
            shows: "shop-api",
          },
          {
            says: "A session it starts there gets a worktree of shop-api.",
            does: [{ happens: "It starts one there" }],
            shows: "4 sessions · 3 working · 1 done",
          },
        ],
      },
    },
    {
      id: "its-own-questions",
      name: "Its own questions",
      does: "When two of its sessions would collide and nothing you said settles it, it asks you which goes first.",
      wayIn: "Over its message box, and a card in Needs you.",
      needs: "A coordinator.",
      place: "home",
      demonstration: {
        from: "two would conflict",
        steps: [
          {
            says: "Two sessions changed the same lines, and nothing you said tells which goes first. So the coordinator asks.",
            does: [],
            shows: "The coordinator has a question",
          },
          {
            says: "In the message box, 1 picks the first answer and ⌘↵ sends it. The coordinator tells the session that gives way.",
            does: [{ press: "{session.message} 1 ⌘↵" }, { happens: "It tells #4215" }],
            shows: "Told #4215 to rebase on #4220's branch.",
          },
        ],
      },
    },
    {
      id: "start-it-again",
      name: "Start it again",
      does: "When the coordinator or one of its sessions stops, it says how far it was and you start it again.",
      wayIn: "On the turn that stopped, or under the coordinator's turn.",
      keys: "{session.restart}",
      needs: "A coordinator.",
      place: "home",
      demonstration: {
        from: "one has stopped",
        steps: [
          {
            says: "#4215 stopped with an error. The coordinator says how far it was, and that it may not start it again.",
            does: [],
            shows: "no rule lets me restart a session",
          },
          {
            says: "{session.restart} starts it again, in its own worktree with its work still there.",
            does: [{ press: "{session.restart}" }],
            shows: "3 sessions · 1 working · 2 done",
          },
        ],
      },
    },
    {
      id: "queue-and-limits",
      name: "Queue and limits",
      does: "How many sessions run at a time, how many turns each gets, and how much of your plan they may use.",
      wayIn: "Settings › Sessions › Coordinator; Raise for today, under its turn.",
      keys: "{coordinator.raiseShare} raises it for today",
      needs: "A coordinator.",
      shortcuts: ["Coordinator: Raise the share of the 5-hour window for today, under a coordinator's turn"],
      settings: ["coordinatorSessions", "coordinatorTurns", "coordinatorDollars", "coordinatorShare"],
      place: "settings:sessions",
      demonstration: {
        from: "the window is nearly used",
        steps: [
          {
            says: "80% of the 5-hour window is used, so a new session waits in the queue.",
            does: [],
            shows: "Queued · 1",
          },
          {
            says: "{coordinator.raiseShare} raises the limit for today, and the session starts.",
            does: [{ press: "{coordinator.raiseShare}" }],
            shows: "Raised for today.",
          },
          {
            says: "Settings has the limits: how many sessions, how many turns, how many dollars and how much of the window.",
            does: [{ click: "More" }, { click: "Settings", in: "More" }, { click: "Sessions" }],
            shows: "No new sessions past this share of the 5-hour window",
          },
        ],
      },
    },
    {
      id: "back-after-a-quit",
      name: "Back after MoonVane was quit",
      does: "It says which sessions were cut off, and lets them go on where a rule of yours says so.",
      wayIn: "Its first turn once MoonVane opens again.",
      needs: "A coordinator.",
      place: "home",
      demonstration: {
        from: "the morning after",
        steps: [
          {
            says: "MoonVane was closed for the night. The coordinator says which two sessions were cut off, and that they go on.",
            does: [],
            shows: "Two sessions were cut mid-turn, and I sent both on.",
          },
          {
            says: "Your rule “Go on after a restart” let it. Click what woke it for all it was told.",
            does: [{ click: "08:05" }],
            shows: "was cut off in the middle of a turn when MoonVane closed",
          },
          {
            says: "That rule is one of the standing ones in Rules.",
            does: [{ click: "Rules" }],
            shows: "stay until you remove them",
          },
        ],
      },
    },
  ],
};
