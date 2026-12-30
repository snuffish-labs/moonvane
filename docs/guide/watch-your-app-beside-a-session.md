# Watch your app beside a session

MoonVane shows the web app you are building beside the chat, and Claude can use the same page to check what it changed.
You need a project whose app runs on this computer. For a program that is no web app, [let Claude use another
app](let-claude-use-another-app.md).

![A session with the running app beside its chat: the page of a shop's refunds, its address and screen size above it, and a foot that says "Claude clicks Refund 228.97"](images/running-app.png#gh-dark-mode-only)
![A session with the running app beside its chat: the page of a shop's refunds, its address and screen size above it, and a foot that says "Claude clicks Refund 228.97"](images/running-app-latte.png#gh-light-mode-only)

## Start it

1. Press **App** in the title bar, beside **Review** (⇧⌘L). A pull request's review and a coordinator have no app.
2. Pick a server and press **Start**. The list comes from `.claude/launch.json` in the project, the file Claude Desktop
   uses too. When there is none, press **Ask Claude to set it up**: that sends Claude a message that asks it to write one.
3. Read what the server writes while it starts. The page opens by itself once the server answers.

Press **App** or ⇧⌘L again to put it away. The server and the page stay as they are. **Stop**, beside the tabs, ends
what MoonVane runs for the session.

## Use the page

- Click and type in it as in a browser. MoonVane's own keys work from inside it.
- **Back** and **Reload** stand before the address. Type another address to go there.
- **Fit**, **Phone**, **Tablet** and **Desktop** say how wide the page is laid out. One that doesn't fit is drawn smaller.
- **Servers** shows the list again, to start or stop another one.

Only addresses on this computer open there. A link that leads elsewhere says where it wanted to go, with **Open in the
browser**. The page has cookies and sign-ins of its own, apart from your browser's.

## Let Claude check its work

Ask for it in your message, such as "Change the button and check it in the app". Claude then looks at the page, clicks,
fills in fields and reads the console, the requests and what the servers wrote. The foot says what it does, and a ring
shows where.

| Claude wants to | Asks you |
| --- | --- |
| Look at the page or read its console, or stop a server | No |
| Click, type or go to an address | Yes, with each step in words on the card |
| Start a server | Yes, with the whole command on the card |

**Always** on a card lets later calls go without one, as for [any other tool](start-a-session.md#modes). For a server it
covers that one command.

Claude works in the page while you look at something else, and leaves the keyboard with you. **Stop** in the message box
ends the steps that are left.

## When it doesn't open

- **The server ended.** The app says why over the last lines it wrote, with **Start again**.
- **Nothing answers at the address.** Press **Start** with the server's name, or **Try again**.
- **The file is wrong.** The app says what is wrong in it. **Ask Claude to fix it** sends that to Claude.
