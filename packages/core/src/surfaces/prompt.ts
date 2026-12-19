// Compact LLM authoring prompt (~900 tokens) injected by SurfaceFeature into Claude Code sessions.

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
- **Layout:** \`frame\` (\`kit=kladler|wireframe|minimal\`, \`width\`, \`theme=auto|light|dark\`), \`vstack\`, \`hstack\` (\`wrap\`), \`grid\` (\`cols\`), \`split\` (\`ratio\`), \`bar\` (\`pos=top|bottom\`), \`card\` (\`title\`, \`subtitle\`), \`tabs\` (\`bind\`, \`items\`), \`popover\` (\`open\`), \`divider\`, \`spacer\`.
- **Content & Controls:** \`text\` (\`role=title|heading|body|muted|mono\`, \`editable\`), \`badge\`, \`icon\`, \`button\` (\`label\`, \`icon\`, \`variant=primary|outline|ghost|danger\`, \`kbd\`, \`on-click\`), \`input\`, \`toggle\`, \`select\`, \`slider\`, \`progress\`, \`list\`, \`row\`, \`code\` (\`lang\`), \`diff\` (\`file\`).
- **Workflow:** \`surface\` (\`id\`, \`title\`, \`slot=stage|inline|pane\`, \`wait\`, \`replaces\`), \`state\`, \`tokens\`, \`when\`, \`recommend\`, \`options\` (\`layout=rows|columns\`, \`mixable\`, \`multi\`), \`option\` (\`id\`, \`title\`, \`recommended\`, \`pros\`, \`cons\`), \`part\`, \`matrix\` (\`criteria\`, \`scale\`), \`approval\` (\`tool\`, \`risk=low|medium|high\`).
- **Universal modifiers:** \`id\`, \`gap\`/\`pad\` (\`none|xs|sm|md|lg\`), \`tone\` (\`neutral|accent|ok|warn|danger\`), \`surface\` (\`base|raised|sunken\`), \`density\` (\`compact|normal|airy\`), \`align\`.

### Replies
Blocking calls resolve with a compact \`reply "<id>" { pick ...; mix ...; edit @id "old" -> "new"; comment @id "..."; token --k "v"; note "..." }\` block. Follow every pick, edit, mix, and comment directly.`;
