# See your work in Azure DevOps

See the work items assigned to you, what is under way and what comes next, without leaving MoonVane. MoonVane only
reads them: nothing in Azure DevOps changes.

## Sign in

Sign in once in Settings › Accounts (⌘,), as the first section of
[review a teammate's pull request](review-a-teammates-pr.md) says. The token needs the right Work Items (Read).

## Open your work

Press ⇧⌘D, or **DevOps** in the sidebar, which counts your open items. They come in groups:

- **In progress.** You or someone else started it.
- **Next.** Nobody has started it.
- **Waiting for others.** Your part is done, and it waits to be tested or closed.
- **Untouched for over a month.** Nobody has changed it for 30 days, whatever its state.

The groups go by what a state means in the team's process, so they work whatever your team calls its states. The row
shows the state by your team's own name, the sprint and when the item last changed.

Move with J and K, and press ↵ or click to open an item.

## Read an item

The item's page has its description, acceptance criteria, tasks and discussion. Beside them stand its state, sprint, the
item it is part of, branches, pull requests and attachments; in a narrow window, **Details** (D) shows those. A task also
shows what its parent item has to make true, and the tasks beside it.

Click a task or the item it is part of to open that one. **Esc** goes back to where you came from. ⌘R reads the
item again. To change anything, press **Open in Azure DevOps**.

## See who waits for whom

Press ⇥ in DevOps, or click **Threads**. It lists the discussions that mention you, and those on your own open items:

- **Waits for you.** Someone mentioned you, and you haven't written since. The tab counts these.
- **You wait for others.** You wrote last, and asked something or named someone.
- **Quiet.** Nobody waits for anybody. These are folded to one line.

J and K move through the list and show the whole discussion beside it, with what waits for you marked. N goes to the next
one that waits for you, PgUp and PgDn scroll the discussion, and ↵ opens the item. Azure DevOps remembers a mention for 30
days; after that, only discussions on your own items show here.

## When it can't be read

MoonVane reads your work and your discussions every 5 minutes. When a read fails, the last ones stay and a strip above them says why.
Press **Try again** (⌘R), or **Sign in again** when Azure DevOps no longer takes your sign-in.
