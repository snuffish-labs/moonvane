# Let Claude use another app

Claude can open an app on your computer, look at its window, click and type in it. Use it to test an app you built, or
to have Claude check something in one you already have. For a web app you are building, use [the app beside the
session](watch-your-app-beside-a-session.md) instead.

On a Mac you need macOS 14 or later, and MoonVane [installed as an app](getting-started.md#1-download-and-start-moonvane). On Linux you need a
desktop that [gives MoonVane the key that stops Claude](#allow-it-on-linux), such as GNOME 48 or later.

![A session with Calculator's window beside its chat, a ring around the % key, and a foot that says "Claude clicks %"; Stop, with the keys ⌃⌥⎋, is above it](images/other-app.png#gh-dark-mode-only)
![A session with Calculator's window beside its chat, a ring around the % key, and a foot that says "Claude clicks %"; Stop, with the keys ⌃⌥⎋, is above it](images/other-app-latte.png#gh-light-mode-only)

## Try it

1. Ask for it in your message, such as "Open Calculator and work out 12 × 34 there".
2. Read the card. It names the app and its id. Press **Allow** (⌘↵) to let Claude use that app until the session closes.
3. The first time, say yes to what your computer asks: [on a Mac](#allow-it-on-the-mac) two permissions for MoonVane's
   helper, then tell Claude that it is done, and [on Linux](#allow-it-on-linux) the key that stops Claude.
4. Watch the app beside the chat. A ring shows where Claude clicks, and the foot says what it does. On Linux you see what
   the window holds in words, as Claude reads it.

Claude works in the app also while another window covers it, so you can go on with your own work. When it is done, press
**Close** to put the picture away. The app stays open.

![An approval card over the message box: "Let Claude use Ghostty?", with the app's id, what you allow, the keys that stop Claude, and that this app can run commands](images/other-app-card.png#gh-dark-mode-only)
![An approval card over the message box: "Let Claude use Ghostty?", with the app's id, what you allow, the keys that stop Claude, and that this app can run commands](images/other-app-card-latte.png#gh-light-mode-only)

## Allow it on the Mac

macOS gives the permissions to **MoonVane App Control**, a small helper that comes with MoonVane, and not to MoonVane
itself. It needs both of these, in System Settings › Privacy & Security:

- **Accessibility**, to read what a window holds and to click and type in it.
- **Screen & System Audio Recording**, to take a picture of the app's window. macOS 14 calls it Screen Recording.

macOS asks for them when Claude opens the first app. It may show one question at a time: turn that one on, then ask
Claude to open the app again for the next.

When a newer MoonVane has a changed helper, the old switches still look on but count for nothing. Select **MoonVane App
Control** in the list, press **−**, and let macOS ask again.

To take the permissions back, turn the two switches off.

## Allow it on Linux

On a Wayland desktop only the desktop itself can give MoonVane a key that works from every program. The first time Claude
uses an app, it asks you whether MoonVane may have **Ctrl+Alt+.** for *Stop Claude while it uses another app*. Allow it:
Claude does nothing in the app until you have, and stops if you take the key away later. On X11 nothing asks.

GNOME remembers that you allowed it, but doesn't list this key in its settings. To take it back, so GNOME asks again, run:

```sh
gsettings reset org.gnome.settings-daemon.global-shortcuts.application:/org/gnome/settings-daemon/global-shortcuts/moonvane-stop-key/ shortcuts
```

Claude reads and uses the app through the desktop's accessibility service, which can do less than a person at the keyboard:

- It gives no pictures, so Claude doesn't see how the window looks. You can, when you [share it](#see-it-live-on-linux).
- Claude can't scroll, and presses no other key than Enter.
- An app made with Electron or Chromium tells what its pages hold only when it was started with
  `--force-renderer-accessibility`. Claude can click there, but not type.

## See it live on Linux

Press **Share its picture** above what Claude reads. Your desktop asks which window to share: pick the one Claude uses,
and leave *Remember this selection* on. The live picture then takes the words' place.

The picture shows only when MoonVane is sure that you picked that window. GNOME tells it which one you picked; other
desktops don't, so there you keep the words. MoonVane says why when it can't show the picture. Claude doesn't get it.

It needs GStreamer with its PipeWire part, which GNOME's own screen recorder uses too. On Arch and Manjaro that is
`gst-plugin-pipewire` and `gst-plugins-good`, on Ubuntu `gstreamer1.0-tools`, `gstreamer1.0-pipewire` and
`gstreamer1.0-plugins-good`.

To stop, close the app's tab when Claude is done, or press the sharing sign in GNOME's top bar.

## Stop it

Press ⌃⌥⎋ on a Mac, or Ctrl+Alt+. on Linux. It ends Claude's turn from any program, and works from the first use of an app until the turn is over.
**Stop** above the window does the same. A step that has already begun can still finish.

## What asks you

| Claude wants to | Asks you |
| --- | --- |
| Find out which apps you have | No |
| Open an app | Yes, in every mode, unless you pressed **Always** for it |
| Look at an app you allowed | No |
| Click and type in an app you allowed | As the session's [mode](start-a-session.md#modes) says, with each step in words on the card |

**Always** covers that one app, also in later sessions in the same repository. Settings › Permissions takes it back.

Claude can't use password managers, Keychain Access, the system's settings, the windows where your computer asks you
something, or MoonVane itself. A session that only reads and a coordinator can use no apps at all.

## Know the risks

- **Claude acts as you there.** It can send, buy or delete whatever you can in that app. In a mode that asks for
  nothing, one **Allow** covers every click until the session closes.
- **What the window shows goes to Claude.** Close what you don't want it to read before you allow the app.
- **An app can show text that is meant to trick Claude,** such as a web page or a mail with instructions in it. Claude
  is told not to follow them, but the cards and the stop key are what protects you if it does.
- **Some apps can run commands,** such as a terminal or a code editor. The card says so. Allowing one lets Claude run
  any command there without a card for each.
- **Another program on your Mac could borrow the permissions.** MoonVane isn't signed with a certificate, so a program
  that already runs as you can pass itself off as MoonVane to the helper. If that worries you, turn the two switches off
  when you don't use this. [Decision 2451](../decisions/2451-a-helper-of-our-own-uses-the-mac.md) says more.

## When it doesn't work

- **Claude says that macOS doesn't let it.** Check both switches under [Allow it on the Mac](#allow-it-on-the-mac).
- **Claude sees the window but can't click.** The app tells macOS nothing about its buttons, as many games don't. Claude
  can still type in it.
- **Another app holds the key that stops Claude.** Claude does nothing then, since you couldn't stop it. Free the key in
  that app.
- **The desktop didn't give MoonVane the key.** You said no, or it can't: GNOME can since version 48. In GNOME's Settings
  › Apps › MoonVane you can turn it on again.
- **Claude says that a Linux app tells nothing of its window.** It is likely made with Electron or Chromium: start it as
  [Allow it on Linux](#allow-it-on-linux) says.
- **Claude doesn't know about other apps.** On a Mac, MoonVane runs from the repository. Or the session only reads.
