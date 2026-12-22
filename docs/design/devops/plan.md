# DevOps: the build plan

The plan Snuffish approved on 2026-12-22, kept here so any session can build from it. Progress is in
[issue 1119](https://github.com/snuffish-labs/moonvane/issues/1119); step *n* below is `DO`*n* there. The rules and the
state of the work are in [the handoff](README.md).

The plan builds the [approved mockups](mockups.html) in 22 steps. Steps 1 to 10 only read. From step 11 MoonVane can send, and only what you approved on a sheet that shows it in full.

## What I found that changes the plan

This comes from Microsoft’s documentation and read-only requests to a real organization.

- **The token MoonVane asks for stops working on 27 January 2027.** Settings asks for a token for *All accessible organizations*, and Microsoft [retires those](https://devblogs.microsoft.com/devops/retirement-of-global-personal-access-tokens-in-azure-devops) that day. Pull requests stop too if you use one, so step 1 fixes the sign-in for both.
- **A team may not fill in hours.** The estimate “done by Tuesday” can’t be made then, so the board without hours
  (`sprint-no-hours`) is the normal one.
- **Teams work differently.** States have different names, and bugs can count as tasks, as requirements or not at all.
  State names and columns are therefore always read, never assumed.
- **A sprint is small enough to read whole.** One request for 200 items took under a second.

## Data

Azure DevOps owns everything. MoonVane keeps a copy for speed and offline use, plus a few things of its own.

| What | Holds | Named by |
| --- | --- | --- |
| Work item | Type, title, state and its category, assignee, sprint, area, parent, revision, hours when there are any, comment count, links to pull requests and commits | Organization and number |
| Item details | Description, acceptance criteria, attachments, comments. Read when you open the item. | The item |
| Thread | A comment that mentions you, what came after it, and whether you answered | The item and the comment |
| Sprint | Name, dates, days off, its items and how they nest | Team and iteration |
| Process | Each type’s states with their category and colour, allowed moves, fields, and the team’s own columns | Project and type |
| Build | The latest run of your branches: result, failed step, link to its log | Repository and branch |
| Kept only in MoonVane | Your team, the folder for each team, which session works on which item, Claude’s drafts, what you set aside, and changes waiting to be sent | The item |

Grouping uses the state’s *category* (Proposed, In progress, Resolved, Completed), which every process has. The screen shows your team’s own name for the state.

Descriptions and comments come as HTML or Markdown. The window builds them from a fixed list of allowed elements and never inserts their HTML. Pictures are fetched by the main process, so the token stays there.

## Requests to Azure DevOps

All are version 7.1; comments exist only as a preview of it. “Tried” means it answered on 2026-12-22.

| For | Request | Tried |
| --- | --- | --- |
| My work | [WIQL query](https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/wiql/query-by-wiql?view=azure-devops-rest-7.1) for items assigned to me. It gives only numbers. | Yes |
| Fields of many items | [Work items batch](https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/work-items/get-work-items-batch?view=azure-devops-rest-7.1), 200 at a time. Links need a second request, since it refuses fields and links together. | Yes |
| Sprint | Team iterations, [iteration work items](https://learn.microsoft.com/en-us/rest/api/azure/devops/work/iterations/get-iteration-work-items?view=azure-devops-rest-7.1), [capacities](https://learn.microsoft.com/en-us/rest/api/azure/devops/work/capacities/get-capacities-with-identity-ref-and-totals?view=azure-devops-rest-7.1), days off | Yes |
| Board columns | [Taskboard columns](https://learn.microsoft.com/en-us/rest/api/azure/devops/work/taskboard-columns/get?view=azure-devops-rest-7.1), or the type’s states when the team has none of its own | Yes |
| States and moves | [Work item types](https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/work-item-types/get?view=azure-devops-rest-7.1). About half a megabyte a project, so once a day. | Yes |
| Threads | WIQL with `@RecentMentions`, then the comments of those items | Yes |
| History | Work item updates, only when you ask for it | Yes |
| All items | WIQL on title words, 200 at a time. A query stops at [20,000 results](https://learn.microsoft.com/en-us/azure/devops/organizations/settings/work/object-limits?view=azure-devops). | Yes |
| Builds | Builds by branch, the timeline to find the failed step, then that step’s log | Yes, except the log |
| Move, edit, link | [Update work item](https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/work-items/update?view=azure-devops-rest-7.1) | No, it writes |
| Reply | [Add comment](https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/comments/add-work-item-comment?view=azure-devops-rest-7.1), as Markdown | No, it writes |

### Rights the token needs

| Part | Right | New for DevOps? |
| --- | --- | --- |
| My work, sprints, items, threads | Work Items (Read) | No, asked for today |
| Teams | Project and Team (Read) | Yes |
| Builds and logs | Build (Read) | No |
| Reply, move, edit, link | Work Items (Read & write) | Yes, from step 11 |
| Pull requests | Code (Read & write) | No |
| Names and pictures | Identity (Read) | No |

## Syncing and caching

- **Same package, process and sign-in as Pull requests.** The sync process gets a second kind of request. It reads your items, the sprint and your mentions every five minutes, when you come back to the window, and after you send something. The two syncs run separately, so a slow sprint never holds up pull requests.
- **An item you open is shown from the copy at once and read again.** An item you act on is always read again first.
- **The load is small.** The requests for a large sprint cost about 0.15 of the [200 units](https://learn.microsoft.com/en-us/azure/devops/integrate/concepts/rate-limits?view=azure-devops) allowed in five minutes. When Azure DevOps asks for a pause, the sync waits as long as it says.
- **The copy is one file in the profile,** readable only by you and deleted at sign-out. It holds your items, the current sprint and the last 50 items you opened. It isn’t encrypted, like the pull request clones beside it.
- **Offline** shows the copy with the time it was read. Without a copy, the view says there is nothing to show yet.
- **Each part fails alone.** A missing right, a team you can’t see or an expired sign-in turns off that part and says why.

## Sending and conflicting edits

All sending goes through one module and one sheet. The sheet lists every change; you send them or you don’t. Claude has no tool that reaches Azure DevOps, so it can only put a draft on the sheet.

1. MoonVane reads the item again, and builds the sheet from what it says now.
2. You approve. The change carries the revision you saw, and Azure DevOps is told to refuse it if the item has moved on:

```json
[
  { "op": "test", "path": "/rev", "value": 23 },
  { "op": "add", "path": "/fields/System.State", "value": "Active" }
]
```

When it refuses, MoonVane reads the item again and compares only the fields you were changing.

| What happened meanwhile | What MoonVane does |
| --- | --- |
| Someone changed another field | Sends your change once more, with the new revision |
| Someone changed the same field | Shows both: keep theirs, edit both, or save yours over (`item-conflict`) |
| The state changed | Asks again, always |
| A rule wants another field, such as a reason | Shows Azure DevOps’ own message and that field (`item-refused`) |
| No answer came | Reads the item to see whether it arrived, and never resends blindly. A repeated comment would notify people twice. |
| You were offline | The change waits. Back online, it goes out if the item is unchanged, and otherwise asks. |

An HTML description with something the editor can’t keep, such as a table, isn’t edited in MoonVane. The button opens it in Azure DevOps instead.

## Steps

Each step is one pull request and is useful by itself. It names its boards, ships mockup and build side by side in Mocha and Latte, and has tests against a fake Azure DevOps server. A step that grows past about 400 lines is split.

### Read only

| Step | What you get | Boards | After |
| --- | --- | --- | --- |
| 1 | **Sign-in that survives 27 January:** a token for one named organization, and the list of rights | `connect-first`, `connect` | |
| 2 | **My work:** your items by what they need, each opening in Azure DevOps | `my-work`, `my-empty`, `loading`, `error-first`, `no-access`, `parts` | 1 |
| 3 | **The sprint as a list,** with the team picker | `connect-team`, `sprint-no-hours`, `sprint-mine`, `sprint-empty`, `sprint-none` | 2 |
| 4 | **The item page:** text, criteria, tasks, discussion, links | `item`, `item-bug`, `item-task`, `item-thin` | 2 |
| 5 | **Offline and trouble:** the saved copy | `offline`, `error`, `expired`, `connect-expired` | 2 |
| 6 | **Other sprints, grouping and filters** | `sprint-previous`, `sprint-next`, `sprint-picker`, `sprint-view-menu` | 3 |
| 7 | **The sprint as a board,** with your team’s own columns | `sprint-board`, `sprint-board-scrum`, `sprint-board-custom` | 3 |
| 8 | **Threads,** and mentions in Needs you | `threads`, `threads-empty`, `needs-you` | 4 |
| 9 | **All items, and ⌘K by number** | `all-items`, `all-items-found`, `all-items-no-match`, `palette` | 4 |
| 10 | **Start with Claude** from any item. The session shows on the item and in the lists. | `start`, `start-no-folder` | 4 |

### Sending, always after your approval

| Step | What you get | Boards | After |
| --- | --- | --- | --- |
| 11 | **Reply** in a thread. The first step that sends. | `item-send`, `threads-edit`, `threads-sent`, `read-only`, `connect-missing` | 8 |
| 12 | **Move an item,** from its page and on the board | `item-move`, `item-refused`, `sprint-board-move` | 7, 11 |
| 13 | **Edit the text,** and see the history | `item-edit`, `item-conflict`, `item-history` | 12 |
| 14 | **Changes that wait while offline** | `offline-outbox` | 5, 12 |

### With Claude

| Step | What you get | Boards | After |
| --- | --- | --- | --- |
| 15 | **Claude drafts replies** and sums up long threads | `threads`, `threads-long` | 11 |
| 16 | **A pull request opens or is merged:** link it and move the task, on one sheet | `follow-opened`, `follow-merged` | 10, 12 |
| 17 | **A build fails:** Claude finds the cause and offers a session | `my-build-failed`, `follow-fix`, `needs-you-build` | 10 |
| 18 | **Criteria** held against the pull request and its tests, when you ask | `item`, `item-unchecked` | 10 |
| 19 | **Break a story into tasks** | `item-split` | 12 |
| 20 | **Stand-up summary** | `stand-up` | 10 |
| 21 | **Tasks nobody touched** | `my-untouched` | 12 |
| 22 | **When the sprint will be done,** for teams that fill in hours | `sprint` | 3 |

### What runs side by side

Steps 1 and 2 come first, alone. After them, three lanes that own different files:

| Lane | Steps in order |
| --- | --- |
| Sprint | 3, 6, 7, then 17, 20, 22 |
| Item and sending | 4, 8, 11, 12, 13, then 16, 19, 21 |
| Around it | 5, 9, 10, then 14, 15, 18 |

A step waits when the one it builds on, in another lane, isn’t merged. The list rows, groups and View menu are shared with the new Pull requests view. Whichever is built first makes them, and the other uses them.

If you stop after step 10, you have a complete read-only DevOps view that starts sessions. After step 12, a normal day needs no browser.

### Small differences from the boards

- Settings shows “Signed in until 17 April”. I found no way for a token to tell when it runs out, so the date goes.
- The rights list shows “Has it” for every right. Reading can be tested, but writing only by writing. That row says “Checked the first time you send”.

## Risks

| Risk | What the plan does |
| --- | --- |
| Microsoft documents `@RecentMentions` as [working only in the web portal](https://learn.microsoft.com/en-us/azure/devops/boards/queries/query-operators-variables?view=azure-devops). It works today and could stop. | Threads says so if it does. Mentions on your own items are still found by reading their comments. |
| The comments interface is a preview and can change | One module uses it, and its answers are checked where they arrive |
| How Azure DevOps answers an outdated revision isn’t documented | MoonVane reads the item again after any refusal, instead of trusting the code. Tried for real in step 12. |
| Text written by others could try to steer Claude | A session gets it marked as quoted text, and nothing can be sent without your sheet |
| Client text is stored on your computers and sent to Claude | The copy is deleted at sign-out, and one setting stops Claude from reading it |
| 22 steps is a lot | Each is useful alone, and you can stop or reorder after any of them |

## What Snuffish answered

1. The organization is the one you sign in to. You pick the team in the app, and can switch at any time.
2. One token covers one organization. Use the Azure CLI sign-in for more.
3. Tasks move only after asking (*Ask me*), or not at all (*Never*). Nothing is automatic.
4. Claude may read discussions and build logs. A setting turns it off.
5. Step 22, the sprint estimate, is left out until a team fills in hours.
6. Ask again, and get a test item from Snuffish, before the first real reply (step 11) and the first real move (step 12).
