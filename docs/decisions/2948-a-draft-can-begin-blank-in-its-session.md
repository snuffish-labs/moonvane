# 2948. A template draft can begin blank in its session, and isn't in Drafts until something is said

- **Status:** Accepted
- **Date:** 2027-01-01
- **Amends:** [2880. A template that is still being made is a file in the profile](2880-a-template-draft-is-a-file-in-the-profile.md)

## Context

Start over makes a new draft with a talk of its own and leaves the old one in Drafts
([#2789](https://github.com/snuffish-labs/moonvane/issues/2789)). You press it before you know the new words, and a
draft began with a sentence until now: main refused a blank one, and a draft's session began with that sentence as its
first message.

## Decision

- **A draft can hold nothing.** `template-drafts:start` takes an empty text, and the session that makes such a draft starts
  without a message. The session, its stage and the draft are there at once, and the chat's box says what to begin with.
- **Your first message is what you asked for.** Main keeps the first one you send in that session in the draft (`asked`); a picture alone is
  kept as “From a picture”. A source you wrote there before any message stays a draft, and its next session also waits for
  your first message.
- **A blank draft isn't listed.** Drafts shows what you can come back to, and nothing said or drawn is none of that. When its
  session is archived, or none could begin, main removes the file. One whose session is listed as stopped keeps its draft,
  since it can be started again. It goes without the trash, since there is nothing in it.

What we didn't pick: a draft that main makes with your first message, which would need a session that knows it will make
one and a second way to begin; and a box for the first sentence over Start over, which is one more step before the same
chat.

## Consequences

- The window lists drafts that you don't see, and leaves the blank ones out itself (`isBlank`).
- A blank draft whose session was open when MoonVane closed comes back with that session.
