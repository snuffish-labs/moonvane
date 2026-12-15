// A page of every component in both modes, for screenshots and /design-review. Not shipped in the app.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../fonts.js";
import "../tokens.css";
import "../spark.css";
import "../components.css";
import "../../renderer/chat/chat.css";
import "./gallery.css";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { ClaudeTurn } from "../../renderer/chat/ClaudeTurn.js";
import { ReplyMarkdown } from "../../renderer/chat/Markdown.js";
import { toolResults } from "../../renderer/chat/turn.js";
import { Button } from "../components/Button.js";
import { Card } from "../components/Card.js";
import { Comment, DraftComment } from "../components/Comment.js";
import { Code, DiffLine, FileRow } from "../components/Diff.js";
import { Pane } from "../components/Pane.js";
import { QuestionCard } from "../components/QuestionCard.js";
import { SessionRow } from "../components/SessionRow.js";
import { Spark, type Spinner } from "../components/Spark.js";
import { StatusPill } from "../components/StatusPill.js";
import { StatusRing } from "../components/StatusRing.js";

const reply = [
  "## The chat's text",
  "",
  "Claude's reply as **Markdown**, with `inline code`, a [link](https://example.com) and a list:",
  "",
  "1. Parse the whole text on each update",
  "2. Keep raw <b>HTML</b> as text",
  "",
  "> A quote stays quiet.",
  "",
  "```ts",
  "export function staysInWindow(url: string): boolean {",
  '  return new URL(url).protocol === "app:";',
  "}",
  "```",
  "",
  "```md",
  "---",
  "name: explain",
  "---",
  "",
  "# Map a code area",
  "",
  "Read the **whole** folder first.",
  "```",
].join("\n");

const tool = (id: string, name: string, input: Record<string, unknown>): MessagePart => ({
  type: "tool-call",
  id,
  name,
  arguments: JSON.stringify(input),
  input,
  state: "input-complete",
});
const turn: UIMessage = {
  id: "turn",
  role: "assistant",
  parts: [
    { type: "thinking", content: "The page needs its own origin before the Live frame can trust it." },
    { type: "text", content: "I'll read the shell first." },
    tool("r1", "Read", { file_path: "src/shell.ts" }),
    tool("r2", "Read", { file_path: "src/main.ts" }),
    tool("b1", "Bash", { command: "npm test -- tests/shell.test.ts" }),
    tool("b2", "Bash", { command: "npm run lint" }),
    tool("g1", "Grep", { pattern: "staysInWindow" }),
    { type: "text", content: "Both checks pass. `staysInWindow` now compares **protocol and host**." },
  ],
};
const turnResults = toolResults([
  {
    id: "results",
    role: "assistant",
    parts: [
      { type: "tool-result", toolCallId: "r1", content: "", state: "complete" },
      { type: "tool-result", toolCallId: "r2", content: "", state: "complete" },
      { type: "tool-result", toolCallId: "b1", content: "", state: "error" },
    ],
  },
]);

const spinners: { spinner: Spinner; name: string; use: string }[] = [
  { spinner: "none", name: "Still", use: "Icon, idle" },
  { spinner: "twinkle", name: "Twinkle", use: "Working" },
  { spinner: "orbit", name: "Orbit", use: "Working, 12–16px" },
  { spinner: "breathe", name: "Breathe", use: "Launch" },
  { spinner: "ripple", name: "Ripple", use: "Card arrived" },
];

