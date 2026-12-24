# 0086. A coordinator hears of a conflict, asks you which gives way, and your answer is a word

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

The merge forecast puts "Would conflict with" on two rows, and [0068](0068-forecast-merges-between-sessions.md) decided
that you are told and the sessions aren't: which of the two gives way is yours to say, and a session told mid-turn would
stop to work on it. With a coordinator there is someone between you and the sessions. You may have settled the order when
you gave it the work ("#4211 goes first if two collide"), and then nobody needs you at all. When you haven't, the
coordinator could only write in its chat that two sessions would conflict. A reply you type there can be quoted as a
word ([0078](0078-a-coordinator-acts-only-under-your-word.md)), but it waits unseen, since a coordinator's chat never
alerts.

The questions are whether a coordinator hears of a conflict, how it asks, and what your answer lets it do.

## Decision

- **MoonVane tells the coordinator, and still no session.** This reopens 0068's "You are told, the sessions aren't".
  After each forecast a coordinator's next wake says which of its sessions would conflict and in which files, once until
  that changes. A conflict with a session of your own, or with the branch the work lands on, is told as that. The lines on
  the rows stay as they are. A session hears of it only when the coordinator writes to it under your word, your answer or
  a standing rule.
- **`ask_user` puts a question of the coordinator's own on a card.** One question, a header, and two to four options with
  a sentence each, beside the field for an answer of your own. It counts, alerts and waits in Needs you as any question
  card. The tool returns when you answer, however long that takes. It isn't for conflicts only. The prompt says to ask rarely
  and never what a session already asks, and nothing but the prompt holds that.
- **Your answer is a word, and main makes it.** The host posts the card and its answer to main as it does for every card.
  Main keeps the label you picked, or what you typed, with the question and the time, as a word of that coordinator. It
  is checked, used, logged, taken back and ended as every word is.
- **The coordinator only names the card.** `ask_user`'s call to main carries the card's id and no answer. Main gives the
  word's id for a card of this coordinator that it saw you answer, once. For one that waits, was cancelled, belongs to
  another session or was asked by a process that has ended it refuses.
- **It shows as your answer.** The session's chat signs the message "Coordinator · your answer at 13:22", and the
  coordinator's list says `Your answer at 13:22: “#4220 first, #4215 rebases”` where it says your word otherwise.

Ways the answer could have become a word:

| Way | What is wrong with it |
| --- | --- |
| The coordinator says what you answered | It could say something else, or claim an answer you never gave. |
| The answer counts as something you typed, for `note_word` to quote | A label is the coordinator's text. Quoting a part of it could leave out what you agreed to. |
| Each option carries the message it would send | You would read three messages to answer one question. |

## Consequences

- The coordinator words the options. A misled one could write a label that says more than you see at a glance, and
  picking it makes that your word. So the label is one line of at most 200 characters, what the card shows is what is
  kept, and each use shows it. Main checks that you gave the answer, not that a message fits it.
- "Leave both" is a word too. What it allows is nothing much, and only the prompt says so.
- An answer has no message in the conversation, and you can rewind to a wake as well as to your own message. After a rewind
  main keeps only the answers you gave before the last message of yours that is left, so it can end one that still stands.
- A notification answers with a button only when it shows every option whole.
- Your sessions in one folder conflict as one, and only one of them is named. One in a folder below the repository's top
  counts apart.
- A conflict that still stands is told once more after a relaunch, since what was told is in memory only.
- A question that waits holds the coordinator's turn open, so it hears nothing new until you answer, stop it or write
  to it. What you write stops the question and goes in then, as with a proposal, unless Needs
  you still holds your answer for Undo.
- Asking about each conflict costs a wake each time the files that conflict change. While two sessions edit the same
  files that can be often.
