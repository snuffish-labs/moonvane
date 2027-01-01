# Use it from your iPhone

See your sessions, answer Needs you and write to a session from your iPhone. The sessions stay on your computer, and
MoonVane there answers the phone. The page is a web app on the Home Screen, not one from the App Store. It gets there
over [Tailscale](https://tailscale.com), a private network between your own devices. With a Mac you can also [install
an app of its own](install-the-iphone-app.md), which holds several computers but sends no notifications. Sessions on
your own server reach the phone [from the server](run-sessions-on-your-own-server.md#use-it-from-your-iphone).

You need:

- MoonVane open on the computer, and the computer [awake](#turn-it-on).
- Tailscale on both the computer and the iPhone, signed in with the same account.

Two things to know about Tailscale before you start:

- **The computer's name becomes public.** The address needs a certificate, and every certificate is listed in
  [a public log](https://tailscale.com/docs/how-to/set-up-https-certificates) with the computer's name and your tailnet's.
  If the computer's name says something you don't want read, rename it in Tailscale first. Nobody but your own devices
  can open the address.
- **Its free plan is [for non-commercial use](https://tailscale.com/pricing).** For work, you need a paid one.

This page follows what MoonVane does in its tests. The steps on the iPhone are not yet checked on a real one.

## Turn it on

1. Open Settings (⌘,) and then **Phone**, and turn on **Answer from your phone**.
2. Follow the steps under **Set up** until **The address works** has a tick. MoonVane sees when you have done one:
   - **Get Tailscale** opens its download page, when it isn't installed.
   - **Open Tailscale** opens the page where you allow HTTPS. You do that once for all your devices.
3. Turn on **Keep this computer awake** if you want to leave it. It then doesn't go to sleep by itself while a session works
   or waits for you, also on battery and also overnight. The screen may turn off.

## Pair the phone

A code works once and runs out after two minutes. Press **Pair a phone** again for a new one.

1. Under **Set up**, press **Pair a phone**. It shows a QR code, and a code to type.
2. Scan the QR code with the iPhone's camera and open the page in Safari.
3. In Safari press Share, then **Add to Home Screen**, and add it. If it offers **Open as Web App**, leave that on.
4. Open **MoonVane** from the Home Screen. Pair there and not in Safari, since the two don't share what they remember.
5. Type the code and press **Pair**. The phone now lists your sessions, and stands under **Paired phones** on the
   computer.

![Settings › Phone while a phone is being paired: Tailscale is running and the address works, both with a tick, then a QR code to scan with the iPhone's camera and the code 7QK4-M2XD to type](images/phone-pair.png#gh-dark-mode-only)
![Settings › Phone while a phone is being paired: Tailscale is running and the address works, both with a tick, then a QR code to scan with the iPhone's camera and the code 7QK4-M2XD to type](images/phone-pair-latte.png#gh-light-mode-only)

## Hear when something needs you

Press **Turn on** on the card over the list, and allow notifications when the iPhone asks. After **Not now**, **Turn on
notifications** is at the end of the list.

- One comes for each card that waits while you aren't at MoonVane's window: another window is in front, or the computer is
  locked or untouched for two minutes. None comes in the quiet hours you set under **Needs you & alerts**.
- It names the session, never the command or the question. A tap opens the card.
- To turn them off, use the iPhone's Settings › Notifications › MoonVane.

## Answer and write

- **A card.** Press a row under **Needs you**. Allow or deny an approval, or answer the questions. You are then back on the
  list, where the row has **Undo** until the answer goes. The [Undo window](change-settings.md#choose-how-cards-reach-you)
  sets how long that is.
- **A session.** Press a row under **Sessions** for its latest turn and a field to write in. While Claude works, your
  message waits and goes when the turn ends, also with the phone put away.

Some answers only the computer can give: **Always**, trusting a folder, a coordinator's proposal, a surface with several
picks, and what comes from Azure DevOps or the cloud. You can't start a session from the phone.

## When it can't reach the computer

The phone says **Can't reach** the computer, since when, and keeps showing what it last heard. Check in this order:

1. **The computer sleeps**, or its lid is closed. The sessions stand still too, until it wakes. **Keep this computer awake**
   in Settings › Phone holds off the first, but not a closed lid.
2. **MoonVane isn't open** on it.
3. **Tailscale is off**, on the phone or on the computer. An iPhone runs
   [one VPN at a time](https://tailscale.com/docs/reference/faq/other-vpns), so another one turns it off.

Settings › Phone on the computer says which step has stopped working there.

## If you lose the phone

Open Settings › Phone on the computer and press **Remove** beside the phone. From that moment it can't see or do anything
in MoonVane, and gets no more notifications. Then remove it from your devices in Tailscale too.

Turning off **Answer from your phone** shuts out every phone at once and takes the address away.
