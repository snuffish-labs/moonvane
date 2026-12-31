# Start a session on a schedule

A session can start by itself at a time you pick, once or again and again, such as one that reads the new crash reports
each morning.

![New session with the clock's menu open on Weekdays at 08:00: the button says Schedule, and Scheduled in the sidebar lists a session that runs every day](images/schedule.png#gh-dark-mode-only)
![New session with the clock's menu open on Weekdays at 08:00: the button says Schedule, and Scheduled in the sidebar lists a session that runs every day](images/schedule-latte.png#gh-light-mode-only)

## Schedule it

1. Press ⌘N and write the message. Pick the folder, the mode, the model and **New worktree** as for any session: the
   schedule keeps them.
2. Press the clock beside **Send**, and pick **Once**, **Every day**, **Weekdays** or **Every week**. Write the time.
3. Press **Schedule** (↵).

It gets a row under **Scheduled** in the sidebar, below your workspaces, which says when it is next, how
often, and its folder.

A message with an image or a `!` command, a coordinator, a cloud session, a plan and a session for a work item can't be
scheduled.

## When it runs

A schedule runs while MoonVane is open, and doesn't wake the computer. One that was missed runs once when you open
MoonVane again.

Each run is a session of its own in the sidebar, with a clock before its name, which is the first line of the message.
When the next run starts, the one before it goes to History (⌘H), and its worktree goes if nothing
is left in it. The row under **Scheduled** says how many are there: **6 earlier runs in History**.

When the last run still works or waits for you at the next time, that
time is skipped and isn't made up for: the row says **Skipped today 08:00: the run before it still waited for you**. Go on
with that session, or archive it.

While your plan's usage limit is full, nothing starts. The row says **Waits for the usage limit, opens 14:10**, and the
session runs once when the limit opens.

## What it does without you

A run works in the mode you scheduled it with. In every mode it asks you, with a card that waits in
[Needs you](answer-from-needs-you.md):

- before it pushes, merges, writes to GitHub or Azure DevOps, or uses a claude.ai connector for more than reading. What
  you pressed **Always** for goes on.
- each time before it [opens another app](let-claude-use-another-app.md), also one you always allow.

MoonVane can't see everything: a script that pushes, or a server of your own, can still send something. Pick **Ask first**
for a run that uses those.

A folder can have settings of its own, such as hooks and MCP servers, that you haven't trusted. **Schedule** then asks
first, while you are there:

- **Trust and schedule** (⌘↵) loads them in every run, until they change.
- **User settings only** runs with your own settings, and doesn't ask again.
- **Cancel** (Esc) goes back to your message, and nothing is scheduled.

![New session with a message, and under it the question whether to load shop-web's settings in its scheduled runs](images/schedule-trust.png#gh-dark-mode-only)
![New session with a message, and under it the question whether to load shop-web's settings in its scheduled runs](images/schedule-trust-latte.png#gh-light-mode-only)

When the settings changed since your yes, the next run asks for your trust before it begins, and so does each one after it.
Remove the schedule and make it again to answer for all of them. **Forget** in Settings › Permissions ends your yes too.

A run in a new worktree has the settings as you committed them. Commit your changes to them first, or each run asks.

## Run it now, or remove it

Click its row for **Run now** and **Remove**. A schedule for a single time ends with Run now: that was its run. While the
last run still works or waits for you, Run now is off, and the menu says why. To change a schedule, remove it and make another. A row that says **Didn't
start** also says why.
