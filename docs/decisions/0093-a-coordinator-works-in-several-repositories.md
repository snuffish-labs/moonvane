# 0093. A coordinator can work in several repositories, and what belongs to one stays apart from the other's

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Work can span two repositories: shop-web gets a column that shop-api has to send first. A coordinator worked in one
([decision 0071](0071-a-coordinator-is-a-session-without-file-tools.md)), so you had to start two and carry what one
found to the other yourself. Board `CO-two` adds a second folder to the strip over the coordinator.

All it keeps was the repository's: your standing rules, the notes, and the order its sessions land in. With two
repositories each of those has to say which one it is for. A rule you typed for shop-web says nothing about shop-api, and
a press on Push must not send the branches of a repository you weren't looking at.

## Decision

- A coordinator has a list of folders, each a checkout of another repository. The first is the one it runs in and is
  named after. The others are in `folders` on its session.
- A repository still has at most one coordinator. A folder is refused when its repository has one, and Coordinate finds
  a coordinator from any of its folders.
- Only you add a folder. It widens where the coordinator may propose sessions, so there is no tool for it.
- A session works in one repository. Main keeps which of the folders it was started for (`startedIn`). Work that spans two
  takes a session in each.
- **Standing rules, notes and the landing order are per repository,** in main and on the pages. Main refuses a message to a
  session in shop-api under a rule of shop-web, and says so.
- **A push is of one repository.** Each has its own order and button. What the page sends names the folder, and main pushes
  only that folder's sessions.
- **Your word, the limits and the dollars are the coordinator's,** not a repository's. You typed the word for the work, which
  can span both, and the limits guard your plan and your money, which are one.
- On a page with several cards of a kind, a single key acts in the repository you were in last, and only its buttons show
  the key. Before that it is the first.

## Consequences

- A coordinator with one folder looks and works as before, and its saved session has none of the new fields.
- `landing.json` keeps one list per coordinator, since a session's link says which repository it is in. Files written before
  need no change.
- Two pushes in two repositories can run side by side. Neither waits for the other or stops it.
- MoonVane doesn't know that a branch in shop-web needs one in shop-api first. The order across repositories is yours.
- There is no way to remove a folder yet. Archiving the coordinator frees all of its repositories.
