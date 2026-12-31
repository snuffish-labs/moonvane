# Install the iPhone app

Put MoonVane on your iPhone as an app of its own. You build it on your Mac and install it over a cable, free and without
the App Store. It shows the same page as [the web app on the Home Screen](use-it-from-your-iphone.md), and adds a row of
your computers, so one app covers more than one of them.

These steps follow Expo's and Apple's own pages. They are not yet checked on a real iPhone.

## Choose between the app and the web app

Both can stand on the Home Screen, and each is paired on its own.

| | The app | The web app |
| --- | --- | --- |
| Icon | The mark on mauve | The mark on a dark ground |
| Tells you when something needs you | No. Apple allows it only for paid accounts | Yes |
| Several computers | In one row, with what waits on each | One icon for each |
| Lasts | Seven days, then you [install it again](#install-it-again-every-week) | Until you remove it |

Keep the web app if you want notifications.

## Get ready, once

You need a Mac with [Xcode 26.4 or later](https://docs.expo.dev/versions/v58.0.0), MoonVane's repository with `npm ci` run
in it, and an iPhone with iOS 16.4 or later. A free Apple Account is enough.

1. In Xcode, open Settings and then Accounts, and add your Apple Account.
2. Select its team, called *Personal Team*, and press **Manage Certificates**. Press **+** and choose **Apple
   Development**. This is what the app is signed with.
3. Connect the iPhone with a cable, unlock it, and press **Trust** when it asks about this computer.
4. On the iPhone, open Settings › Privacy & Security › **Developer Mode** and turn it on. The iPhone restarts and asks once
   more. The switch is there only [once the iPhone has been paired with a Mac](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device),
   so open Xcode with the iPhone connected if you can't find it.

Developer Mode makes the iPhone less strict about which apps it runs. You can turn it off when you no longer use the app.

If you aren't Snuffish, change `bundleIdentifier` in `apps/iphone/app.json` to a name of your own first. Apple gives each
name to one account.

## Install it

With the iPhone connected and unlocked, run this in the repository:

```sh
cd apps/iphone
npm ci
npm run install-on-phone
```

Pick your iPhone if it asks for a device. The first build takes the longest. If it says that no code signing certificates
are available, step 2 above isn't done.

If the iPhone says that it doesn't trust the developer, open Settings › General › **VPN & Device Management** on it, press
your Apple Account, and trust it. The iPhone needs the internet for that.

## Connect it to a computer

First do [*Turn it on*](use-it-from-your-iphone.md#turn-it-on) on the computer: Tailscale on both, and **Answer from your
phone** on.

1. On the computer, open Settings › Phone and press **Pair a phone**.
2. Open the app and press **Scan the code**. Use the app's own scanner: the iPhone's camera opens the page in Safari instead.
3. The app pairs by itself and shows your sessions. It stands as *iPhone app* under **Paired phones**.

**Type it** takes the computer's address instead, and the page then asks for the code.

For another computer, press the plus at the end of the row and do the same there. Press a computer in the row to go to it.
To take one out of the row, hold it and press **Remove**. It stays paired until you
[remove the phone](use-it-from-your-iphone.md#if-you-lose-the-phone) on that computer.

## Install it again every week

An app signed with a free account [stops opening after seven days](https://expo.dev/blog/apple-developer-program-explained-free-vs-paid).
Connect the iPhone and run the last command again, in `apps/iphone`:

```sh
npm run install-on-phone
```

It installs over the old one. Whether the app is still paired after that is not yet checked. If it asks for a code, pair
it again.

What the app shows comes from MoonVane on your computer, so a newer MoonVane needs no new install. Only a change in
`apps/iphone` does.

## When it can't reach the computer

The app says **Can't reach** the computer and what to check, in order. It tries again by itself, and the other computers in
the row still work. [*When it can't reach the computer*](use-it-from-your-iphone.md#when-it-cant-reach-the-computer) says
more about each cause.
