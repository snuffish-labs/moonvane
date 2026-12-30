# Run commands in a terminal

A session has terminals of its own, under the conversation. They run your own shell in the session's folder, for what
`!` in the message box can't do: a command that asks you for something, or one that goes on until you stop it.

![A session with a terminal under its conversation: tabs named after what runs in them, git add -p asking whether to stage a change, and Give to Claude and Fold at the right](images/terminal.png#gh-dark-mode-only)
![A session with a terminal under its conversation: tabs named after what runs in them, git add -p asking whether to stage a change, and Give to Claude and Fold at the right](images/terminal-latte.png#gh-light-mode-only)

## Open and fold it

- Press ⇧⌘T, or Space then C. The first terminal starts by itself, with the keyboard in it.
- Press ⇧⌘T in the terminal, or **Fold**, to put it away. You are back where you were, and what runs in it goes on.
- **+** starts another. Each has a tab, named after the command that runs in it.
- Drag the line above it to make it taller or lower.

A terminal ends when its shell does (`exit` or ⌃D), when you archive the session, and when you quit MoonVane. None of these
asks first. A pull request's review, a coordinator and a cloud session have no terminal.

## Keys

In a terminal every key goes to the program there, also Esc and Space. MoonVane keeps those with ⌘ (Ctrl⇧ on Linux),
and the one that folds the terminal. On Linux, copy with Ctrl⇧C, since Ctrl C stops the program.

Hold ⌘ (Ctrl on Linux) and click a web address to open it in your browser. Point at it first to see where it leads.

## Show Claude what it says

Claude can't open your terminals, type in them or read them. To show it something:

1. Select the text. With nothing selected, Claude gets the lines you see.
2. Press **Give to Claude**. The text goes in your message as a block of code.
3. Read it before you press **Send**: a terminal can show a password or a token.
