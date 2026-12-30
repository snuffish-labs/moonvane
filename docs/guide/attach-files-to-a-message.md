# Attach files to a message

Give Claude a log, a PDF or any other file on your computer with your message, on Home, in a session or in a
coordinator's chat. Claude gets each file by its full path and reads it as it needs it, so the file stays where it is.
A coordinator can't open a file itself: it [gives the path to the session](work-with-a-coordinator.md) that needs it.

1. Press **Attach files** under the message box (the paperclip icon on Home) and pick one file or several, or drop files
   on the box, or paste a file you copied in Finder. Each waits in the box as a chip with its name and size; × removes it.
2. Write your message, or send the files alone, and press **Send** (↵).

The sent message shows the files' names under your words; point at one for its full path. A rewind to that message
puts the files back in the box. A file outside the session's folder is read like any other file there: in a mode
that asks, Claude asks you first.

Images you drop or paste still go as images, which Claude sees at once. A file attached twice is there once. MoonVane
says why a file can't go over the box: it isn't on disk (a file from a web page), it can't be read (a folder), or it
is over 32 MB. A message carries at most 10 files.

## Name a file in the session's folder

A file that is already in the session's folder needs no attaching. Name it in your message, and Claude reads it:

1. Type `@` and a few letters of its name or path, in a session or on New session. The files and folders they could mean
   show over the box, those Claude changed first.
2. Press ↵ or ⇥ to write the path of the marked one in your message, or ↑ and ↓ to mark another.

Files that git ignores aren't listed. You can still write their path yourself.
