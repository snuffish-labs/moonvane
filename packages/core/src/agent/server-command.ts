// Whether a shell command is one that runs until it is stopped. Claude Code says of a background command only what
// Claude calls it, so a dev server is told from a test run by how it is started (decision 2258). What isn't known here
// counts as one that ends: a session that says Idle over its tests is worse than one that says it works over a server.

/** What may stand before a command: variables, and what only runs another. */
const BEFORE =
  /^(?:(?:\w+=\S*|env|exec|nohup|sudo|npx|bunx|uv run|poetry run|bundle exec|(?:pnpm|yarn) (?:exec|dlx))\s+)*/;

/** Flags of a package manager, with the value of those that take one: it can be a folder called `dev`. */
const FLAGS = String.raw`(?:(?:--prefix|--workspace|--filter|--cwd|--dir|-[wFC])\s+\S+\s+|(?!(?:--prefix|--workspace|--filter|--cwd|--dir|-[wFC])\s)-\S+\s+)*`;

const SERVERS = [
  // A package's script by its usual names, also `dev:web`, but not `dev:build`.
  String.raw`(?:npm|pnpm|yarn|bun)\s+${FLAGS}(?:run\s+)?${FLAGS}(?:dev|start|serve|watch|preview|storybook)(?!:\S*(?:build|check|ci|install|lint|once|setup|stop|test))(?::[\w:-]+)?(?=\s|$)`,
  String.raw`(?:vite|next|nuxt|nuxi|astro|remix|ng|vue-cli-service|webpack|storybook)\s+(?:dev|serve|start|preview)\b`,
  String.raw`vite(?=\s+[->]|\s*$)`,
  String.raw`(?:nodemon|http-server|live-server|webpack-dev-server|uvicorn|gunicorn|ngrok)\b`,
  String.raw`python3?\s+-m\s+(?:http\.server|uvicorn|flask)\b`,
  String.raw`(?:python3?\s+)?(?:\./)?manage\.py\s+runserver\b`,
  String.raw`flask\s+(?:\S+\s+)*run\b`,
  String.raw`(?:bin/)?rails\s+s(?:erver)?\b`,
  String.raw`php\s+artisan\s+serve\b`,
  String.raw`(?:dotnet|cargo)\s+watch\b`,
  String.raw`docker[ -]compose\s+(?:(?:-f|-p|--file|--profile|--project-name|--env-file)\s+\S+\s+|-\S+\s+)*up\b(?!.*\s(?:-d|--detach|--wait|--abort-on-container-\w+|--exit-code-from)\b)`,
  String.raw`tail\s+(?!.*--pid)(?:\S+\s+)*-[a-zA-Z]*[fF]\b`,
  String.raw`kubectl\s+port-forward\b`,
  String.raw`(?:ava|esbuild|jest|mocha|node|rollup|sass|tailwindcss|tsc|tsx|vitest|webpack|(?:npm|pnpm|yarn|bun)\s+(?:run|test))\s(?:.*\s)?--watch(?:All)?(?=\s|$)`,
].map((s) => new RegExp(`^${s}`));

/** Ends a pipe at what it looks for, such as `tail -f log | grep -m1 done`. */
const ENDS_PIPE = /^(?:head\b|e?grep\s(?:.*\s)?(?:-\w*[mq]|--max-count|--quiet))/;

/** The command without what it only writes or quotes. */
const bare = (command: string): string =>
  command.replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2(?=\s|$)/g, "").replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""');

/** What the shell stays for: `npm run dev & npm test` ends with the tests. */
const foregroundOf = (command: string): string =>
  command
    .replace(/\d*>&\d/g, "")
    .replace(/&>/g, ">")
    .replace(/(?<!&)&\s*$/, "")
    .split(/(?<!&)&(?!&)/)
    .at(-1) ?? "";

export const isServer = (command: string): boolean =>
  foregroundOf(bare(command))
    .split(/&&|\|\||[;\n]/)
    .map((pipe) => pipe.split("|").map((part) => part.trim().replace(BEFORE, "")))
    .some(
      (parts) =>
        parts.some((part) => SERVERS.some((server) => server.test(part))) &&
        !parts.some((part) => ENDS_PIPE.test(part)),
    );
