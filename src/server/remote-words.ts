// The words of `moonvane --remote-control`, which the shell and its full-screen view share.

/** Each word, as you type it, and what it does. docs/reference/server-command.md lists the same. */
export const REMOTE_WORDS: readonly (readonly [typed: string, does: string])[] = [
  ["status", "How the server and its sessions are doing"],
  ["start <repository> <task>", "Start a session on a branch of its own"],
  ["stop <session>", "Stop one after its turn, by its number or name"],
  ["pause", "Stop Claude where it works, and start nothing new"],
  ["resume", "Go on after a pause"],
  ["limits [at-once 3] [hours 8] [plan 80]", "How much goes on at once, without you, and of your plan"],
  ["alerts [sessions on|off] [server on|off]", "Which alerts go to your iPhone"],
  ["clone <address>", "Put a repository on the server"],
  ["delete <repository> [--yes]", "Delete one there, with its worktrees. It says first what is only there"],
  ["trusted", "The repositories whose settings load without asking"],
  ["forget <repository>", "Have its new sessions ask again before they load its settings"],
  ["view <word>", "The full-screen view, opened on a word such as logs or clone"],
  ["check", "How each part of the server is, and how to mend it"],
  ["logs", "The last 200 lines the service logged"],
  ["setup", "Put MoonVane on this server, or do so again"],
  ["update [--now]", "Get the newest release, once the sessions that work are done"],
  ["sign-in <account>", "Sign the server in to claude, github or azure"],
  ["sign-out <account>", "Sign the server out of one of them"],
  ["pair", "Let your iPhone reach the server, over Tailscale"],
  ["phones", "The phones that may reach it, and when each was here last"],
  ["unpair <phone>", "Take one off, by its number or name. It can do nothing from then on"],
  ["commits-as <name> <email>", "Who the sessions' commits are made by"],
  ["remove [--yes]", "Take MoonVane off this server. What the sessions made stays"],
  ["serve", "Run the sessions. systemd starts this, with its sockets"],
];
