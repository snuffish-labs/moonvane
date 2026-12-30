// Asks a packaged MoonVane App Control for Calculator, in CI on a Mac (.github/workflows/package.yml): `answered` where
// this runs signed as MoonVane, `refused` where it doesn't.

import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppControl } from "../dist/main/other-apps/app-control.js";

const control = new AppControl(
  join(process.env.APP, "Contents", "Helpers", "MoonVane App Control.app"),
  mkdtempSync(join(tmpdir(), "app-control-")),
);
if (process.argv[2] === "refused") {
  await assert.rejects(control.find("Calculator"));
} else {
  const [app] = await control.find("Calculator");
  console.warn(app, await control.allows());
  assert.equal(app.id, "com.apple.calculator");
  assert.equal(app.signer, "apple");
  const [program] = await control.find("/bin/ls");
  assert.equal(program.id, "/bin/ls");
  await control.start(app.path);
  const [open] = await control.find("com.apple.calculator");
  assert.equal(open.running, true);
  const { accessibility } = await control.allows();
  if (accessibility) assert.ok((await control.look(app.path)).parts.length > 0);
  else await assert.rejects(control.look(app.path), /Accessibility isn't allowed/);
}
process.exit(0);
