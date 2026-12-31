import type { FeatureGroup } from "./feature.js";

export const REVIEWING: FeatureGroup = {
  name: "Reviewing Claude's changes",
  starts: async () => (await import("../../example/starts/reviewing.js")).starts,
  features: [
    {
      id: "review",
      name: "Review",
      does: "What Claude changed in the folder, read like a pull request.",
      wayIn: "Review in the title bar of a session, or Review this turn on an approval.",
      keys: "{session.review} · {leader} {space.review}",
      needs: "A git repository.",
      shortcuts: ["Session: Show the Review tab, or the session", "Space: Review or the session"],
      commands: ["review"],
      line: ["review"],
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "Claude has added a dark mode switch. {session.review}, or Review in the title bar, shows what it changed.",
            does: [{ press: "{session.review}" }],
            shows: "0 of 4 viewed",
          },
          {
            says: "J puts the cursor on the next change, and ] on the next file.",
            does: [{ press: "J ]" }],
            shows: "Ln 8, Col 3",
          },
          {
            says: "{session.review} again takes you back to the conversation.",
            does: [{ press: "{session.review}" }],
            shows: "Appearance has a dark mode switch now",
          },
        ],
      },
    },
    {
      id: "scopes",
      name: "What to compare",
      does: "This turn, Since I looked, Since my review, Whole session, Branch vs main or Not committed, and Since they parted while the work would conflict.",
      wayIn: "The scope picker on top of Review.",
      place: "review",
      demonstration: {
        from: "several turns",
        steps: [
          {
            says: "Review opens on everything since your last review, and here that is all four files.",
            does: [{ press: "{session.review}" }],
            shows: "0 of 4 viewed",
          },
          {
            says: "This turn keeps only what Claude's last answer changed: the test.",
            does: [{ click: "This turn" }],
            shows: "0 of 1 viewed",
          },
          {
            says: "Not committed is what git would still have to commit.",
            does: [{ click: "Not committed" }],
            shows: "0 of 2 viewed",
          },
        ],
      },
    },
    {
      id: "diff-since-i-looked",
      name: "Diff since I looked",
      does: "Opens Review on only what changed since you last had the session in front of you.",
      wayIn: "Diff since I looked, under the shown session's row.",
      keys: "{sidebar.diff} on a row that counts changes",
      shortcuts: ["Everywhere: Show the diff since you looked, on a sidebar row that counts one"],
      place: "session",
      demonstration: {
        from: "changes since you looked",
        steps: [
          {
            says: "Claude went on while you were elsewhere. The session's row counts what changed since you looked.",
            does: [],
            shows: "Diff since I looked",
          },
          {
            says: "Diff since I looked opens Review on only those files.",
            does: [{ click: "Diff since I looked" }],
            shows: "0 of 2 viewed",
          },
          {
            says: "It is a choice like the others on top of Review, so Whole session has the rest.",
            does: [{ click: "Whole session" }],
            shows: "0 of 4 viewed",
          },
        ],
      },
    },
    {
      id: "file-tree",
      name: "File tree with a filter",
      does: "Find a file by a part of its name, fold folders, and hide the files you have viewed.",
      wayIn: "Left of the diffs in Review.",
      keys: "{review.filterToo} filter · ↑ ↓ ← →",
      shortcuts: [
        "Review: Next or previous change, across the files, in Review and Cloud review; in zen mode the one that shows",
        "Review: Previous or next file, in Review and Cloud review",
        "Review: Filter the files too, in a session's Review, Cloud review and your own pull request",
      ],
      place: "review",
      demonstration: {
        from: "fifty files",
        steps: [
          {
            says: "Claude changed fifty files. They stand in their folders, left of the diffs.",
            does: [{ press: "{session.review}" }],
            shows: "0 of 48 viewed",
          },
          {
            says: "{review.filterToo} goes to the filter. A part of a name keeps the files that have it.",
            does: [{ press: "{review.filterToo}" }, { write: "room" }],
            shows: "8 of 48",
          },
          {
            says: "Esc clears the filter, and Fold all closes every folder for a list you can take in at once.",
            does: [{ press: "Esc" }, { click: "Fold all" }],
            shows: "Generated · 2 files",
          },
        ],
      },
    },
    {
      id: "mark-viewed",
      name: "Mark a file viewed",
      does: "A file or a whole folder folds once you have read it, and gets a dot when Claude changes it after that.",
      wayIn: "Viewed on a file's head, or the ring before its name.",
      keys: "{review.viewed}",
      place: "review",
      demonstration: {
        from: "Claude changes a file again",
        steps: [
          { says: "Four files wait to be read.", does: [{ press: "{session.review}" }], shows: "0 of 4 viewed" },
          {
            says: "{review.viewed}, or Viewed on the file's head, marks the file and folds it.",
            does: [{ press: "] {review.viewed}" }],
            shows: "1 of 4 viewed",
          },
          {
            says: "Claude changes that file while you are in the conversation. Back in Review, it is open again and says so.",
            does: [{ press: "{session.review}" }, { happens: "Claude changes it" }, { press: "{session.review}" }],
            shows: "changed since you viewed it",
          },
        ],
      },
    },
    {
      id: "split-and-wrap",
      name: "Split, unified and wrap",
      does: "Read a diff side by side or in one column, wrap long lines, and show the lines between changes.",
      wayIn: "Unified and Split over the diffs; Wrap on a file's head.",
      keys: "{review.wrap} wraps",
      shortcuts: ["Review: Wrap the file's diff lines, or unwrap them"],
      place: "review",
      demonstration: {
        from: "a long file",
        steps: [
          {
            says: "Long lines wrap at first. {review.wrap}, or Wrap on the file's head, lets them run on.",
            does: [{ press: "{session.review}" }, { click: "Wrap" }],
            shows: { picked: "Unified" },
          },
          { says: "{review.wrap} again wraps them.", does: [{ press: "{review.wrap}" }], shows: { picked: "Wrap" } },
          {
            says: "Split puts the old lines beside the new ones.",
            does: [{ click: "Split" }],
            shows: { picked: "Split" },
          },
          {
            says: "The lines between changes are folded away. One press shows them.",
            does: [{ click: "Show 14 unchanged lines" }],
            shows: "using Orchard.Api.Storage;",
          },
        ],
      },
    },
    {
      id: "cursor-in-the-code",
      name: "A cursor in the code",
      does: "Move and select as in an editor. Every other use of the name under the cursor is marked.",
      wayIn: "Click in a diff's code.",
      keys: "↑ ↓ ← → · ⇧ selects",
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "The code in Review takes a cursor, as in an editor.",
            does: [{ press: "{session.review}" }],
            shows: "export function Appearance()",
          },
          {
            says: "Click in the code to put it there, or press J and ↓. The status bar says where it is.",
            does: [{ press: "J ↓" }],
            shows: "Ln 13, Col 3",
          },
          {
            says: "The arrow keys move it. On a name, every other use of that name is marked.",
            does: [{ press: "→ → → → → → → →" }],
            shows: "Ln 13, Col 11",
          },
          { says: "With ⇧ they select.", does: [{ press: "⇧→ ⇧→ ⇧→ ⇧→ ⇧→" }], shows: "5 selected" },
        ],
      },
    },
    {
      id: "comment-on-code",
      name: "Comment on code",
      does: "Write on a line, several lines or a few words. Comments wait as drafts until you send your review.",
      wayIn: "+ beside a line, its number, or Comment once code is selected.",
      keys: "{review.comment} or ↵",
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "Select the words you mean. Comment comes up beside them, and {review.comment} does the same.",
            does: [{ press: "{session.review}" }, { select: '"Dark mode"' }],
            shows: "comment on the selection",
          },
          {
            says: "{review.comment} opens a box under the line, for only those words.",
            does: [{ press: "{review.comment}" }],
            shows: "Add to my review",
          },
          {
            says: "⌘↵ keeps the comment as a draft. Claude gets none of them until you send your review.",
            does: [{ write: "Call it Dark theme, like the other choices." }, { press: "⌘↵" }],
            shows: "Request changes · 1",
          },
        ],
      },
    },
    {
      id: "ask-about-code",
      name: "Ask Claude about code",
      does: "Ask about a line or the code you selected. Claude answers under it, in the same conversation.",
      wayIn: "Ask once code is selected, or a line's right-click menu, in Review.",
      keys: "{session.message}",
      shortcuts: [
        "Review: Ask Claude about the code selected in the diff, or the cursor's line, in a session's Review, or in zen mode about the change, and ask more in its box; outside the code, or in an empty question, go to the chat's message box",
      ],
      place: "review",
      demonstration: {
        from: "a question about a line",
        steps: [
          {
            says: "Select the code you wonder about. Ask comes up beside Comment, and {session.message} does the same.",
            does: [
              { press: "{session.review}" },
              { select: "document.documentElement.dataset.theme = theme;" },
              { press: "{session.message}" },
            ],
            shows: "a turn in this session's chat",
          },
          {
            says: "Ask in your own words. Claude gets the code along with the question, and is told to change nothing.",
            does: [{ write: "What does system give here?" }, { press: "↵" }, { happens: "Claude answers" }],
            shows: "stays light",
          },
          {
            says: "{pull.commentAnswer} makes the answer a comment, which waits as a draft like your others. Esc only closes the box.",
            does: [{ press: "{pull.commentAnswer}" }],
            shows: "Request changes · 1",
          },
        ],
      },
    },
    {
      id: "suggest-a-change",
      name: "Suggest a change",
      does: "Write the lines as they should be. Claude gets them before and after.",
      wayIn: "Suggestion, in a comment box on new lines.",
      keys: "{review.suggest}",
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "A comment on a new line can hold the line as it should be.",
            does: [{ press: "{session.review}" }, { select: '"Dark mode"' }, { press: "{review.comment}" }],
            shows: "Suggestion",
          },
          {
            says: "{review.suggest}, or Suggestion, puts the line in the comment for you to change.",
            does: [{ press: "{review.suggest}" }],
            shows: "Suggested change",
          },
          {
            says: "What you write shows as a small diff under it.",
            does: [{ write: '```suggestion\n        label="Dark theme"\n```' }],
            shows: 'In: label="Dark theme"',
          },
          {
            says: "⌘↵ keeps it as a draft, and Claude gets the line before and after.",
            does: [{ press: "⌘↵" }],
            shows: "Request changes · 1",
          },
        ],
      },
    },
    {
      id: "show-the-newest",
      name: "Files that change while you read",
      does: "The review stands still and says how many files have changed since. You load them when you are ready.",
      wayIn: "Show the newest, over the diffs in Review.",
      keys: "{review.newest}",
      shortcuts: ["Review: Show the newest, once files have changed under a session's Review"],
      place: "review",
      noDemonstration: "It shows once files have changed under an open review, and the example's Claude waits for you.",
    },
    {
      id: "revert-a-hunk",
      name: "Revert one change",
      does: "Takes one hunk back out of the file, brings a deleted file back or removes a new one, once you confirm it.",
      wayIn: "Revert hunk on the hunk, or right-click one of its lines.",
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "Every change has Revert hunk at its top.",
            does: [{ press: "{session.review}" }],
            shows: "Revert hunk",
          },
          {
            says: "It asks first, as this changes the file in your folder.",
            does: [{ click: "Revert hunk", in: "src/theme.css" }],
            shows: "Revert this change?",
          },
          {
            says: "Revert takes the change out. It was the file's only one, so three files are left.",
            does: [{ click: "Revert", in: "src/theme.css" }],
            shows: "0 of 3 viewed",
          },
        ],
      },
    },
    {
      id: "change-lines-yourself",
      name: "Change lines yourself",
      does: "Change what Claude wrote where you read it. It is saved in the file, and Claude sees it like any other change.",
      wayIn: "Right-click a line in Review, then Change this line.",
      keys: "{review.edit}",
      shortcuts: [
        "Review: Change the code selected in the diff yourself, or the lines the cursor is in, or what Claude is told of the finding that is open",
      ],
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "With code selected, or the cursor in it, {review.edit} opens those lines for you to write in.",
            does: [{ press: "{session.review}" }, { select: '"Dark mode"' }, { press: "{review.edit}" }],
            shows: "Line 17 of Appearance.tsx",
          },
          {
            says: "Write what it should say. ⌘↵ saves it in the file, and you go on reading where you were.",
            does: [{ write: '        label="Dark theme"' }, { press: "⌘↵" }],
            shows: 'label="Dark theme"',
          },
        ],
      },
    },
    {
      id: "open-in-editor",
      name: "Open in editor, copy a path",
      does: "Open a file in your editor at a line, or copy its path or the line.",
      wayIn: "Right-click a file or a line in Review.",
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "Right-click a file for what you can do with it. Open in editor opens it in your own editor, which this example can't.",
            does: [{ press: "{session.review}" }, { menu: "theme.css", in: "Files" }],
            shows: "Open in editor",
          },
          {
            says: "Copy path puts its path on the clipboard, though not from this example.",
            does: [{ click: "Copy path" }],
            shows: "Copied src/theme.css",
          },
          {
            says: "A right-click on a line can open the editor at that line, or copy it.",
            does: [{ menu: "Lines of src/settings/Appearance.tsx" }],
            shows: "Open in editor at this line",
          },
        ],
      },
    },
    {
      id: "overview-ruler",
      name: "Overview ruler",
      does: "The whole file as a strip, with its changes and your drafts. Press it to go there.",
      wayIn: "The diffs' right edge.",
      place: "review",
      demonstration: {
        from: "a long file",
        steps: [
          {
            says: "The strip at the diffs' right edge is the whole file, with each change marked where it is.",
            does: [{ press: "{session.review}" }],
            shows: "0 of 1 viewed",
          },
          {
            says: "Press a mark to go there. The file's head then says which class and method you are in.",
            does: [{ click: "change 3" }],
            shows: "CrateAllocator›public async",
          },
        ],
      },
    },
    {
      id: "changed-images",
      name: "Changed images",
      does: "A picture as it was beside how it is, with its size.",
      wayIn: "In the diffs, where Claude changed an image.",
      place: "review",
      demonstration: {
        from: "a new picture",
        steps: [
          {
            says: "Claude took a product's picture again. Review shows it as it was beside how it is, with both sizes.",
            does: [{ press: "{session.review}" }],
            shows: "After · 720 × 480",
          },
          {
            says: "A click opens either one large.",
            does: [{ click: "View public/images/mug.png, after" }],
            shows: "CloseEsc",
          },
        ],
      },
    },
    {
      id: "generated-files",
      name: "Generated files, folded",
      does: "Lock files and migrations wait in a row of their own and don't count as files to read.",
      wayIn: "Generated, at the end of the file list.",
      place: "review",
      demonstration: {
        from: "fifty files",
        steps: [
          {
            says: "Fifty files changed, and 48 of them are to be read. The other two were made by a tool.",
            does: [{ press: "{session.review}" }],
            shows: "0 of 48 viewed",
          },
          {
            says: "Those two wait in one row at the end of the list.",
            does: [{ click: "Fold all" }],
            shows: "Generated · 2 files",
          },
          {
            says: "A click on the row opens it, for when you do want to look.",
            does: [{ click: "Generated" }],
            shows: "web+412",
          },
        ],
      },
    },
    {
      id: "review-in-zen-mode",
      name: "One change at a time",
      does: "Zen mode reads Claude's changes one by one with nothing around them, and sends your review at the end.",
      wayIn: "The key, in Review.",
      keys: "{pull.zen} · {leader} {space.zen} · J K",
      shortcuts: ["Review: Leave zen mode, in a session's Review"],
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "Review shows every change Claude made, file by file.",
            does: [{ press: "{session.review}" }],
            shows: "0 of 4 viewed",
          },
          {
            says: "{pull.zen} shows the first one alone, with a bar for each change on top.",
            does: [{ press: "{pull.zen}" }],
            shows: "Leave zen",
          },
          {
            says: "J goes to the next change and K back. A file you have read to its end is marked viewed.",
            does: [{ press: "J" }],
            shows: "change 2 of",
          },
          {
            says: "Esc goes back to all the files, at the line you were on.",
            does: [{ press: "Esc" }],
            shows: "1 of 4 viewed",
          },
        ],
      },
    },
    {
      id: "approve-or-request-changes",
      name: "Approve or request changes",
      does: "Sends all your drafts to Claude as one message, and starts Since my review anew.",
      wayIn: "The buttons on top of Review.",
      keys: "⌘↵ · ⇧⌘↵",
      shortcuts: [
        "Review: Approve the changes, in a session's Review",
        "Review: Request changes, in a session's Review",
      ],
      place: "review",
      demonstration: {
        from: "Claude answers your review",
        steps: [
          {
            says: "You want one word changed, so you comment on it. Request changes counts the comment.",
            does: [
              { press: "{session.review}" },
              { select: '"Dark mode"' },
              { press: "{review.comment}" },
              { write: "Call it Dark theme, like the other choices." },
              { press: "⌘↵" },
            ],
            shows: "Request changes · 1",
          },
          {
            says: "⇧⌘↵ sends Claude all your comments as one message, and Claude makes the change.",
            does: [{ press: "⇧⌘↵" }, { happens: "Claude changes the label" }],
            shows: "Please make these changes",
          },
          {
            says: "Since my review starts anew, so Review now has only what Claude did after your message.",
            does: [{ press: "{session.review}" }],
            shows: "0 of 1 viewed",
          },
          {
            says: "⌘↵ approves it, and tells Claude so.",
            does: [{ press: "⌘↵" }, { happens: "Claude gets it" }],
            shows: "and approve them",
          },
        ],
      },
    },
    {
      id: "a-skill-on-the-sessions-changes",
      name: "Have a review skill read what Claude changed",
      does: "Start a review skill on a session's own changes. It reads them in a session of its own, and what it finds shows in the chat and on its lines in Review, with a tick for each. Go through them one at a time or all at once, and Claude fixes the ones you leave ticked.",
      wayIn: "The review skills under Claude's last answer, once it has changed files, and Findings in Review.",
      keys: "↵ from a finding's tick has Claude fix the ticked ones · {pull.zen} one at a time · in Review {review.nextAnswer} next · {review.fix} fixes · {review.edit} edits · {review.settle} leaves",
      shortcuts: [
        "Review: Have Claude fix the finding that is open, and go to the next, in a session's Review",
        "Review: Have Claude fix the finding that shows alone, and go to the next, in a session's Review",
      ],
      place: "session",
      demonstration: {
        from: "a skill's findings in the chat",
        steps: [
          {
            says: "team-review has read the changes. What should be fixed is ticked, and the rest is for you to pick.",
            does: [],
            shows: "Have Claude fix 1",
          },
          {
            says: "One at a time shows each under the change it is about. ↵ has it fixed, and X leaves it.",
            does: [{ click: "One at a time" }],
            shows: "Fix it",
          },
          {
            says: "After the last one, or with Esc, you are back in the chat with your ticks.",
            does: [{ press: "Esc" }],
            shows: "Have Claude fix 1",
          },
          {
            says: "Claude gets the ticked ones as a review, makes the change and answers each.",
            does: [{ click: "Have Claude fix 1" }, { happens: "Claude changes the label" }],
            shows: "It is called Dark theme now.",
          },
        ],
      },
    },
    {
      id: "claudes-answers-to-your-review",
      name: "Claude's answer to each comment",
      does: "Says for each comment whether Claude fixed it, didn't or disagrees, or answers it. You settle it or reply.",
      wayIn: "Answers, over the file list in Review, once you have asked for changes.",
      keys: "{review.nextAnswer} · {review.settle}",
      shortcuts: [
        "Review: Go to Claude's next answer to your comments, or a review skill's next finding, in a session's Review",
        "Review: Settle the comment whose answer is open, or leave the finding that is open, and go to the next, in a session's Review",
      ],
      place: "review",
      demonstration: {
        from: "answers to your review",
        steps: [
          {
            says: "Claude is done with your review. Its answers stand where the files do, with what needs you most first.",
            does: [{ press: "{session.review}" }],
            shows: "0 of 2 settled",
          },
          {
            says: "{review.nextAnswer} goes to the next answer and shows it under its line. Here Claude would rather not.",
            does: [{ press: "{review.nextAnswer}" }],
            shows: "Leave it",
          },
          {
            says: "{review.settle} settles it and goes on to the next. Reply would send Claude another word with your next review.",
            does: [{ press: "{review.settle}" }],
            shows: "1 of 2 settled",
          },
        ],
      },
    },
  ],
};
