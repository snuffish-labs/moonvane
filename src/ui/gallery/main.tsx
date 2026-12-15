// A page of every component in both modes, for screenshots and /design-review. Not shipped in the app.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../fonts.js";
import "../tokens.css";
import "../spark.css";
import "../components.css";
import "./gallery.css";
import { Button } from "../components/Button.js";
import { Card } from "../components/Card.js";
import { QuestionCard } from "../components/QuestionCard.js";
import { Spark, type Spinner } from "../components/Spark.js";
import { StatusPill } from "../components/StatusPill.js";
import { StatusRing } from "../components/StatusRing.js";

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
