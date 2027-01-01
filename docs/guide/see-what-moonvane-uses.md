# See what MoonVane uses

Performance shows how much CPU and memory each session and each part of MoonVane uses, now and in the last seven days.
MoonVane reads it every 30 seconds, also while the view is closed, and keeps it on your computer.

## See what uses the most now

1. Look at the foot of the sidebar. The line there has all of MoonVane's CPU and memory, with the last hour's CPU in
   between.
2. Point at it for the sessions that use the most, at most four, MoonVane itself and the last slow moment.
3. Press it to open Performance. **Performance** in the ⋯ menu, in ⌘K and as `:performance` leads there too.

![A card over the line at the sidebar's foot: two sessions with their CPU over the last hour, CPU and memory now, two others in one line, MoonVane itself, and a moment when the window stood still](images/performance-foot.png#gh-dark-mode-only)
![A card over the line at the sidebar's foot: two sessions with their CPU over the last hour, CPU and memory now, two others in one line, MoonVane itself, and a moment when the window stood still](images/performance-foot-latte.png#gh-light-mode-only)

100 % is one core, so a computer with eight cores goes to 800 %. A session's row has everything it started too, such as
a build or tests.

## Look back at a time

1. Choose **10 minutes**, **Today** or **7 days** (⇥).
2. Press a lane where it is high, or move the line with H and L. The numbers are then those at the line.
3. Press O to open a row to its processes, or ↵ to go to the session.
4. Press M to have the lanes show memory. N goes back to now.

![Performance with a lane of CPU over today for each session and part of MoonVane, the line at a moment when the window stood still, and over the lanes how long it did and why](images/performance.png#gh-dark-mode-only)
![Performance with a lane of CPU over today for each session and part of MoonVane, the line at a moment when the window stood still, and over the lanes how long it did and why](images/performance-latte.png#gh-light-mode-only)

A gap in a lane means that there was no reading: MoonVane was closed, or the computer slept.

A triangle over the lanes is a slow moment: MoonVane, or only its window, stood still for 250 ms or more. `[` and `]` go
from one to the next, and the box over the lanes says what stood still, for how long and, where MoonVane knows it, what
it did.

## Have Claude improve MoonVane

You need a clone of `snuffish-labs/moonvane` that you have had a session in.

1. Choose the time to look at, or go to a slow moment.
2. Press **Improve MoonVane with Claude** (I), or **Improve this with Claude** for the slow moment.

A session starts in your clone with the readings of that time in a file. It looks for the cause in the code, measures it
and opens a pull request with the numbers before and after. When the readings show no cause, it says so.

The repository is public. The readings name the programs your sessions ran, so the session is told to write only numbers
and kinds of processes on GitHub, never the names, folders or commands of your other projects. Read its pull request with
that in mind.

## Stop a runaway process

When a child process started by a session (such as a test runner or build) stays at high CPU or keeps growing in memory
across readings, MoonVane highlights the sidebar's Performance line and shows a warning strip over Performance's lanes.
When MoonVane is out of sight and notifications are on (outside quiet hours), it also sends one OS notification per
process; clicking it opens Performance without adding to Needs you.

1. Open Performance from the sidebar's line or the notification.
2. Press **Stop process…** in the warning strip, or open a session's row (O) and press **Stop** (or right-click the
   process and choose **Stop process…**).
3. Check the process name, PID and session in the confirmation sheet, then press **Stop process**. MoonVane sends
   `SIGTERM` to that child process only; Claude Code stays running in the session.

## Ask about it in any session

The record is a file for each day in the `performance` folder of the [profile](../reference/profile.md#performance), so
Claude can read it in any session. Name the folder in your message, such as "Which of my sessions used the most memory
yesterday? The readings are in `~/Library/Application Support/MoonVane/performance`."

To pass it on by hand, Help › Copy diagnostics has the last day's CPU and memory.
