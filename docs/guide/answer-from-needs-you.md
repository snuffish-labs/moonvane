# Answer from Needs you

Needs you holds everything that waits on you, from every session: questions, approvals and surfaces to review. Open
it with ⌘0, or **Needs you** at the top of the sidebar; the count beside it is how many of them wait.

![Needs you: the list at the left with a question and an approval under the filter chips, the question open beside it with its three options, and its buttons in a bar at the foot](images/needs-you.png#gh-dark-mode-only)
![Needs you: the list at the left with a question and an approval under the filter chips, the question open beside it with its three options, and its buttons in a bar at the foot](images/needs-you-latte.png#gh-light-mode-only)

With nothing waiting, Needs you says so and offers **New session** (⌘N): cards come from the sessions you run.

A card's way from Claude to you and back:

```mermaid
flowchart LR
  Ask["A session's Claude asks:<br/>a question, an approval<br/>or a surface"] --> Queue["Needs you<br/>least sure first, then oldest"]
  Queue -.->|"window hidden"| Alert["Dock badge, menu-bar ring,<br/>notification"]
  Queue --> Answer["You answer:<br/>1–9, ⇧R or ⌘↵"]
  Answer --> Held["Held for the undo window<br/>8 s by default"]
  Held -->|"U"| Queue
  Held --> Back["Sent to the session:<br/>Claude goes on"]
```

To answer for one repository or project at a time, press ⇧F and pick it. Needs you then says how many wait in other
places, and **Show them** brings them back.

## Answer a card

1. Press ⌘0. The list of what waits is at the left, in groups, and the open card is beside it.
   In a window from 2400 px wide, what it is about stands at the right: what led a session to its question, the work
   item a mention is on, or the lines your reviewers commented on.
2. For a question, pick an option with 1–9, or ⇧R for the one Claude recommends. No option is picked for you. You
   can also type your own answer, or press **Mix answers** (M) to tick two or more options and ask Claude for new choices that combine them.
3. For an approval, read the command (with Claude's plain-language description above it when given) or the change it asks for. A long change shows its first lines; press E for the rest.
4. Press ⌘↵ to answer, or use the buttons under the card, which stay in sight however long it is: allow, send your pick, trust and load, or hand off a session whose context is full.
5. For a coordinator's proposal, read each brief, change them with **Edit a brief** (E), press × on a
   picture a session shouldn't get, and start the sessions with ⌘↵.
6. For a surface, pick one of its choices with 1–9 or the recommended one with ⇧R, or press ↵ to reply on it in its
   session.

Right-click a card or its row, or focus it and press ⇧F10, for its menu. The open one offers **Open** (↵) and, with more
than one, **Skip** (S). Another row offers **Open**, which opens the card here, and the way to where it stands, such as
**Show session**. A right-click does not open the card.

## Take an answer back

An answer goes at your next press or click, such as the one that opens the next card. Until then it is at the top of the
list with **Undo**: press U as the very next key to take it back. If you press nothing it goes by itself after the
**Undo window** in Settings › Needs you & alerts: off, 5, 8 or 15 seconds. Right-click its row for **Undo** (U on the
newest) or **Show session**.

An answer from your iPhone waits the whole Undo window. The card in the session's own chat folds meanwhile, and shows
what you answered, when it goes and **Undo**.

## See what you answered before

At the end of the list, **Earlier** shows what left the queue, newest first: what it asked, how it left (answered, approved,
denied, dismissed by its session, or expired when its session ended or a newer surface took its place) and your
answer, with the session and when. The filter chips narrow it too. It keeps the last 30 days, across launches.

1. Click a row, or press J until you are past the last card. What you answered stands beside the list, with what you and
   Claude said before it, and what Claude said after.
2. To go on in its session, double-click the row, or press ↵ or **Open session**. A session that ended before it had a
   conversation can't be opened, and the foot of the view says so.

A command
you allowed is there in full until MoonVane quits. After that the row says only "Approve Bash?", since a command can hold a
token and MoonVane doesn't write it to disk.

## Move through the queue

The foot of the view names the keys that act on the open card. Hold the pointer over **Your sessions** to see how its
cards are ordered. Under a chip with nothing in it, **Show all** takes you back
to every card.

| Key | Does |
| --- | --- |
| J, K | Open the next or previous card, and on into **Earlier**; with Settings › Vim › **Wrap at the ends** on, they go round from the last to the first |
| S | Skip to the next card |
| ⌘J | Go to the next card that waits, from anywhere in the window |
| ⌥⌘J | The same from any app, when it is on in Settings › Keyboard |
| ⇥, ⇧⇥ | Show the next or previous filter: All, Questions, Approvals, Surfaces, Plans, Work, Cloud |
| / | Go to the filter chips |
| L, H | Go into the open card, where ⇥ goes through its buttons and links, or back to the list |
| ↵, or a double-click on a row | Open the card's session, a mention's work item, a push's review, your pull request with new comments, claude.ai for a cloud session, the chat a question was asked in, or an earlier ask's session |
| O | Open a failed build's log in Azure DevOps or on GitHub |
| ⇧F1 | Put a ? on every part of the view, which says what it does: [Get help on a view](use-the-keyboard.md#get-help-on-a-view) |

## Mentions on work items

When someone mentions you in a work item's discussion in Azure DevOps, the mention stands under **Mentions**. Press ↵ to open
the item. It leaves the list once you have answered in Azure DevOps, or when you press X for **Not now**. Mentions from
before you signed in to Azure DevOps are only in the **Threads** tab of [Work](see-your-work-in-azure-devops.md).

A mention of you in an issue or a pull request on GitHub stands here in the same way, once you
[track its repository](change-settings.md#track-github-repositories). ↵ opens the issue, or the pull request, in MoonVane;
a pull request that isn't in your list opens on GitHub. The mention leaves once you have written there, in the same thread
if it was in a review. On your own open pull request it stands with the new comments instead. A mention of a team you are
in doesn't count.

Mentions and comments look as they do where they were written, with code, tables and links. A link to a work item, an issue or a
pull request that MoonVane has opens here, and Esc brings you back to the card you were reading. A number such as `#123`, or
`!123` for a pull request in Azure DevOps, is a link too.

## Questions Claude asked in the chat

Claude sometimes asks in plain text at the end of a reply instead of with a card. Those questions stand
in **Asked in the chat**: the question, its session, when it was asked and how long it has waited. Press ↵ (**Answer**)
to open the session with the message box focused. The row goes once you send that session a message or archive it, or
when Claude goes on by itself. When a coordinator left the question to you, the row says so, and its conversation has the
same question with **Reply to** and **Make it a rule**, which starts a rule for the next time. These rows are quiet: they aren't in the count, and they never notify you.

A question that a coordinator's session can't go on without isn't one of them. It stands under **Your sessions**, counts
and notifies you as a card does, and ↵ (**Answer**) opens the session with the answers over its message box.

![Needs you: the list at the left with an approval and two questions in the group Asked in the chat, the first of them open beside it with Answer at the foot](images/needs-you-asked.png#gh-dark-mode-only)
![Needs you: the list at the left with an approval and two questions in the group Asked in the chat, the first of them open beside it with Answer at the foot](images/needs-you-asked-latte.png#gh-light-mode-only)

## What a coordinator decided without you

A coordinator may write to a session it started when something you typed to it, or answered to a question of its own, covers the case. The last group in Needs
you, **Quiet · not counted**, says how often it did since you last looked at its conversation, and when the last time was.
What you took back isn't counted. Click the row to open the conversation there, also when that turn is folded. The row goes once you have looked at the conversation for a few seconds.
It isn't in the count, and it never notifies you. To end such a decision, see
[Work with a coordinator](work-with-a-coordinator.md#see-what-it-decided-and-take-it-back).

## Failed builds on your branches

When the latest build on one of your branches in Azure DevOps fails, it stands under **Failed builds**. Claude reads the log of
the step that failed and says what went wrong, with the lines around the error under it. Press O for the whole log (or for the build, when its log couldn't be read), or
⌘↵ (**Fix in a session**) to start a session on it, which gets the cause, the log and the branch. The build leaves the list
once a later one passes. The Azure DevOps token needs Build (Read) for this, and Claude reads no log
from a repository you keep from it in Settings › Accounts.

A GitHub Actions run that you started and that failed stands here too, from the last 14 days, with the step that failed.
A check that another service ran on your open pull request says only that it failed, and O opens it there.

## Questions from cloud sessions

When a [cloud session](run-work-in-the-cloud.md) says that it waits for you, in a comment on its
pull request or, on Azure DevOps, in its newest commit, that stands under **In the cloud**, and under the **Cloud** chip. It counts and notifies you as a card does. You
can't answer it here: press ↵ (**Open on claude.ai**) and answer in its chat. When claude.ai shows its list of sessions
instead, pick the session there. The
card leaves once Claude pushes again or writes a newer comment.

## Pushes to your reviews

When someone pushes to a pull request you have a review session for, the push stands under **Your reviews**. Open, it says who pushed and how many of your threads the push answers. Press ↵ to open the review; that takes
the push off the list.

## Comments on your own pull requests

When a reviewer comments on a pull request of yours, the comment stands under **Your pull requests**. Open, it says
who wrote it, where and what. New comments on the same pull request share one card, which lists them and counts as one.
What a program wrote there, such as a coverage report, is only on the pull request.
Press ↵ to open the pull request at the first of them; that takes the card off the list.
What to do then is in [work through comments on your pull request](work-through-comments-on-your-pr.md).

## When the window is hidden

A card, a mention, a failed build, a push or a comment that arrives while you are elsewhere still reaches you: the Dock badge counts them, the Dock bounces
when the queue fills, and the menu-bar status ring shows that something waits. A click on its notification, or on its row in the menu-bar menu or the answer panel, opens it in Needs you. **Allow** and **Deny** are on a notification or in the menu-bar menu only when
the whole command shows there; open a longer one to read it to its end. Settings › Needs you & alerts turns
each of these on and off, and sets whether the bounce happens once or until you look.