function Theme({ mode }: { mode: "mocha" | "latte" }) {
  return (
    <section className="gallery-theme" data-theme={mode}>
      <h2 className="gallery-caps">{mode.toUpperCase()} · THE SPARK</h2>
      <div className="gallery-row">
        {spinners.map(({ spinner, name, use }) => (
          <figure key={spinner} className="gallery-tile">
            <Spark size={64} spinner={spinner} label={`${name} spinner`} />
            <figcaption>{name}</figcaption>
            <span className="gallery-sizes">
              {[12, 14, 16, 20].map((size) => (
                <Spark key={size} size={size} spinner={spinner} />
              ))}
            </span>
            <span className="gallery-caps">{use}</span>
          </figure>
        ))}
      </div>
      <h2 className="gallery-caps">BUTTONS</h2>
      <div className="gallery-row">
        <Button variant="primary" kbd="⌘↵">
          Answer
        </Button>
        <Button variant="secondary">Skip</Button>
        <Button variant="quiet" kbd="⌘K">
          Search
        </Button>
        <Button variant="primary" disabled>
          Answer
        </Button>
        <Button variant="secondary" disabled>
          Skip
        </Button>
      </div>
      <h2 className="gallery-caps">STATUS RINGS AND PILLS</h2>
      <div className="gallery-row gallery-sizes">
        {(["idle", "waiting", "working", "done"] as const).map((state) =>
          ([12, 14, 16] as const).map((size) => <StatusRing key={`${state}${size}`} state={state} size={size} />),
        )}
        <StatusPill state="waiting" count={2} />
        <StatusPill state="working" />
        <StatusPill state="done" />
        <StatusPill state="error" />
      </div>
      <h2 className="gallery-caps">CARDS</h2>
      <div className="gallery-cards">
        <Card label="TOOL · Edit src/ui/tokens.css" ring="done">
          <p className="gallery-text">Card body text on the raised surface.</p>
        </Card>
        <QuestionCard
          session="kladler"
          question="Which part of step 1 should come next?"
          options={[
            { label: "Base components (recommended)", description: "Buttons, cards and status marks" },
            { label: "Icon assets", description: "The Dock and menu-bar images" },
          ]}
          onAnswer={() => undefined}
          onSkip={() => undefined}
        />
        <QuestionCard
          session="kladler"
          question="Done already"
          options={[]}
          answered="Base components (recommended)"
          onAnswer={() => undefined}
          onSkip={() => undefined}
        />
      </div>
      <h2 className="gallery-caps">SESSIONS</h2>
      <div>
        <SessionRow
          name="kladler"
          state="waiting"
          status="Question"
          age="2m"
          path="~/src/kladler"
          selected
          index={1}
          onSelect={() => undefined}
        />
        <SessionRow
          name="visual-companion"
          state="working"
          status="Working"
          age="40s"
          path="~/src/visual-companion"
          selected={false}
          index={2}
          onSelect={() => undefined}
        />
        <SessionRow
          name="dotfiles"
          state="idle"
          status="Idle"
          age="3h"
          path="~/dotfiles"
          selected={false}
          onSelect={() => undefined}
        />
      </div>
      <h2 className="gallery-caps">PANE</h2>
      <Pane
        title="Spark spinners"
        meta="3 steps · 2 topics"
        contract="v1"
        actions={<Button variant="quiet">Draw</Button>}
      >
        <Card label="SCREEN">
          <p className="gallery-text">A screen on the stage.</p>
        </Card>
      </Pane>
      <h2 className="gallery-caps">REVIEW</h2>
      <div className="gallery-cards">
        <div>
          <FileRow
            status="M"
            name="src/ui/tokens.css"
            adds={12}
            dels={3}
            viewed={false}
            changed
            onToggleViewed={() => undefined}
          />
          <FileRow
            status="A"
            name="src/ui/components/Spark.tsx"
            adds={58}
            dels={0}
            viewed
            changed={false}
            onToggleViewed={() => undefined}
          />
        </div>
        <div>
          <DiffLine kind="ctx" oldNo={11} newNo={11}>
            <Code kind="keyword">export</Code> <Code kind="keyword">function</Code> Spark(
            <Code kind="punct">{"{"}</Code> size <Code kind="punct">{"}"}</Code>)
          </DiffLine>
          <DiffLine kind="del" oldNo={12}>
            {"  "}
            <Code kind="keyword">return</Code> <Code kind="tag">{"<svg"}</Code> <Code kind="attr">width</Code>=
            <Code kind="string">"16"</Code>
          </DiffLine>
          <DiffLine kind="add" newNo={12}>
            {"  "}
            <Code kind="keyword">return</Code> <Code kind="component">{"<Spark"}</Code> <Code kind="attr">size</Code>=
            <Code kind="punct">{"{"}</Code>
            <Code kind="number">16</Code>
            <Code kind="punct">{"}"}</Code>
          </DiffLine>
          <DiffLine kind="ctx" oldNo={13} newNo={13}>
            <Code kind="comment">{"// the moon circles once per two cycles"}</Code>
          </DiffLine>
        </div>
        <Comment author="anna" when="10m">
          Should Orbit run at 12px only?
        </Comment>
        <DraftComment onAdd={() => undefined} onEdit={() => undefined} onDiscard={() => undefined}>
          Orbit covers 12 and 16px; 14px rows use Twinkle, as DESIGN.md says.
        </DraftComment>
      </div>
      <h2 className="gallery-caps">CHAT TEXT</h2>
      <div className="gallery-chat">
        <ReplyMarkdown source={reply} />
      </div>
      <h2 className="gallery-caps">CLAUDE'S TURN</h2>
      <div className="gallery-chat">
        <ClaudeTurn message={turn} results={turnResults} live replies={new Set(["turn:7"])} />
      </div>
    </section>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("The gallery page has no #root");
createRoot(root).render(
  <StrictMode>
    <main className="gallery">
      <Theme mode="mocha" />
      <Theme mode="latte" />
    </main>
  </StrictMode>,
);
