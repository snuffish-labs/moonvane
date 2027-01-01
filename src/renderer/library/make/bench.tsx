// The bench a template's draft is made on (plan LB11): its picture, its steps, its source and what it asks for.

import { NO_MACROS, parseAndValidateSurface, printedData } from "@moonvane/dsl";
import { useMemo, useState } from "react";
import type { TemplateDraftsBridge } from "../../../shared/ipc.js";
import type { TemplateDraft } from "../../../shared/templates.js";
import { Button } from "../../../ui/components/Button.js";
import { Drawn } from "../Drawn.js";
import { type Drew, draftTitle, isBlank } from "../read-drafts.js";
import { type Mistake, mistakesIn } from "../shelves.js";
import { SourceField } from "./SourceField.js";
import { StepLines, ViewSteps } from "./Steps.js";
import { triedWith } from "./TryWith.js";
import { useSource } from "./use-source.js";
import { asksFor } from "./words.js";

const isWhole = (text: string) => mistakesIn(text).length === 0;

/** A source's surface, and the example data in it. */
function read(source: string) {
  const { surface } = parseAndValidateSurface(source);
  try {
    return { surface, data: printedData(source) };
  } catch {
    // The picture says that its example data can't be read.
    return { surface, data: {} };
  }
}

/** A draft on the bench: its source as you have it here, and what follows from that. */
export function useBench(
  drafts: TemplateDraftsBridge,
  draft: TemplateDraft,
  /** What it has drawn; undefined until it is read. */
  drew: Drew | undefined,
  notice: (text: string) => void,
  /** You look at it: a source you left half right is no longer the one to put back. */
  shown = true,
) {
  const drawn = drew && "dsl" in drew ? drew : null;
  const source = useSource(drafts, draft.id, drawn?.dsl, isWhole, notice, shown);
  const { text } = source;
  const empty = text.trim() === "";
  const mistakes = useMemo(() => (empty ? [] : mistakesIn(text)), [text, empty]);
  // The picture keeps the last text that could be drawn, so it doesn't go away with each letter of a word half written.
  const [good, setGood] = useState<string | null>(null);
  if (!empty && mistakes.length === 0 && good !== text) setGood(text);
  const { surface, data } = useMemo(() => read(text), [text]);
  const [set, setSet] = useState<string | null>(null);
  const saves = surface !== null && mistakes.length === 0 && !empty;
  return {
    ...{ draft, drawn, source, empty, mistakes, good, data, set, setSet },
    failed: drew && "error" in drew ? drew.error : null,
    /** What Name and save takes; null while there is nothing to save, or a mistake in it. */
    surface: saves ? surface : null,
  };
}
export type Bench = ReturnType<typeof useBench>;

export type Side = "picture" | "steps" | "source" | "asks";

/** One side of the bench in its picture's place, or beside it. */
export function BenchSide(props: {
  side: Exclude<Side, "picture">;
  bench: Bench;
  /** Steps has its strip over its lines: the stage has one of its own. */
  strip: boolean;
  /** Puts the start of a message to Claude in its box. */
  onChange: (start: string) => void;
  /** Opens Name and save. */
  onName: () => void;
}) {
  const { side, bench, strip, onChange, onName } = props;
  const { draft, source, mistakes, data, empty, surface } = bench;
  if (side === "asks") return <AsksFor data={data} drawn={!empty} />;
  if (side === "source")
    return (
      <SourceField
        label={`Source of ${draftTitle(draft)}`}
        text={source.text}
        mistakes={mistakes}
        onText={source.write}
      />
    );
  return (
    <div className="kd-make-card">
      {strip && <ViewSteps described={!isBlank(draft)} drawn={!empty} />}
      <StepLines
        asked={draft.asked}
        source={source.text}
        data={data}
        onChange={onChange}
        onName={surface ? onName : null}
      />
    </div>
  );
}

const Failed = ({ text }: { text: string | null }) =>
  text === null ? null : (
    <p className="kd-library-error" role="alert">
      {text}
    </p>
  );

/** What there is to say of the source, whichever side shows. */
export function SourceSays({ bench }: { bench: Bench }) {
  const { failed, source, mistakes } = bench;
  const { over } = source;
  const [first] = mistakes;
  return (
    <>
      <Failed text={failed} />
      {first && (
        <p className="kd-library-note" role="status">
          Name and save waits until line {first.line} is right.
        </p>
      )}
      <Failed text={source.error} />
      {over !== null && (
        <div className="kd-make-folder" role="status">
          <p>Claude drew this in place of your source, which had a mistake.</p>
          <Button variant="quiet" onClick={() => source.write(over)}>
            Put mine back
          </Button>
        </div>
      )}
    </>
  );
}

/** What asks Claude to put a line right that you got wrong: it has your source only from this message. */
export const fixOf = ({ line, col, message }: Mistake, text: string) => ({
  label: `Fix line ${line}`,
  message: [
    `Line ${line} of the draft's source has a mistake, at column ${col}: ${message}`,
    "Draw the draft again from this source, with that right:",
    "",
    text,
  ].join("\n"),
});

/** Where the picture will be, before there is one. */
export const NothingDrawn = ({ title }: { title: string }) => (
  <div className="kd-make-nothing">
    <strong>{title}</strong>
    <span>Say what the template should show, and Claude draws it here.</span>
  </div>
);

/** The draft as it looks, with the data you try it with. */
export function Picture({ bench }: { bench: Bench }) {
  const { draft, empty, good, drawn, set } = bench;
  if (empty) return <NothingDrawn title={isBlank(draft) ? "A new draft" : "Nothing is drawn yet"} />;
  if (good === null) return <p className="kd-library-note">There is no picture until the source has no mistake.</p>;
  return <Drawn source={good} macros={NO_MACROS} data={drawn ? triedWith(drawn, set) : undefined} />;
}

/** Says that the picture is an older one, while the source has a mistake. */
export function BeforeMistake({ bench }: { bench: Bench }) {
  const [first] = bench.mistakes;
  if (!first || bench.good === null) return null;
  return <h3 className="kd-library-panel-head">How it looked before the mistake on line {first.line}</h3>;
}

/** What a template is filled in with when it is used, a line for each part of its data. */
function AsksFor({ data, drawn }: { data: ReturnType<typeof printedData>; drawn: boolean }) {
  const asks = asksFor(data);
  if (asks.length === 0)
    return (
      <p className="kd-library-note">
        {drawn
          ? "It asks for nothing, so it shows the same each time. Tell Claude which part to fill in when it is used."
          : "Nothing is drawn yet, so it asks for nothing."}
      </p>
    );
  return (
    <div className="kd-make-card">
      <p className="kd-library-note">What is filled in when the template is used. The draft shows example data.</p>
      <ul className="kd-make-lines">
        {asks.map(({ name, what }) => (
          <li key={name}>
            <span className="kd-make-line-name">
              <code>{name}</code>
            </span>
            <span className="kd-make-line-says">{what}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
