// A page of every component in both modes, for screenshots and /design-review. Not shipped in the app.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../fonts.js";
import "../tokens.css";
import "../spark.css";
import "./gallery.css";
import { Spark, type Spinner } from "../components/Spark.js";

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
