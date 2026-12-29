// What a model's id says, on its own so that a page can read it too.

/** `claude-opus-5-5` → `Opus 5.5`; null for an id not shaped like Claude's. */
export function modelName(id: string): string | null {
  const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/.exec(id);
  if (!m?.[1] || !m[2]) return null;
  const family = m[1].charAt(0).toUpperCase() + m[1].slice(1);
  return m[3] ? `${family} ${m[2]}.${m[3]}` : `${family} ${m[2]}`;
}

/** `claude-opus-5-5[1m]` or a dated id → `claude-opus-5-5`, the key Claude Code saves a model's settings under. */
export const modelKey = (id: string) => id.replace(/\[[^\]]*\]$/, "").replace(/-\d{8}$/, "");
