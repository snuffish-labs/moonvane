# 2850. The Newer build notice follows releases, and the AppImage brings its own FUSE

- **Status:** Accepted; supersedes parts of [2403](2403-moonvane-asks-github-for-newer-builds.md)
- **Date:** 2026-12-31

## Context

On 2026-12-31 Snuffish asked for a way to publish MoonVane as GitHub releases, so it needn't run from `npm start`
([#2847](https://github.com/snuffish-labs/moonvane/issues/2847)). Two things stood in the way of using one.

[2403](2403-moonvane-asks-github-for-newer-builds.md) has the app follow every build of `main`. That is dozens a day, so a
release would call itself old within the hour, and send you to files that only someone signed in to GitHub gets.

The AppImage didn't start on Ubuntu 24.04. electron-builder's default runtime needs FUSE 2, which Ubuntu has left out since
then: the file said `dlopen(): error loading libfuse.so.2` and quit. CI didn't notice, as it started the unpacked app.

## Decision

- **Every packaged MoonVane follows releases,** also one you took from a Package run. It hears of the newest release when
  that has every change its own build has. Get it opens the release's page, whose files anyone can download.
- **Not this one keeps the release's tag** in `newer-build.json`, where a commit was.
- **The notice looks and reads as before,** as its boards `NB-about` and `NB-rail` show it.
- **The AppImage uses electron-builder's runtime 1.0.3,** which has FUSE's library in it. electron-builder calls it a beta
  and makes it the default in its next major version.
- **CI starts the AppImage itself,** as you download it.

The rest of 2403 stands: it asks at launch and every hour, without a sign-in, downloads nothing, and a look that fails is
only in the log.

What we didn't pick:

- **The old notice for a build of `main`, and the new one for a release.** Two kinds of newer would need two rules and a
  mark in each build, for files that few people take.
- **Telling Ubuntu's users to install FUSE 2.** It is one more step before the first start, and the package has another
  name in each version.

## Consequences

- Until there is a first release, no MoonVane tells of a newer one.
- Someone who takes builds from Package runs hears of a new version once a release has it, not after each merge.
- The system still needs `fusermount`, which Ubuntu's desktop has.
- **On Ubuntu 24.04 and later, MoonVane's pages run without Chromium's own sandbox when it is started from an AppImage.**
  Ubuntu doesn't let a downloaded program make the namespaces that sandbox needs, and electron-builder's launcher then adds
  `--no-sandbox`. It did so with the old runtime too. A page still gets no Node, only the preload's typed bridge. Where the
  system allows those namespaces, the sandbox is on.
