// node-pty 1.1.0 ships the helper that starts a shell on macOS without its execute bit, and every start then fails.
import { chmodSync, globSync } from "node:fs";

for (const file of globSync("node_modules/node-pty/prebuilds/darwin-*/spawn-helper")) chmodSync(file, 0o755);
