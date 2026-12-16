# 0014. Feedback goes to a local folder and a GitHub issue

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

Snuffish tests Klådler by hand on the Mac and on Snuffish-PC and wants to send what they find, marked up on the
window, to Claude to fix (plan step 8). Claude works in cloud sessions that can read this repository's issues, and in
threads that can reach a folder on the person's computer when asked. A screenshot of the window can show the
person's paths, sessions and code, and the logs can hold paths and, by accident, tokens.

## Decision

- Snuffish picked "Both" on 2026-12-16: every Send saves a folder under `userData/feedback/<time>/`, and also files
  an issue in `snuffish/kladler` labelled `feedback` with the person's own `gh` sign-in.
- The folder is written first and always, so a missing or failing `gh` never loses feedback; the window says what
  happened to the issue.
- Text that leaves the machine is cleaned once, in main: the home folder becomes `~`, and strings shaped like
  tokens (GitHub, Anthropic, Azure DevOps PATs, `Bearer …`, `key=…`) become `[removed]`. The screenshot is sent as
  the person marked it; they see it before Send.
- No token is stored by Klådler for this; `gh` keeps its own.

## Consequences

- Any Claude session with access to the repository finds feedback with `label:feedback`, and the folder stays as a
  copy when the issue can't be filed.
- The repository is private, so its issues and the screenshots stored for them are only as visible as the code.
- A screenshot can still show something private on screen; the person reviews it before Send.
