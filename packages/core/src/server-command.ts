// Whether a shell command is one that runs until it is stopped. Claude Code says of a background command only what
// Claude calls it, so a dev server is told from a test run by how it is started (decision 2258).

/** What may stand before a command: variables, and what only runs another. */
const BEFORE = String.raw`(?:(?:\w+=\S*|env|exec|nohup|sudo|npx|bunx|uv run|poetry run|bundle exec|(?:pnpm|yarn) (?:exec|dlx))\s+)*`;

const SERVERS = [
  // A package's script by its usual names, also `dev:web`, and after `--prefix web` or `-w web`.
  String.raw`(?:npm|pnpm|yarn|bun)\s+(?:-\S+\s+(?:[\w./@-]+\s+)??)*(?:run\s+)?(?:dev|start|serve|watch|preview|storybook)(?::[\w:-]+)?(?=\s|$)`,
  String.raw`(?:vite|next|nuxt|nuxi|astro|remix|ng|vue-cli-service|webpack|storybook)\s+(?:dev|serve|start|preview)\b`,
  String.raw`vite(?=\s+[->]|\s*$)`,
  String.raw`(?:nodemon|http-server|live-server|webpack-dev-server|uvicorn|gunicorn|ngrok)\b`,
  String.raw`python3?\s+-m\s+(?:http\.server|uvicorn|flask)\b`,
  String.raw`(?:python3?\s+)?(?:\./)?manage\.py\s+runserver\b`,
  String.raw`flask\s+(?:\S+\s+)*run\b`,
  String.raw`(?:bin/)?rails\s+s(?:erver)?\b`,
  String.raw`php\s+artisan\s+serve\b`,
  String.raw`(?:dotnet|cargo)\s+watch\b`,
  String.raw`docker[ -]compose\s+(?:\S+\s+)*up\b(?!.*\s(?:-d|--detach|--wait)\b)`,
  String.raw`tail\s+(?:\S+\s+)*-[a-zA-Z]*[fF]\b`,
  String.raw`kubectl\s+port-forward\b`,
  // `gh pr checks --watch` ends with the checks.
  String.raw`(?!gh\s|kubectl\s).*\s--watch(?:All)?(?=\s|$)`,
].map((s) => new RegExp(`^${BEFORE}${s}`));

/** What the shell stays for: `npm run dev & npm test` ends with the tests. */
const foregroundOf = (command: string): string =>
  command
    .replace(/\d*>&\d/g, "")
    .replace(/&>/g, ">")
    .replace(/(?<!&)&\s*$/, "")
    .split(/(?<!&)&(?!&)/)
    .at(-1) ?? "";

export const isServer = (command: string): boolean =>
  foregroundOf(command)
    .split(/&&|\|\||[;|\n]/)
    .some((part) => SERVERS.some((server) => server.test(part.trim())));
