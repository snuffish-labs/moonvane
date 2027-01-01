# 0038. Klådler is renamed MoonVane

- **Status:** Accepted; its Spark icon clause superseded by [0039](0039-crescent-vane-and-moonlit-orbit.md)
- **Date:** 2026-12-21

## Context

The name Klådler is a pun on Claude, spelled with an `å`. The letter costs more than it gives. It is hard to type
and to say outside Sweden, and it broke the packaged app: macOS spells a path with `å` in two ways (NFD and NFC), so
Electron's helper apps went missing until the bundle's `productName` became ASCII `Kladler` and only
`CFBundleDisplayName` kept the `å` (issue [#566](https://github.com/snuffish/kladler/issues/566)). On Linux the same
letter made Electron put the profile loose in `~/.config` ([decision 0006](0006-linux-profile-folder.md)). Snuffish
proposed the name MoonVane in tracking issue [#808](https://github.com/snuffish/kladler/issues/808) on 2026-12-21,
with a check that the GitHub org, the npm scope and the `.dev` and `.app` domains were free that day.

## Decision

- **The name.** The app is MoonVane: a weathervane under the moon that points, calmly, to what needs you. Its
  tagline is *A quiet desktop home for parallel coding sessions, always pointing to what needs you.* This replaces
  the project's earlier rule that the name should read as Claude; the name no longer plays on any agent's.
- **What stays.** The Spark icon, the Mocka look and every token in `DESIGN.md` stay as they are. Only the name, the
  wordmark and identifiers change. The `kd-*` CSS prefix stays too: renaming it is a visual diff with no change to
  see.
- **Identifiers.** `moonvane` everywhere a lowercase ASCII name goes: the root package, the CLI (`moonvane .`), the
  Linux executable and profile folder. The workspace packages become `@moonvane/dsl`, `@moonvane/core` and
  `@moonvane/azure-devops`; the env vars `MOONVANE_*`; the preload bridge `window.moonvane`. The bundle id is
  `com.snuffish.moonvane`. The old env var names stop working with no fallback, because one person uses the app
  and a fallback would be code nobody needs after a week.
- **One name on macOS.** `productName` is `MoonVane`, which is ASCII, so the `CFBundleDisplayName` split from #566
  goes away.
- **The profile moves once.** The profile becomes `~/Library/Application Support/MoonVane` on macOS and
  `~/.config/moonvane` (`$XDG_CONFIG_HOME/moonvane`) on Linux; macOS logs go to `~/Library/Logs/MoonVane`. At launch,
  before anything reads the profile, MoonVane moves the old folder (`Klådler`, `kladler`, and on macOS the old logs
  folder) to the new name when the new one doesn't exist yet. It is a move, not a copy, so no stale twin is left to
  confuse a later launch. A move that fails is shown and the launch stops, rather than starting with an empty profile
  that would hide the user's sessions and sign-ins.
- **Some internal names keep `kladler`.** The page origin `app://kladler` and the renderer's `kladler.*` storage keys
  stay, because a new origin or new keys would drop saved review and pull request drafts, and nobody sees them. The
  MCP servers `kladler_ui` and `kladler-phase` stay, so tool approvals and allow lists that name their tools keep
  working, and so does the DSL's `kit=kladler`, which saved screens and Claude's prompt use. The `refs/kladler/pulls`
  refs in pull request clones and the Linux autostart file `kladler.desktop` stay as well. What shows outside the app
  moves (MV6): the session host's process name, `~/.kladler` (saved screens, moved once like the profile), temp
  file names, log prefixes and the AG-UI event names.
- **Tokens may need pasting again.** Electron's `safeStorage` keys its secret in the keychain by the app's name, so a
  token encrypted by Klådler may not decrypt under MoonVane. A token that no longer decrypts (`claude-token.json`,
  `devops.json`) shows in Settings › Accounts as an error that asks for it again; it never fails quietly.
- **The repository moves.** Snuffish moved `snuffish/kladler` to `snuffish-labs/moonvane` on 2026-12-21. GitHub
  redirects the old name, so old links and clones keep working; Send feedback and the docs name the new one. The
  domains and the npm scope in #808 are Snuffish's to claim.
- **Five steps, in order.** This record (MV1), then the packages, CLI, env vars and bridge (MV2), packaging and the
  profile move (MV3), the words in the app and the docs (MV4) and the README's pictures (MV5). Each is one PR and
  passes `npm run check` on its own. [`plan.md`](../design/plan.md) lists them with their issues.

## Consequences

- Until MV4 merges, the app is named MoonVane in its packages and folders but still says Klådler on screen. The
  steps are ordered so that the name a user sees changes last, in one PR.
- After MV3, an existing install moves its profile once on first launch. Running an old Klådler build after that
  starts it with an empty profile, since its folder is gone.
- The first launch of MoonVane on a Mac may ask for the Claude token and the Azure DevOps token again.
- Scripts or shell profiles that set `KLADLER_DIR` and the other `KLADLER_*` variables need the new names.
- The decisions before this one keep the name Klådler: they record what was true when they were written.
