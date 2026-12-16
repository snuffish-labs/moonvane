# vc's real-session checks

These pages are hand-run checklists from when vc was a tool of its own. Each one covers what vc's unit and end-to-end
tests could not: whether a real Claude model follows one of vc's skills. The end-to-end test named at the top of each
page plays Claude's part, and its header comment points back here.

They are kept as history, not as steps to follow today. Their setup uses `./install.sh`, the `vc` command and
`vc doctor`, which [decision 0002](../../../../docs/decisions/0002-kladler-orchestrates.md) retires. When a skill
gets a real-session check again, it is written against Klådler and goes in Klådler's docs
([`docs/README.md`](../../../../docs/README.md) says where).

| Page | Skill or area |
| --- | --- |
| [real-session-checks-api.md](real-session-checks-api.md) | `/vc:api` |
| [real-session-checks-c.md](real-session-checks-c.md) | Phase C |
| [real-session-checks-circuit.md](real-session-checks-circuit.md) | `/vc:circuit` |
| [real-session-checks-d4-d7.md](real-session-checks-d4-d7.md) | Phase D, steps 4 to 7 |
| [real-session-checks-e1.md](real-session-checks-e1.md) | Phase E1 |
| [real-session-checks-e2-spike.md](real-session-checks-e2-spike.md) | vc cards in Claude desktop and VS Code (E2 spike) |
| [real-session-checks-onboard.md](real-session-checks-onboard.md) | `/vc:onboard` |
| [real-session-checks-perf.md](real-session-checks-perf.md) | `/vc:perf` |
| [real-session-checks-postmortem.md](real-session-checks-postmortem.md) | `/vc:postmortem` |
| [real-session-checks-schema.md](real-session-checks-schema.md) | `/vc:schema` |
| [real-session-checks-testgap.md](real-session-checks-testgap.md) | `/vc:testgap` |
| [real-session-checks-upgrade.md](real-session-checks-upgrade.md) | `/vc:upgrade` |
