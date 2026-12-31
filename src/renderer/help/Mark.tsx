import { Markdown } from "@tanstack/markdown/react";
import { type AnchorHTMLAttributes, Fragment, type ReactNode, useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_KEYS, type ShortcutId } from "../../shared/default-keys.js";
import { systemText } from "../../shared/key-map.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { layerOpen } from "../../ui/sheet-open.js";
import { type Chips, useKeys } from "../bound-keys.js";
import { FILE } from "../chat/markdown-profiles.js";
import { errorText } from "../error-text.js";
import { isMac, typing } from "../keys.js";
import { markDrawn, markGone, openMark, toggleMore, useHelp } from "./helping.js";
import { type HelpPart, PARTS } from "./parts.js";
import { linkFrom, readPage, sectionOf, siteUrl } from "./section.js";
import "../chat/chat.css";
import "./help.css";

const isShortcut = (key: string): key is ShortcutId => key in DEFAULT_KEYS;

/** A part's sentences, with each key in them as its chip. */
const withKeys = (says: string, chips: Chips): ReactNode =>
  says.split(/\{(.+?)\}/).map((text, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a piece's place in the sentence is its identity.
    <Fragment key={i}>
      {i % 2 === 0 ? text : <Kbd keys={isShortcut(text) ? chips(text) : systemText(text, isMac())} />}
    </Fragment>
  ));

/** The guide's section, read with the app: it needs no network. */
function Section({ page, heading }: { page: string; heading: string | null }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    readPage(page)
      .then((markdown) => !gone && setText(systemText(sectionOf(markdown, heading), isMac())))
      .catch((err: unknown) => !gone && setError(errorText(err)));
    return () => {
      gone = true;
    };
  }, [page, heading]);
  const a = ({ href = "", ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...rest} href={linkFrom(page, href)} target="_blank" rel="noreferrer noopener" />
  );
  if (error !== null)
    return (
      <p className="kd-help-error" role="alert">
        Couldn't read the guide: {error}
      </p>
    );
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus to scroll by keys.
    <section className="kd-md kd-help-section" aria-label="From the guide" tabIndex={0}>
      {text !== null && (
        <Markdown {...FILE} components={{ a }}>
          {text}
        </Markdown>
      )}
    </section>
  );
}

const CONTROL = "a, button, input, select, textarea, summary, label";

function Box({ part, id, more }: { part: HelpPart; id: string; more: boolean }) {
  const { title, says, page, heading } = PARTS[part];
  const chips = useKeys();
  const url = siteUrl({ page, heading });
  useEffect(() => {
    // Before the view's own keys, which ↵ is too. On a control outside help, ↵ stays that control's.
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || typing(e.target) || layerOpen()) return;
      const on = e.target instanceof Element ? e.target.closest(CONTROL) : null;
      if (e.key === "Enter" && (!on || on.matches(".kd-help-mark, .kd-help-more"))) {
        if (!e.repeat) toggleMore();
      } else if (e.key.toLowerCase() === "g") {
        if (!e.repeat) window.open(url, "_blank", "noopener");
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [url]);
  return (
    <div className="kd-help-box" role="note" aria-label={title}>
      <h3 className="kd-help-title">{title}</h3>
      {more ? (
        <Section key={part} page={page} heading={heading} />
      ) : (
        <p id={id} className="kd-help-says">
          {withKeys(says, chips)}
        </p>
      )}
      <footer className="kd-help-ways">
        <button type="button" className="kd-help-way kd-help-more" aria-expanded={more} onClick={toggleMore}>
          {more ? "Read less" : "Read more"}
          <Kbd keys="↵" />
        </button>
        <a className="kd-help-way" href={url} target="_blank" rel="noreferrer noopener">
          Guide ↗
          <Kbd keys="G" />
        </a>
      </footer>
    </div>
  );
}

/** One part's ?, and its box while it is the open one (boards HL-on and HL-more). */
export function Mark({ part }: { part: HelpPart }) {
  const id = useId();
  const says = `${id}says`;
  const help = useHelp();
  const open = help?.at === id;
  useEffect(() => {
    markDrawn(id);
    return () => markGone(id);
  }, [id]);
  return (
    <>
      <button
        id={id}
        type="button"
        className="kd-help-mark"
        aria-label={`Help: ${PARTS[part].title}`}
        aria-describedby={open && !help.more ? says : undefined}
        aria-expanded={open}
        onClick={() => openMark(id)}
      >
        ?
      </button>
      {/* In the page itself, since the lists that the marks stand in clip what is in them. */}
      {open && createPortal(<Box part={part} id={says} more={help.more} />, document.body)}
    </>
  );
}
