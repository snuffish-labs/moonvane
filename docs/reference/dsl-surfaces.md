# DSL surfaces

The primitives, actions, AG-UI events, tools, storage files and reply format for Klådler's native DSL surfaces
([decision 0033](../decisions/0033-agui-dsl-surfaces.md)). Sources: `packages/dsl/src/schema.ts`,
`packages/dsl/src/reply.ts`, `packages/core/src/surfaces/agui-events.ts`, `packages/core/src/surfaces/feature.ts` and
`packages/core/src/surfaces/history-store.ts`.

`tests/dsl-reference.test.ts` fails when `packages/dsl/src/schema.ts` adds or removes a primitive or action verb that
this page doesn't match.

## Primitives

Every primitive accepts the universal modifiers `id`, `gap` (`none`, `xs`, `sm`, `md`, `lg`), `pad` (`none`, `xs`,
`sm`, `md`, `lg`), `tone` (`neutral`, `accent`, `ok`, `warn`, `danger`), `surface` (`base`, `raised`, `sunken`),
`density` (`compact`, `normal`, `airy`), `align` (`start`, `center`, `end`, `stretch`) and `editable` (boolean).

### Layout and mockup chrome

| Primitive | Props | Notes |
| --- | --- | --- |
| `frame` | `kit` (`kladler`, `wireframe`, `minimal`), `width`, `theme` (`auto`, `light`, `dark`) | Device or mockup container; toolbar adds Fit/360/768/1200 viewport and Mocha/Latte toggles. |
| `vstack` | | Vertical stack. |
| `hstack` | `wrap` | Horizontal stack. |
| `grid` | `cols` | Multi-column CSS grid (clamped to 1 to 6 columns). |
| `split` | `ratio` | Two-column split container. |
| `bar` | `pos` (`top`, `bottom`) | Toolbar strip inside a frame or card. |
| `card` | `title`, `subtitle` | Titled surface box; supports double-click title editing when `editable=true`. |
| `tabs` | `bind`, `items` | Leaf. Bound to a `$ui.*` variable. |
| `popover` | `open`, `align` | Conditional overlay panel. |
| `divider` | | Leaf. Horizontal rule. |
| `spacer` | | Leaf. Flexible gap inside `hstack` or `bar`. |

### Content and interactive controls

| Primitive | Props | Notes |
| --- | --- | --- |
| `text` | `role` (`title`, `heading`, `body`, `muted`, `mono`), `value` | Leaf. Supports double-click copy editing when `editable=true`. |
| `badge` | `label`, `value` | Leaf. Compact status tag. |
| `icon` | `name` | Leaf. Named glyph from Klådler's surface icon set. |
| `button` | `label`, `icon`, `variant` (`primary`, `outline`, `ghost`, `danger`), `kbd`, `tooltip`, `disabled`, `on-click` | Leaf. Supports double-click label editing when `editable=true`. |
| `input` | `bind`, `label`, `placeholder`, `multiline` | Leaf. Text field bound to `$ui.*`. |
| `toggle` | `bind`, `label` | Leaf. Boolean switch bound to `$ui.*`. |
| `select` | `bind`, `label`, `options` | Leaf. Select dropdown bound to `$ui.*`. |
| `slider` | `bind`, `label`, `min`, `max`, `step` | Leaf. Numeric range bound to `$ui.*`. |
| `progress` | `value`, `max`, `label` | Leaf. Progress bar. |
| `list` | `empty` | Vertical list container with empty fallback text. |
| `row` | `title`, `subtitle`, `icon`, `badge`, `kbd`, `on-click` | List row; clickable when `on-click` is set. |
| `code` | `lang`, `file`, `lines` | Leaf. Shiki-highlighted code block; `lines=true` enables click and Shift-click line-range comments (`@id:start-end`). |
| `diff` | `file`, `lang`, `lines` | Leaf. Unified diff block with Shiki highlighting and line-range comments. |
| `table` | `from`, `cols`, `sort`, `filter`, `empty`, `limit` | Leaf. Sortable, filterable table bound to `$data.*` arrays (capped at 500 rows). |
| `disclosure` | `title`, `open` | Collapsible `<details>` section. |
| `sparkline` | `values`, `label`, `min`, `max`, `kind` (`line`, `bar`) | Leaf. Compact SVG trend line or bar chart over numeric arrays. |

### Workflow and reactivity

