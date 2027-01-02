// Main-process AI provider availability and sign-in status checks (plan MP8).
// Pure module without Electron imports so unit tests exercise it directly.

import { sep } from "node:path";
import { type AgyStatus, checkAgyStatus } from "@moonvane/core/antigravity-env";
import { claudePath, isOnPath } from "@moonvane/core/env";
import type { SignIn } from "@moonvane/core/protocol";
import type { ProviderStatus } from "../../shared/ipc.js";

export interface ProviderStatusDeps {
  env: NodeJS.ProcessEnv;
  home: string;
  exists: (path: string) => boolean;
  /** What Claude sessions sign in with, or throws why they can't. */
  signIn: () => SignIn;
  /** Inspects the Antigravity CLI (`agy`); defaults to `checkAgyStatus`. */
  checkAgy?: () => Promise<AgyStatus>;
}

function claudeStatus(deps: ProviderStatusDeps): ProviderStatus {
  const path = claudePath(deps);
  const installed = path.includes(sep) ? deps.exists(path) : isOnPath(path, deps);
  if (!installed) {
    return {
      id: "claude",
      name: "Claude",
      installed: false,
      signedIn: false,
      error: "Claude Code is not installed.",
    };
  }
  try {
    deps.signIn();
    return { id: "claude", name: "Claude", installed: true, signedIn: true };
  } catch (err) {
    return {
      id: "claude",
      name: "Claude",
      installed: true,
      signedIn: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function antigravityStatus(deps: ProviderStatusDeps): Promise<ProviderStatus> {
  try {
    const agy = await (deps.checkAgy ? deps.checkAgy() : checkAgyStatus({ env: deps.env }));
    return {
      id: "antigravity",
      name: "Antigravity",
      installed: agy.installed,
      signedIn: agy.signedIn,
      ...(agy.version ? { version: agy.version } : {}),
      ...(!agy.installed || !agy.signedIn ? { error: agy.detail } : {}),
    };
  } catch (err) {
    return {
      id: "antigravity",
      name: "Antigravity",
      installed: false,
      signedIn: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Checks availability and sign-in status for every known AI session provider. */
export async function providersStatus(deps: ProviderStatusDeps): Promise<ProviderStatus[]> {
  return [claudeStatus(deps), await antigravityStatus(deps)];
}
