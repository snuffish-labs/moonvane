---
name: next
description: After finishing a task, proposes next steps and lets the user pick which to run.
disable-model-invocation: true
---

After a task or milestone, propose the next steps.

If multiple options exist, let the user pick one or more: `AskUserQuestion` with `multiSelect: true` in Claude Code, `ask_question` with multiple selection in Antigravity, or a numbered list that takes several numbers. Do the picked steps in the order they depend on each other (a commit or push last), and say that order in one line before starting.
