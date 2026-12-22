# See your work in Azure DevOps

See the work items assigned to you, and how your team's sprint goes, without leaving MoonVane. MoonVane only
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

## Follow your team's sprint

Press ⇥ for the **Sprint** tab. The first time, pick your team in Settings › Accounts; later, switch in the menu beside
the team's name. The token needs the right Project and Team (Read).

The sentence on top says how the sprint goes, and the items come in groups:

- **Standing still.** Neither the item nor its tasks changed for three whole working days.
- **Moving.** Someone changed it since.
- **Done.** One line, until you open it.

MoonVane leaves out weekends and the team's days off, and it doesn't use hours. Press L to see an item's tasks and H to
close them. **Mine** shows only the items you have, or have a task of.

Press **[** for the sprint before and **]** for the one after, or pick any of them in the menu on the sprint's name. A
past sprint says how many of its items were finished. A coming one says which items aren't ready: they have no tasks yet,
or nothing says when they are done.

## When it can't be read

MoonVane reads your work every 5 minutes, and the sprint when you open it. When a read fails, the last items stay and a strip above them says why.
Press **Try again** (⌘R), or **Sign in again** when Azure DevOps no longer takes your sign-in.
