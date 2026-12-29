# 2470. Workspaces can stand under their repository, and under a branch they share

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

With sessions in several repositories the sidebar's list is long, and each row says where it is again. Snuffish asked
what to add beside its sort, and picked from
[three drawn directions](https://claude.ai/artifact/KZKCndgqbnD4rhKSr39Dp4): projects with branches inside (A), only a
heading where sessions share a branch (B), or one project open at a time (C). Snuffish picked A on 2026-12-29, "but
sometimes I maybe wont work in an branch" ([#2462](https://github.com/snuffish-labs/moonvane/issues/2462)).

## Decision

- **A project is a repository, not a place.** A [place](2218-one-place-for-the-whole-window.md) in Azure DevOps is a
  whole project with all its repositories, which would put unrelated code under one heading.
- **The branch level is there only when it says something:** two or more workspaces on one branch in one folder. One
  alone keeps the branch on its row. The default branch isn't named, so a row without a branch is on it, or outside git.
  For that to be true MoonVane reads the branch of every folder with work, not only of those that are shared.
- **Pinned and waiting rows stay over all projects** ([0085](0085-the-order-of-workspaces.md)). What needs you is never
  inside a folded heading, and a pin's ⌘ number holds.
- **A workspace is where its first session is.** Going by the one in focus would move the row as you go between tabs.
- **A project stands where its first workspace does,** in either sort, and moving it moves them all. Main keeps no order
  of projects. In your order a cloud session, which main has no place for, comes last in its project.
- **Nothing is grouped until you say so.**

## Consequences

- One more `git` read per folder on the 10 second poll.
- A workspace that starts to need you leaves its project until you have answered.