| Primitive | Props | Notes |
| --- | --- | --- |
| `surface` | `title`, `slot` (`stage`, `inline`, `pane`), `wait`, `replaces` | Root node. `replaces` links to a previous surface id to enable the `Previous`, `Current` and `Diff` switcher, and carries over the user's last reply to it (see [Revisions](#slots-persistence-and-replies)). |
| `state` | freeform key/value pairs | Declares default `$ui.*` state owned by the renderer. |
| `tokens` | freeform `--token "value"` entries | Scoped Mocka CSS variable overrides on the surface root. |
| `when` | `expr` | Renders children when `expr` evaluates truthy against `$data`, `$ui`, `$item` and `$index`. |
| `each` | `in`, `from`, `empty`, `limit` | Repeats children over an array (capped at 500 items), binding `$item` and `$index` per iteration. |
| `recommend` | `choice`, `confidence` (`high`, `medium`, `low`), `why`, `cost` | Leaf. Recommendation banner; `⇧R` accepts the recommended choice on blocking surfaces. |
| `options` | `layout` (`rows`, `columns`), `mixable`, `multi` | Choice group with `1` to `9` hotkeys and optional `part` mixing. |
| `option` | `title`, `recommended`, `pros`, `cons` | Single option inside `options`. |
| `part` | `name` | Named region inside an `option` that can be mixed across options when `mixable=true`. |
| `matrix` | `criteria`, `scale` | Leaf. Criteria rating table across options. |
| `approval` | `tool`, `risk` (`low`, `medium`, `high`) | Approval framing container for tool confirmation surfaces. |

## Actions and expressions

Action props (`on-click`) accept calls from `ACTION_VERBS` in `packages/dsl/src/schema.ts`:

| Action | Arguments | Effect |
| --- | --- | --- |
| `set` | `$ui.<key>`, value | Updates a client-owned `$ui` field. |
| `toggle` | `$ui.<key>` | Flips a boolean `$ui` field. |
| `emit` | `name`, optional payload | Sends an action back to Claude (immediately on non-blocking surfaces, or as the blocking reply). |
| `open-file` | `"path"` or `"path:line"` | Opens the file in the user's editor through the host bridge: a relative path inside the session's folder, an absolute path anywhere on the disk. |
| `open-review` | `"turn"` or `"session"` | Switches the session to the Review tab. |
| `copy` | `"text"` | Copies the string to the clipboard. |

`when` expressions (`packages/dsl/src/expr.ts`) support `==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`, and the
helpers `count()`, `empty()`, `contains()` and `lower()`. Variable roots are `$data.*` (agent-owned), `$ui.*`
(client-owned), `$item` and `$index` (inside `each`).

## Tools, patches and AG-UI events

`createSurfaceFeature` (`packages/core/src/surfaces/feature.ts`) registers three in-process MCP tools:

| Tool | Role |
| --- | --- |
| `surface_open` | Parses and validates a `surface` block, emits `kladler.surface.open` and blocks when `wait` is true. |
| `surface_patch` | Applies a `patch` block (`data /path = val`, `set @id.prop val`, `append @id { ... }`, `replace @id { ... }`, `remove @id`) and emits `kladler.surface.patch` and RFC-6902 `STATE_DELTA`. |
| `surface_close` | Closes an open surface and emits `kladler.surface.close`. |

Custom AG-UI event names live in `packages/core/src/surfaces/agui-events.ts`: `kladler.surface.open`,
`kladler.surface.patch`, `kladler.surface.close`, `kladler.surface.snapshot`, `kladler.surface.reply` and
`kladler.surface.action`.

## Slots, persistence and replies

- **Slots.** `stage` and `pane` surfaces render in `SurfaceStage` beside the chat (`src/renderer/session/SurfaceStage.tsx`).
  `inline` surfaces anchor inside `ChatLog` (`src/renderer/chat/ChatColumn.tsx`) and collapse into expandable answered
  pills once resolved.
- **Revisions.** When Claude opens a surface whose `replaces` names another id, `SurfaceBroker.open` adds the user's
  last reply to the old one as `previousReply` on its `SurfaceSnapshotItem`. After `--resume`, `rehydrate` parses each
  stored reply again from its `replyDsl`, so this works across restarts. A surface reopened under its own id carries
  no reply. `SurfaceRenderer` then starts the draft with that reply's token changes for tokens the new surface still
  declares at another value, and lists its comments, copy edits, note and carried token changes above the surface.
  Each comment and edit shows what the revision did to its element or anything inside it: Changed, Removed or Not
  changed. Reset tokens drops the carried token changes. History's read-only replay shows neither.
- **Persistence.** `SessionHub` appends surface snapshots and outcomes to `~/.kladler/surfaces/<sessionId>.jsonl`
  (override with `KLADLER_SURFACES_DIR`, `packages/core/src/surfaces/history-store.ts`). Reopening a session rehydrates
  closed surface history; History (`src/renderer/history/HistoryView.tsx`) replays recorded surfaces in read-only mode.
- **Reply DSL.** Blocking replies serialize with `serializeReply` (`packages/dsl/src/reply.ts`) into a `reply "<id>"`
  block carrying `pick`, `mix`, `field`, `edit @id "old" -> "new"`, `pin`, `comment @id "..."`,
  `comment @id:start-end "..."`, `token --name "value"`, `action` and `note`.
