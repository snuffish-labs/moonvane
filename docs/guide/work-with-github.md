# Work with GitHub

See your pull requests and issues on GitHub in the same lists as those on Azure DevOps, or on their own. Review, answer
and merge there, and start sessions from issues, without leaving MoonVane. Nothing is sent to GitHub until you press the
button that sends it.

You need the [GitHub CLI](https://cli.github.com), signed in with `gh auth login`, and a repository on github.com.

## Connect it

1. Open Settings › Accounts (⌘,) and press **Use the GitHub CLI**. MoonVane asks the CLI for its token each time, and
   keeps none.
2. Under **Repositories you track**, type a part of a repository's name.
3. Tick it with a click, or with ↑, ↓ and ↵.

![Settings › Accounts: the GitHub account in use, a field that finds a repository to track with the matches under it, ticked or not, and the tracked repositories with how many pull requests and issues are yours in each](images/github-track.png#gh-dark-mode-only)
![Settings › Accounts: the GitHub account in use, a field that finds a repository to track with the matches under it, ticked or not, and the tracked repositories with how many pull requests and issues are yours in each](images/github-track-latte.png#gh-light-mode-only)

MoonVane reads only the repositories you tick, every 5 minutes. A new repository of yours isn't read until you tick it.
**Stop using it** forgets what was read, and keeps your ticks.

If an organization asks for a sign-in of its own first, its repositories are missing, and Settings says so. Authorize the
GitHub CLI for it on GitHub, under Settings › Applications.

## Find your things

Everything stands where the same thing from Azure DevOps does:

| On GitHub | In MoonVane |
| --- | --- |
| Pull requests that ask you, and your own | [Pull requests](review-a-teammates-pr.md#pull-requests-on-github) (⇧⌘P) |
| Issues assigned to you | [Work](see-your-work-in-azure-devops.md#issues-on-github) (⇧⌘D) |
| New comments, mentions and failed runs | [Needs you](answer-from-needs-you.md) (⌘0) |
| What GitHub Actions runs | [Pipelines](watch-your-pipelines.md), in Work and the title bar (⇧I) |

![The pull requests of both places in one list: the groups, each row with its whole title over the repository, the number and why it stands there, and the picked pull request beside the list](images/github-pulls.png#gh-dark-mode-only)
![The pull requests of both places in one list: the groups, each row with its whole title over the repository, the number and why it stands there, and the picked pull request beside the list](images/github-pulls-latte.png#gh-light-mode-only)

Each row names its repository. A pull request on GitHub is written `#214`, and one on Azure DevOps `!1482`. To
open one there, press **GitHub ↗** on it.

To see only one repository or project, press ⇧F and pick it. Work, Pull requests, Needs you, History and the pipelines
in the title bar then show only what is there, also after a restart. **Everywhere**, in the same menu, brings the rest back.

## Do the work

- **Review a teammate's pull request.** As [the guide to reviews](review-a-teammates-pr.md) says. **Finish review** has
  GitHub's verdicts: *Approve*, *Request changes* and *Comment*.
- **Work through the comments on your own.** As [the guide to comments](work-through-comments-on-your-pr.md) says, with
  [what differs on GitHub](work-through-comments-on-your-pr.md#your-pull-requests-on-github).
- **Mark your draft ready.** Press M on it. [Its section](review-a-teammates-pr.md#mark-your-draft-ready) says who is asked.
- **Merge your own.** Press M. The button says how it merges, and the arrow beside it has the other ways the repository
  allows. With a merge queue, it [puts the pull request in the queue](review-a-teammates-pr.md#merge-your-own).
- **Answer, move or edit an issue.** Press R, M or I on it in Work, A or L for who
  has it and its milestone, or T to break it down into sub-issues. [Its section](see-your-work-in-azure-devops.md#issues-on-github) says how.
- **Start a session from an issue.** Press S on it in Work.

![The merge dialog for a pull request on GitHub: who approved, that the checks passed, what will happen, and the button that says Squash and merge with the other ways to merge open beside it](images/github-merge.png#gh-dark-mode-only)
![The merge dialog for a pull request on GitHub: who approved, that the checks passed, what will happen, and the button that says Squash and merge with the other ways to merge open beside it](images/github-merge-latte.png#gh-light-mode-only)

Claude reads the code in the background only where Settings › Accounts lets it. It gets no access to GitHub from
MoonVane: a session on your own pull request commits in a clone without a remote, and you push.

### Open one from a session

When a session you started has pushed its branch, the strip over its chat has **Open PR**. Read the title and the description in the
sheet, change them if you want, and press **Open pull request** (⌘↵). It opens a draft on GitHub under your name. A repository
that allows no drafts says so, and **Open ready for review** opens it as a pull request that asks for a review. The strip then has
its number, its build and **Go to PR**. When it is ready for review,
[mark it ready in Pull requests](review-a-teammates-pr.md#mark-your-draft-ready). Once it is merged, the strip and the session's row
say **Merged** after the next sync. The session is marked done when nothing in it is left to commit or push, and **Archive** (⌘⌫)
puts it away. The sessions of a coordinator have theirs opened
[from Landing](work-with-a-coordinator.md#push-the-work-and-open-its-pull-requests).

## What isn't there

- GitHub Enterprise Server. MoonVane reads github.com only.
- Sprints. An issue has its milestone instead, and with GitHub alone Work has no **Sprint** tab.
- An issue's history, and the pictures in it.
- Projects on GitHub, and checking acceptance criteria.

## When it can't be read

The last read stays, with a line over the list that says why and when it was read. Settings › Accounts says what to run
when the CLI is missing or signed out. When GitHub leaves out a part, such as one repository, it is named there too.
