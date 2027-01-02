# MoonVane docs

Start here. Every page below is one kind of doc, so you know what it can answer before you open it. How to write a
page is in the [style guide](style.md); the words we use are in the [glossary](glossary.md). The guide and the reference
are also a website: <https://snuffish-labs.github.io/moonvane/>.

## By kind

| Kind | Answers | Pages |
| --- | --- | --- |
| Tutorial | "Show me how to start." | [Getting started](guide/getting-started.md): from a fresh clone to a reviewed change. The [README](../README.md): run MoonVane from source or install a build. |
| How-to | "How do I do this?" | Using MoonVane: [take the Tour](guide/take-the-tour.md), [start a session](guide/start-a-session.md), [use Antigravity and other providers](guide/use-other-providers.md), [work in a new worktree](guide/work-in-a-new-worktree.md), [start a session on a schedule](guide/start-a-session-on-a-schedule.md), [run work in the cloud](guide/run-work-in-the-cloud.md), [run sessions on your own server](guide/run-sessions-on-your-own-server.md), [use it from your iPhone](guide/use-it-from-your-iphone.md), [install the iPhone app](guide/install-the-iphone-app.md), [answer from Needs you](guide/answer-from-needs-you.md), [watch your app beside a session](guide/watch-your-app-beside-a-session.md), [let Claude use another app](guide/let-claude-use-another-app.md), [run commands in a terminal](guide/run-commands-in-a-terminal.md), [review Claude's changes](guide/review-changes.md), [draw on a pasted image](guide/draw-on-a-pasted-image.md), [attach files to a message](guide/attach-files-to-a-message.md), [hand off to a new session](guide/hand-off-to-a-new-session.md), [run a plan as phases](guide/run-a-plan-as-phases.md), [find anything](guide/find-anything.md), [keep a surface as a template](guide/keep-surface-templates.md), [work in workspaces](guide/work-in-workspaces.md), [work with a coordinator](guide/work-with-a-coordinator.md), [use the keyboard](guide/use-the-keyboard.md), [use your claude.ai connectors](guide/use-your-claude-ai-connectors.md), [add MCP servers and plugins](guide/add-servers-and-plugins.md), [change settings](guide/change-settings.md), [see what MoonVane uses](guide/see-what-moonvane-uses.md), [get a newer build](guide/get-a-newer-build.md), [when something goes wrong](guide/when-something-goes-wrong.md). With Azure DevOps and GitHub: [work with GitHub](guide/work-with-github.md), [see your work](guide/see-your-work-in-azure-devops.md), [watch your pipelines](guide/watch-your-pipelines.md), [review a teammate's pull request](guide/review-a-teammates-pr.md), [work through comments on your pull request](guide/work-through-comments-on-your-pr.md). Changing it: [Development](development.md): how a change gets from the plan to `main`. [Board renders](design/boards/README.md): render a board again. |
| Reference | "What exactly is this?" | [IPC channels](reference/ipc.md), [keyboard shortcuts](reference/keys.md), [features](reference/features.md), [settings](reference/settings.md), the [profile folder](reference/profile.md), the [server command](reference/server-command.md) and [DSL surfaces](reference/dsl-surfaces.md), each tested against the code. [Architecture › Pieces](architecture.md#pieces): each process and the files that make it. [DESIGN.md](../DESIGN.md): tokens and components. [AGENTS.md](../AGENTS.md): the rules for a change. |
| Explanation | "Why is it like this?" | [Architecture](architecture.md): the processes and why main holds a tab. [Decisions](decisions/README.md): one record per choice someone could question, with its status. |
| Spec and plan | "What must it do, and in what order?" | [Design base](design/README.md): index, cross-cutting rules and per-view pages under `design/views/`. [Build plan](design/plan.md): open milestones and steps; finished sections live in [plan-done.md](design/plan-done.md). |

## By reader

- **Using MoonVane.** Start with [Getting started](guide/getting-started.md), or install a build from the
  [README](../README.md). What each view does is in the
  [design base](design/README.md).
- **Changing MoonVane.** Read [AGENTS.md](../AGENTS.md), then [development.md](development.md) for the life cycle and
  the definition of done, then [architecture.md](architecture.md) for who owns what. Find your step in
  [plan.md](design/plan.md).
- **Designing MoonVane.** [DESIGN.md](../DESIGN.md) for the look, the [design base](design/README.md) for what each
  view does, and the redesign canvas it links to for the boards.
- **Building the DevOps view.** [Its mockups, rules and lanes](design/devops/README.md), and the
  [build plan](design/devops/plan.md).

## Adding a page

Pick its kind first, then put it where the table above says and add it to this page in the same PR. A page that
mixes kinds, such as a how-to that stops to explain the design, is split: the explanation goes to its own page and
the how-to links to it.

A page in `guide/` or `reference/` also stands on [the docs site](development.md#the-docs-site): add it to a group in
`scripts/docs-site/pages.ts`.
