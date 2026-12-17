# Klådler docs

Start here. Every page below is one kind of doc, so you know what it can answer before you open it. How to write a
page is in the [style guide](style.md); the words we use are in the [glossary](glossary.md).

## By kind

| Kind | Answers | Pages |
| --- | --- | --- |
| Tutorial | "Show me how to start." | [Getting started](guide/getting-started.md): from a fresh clone to a reviewed change. The [README](../README.md): run Klådler from source or install a build. |
| How-to | "How do I do this?" | Using Klådler: [start a session](guide/start-a-session.md), [answer from Needs you](guide/answer-from-needs-you.md), [review Claude's changes](guide/review-changes.md), [draw on a pasted image](guide/draw-on-a-pasted-image.md), [hand off to a new session](guide/hand-off-to-a-new-session.md), [run a plan as phases](guide/run-a-plan-as-phases.md), [find anything](guide/find-anything.md), [work in workspaces](guide/work-in-workspaces.md), [use the keyboard](guide/use-the-keyboard.md), [change settings](guide/change-settings.md), [when something goes wrong](guide/when-something-goes-wrong.md). With Azure DevOps: [review a teammate's pull request](guide/review-a-teammates-pr.md), [work through comments on your pull request](guide/work-through-comments-on-your-pr.md). Changing it: [Development](development.md): how a change gets from the plan to `main`. [Board renders](design/boards/README.md): render a board again. |
| Reference | "What exactly is this?" | [IPC channels](reference/ipc.md), [keyboard shortcuts](reference/keys.md), [settings](reference/settings.md) and the [profile folder](reference/profile.md), each tested against the code. [Architecture › Pieces](architecture.md#pieces): each process and the files that make it. [DESIGN.md](../DESIGN.md): tokens and components. [AGENTS.md](../AGENTS.md): the rules for a change. |
| Explanation | "Why is it like this?" | [Architecture](architecture.md): the processes and why main holds a tab. [Decisions](decisions/README.md): one record per choice someone could question, with its status. |
| Spec and plan | "What must it do, and in what order?" | [Design base](design/README.md): every view and what it must do. [Build plan](design/plan.md): the milestones and steps. |

## By reader

- **Using Klådler.** Start with [Getting started](guide/getting-started.md), or install a build from the
  [README](../README.md). What each view does is in the
  [design base](design/README.md).
- **Changing Klådler.** Read [AGENTS.md](../AGENTS.md), then [development.md](development.md) for the life cycle and
  the definition of done, then [architecture.md](architecture.md) for who owns what. Find your step in
  [plan.md](design/plan.md).
- **Designing Klådler.** [DESIGN.md](../DESIGN.md) for the look, the [design base](design/README.md) for what each
  view does, and the redesign canvas it links to for the boards.

## Visual Companion

vc's own docs live with its code in [`packages/vc`](../packages/vc): its [README](../packages/vc/README.md),
[guide](../packages/vc/docs/guide.md), [architecture](../packages/vc/docs/architecture.md),
[decisions](../packages/vc/docs/decisions/) and old [real-session checks](../packages/vc/docs/plans/README.md), kept as
history. Some of them still describe vc as a tool that runs on its own, which
[decision 0002](decisions/0002-kladler-orchestrates.md) retired; trust Klådler's docs where the two differ.

## Adding a page

Pick its kind first, then put it where the table above says and add it to this page in the same PR. A page that
mixes kinds, such as a how-to that stops to explain the design, is split: the explanation goes to its own page and
the how-to links to it.
