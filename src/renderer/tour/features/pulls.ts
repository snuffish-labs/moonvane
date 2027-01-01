import type { FeatureGroup } from "./feature.js";

const EITHER = "An Azure DevOps sign-in, or repositories you track on GitHub.";

export const PULLS: FeatureGroup = {
  name: "Pull requests",
  starts: async () => (await import("../../example/starts/pulls.js")).starts,
  features: [
    {
      id: "pull-request-list",
      name: "Pull requests by what's next",
      does: "What to review now, what of yours needs you, what is ready to merge and what waits for others, each with why.",
      wayIn: "Pull requests in the sidebar.",
      keys: "{window.pulls} · {leader} {space.pulls}",
      needs: EITHER,
      shortcuts: ["Everywhere: Show pull requests", "Space: Pull requests"],
      commands: ["pulls"],
      line: ["pulls"],
      views: ["pulls"],
      place: "pulls",
      demonstration: {
        from: "the list",
        steps: [
          { says: "You are in a session.", does: [], shows: "Say why in the refund email" },
          {
            says: "{window.pulls} shows the pull requests. The top line says which to review next.",
            does: [{ press: "{window.pulls}" }],
            shows: "Review Mikael's order history next.",
          },
          {
            says: "Yours come after, each with why. What waits for others is folded until you click it.",
            does: [{ click: "6 waiting for others" }],
            shows: "Elif has 2 comments from you",
          },
        ],
      },
    },
    {
      id: "claudes-first-read",
      name: "Claude's first read",
      does: "How many minutes each takes to review, and whether Claude found a likely bug or something worth asking.",
      wayIn: "The end of a teammate's row; point at the bars.",
      needs: "What the list needs, and Claude allowed to read the code.",
      place: "pulls",
      demonstration: {
        from: "the list",
        steps: [
          {
            says: "Claude has read each one that waits for you. Its row ends with how long a review takes.",
            does: [{ press: "{window.pulls}" }],
            shows: "28 min",
          },
          {
            says: "Red bars mean a likely bug. Pick the row to read what Claude found.",
            does: [{ click: "Checkout: retry failed card payments" }],
            shows: "Likely bug:",
          },
        ],
      },
    },
    {
      id: "pull-request-beside-the-list",
      name: "The picked one beside the list",
      does: "What it does, what is new or in the way, how votes and checks stand, and what to read first.",
      wayIn: "Click a row. In a narrow window it opens under the row.",
      keys: "L opens · H closes",
      needs: EITHER,
      shortcuts: ["PRs: Open the row or folded group, or close the row, then fold its group"],
      place: "pulls",
      demonstration: {
        from: "the list",
        steps: [
          {
            says: "The first one that waits for you is open already.",
            does: [{ press: "{window.pulls}" }],
            shows: "The order history loads 20 orders at a time",
          },
          {
            says: "Click another to read what it does, how it stands and what to read first.",
            does: [{ click: "Checkout: retry failed card payments" }],
            shows: "Cards declined for a temporary reason are tried again",
          },
          {
            says: "On one of yours it says what is in the way, and what Claude can do about it.",
            does: [{ click: "Checkout: keep the cart when the session expires" }],
            shows: "Claude works on your branch.",
          },
        ],
      },
    },
    {
      id: "pull-request-to-its-work-item",
      name: "To its work item and back",
      does: "Opens the work item a pull request is for, and from a work item its pull request in the list. A link to one comment or file goes on to it.",
      wayIn:
        "Click the work item beside the list, a pull request on a work item's page, or a link to either in a description or a comment.",
      keys: "Esc comes back",
      needs: EITHER,
      shortcuts: ["PRs: Go back to the work item or session whose link led here"],
      place: "pulls",
      demonstration: {
        from: "one for a work item",
        steps: [
          {
            says: "The pull request you pick says which work item it is for.",
            does: [{ press: "{window.pulls}" }, { click: "Checkout: retry failed card payments" }],
            shows: "#9012",
          },
          {
            says: "Click it to read the work item.",
            does: [{ click: "#9012" }],
            shows: "The customer is never charged twice",
          },
          {
            says: "Esc comes back to the pull request.",
            does: [{ press: "Esc" }],
            shows: "Cards declined for a temporary reason are tried again",
          },
        ],
      },
    },
    {
      id: "find-and-view-pull-requests",
      name: "Find, group and sort",
      does: "Search by title, number, person or branch, group the list another way, and leave out what you don't want to see.",
      wayIn: "The field and View, over the list.",
      keys: "{pulls.find} · {pulls.view} · ⇥ steps the tabs",
      needs: EITHER,
      shortcuts: [
        "PRs: Open View: group, sort, and what to leave out; ⌫ in it has everything back",
        "PRs: Find a pull request; ↑ and ↓ move among them, ↵ goes to one, Esc clears",
      ],
      place: "pulls",
      demonstration: {
        from: "the list",
        steps: [
          { says: "The list goes by what's next.", does: [{ press: "{window.pulls}" }], shows: "Yours, needs you" },
          {
            says: "Press {pulls.find} and type a part of a title, a number or a person.",
            does: [{ press: "{pulls.find}" }, { write: "ledger" }],
            shows: "2 of",
          },
          { says: "Esc brings the whole list back.", does: [{ press: "Esc" }], shows: "Yours, needs you" },
          {
            says: "{pulls.view} opens View, where you group and sort the list and leave things out.",
            does: [{ press: "{pulls.view}" }],
            shows: "Sort inside a group",
          },
          {
            says: "Pick Repository and each repository has a group of its own.",
            does: [{ click: "Repository", in: "View" }],
            shows: { picked: "Repository" },
          },
        ],
      },
    },
    {
      id: "next-to-review",
      name: "Next one to review, and sync",
      does: "Go to the next that waits for you, or read the list at once.",
      wayIn: "In the list, or the sync's own words over it.",
      keys: "{pulls.next} · {pulls.sync}",
      needs: EITHER,
      shortcuts: [
        "PRs: Go to the next one to review",
        "PRs: Sync with Azure DevOps now; have Claude read again, on an open pull request whose read failed",
      ],
      place: "pulls",
      demonstration: {
        from: "a list from before",
        steps: [
          {
            says: "The list was read 12 minutes ago.",
            does: [{ press: "{window.pulls}" }],
            shows: "synced 12m ago",
          },
          {
            says: "{pulls.next} goes to the next one that waits for your review.",
            does: [{ press: "{pulls.next}" }],
            shows: "Keeps one row per merchant and month",
          },
          {
            says: "{pulls.sync} reads the list again at once. Mikael has pushed since, so his is next now.",
            does: [{ press: "{pulls.sync}" }],
            shows: "Review Mikael's order history next.",
          },
        ],
      },
    },
    {
      id: "stacked-pull-requests",
      name: "Stacked pull requests",
      does: "One that builds on another stands right after it, and says which to review first.",
      wayIn: "“Review !n first” on a row.",
      needs: EITHER,
      place: "pulls",
      demonstration: {
        from: "the list",
        steps: [
          {
            says: "Anna has two on the ledger. The second builds on the first, so it stands right under it.",
            does: [{ press: "{window.pulls}" }],
            shows: "Review !1471 first",
          },
          {
            says: "Pick the second to read why the first goes before it.",
            does: [{ click: "Ledger: export payouts as CSV" }],
            shows: "Its branch starts from al/payout-read-model",
          },
        ],
      },
    },
    {
      id: "dependency-updates",
      name: "Dependency updates together",
      does: "Review those that passed in one go: each opens when you have voted on the one before.",
      wayIn: "Review n together, on Dependency updates.",
      keys: "↵",
      needs: EITHER,
      place: "pulls",
      demonstration: {
        from: "updates",
        steps: [
          {
            says: "Dependency updates are folded into one line, with how many passed.",
            does: [{ press: "{window.pulls}" }],
            shows: "5 dependency updates",
          },
          {
            says: "Unfold them, and those that passed can go in one go.",
            does: [{ click: "5 dependency updates" }],
            shows: "Review 4 together",
          },
          { says: "↵ opens the first.", does: [{ press: "↵" }], shows: "Dependency updates, 1 of 4" },
          {
            says: "Finish with your vote, and the next one opens. In this example nothing is posted.",
            does: [{ press: "⇧⌘↵" }, { click: "Approve" }, { press: "⌘↵" }],
            shows: "Dependency updates, 2 of 4",
          },
        ],
      },
    },
    {
      id: "merge-your-own",
      name: "Merge your own",
      does: "Says who approved and what will happen, and merges once you confirm it.",
      wayIn: "Merge…, on one that is ready.",
      keys: "{pulls.merge} · ⌘↵ merges",
      needs: EITHER,
      shortcuts: ["PRs: Merge your own that is ready, or mark your draft ready for review, once you confirm it"],
      place: "pulls",
      demonstration: {
        from: "one to merge",
        steps: [
          {
            says: "One of yours has its votes and a build that passed.",
            does: [{ press: "{window.pulls}" }, { click: "Receipt email: show VAT per line" }],
            shows: "Merge…",
          },
          {
            says: "{pulls.merge} asks before it merges, and says who approved.",
            does: [{ press: "{pulls.merge}" }],
            shows: "Merge !1477 into main?",
          },
          {
            says: "⌘↵ sends it. This is an example, so nothing is merged in Azure DevOps.",
            does: [{ press: "⌘↵" }],
            shows: "Merge sent",
          },
        ],
      },
    },
    {
      id: "mark-a-draft-ready",
      name: "Mark your draft ready",
      does: "Says who will be asked for a review and what isn't pushed yet, and marks your draft ready once you confirm it.",
      wayIn: "Mark ready…, on one of your drafts.",
      keys: "{pulls.merge} · ⌘↵ marks it ready",
      needs: EITHER,
      place: "pulls",
      demonstration: {
        from: "a draft",
        steps: [
          {
            says: "Your drafts wait under Later. Nobody is asked to review them yet.",
            does: [
              { press: "{window.pulls}" },
              { click: "2 drafts of yours" },
              { click: "Saved cards: remove a card" },
            ],
            shows: "Mark ready…",
          },
          {
            says: "{pulls.merge} asks before it sends anything.",
            does: [{ press: "{pulls.merge}" }],
            shows: "Mark !1485 ready for review?",
          },
          {
            says: "⌘↵ sends it. This is an example, so nothing changes in Azure DevOps.",
            does: [{ press: "⌘↵" }],
            shows: "Marked ready",
          },
        ],
      },
    },
    {
      id: "see-the-push",
      name: "See a push after the approval",
      does: "Says when someone else pushed to yours after it was approved, and shows only those changes. Then it is ready to merge again.",
      wayIn: "See the push, on your own under Yours, needs you, or when Merge asks.",
      keys: "↵ · {pulls.seePush} when Merge asks",
      needs: EITHER,
      place: "pulls",
      shortcuts: ["PRs: See what was pushed after the approval, when Merge asks"],
      noDemonstration: "It takes a teammate who pushes to your branch after the approval.",
    },
    {
      id: "solve-with-claude",
      name: "Solve with Claude",
      does: "Has Claude start on a conflict, a failed build or the comments on a pull request of yours. Nothing is pushed.",
      wayIn: "Solve with Claude, Find the cause or Draft answers, on your own.",
      keys: "{pulls.start}",
      needs: EITHER,
      shortcuts: ["PRs: Have Claude start on what is in the way of your own: a conflict, a failed build or comments"],
      place: "pulls",
      demonstration: {
        from: "a conflict",
        steps: [
          {
            says: "One of yours conflicts with main.",
            does: [{ press: "{window.pulls}" }, { click: "Checkout: keep the cart when the session expires" }],
            shows: "Solve with Claude",
          },
          {
            says: "{pulls.start} has Claude start on it, in a session on that branch.",
            does: [{ press: "{pulls.start}" }],
            shows: "conflicts with main. Solve it on this branch.",
          },
          {
            says: "Claude says how it solved it. Nothing is pushed until you do that.",
            does: [{ happens: "Claude solves it" }],
            shows: "The 14 cart tests pass.",
          },
        ],
      },
    },
    {
      id: "start-review",
      name: "Start review",
      does: "A teammate's pull request opens as a session of its own, where Claude can only read.",
      wayIn: "Start review, on a teammate's pull request.",
      keys: "↵",
      needs: EITHER,
      shortcuts: [
        "PRs: Start the review, or work through the comments on your own; after a link to one comment or file, go on to it",
      ],
      place: "pulls",
      demonstration: {
        from: "one to review",
        steps: [
          {
            says: "Anna's pull request waits for your review.",
            does: [{ press: "{window.pulls}" }],
            shows: "Start review",
          },
          {
            says: "↵ opens it as a session of its own, which stands in the sidebar.",
            does: [{ press: "↵" }],
            shows: "Finish review",
          },
          {
            says: "Its files are there to read, in the order Claude suggests. Claude can only read here.",
            does: [],
            shows: "0 of 7 viewed",
          },
        ],
      },
    },
    {
      id: "walkthrough",
      name: "Overview and walkthrough",
      does: "Claude explains the change in at most eight steps, with the real lines and what is worth asking.",
      wayIn: "The review's Overview tab.",
      keys: "J K · ↵ · {review.comment} · {pull.start} · {pull.onlyNew}",
      needs: EITHER,
      shortcuts: [
        "Review: Open the step or the file in Files, in Overview",
        "Review: Move through the threads, the findings, the pushes in Iterations, the steps or files in Overview, or the changes in zen mode",
        "Review: Show only what was pushed since you looked, in Overview",
        "Review: Start with the riskiest file, or go on where you left off, in Overview",
      ],
      place: "pulls",
      demonstration: {
        from: "one to review",
        steps: [
          {
            says: "A review opens on its Overview, where Claude explains the change.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }],
            shows: "A declined card no longer fails the order.",
          },
          {
            says: "J goes to the next step, with the lines it is about.",
            does: [{ press: "J" }],
            shows: { picked: "A decline can now wait" },
          },
          {
            says: "{review.comment} writes a comment on the step's lines.",
            does: [{ press: "{review.comment}" }],
            shows: "Add to my review",
          },
          {
            says: "Esc closes it again, and ↵ opens the step's lines in Files.",
            does: [{ press: "Esc ↵" }],
            shows: { picked: "Files" },
          },
        ],
      },
    },
    {
      id: "files-by-chapter",
      name: "Files by chapter or folder",
      does: "Claude's chapters list the files in the order to read them. Folders lists them as they are on disk.",
      wayIn: "The review's Files tab, and the switch over its list.",
      keys: "{review.filter} filters · ↑ ↓ ← → · {review.viewed} viewed",
      needs: EITHER,
      shortcuts: [
        "Review: Mark the file viewed: the one the focus is in, else the next not viewed; in the file list, also all in a folder or chapter",
        "Review: Move in the file list: → opens a folder or goes into it, ← folds it or goes to the one it is in",
        "Review: Go to the file list's first or last row",
        "Review: Go to the file in the diffs, or open or fold the folder or chapter, in the file list",
        "Review: Filter the files; ↓ goes into the list, ↵ to the first match, Esc clears",
      ],
      place: "pulls",
      demonstration: {
        from: "one to review",
        steps: [
          {
            says: "The files stand in Claude's chapters, in the order to read them.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }, { click: "Files" }],
            shows: "The card is tried again",
          },
          {
            says: "{review.viewed} marks the first file viewed, which folds it.",
            does: [{ press: "{review.viewed}" }],
            shows: "1 of 7 viewed",
          },
          {
            says: "Folders lists them as they are on disk.",
            does: [{ click: "Folders" }],
            shows: { picked: "Folders" },
          },
          {
            says: "{review.filter} filters them by name.",
            does: [{ press: "{review.filter}" }, { write: "retry" }],
            shows: "3 of 7",
          },
        ],
      },
    },
    {
      id: "comment-in-a-review",
      name: "Comment on a pull request",
      does: "Write on a line, several lines or a few words, or suggest the lines as they should be. Only you see drafts, can edit them in place, and find them at their lines after a push.",
      wayIn: "+ beside a line, or select code and press Comment.",
      keys: "{review.comment} or ↵ · {review.suggest} suggests a change",
      needs: EITHER,
      shortcuts: [
        "Review: Comment on the code selected in the diff, on the cursor's line, or on Overview's step",
        "Review: Move the cursor in the diff's code; with ⇧, select",
        "Review: Take the cursor to Split's new side, or back to its old one",
        "Review: Suggest a change to the new lines, in a comment box",
        "Review: Comment on the selection or the cursor's line",
      ],
      place: "pulls",
      demonstration: {
        from: "one to review",
        steps: [
          {
            says: "You review a pull request of seven files.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }, { click: "Files" }],
            shows: "0 of 7 viewed",
          },
          {
            says: "] and C go to a change. {review.comment} alone then opens a comment on the line you are on.",
            does: [{ press: "] C ] C {review.comment}" }],
            shows: "Add to my review",
          },
          {
            says: "Write it, and ⌘↵ adds it to your review. Only you see it until you post.",
            does: [{ write: "Which declines count as temporary?" }, { press: "⌘↵" }],
            shows: "1 comment drafted",
          },
          {
            says: "Select a few words and press {review.comment}, and the comment is about those.",
            does: [{ select: "setStatus" }, { press: "{review.comment}" }],
            shows: "Add to my review",
          },
        ],
      },
    },
    {
      id: "review-skills",
      name: "Start your team's review skill",
      does: "Start a review skill on the pull request you are reading, follow its chat beside the code, answer what it asks there, and see what each one found. It runs as a session of its own in your folder of the repository.",
      wayIn: "Reviews in the review's header.",
      keys: "{pull.reviews} · ↵ starts the one you used last",
      shortcuts: ["Review: Open or close the Reviews panel: your review skills, and how each goes"],
      needs: EITHER,
      place: "pulls",
      demonstration: {
        from: "one with findings",
        steps: [
          {
            says: "Reviews opens a panel with your review skills, on every tab of the review.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }, { click: "Reviews" }],
            shows: "MoonVane posts none of it",
          },
          {
            says: "A skill that has reviewed it leads to what it found.",
            does: [{ click: "See them, team-review" }],
            shows: "The comment Anna would get",
          },
        ],
      },
    },
    {
      id: "a-reviews-findings",
      name: "What a review skill found",
      does: "Have your team's own review skill review a pull request in a session. What it finds shows here: on its lines, as a list beside the code, and as a report in a tab.",
      wayIn: "Findings over the review's file list, or its Findings tab, once a session has handed some in.",
      keys: "J / K · ↵ in the tab · {pull.nextSuggestion} next · {pull.addSuggestion} adds · {pull.editSuggestion} edits · {pull.discard} drops",
      needs: EITHER,
      place: "pulls",
      demonstration: {
        from: "one with findings",
        steps: [
          {
            says: "A review skill has handed in what it found. The tab has the whole report.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }, { click: "Findings" }],
            shows: "The comment Anna would get",
          },
          {
            says: "↵ opens the finding on its line in Files, with the list beside it.",
            does: [{ press: "↵" }],
            shows: "Open the full report",
          },
          {
            says: "{pull.addSuggestion} adds its comment to your review, as a draft of yours.",
            does: [{ press: "{pull.addSuggestion}" }],
            shows: "1 comment drafted",
          },
        ],
      },
    },
    {
      id: "claudes-suggested-comments",
      name: "Claude's suggested comments",
      does: "Drafts only you see. Add one to your review, change it first, or drop it.",
      wayIn: "In the review's diffs, at the lines they are about.",
      keys: "{pull.nextSuggestion} next · {pull.addSuggestion} adds · {pull.editSuggestion} edits · {pull.discard} drops",
      needs: EITHER,
      shortcuts: [
        "Review: Go to Claude's next suggestion",
        "Review: Add the suggestion to your review",
        "Review: Edit the suggestion before you add it",
        "Review: Discard the suggestion; in Threads, resolve the thread",
      ],
      place: "pulls",
      demonstration: {
        from: "one to review",
        steps: [
          {
            says: "Claude has drafted comments on some of the lines.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }, { click: "Files" }],
            shows: "Claude has 2 suggestions in this PR",
          },
          {
            says: "{pull.nextSuggestion} goes to the next one and opens it.",
            does: [{ press: "{pull.nextSuggestion}" }],
            shows: "Discard",
          },
          {
            says: "{pull.addSuggestion} adds it to your review, as a draft of yours.",
            does: [{ press: "{pull.addSuggestion}" }],
            shows: "1 comment drafted",
          },
        ],
      },
    },
    {
      id: "ask-about-a-pull-request",
      name: "Ask Claude about it",
      does: "Ask about the whole pull request or the lines you selected, and turn the answer into your comment.",
      wayIn: "Ask Claude, in a review.",
      keys: "{pull.ask} · {pull.commentAnswer} makes it a comment",
      needs: EITHER,
      shortcuts: [
        "Review: Ask Claude about the lines selected in the diff, in a box under them, or with none about the pull request, or in zen mode about the change; in that box, ask more",
        "Review: Turn Claude's answer to a question about lines into your comment on them",
      ],
      place: "pulls",
      demonstration: {
        from: "one to review",
        steps: [
          {
            says: "You review a pull request of seven files.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }, { click: "Files" }],
            shows: "0 of 7 viewed",
          },
          {
            says: "Select the lines you wonder about. {pull.ask} asks Claude about them, right there.",
            does: [
              { press: "] F ] F ] F" },
              { select: "const job of retryQueue.due()" },
              { press: "{pull.ask}" },
              { write: "Does it skip an order that was paid meanwhile?" },
            ],
            shows: "only you see it",
          },
          {
            says: "Claude reads the code and answers under the lines.",
            does: [{ press: "↵" }, { happens: "Claude answers" }],
            shows: "never reads its status",
          },
          {
            says: "{pull.commentAnswer} turns the answer into your comment, which you can post with the review.",
            does: [{ press: "{pull.commentAnswer}" }],
            shows: "1 comment drafted",
          },
        ],
      },
    },
    {
      id: "go-to-file-symbol-line",
      name: "Go to a file, symbol or line",
      does: "Type a part of a file's name, @ and a function, or : and a line's number.",
      wayIn: "The key, in a review.",
      keys: "{pull.goTo} · @ · :",
      needs: EITHER,
      shortcuts: [
        "Review: Go to a file of the review, a symbol it adds or changes (@), or a line of the open file (:)",
      ],
      place: "pulls",
      demonstration: {
        from: "one to review",
        steps: [
          {
            says: "You review a pull request of seven files.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }],
            shows: "0 of 7 viewed",
          },
          { says: "{pull.goTo} lists its files.", does: [{ press: "{pull.goTo}" }], shows: "Files in this PR" },
          {
            says: "Type @ and a part of a name for the functions it adds or changes.",
            does: [{ write: "@pend" }],
            shows: "Symbols added or changed",
          },
          { says: "↵ goes to its line.", does: [{ press: "↵" }], shows: "Ln 8," },
        ],
      },
    },
    {
      id: "peek-at-a-definition",
      name: "Peek at a definition",
      does: "See where a name is declared without leaving the line, go there, or list where it is used.",
      wayIn: "Rest the pointer on a name in the diff.",
      keys: "gd · ↵ goes there · ⇧↵ lists uses",
      needs: EITHER,
      shortcuts: [
        "Review: Peek at the definition of a name in the diff; again, of the next name on the line",
        "Review: In a peek, go to the definition, or list the name's uses in the pull request",
      ],
      place: "pulls",
      demonstration: {
        from: "one to review",
        steps: [
          {
            says: "You read a pull request. G G goes to the top of it, and ] and C to the next change.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }, { click: "Files" }, { press: "G G ] C" }],
            shows: "change 2 of",
          },
          {
            says: "GD shows where isRetryable is declared, without leaving the line.",
            does: [{ press: "G D" }],
            shows: "The declines a bank takes back by itself",
          },
          {
            says: "⇧↵ lists where the pull request uses it.",
            does: [{ press: "⇧↵" }],
            shows: { picked: "1 use in this PR" },
          },
        ],
      },
    },
    {
      id: "motions",
      name: "Motions through the diffs",
      does: "Go to the next change, thread, suggestion or file, and fold what you have read.",
      wayIn: "The keys, on the review's Files tab.",
      keys: "]c ]t ]s ]f · [ back · zc zo · gg G",
      needs: EITHER,
      shortcuts: [
        "Review: Next or previous change, across the files",
        "Review: Next or previous thread",
        "Review: Next or previous suggestion of Claude's",
        "Review: Next or previous file",
        "Review: Top or bottom of the file the focus is in",
        "Review: Fold or open the change the focus is in",
      ],
      place: "pulls",
      demonstration: {
        from: "one with threads",
        steps: [
          {
            says: "You review a pull request of seven files.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }, { click: "Files" }],
            shows: "0 of 7 viewed",
          },
          {
            says: "] and C go to the next change. The bar at the bottom says which it is.",
            does: [{ press: "] C" }],
            shows: "change 1 of",
          },
          {
            says: "] and T go to the next thread.",
            does: [{ press: "] T" }],
            shows: "thread 2 of 4",
          },
          {
            says: "Z and C fold what you have read.",
            does: [{ press: "Z C" }],
            shows: "folded",
          },
          {
            says: "] and F go on to the next file. With [ first, each goes back.",
            does: [{ press: "] F" }],
            shows: "file 2 of 7",
          },
        ],
      },
    },
    {
      id: "chapters",
      name: "Read one chapter",
      does: "Only that chapter's files show, with what to check in it for you to tick off.",
      wayIn: "Read this chapter, at the top of the review's right rail.",
      keys: "{pull.chapter} · ]] · [[",
      needs: EITHER,
      shortcuts: [
        "Review: Go to the open chapter in the file tree, in Files",
        "Review: Open the next or previous chapter in the file tree",
      ],
      place: "pulls",
      demonstration: {
        from: "one to review",
        steps: [
          {
            says: "Claude split the change into three chapters.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }, { click: "Files" }],
            shows: "What people see",
          },
          {
            says: "Read this chapter, in the rail that {pull.rail} shows, leaves only its files. Tick off what to check in it.",
            does: [{ press: "{pull.rail}", unless: "Claude's read" }, { click: "Read this chapter" }],
            shows: "All files",
          },
          {
            says: "] twice goes on to the next chapter.",
            does: [{ press: "] ]" }],
            shows: "The worker charges the orders that are due",
          },
        ],
      },
    },
    {
      id: "rail-and-tree",
      name: "Context rail and file tree",
      does: "The rail follows the file you read: why it stands there, where its names are used and its threads. Hide either for more room.",
      wayIn: "At the sides of the review's diffs.",
      keys: "{pull.rail} rail · {review.tree} tree",
      needs: EITHER,
      shortcuts: ["Review: Hide or show the file tree", "Review: Hide or show the context rail"],
      place: "pulls",
      demonstration: {
        from: "one to review",
        steps: [
          {
            says: "The files stand at the left of the diffs.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }, { click: "Files" }],
            shows: "0 of 7 viewed",
          },
          {
            says: "The rail at the right follows the file you read, and says why it stands there. {pull.rail} shows or hides it.",
            does: [{ press: "{pull.rail}", unless: "Claude's read" }, { press: "] F ] F" }],
            shows: "Where a declined card goes in the queue.",
          },
          {
            says: "{review.tree} hides the files for more room, and the rail goes on with you.",
            does: [{ press: "{review.tree} ] F" }],
            shows: "The core change. Start here.",
          },
        ],
      },
    },
    {
      id: "zen-mode",
      name: "Zen mode",
      does: "Read one change at a time, in Claude's order, with nothing around it.",
      wayIn: "The key, in a review.",
      keys: "{pull.zen} · {leader} {space.zen} · J K",
      needs: EITHER,
      shortcuts: [
        "Review: Zen mode: read one change at a time, or a review skill's findings, with nothing around it, or go back to all of them",
        "Space: Zen mode",
      ],
      place: "pulls",
      demonstration: {
        from: "one with threads",
        steps: [
          {
            says: "A review opens on what Claude says of the pull request.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }],
            shows: "0 of 7 viewed",
          },
          {
            says: "{pull.zen} starts the read: one change alone, with its chapter's story over it.",
            does: [{ press: "{pull.zen}" }],
            shows: "Leave zen",
          },
          {
            says: "J goes to the next change and K back. What was said of a change stands under it.",
            does: [{ press: "J" }],
            shows: "change 2 of",
          },
          {
            says: "From Threads, {pull.zen} goes through only the changes with open threads.",
            does: [{ press: "{pull.zen}" }, { click: "Threads" }, { press: "{pull.zen}" }],
            shows: "open threads",
          },
        ],
      },
    },
    {
      id: "settle-threads",
      name: "Settle threads",
      does: "Reply, resolve or say won't fix, and have Claude say whether a push answers a thread.",
      wayIn: "The review's Threads tab.",
      keys: "J K · {pull.reply} · {pull.discard} · [ ]",
      needs: EITHER,
      shortcuts: [
        "Review: Step through the filters, in Threads",
        "Review: Reply to the thread, in Threads and in zen mode; have Claude read again, in Overview after its read failed and in Files where it missed a chapter",
        "Review: Show the thread in Files, in Threads, or the finding, in Findings; open the pushes in Files, in Iterations",
      ],
      place: "pulls",
      demonstration: {
        from: "one with threads",
        steps: [
          {
            says: "Threads lists every thread on the pull request, the open ones first.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }, { click: "Threads" }],
            shows: "The waits are 1 minute, 10 minutes and 1 hour now",
          },
          {
            says: "Claude has read the latest push, and says that it answers the first. {pull.discard} resolves that one when you post.",
            does: [{ press: "{pull.discard}" }],
            shows: "Resolved when you post.",
          },
          {
            says: "J goes to the next, which has no answer yet.",
            does: [{ press: "J" }],
            shows: "Not answered yet.",
          },
          {
            says: "Take Claude's words as your reply, or write your own with {pull.reply}. It goes with the review.",
            does: [{ click: "Turn into a reply" }],
            shows: "draft reply",
          },
        ],
      },
    },
    {
      id: "compare-pushes",
      name: "Compare two pushes",
      does: "Pick any two and read only what changed between them.",
      wayIn: "The Iterations tab, in a review or on your own pull request.",
      keys: "F from · T to · ↵ · {pull.everyChange} all",
      needs: EITHER,
      shortcuts: [
        "Review: Pick the pushes to compare from and to, in Iterations",
        "Review: Show every change again, in Iterations",
      ],
      place: "pulls",
      demonstration: {
        from: "one with pushes",
        steps: [
          {
            says: "Iterations lists the pushes. It compares the latest with main at first.",
            does: [{ press: "{window.pulls}" }, { click: "Start review" }, { click: "Iterations" }],
            shows: "Comparing main → 2",
          },
          {
            says: "J goes to the first push, and F compares from there.",
            does: [{ press: "J F" }],
            shows: "Comparing 1 → 2",
          },
          {
            says: "↵ opens Files with only what the second push changed.",
            does: [{ press: "↵" }],
            shows: "0 of 2 viewed",
          },
        ],
      },
    },
    {
      id: "review-whats-new",
      name: "Review only what's new",
      does: "Once you have voted, a new push opens with only what it changed.",
      wayIn: "Review what's new, on a pull request with a new push.",
      keys: "↵ · {pulls.whole} the whole one",
      needs: EITHER,
      shortcuts: ["PRs: Review the whole pull request, where ↵ shows only what was pushed since your review"],
      place: "pulls",
      demonstration: {
        from: "one with a new push",
        steps: [
          {
            says: "You voted on this one, and Anna has pushed since.",
            does: [{ press: "{window.pulls}" }],
            shows: "New push since your review",
          },
          {
            says: "Review what's new opens it with only what the push changed.",
            does: [{ click: "Review what's new" }],
            shows: "0 of 2 viewed",
          },
          {
            says: "Esc goes back to the list, where Whole pull request opens all of it.",
            does: [{ press: "Esc" }, { click: "Whole pull request" }],
            shows: "0 of 7 viewed",
          },
        ],
      },
    },
    {
      id: "finish-review",
      name: "Finish review",
      does: "Read your drafts once more, pick a vote and post it all. No vote is picked for you.",
      wayIn: "Finish review, in the review's head.",
      keys: "⇧⌘↵",
      needs: EITHER,
      shortcuts: ["Review: Finish review: your drafts, your vote and Post (⌘↵ too)"],
      place: "pulls",
      demonstration: {
        from: "one to finish",
        steps: [
          {
            says: "You have read a pull request, and drafted a comment on it.",
            does: [
              { press: "{window.pulls}" },
              { click: "Start review" },
              { click: "Files" },
              { press: "{pull.nextSuggestion} {pull.addSuggestion}" },
            ],
            shows: "1 comment drafted",
          },
          {
            says: "⇧⌘↵ shows your drafts once more, with the vote to pick.",
            does: [{ press: "⇧⌘↵" }],
            shows: "Finish review · !1482",
          },
          {
            says: "No vote is picked for you. This one waits for Anna.",
            does: [{ click: "Wait for author" }],
            shows: { picked: "Wait for author" },
          },
          {
            says: "⌘↵ posts both. This is an example, so nothing reaches Azure DevOps.",
            does: [{ press: "⌘↵" }],
            shows: "0 comments drafted",
          },
        ],
      },
    },
    {
      id: "post-what-is-left",
      name: "Post drafts it no longer asks for",
      does: "When an open pull request stops asking you, your drafts can still go there as comments, without a vote.",
      wayIn: "Post n comments, in a review that no longer asks you.",
      keys: "⌘↵",
      needs: EITHER,
      shortcuts: ["Review: Post your drafts as comments, on a pull request that is open and no longer asks you"],
      place: "pulls",
      noDemonstration: "The example's pull requests never stop asking you while you hold drafts on them.",
    },
    {
      id: "work-through-comments",
      name: "Work through comments",
      does: "Each comment on your own pull request with a next step Claude suggests: fix it in a session, reply or push back.",
      wayIn: "Work through comments, on your own pull request.",
      keys: "↵ · N · J K · {ownPull.reply} replies",
      needs: EITHER,
      shortcuts: [
        "Review: Move to the next or previous open thread, on your own pull request",
        "Review: Reply to the picked thread, on your own pull request",
        "Review: Act on the picked thread, on your own pull request",
      ],
      place: "pulls",
      demonstration: {
        from: "comments on yours",
        steps: [
          {
            says: "Your pull request has four comments to answer.",
            does: [{ press: "{window.pulls}" }, { click: "Show retry status on the admin page" }],
            shows: "Work through comments",
          },
          {
            says: "↵ lists them, each with the next step Claude suggests.",
            does: [{ click: "Work through comments" }],
            shows: "4 comments to work through",
          },
          {
            says: "J goes to the next. {ownPull.reply} answers it, with Claude's reply ready. The arrow can resolve it too.",
            does: [{ press: "J {ownPull.reply}" }, { click: "Ways to reply" }],
            shows: "Reply and resolve",
          },
          {
            says: "Esc closes it. Fix in a session has Claude do what the first one asks for.",
            does: [{ press: "Esc Esc" }, { click: "Fix in a session" }],
            shows: "Chat",
          },
          {
            says: "Claude fixes it and commits, as Chat at the top shows. You push it yourself.",
            does: [{ happens: "Claude fixes it" }, { click: "Chat" }],
            shows: "It is committed, not pushed.",
          },
        ],
      },
    },
    {
      id: "start-on-your-own",
      name: "Your own, with or without Claude",
      does: "Your own pull request opens to read and starts nothing. One key opens it with Claude started on its branch.",
      wayIn: "Start with Claude, on your own pull request, or its row in {window.palette}.",
      keys: "↵ opens · ⌘↵ starts",
      needs: EITHER,
      shortcuts: ["Review: Start with Claude, on your own pull request without a session"],
      place: "pulls",
      demonstration: {
        from: "comments on yours",
        steps: [
          {
            says: "! looks only for pull requests. The foot says what the keys do.",
            does: [{ press: "{window.palette}" }, { write: "!1507" }],
            shows: "start with Claude",
          },
          {
            says: "↵ opens yours to read. No session starts.",
            does: [{ press: "↵" }],
            shows: "Start with Claude",
          },
          {
            says: "⌘↵ starts one on its branch, and the page stays. Chat is one press away.",
            does: [{ press: "⌘↵" }],
            shows: "Chat",
          },
        ],
      },
    },
    {
      id: "checks-on-your-own",
      name: "See what stops the merge",
      does: "Each check on your own pull request, what stops the merge first. A failed build says why, and a session can fix it.",
      wayIn: "The Checks tab, on your own pull request.",
      keys: "J K · ↵ fixes",
      needs: EITHER,
      shortcuts: [
        "Review: Move to the next or previous check, on your own pull request",
        "Review: Fix the picked check's build in a session, on your own pull request",
      ],
      place: "pulls",
      demonstration: {
        from: "a failed build on yours",
        steps: [
          {
            says: "Your pull request can't be merged yet.",
            does: [
              { press: "{window.pulls}" },
              { click: "Show retry status on the admin page" },
              { click: "Work through comments" },
            ],
            shows: "4 comments to work through",
          },
          {
            says: "Checks lists what stops it first: the build, with the end of its log.",
            does: [{ click: "Checks" }],
            shows: "2 checks stop the merge",
          },
          {
            says: "Fix in a session gives the log to the pull request's session. You push the fix yourself.",
            does: [{ click: "Fix in a session" }],
            shows: "Chat",
          },
        ],
      },
    },
    {
      id: "push-and-ask-again",
      name: "Push fixes, tell the reviewers",
      does: "Pushes what the session committed, then sets the tag Waiting for Reviewer, with no comment.",
      wayIn: "When you are done, beside the comments on your own pull request.",
      keys: "{ownPull.askAgain} sets the tag or takes it off",
      needs: EITHER,
      shortcuts: ["Review: Set Waiting for Reviewer, or take it off, on your own pull request"],
      place: "pulls",
      demonstration: {
        from: "fixes to push",
        steps: [
          {
            says: "Claude has fixed two of the comments on your pull request, and committed that.",
            does: [
              { press: "{window.pulls}" },
              { click: "Show retry status on the admin page" },
              { click: "Work through comments" },
            ],
            shows: "Push 2 commits",
          },
          {
            says: "Push sends them to its branch. In this example nothing leaves your computer.",
            does: [{ click: "Push 2 commits" }],
            shows: "Nothing to push",
          },
          {
            says: "Then tell the reviewers it is their turn, with a tag on the pull request.",
            does: [{ click: "Set Waiting for Reviewer" }],
            shows: "Take off",
          },
        ],
      },
    },
    {
      id: "link-a-pull-request-to-its-item",
      name: "Link it to its work item",
      does: "Offers to link a session's pull request to the item it is for and to move its tasks. Nothing goes before Send.",
      wayIn: "A card over that session's message box. Settings › Accounts turns it off.",
      needs: "An Azure DevOps sign-in, and a session started from an item.",
      settings: ["followPulls"],
      place: "settings:accounts",
      demonstration: {
        from: "a session for an item",
        steps: [
          {
            says: "This session was started from a work item.",
            does: [{ press: "⌘1" }],
            shows: "A cancelled order leaves the retry queue at once.",
          },
          {
            says: "Its pull request is open now, so a card offers to link the two and to move the task.",
            does: [{ happens: "The pull request opens" }],
            shows: "Link it and move the task?",
          },
          {
            says: "Untick what you don't want. Nothing goes before you press Send.",
            does: [{ click: "Move #9106 to In review" }],
            shows: "Send 1 change",
          },
        ],
      },
    },
    {
      id: "pull-requests-in-the-palette",
      name: "Pull requests in {window.palette}",
      does: "Find one by its title or its number and open it.",
      wayIn: "! and a number or a word, in {window.palette}.",
      keys: "{window.palette}, then !",
      needs: EITHER,
      place: "palette",
      demonstration: {
        from: "the list",
        steps: [
          {
            says: "{window.palette} searches everything.",
            does: [{ press: "{window.palette}" }],
            shows: "Jump to a card",
          },
          {
            says: "Start with ! and it looks only for pull requests, by number or by title.",
            does: [{ write: "!ledger" }],
            shows: "Pull requests 2",
          },
          {
            says: "↵ opens the one that is picked.",
            does: [{ press: "↵" }],
            shows: "Finish review",
          },
        ],
      },
    },
  ],
};
