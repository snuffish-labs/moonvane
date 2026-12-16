# Glossary

The words Klådler uses, one name per thing, in docs, UI text, code and tests ([AGENTS.md](../AGENTS.md) asks for
this under *Domain words*). Where a word names a view, the [design base](design/README.md) says what that view must
do.

| Word | Means |
| --- | --- |
| Approval | A card that asks you to allow or deny something Claude wants to do, such as running a command. |
| Board | One drawing on the redesign canvas. A UI change names its board and matches it ([decision 0013](decisions/0013-build-what-the-board-shows.md)). |
| Draft | Anything Claude writes for someone else, such as a PR comment or a reply. Only you post it. |
| Hint | A short label `f` puts on everything you can click; typing it clicks that thing ([decision 0016](decisions/0016-vim-style-keys.md)). |
| Klådler | The desktop app. It runs every session and owns the chat, the cards and the window ([decision 0002](decisions/0002-kladler-orchestrates.md)). |
| Leader | Space in normal mode: it opens a panel of the keys that can follow it. |
| Live | vc's pane that shows the running app inside the session view. |
| Mocha, Latte | The dark and the light theme of Mocka, Klådler's look ([DESIGN.md](../DESIGN.md)). |
| Needs you | The queue of everything that waits on you, from every session: questions, approvals and screens to review. |
| Normal mode | Focus is not in a text field, so single keys act instead of being typed. The status bar says which mode the keys are in. |
| Question card | A card where Claude asks you to pick between options. No option is picked for you. |
| Review | Reading what Claude changed, in the Review tab, or a teammate's pull request, in the PR inbox. |
| Screen | A page Claude makes in vc for you to look at and decide on. |
| Session | Claude Code working in one folder. Each session runs in a process of its own. |
| Spark | Klådler's icon and the shape of its spinners. Twinkle is the working spinner. |
| Status ring | The mark that shows a session's state: waiting, working, done or idle. |
| Step | One item of the [build plan](design/plan.md). One PR does one step, or one named part of it. |
| vc | Visual Companion, in `packages/vc`: a feature of a session that brings screens, compare, Live and decisions. |
