# Decisions

One record per engineering choice someone could reasonably question, numbered after the pull request that adds it (below
1529, in the order they were made). A record is never edited to say something else; a new one supersedes it and says
so. Design choices for views are logged at the end of the [design base](../design/README.md#decisions-log) instead. How
to write one is in the [style guide](../style.md#kinds-of-page).

| Record | Status | Date |
| --- | --- | --- |
| [0001. The development foundation: rules, checks and the life cycle of a change](0001-development-foundation.md) | Approved | 2026-12-15 |
| [0002. Klådler orchestrates every session; vc is a feature](0002-kladler-orchestrates.md) | Approved; per-session process clause superseded by 0030 | 2026-12-15 |
| [0003. The tech stack](0003-tech-stack.md) | Approved; its "no UI kit" part superseded by 0004, per-session process clause superseded by 0030 | 2026-12-15 |
| [0004. ui-sdk for the hard widgets](0004-ui-sdk-for-hard-widgets.md) | Approved | 2026-12-15 |
| [0005. Log files without a logging library](0005-own-log-files.md) | Accepted; its Linux path superseded by 0006 | 2026-12-15 |
| [0006. Klådler's own profile folder on Linux](0006-linux-profile-folder.md) | Accepted | 2026-12-15 |
| [0007. Features are packages in this repository, not runtime plugins](0007-features-are-packages.md) | Accepted; its timing for the app-area contract superseded by 0027, per-session process clause superseded by 0030, point 1 for view code superseded by 1873 | 2026-12-15 |
| [0008. Klådler serves vc's page, and how the Live pane trusts it](0008-page-from-kladler.md) | Accepted | 2026-12-15 |
| [0009. The review diff compares git trees, snapshotted with a spare index](0009-diff-snapshots.md) | Accepted | 2026-12-16 |
| [0010. Syntax colours in the review without a highlighter library](0010-own-syntax-colours.md) | Replaced by 0024 | 2026-12-16 |
| [0011. "Remember for this folder" holds to a fingerprint of what the folder can run](0011-remembered-trust.md) | Accepted | 2026-12-16 |
| [0012. Claude's first read of a teammate's PR runs in Klådler's own clone](0012-pr-clones.md) | Accepted | 2026-12-16 |
| [0013. The canvas wins on look; every UI PR shows mockup and build side by side](0013-build-what-the-board-shows.md) | Accepted | 2026-12-16 |
| [0014. Feedback goes to a local folder and a GitHub issue](0014-feedback-goes-to-a-folder-and-an-issue.md) | Accepted | 2026-12-16 |
| [0015. Docs follow Diátaxis, live in the repository, and are checked in CI](0015-docs-structure-and-checks.md) | Accepted; "no docs site" superseded by 2837 | 2026-12-16 |
| [0016. Vim-style keys: a normal mode, a Space leader, hints and a command line](0016-vim-style-keys.md) | Accepted | 2026-12-16 |
| [0017. Handoffs start a fresh session, written by a read-only fork and kept git-ignored in the repo](0017-handoffs-between-phases.md) | Accepted | 2026-12-16 |
| [0018. Search boxes match fuzzily, by runs and word starts](0018-fuzzy-search.md) | Accepted | 2026-12-16 |
| [0019. History leaves out the sessions other tools run for themselves](0019-tool-sessions-left-out.md) | Accepted | 2026-12-16 |
| [0020. Screens get no web permissions and open links only on a press](0020-screens-get-no-web-permissions.md) | Accepted | 2026-12-16 |
| [0021. Performance budgets fail the build; trends only report](0021-performance-budgets.md) | Accepted; its total JS budget superseded by 2176 | 2026-12-16 |
| [0022. The Vim keys are rebound in a keys.json in the profile, checked against every key that is already held](0022-key-map-file.md) | Accepted; extended by 1997, which replaces its point 3 | 2026-12-16 |
| [0023. Fixes on your own PR run in Klådler's clone on the PR's branch, and only Push sends them](0023-fixes-on-your-own-pr.md) | Accepted | 2026-12-17 |
| [0024. Code is coloured by Shiki and shown in one code view](0024-shiki-code-view.md) | Accepted | 2026-12-17 |
| [0025. Files open in Antigravity through its link, only inside a folder Klådler knows](0025-open-files-in-antigravity.md) | Accepted | 2026-12-17 |
| [0026. The sidebar's rows are workspaces: a split tree of panes with tabs, owned by main and kept by place](0026-workspaces.md) | Accepted | 2026-12-17 |
| [0027. Azure DevOps's main-side code is one class in its package; core takes the JSON-file and git-diff helpers](0027-azure-devops-class-and-core-helpers.md) | Accepted | 2026-12-17 |
| [0028. The pane keys follow Vim's window keys, except where a session can be in only one place](0028-pane-keys.md) | Accepted | 2026-12-17 |
| [0029. Right-click menus: the OS's own for text, links and images, a Mocka menu for app things](0029-right-click-menus.md) | Accepted | 2026-12-17 |
| [0030. Multiplex sessions in one shared utilityProcess](0030-shared-session-host.md) | Accepted; its `utilityProcess` superseded by 2706 | 2026-12-18 |
| [0031. Deepen the session host seam and isolate shared-pool termination](0031-session-host-seam-and-pool-termination.md) | Accepted | 2026-12-18 |
| [0032. Code is coloured in a Web Worker with a token cache and hunk-first diffs](0032-shiki-worker.md) | Accepted | 2026-12-18 |
| [0033. Replace Visual Companion with native AG-UI + DSL surfaces](0033-agui-dsl-surfaces.md) | Accepted | 2026-12-19 |
| [0034. A file Claude names by its absolute path opens wherever it is](0034-claude-opens-absolute-paths.md) | Accepted | 2026-12-21 |
| [0035. Finish review replaces Post and the votes in a pull request's header](0035-finish-review.md) | Accepted | 2026-12-21 |
| [0036. CI measures test coverage and fails under a floor per suite](0036-test-coverage-floors.md) | Accepted | 2026-12-21 |
| [0037. Generated files fold out of a review and leave its viewed count](0037-generated-files.md) | Accepted | 2026-12-21 |
| [0038. Klådler is renamed MoonVane](0038-rename-to-moonvane.md) | Accepted; its Spark icon clause superseded by 0039 | 2026-12-21 |
| [0039. Crescent Vane icon and Moonlit Orbit working spinner](0039-crescent-vane-and-moonlit-orbit.md) | Accepted | 2026-12-21 |
| [0040. Review motions start with a bracket, so chapters move with a double one](0040-review-motions.md) | Accepted | 2026-12-21 |
| [0041. Shiki colours every line in full, and leaves only very long lines plain](0041-shiki-no-time-limit.md) | Accepted | 2026-12-21 |
| [0042. Surfaces draw Mermaid flowcharts with our own small parser and layout](0042-own-flowchart.md) | Accepted | 2026-12-21 |
| [0043. The pages every PR edits are shaped so parallel PRs merge cleanly](0043-merge-friendly-docs.md) | Accepted; its way of numbering records superseded by 1529 | 2026-12-21 |
| [0044. A past decision is copied as a record, not written to the repository](0044-copy-decision-records.md) | Accepted | 2026-12-21 |
| [0045. Surfaces show live data from a fixed list of feeds](0045-surface-feeds.md) | Accepted | 2026-12-21 |
| [0046. The chat has two sides, yours and Claude's](0046-chat-in-two-sides.md) | Accepted | 2026-12-21 |
| [0047. A project's surface macros expand before a surface is checked](0047-surface-macros.md) | Accepted | 2026-12-21 |
| [0048. Subagents share a surface through sections they own](0048-shared-surfaces.md) | Accepted | 2026-12-22 |
| [0049. A definition is found by searching the PR's clone, not by a language server](0049-search-the-clone-for-definitions.md) | Accepted | 2026-12-21 |
| [0050. A teammate's pull request review is a read-only session](0050-review-is-a-read-only-session.md) | Accepted | 2026-12-21 |
| [0051. Claude shows an answer on the stage when it can be shown](0051-show-answers-by-default.md) | Accepted | 2026-12-22 |
| [0052. A read-only session can suggest a comment](0052-a-review-can-suggest-a-comment.md) | Accepted | 2026-12-22 |
| [0053. The Overview explains a pull request in steps, not with a picture](0053-walkthrough-instead-of-a-picture.md) | Accepted | 2026-12-22 |
| [0054. Your own pull request is one session](0054-your-own-pull-request-is-one-session.md) | Accepted | 2026-12-22 |
| [0055. Back to CLI archives the session here](0055-back-to-cli-archives-the-session.md) | Accepted | 2026-12-22 |
| [0056. The app's code is split by process, then by domain](0056-src-by-process.md) | Accepted; its long-term direction for view code superseded by 1873 | 2026-12-22 |
| [0057. Surfaces are drawn as tiles](0057-surfaces-in-tiles.md) | Accepted | 2026-12-22 |
| [0058. One screen starts a session](0058-one-new-session-screen.md) | Accepted | 2026-12-22 |
| [0060. Pull requests are ordered by what's next](0060-pull-requests-by-whats-next.md) | Accepted | 2026-12-22 |
| [0059. DevOps sends only from a sheet you approve](0059-devops-sends-only-from-a-sheet.md) | Accepted; a card dropped on the board superseded by 2245 | 2026-12-22 |
| [0061. A merge from MoonVane is asked first and sent once](0061-merge-from-the-list.md) | Accepted | 2026-12-22 |
| [0062. A session opens in normal mode, not in its message box](0062-sessions-open-in-normal-mode.md) | Accepted | 2026-12-22 |
| [0063. A session marks itself done when Claude says so and MoonVane agrees](0063-a-session-marks-itself-done.md) | Accepted | 2026-12-23 |
| [0065. Panels are resized with one divider, and keep one size per kind](0065-panels-you-can-resize.md) | Accepted; amended by 2791 | 2026-12-23 |
| [0064. A question in the chat is found by a plain rule](0064-chat-questions-by-a-plain-rule.md) | Accepted; for one the work is stuck on by 2624 | 2026-12-23 |
| [0066. You have looked at a session when the focused window showed it](0066-looked-at-a-session.md) | Accepted | 2026-12-23 |
| [0067. Closing the window quits, and asks when a session is busy](0067-closing-the-window-quits.md) | Superseded by [0070](0070-closing-leaves-the-menu-bar.md) | 2026-12-23 |
| [0068. Sessions are told apart, not told: a merge forecast on their rows](0068-forecast-merges-between-sessions.md) | Accepted; which pull request is named superseded by 2059, work that never lands on the default branch by 2101, and the scope the line opens by 2105 | 2026-12-23 |
| [0069. A plan written in MoonVane is a file of its own in `docs/plans/`, out of git](0069-where-written-plans-are-kept.md) | Accepted | 2026-12-23 |
| [0070. Closing the window leaves MoonVane in the menu bar](0070-closing-leaves-the-menu-bar.md) | Accepted; its dot superseded by 2409 | 2026-12-23 |
| [0071. A coordinator is a session without file tools](0071-a-coordinator-is-a-session-without-file-tools.md) | Accepted | 2026-12-23 |
| [0074. Code has thirteen roles, and variables stay plain](0074-thirteen-code-roles.md) | Accepted | 2026-12-23 |
| [0075. A review's code is a read-only text field, not an editor engine](0075-a-read-only-field-for-code.md) | Accepted | 2026-12-23 |
| [0076. Review leaves out what came in from main](0076-review-leaves-out-main.md) | Accepted | 2026-12-23 |
| [0072. A coordinator's sessions work in worktrees in the profile, which inherit their repository's trust](0072-worktrees-for-a-coordinators-sessions.md) | Accepted | 2026-12-23 |
| [0079. Split is one field that opens one side at a time](0079-split-opens-one-side.md) | Accepted | 2026-12-23 |
| [0080. The plan strip says where you are, and the Plan pane lists the phases](0080-the-strip-says-where-the-pane-lists.md) | Accepted | 2026-12-23 |
| [0084. The order to land a coordinator's sessions in comes from git, and a push doesn't hold their done mark](0084-the-order-to-land-in-comes-from-git.md) | Accepted | 2026-12-24 |
| [0083. What a session learned is kept as a note, which orders nothing](0083-what-a-session-learned-is-a-note.md) | Accepted | 2026-12-24 |
| [0091. An archived session's worktree goes when nothing in it would be lost, and comes back with the session](0091-an-archived-sessions-worktree-goes.md) | Accepted | 2026-12-24 |
| [0086. A coordinator hears of a conflict, asks you which gives way, and your answer is a word](0086-a-coordinator-asks-and-your-answer-is-a-word.md) | Accepted | 2026-12-24 |
| [0089. After a quit the coordinator hears what was cut off, and only your rule sends it on](0089-a-cut-session-goes-on-only-under-your-rule.md) | Accepted | 2026-12-24 |
| [0088. MoonVane pushes a coordinator's sessions and opens their pull requests on your press, and on nothing else](0088-moonvane-pushes-on-your-press.md) | Accepted; other remotes than Azure DevOps amended by 2266 | 2026-12-24 |
| [0073. MoonVane can say something to a session, and the chat shows who spoke](0073-moonvane-can-say-something-to-a-session.md) | Accepted | 2026-12-23 |
| [0077. MoonVane wakes a coordinator with facts, and an approval's command isn't one](0077-moonvane-wakes-a-coordinator-with-facts.md) | Accepted | 2026-12-23 |
| [0078. A coordinator acts without you only under a word of yours](0078-a-coordinator-acts-only-under-your-word.md) | Accepted; the shortest quote amended by 2260 | 2026-12-23 |
| [0087. A coordinator's limits are held in code, and only you change them](0087-a-coordinators-limits-are-held-in-code.md) | Accepted | 2026-12-24 |
| [0092. Standing rules are the user's alone to write](0092-standing-rules-are-yours-alone.md) | Accepted | 2026-12-24 |
| [0090. A coordinator's session asks you before it pushes, merges or sends, whatever its mode](0090-a-coordinators-session-asks-before-it-sends.md) | Accepted; its card without Always amended by 2301 | 2026-12-24 |
| [0093. A coordinator can work in several repositories, and what belongs to one stays apart from the other's](0093-a-coordinator-works-in-several-repositories.md) | Accepted | 2026-12-24 |
| [0081. The sidebar's rail is a choice at any window width](0081-the-rail-at-any-width.md) | Accepted | 2026-12-24 |
| [0082. A pull request's chapters stand beside its file tree, not in a view of their own](0082-chapters-stand-beside-the-tree.md) | Accepted | 2026-12-24 |
| [0085. The window sorts the workspaces, main keeps your order, and rows hold still while you reach for one](0085-the-order-of-workspaces.md) | Accepted | 2026-12-24 |
| [0094. A drawing is a checked part of SVG that MoonVane draws itself](0094-drawings-are-checked-svg.md) | Accepted | 2026-12-24 |
| [0095. A drawing with code runs sealed off, behind a setting](0095-drawings-with-code-run-sealed.md) | Accepted | 2026-12-24 |
| [1529. A decision record takes its pull request's number](1529-records-take-the-pull-requests-number.md) | Accepted | 2026-12-24 |
| [1546. A cloud session is a row that takes its state from GitHub, and its chat stays on claude.ai](1546-cloud-sessions-show-their-state-from-github.md) | Accepted | 2026-12-24 |
| [1539. Vitest runs every suite, and Playwright drives the browser](1539-vitest-runs-every-suite.md) | Accepted | 2026-12-24 |
| [1572. A big feature lands in a few combined pull requests](1572-big-features-land-in-a-few-prs.md) | Accepted | 2026-12-24 |
| [1611. Snuffish picks each design from three directions](1611-snuffish-picks-from-three-directions.md) | Accepted | 2026-12-24 |
| [1601. A session can start in a worktree of its own, when you say so](1601-a-session-can-start-in-a-worktree-of-its-own.md) | Accepted | 2026-12-24 |
| [1614. Any user picks the design, not only Snuffish](1614-any-user-picks-the-design.md) | Accepted | 2026-12-24 |
| [1651. The phone page comes from MoonVane itself, over Tailscale](1651-the-phone-page-comes-from-moonvane-over-tailscale.md) | Accepted | 2026-12-24 |
| [1639. A cloud session on Azure DevOps clones it itself, and reports in its commits](1639-a-cloud-session-on-azure-devops-reports-in-its-commits.md) | Accepted | 2026-12-24 |
| [1666. The main window changes the settings, and only its own page can](1666-the-main-window-changes-the-settings.md) | Accepted | 2026-12-24 |
| [1710. The picked pull request stands beside the list](1710-the-picked-pull-request-stands-beside-the-list.md) | Accepted | 2026-12-25 |
| [1709. One click reads an item beside its list, a double-click opens it](1709-one-click-reads-an-item-a-double-click-opens-it.md) | Accepted | 2026-12-25 |
| [1747. A new mode and model pick counts for a coordinator that exists](1747-a-new-pick-counts-for-a-coordinator-that-exists.md) | Accepted | 2026-12-25 |
| [1750. The Tour plays the app itself in a sealed frame](1750-the-tour-plays-the-app-in-a-sealed-frame.md) | Accepted | 2026-12-25 |
| [1792. The workspaces get the sidebar's room, and what you open now and then is in a menu](1792-the-workspaces-get-the-sidebar.md) | Accepted | 2026-12-26 |
| [1791. A coordinator gets how its sessions stand with every message](1791-a-coordinator-gets-how-its-sessions-stand.md) | Accepted | 2026-12-26 |
| [1813. A pointer plays each demonstration](1813-a-pointer-plays-each-demonstration.md) | Accepted | 2026-12-26 |
| [1815. A pull request's Overview is laid out as a work item's page](1815-the-overview-is-laid-out-as-a-work-items-page.md) | Accepted | 2026-12-26 |
| [1804. Take back asks what happens to a turn that is running](1804-take-back-asks-about-a-running-turn.md) | Accepted | 2026-12-26 |
| [1814. A finished session is done again by itself, and your word opens one you marked done](1814-a-session-is-done-again-and-your-word-opens-one.md) | Accepted | 2026-12-26 |
| [1817. Landing commits what a session left, and a folder that is gone is made again on your press](1817-landing-commits-and-a-gone-folder-comes-back.md) | Accepted; at a launch superseded by 2679 for a clean folder | 2026-12-26 |
| [1852. Top-level lists have underlined tabs, as a review has](1852-top-level-lists-have-underlined-tabs.md) | Accepted | 2026-12-26 |
| [1873. View code stays in the renderer, behind boundaries a test checks](1873-views-stay-behind-boundaries.md) | Accepted | 2026-12-26 |
| [2507. A scheduled run asks before it opens another app, also one you always allow](2507-a-scheduled-run-asks-before-each-app.md) | Accepted | 2026-12-30 |
| [2434. A scheduled run asks before it sends, and only you can schedule one](2434-a-scheduled-run-asks-before-it-sends.md) | Accepted; amended by 2772, 2790, 2808 and 2872 | 2026-12-29 |
| [1997. Any shortcut that is one key for one thing can be changed, by its id, in keys.json](1997-any-shortcut-can-change.md) | Accepted | 2026-12-26 |
| [1975. Nothing in a drawing with code is copied](1975-nothing-in-a-drawing-is-copied.md) | Accepted | 2026-12-26 |
| [2008. A question asked in a session's Review is a turn in its chat](2008-a-question-in-review-is-a-turn-in-the-sessions-chat.md) | Accepted | 2026-12-26 |
| [2654. Claude answers each comment of your review](2654-claude-answers-each-comment-of-your-review.md) | Accepted | 2026-12-30 |
| [2677. A shared git read begins after you ask](2677-a-shared-git-read-begins-after-you-ask.md) | Accepted | 2026-12-31 |
| [2663. An unchanged file shows for the answers on it](2663-an-unchanged-file-shows-for-its-answers.md) | Accepted | 2026-12-30 |
| [2009. Quitting asks while sessions are busy, and can wait for them](2009-quitting-asks-and-can-wait.md) | Accepted | 2026-12-26 |
| [1979. A drawing with code keeps its pictures in its own process](1979-a-drawing-keeps-its-pictures-in-its-own-process.md) | Accepted | 2026-12-26 |
| [1983. Off stops every drawing with code](1983-off-stops-every-drawing-with-code.md) | Accepted | 2026-12-26 |
| [1984. A drawing with code makes no sound, and says where it tried to go](1984-a-drawing-makes-no-sound-and-stays.md) | Accepted | 2026-12-26 |
| [2015. Who edited a file and who switched the branch is read from the transcripts](2015-whose-work-is-read-from-the-transcripts.md) | Accepted | 2026-12-26 |
| [2030. Zen mode shows one change at a time](2030-zen-shows-one-change.md) | Accepted | 2026-12-27 |
| [2054. GitHub is a second source, in a package of its own that signs in with the GitHub CLI](2054-github-is-a-second-source.md) | Accepted | 2026-12-27 |
| [2059. The line names the pull request the conflict came with](2059-the-pull-request-a-conflict-came-with.md) | Accepted | 2026-12-27 |
| [2057. Azure DevOps and GitHub share one list, and the repository is what tells rows apart](2057-both-places-share-one-list.md) | Accepted | 2026-12-27 |
| [2110. An issue on GitHub goes through Work's own code, known by its repository](2110-an-issue-goes-through-works-own-code.md) | Accepted | 2026-12-27 |
| [2839. Claude looks at failed CI runs and at Dependabot's updates once a day](2839-claude-looks-after-ci-and-updates-daily.md) | Accepted | 2026-12-31 |
| [2074. A session's Review has the zen mode of pull requests](2074-zen-in-a-sessions-review.md) | Accepted | 2026-12-27 |
| [2653. A review skill runs in your own folder](2653-a-review-skill-runs-in-your-own-folder.md) | Accepted | 2026-12-30 |
| [2709. A review's findings stay with the session that made the changes](2709-a-reviews-findings-stay-with-the-session.md) | Accepted | 2026-12-31 |
| [2680. The review skill you used last stands first](2680-the-review-skill-you-used-last-stands-first.md) | Accepted | 2026-12-31 |
| [2099. Your drafts can go to a pull request that no longer asks you](2099-drafts-can-go-to-a-pull-request-that-left.md) | Accepted | 2026-12-27 |
| [2101. You say where a branch lands, and the forecast goes by it](2101-you-say-where-a-branch-lands.md) | Accepted | 2026-12-27 |
| [2105. A Would conflict line opens Review on what changed since the two parted](2105-review-since-they-parted.md) | Accepted | 2026-12-27 |
| [2100. The user signs in to an MCP server through a method the SDK doesn't type](2100-mcp-sign-in-is-untyped.md) | Accepted | 2026-12-27 |
| [2103. Design directions are drawn only in Mocha](2103-directions-are-drawn-in-mocha.md) | Accepted | 2026-12-27 |
| [2112. A drag in the list of workspaces only changes its order](2112-a-drag-in-the-list-only-orders-it.md) | Accepted | 2026-12-27 |
| [2129. The window tells its parts what it holds by a property, not by a `:has()` rule](2129-no-has-rules-on-the-window.md) | Accepted | 2026-12-27 |
| [2139. Your own pull request opens without a session](2139-your-own-pull-request-opens-without-a-session.md) | Accepted | 2026-12-28 |
| [2141. A review counts how its far-off lines wrap, and lays none of them out](2141-a-review-counts-how-far-off-lines-wrap.md) | Accepted; its lines-only part superseded by [2701](2701-a-review-opens-with-the-files-in-sight.md) | 2026-12-27 |
| [2701. A review opens with the files in sight, and leaves the others out whole](2701-a-review-opens-with-the-files-in-sight.md) | Accepted | 2026-12-30 |
| [2603. A review skill hands its findings in](2603-a-review-skill-hands-its-findings-in.md) | Accepted | 2026-12-30 |
| [2743. One card for a problem that the first read and a skill both found](2743-one-card-for-a-problem-found-twice.md) | Accepted | 2026-12-31 |
| [2772. A scheduled time waits for the usage limit, and is skipped while the run before it isn't over](2772-a-scheduled-time-waits-for-the-limit-or-is-skipped.md) | Accepted | 2026-12-31 |
| [2791. Every pane in a view can be resized, also Settings' sections](2791-every-pane-in-a-view-is-resizable.md) | Accepted | 2026-12-31 |
| [2790. A schedule's runs are named after it, and only the latest stays in the list](2790-a-schedules-runs-are-named-after-it.md) | Accepted | 2026-12-31 |
| [2808. Schedule asks for trust first](2808-schedule-asks-for-trust-first.md) | Accepted | 2026-12-31 |
| [2872. Run now is a one-time schedule's run, and times are in 24 hours](2872-run-now-is-a-one-time-schedules-run-and-times-are-in-24-hours.md) | Accepted | 2026-12-31 |
| [2176. The renderer's total JS only reports](2176-total-js-only-reports.md) | Accepted | 2026-12-28 |
| [2160. Claude keeps the checklist and its choices with tools of MoonVane's own](2160-claude-keeps-the-checklist-with-moonvanes-tools.md) | Accepted | 2026-12-28 |
| [2165. A drawn file far from the view is left out of the browser's work](2165-far-files-are-left-out.md) | Accepted | 2026-12-28 |
| [2178. Trust in your own pull requests is remembered by repository](2178-trust-in-your-own-pull-requests-is-remembered-by-repository.md) | Accepted | 2026-12-28 |
| [2242. A push after the approval is yours to see first](2242-a-push-after-the-approval-is-yours-to-see.md) | Accepted; what counts as seen amended by 2352 | 2026-12-28 |
| [2352. A push after the approval counts as seen wherever you read it](2352-reading-a-late-push-anywhere-counts.md) | Accepted | 2026-12-29 |
| [2218. One pick narrows every list to a repository or project](2218-one-place-for-the-whole-window.md) | Accepted | 2026-12-28 |
| [2491. Needs you is a list with the open entry beside it](2491-needs-you-is-a-list-with-the-open-entry-beside-it.md) | Accepted | 2026-12-29 |
| [2243. Only the title bar picks the place](2243-only-the-title-bar-picks-the-place.md) | Accepted | 2026-12-28 |
| [2453. What a program wrote doesn't need you](2453-programs-dont-need-you.md) | Accepted | 2026-12-29 |
| [2118. The merge button says how it merges on GitHub](2118-the-merge-button-says-how-it-merges-on-github.md) | Accepted | 2026-12-27 |
| [2205. What came before a compact is read from the transcript](2205-what-came-before-a-compact-is-read-from-the-transcript.md) | Accepted | 2026-12-28 |
| [2232. An open chat shows a compact as a reopened one does](2232-an-open-chat-shows-a-compact-as-a-reopened-one-does.md) | Accepted | 2026-12-28 |
| [2213. Main keeps a coordinator's pictures, and the coordinator names them by number](2213-main-keeps-a-coordinators-pictures.md) | Accepted | 2026-12-28 |
| [2240. Markdown is edited as it looks, and only what you change is written anew](2240-markdown-is-edited-as-it-looks.md) | Accepted | 2026-12-28 |
| [2233. What you write to is named before its number](2233-what-you-write-to-is-named-before-its-number.md) | Accepted | 2026-12-28 |
| [2230. Drafts follow their lines only on screen](2230-drafts-follow-their-lines-only-on-screen.md) | Accepted | 2026-12-28 |
| [2247. A tag says it is the reviewers' turn](2247-a-tag-says-it-is-the-reviewers-turn.md) | Accepted | 2026-12-28 |
| [2258. A background command counts as work, unless it is a server](2258-a-background-command-counts-as-work.md) | Accepted | 2026-12-28 |
| [2245. A card dropped on the sprint's board is sent at once](2245-a-dropped-card-is-sent-at-once.md) | Accepted | 2026-12-28 |
| [2250. The packages have a folder per domain, as `src/main` has](2250-the-packages-have-a-folder-per-domain.md) | Accepted | 2026-12-28 |
| [2260. A coordinator passes on a push or a pull request you ask it for](2260-a-coordinator-passes-on-a-push-you-ask-for.md) | Accepted; the card that stays each time amended by 2301, merging by 2309 | 2026-12-28 |
| [2266. Landing opens a coordinator's pull requests, on GitHub as in Azure DevOps](2266-landing-opens-pull-requests-on-github-too.md) | Accepted | 2026-12-28 |
| [2301. Always stands on every approval card, and covers one kind of call](2301-always-covers-one-kind-of-call.md) | Accepted | 2026-12-28 |
| [2325. Always is kept by repository, encrypted, until you remove it](2325-always-is-kept-by-repository.md) | Accepted | 2026-12-29 |
| [2251. A coordinator's sessions stay in its workspace](2251-a-coordinators-sessions-stay-with-it.md) | Accepted; other sessions beside them amended by 2456 | 2026-12-28 |
| [2285. Design directions are drawn on the running app](2285-directions-are-drawn-on-the-running-app.md) | Accepted | 2026-12-28 |
| [2284. Claude reads a big pull request one chapter at a time](2284-big-pull-requests-are-read-in-chapters.md) | Accepted | 2026-12-28 |
| [2435. Pipelines show how each one went last](2435-pipelines-show-how-each-one-went-last.md) | Accepted | 2026-12-29 |
| [2290. CI runs the unit tests beside the app launch](2290-unit-tests-beside-the-app-launch.md) | Superseded by [2312](2312-one-job-for-the-app-and-its-tests.md) | 2026-12-28 |
| [2312. The app launch and the unit tests share a CI job again](2312-one-job-for-the-app-and-its-tests.md) | Superseded by [2626](2626-ci-jobs-of-about-the-same-length.md) | 2026-12-28 |
| [2336. A new profile opens on a guided start](2336-a-new-profile-opens-on-a-guided-start.md) | Accepted | 2026-12-29 |
| [2308. Tokens that restarts counted again are put right, dollars aren't](2308-what-restarts-counted-twice.md) | Accepted | 2026-12-28 |
| [2324. Claude Code says which models are older](2324-claude-code-says-which-models-are-older.md) | Accepted | 2026-12-29 |
| [2309. A coordinator has a session do what it can't, merging included](2309-a-coordinator-has-a-session-do-what-it-cant.md) | Accepted | 2026-12-28 |
| [2335. What you type after a push stays, though MoonVane sees the push later](2335-words-after-a-push-stay.md) | Accepted | 2026-12-29 |
| [2353. Your pick stays beside what Claude Code runs](2353-your-pick-stays-beside-what-runs.md) | Accepted | 2026-12-29 |
| [2384. The running app shows in a sealed view with a proxy of its own](2384-the-running-app-shows-in-a-sealed-view.md) | Accepted | 2026-12-29 |
| [2457. A rewind asks which files go back, from MoonVane's own snapshots](2457-a-rewind-asks-which-files-go-back.md) | Accepted | 2026-12-29 |
| [2392. A turn is removed by cutting a copy of the transcript](2392-a-turn-is-cut-from-a-copy.md) | Accepted | 2026-12-29 |
| [2391. Claude looks at the running app without asking, and uses it as any tool](2391-claude-uses-the-running-app.md) | Accepted | 2026-12-29 |
| [2390. A session opens at the end of its conversation](2390-a-session-opens-at-its-end.md) | Accepted | 2026-12-29 |
| [2405. You allow each app Claude uses, and one key stops it](2405-you-allow-each-app-claude-uses.md) | Accepted | 2026-12-29 |
| [2412. Another folder gives a session its files, not its settings](2412-another-folder-gives-its-files-not-its-settings.md) | Accepted | 2026-12-29 |
| [2451. A helper of our own sees and uses apps on the Mac](2451-a-helper-of-our-own-uses-the-mac.md) | Accepted | 2026-12-29 |
| [2485. Claude opens, sees and uses an app you allowed](2485-claude-uses-an-app-you-allowed.md) | Accepted | 2026-12-29 |
| [2410. Terminals run in a process of their own, and are yours alone](2410-terminals-run-in-a-process-of-their-own.md) | Accepted | 2026-12-29 |
| [2591. An answer from Needs you goes at your next press](2591-an-answer-goes-at-your-next-press.md) | Accepted | 2026-12-30 |
| [2427. The terminal is xterm.js under the conversation, and most keys are its program's](2427-the-terminal-is-xterm-js-under-the-conversation.md) | Accepted | 2026-12-29 |
| [2342. A turn's steps open in a dialog, which reads a long output when it is asked for](2342-a-turns-steps-open-in-a-dialog.md) | Accepted | 2026-12-29 |
| [2340. Every interface change checks for a right-click option](2340-check-for-a-right-click-option.md) | Accepted | 2026-12-29 |
| [2851. MoonVane is released by hand and every Wednesday](2851-releases-by-hand-and-every-wednesday.md) | Accepted | 2026-12-31 |
| [2403. MoonVane asks GitHub for newer builds, and downloads none](2403-moonvane-asks-github-for-newer-builds.md) | Accepted; superseded in part by [2850](2850-the-newer-build-notice-follows-releases.md) | 2026-12-29 |
| [2850. The Newer build notice follows releases, and the AppImage brings its own FUSE](2850-the-newer-build-notice-follows-releases.md) | Accepted | 2026-12-31 |
| [2420. A session keeps the trust you gave in it over a restart](2420-a-session-keeps-its-trust.md) | Accepted | 2026-12-29 |
| [2409. The menu bar icon is an orange tile while something waits](2409-an-orange-tile-while-something-waits.md) | Accepted | 2026-12-29 |
| [2408. A session can use Claude Code's own login, when you choose it](2408-a-session-can-use-claude-codes-own-login.md) | Accepted | 2026-12-29 |
| [2428. You untick on Landing what stays out of a push](2428-you-untick-what-stays-out-of-landing.md) | Accepted | 2026-12-29 |
| [2478. Settings is one page, and what asks outside the window waits until you come near it](2478-settings-loads-as-you-come-near.md) | Accepted | 2026-12-29 |
| [2471. Performance shows a lane for each session and part](2471-performance-shows-a-lane-for-each.md) | Accepted | 2026-12-29 |
| [2452. MoonVane keeps what it and its sessions use, on this computer](2452-moonvane-keeps-what-it-uses.md) | Accepted | 2026-12-29 |
| [2431. MoonVane writes its own desktop entry on Linux](2431-moonvane-writes-its-own-desktop-entry.md) | Accepted | 2026-12-29 |
| [2450. Remember in a worktree holds for its whole repository](2450-a-worktrees-remember-holds-for-its-repository.md) | Accepted | 2026-12-29 |
| [2430. Claude Code adds its own servers and plugins; MoonVane asks it to](2430-claude-code-adds-its-servers-and-plugins.md) | Accepted | 2026-12-29 |
| [2470. Workspaces can stand under their repository, and under a branch they share](2470-workspaces-under-their-repository.md) | Accepted | 2026-12-29 |
| [2508. The app draws its own scrollbars](2508-the-app-draws-its-own-scrollbars.md) | Accepted | 2026-12-30 |
| [2456. A coordinator's workspace is for its own sessions](2456-a-coordinators-workspace-is-for-its-own-sessions.md) | Accepted; amended by 2806 | 2026-12-29 |
| [2501. Trust covers what a skill, an agent or a command can run](2501-trust-covers-what-a-skill-can-run.md) | Accepted | 2026-12-30 |
| [2538. Trust covers the skills in subfolders that can run something](2538-trust-covers-skills-in-subfolders.md) | Accepted | 2026-12-30 |
| [2590. What goes on from a coordinator's session is the coordinator's too](2590-what-goes-on-from-a-coordinators-session-is-its-too.md) | Accepted | 2026-12-30 |
| [2806. A session stands under the one it was started from](2806-a-session-stands-under-the-one-it-was-started-from.md) | Accepted | 2026-12-31 |
| [2811. Groups you make stand over the projects](2811-your-groups-stand-over-the-projects.md) | Accepted | 2026-12-31 |
| [2599. Trust looks through a folder outside git too](2599-trust-looks-through-a-folder-outside-git.md) | Accepted | 2026-12-30 |
| [2500. The workspaces fold for the title bar's place, and are never left out without a sign](2500-the-workspaces-fold-for-the-place.md) | Accepted | 2026-12-30 |
| [2563. A session gives its question with its report, and MoonVane asks it over the message box](2563-a-session-gives-its-question-with-its-report.md) | Accepted; for one the work is stuck on by 2624 | 2026-12-30 |
| [2624. A question that holds up the work counts and alerts](2624-a-question-that-holds-up-the-work-counts-and-alerts.md) | Accepted | 2026-12-30 |
| [2561. Claude's first read goes by the target branch's rules](2561-the-first-read-goes-by-the-target-branchs-rules.md) | Accepted | 2026-12-30 |
| [2539. MoonVane uses apps on Linux through the accessibility service, with code of its own](2539-linux-apps-through-the-accessibility-service.md) | Accepted | 2026-12-30 |
| [2600. Claude's texts far from the view are left out of the chat's layout](2600-far-answers-are-left-out.md) | Accepted | 2026-12-30 |
| [2724. A chat shows with only the texts at its end laid out](2724-a-chat-lays-out-its-end-first.md) | Accepted | 2026-12-31 |
| [2559. On Wayland MoonVane asks the desktop's portal for the stop key itself](2559-linux-stop-key-through-the-portal.md) | Accepted | 2026-12-30 |
| [2901. On Linux the stop key asks the desktop by a name of its own](2901-the-stop-key-asks-by-a-name-of-its-own.md) | Accepted | 2026-12-31 |
| [2620. On Linux a shared window shows only when it is surely the one Claude uses](2620-a-shared-window-shows-when-it-is-surely-the-apps.md) | Accepted | 2026-12-30 |
| [2623. A GraphQL query that only asks has no card](2623-a-query-that-only-asks-has-no-card.md) | Accepted | 2026-12-30 |
| [2639. Always can cover every command that starts the same way](2639-always-can-cover-a-pattern.md) | Accepted; a path in another worktree amended by 2719 | 2026-12-30 |
| [2719. What a review skill allows itself holds for its whole review](2719-a-review-skills-own-rules-hold.md) | Accepted | 2026-12-31 |
| [2619. `main` is checked in the merge queue, not again after the merge](2619-main-is-checked-in-the-merge-queue.md) | Accepted | 2026-12-30 |
| [2626. CI's jobs take about the same time, and the unit tests run in two](2626-ci-jobs-of-about-the-same-length.md) | Accepted | 2026-12-30 |
| [2658. A launch ends what a crash left running](2658-a-launch-ends-what-a-crash-left.md) | Accepted | 2026-12-30 |
| [2711. Claude Code starts as you write](2711-claude-code-starts-as-you-write.md) | Accepted | 2026-12-31 |
| [2788. An empty box keeps Claude Code for a minute](2788-an-empty-box-keeps-claude-code-a-minute.md) | Accepted | 2026-12-31 |
| [2706. The session host is a process of its own](2706-the-session-host-is-a-process-of-its-own.md) | Accepted | 2026-12-31 |
| [2703. Back and forward follow what the window shows](2703-back-and-forward.md) | Accepted | 2026-12-31 |
| [2715. A review and its skill's session stand under their pull request's branch](2715-reviews-stand-with-their-pull-request.md) | Accepted | 2026-12-31 |
| [2679. A launch makes a session's folder again by itself when nothing in it was lost](2679-a-launch-makes-a-clean-folder-again.md) | Accepted | 2026-12-31 |
| [2678. The visual tests keep their pages open for each other](2678-visual-tests-keep-their-pages.md) | Accepted | 2026-12-30 |
| [2718. Sessions go on while you restart into a new build](2718-sessions-go-on-in-a-new-build.md) | Accepted | 2026-12-31 |
| [2786. Sessions go on after a crash or a force quit](2786-sessions-go-on-after-a-crash.md) | Accepted | 2026-12-31 |
| [2707. More and shorter CI jobs: six visual, three unit, and *MoonVane* does two things at once](2707-more-and-shorter-ci-jobs.md) | Accepted | 2026-12-31 |
| [2747. Trust looks behind links out of a repository](2747-trust-looks-behind-links-out-of-a-repository.md) | Accepted | 2026-12-31 |
| [2801. No change to a template writes over a file](2801-no-change-to-a-template-writes-over-a-file.md) | Accepted | 2026-12-31 |
| [2816. A template's last use is kept in the profile, and gives it the prompt's room](2816-a-templates-last-use-is-kept-in-the-profile.md) | Accepted | 2026-12-31 |
| [2874. A template is used with a message, which carries its source where that fits](2874-a-template-is-used-with-a-message.md) | Accepted | 2026-12-31 |
| [2795. The window lists a project's kit only where trust is remembered](2795-the-window-lists-a-kit-only-where-trust-is-remembered.md) | Accepted | 2026-12-31 |
| [2793. Your own templates are in the profile, and Claude gets one from MoonVane](2793-your-own-templates-are-in-the-profile.md) | Accepted | 2026-12-31 |
| [2784. A template says its name and its use in comment lines](2784-a-template-says-its-name-in-comment-lines.md) | Accepted | 2026-12-31 |
| [2761. The visual tests run in seven CI jobs](2761-seven-visual-jobs.md) | Accepted | 2026-12-31 |
| [2785. A slash starts Claude Code to list its commands](2785-a-slash-starts-claude-code-to-list-commands.md) | Accepted | 2026-12-31 |
| [2767. The merge queue doesn't test the same files twice](2767-the-queue-reuses-a-run-with-the-same-files.md) | Accepted | 2026-12-31 |
| [2792. A folder's status is read by a copy of its index](2792-status-reads-by-a-copy-of-the-index.md) | Accepted | 2026-12-31 |
| [2787. Every CI job takes about three minutes](2787-ci-jobs-of-three-minutes.md) | Accepted | 2026-12-31 |
| [2794. The memory budgets count what a process holds alone](2794-memory-counts-what-a-process-holds-alone.md) | Accepted | 2026-12-31 |
| [2813. A tour starts before you pick it](2813-tours-start-before-you-pick-them.md) | Accepted | 2026-12-31 |
| [2814. Every interface change checks for a Tab key](2814-check-for-a-tab-key.md) | Accepted | 2026-12-31 |
| [2824. ⌘H shows History, and the Mac's Hide gives its key up](2824-history-has-the-macs-hide-key.md) | Accepted | 2026-12-31 |
| [2836. Twelve visual jobs, and the unit tests dealt by time](2836-twelve-visual-jobs-and-unit-tests-by-time.md) | Accepted | 2026-12-31 |
| [2837. A docs site, built from the same Markdown](2837-a-docs-site-from-the-same-markdown.md) | Accepted | 2026-12-31 |
| [2876. Help shows when you ask, from the guide's own text](2876-help-when-you-ask.md) | Accepted | 2026-12-31 |
| [2846. Main reads an image Claude names, and hands it to the chat](2846-main-reads-an-image-claude-names.md) | Accepted | 2026-12-31 |
| [2869. Sessions on your own server run in the session host, reached over SSH](2869-sessions-on-your-own-server.md) | Accepted | 2026-12-31 |
| [2880. A template draft is a file in the profile, and has a name of its own](2880-a-template-draft-is-a-file-in-the-profile.md) | Accepted | 2026-12-31 |
| [2890. A session that makes a template draws its draft, and main keeps it](2890-a-session-that-makes-a-template-draws-its-draft.md) | Accepted | 2026-12-31 |
| [2881. `npm run check` runs its parts side by side](2881-the-check-runs-its-parts-side-by-side.md) | Accepted | 2026-12-31 |
| [2877. CI keeps the installed packages](2877-ci-keeps-the-installed-packages.md) | Accepted | 2026-12-31 |
| [2871. A server's sessions go on with nobody there, behind a socket they can't open](2871-a-servers-sessions-go-on-with-nobody-there.md) | Accepted | 2026-12-31 |
| [2883. A server's command has a socket of its own, and a pause stops Claude at once](2883-a-servers-command-has-a-socket-of-its-own.md) | Accepted | 2026-12-31 |
| [2886. A server gets one file with its own Node](2886-a-server-gets-one-file-with-its-own-node.md) | Accepted | 2026-12-31 |
| [2889. The setup makes a user of its own, and a Node that its sessions can't look into](2889-the-setup-makes-a-user-and-a-node-nobody-can-look-into.md) | Accepted | 2026-12-31 |
| [2893. The server's view is plain Node, and answers approvals](2893-the-servers-view-is-plain-node.md) | Accepted | 2026-12-31 |
| [2899. The iPhone app keeps every computer's page loaded](2899-the-iphone-app-keeps-every-computers-page-loaded.md) | Accepted | 2026-12-31 |
| [2856. The iPhone app shows the phone page in a web view](2856-the-iphone-app-shows-the-phone-page.md) | Accepted | 2026-12-31 |
| [2905. A server's sessions are a list of their own, beside those here](2905-a-servers-sessions-are-a-list-of-their-own.md) | Accepted | 2026-12-31 |
| [2907. A pick can be a mix, and then goes round again](2907-a-pick-can-be-a-mix.md) | Accepted | 2026-12-31 |
| [2910. The tests call git directly, past Claude Code's wrapper](2910-the-tests-call-git-directly.md) | Accepted | 2027-01-01 |

## Adding a record

Open the draft pull request first and give the record its number, in four digits. Copy the shape of the latest record
(Status, Date, then Context, Decision and Consequences), add a row here, and link the record from the pages it changes.
A pull request adds one record at most: a second decision goes in its own. A
[combined pull request](1572-big-features-land-in-a-few-prs.md) keeps the records of those it combines, under the numbers
they have. `npm run lint:docs` fails if a record
is missing from this table, if two records share a number, or if a record is listed twice. Why the number isn't the
next free one is in [1529](1529-records-take-the-pull-requests-number.md).
