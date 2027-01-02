// Shared provider display names, default-provider resolution, and compact --info-surface pill (MP9, Direction E).

import { isProviderId, type ProviderId } from "@moonvane/core/protocol";
import "./provider-badge.css";

const PROVIDER_NAMES: Record<ProviderId, string> = {
  claude: "Claude",
  antigravity: "Antigravity",
};

/** Display name for a provider backend ("Claude" or "Antigravity"); absent defaults to Claude. */
export function providerName(provider?: ProviderId): string {
  return PROVIDER_NAMES[provider ?? "claude"];
}

/** Normalizes an optional provider id to its concrete backend ("claude" when absent). */
export function providerOf(provider: ProviderId | undefined): ProviderId {
  return provider ?? "claude";
}

/** Safely reads `defaultProvider` from Settings even before the field is added to `Settings`. */
export function defaultProviderOf(settings: unknown): ProviderId {
  if (typeof settings === "object" && settings !== null && "defaultProvider" in settings) {
    const candidate = (settings as { defaultProvider?: unknown }).defaultProvider;
    if (isProviderId(candidate)) return candidate;
  }
  return "claude";
}

/** True when two or more distinct providers are present across the listed sessions. */
export function hasMultipleProviders(providers: readonly (ProviderId | undefined)[]): boolean {
  return new Set(providers.map(providerOf)).size > 1;
}

/** A model choice shown under a provider section in New session's grouped Model menu. */
export type ProviderModelChoice = {
  value: string | null;
  label: string;
  note: string;
};

type ProviderStatusEntry = {
  id?: unknown;
  models?: unknown;
};

function firstString(a: unknown, b: unknown): string | null {
  if (typeof a === "string") return a;
  return typeof b === "string" ? b : null;
}

function parseModelItem(item: unknown): ProviderModelChoice | null {
  if (typeof item !== "object" || item === null) return null;
  const rec = item as {
    value?: unknown;
    displayName?: unknown;
    label?: unknown;
    description?: unknown;
    note?: unknown;
  };
  const value = rec.value === null || typeof rec.value === "string" ? rec.value : undefined;
  const label = firstString(rec.displayName, rec.label);
  if (value === undefined || !label) return null;
  return { value, label, note: firstString(rec.description, rec.note) ?? "" };
}

function parseModels(raw: unknown): ProviderModelChoice[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out = raw.map(parseModelItem).filter((m): m is ProviderModelChoice => m !== null);
  return out.length > 0 ? out : null;
}

/** Reads optional per-provider model lists from `bridge.providers.status()` when available. */
export async function readProviderModels(
  hostBridge: unknown,
): Promise<Partial<Record<ProviderId, readonly ProviderModelChoice[]>>> {
  if (typeof hostBridge !== "object" || hostBridge === null || !("providers" in hostBridge)) return {};
  const providers = (hostBridge as { providers?: { status?: () => Promise<unknown> } }).providers;
  if (typeof providers?.status !== "function") return {};
  const list = await providers.status();
  if (!Array.isArray(list)) return {};
  const result: Partial<Record<ProviderId, readonly ProviderModelChoice[]>> = {};
  for (const entry of list as ProviderStatusEntry[]) {
    if (!isProviderId(entry?.id)) continue;
    const parsed = parseModels(entry.models);
    if (parsed) result[entry.id] = parsed;
  }
  return result;
}

/**
 * Calls `bridge.start(...)` forwarding optional `provider` as the 9th argument once the IPC bridge accepts it,
 * while preserving exact argument arity when `provider` is omitted.
 */
export function startWithProvider<T extends (...args: never[]) => Promise<string>>(
  start: T,
  args: Parameters<T>,
  provider: ProviderId | undefined,
): Promise<string> {
  if (provider === undefined) return start(...args);
  const extended = start as unknown as (...all: unknown[]) => Promise<string>;
  // Pad up to index 7 (worktreeBase) so `provider` always lands at index 8.
  const padded: unknown[] = [...args];
  while (padded.length < 8) padded.push(undefined);
  padded[8] = provider;
  return extended(...padded);
}

/** Compact `--info-surface` pill naming a non-default provider. */
export function ProviderBadge({ provider }: { provider: ProviderId }) {
  return (
    <span className="kd-provider-badge" data-provider={provider}>
      {providerName(provider)}
    </span>
  );
}
