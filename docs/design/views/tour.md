# Tour

Part of the [design base](../README.md#views).

Boards: `TR-entry`, `TR-listed`, `TR-find`, `TR-play`, `TR-pointer`, `TR-paused`, `TR-coordinator` and `TR-marks` (in
[`boards`](../boards)). Every feature MoonVane has, for finding those you don't know of. Planned as TR
([plan](../plan-done.md#tr--tour)). Opened with F1, Tour
in More at the sidebar's foot, `:tour`, *Open the Tour* in ⌘K or Help › Tour, which also works with the window closed.

- *Its list* stands in the sidebar's place as Settings' sections do, under **Back to your sessions** (Esc), a find
  box and how many features there are. The groups have a count each, and one is open at a time. J, K and G move in the list and ↵ opens a
  group or picks a feature; gg doesn't, since G by itself opens the view.

- *Finding one.* ⌘F goes to the find box. Typing leaves the features whose name, group, keys or way in match, under
  their groups, matched and ordered as ⌘K does; in the way in, only words as they stand. The groups are all open then and
  count their matches, the line over them says "3 of 233 features", and the first match is picked and shown. With no
  match, "No feature matches “x”." stands in the list's place. Esc empties the box, again leaves it, and then leaves
  the Tour. ⌘K lists the features too, and ↵ there opens the Tour on one.

- *Marks.* A filled dot stands before a feature you haven't tried, a ring before one you have, and a NEW chip after one
  that wasn't in the list the last time you closed the Tour; the first time, nothing is new. All, Not tried or New over
  the list leaves only those, the line under it adds "148 not tried", and a feature's line adds "you haven't tried it".
  You have tried a feature once you used it for real: its key, its command, its row in Settings or its control. Playing
  its demonstration doesn't count. A feature that only shows, or that is outside the window, has no dot and isn't
  counted, since nothing tells that you used it. Settings › General › *Mark what you haven't tried*, on from the start,
  turns the marks off, and **Forget** under it starts over. What is kept is a day per feature, on this computer.

- *A feature's page* has its name, its group and keys, and what it does. One that isn't demonstrated has rows under it
  with the way in, what it needs and why it has no demonstration. The keys are this computer's, as you
  changed them. **Open Needs you** (G), with the view's own name, leaves the Tour for the place where the feature is
  and presses nothing there. For a feature in a session it names the session of yours you had in front of you last, or
  New session when there is none. What is outside the window has no such button.

- *The example* fills the rest of a feature's page: the app itself on made-up sessions, in a dashed frame with a bar
  that says EXAMPLE and that nothing in it is yours, or what the feature would need. It has your theme, accent,
  density, code font and text size, and your keys, and follows Settings. The two that show how to change a key start
  from the keys MoonVane comes with. It can't reach your
  sessions, files, settings or the network
  ([decision 1750](../../decisions/1750-the-tour-plays-the-app-in-a-sealed-frame.md)). The keyboard goes into it once it
  is yours to try, and Esc gives it back. With less room than 960 × 560 it is drawn smaller to fit. When it can't
  start, its place says why and offers to show it again.

- *A demonstration* plays in the example when you pick its feature: one step after another with the real keys and
  controls, each with a sentence under the frame, and it stops on the last. A pointer larger than your own goes to each
  control and presses it, keys show as keycaps while they are pressed, and text is typed letter by letter
  ([decision 1813](../../decisions/1813-a-pointer-plays-each-demonstration.md)). You see it from the first press on: the
  example shows as soon as it is drawn, not once its first step is done, and it is drawn already when you point at the
  feature ([decision 2813](../../decisions/2813-tours-start-before-you-pick-them.md)). The bar says Playing, Paused, Played or
  Yours to try. → does the rest of a step at once, or goes a step on when there is none; ← goes a step back and ↵ plays
  it from the start; after any of the first two nothing advances by itself. With Reduce motion on the first step shows
  and → goes on, and the pointer is in each place at once.

- *A press on it* while it is shown pauses it where it is, also in the middle of a step, and asks how to go on: **Go
  on**, or at its end **Play again**, and **Try it yourself**, which takes the pointer away and gives you the example.

- *A step that doesn't get where it should* stops it, and the frame's place says which step and what was missing.

- *Going back* shows the view you came from as you left it, with what you wrote on New session, and the status bar names
  it. The Tour and Settings can stand over each other, and Esc then goes one step back. Opened again, the Tour shows the
  feature you looked at last; the first time, the first one.
