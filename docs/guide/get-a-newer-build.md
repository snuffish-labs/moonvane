# Get a newer build

A MoonVane you downloaded tells you when there is a newer release. It downloads and installs nothing by itself.

1. Click **Newer build** at the foot of the sidebar. It shows only when there is one, with how many changes it has.
2. Read what is new, and press **Get it**. The release's page opens on GitHub.
3. Under **Assets**, download the file for your computer: the one that ends in `mac.zip` for a Mac with Apple silicon, or
   the `.AppImage` for Linux. Don't take the source code, nor `moonvane-server`, which has no window.
4. Quit MoonVane and put the new app in the old one's place. While a session is busy, press **Quit, they go on** (↵): it
   works on meanwhile, and the new MoonVane has it again if you start it within 10 minutes. A turn that still runs then
   ends in the old build, and the session moves to the new one after it. Your sessions, settings and history stay, since
   they aren't kept in the app.
5. Start it as [the first time](#the-first-start): your system doesn't know the new file yet.

**Not this one** puts the line away until there is a release after it. A MoonVane you started with `npm start` never shows
the line: quit it as above, pull the code and start it again.

## The first start

**On a Mac.** The app isn't signed by a developer Apple knows, so macOS stops it the first time.

1. Unzip the file, move MoonVane to **Applications** and open it. macOS says that it can't check it.
2. Within an hour, open **System Settings › Privacy & Security**, scroll down to **Security** and press **Open Anyway**.
3. Type your password. From then on this version opens with a double click.

**On Linux.** Allow the file to run, then start it:

```sh
chmod +x MoonVane-*.AppImage
./MoonVane-*.AppImage
```

MoonVane then puts itself in your desktop's app list. If it says that it can't mount the AppImage, install your system's
`fuse3` package.
