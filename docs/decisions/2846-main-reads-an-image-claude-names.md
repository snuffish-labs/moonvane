# 2846. Main reads an image Claude names, and hands it to the chat

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

Claude answered "take a printscreen of the calculator" with a path in a code block, and Snuffish asked for the image itself
([#2844](https://github.com/snuffish-labs/moonvane/issues/2844)). The page can't read the disk, and its content security
policy lets in no `file:` address and nothing from the web.

## Decision

- **Main reads the file and hands it over as a data URL** (`session:image`). The page's policy stays as it is.
- **Any absolute path will do, a relative one only inside the session's folder,** as for a file Claude names that opens
  in the editor ([decision 0034](0034-claude-opens-absolute-paths.md)). Screenshots are often in `/tmp`.
- **Only a PNG, JPEG, GIF or WebP, by the file's first bytes, of at most 20 MB.** A file's name can say anything. SVG is
  left out: it is text that can hold a document of its own.
- **A path names an image only where it stands for one:** a Markdown image or link, a whole piece of inline code, an
  absolute path in a sentence, or a code block that holds only paths. One in a command or a log stays text.
- **It has the app's right-click menu,** with Copy image in it, and not the OS's own as other images do
  ([decision 0029](0029-right-click-menus.md)): the path is out of sight, so the menu is the way to copy it.
- **An image at a web address isn't loaded.** Asking for it would tell its server that you read the answer.

How it looks is Snuffish's pick of three drawn directions on 2026-12-31: large, in the text.

## Consequences

- Text that Claude quotes from elsewhere can name an image on this computer, and the chat then shows it to you. It goes
  nowhere else.
- MoonVane keeps no copy. An image in `/tmp` is gone from the chat once the computer cleans that folder, and one that was
  written again shows as it is now.
