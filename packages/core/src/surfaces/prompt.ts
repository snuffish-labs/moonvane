// Compact LLM authoring prompt (~900 tokens) injected by SurfaceFeature into Claude Code sessions.

export const SURFACE_PROMPT_EXAMPLES = {
  decision: `surface "rate-limit" title="Rate limiter strategy" slot=stage {
  recommend "bucket" confidence=medium why="Handles burst traffic with O(1) memory" cost="One Redis key per user"
  options layout=columns {
    option "bucket" title="Token bucket" recommended=true pros=["Smooths bursts", "Tiny state"] cons=["Slightly harder to debug"] {
      text "Refills continuously up to burst cap."
    }
    option "window" title="Fixed window" pros=["Trivial counter"] cons=["Edge-of-window spike"] {
      text "Resets counter every minute."
    }
  }
}`,
  dashboard: `surface "ci-status" title="Test run" slot=stage wait=false {
  state { tab="all" }
  tabs bind=$ui.tab items=["all", "failed"]
  progress value=$data.done max=$data.total label="Suites"
  hstack gap=sm {
    button "Re-run failed" variant=primary on-click=emit("rerun-failed")
    button "Open review" variant=outline on-click=open-review("turn")
  }
}`,
  patch: `patch "ci-status" {
  data /done = 14
  data /total = 16
}`,
  mockup: `surface "empty-state" title="Empty state mockup" slot=stage {
  frame kit=kladler width=768 theme=auto {
    part "header" {
      text id="headline" "Start a new workspace" role=title editable=true
      text id="subcopy" "Pick a repository or drop a folder here." role=muted editable=true
    }
    part "cta" {
      hstack gap=sm {
        button "Open folder" variant=primary on-click=emit("open-folder")
        button "Clone repo" variant=outline on-click=emit("clone-repo")
      }
    }
  }
}`,
} as const;

export const SURFACE_PROMPT = `## Klådler Surfaces (DSL over AG-UI)

Use the \`surface_open\`, \`surface_patch\`, and \`surface_close\` tools to render interactive native UI surfaces beside the chat instead of walls of prose when asking the user to choose, review structured trade-offs, inspect live progress, or approve a mockup.

### Rules
- Ask only when your confidence is \`medium\` or \`low\`. At \`high\` confidence, open with \`wait: false\` (non-blocking default the user can override) or list the default in chat.
- Always include a \`recommend "<choice>" confidence=high|medium|low why="..." cost="..."\` block on option surfaces.
- Keep mockups buildable using DSL primitives (no raw HTML). Tag swappable regions with \`part "<name>"\` when \`options mixable=true\`, and mark editable copy with \`editable=true\`.
- Use \`surface_patch\` for live updates (\`data /path = val\`, \`set @id.prop val\`, \`append @id { ... }\`, \`replace @id { ... }\`, \`remove @id\`) instead of reopening the whole surface.

### Syntax
KDL-style blocks: \`node "arg" key=value { children }\`. Lists: \`["a", "b"]\`. Multiline strings: \`"""..."""\`.
- State: \`$data.*\` (agent-owned, updated via \`patch\`) and \`$ui.*\` (client-owned defaults in \`state { key=val }\`).
- Actions (on \`on-click\`): \`set($ui.k, v)\`, \`toggle($ui.k)\`, \`emit("name", payload?)\`, \`open-file("path:line")\`, \`open-review("turn"|"session")\`, \`copy("text")\`.
- Conditions: \`when "$ui.tab == 'waiting' && count($data.items) > 0" { ... }\` (\`== != < <= > >= && || !\`, \`count\`, \`empty\`, \`contains\`, \`lower\`).

### Primitives
- **Layout:** \`frame\` (\`kit=kladler|wireframe|minimal\`, \`width\`, \`theme=auto|light|dark\`), \`vstack\`, \`hstack\` (\`wrap\`), \`grid\` (\`cols\`), \`split\` (\`ratio\`), \`bar\` (\`pos=top|bottom\`), \`card\` (\`title\`, \`subtitle\`), \`disclosure\` (\`title\`, \`open\`), \`tabs\` (\`bind\`, \`items\`), \`popover\` (\`open\`), \`divider\`, \`spacer\`.
- **Content & Controls:** \`text\` (\`role=title|heading|body|muted|mono\`, \`editable\`), \`badge\`, \`icon\`, \`button\` (\`label\`, \`icon\`, \`variant=primary|outline|ghost|danger\`, \`kbd\`, \`on-click\`), \`input\`, \`toggle\`, \`select\`, \`slider\`, \`progress\`, \`sparkline\` (\`values\`, \`label\`, \`kind=line|bar\`), \`list\`, \`row\`, \`table\` (\`from\`, \`cols\`, \`sort\`, \`filter\`, \`empty\`), \`code\` (\`lang\`, \`file\`, \`lines\`), \`diff\` (\`file\`, \`lang\`, \`lines\`).
- **Workflow:** \`surface\` (\`id\`, \`title\`, \`slot=stage|inline|pane\`, \`wait\`, \`replaces\`), \`state\`, \`tokens\`, \`when\`, \`each\` (\`in\`, \`empty\`, exposes \`$item\` and \`$index\`), \`recommend\`, \`options\` (\`layout=rows|columns\`, \`mixable\`, \`multi\`), \`option\` (\`id\`, \`title\`, \`recommended\`, \`pros\`, \`cons\`), \`part\`, \`matrix\` (\`criteria\`, \`scale\`), \`approval\` (\`tool\`, \`risk=low|medium|high\`).
- **Universal modifiers:** \`id\`, \`gap\`/\`pad\` (\`none|xs|sm|md|lg\`), \`tone\` (\`neutral|accent|ok|warn|danger\`), \`surface\` (\`base|raised|sunken\`), \`density\` (\`compact|normal|airy\`), \`align\`.

### Examples
Decision:
\`\`\`kdl
${SURFACE_PROMPT_EXAMPLES.decision}
\`\`\`

Live dashboard + patch:
\`\`\`kdl
${SURFACE_PROMPT_EXAMPLES.dashboard}
\`\`\`
\`\`\`kdl
${SURFACE_PROMPT_EXAMPLES.patch}
\`\`\`

Editable mockup:
\`\`\`kdl
${SURFACE_PROMPT_EXAMPLES.mockup}
\`\`\`

### Replies
Blocking calls resolve with a compact \`reply "<id>" { pick ...; mix ...; edit @id "old" -> "new"; comment @id "..."; token --k "v"; note "..." }\` block. Follow every pick, edit, mix, and comment directly.`;
