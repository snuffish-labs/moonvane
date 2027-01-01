# Change settings

Make MoonVane look and behave your way: its theme, what new sessions start with, and how cards reach you. Every
change saves as you make it. Each setting, with its values and default, is in the
[settings reference](../reference/settings.md).

## Open Settings

Press ⌘, or pick **Settings** in **More** (•••), the menu at the foot of the sidebar. The sections take the sidebar's place: General, Appearance,
Code and diffs, Sessions, Surfaces, Needs you & alerts, Permissions, Phone, Your server, Accounts, Servers and plugins, Projects, Keyboard, Vim and Advanced. They all stand on one page: scroll through them, or click one in the list to go to it. The
list marks the one you are in and shows its groups under it, which you can click too. Type in the search field to find a row in any section; the letters only need to come in
order. The list then keeps only where something is found, with how many rows there are, and a click goes there. When you clear it, you are back where you were.

Press Esc, or **Back to your sessions**, to go back to where you were. Your sessions run on meanwhile.

## Change the look

Under **Appearance**:

![Settings open on Appearance: the sections down the left, and Theme, Accent, Density, Text size, Code font, Dock icon, Working spinner and Reduce motion on the right, each with its choices](images/settings-appearance.png#gh-dark-mode-only)
![Settings open on Appearance: the sections down the left, and Theme, Accent, Density, Text size, Code font, Dock icon, Working spinner and Reduce motion on the right, each with its choices](images/settings-appearance-latte.png#gh-light-mode-only)

- **Theme** follows the system, or stays on Mocha (dark) or Latte (light). The moon at the top right of the
  window, or Space then T, switches between them too.
- **Accent** swaps the brand colour, mauve by default, which the Crescent Vane and the main buttons wear.
- **Density**, **Text size** and **Code font** change how much fits on screen. Text size zooms the whole app, from 75 to
  150 percent. ⌘+ and ⌘− (Ctrl elsewhere) step it from anywhere by 10, and **Actual size** in the View menu, or
  **Zoom to actual size** in the palette, goes back to 100.
- **Dock icon** follows the theme, or stays on one look. On Linux it is the icon in your dock or taskbar.
- **Working spinner** picks how a working session's Crescent Vane moves; Still keeps it still.
- **Reduce motion** follows the system, or turns motion down in every window.

## Change how code shows in reviews

Under **Code and diffs**, a small diff on top follows each pick:

- **Layout** opens reviews in one column, or old and new side by side. **Unified** and **Split** in a review still switch
  that one.
- **Code size** changes the code alone, not the rest of the window.
- **Wrap long lines** off scrolls them sideways. W in a file switches that file.
- **Tab width** sets how many columns a tab takes.

## Set what new sessions start with

Under **Sessions**:

1. Pick the **Model**, **Effort** and **Permission mode** a session starts on when you don't pick one. These rows carry
   a `~/.claude` chip: they are Claude Code's own settings, so the `claude` command starts on them too. Claude Code
   keeps an effort for each model, so the row says which model yours is for.
2. Pick what happens **At the end of a phase** of a plan, and when to **Suggest a handoff at**, as
   [run a plan as phases](run-a-plan-as-phases.md) explains.
3. Under **Coordinator**, pick how many **Sessions at a time** run of those a coordinator started. The others wait their
   turn, as [work with a coordinator](work-with-a-coordinator.md#set-the-limits) explains. Pick too past which share of
   your plan's 5-hour window no new one starts, after how many **Turns per session** a coordinator can't write to one any
   more, and how many **Dollars per day** a coordinator and its sessions may cost.

Under **General**, **Open at launch** picks what the window shows first: home, the last session or Needs you.

## Let Claude draw with code

A drawing with code is a small page Claude writes, with sliders to pull, things to drag or a simulation to run. It is off
until you turn it on:

1. Under **Sessions**, set **Drawings with code** to On.
2. Start a new session, since Claude hears of these drawings as a session starts.
3. Ask for something to try, such as "let me change the angle of a throw and see how far the ball lands".

The page runs sealed off: it has no network, and it can't reach your files, your clipboard or the rest of MoonVane. So
you can't copy words out of it either; ask Claude for them in the chat. The keyboard goes to it when you press it or
move into it with Tab, and Esc gives it back. It never makes a sound. To comment on one, press **Comment** and then
anywhere on the drawing. MoonVane stops one that takes too much memory, keeps the processor busy, slows the window or
tries to open another address, and **Start again** runs it anew. When its script has a mistake, a line under it says so, and **Ask
Claude to fix it** sends that to Claude.

## Choose what Claude knows of your templates

A template is a surface you saved to start from again ([how to keep and use one](keep-surface-templates.md)). Under
**Surfaces**:

1. **Library** says how many templates, macros and tokens you have, and whose the templates are. A project whose
   folder you haven't trusted for good isn't read, and is named as not counted. **Open the Library** (⇧⌘Y) goes to
   them, and **Open the folder** shows where your own templates are kept.
2. **Templates in a new session** picks which ones Claude hears of as a session starts: **All**, **Those switched on**
   or **None**. Claude gets each one's name and when to use it.
3. **At most** is how many of them a session's prompt lists: 10, 20 or 40. Each costs a line in every session. When you
   have more, the ones you used last come first.
4. **Offer to save** lets Claude say, once in a session, that a surface it has drawn a third time could be a template.
5. **Templates under the message box** shows the three templates you used last under New session's message box, in
   place of the starters.

A change counts from the next session you start.

## Choose how cards reach you

Under **Needs you & alerts**:

![Settings open on Needs you & alerts: Surfaces to review, Comments on your pull requests, Mentions, Failed builds and Order under What counts; the badge, Bounce the Dock, Notifications, Tell me when a session finishes and Sound under When something arrives](images/settings-alerts.png#gh-dark-mode-only)
![Settings open on Needs you & alerts: Surfaces to review, Comments on your pull requests, Mentions, Failed builds and Order under What counts; the badge, Bounce the Dock, Notifications, Tell me when a session finishes and Sound under When something arrives](images/settings-alerts-latte.png#gh-light-mode-only)

- **What counts.** Whether surfaces waiting for a pick join the queue, and which news from Azure DevOps does: comments
  on your pull requests, mentions and failed builds. What you turn off is still in Work and Pull requests. Then the
  queue's order: least sure first, then oldest, or oldest first.
- **When something arrives.** The badge on the app icon, whether a Mac's Dock bounces once or until you look, system
  notifications, a chime, and quiet hours when only the badge changes. **Tell me when a session finishes** sends a
  notification when Claude is done while MoonVane is out of sight; it is off until
  you turn it on, and a coordinator's sessions tell their coordinator instead.
- **Answering.** The status ring in the menu bar, and the **Undo window**: how long an answer waits when you
  press nothing after it. Your next press sends it sooner, and U takes it back.
- **Usage.** At what share of a plan window's use its meter, at the foot of the sidebar, turns amber.

## Forget a folder you trusted

Under **Permissions**, the folders you trusted for good are listed with **Forget**. The next session there shows the
trust card again ([decision 0011](../decisions/0011-remembered-trust.md)). A repository whose pull requests of yours you
trusted is listed as **Your pull requests in** it, and what you remembered on a worktree's card as the repository's
folder **and its worktrees**. Forgetting the folder forgets that too. The same section lists Claude Code's allow,
ask and deny rules; you can remove a rule here, not add one.

## Change what you always allow

**Settings › Permissions** also lists what you pressed **Always** for on approval cards, under the repository it counts
in.

- **Remove** makes the next such call ask again, in sessions that run too.
- **Add** allows a group of commands before anything asks. Write a command's first words and then `*` for anything after
  them, such as `gh pr *`. Without the `*` it covers that command alone.
- **Edit**, on a row with such a pattern, changes it.

The project you worked in last is listed too, so you can add to it before you allowed anything there. A pattern covers
commands that change something as well: `gh api *` can also delete.

## Sign in to Azure DevOps

Under **Accounts**, as [review a teammate's pull request](review-a-teammates-pr.md#sign-in-once) explains. The same
section turns off Claude's first read of pull requests, for every repository or for one.

## Track GitHub repositories

Under **Accounts**, press **Use the GitHub CLI**. MoonVane uses the account you signed in to with `gh auth login` and
says what to run when it can't. Then type a part of a repository's name under **Repositories you track** and tick it
(↑ and ↓, then ↵). MoonVane reads only those, and says how many open pull requests and issues are
yours in each. The pull requests stand among the others in [Pull requests](review-a-teammates-pr.md#pull-requests-on-github), and [Work with GitHub](work-with-github.md) says what else you can do. **Stop using it** forgets what was
read and keeps your ticks for later.

## Pick your team

Once you are signed in, **Your team** in the same section lists the teams you are in, each with its sprint and size.
Press **Follow** on the one whose sprint you follow, and **Change** to pick another. The token needs Project and Team
(Read) for this. Without it, the list says why it is empty and the rest works.

## Change the keys

Under **Keyboard** and **Vim**, as [use the keyboard](use-the-keyboard.md#change-the-keys) explains.
