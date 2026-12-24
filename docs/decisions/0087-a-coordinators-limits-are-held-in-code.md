# 0087. A coordinator's limits are held in code, and only you change them

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

A coordinator proposes sessions, and each one you start spends your plan while you may be away. CO2 let three be open at
a time and refused a proposal for more, so the coordinator had to remember what it couldn't propose yet. A number in its
prompt is a request: a model can miscount, forget it after a compact, or be talked out of it by what a session wrote.

## Decision

- **MoonVane holds the limits in the main process**, where the session would start. The coordinator is told in its
  prompt that there are limits and that no tool of its changes one. It hears of a limit from what a call returns and
  from a wake.
- **You set them in Settings › Sessions › Coordinator**, one number for every coordinator. A limit per repository or per
  coordinator would be more to keep in mind than the four numbers are worth.
- **Sessions at a time: 3**, from 1 to 6. It is what CO2 allowed. Three pieces of work are as many as you can review in
  a sitting, and each session has a checkout and a Claude Code of its own on your computer.
- **Past the limit a session waits in a queue; the proposal isn't refused.** You press Start once for the whole piece of
  work. MoonVane starts the oldest queued one when a session of that coordinator is marked done or archived. It costs no
  turn, and it doesn't need the coordinator to be awake or to run at all.
- **No new sessions past 80% of the 5-hour window**, from 50% to 90%. The window is the account's, so it counts what you
  use yourself, and the rest of it is for your own work and for finishing what runs. A session you started then waits in
  the same queue until the window resets. MoonVane goes by the last reading a session reported. A reading that doesn't
  say when the window resets holds nothing back, since nothing would say when that ends.
- **Raise for today lifts that share to 90% until midnight**, for every coordinator, as the window is one. Only a button
  and `⇧L` in the window do it. It is a day and not for good, so a busy afternoon doesn't change what the next day costs.
  At 90% there is nothing left to raise: at 100% Claude Code refuses the running sessions too.
- **Turns per session: 40**, from 20 to 100. At that many a coordinator's message to the session is refused. A session
  that needs more has drifted or was too big a piece, and that is for you to see. It runs on, and you can still write to
  it. Its own turns count and yours too, as the number says how long the session is, not whose fault that is.
- **Dollars per day: 30**, from 10 to 100, at API prices as the usage popover counts them. Each coordinator has its own
  day: what it and its sessions cost since local midnight, with a session that goes on in the worktree of one. At the
  number no queued session starts and MoonVane doesn't wake the coordinator. What happened is kept for the first wake
  after it. Running sessions go on, since stopping one halfway costs more than it saves.
- **What you write to the coordinator still gets its turn** then, and so does your answer to a card. The limit is on what
  is spent while you are away.
- **The dollars have no Raise for today.** The window comes back by itself in hours and a raise only borrows from it. More
  dollars is more money, so you change the number in Settings, which holds at once.
- **One order for the reasons to wait: a place, the day's dollars, the 5-hour window.** Where there is room for one, such
  as a row, it is the first that holds, and a sentence names all of them in that order (`waitsFor` in
  `src/shared/limits.ts`). No clock says when a place is free, so nothing may promise a time before that. The dollars come
  before the window, because a raise of the window's share starts nothing while they are spent.
- **A queued session is in the list from the start**, with its brief and its branch's name, but no process and no
  worktree. Making the worktree at its turn has it begin at the repository's HEAD of then, with what landed meanwhile.
- **A session that stopped keeps its place.** Its work is half done and you may start it again. Mark done or Archive
  gives the place to the next.
- **The queue is kept across a quit and goes on by itself.** You pressed Start on those sessions already. The rule about
  going on after a restart is about a turn that was cut off, which may have been halfway through something.
- **One that can't start waits for you, and the next one goes.** Its row says so, its chat says why and has Try again,
  and the coordinator is told.
- **Lowering the number stops nothing.** The sessions that run go on, and the next one starts once enough are done.

## Consequences

- MoonVane learns how full the window is only from a session's turn. While none runs, what you use elsewhere isn't seen.
- The reading is of one account. MoonVane forgets it when you sign in with another token, but a session that runs goes
  on under the old one until it starts again, and what it reports still counts.
- The coordinator is woken once when the window is full, which costs it a turn. Without that it would promise that a
  session starts soon.
- A day's dollars that are spent don't wake the coordinator by themselves, as that would cost what they save. Its next
  wake begins with it, so it knows why nothing came, after a quit too. What happened before that quit is gone, as with
  every wake: it reads its sessions to know how they stand.
- A turn's cost is known when it ends, so a day can end above the number by what ran then.
- A coordinator that you archive takes its count with it: a new one in that repository starts from nothing.
- A coordinator can propose more than run at a time, so a card can hold more than three briefs to read. The card says
  how many run at a time.
- Archiving a coordinator takes its queued sessions out of the list, as nothing would start them. Their briefs are still
  in its conversation.
- A branch that a queued session will be on is checked when you press Start. One you make by that name afterwards keeps
  that session from starting, which its row then says.
- Marking a session done starts the next one at once. Mark not done brings the first back, so more can run than the
  number says until one of them is done. One you handed on or ran as phases keeps its place until the session that goes on
  in its worktree is done.
- A coordinator that you stopped isn't brought back at the next launch, so its queue isn't either.
- MoonVane takes back a worktree it was making when it quits. When it is killed instead, the branch stays, and the
  session's row says that it can't start until you delete that branch.
