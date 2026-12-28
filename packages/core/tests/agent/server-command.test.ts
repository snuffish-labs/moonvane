import { expect, it } from "vitest";
import { isServer } from "../../src/agent/server-command.js";

it.each([
  "npm run dev",
  "npm start",
  "npm --prefix web run dev:api -- --port 4000",
  "npm -w web run dev",
  "pnpm dev",
  "cd web && PORT=3000 npx vite --port 3000",
  "npm run build && npm run preview > /tmp/log 2>&1",
  "vite",
  "npm --prefix web run dev",
  "npm run dev:web",
  'cd "my app" && npm start',
  "tail -f server.log | grep error",
  "vite &> /tmp/log",
  "npm run dev -w api & npm run dev -w web",
  "next dev",
  "npx vitest --watch",
  "tsc -p . --watch",
  "dotnet watch run",
  "python3 -m http.server 8000",
  "docker compose -f dev.yml up",
  "tail -f server.log",
])("knows that %s runs until it is stopped", (command) => {
  expect(isServer(command)).toBe(true);
});

it.each([
  "npm test",
  "timeout 600 gh pr checks 12 --watch",
  "GH_TOKEN=x gh pr checks 12 --watch",
  "docker compose up --exit-code-from tests",
  "docker compose up --abort-on-container-exit",
  "docker compose run web up",
  "npm --prefix dev run build",
  "pnpm --filter storybook build",
  "npm run dev:build",
  "npm run start:ci",
  "cat <<'EOF' > a.sh\nnpm run dev\nEOF\nnpm test",
  'git commit -m "Say how\nnpm run dev\nworks"',
  "tail --pid=123 -f build.log",
  "tail -f build.log | grep -m1 done",
  "npm run dev & npm test",
  "npm run dev > /tmp/log 2>&1 & sleep 3; curl -s localhost:5173",
  "npm run check",
  "npm run build",
  "npm run start-checks",
  "vite build",
  "npx vitest run --config vite.dev.config.ts",
  "jest --watch=false",
  "gh pr checks 12 --watch",
  "timeout 20 npm run dev",
  'grep -rn "npm run dev" docs',
  "docker compose up -d && npm test",
  "until curl -s localhost:3000; do sleep 1; done",
  "tail -n 20 server.log",
])("takes %s for one that ends", (command) => {
  expect(isServer(command)).toBe(false);
});
