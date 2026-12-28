# DevOps: the mockups, the rules and the lanes

What a session needs to go on with the DevOps view. The state of the work, with open pull requests and what comes
next, is in [issue 1119](https://github.com/snuffish-labs/moonvane/issues/1119). The steps are DO1 to DO21, issues 1120
to 1140 in the same order.

- [`plan.md`](plan.md) is the build plan: data, requests, syncing, sending, steps and risks.
- [`mockups.html`](mockups.html) is every board, clickable. Snuffish approved them on 2026-12-22. They win on how the
  view looks.

## Open a board

Open `mockups.html` in a browser. Pick the board, theme and width in the top bar, or put the board's name last in the
address: `mockups.html#threads`. The step's issue names its boards.

For a picture of a board, open the page in Playwright. It has `window.mock`: `mock.boards` lists the names,
`mock.set({ w: 1440, theme: "latte", fit: 0 })` picks the width and theme, and `mock.show("threads")` shows a board. Then
screenshot `#app`. Widths are 900, 1440 and 3440, with a window 1000, 900 and 1440 high.

The styles come from `src/ui/tokens.css` as it was on 2026-12-22. The example data is made up.

## Rules from Snuffish

- "Claude never creates, changes or comments on anything in Azure DevOps without my approval. Show me exactly what will
  be sent first." While building, send only requests that read. [Decision 0059](../../decisions/0059-devops-sends-only-from-a-sheet.md)
  says how the app keeps to it.
- Ask Snuffish again, and get a test item from them, before the first real reply (DO11) and the first real move (DO12).
- Only what needs the person reaches Needs you: mentions, failed builds on their own branches and review requests.
- "Use made-up example data in mockups, never real client data." The repository is public, so this holds for tests,
  pictures, issues and pull requests too. Never name the organization, its teams, people or projects. From a real read,
  print counts only.
- Tasks move only after asking, or never. The sprint estimate is left out.
- Each step is useful by itself, and its pull request shows the board beside the build in Mocha and Latte.

## Lanes

The steps can be built side by side in four lanes. Each owns its files, so two lanes never edit the same ones.

| Lane | Steps, in order | Owns |
| --- | --- | --- |
| Base | DO8, DO15, DO16, DO19, DO21, DO14 | `src/renderer/devops/{DevOpsView,MyWork}.tsx`, `src/renderer/devops/threads/`, `packages/azure-devops/src/{work/work,account/rights,waits/discussions}.ts` |
| Sprint | DO3, DO6, DO7, DO20 | `packages/azure-devops/src/work/sprint*.ts`, `src/renderer/devops/sprint/` |
| Item and sending | DO4, DO11, DO12, DO13 | `packages/azure-devops/src/work/{item,rich-text,write}*.ts`, `src/renderer/devops/item/` |
| Around it | DO5, DO9, DO10, DO17, DO18 | `packages/azure-devops/src/{work/work-copy,work/search,waits/builds}*.ts`, `src/renderer/devops/search/`, starting a session from an item |

- In shared files (`protocol.ts`, `ipc.ts`, `preload.cts`, `main.ts` and the docs) a lane adds its lines beside the
  others and never reorders them.
- `src/renderer/list/` holds the rows and groups that the Pull requests view uses too.
- `AzureDevOps` gets one thin method per read, and the work lives in the lane's own module.
- A read on a timer is a new kind of request in the sync. A read when something opens goes straight from main.
- What a state means comes from its category in that project, never from its name.
- The step that builds a tab adds it to `DevOpsView`.

## What the interface really does

Tried on 2026-12-22 with read-only requests.

- `@RecentMentions` and `@Me` work in a query over REST, though Microsoft documents them for the portal only.
  `@RecentMentions` covers 30 days. `@RecentDiscussions` answers 400, and `[System.CommentCount] > 0` works.
- Comments use version `7.1-preview.4`. A mention in HTML has `data-vss-mention="version:2.0,GUID"`, and in Markdown it
  is `@<GUID>`. Your own id differs between organizations, so read it from `connectionData`.
- A batch of work items refuses fields and links in one request.
- In a Claude Code cloud container, `dev.azure.com` works and `app.vssps.visualstudio.com` and `vssps.dev.azure.com` were
  blocked. Node needs `NODE_USE_ENV_PROXY=1` there.
