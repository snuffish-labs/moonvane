import type { FeatureGroup } from "./feature.js";

const DEVOPS = "An Azure DevOps sign-in.";
const EITHER = "An Azure DevOps sign-in, or repositories you track on GitHub.";

export const WORK_ITEMS: FeatureGroup = {
  name: "Work items",
  starts: async () => (await import("../../example/starts/work-items.js")).starts,
  features: [
    {
      id: "connect-azure-devops",
      name: "Connect Azure DevOps",
      does: "Sign in with a token or the Azure CLI, and pick the team you follow.",
      wayIn: "Settings › Accounts, or Work in the sidebar before you have signed in.",
      needs: "An Azure DevOps account.",
      place: "settings:accounts",
      demonstration: {
        from: "signed out",
        steps: [
          {
            says: "{window.devops} opens Work. Before you have signed in it says so, with a way to Settings.",
            does: [{ press: "{window.devops}" }],
            shows: "Sign in to Azure DevOps to see your work items here.",
          },
          {
            says: "Settings › Accounts takes a token for your organization, or your Azure CLI sign-in.",
            does: [{ click: "Open Settings" }, { click: "Accounts" }],
            shows: "Use the Azure CLI",
          },
          {
            says: "Type the organization and the token, and sign in. Here both are made up, and nobody is asked.",
            does: [
              { click: "Organization" },
              { write: "contoso" },
              { click: "Personal access token" },
              { write: "a-made-up-token" },
              { click: "Sign in" },
            ],
            shows: "Pick the team whose sprint you follow.",
          },
          {
            says: "Follow your team, and Work shows its sprint.",
            does: [{ click: "Follow shop / Payments" }],
            shows: { gone: "Pick the team whose sprint you follow." },
          },
        ],
      },
    },
    {
      id: "connect-github",
      name: "Connect GitHub",
      does: "Uses the GitHub CLI's sign-in, and reads your pull requests and issues in the repositories you tick.",
      wayIn: "Settings › Accounts, Use the GitHub CLI.",
      needs: "The GitHub CLI, signed in with gh auth login.",
      place: "settings:accounts",
      demonstration: {
        from: "GitHub not used yet",
        steps: [
          {
            says: "Settings › Accounts has GitHub under Azure DevOps. MoonVane uses the GitHub CLI's sign-in.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Accounts", in: "Settings sections" },
            ],
            shows: "Use the GitHub CLI",
          },
          {
            says: "Use it, and MoonVane finds your repositories. It reads none of them yet.",
            does: [{ click: "Use the GitHub CLI" }],
            shows: "None yet. MoonVane reads a repository once you tick it.",
          },
          {
            says: "Type a part of a name, and ↵ ticks the first that matches.",
            does: [{ click: "Find a repository to track" }, { write: "atlas" }, { press: "↵" }],
            shows: "Stop tracking",
          },
          {
            says: "{window.devops} has your issues there, among your other work.",
            does: [{ press: "{window.devops}" }],
            shows: "Paste coordinates into search",
          },
        ],
      },
    },
    {
      id: "my-work",
      name: "My work",
      does: "Your open items by what their state means, with what needs you on top.",
      wayIn: "Work in the sidebar.",
      keys: "{window.devops} · {leader} {space.devops}",
      needs: EITHER,
      shortcuts: ["Everywhere: Show your work", "Space: Work"],
      commands: ["devops"],
      line: ["devops"],
      views: ["devops"],
      place: "devops",
      demonstration: {
        from: "a comment on its way",
        steps: [
          {
            says: "{window.devops} shows your open items. The ones with a comment that waits for you are on top.",
            does: [{ press: "{window.devops}" }],
            shows: "2 need you: comments.",
          },
          {
            says: "The others stand by what their state means, whatever your team calls it.",
            does: [],
            shows: "In progress, 1",
          },
          {
            says: "Mikael asks you something on a task that was up next, and it moves to the top.",
            does: [{ happens: "a comment comes" }],
            shows: "3 need you: comments.",
          },
        ],
      },
    },
    {
      id: "item-beside-the-list",
      name: "The picked item beside its list",
      does: "Read an item, its tasks and the comment that waits for you without leaving the list.",
      wayIn: "Click a row, in a window with room for it.",
      needs: EITHER,
      place: "devops",
      noDemonstration:
        "The example's window is seldom wide enough for a panel beside the list, and without it a click opens the item's page.",
    },
    {
      id: "work-item-page",
      name: "A work item's page",
      does: "Its description, criteria, tasks, discussion and details. A long description folds by its headings.",
      wayIn: "Open, or double-click a row.",
      keys: "↵ · → ← unfold and fold · {devops.details} details",
      needs: EITHER,
      shortcuts: [
        "Work: Open the work item",
        "Work: Open the next part of a long description on a work item's page, or fold the last one; with ⇧, all of them",
        "Work: Show or hide a work item's details, in a narrow window",
      ],
      place: "devops",
      demonstration: {
        from: "a long description",
        // A folded part shows its lines on one line with dots between them, so two that meet are in an open one.
        steps: [
          {
            says: "{window.devops} shows your work, and its first item is picked.",
            does: [{ press: "{window.devops}" }],
            shows: "2 need you: comments.",
          },
          { says: "↵ opens it on a page of its own.", does: [{ press: "↵" }], shows: "Acceptance criteria" },
          {
            says: "A long description is folded by its headings. → opens the next part.",
            does: [{ press: "→" }],
            shows: "1 day and 3 daysThe bank does not answer",
          },
          {
            says: "⇧→ opens all of them. ← folds the last one again.",
            does: [{ press: "⇧→" }],
            shows: "Move the clock one hour forwardSee one retry",
          },
        ],
      },
    },
    {
      id: "item-history",
      name: "An item's history",
      does: "Who changed what and when, with the lines that differ.",
      wayIn: "The button at the end of the details on its page.",
      keys: "{devops.history}",
      needs: DEVOPS,
      shortcuts: ["Work: Show or hide a work item's history, on its page"],
      place: "devops",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "You are on an item's page.",
            does: [{ press: "{window.devops}" }, { click: "Retry declined card payments", twice: true }],
            shows: "Acceptance criteria",
          },
          {
            says: "{devops.history} shows who changed what and when, with the lines that differ.",
            does: [{ press: "{devops.history}" }],
            shows: "The customer is charged once per order",
          },
          {
            says: "The older changes are one click away, back to who created it.",
            does: [{ click: "Show 13 older changes" }],
            shows: "created it",
          },
        ],
      },
    },
    {
      id: "write-in-the-discussion",
      name: "Write in the discussion",
      does: "A sheet shows all that is sent and who gets an email, before anything goes.",
      wayIn: "The field on an item's page, beside a list or in Threads.",
      keys: "{devops.reply} · ⌘↵ posts",
      needs: EITHER,
      shortcuts: ["Work: Write in the discussion, on a work item's page and in Threads"],
      place: "devops",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "Anna waits for your answer on this item.",
            does: [{ press: "{window.devops}" }, { click: "Retry declined card payments", twice: true }],
            shows: "Anna L. waits for your answer.",
          },
          {
            says: "{devops.reply} goes to the field, and you write.",
            does: [{ press: "{devops.reply}" }, { write: "In the customer's. The order knows it." }],
            shows: "Post to #9012",
          },
          {
            says: "⌘↵ posts nothing yet. A sheet shows all that is sent, and who gets an email.",
            does: [{ press: "⌘↵" }],
            shows: "This is everything that is sent, as you.",
          },
          {
            says: "⌘↵ on the sheet sends it. Here it stays in the example.",
            does: [{ press: "⌘↵" }],
            shows: "just now",
          },
        ],
      },
    },
    {
      id: "name-and-link-in-a-comment",
      name: "Name people and link items",
      does: "Pick a person, a work item or a pull request from a list as you type. Each goes out as a link.",
      wayIn: "@, # or ! in a comment on a work item.",
      keys: "@ · # · !",
      needs: EITHER,
      shortcuts: [
        "Work: Name someone, in a comment on a work item",
        "Work: Link a work item, in a comment on one",
        "Work: Link a pull request, in a comment on a work item",
      ],
      place: "devops",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "You write in an item's discussion. @ and a few letters list the people to name.",
            does: [
              { press: "{window.devops}" },
              { click: "Retry declined card payments", twice: true },
              { click: "Write to the team" },
              { write: "@jo" },
            ],
            shows: "Johanna Ek",
          },
          {
            says: "↵ takes the first. # finds a work item by its number or its words.",
            does: [{ press: "↵" }, { write: "@Johanna Ek look at #card" }],
            shows: "Refund webhook writes the first six digits",
          },
          {
            says: "! finds a pull request the same way.",
            does: [{ write: "@Johanna Ek look at #9052 and !mask" }],
            shows: "Mask card data in logs",
          },
          {
            says: "The sheet says who gets an email and what each number links to, before you send it.",
            does: [{ press: "↵ ⌘↵" }],
            shows: "!1468 Mask card data in logs",
          },
        ],
      },
    },
    {
      id: "move-an-item",
      name: "Move an item",
      does: "To another state, the next sprint or the backlog, once you have read what is sent.",
      wayIn: "Move, or the item's state on its page.",
      keys: "{devops.move}",
      needs: EITHER,
      shortcuts: ["Work: Move the work item to another state or sprint, from its page or the board"],
      place: "devops",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "You are on an item's page.",
            does: [{ press: "{window.devops}" }, { click: "Retry declined card payments", twice: true }],
            shows: "Acceptance criteria",
          },
          {
            says: "{devops.move} lists the states it can go to, the next sprint and the backlog.",
            does: [{ press: "{devops.move}" }],
            shows: "Resolved…",
          },
          {
            says: "3 picks Resolved, and a sheet shows what is sent. It says which tasks aren't done.",
            does: [{ press: "3" }],
            shows: "of its tasks aren't done",
          },
          {
            says: "⌘↵ sends it, and the item is resolved. Here that is only in the example.",
            does: [{ press: "⌘↵" }],
            shows: "User Story · Resolved",
          },
        ],
      },
    },
    {
      id: "give-an-issue",
      name: "Who has an issue, and its milestone",
      does: "Tick everyone who is to have it, or pick another milestone, once you have read what is sent.",
      wayIn: "Assigned and Milestone, under Details on the issue's page.",
      keys: "{devops.people} · {devops.milestone}",
      needs: "Repositories you track on GitHub.",
      shortcuts: [
        "Work: Change who has an issue on GitHub, on its page",
        "Work: Change the milestone of an issue on GitHub, on its page",
      ],
      place: "devops",
      noDemonstration: "The example has no issues on GitHub.",
    },
    {
      id: "edit-an-item",
      name: "Edit an item's text",
      does: "Change the title, the description or the criteria, and see the old beside the new before it is sent.",
      wayIn: "Edit beside each of them, on the item's page.",
      keys: "{devops.edit}",
      needs: EITHER,
      shortcuts: ["Work: Edit the text of the work item, on its page"],
      place: "devops",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "The description on this page says less than you have agreed by now.",
            does: [{ press: "{window.devops}" }, { click: "Retry declined card payments", twice: true }],
            shows: "Acceptance criteria",
          },
          {
            says: "{devops.edit} opens the description where it stands.",
            does: [
              { press: "{devops.edit}" },
              { write: "Try a declined card again, at most three times, before we cancel the order." },
            ],
            shows: "Save",
          },
          {
            says: "⌘↵ shows the old text and what it becomes, before anything is sent.",
            does: [{ press: "⌘↵" }],
            shows: "Becomes",
          },
          {
            says: "⌘↵ again sends it. {devops.history} shows your edit in the history, here only in the example.",
            does: [{ press: "⌘↵ {devops.history}" }],
            shows: "changed the description",
          },
        ],
      },
    },
    {
      id: "format-while-you-write",
      name: "Write with formatting",
      does: "The text looks as it will be read while you write it, and only what you change is written anew.",
      wayIn: "Select words in a description, a comment or a handoff you write, or press / on an empty line.",
      keys: "{write.markdown}",
      needs: EITHER,
      shortcuts: [
        "Everywhere: Show the text you write as markdown, or as it will look",
        "Everywhere: Make the selected words bold, italic or code, while you write",
        "Everywhere: Link the selected words, while you write",
        "Everywhere: Add a table, a list, code or another block, while you write",
      ],
      place: "devops",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "{devops.edit} opens the description, and it looks as it did when you read it.",
            does: [
              { press: "{window.devops}" },
              { click: "Retry declined card payments", twice: true },
              { press: "{devops.edit}" },
            ],
            shows: "Preview",
          },
          {
            says: "Select some words, and a menu over them makes them bold, a link or a heading.",
            does: [{ select: "one order in thirty" }],
            shows: "Bold",
          },
          {
            says: "Now they are bold. {write.markdown} shows the same text as markdown, where you can write too.",
            does: [{ click: "Bold" }, { press: "{write.markdown}" }],
            shows: "**one order in thirty**",
          },
        ],
      },
    },
    {
      id: "check-the-criteria",
      name: "Check the acceptance criteria",
      does: "Claude holds each against the item's pull request, and says which are met and by what file.",
      wayIn: "Check the criteria, on an item's page.",
      keys: "{devops.criteria}",
      needs: "An Azure DevOps sign-in, and an item with criteria and an open pull request.",
      shortcuts: ["Work: Have Claude check a work item's acceptance criteria against its pull request"],
      place: "devops",
      demonstration: {
        from: "criteria nobody checked",
        steps: [
          {
            says: "This item has criteria and an open pull request, and nobody has checked one against the other.",
            does: [{ press: "{window.devops}" }, { click: "Retry declined card payments", twice: true }],
            shows: "Claude hasn't held the criteria against !1493 yet.",
          },
          {
            says: "{devops.criteria} has Claude hold each of them against the pull request.",
            does: [{ press: "{devops.criteria}" }],
            shows: "3 of 5 criteria are met.",
          },
          { says: "Each says how it stands, and which file shows it.", does: [], shows: "retryPolicy.test.ts" },
        ],
      },
    },
    {
      id: "start-with-claude",
      name: "Start with Claude",
      does: "Starts a session on the item. While it is open the button goes to it, and the item's mark shows how it is doing.",
      wayIn: "On top of the details on an item's page, or in the panel beside a list.",
      keys: "{devops.start}",
      needs: EITHER,
      place: "devops",
      demonstration: {
        from: "a task to start",
        steps: [
          {
            says: "You are in your work, and the next task is an email to the customer.",
            does: [{ press: "{window.devops}" }],
            shows: "Next, 2",
          },
          {
            says: "J goes down to it, and {devops.start} gets a session ready. It lists what Claude reads, and you can leave parts out.",
            does: [{ press: "J J J {devops.start}" }],
            shows: "Claude reads these.",
          },
          {
            says: "↵ starts it, and Claude goes to work.",
            does: [{ press: "↵" }, { happens: "Claude begins" }],
            shows: "I'll read how the retries end first.",
          },
          {
            says: "Back in Work the task stands under With Claude, and {devops.start} goes to its session.",
            does: [{ press: "{window.devops}" }],
            shows: "With Claude",
          },
        ],
      },
    },
    {
      id: "sprint",
      name: "Sprint",
      does: "What stands still, what moves and what is done in your team's sprint, and how far it is.",
      wayIn: "The Sprint tab in Work.",
      keys: "[ ] other sprints",
      needs: DEVOPS,
      shortcuts: ["Work: Go to the sprint before or after, in Sprint"],
      place: "devops:sprint",
      demonstration: {
        from: "other sprints",
        steps: [
          {
            says: "The Sprint tab shows the team's sprint: what stands still first, then what moves.",
            does: [{ press: "{window.devops}" }, { click: "Sprint" }],
            shows: "Sprint 51",
          },
          {
            says: "[ goes to the sprint before, with what was left over.",
            does: [{ press: "[" }],
            shows: "Payment pending, from checkout to support",
          },
          {
            says: "] goes on to the ones that come, and says what isn't ready yet.",
            does: [{ press: "] ]" }],
            shows: "Pay with a gift card and a card in the same order",
          },
        ],
      },
    },
    {
      id: "sprint-board",
      name: "The sprint as a board",
      does: "The tasks in your team's own columns. Click one to see it beside them, and move it once you have read what is sent.",
      wayIn: "Board, over the sprint.",
      keys: "{devops.board} · H L columns · J K tasks",
      needs: DEVOPS,
      shortcuts: [
        "Work: Show the sprint as a board, or as a list, in Sprint",
        "Work: Go to the column on the left or right, on the board",
      ],
      place: "devops:sprint",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "You are in the team's sprint.",
            does: [{ press: "{window.devops}" }, { click: "Sprint" }],
            shows: "Sprint 51",
          },
          {
            says: "{devops.board} shows it as a board, with your team's own columns.",
            does: [{ press: "{devops.board}" }],
            shows: { picked: "Board" },
          },
          {
            says: "L goes to the next column, and {devops.move} says where its picked task can go. J and K go through the tasks.",
            does: [{ press: "L {devops.move}" }],
            shows: "Move to",
          },
          {
            says: "4 picks Done, and a sheet shows what is sent.",
            does: [{ press: "4" }],
            shows: "This is everything that is sent, as you.",
          },
          {
            says: "⌘↵ sends it, and the card moves. Here that is only in the example.",
            does: [{ press: "⌘↵" }],
            shows: "13 of 35 tasks done",
          },
        ],
      },
    },
    {
      id: "fold-a-column",
      name: "Fold a column of the board",
      does: "It becomes a narrow strip with its name and count, so the others get its room. Empty ones and what is done start that way.",
      wayIn: "The name of a column on the sprint's board, and the strip to open it again.",
      needs: DEVOPS,
      place: "devops:sprint",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "You are in the team's sprint, and {devops.board} shows it as a board.",
            does: [{ press: "{window.devops}" }, { click: "Sprint" }, { press: "{devops.board}" }],
            shows: "Currency rounding that matches the old report to the cent",
          },
          {
            says: "A press on To do folds the column. The others get its room.",
            does: [{ click: "To do" }],
            shows: { gone: "Currency rounding that matches the old report to the cent" },
          },
          {
            says: "A press on its strip opens it again.",
            does: [{ click: "To do" }],
            shows: "Currency rounding that matches the old report to the cent",
          },
        ],
      },
    },
    {
      id: "drag-a-card",
      name: "Drag a card to another column",
      does: "The task moves at once, and Undo takes it back. Columns that the team's process doesn't let it go to fade.",
      wayIn: "Drag a card on the sprint's board.",
      keys: "⌘Z takes it back",
      needs: DEVOPS,
      shortcuts: ["Work: Send the card you just dropped in another column back, on the board"],
      place: "devops:sprint",
      noDemonstration: "It is all in the drag, which the example can't do for you.",
    },
    {
      id: "sprint-view",
      name: "Group and filter the sprint",
      does: "By progress, person, epic or type, and only yours or only bugs. MoonVane remembers it for each team.",
      wayIn: "View, on the Sprint tab.",
      keys: "{devops.sprintView}",
      needs: DEVOPS,
      shortcuts: ["Work: Group the sprint and pick what it shows, in Sprint"],
      place: "devops:sprint",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "The sprint goes by progress: what stands still, what moves and what is done.",
            does: [{ press: "{window.devops}" }, { click: "Sprint" }],
            shows: "Group by progress",
          },
          { says: "Mine leaves out what others do.", does: [{ click: "Mine" }], shows: { picked: "Mine" } },
          {
            says: "{devops.sprintView} says how it is grouped and what it shows.",
            does: [{ press: "{devops.sprintView}" }],
            shows: "Remembered for Payments",
          },
          {
            says: "Pick Epic, Type or Person to group it by that. MoonVane remembers it for the team.",
            does: [{ click: "Person", in: "View" }],
            shows: "Group by person",
          },
        ],
      },
    },
    {
      id: "suggest-tasks",
      name: "Have Claude suggest tasks",
      does: "Claude splits an item the way your team splits others, or an issue on GitHub. You change them, and Create makes them.",
      wayIn: "Tasks, on an item without any in a coming sprint, or Add on an issue's page.",
      keys: "{devops.tasks} · ⌘↵ creates them",
      needs: EITHER,
      shortcuts: [
        "Work: Have Claude suggest the tasks of an item that has none, in Sprint, or the sub-issues of an issue, on its page",
      ],
      place: "devops:sprint",
      demonstration: {
        from: "a sprint to come",
        steps: [
          {
            says: "You are in the team's sprint.",
            does: [{ press: "{window.devops}" }, { click: "Sprint" }],
            shows: "Sprint 51",
          },
          {
            says: "] goes to the next one, where the first item has no tasks yet.",
            does: [{ press: "]" }],
            shows: "Sprint 52 has two items that aren’t ready.",
          },
          {
            says: "{devops.tasks} has Claude split it the way your team splits others.",
            does: [{ press: "{devops.tasks}" }],
            shows: "6 tasks, 20 h",
          },
          {
            says: "Change what you like. Untick a task and it isn't made.",
            does: [{ click: "Make “Tell support how a split refund looks”" }],
            shows: "5 tasks, 19 h",
          },
          {
            says: "⌘↵ creates them. Here they are only in the example.",
            does: [{ press: "⌘↵" }],
            shows: "Sprint 52 has one item that isn’t ready.",
          },
        ],
      },
    },
    {
      id: "threads",
      name: "Threads",
      does: "The discussions that wait for your answer, those where you wait for others, and the quiet ones.",
      wayIn: "The Threads tab in Work.",
      keys: "{devops.nextDiscussion} next · {devops.notNow} not now · PgUp PgDn",
      needs: EITHER,
      shortcuts: [
        "Work: Go to the next discussion that waits for you, in Threads",
        "Work: Say Not now to the discussion that waits for you, or take that back, in Threads and on a work item's page",
        "Work: Scroll the picked discussion, in Threads",
      ],
      place: "devops:threads",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "Threads has the discussions that wait for your answer on top.",
            does: [{ press: "{window.devops}" }, { click: "Threads" }],
            shows: "Should the email go out in the customer",
          },
          {
            says: "{devops.nextDiscussion} goes to the next one that waits.",
            does: [{ press: "{devops.nextDiscussion}" }],
            shows: "Sara K. asks you",
          },
          {
            says: "{devops.notNow} says Not now. It waits for you no longer, until someone writes again.",
            does: [{ press: "{devops.notNow}" }],
            shows: "Threads · 2",
          },
        ],
      },
    },
    {
      id: "draft-a-reply",
      name: "Draft a reply with Claude",
      does: "Claude writes an answer from the item and its code. Only you see it until you send it.",
      wayIn: "Draft with Claude, in Threads or on an item's page.",
      keys: "{devops.draft} · {devops.editDraft} edits",
      needs: EITHER,
      shortcuts: [
        "Work: Have Claude draft a reply, in Threads",
        "Work: Edit Claude's draft, on a work item's page and in Threads",
      ],
      place: "devops:threads",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "Anna waits for your answer.",
            does: [{ press: "{window.devops}" }, { click: "Threads" }],
            shows: "Draft with Claude",
          },
          {
            says: "{devops.draft} has Claude write one from the item and its code. Only you see it.",
            does: [{ press: "{devops.draft}" }],
            shows: "Claude's draft, from orders.ts:18",
          },
          {
            says: "{devops.editDraft} edits it, and #9012 gets exactly what stands there.",
            does: [{ press: "{devops.editDraft}" }],
            shows: "#9012 gets exactly this text, as you.",
          },
          {
            says: "⌘↵ shows what is sent, and ⌘↵ again sends it. Here it stays in the example.",
            does: [{ press: "⌘↵" }, { press: "⌘↵" }],
            shows: "Threads · 2",
          },
        ],
      },
    },
    {
      id: "a-long-discussion",
      name: "A long discussion summed up",
      does: "Claude puts the earlier comments in a few sentences. You can still read them all.",
      wayIn: "On top of a discussion with more than ten comments, in Threads.",
      keys: "{devops.earlier} shows them all",
      needs: EITHER,
      shortcuts: ["Work: Show or hide the earlier messages of a long discussion, in Threads"],
      place: "devops:threads",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "Threads lists every discussion you are in.",
            does: [{ press: "{window.devops}" }, { click: "Threads" }],
            shows: "Draft with Claude",
          },
          {
            says: "This one has 34 messages. Claude puts the first 30 in a few sentences.",
            does: [{ click: "Move the monthly payout report" }],
            shows: "the new report uses the ledger",
          },
          {
            says: "{devops.earlier} shows them all.",
            does: [{ press: "{devops.earlier}" }],
            shows: "Hide 30 earlier messages",
          },
        ],
      },
    },
    {
      id: "all-items",
      name: "All items",
      does: "Every open item of your team's project, with a search that finds done ones too.",
      wayIn: "The All items tab in Work.",
      keys: "{devops.find} · {devops.itemsView}",
      needs: EITHER,
      shortcuts: [
        "Work: Go to the find field, in All items or from a sprint without items",
        "Work: Pick the order and whether done items show, in All items",
      ],
      place: "devops:all",
      demonstration: {
        from: "all items",
        steps: [
          {
            says: "All items has every open item of the team's project, also the ones that aren't yours.",
            does: [{ press: "{window.devops}" }, { click: "All items" }],
            shows: "Order list jumps to the top after a refund",
          },
          {
            says: "{devops.find} goes to the find field. It finds done ones too.",
            does: [{ press: "{devops.find}" }, { write: "refund" }],
            shows: "Refund part of an order from the admin",
          },
          {
            says: "Esc brings the whole list back.",
            does: [{ press: "Esc" }],
            shows: "Merchants choose which currencies they show",
          },
          {
            says: "{devops.itemsView} says in which order it stands, and whether done items show.",
            does: [{ press: "↓" }, { press: "{devops.itemsView}" }, { click: "Done items too" }],
            shows: "Newest first, open and done",
          },
        ],
      },
    },
    {
      id: "pipelines",
      name: "Pipelines",
      does: "What runs on GitHub and in Azure DevOps, whoever started it: the jobs, the log of each step, and why it failed.",
      wayIn: "The Pipelines tab in Work.",
      keys: "↵ · {devops.why} · {devops.start} fixes · {devops.log} opens it there",
      needs: EITHER,
      shortcuts: ["Work: Open the run, in Pipelines", "Work: Have Claude say why the picked run failed, in Pipelines"],
      place: "devops:pipelines",
      demonstration: {
        from: "a pipeline that failed",
        steps: [
          {
            says: "Pipelines has what runs now, what failed last and what passed last, in both places.",
            does: [{ press: "{window.devops}" }, { click: "Pipelines", in: "Work" }],
            shows: "main is failing in shop-web.",
          },
          {
            says: "Open a run that failed. The step it failed in is open, with its log.",
            does: [{ click: "Show VAT on every line", twice: true }],
            shows: "1 of 212 tests failed",
          },
          {
            says: "{devops.why} has Claude say why, from the log.",
            does: [{ press: "{devops.why}" }],
            shows: "The price formatter now writes a point",
          },
          {
            says: "Esc goes back to the list.",
            does: [{ press: "Esc" }],
            shows: "2 runs go on now and 1 waits to start.",
          },
        ],
      },
    },
    {
      id: "act-on-a-pipeline",
      name: "Act on a pipeline",
      does: "Re-run failed jobs or stages, cancel a running pipeline, or start a manual run on any branch with inputs. Every action confirms on a sheet first.",
      wayIn: "Re-run failed, Cancel run, Run pipeline…, or a row's right-click menu in Pipelines.",
      keys: "{pipelines.rerun} re-runs · {pipelines.cancel} cancels · {pipelines.run} starts",
      needs: EITHER,
      shortcuts: [
        "Work: Re-run the failed jobs or stages of the picked run, in Pipelines",
        "Work: Cancel the running pipeline, in Pipelines",
        "Work: Start a manual pipeline run, in Pipelines",
      ],
      place: "devops:pipelines",
      noDemonstration: "Acting on a pipeline writes to GitHub or Azure DevOps, which the example refuses.",
    },
    {
      id: "pipelines-in-the-title-bar",
      name: "Pipelines in the title bar",
      does: "Says from every view how many pipelines failed last and how many run, with a short list that leads to them.",
      wayIn: "The button at the title bar's end, once a pipeline has run.",
      keys: "{window.pipelines} · ↵ opens a run · {pipelines.all} shows all",
      needs: EITHER,
      shortcuts: [
        "Everywhere: Show how the pipelines do, under the title bar",
        "Work: Show all of them in Work, from the pipelines under the title bar",
      ],
      place: "devops:pipelines",
      demonstration: {
        from: "a pipeline that failed",
        steps: [
          {
            says: "The title bar says how the pipelines do in every view. {window.pipelines} lists what runs and what failed last.",
            does: [{ press: "{window.pipelines}" }],
            shows: "11 more passed last",
          },
          {
            says: "A press on a run, or ↵, opens it in Work with its jobs and its log.",
            does: [{ click: "Show VAT on every line" }],
            shows: "1 of 212 tests failed",
          },
        ],
      },
    },
    {
      id: "one-place",
      name: "One repository or project",
      does: "Shows one repository or project in every list, and folds the others in the sidebar when it is grouped, until you pick everywhere again.",
      wayIn: "The place button at the right end of the title bar, once your work is in more than one place.",
      keys: "{window.place}",
      needs: EITHER,
      shortcuts: ["Everywhere: Show one repository or project in the lists, or all of them"],
      place: "devops",
      demonstration: {
        from: "two places",
        steps: [
          {
            says: "Work has what is yours in every project and repository you follow.",
            does: [{ press: "{window.devops}" }],
            shows: "Everywhere",
          },
          {
            says: "{window.place} lists them. Pick one, and only what is there shows.",
            does: [{ press: "{window.place}" }, { click: "atlas", in: "Show" }],
            shows: { gone: "Everywhere" },
          },
          {
            says: "Pull requests shows the same place, and so does every list, also after a restart.",
            does: [{ press: "{window.pulls}" }],
            shows: "Show everywhere",
          },
          {
            says: "Everywhere brings the rest back.",
            does: [{ press: "{window.place}" }, { click: "Everywhere" }],
            shows: "Everywhere",
          },
        ],
      },
    },
    {
      id: "stand-up",
      name: "Stand-up",
      does: "Claude writes what you did, what you do today and what is in the way, for you to change and copy.",
      wayIn: "Stand-up, on My work.",
      keys: "{devops.standUp} · E edits · C copies",
      needs: EITHER,
      shortcuts: ["Work: Write your stand-up, in My work"],
      place: "devops",
      demonstration: {
        from: "a team's work",
        steps: [
          {
            says: "You are in My work, and the stand-up is about to begin.",
            does: [{ press: "{window.devops}" }],
            shows: "2 need you: comments.",
          },
          {
            says: "{devops.standUp} has Claude write yours from your items, pull requests and sessions.",
            does: [{ press: "{devops.standUp}" }],
            shows: "Finished the worker that charges a card again",
          },
          {
            says: "E edits it, and ⌘↵ is done.",
            does: [
              { press: "E" },
              { write: "Finished the retry worker, and masked card data in the log." },
              { press: "⌘↵" },
            ],
            shows: "Finished the retry worker, and masked card data in the log.",
          },
          {
            says: "C copies it, for you to paste where your team talks. MoonVane sends it nowhere.",
            does: [],
            shows: "Nothing is sent.",
          },
        ],
      },
    },
    {
      id: "a-failed-build-on-my-work",
      name: "A failed build on My work",
      does: "Stands on top with why it failed. Open the log, or fix it in a session.",
      wayIn: "Under the Needs you group on My work.",
      keys: "L opens it · {devops.log} the log · {devops.start} fixes it",
      needs: EITHER,
      shortcuts: [
        "Work: Open the log of the failed build, in My work and on a work item's page, or the run where it ran, in Pipelines",
        "Work: Open a row in place, or close it, in My work",
      ],
      place: "devops",
      demonstration: {
        from: "a failed build",
        steps: [
          {
            says: "A build failed on your branch, so its item is on top.",
            does: [{ press: "{window.devops}" }],
            shows: "Build failed",
          },
          {
            says: "L opens the row, with why it failed. {devops.log} opens the log in your browser.",
            does: [{ press: "L" }],
            shows: "Your mask is only on the normal path.",
          },
          {
            says: "{devops.start} starts a session with the cause, the log and the branch, and Claude goes to work.",
            does: [{ press: "{devops.start}" }, { happens: "Claude begins" }],
            shows: "The mask is only on the normal path",
          },
        ],
      },
    },
    {
      id: "untouched-for-a-month",
      name: "Untouched for over a month",
      does: "Asks whether an old item is still yours: keep it, move it to the backlog (on GitHub: take you off it) or close it.",
      wayIn: "The last group on My work; open a row.",
      keys: "L, then {devops.keep} · B · X",
      needs: EITHER,
      shortcuts: [
        "Work: Keep the open item that nobody has touched for over a month, in My work",
        "Work: Move that item to the backlog, or take you off an issue, or close either, on a sheet you send",
      ],
      place: "devops",
      demonstration: {
        from: "old items",
        steps: [
          {
            says: "The last group of My work has the items nobody has touched for over a month.",
            does: [{ press: "{window.devops}" }],
            shows: "Untouched for over a month, 2",
          },
          {
            says: "L on one asks whether it is still yours to do.",
            does: [{ press: "J J J J J J L" }],
            shows: "Is this still yours to do?",
          },
          {
            says: "{devops.keep} keeps it, and it stands among the others again.",
            does: [{ press: "{devops.keep}" }],
            shows: "Untouched for over a month, 1",
          },
          {
            says: "B lets go of the other one. A sheet shows that it goes to the backlog, with nobody on it.",
            does: [{ click: "Open Try the bank’s new sandbox here" }, { click: "Move to the backlog" }],
            shows: "This is everything that is sent, as you.",
          },
          {
            says: "⌘↵ sends it, and it is off your list. Here that is only in the example.",
            does: [{ press: "⌘↵" }],
            shows: "My work · 7",
          },
        ],
      },
    },
    {
      id: "work-offline",
      name: "Work offline",
      does: "The last read stays, and what you send waits until you are back. You can change it or remove it meanwhile.",
      wayIn: "The band over the list while you are offline.",
      keys: "{devops.outbox} lists what waits",
      needs: EITHER,
      shortcuts: ["Work: Open the waiting changes sheet (Outbox), when changes wait to go out"],
      place: "devops",
      demonstration: {
        from: "a network that goes",
        steps: [
          {
            says: "You are on an item's page.",
            does: [{ press: "{window.devops}" }, { click: "Retry declined card payments", twice: true }],
            shows: "Acceptance criteria",
          },
          {
            says: "The network goes. {devops.refresh} can't read the item again, and what was read last stays.",
            does: [{ happens: "the network goes" }, { press: "{devops.refresh}" }],
            shows: "You are offline.",
          },
          {
            says: "You can still answer. What you send waits.",
            does: [
              { press: "{devops.reply}" },
              { write: "In the customer's language." },
              { press: "⌘↵" },
              { press: "⌘↵" },
            ],
            shows: "1 waits to go out",
          },
          {
            says: "{devops.outbox} lists what waits. Change it or take it away while there is time.",
            does: [{ press: "{devops.outbox}" }],
            shows: "It goes out in this order when you are back online.",
          },
          {
            says: "You are back, and it goes out by itself. Here it stays in the example.",
            does: [{ happens: "the network comes back" }],
            shows: "just now",
          },
        ],
      },
    },
    {
      id: "work-items-in-the-palette",
      name: "Work items in {window.palette}",
      does: "Find an item by a word or its number, also one that isn't yours, and open it or start a session on it.",
      wayIn: "# and a number or a word, in {window.palette}.",
      keys: "{window.palette}, then # · ⌘↵ starts",
      needs: DEVOPS,
      place: "palette",
      demonstration: {
        from: "a task to start",
        steps: [
          {
            says: "{window.palette} opens from anywhere.",
            does: [{ press: "{window.palette}" }],
            shows: "Jump to a card, a session, a command or a setting",
          },
          {
            says: "# and a number or a word finds an item, also one that isn't yours.",
            does: [{ write: "#9040" }],
            shows: "Move the monthly payout report",
          },
          { says: "↵ opens it. ⌘↵ would start a session on it.", does: [{ press: "↵" }], shows: "#9040 · User Story" },
        ],
      },
    },
    {
      id: "read-again",
      name: "Read again from Azure DevOps",
      does: "Asks for what shows now, without the wait for the next read.",
      wayIn: "Try again on a band, or the key in any tab of Work.",
      keys: "{devops.refresh}",
      needs: DEVOPS,
      shortcuts: [
        "Work: Read your work, the sprint, your discussions, all items, the pipelines or the open work item again",
      ],
      place: "devops",
      demonstration: {
        from: "a read that failed",
        steps: [
          {
            says: "The last read failed. A band says why, and the list is from before.",
            does: [{ press: "{window.devops}" }],
            shows: "Azure DevOps answered with an error (503).",
          },
          {
            says: "{devops.refresh} reads again without the wait, in any tab of Work. A new task of yours is there.",
            does: [{ press: "{devops.refresh}" }],
            shows: "Say in the receipt when a refund arrives",
          },
        ],
      },
    },
  ],
};
