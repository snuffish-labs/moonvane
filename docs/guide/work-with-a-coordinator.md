# Work with a coordinator

A coordinator is a Claude that splits a piece of work into sessions, watches them and keeps you out of what you have
already settled. It has no tool for files, so it can't change your code: the sessions it starts do the work
([decision 0071](../decisions/0071-a-coordinator-is-a-session-without-file-tools.md)). You need a folder in a git
repository with at least one commit. There is one coordinator per repository.

## Start one

1. Press ⌘N and pick a folder of the repository.
2. Type what you want done. Say what you already know the sessions will ask, such as "#4211 goes first if two collide"
   or "a new lockfile is fine". It may act on those words later without asking you.
3. Pick the mode and model its sessions should start with.
4. Press **This folder**, choose **Coordinate** (2), then press **Send** (↵).

![Home with a message about three work items, and Coordinate picked beside the folder, mode and model](images/coordinator-new.png#gh-dark-mode-only)
![Home with a message about three work items, and Coordinate picked beside the folder, mode and model](images/coordinator-new-latte.png#gh-light-mode-only)

`Coordinator · shop-web` opens with your message. It works from the repository's own folder, also when you picked a
worktree, and runs on Sonnet at low effort, which you can change from the session menu. If the repository has a
coordinator already, your message goes to that one. The mode and model then show what its sessions start with. Pick
another, and the sessions it starts from then on use it, while those that run keep theirs.

You can ask it for anything. What it can't do itself, such as running a command or commenting on an issue, it has a
session do: one that is there already, or a new one it proposes
([decision 2309](../decisions/2309-a-coordinator-has-a-session-do-what-it-cant.md)). A session shows you its card before
it sends anything to Azure DevOps or GitHub.

You can be vague. When a session could find out what you mean, the coordinator proposes one that looks first and goes on
from there. It asks you only for what no session can find out, such as a choice that is yours.

When a log, a PDF or a screen recording shows what you mean, [attach it](attach-files-to-a-message.md). The coordinator
can't open it, so it puts the file's path and your words about it in the brief, and the session opens the file where it
is. A picture you paste or drop is the other way round: the coordinator sees it, and passes it on to the sessions whose
work it is about.

## Read its proposal and start

The coordinator proposes sessions, each with a name, a brief, the paths it owns and a branch. Nothing has started yet.

![A coordinator's proposal: three sessions with their briefs, paths and branches, over a card that asks Start 3 sessions? with Edit a brief and Start 3 sessions](images/coordinator-proposal.png#gh-dark-mode-only)
![A coordinator's proposal: three sessions with their briefs, paths and branches, over a card that asks Start 3 sessions? with Edit a brief and Start 3 sessions](images/coordinator-proposal-latte.png#gh-light-mode-only)

1. Read the briefs. The coordinator can't see your code, so a brief says what you want and has the session look first. To change them, press **Edit a brief** (E), and **Done editing** (Esc) when you are done.
2. Commit what the sessions should have in the folder the card names. Each gets a worktree of its own on a new branch,
   from the commit that folder is on. Work you haven't committed there isn't in it, nor is what you committed on another
   branch in a worktree. MoonVane doesn't fetch first.
3. When you sent pictures, look at who gets which. Each stands under its session with **Gets image 1**, numbered in the
   order you sent them. Press × to leave one out, or P to go to the next × and ↵ to press it.
4. Press **Start 3 sessions** (⌘↵), here or in Needs you.

To turn a proposal down, press Esc to stop the coordinator, or write what you want instead. The coordinator only
proposes branches with a free name. When something has come in the way since, such as a branch made while the card waited,
nothing starts and the card says why. Then write to the coordinator to propose again with another name.

### Work that runs in phases

One session does a piece of work from start to end, and that is the usual way. When the work is too big for one, or when
you ask for it, as in "do #4215 in phases", the coordinator proposes that session as a plan. Its phases stand under its
brief.

![A coordinator's proposal of three sessions, where #4215 has five phases named under its brief and the card says that each starts by itself when the one before is done](images/coordinator-plan.png#gh-dark-mode-only)
![A coordinator's proposal of three sessions, where #4215 has five phases named under its brief and the card says that each starts by itself when the one before is done](images/coordinator-plan-latte.png#gh-light-mode-only)

**Edit a brief** (E) opens the phases too, each in a box with its name and then a step on each line. Empty a box to leave
that phase out. Don't want phases? Write that to the coordinator instead of pressing Start.

Each phase runs in a new session in the same worktree and starts from what the one before handed on, as
[Run a plan as phases](run-a-plan-as-phases.md) says. The plan is one row under the coordinator, which says which phase
it is on, and it takes one of the places for sessions that run at a time. The **Overview** shows how far it is. The
coordinator tells you when the whole plan is done, and before that only when it waits for you or has stopped.

A plan that has begun goes on also when the 5-hour window or the day's dollars in [the limits](#set-the-limits) are reached, as a
running session does.

## Leave it alone

The sessions stand under the coordinator's row in the sidebar. Right-click one in the Overview for the same menu as there. The **Overview** beside the conversation groups them by
what they need. MoonVane builds it itself, so it costs no tokens. Click a session there to open it.

![A coordinator with three working sessions: MoonVane woke it at 08:58, it says nothing needs you, and the Overview lists the sessions and today's use](images/coordinator-working.png#gh-dark-mode-only)
![A coordinator with three working sessions: MoonVane woke it at 08:58, it says nothing needs you, and the Overview lists the sessions and today's use](images/coordinator-working-latte.png#gh-light-mode-only)

Between turns the coordinator is asleep. When something happens in its sessions, such as a turn that ends or a card that
opens, MoonVane wakes it a minute later and it says how they all stand. Press the text under **MoonVane woke it** to
read all it was told. A wake doesn't notify you, and a card you answer within that minute doesn't cause one.

Ask "Where are we?" whenever you like. MoonVane gives it how its sessions stand with every message, and what happened
since it last woke, such as branches you pushed.

This still comes to you:

- **Cards.** Every approval and question card of its sessions goes to Needs you, as from any session. The coordinator
  can't answer one. **Answer in Needs you** (⌘0) under its turn takes you there.
- **Its own questions.** When two sessions would conflict and nothing you said settles which goes first, it asks you
  with a question card. It also asks for a session that is stuck on something you have to choose, and sends it your
  answer.
- **Pushes.** A session it started asks before it pushes, merges a pull request or sends anything else to Azure DevOps
  or GitHub, whatever its mode, and also when you asked for it there or through the coordinator. The card shows the whole command. Press
  **Always** and the next calls of the same kind in that repository go without a card. A force push, a push to `main` and a merge are kinds of
  their own ([decision 2301](../decisions/2301-always-covers-one-kind-of-call.md)). MoonVane can't see inside a script, so one that
  pushes runs as the session's mode says.
- **Questions in a session's chat.** When nothing you said covers one, the coordinator passes it on. When the work
  can't go on without your answer, it is counted in Needs you and notifies you, as a question card does. Any other stands
  there under **Asked in the chat**, isn't counted and never notifies you, so look there now and then. Press **Reply to #4215** (↵) under the coordinator's turn to answer in that session. The question stands over its
  message box: press one of the answers there, or write your own.

![The coordinator passes on a question #4215 asked in its chat, with Reply to #4215 and Make it a rule under it](images/coordinator-passes-on.png#gh-dark-mode-only)
![The coordinator passes on a question #4215 asked in its chat, with Reply to #4215 and Make it a rule under it](images/coordinator-passes-on-latte.png#gh-light-mode-only)

**Closing the window.** On macOS the coordinator and its sessions go on when you close the window, and MoonVane stays in
the menu bar. Quitting MoonVane (⌘Q) stops them all. On Linux, closing the window quits.

**After a quit.** Open MoonVane again and the coordinator says which sessions were cut off in the middle of a turn. It
tells them to go on when a standing rule such as "Go on after a restart" lets it. Otherwise it waits for you.
A question or proposal of its own that was open is put up again.

## See what it decided, and take it back

The coordinator writes to a session it started without asking you only when something you typed to it, your answer to
one of its questions or a standing rule covers the case. It writes to a session you marked done (⌘D) only when you ask for
it after that, and the message takes the mark off. Each such message is listed under its turn in **Decided without
you**, with the words it went by.

![Decided without you, with two messages the coordinator sent, the words of yours each went by, and Take back](images/coordinator-decided.png#gh-dark-mode-only)
![Decided without you, with two messages the coordinator sent, the words of yours each went by, and Take back](images/coordinator-decided-latte.png#gh-light-mode-only)

1. Read the list. Needs you also has a row under **Quiet · not counted** while there are decisions you haven't seen.
2. Press **Take back** on one, or U for the newest.
3. If the session is working on it, say what happens to its turn: **Stop it now** (↵) or **Let it end its turn** (E).
   **Don't take back** (Esc) leaves all as it was.
4. Read the notice. It says what the session did since it got the message. Press **Open #4220** (↵) to look at it there.

Taking back ends those words, so nothing more goes under them. If the session has the message already, MoonVane tells it
that the message no longer stands and to wait for you. It undoes nothing: commits and edits stay. A standing rule stays
too, but no longer covers that session.

## Settle a case for good

Your words hold for this piece of work and end when all its sessions are over. A standing rule holds for all later work
in the repository, until you remove it. Only you can add one: "always" in a message is still only for this work.

1. Press **Rules** at the top right, then **Add a rule** (A).
2. Type one line, such as "Fix a failed build on my branches", and press **Save rule** (↵).

**Make it a rule** (⇧R), under a question that was passed on, opens the same page with a draft. Saving it covers the
next time: answer this question yourself.

![The Rules page: your words for this work, standing rules for shop-web with Remove, and what is always yours](images/coordinator-rules.png#gh-dark-mode-only)
![The Rules page: your words for this work, standing rules for shop-web with Remove, and what is always yours](images/coordinator-rules-latte.png#gh-light-mode-only)

**Always yours** lists what no word and no rule can change: every approval and question card, trust for a folder, a
session's permission mode, and push, merge and anything sent to Azure DevOps or GitHub. Only you can press **Always** on
a card, and take it back in Settings › Permissions.

**Notes**, beside it, has what the sessions learned about the repository, such as how long the tests take. The
coordinator writes them, and the sessions it starts later can read them. Press **New note** (N) to add one, **Edit** (E)
to change the one you are on, or **Remove**. A right-click on a note has both.

## Set the limits

MoonVane holds the limits, not the coordinator. Change them in Settings › Sessions, under **Coordinator**. They hold for
every coordinator.

| Limit | At first | What happens there |
| --- | --- | --- |
| **Sessions at a time** | 3 | The others wait in a queue. The next one starts when one is done, has only files left to commit, or you archive it. An idle or stopped session keeps its place. |
| **Turns per session** | 40 | The coordinator can't write to that session any more. You can. |
| **Dollars per day** | 30 | At API prices, for a coordinator and its sessions together. No new session starts and nothing wakes the coordinator until midnight. It still answers you. |
| **No new sessions past this share of the 5-hour window** | 80% | New sessions wait until your plan's window resets. |

Sessions that run already go on past the last two. To let new ones start before the window resets, press **Raise for
today** (⇧L) under the coordinator's turn. They then start until the window is at 90%, for the rest of the day.

A session is done when Claude says so and its work is committed, or when you mark it done (⌘D). One that was done and got
one more message is done again by itself once it has finished that and everything is committed. Its row then says **Done
again · all committed**.

## When something stops

- **A session stopped.** The coordinator says so, and no rule lets it start one again. Press **Start it again** (R)
  under its turn, or **Open #4215** (↵) to look first.
- **A session's folder is gone.** Its worktree was removed outside MoonVane. Open the session and press **Make the folder
  again** (R): it comes back from its branch, without what wasn't committed. When nothing in it was uncommitted, MoonVane makes
  it again and starts the session by itself the next time it opens.
- **The coordinator stopped.** Its sessions keep running and their cards still reach Needs you, but nothing watches them
  and nothing is decided without you. Press **Start it again** (R), or write to it.
- **A queued session couldn't start.** Open it to read why, and press **Try again**.

![The coordinator says #4215 stopped with an error, with Start it again and Open #4215 under it](images/coordinator-stopped.png#gh-dark-mode-only)
![The coordinator says #4215 stopped with an error, with Start it again and Open #4215 under it](images/coordinator-stopped-latte.png#gh-light-mode-only)

## Push the work and open its pull requests

You open a coordinator's pull requests on **Landing**, which pushes the work of all its sessions and opens a draft for each, on GitHub
and in Azure DevOps.

The sessions commit their work, unless you said not to, and leave it unpushed. When all are done, press **Open Landing** (⌘↵) under the
coordinator's turn, or **Landing** at the top right at any time.

![The coordinator says all four are done and checked, each with how many commits are left to push, and that you push them and open their pull requests on Landing, with Open Landing under it](images/coordinator-done.png#gh-dark-mode-only)
![The coordinator says all four are done and checked, each with how many commits are left to push, and that you push them and open their pull requests on Landing, with Open Landing under it](images/coordinator-done-latte.png#gh-light-mode-only)

![The Landing page: four sessions in the order to push them, each ready, with Push and open 4 drafts, Move down and Move up](images/coordinator-landing.png#gh-dark-mode-only)
![The Landing page: four sessions in the order to push them, each ready, with Push and open 4 drafts, Move down and Move up](images/coordinator-landing-latte.png#gh-light-mode-only)

1. Read the order. MoonVane works it out from which branches would conflict, and each row says why it stands there.
2. To change it, click a session's number and press **Move down** (J) or **Move up** (K). Before you pick one, J moves the
   first session and K the last.
3. Every session is ticked, so all of them go. Untick one to leave it out.
4. Read the line over the buttons. It says how many branches are pushed and how many pull requests are opened.
5. Press **Push and open 4 drafts** (⌘↵). It is on once every session you ticked is done and nothing is in the way.
6. Check the drafts. Each row has the number of its own, as under the coordinator's turn and over the session's chat, and **Go to Pull requests** (⇧⌘P) lists them. A draft asks nobody for a
   review until you [mark it ready](review-a-teammates-pr.md#mark-your-draft-ready).

Wherever you are, MoonVane says what is left and leads you there: the coordinator's turn has a line per session, and the strip
over a session's chat has **Open Landing** until its pull request is open.

The button always says what is next. For branches that were pushed before it is **Open 4 drafts**, and when one couldn't be
opened its row says why and the button is **Open the 2 left**. Nothing is pushed or opened twice.

A row that says "3 files not committed" has a **Commit** button (C). It commits all of them on the session's branch, under
the session's name, and pushes nothing. Open the row first to see what they are. If you leave them, the button says
**Push the 2 ready** and sends only the others.

To leave a session out, such as one that only made something to try, untick it. It then says `stays here`: its work stays
on your computer, unpushed and without a pull request, until you tick it again. MoonVane remembers that, and no longer says
that its work waits to go. A session built on it waits for it, and its row says so. That holds too when the one you left out
changed its commits since, or its folder is gone. MoonVane can't tell once another session took the work with
`git merge --squash` or copied it by hand: untick that one too.

![The Landing page with #4211 unticked: it stays here, #4215 waits for it, and the button is Push and open 2 drafts](images/coordinator-left-out.png#gh-dark-mode-only)
![The Landing page with #4211 unticked: it stays here, #4215 waits for it, and the button is Push and open 2 drafts](images/coordinator-left-out-latte.png#gh-light-mode-only)

You can also ask for it. Type "open PR" or "push #4215" to the coordinator, and it tells that session, also one that is
done. When you don't say which and it could be several, it asks. The session then shows you a card with the command, and
nothing is sent before you press Allow. A standing rule can't ask for this
([decision 2260](../decisions/2260-a-coordinator-passes-on-a-push-you-ask-for.md)).

Once the pull requests are open, type "set auto-merge" to have each merge by itself when its required checks and reviews
have passed. Each session shows its card first, and one more to mark a draft ready for review, since a draft isn't
merged. When nothing required holds a pull request back while a check still runs or has failed, auto-merge would merge it
at once. The session then stops and tells you. To merge right away, type "merge #4215". The session looks at the checks
first and shows its card too. When it stops, it says why. If only a check that isn't required is in the way, type "merge it anyway".

Some repositories need a step more:

- **You aren't signed in there.** The button only pushes, and **Sign in to GitHub** beside it opens Settings. Come back and press
  **Open 4 drafts**.
- **You don't track the repository on GitHub.** The drafts are opened all the same. **Track** puts them in Pull requests.
- **The repository allows no drafts.** Nothing is opened. **Open the 4 ready for review**, on the row that says so, opens them as
  pull requests that ask for a review at once.
- **It is on another host.** MoonVane only pushes, and you open the pull requests there.

Neither a push nor Commit runs the repository's hooks. Each session hears that its branch was pushed, without starting to
work on it.

## Add a second folder

When the work needs another repository, such as an API and the site that calls it, let one coordinator work in both.

1. Press **Add a folder** (⇧A) in the bar over the conversation, and pick a folder of the other repository.
2. Write to the coordinator what you want done there. Its next proposal can have sessions in either.

![A coordinator that works in shop-web and shop-api, with a session in shop-api among those in shop-web](images/coordinator-two.png#gh-dark-mode-only)
![A coordinator that works in shop-web and shop-api, with a session in shop-api among those in shop-web](images/coordinator-two-latte.png#gh-light-mode-only)

Rules, Notes and Landing then have a part per repository, and each repository is pushed by itself. Your words and the
limits cover both.

You can't remove a folder again. A repository that has a coordinator of its own can't be added: archive that one first,
or write to it there.

## Finish

Archive a session (⌘⌫) once you don't need it. MoonVane removes its worktree and keeps the branch. The worktree stays
when something in it would be lost, and the status bar says what. Reopening the session from History brings a removed
one back.

Archive the coordinator to end it, but push from Landing first, since that page goes with it. Its sessions go on as
ordinary ones: from their next start they push as their mode says, and a card no longer comes first whatever the mode.
Those still in the queue are dropped. The repository's rules and notes stay for the next coordinator. Start that one
with **Coordinate**, picked on New session: a coordinator you reopen from History comes back as an ordinary session.
