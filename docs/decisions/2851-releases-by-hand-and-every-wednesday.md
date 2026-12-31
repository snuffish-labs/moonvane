# 2851. MoonVane is released by hand and every Wednesday

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

MoonVane could be downloaded only from a Package run: for 14 days, by someone signed in to GitHub, and always as version
0.1.0. On 2026-12-31 Snuffish asked for GitHub releases, so MoonVane needn't run from `npm start`, and for one every Wednesday
([#2847](https://github.com/snuffish-labs/moonvane/issues/2847)).

## Decision

- **The Release workflow makes a release** (`.github/workflows/release.yml`). Someone starts it from the Actions tab, or it
  starts by itself on Wednesdays at about 09:00 in Stockholm. Both are published without another step. A merge never
  releases anything.
- **The first release is made by hand.** Until then Wednesdays do nothing, so MoonVane isn't published before Snuffish wants
  it to be.
- **It takes the newest commit of `main`, and has to pass Package's checks before anything is published.** When nothing was
  merged since the last release, there is none that week.
- **The version is in the tag, not in the repository.** The workflow raises the newest tag: the last number, or the middle
  one when asked by hand. `package.json` stays at 0.1.0, which is the first release, so no release needs a pull request.
- **The app is built again with its version in it,** by the Package workflow, which checks it as it checks every build. The
  version is inside the signed app, so a file that was already built can't get another.
- **Both files are published together or not at all.** Only the last job may write to the repository, and it runs none of
  our code.
- **The notes are the titles of the merged pull requests,** the newest 400 at most.

What we didn't pick:

- **A release for every merge.** There are dozens a day.
- **A number for each Package run, and publishing its files as they are.** It would save a build, but the numbers would
  jump by hundreds from one release to the next.
- **The newest commit whose Package run has passed already.** It would have an older `package.yml` than the one that checks
  it, so a release could fail on a check that its commit wasn't made for.
- **A pull request that raises the version in `package.json`.** It would wait in the merge queue each time, and Wednesday's
  release would need a bot that merges.

## Consequences

- A MoonVane you build yourself, or take from a Package run, still says 0.1.0. Its commit tells it apart.
- GitHub often has no Mac free. The Package again workflow starts such a run again, up to four times. When that isn't
  enough, the week has no release until someone starts one by hand.
- GitHub may refuse a tag from a workflow on a commit that changes a workflow file. The run is then red and nothing is
  published; a later commit goes through.
- Mac apps are still signed ad hoc, so macOS stops each new version the first time.
