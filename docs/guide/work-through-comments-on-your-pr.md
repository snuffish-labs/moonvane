# Work through comments on your pull request

Answer the reviewers on a pull request you opened: fix what they asked for in a session, reply to the rest, push, and ask
for another review. Nothing is sent until you press the button that sends it. You need to be signed in to Azure DevOps, as
the first section of [review a teammate's pull request](review-a-teammates-pr.md) says, or to
[track the repository on GitHub](work-with-github.md#connect-it). This page says Azure DevOps, and
[the last section](#your-pull-requests-on-github) what differs on GitHub.

```mermaid
flowchart LR
  Thread["A reviewer's thread"] --> Suggest["Claude suggests<br/>a next step"]
  Suggest -->|"Fix in a session,<br/>Fix it"| Fix["Its session on your branch<br/>commits the fix"]
  Suggest -->|"Reply, Push back"| Reply["You edit Claude's draft<br/>and post it"]
  Fix --> Push["Push n commits:<br/>fetch first, never forced"]
  Push --> Ask["Set Waiting for Reviewer:<br/>a tag on the pull request"]
  Reply --> Ask
```

Three steps reach Azure DevOps: posting a reply, Push and Set Waiting for Reviewer. The session's commits stay in
MoonVane's own clone until you push them.

## Open your pull request

A reviewer's new comment shows in Needs you (⌘0) under *Your pull requests*, and alerts like a card. New comments on the
same pull request share a card that lists them. Press ↵ there to open the pull request on the first one's thread.

You can also press ⇧⌘P, pick **Yours**, pick the pull request and press **Work through comments** (↵).

Your pull request opens to read, and no session starts. With no comment left to answer it opens on its files.

Press **Start with Claude** (⌘↵) at the top when you want Claude on it, or fix a comment. Either starts the pull
request's one session on its branch, and the page stays where it is. From the palette you can choose at once: press ⌘K,
type `!` and pick the pull request, then ↵ opens it and ⌘↵ opens it with Claude started.

If the repository has its own hooks, MCP servers or project settings, the page asks before Claude loads them. Press
**Trust and load** (⌘↵) or **User settings only**. Tick **Remember for** the repository first and your other pull
requests there don't ask, until one has other settings.

The session has a row in the sidebar, named for the pull request. **Chat**, **Pull request** and **Review** in the title
bar go between the chat with Claude, the pull request and what Claude hasn't committed. The row takes you back to the
pull request if that is what you had open. Opening the pull request again shows the same session.

If Settings › Accounts has Claude read no code in the repository, no session starts. You can still read the comments
and reply.

To read your own changes as a reviewer would, press **Start review** beside it instead: the pull request opens in
the same review as a teammate's, as [Review a teammate's pull request](review-a-teammates-pr.md) describes. Claude reads your own pull request
only once you start its review, so its first read and chapters come a few minutes after that.
Press ⌘L there to ask the pull request's session about it. It is the conversation in the session's chat, which
**Chat** at the top opens; answer there what Claude waits on, and **Pull request** brings the review back as you
left it.

**Files**, beside **Comments**, shows what the pull request changes, with the file list, the viewed marks,
**Unified** and **Split** and the keys of [a session's review](review-changes.md#read-the-files). It opens on Files when no comment is left to work through; Tab, ⇧Tab, ←/→, Home and End step between the tabs. To change code,
fix it in a session.

## See what stops the merge

**Checks** lists every branch policy on the pull request, what stops the merge first. Each says whether it must pass and
where it stands, and one on votes says whose are missing. Press J or K for the next or previous one.

A build that failed says why, as Claude read it, with the end of its log. Press **Fix in a session** (↵) to send both to
the pull request's session, which fixes the cause on your branch and commits it. Nothing is pushed until
[you push it](#push-the-fixes). **Open the log** opens it in Azure DevOps. A
right-click on the check has both.

MoonVane reads a failed build when you asked for it and it ended in the last 14 days. Another failed build shows only its
name and state. Where Settings has Claude read no code, there is no **Fix in a session**.

## Compare your pushes

**Iterations** lists your pushes, newest first, and opens on the last one against the one before: its commits, the files
it changed and the threads on them. Press J or K to move, and F or T to pick the push to compare from or to.
Right-click a push for the same.

Press **Open in Files** (↵) to see what changed between the two in Files. A line over the files names them, and
**All changes** there goes back to the whole pull request. So does A, in Iterations.

## Go through the comments

Each open thread from a reviewer is a card: who wrote it, the file and line, and what they said. The top says how
many comments there are to work through and how many are resolved. Press N, J or ↓ for the next card, K or ↑ to go
back, and gg/G (or Home/End) for the ends. The footer lists the active shortcuts and ends with `?` for all keys.

Comments you wrote yourself and haven't resolved stand under those, as **Your own open comments**. They don't count as
comments to work through, but have the same buttons and keys, so **Fix in a session** gives one to Claude.

A comment that a program posted on the whole pull request can come without a state, so nobody can resolve it. Those
stand under the threads, as **Comments on the whole pull request**, and don't count as comments to work through. **Reply**
(R) answers one.

![Your pull request: four comments to work through, each with Claude's suggestion (fix, answer, push back, one-line) and one button that follows it, over two of your own; the reviewers' votes and Set Waiting for Reviewer on the right](images/your-pr.png#gh-dark-mode-only)
![Your pull request: four comments to work through, each with Claude's suggestion (fix, answer, push back, one-line) and one button that follows it, over two of your own; the reviewers' votes and Set Waiting for Reviewer on the right](images/your-pr-latte.png#gh-light-mode-only)

Claude reads the threads against your latest push and suggests a next step for each, shown after the Spark as
`suggest:`. The cards are sorted by that step: fixes first, then answers, push-backs and one-line changes. Each card
has one button, which follows the suggestion. Press ↵ on the picked card to use it.

| Button | Does |
| --- | --- |
| Fix in a session | Sends the thread to the pull request's session, to fix on your branch. |
| Fix it | Sends it to the same session, asked for only the one-line change. |
| Reply | Opens a reply box with Claude's draft in it. |
| Push back | Opens the box for a reply that disagrees, with Claude's draft. |

Press R on any card to reply, whatever its suggestion. Right-click a card, or focus it and press ⇧F10, for its button and
**Reply** in a menu.

## Fix in a session

**Fix in a session** sends the thread to the pull request's session and shows its chat. While Claude works on another
comment, the message waits its turn. The session runs on your branch in MoonVane's own clone, in a worktree of its own
([decision 0054](../decisions/0054-your-own-pull-request-is-one-session.md)), and commits its changes. The card then
says how the session is going: working, waiting on you or done. Its button opens the session.

The clone has no remote, so the session can't push. Only you can, as the next section says.

When a reviewer writes a new comment, the session's row in the sidebar says **Needs you** and how many are new. Pick it
to open the pull request on the first one.

Once the pull request is completed or abandoned, the row says so, and what the session never pushed or committed.
Archive the session (⌘⌫) when you no longer need it: History keeps its conversation, and its commits stay in its folder.

## Reply

1. Edit the reply in the box under the comment. It looks as it will be read, and you give it lists, bold words or a link
   [as in an item's text](see-your-work-in-azure-devops.md#edit-a-work-item).
2. Press **Reply** (⌘↵) to post it into the thread. To mark the thread resolved too, pick **Reply and resolve** behind
   the arrow beside the button first, then press the button. **Push back** posts it and leaves the thread active.

If posting fails, the box keeps your text and says whether the reply went out.

## Push the fixes

Under the reviewers, *When you are done* lists the commits the session made.

1. Press **Push *n* commits**. MoonVane fetches your branch first and pushes without force. Only the commits in the list
   go: one the session makes in the meantime is listed for the next push.
2. If someone pushed to the branch on Azure DevOps since, Push waits and says how many commits you lack. Press
   **Bring them in** to merge them, then push. A merge that conflicts is undone, and the branch stays as it was.

## Tell the reviewers it is their turn

In this view, press **Set Waiting for Reviewer** (⇧⌘R). MoonVane sets the tag *Waiting for Reviewer* on the pull request
in Azure DevOps. It posts no comment. The tag then stands there, also when a teammate set it, and **Take off** (⇧⌘R)
removes it. MoonVane never takes it off by itself.

## Your pull requests on GitHub

Once you [track the repository](change-settings.md#track-github-repositories), your own pull request there opens in the
same view, with the same keys. What differs:

- The reviewers' line says *approved*, *requested changes* or *commented*, where Azure DevOps has votes.
- **Push *n* commits** pushes to the branch you opened the pull request from, also when it is in a fork.
- **Set Waiting for Reviewer** adds a label of that name. GitHub makes the label the first time you set it in a repository.
- **Finish review** sends what you wrote as comments, with no verdict to pick: GitHub takes none on your own.
- Comments on the whole pull request stand under the threads, with yours among them. Nobody can resolve one on GitHub,
  so they don't count as comments to work through. **Reply** (R) posts your answer as one more comment.
- **Checks** doesn't say which checks must pass: GitHub doesn't tell. A failed one that GitHub Actions ran for you says why,
  with the end of its log and **Fix in a session**. Where several jobs of one run failed, only the first has its log. A
  check that another service ran has only its link.
- **Merge…** has [GitHub's ways to merge](review-a-teammates-pr.md#merge-your-own), and its merge queue.
