# See your work in Azure DevOps

See the work items assigned to you, what is under way and what comes next, without leaving MoonVane. MoonVane only
reads them: nothing in Azure DevOps changes.

## Sign in

Sign in once in Settings › Accounts (⌘,), as the first section of
[review a teammate's pull request](review-a-teammates-pr.md) says. The token needs the right Work Items (Read).

## Open your work

Press ⇧⌘D, or **DevOps** in the sidebar, which counts your open items. They come in groups:

- **With Claude.** A session you started from it is open and not marked done.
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

## Start a session from an item

1. Press S on the item. In ⌘K, find it and press ⌘↵.
2. Check what Claude gets to read, listed under the message box: the item, what it belongs to, its discussion, branches
   and pull requests. Press **×** to leave a part out.
3. Pick the folder if MoonVane asks for it. It remembers the folder for the project's next item.
4. Change the message if you like, and press **Send** (↵).

While the session is open, the item stands under **With Claude**. Press what it says there, such as **Working**, to go to
the session.

Claude gets no way to change anything in Azure DevOps. To never give it discussions or build logs, turn off **Discussions and build logs** in
Settings › Accounts.

## When it can't be read

MoonVane reads your work every 5 minutes and keeps the last read on your computer. When a read fails, the last items
stay, also after a restart, and a band above them says why and when they were read:

- **You are offline.** MoonVane tries again by itself. Press **Try again** (⌘R) to do it now.
- **Azure DevOps answered with an error.** The band says when the next try is. **Try again** (⌘R) doesn't wait for it.
- **Your Azure DevOps sign-in has run out.** Press **Sign in** (⌘,) and sign in again under Accounts.
  If you sign in with the Azure CLI, run `az login` and press **Try again** (⌘R).

When only one organization fails, the band names it and the others are up to date. Signing out removes the kept items.
