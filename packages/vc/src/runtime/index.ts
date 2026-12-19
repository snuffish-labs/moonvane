// Runs inside the screen frame (served from the screen port, cross-origin to the app; CSP: no network).
// It reports screen state to the parent with postMessage and nothing else.
import "./frame.css";
import "./overlay.css";
import {
  DOUBLE_ESC_MS,
  DRAW_TOOLS,
  type DrawTool,
  exclusiveModes,
  type FrameMode,
  type ParentMsg,
  type ScreenState,
} from "../shared/frame-protocol";
import { MAX_DRAWINGS, MAX_MARK_PARTS, MAX_STROKE_POINTS } from "../shared/limits";
import { namedChoices, summaryParts } from "../shared/result-fields";
import { askedLayout, installColumns } from "./columns";
import { type CombinedHandle, installCombined } from "./combined";
import { installComments } from "./comments";
import { isRecord, type Post, type RuntimeCtx, selectorFor } from "./dom";
import { arrowHead, elementsIn, installDraw, simplify } from "./draw";
import { installEdits } from "./edits";
import { installInputs } from "./inputs";
import { installQuote } from "./quote";
import { installView } from "./view";

export { arrowHead, elementsIn, MAX_DRAWINGS, MAX_MARK_PARTS, MAX_STROKE_POINTS, selectorFor, simplify };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Footer line next to Send, per the Build contract: "Picked: Toolbar · 1 comment" or "Rank set · 2 sliders · 2 comments".
 * Fields are left out (contract rows "Footer summary"); `label` turns a choice value into the option's title.
 * `recommended` are the options Claude recommends: picking exactly those adds "Follows the recommendation".
 */
export function summarize(
  s: ScreenState,
  rankTouched: boolean,
  label: (choice: string) => string = (c) => c,
  recommended: string[] = [],
): string {
  const parts: string[] = [];
  if (s.choices.length) parts.push(`Picked: ${s.choices.map(label).join(", ")}`);
  if (s.choices.length && s.choices.length === recommended.length && s.choices.every((c) => recommended.includes(c)))
    parts.push("Follows the recommendation");
  parts.push(...summaryParts(s, "pick", label));
  if (rankTouched) parts.push("Rank set");
  const sliders = Object.keys(s.sliders).length;
  if (sliders) parts.push(plural(sliders, "slider"));
  if (s.comments.length) parts.push(plural(s.comments.length, "comment"));
  parts.push(...summaryParts(s, "end", label));
  return parts.length ? parts.join(" · ") : "Nothing picked yet";
}

/** An option's title: its heading, else its text without the letter badge, else the value. */
export function choiceTitle(el: Element | null, value: string): string {
  if (!el) return value;
  const heading = el.querySelector("h1, h2, h3, h4, .card-body > :first-child");
  const text = heading ? (heading.cloneNode(true) as Element) : (el.cloneNode(true) as Element);
  for (const n of Array.from(text.querySelectorAll(".letter, .recommended, .vc-combine-bar, [data-vc-combined]"))) {
    n.remove();
  }
  const t = (text.textContent ?? "").replace(/\s+/g, " ").trim();
  return t ? (t.length > 40 ? `${t.slice(0, 39)}…` : t) : value;
}

export type Runtime = {
  state: () => ScreenState;
  setCommentMode: (on: boolean) => void;
  commentMode: () => boolean;
  setDrawMode: (on: boolean) => void;
  drawMode: () => boolean;
  setEditMode: (on: boolean) => void;
  editMode: () => boolean;
  handle: (m: ParentMsg) => void;
  /** Puts saved picks back: choices, fields, rank order, sliders and comments. */
  apply: (s: unknown, opts?: { from?: string; carried?: boolean }) => void;
};

/**
 * Pinch and pan: Ctrl+wheel (a trackpad pinch) asks the pane for a zoom step; the frame itself never zooms. Space
 * held with a drag scrolls the frame's own page first, since at the pane's fit width the frame keeps the stage's
 * size and its overflow scrolls inside it, and asks the pane to scroll the stage by what is left (a fixed width
 * that zoom makes larger than the stage).
 */
function installPanZoom(doc: Document, win: Window, post: Post): void {
  let last = 0;
  doc.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const now = Date.now();
      if (now - last < 120 || e.deltaY === 0) return;
      last = now;
      post({ vc: "screen", type: "zoom", dir: e.deltaY < 0 ? 1 : -1 });
    },
    { passive: false },
  );
  let space = false;
  /** Screen coordinates are the pane's pixels, client coordinates the frame's: they differ by the pane's zoom. */
  let from: { x: number; y: number; cx: number; cy: number } | null = null;
  /** The part of a stage move (screen pixels) the frame's own scroll did not take. */
  const rest = (screen: number, want: number, got: number) => (want ? Math.round(screen * (1 - got / want)) : screen);
  // Space belongs to a focused control (a button, a checkbox, a field); only a bare page pans.
  const typing = (t: EventTarget | null) => {
    const el = t as HTMLElement | null;
    if (!el || typeof el.matches !== "function") return false;
    return el.isContentEditable || el.matches("input, textarea, select, button, a, summary, [tabindex], [role=button]");
  };
  doc.addEventListener("keydown", (e) => {
    if (e.code !== "Space" || typing(e.target)) return;
    space = true;
    e.preventDefault();
  });
  doc.addEventListener("keyup", (e) => {
    if (e.code !== "Space") return;
    space = false;
    from = null;
  });
  win.addEventListener("blur", () => {
    space = false;
    from = null;
  });
  doc.addEventListener(
    "mousedown",
    (e) => {
      if (!space) return;
      e.preventDefault();
      e.stopPropagation();
      from = { x: e.screenX, y: e.screenY, cx: e.clientX, cy: e.clientY };
    },
    true,
  );
  doc.addEventListener("mousemove", (e) => {
    if (!from) return;
    if (e.buttons === 0) {
      from = null;
      return;
    }
    const cx = from.cx - e.clientX;
    const cy = from.cy - e.clientY;
    const x0 = win.scrollX;
    const y0 = win.scrollY;
    if (cx || cy) win.scrollBy(cx, cy);
    const dx = rest(from.x - e.screenX, cx, win.scrollX - x0);
    const dy = rest(from.y - e.screenY, cy, win.scrollY - y0);
    from = { x: e.screenX, y: e.screenY, cx: e.clientX, cy: e.clientY };
    if (dx || dy) post({ vc: "screen", type: "pan", dx, dy });
  });
  doc.addEventListener("mouseup", () => {
    from = null;
  });
}

const DRAW_KEY_TOOL: Record<string, DrawTool> = { b: "box", w: "pen", a: "arrow" };

function isTypingTarget(t: HTMLElement | null): t is HTMLElement {
  return Boolean(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)));
}

export function install(doc: Document, post: Post): Runtime {
  const win = doc.defaultView;
  if (!win) throw new Error("document has no defaultView");
  const root = doc.getElementById("vc-screen") ?? doc.body;
  // The screen as Claude wrote it, before any runtime code decorates it: the combined view copies parts from it.
  const pristine = root.cloneNode(true) as HTMLElement;
  let commenting = false;

  const optionOf = (value: string) =>
    Array.from(root.querySelectorAll<HTMLElement>("[data-choice]")).find((el) => el.dataset.choice === value) ?? null;
  const title = (value: string) => choiceTitle(optionOf(value), value);

  const list = doc.createElement("div");
  list.className = "vc-comments";
  doc.body.appendChild(list);

  // Set once every input is installed; a report before that has no combined view to refresh.
  let combined: CombinedHandle | undefined;
  // The footer names an option as the screen shows it, "B · Split header"; no-break spaces keep the pair whole
  // where the inspector splits the summary on " · ". Claude's labels stay the plain title.
  const lettered = (value: string) => {
    const letter = optionOf(value)?.querySelector(".letter")?.textContent?.trim();
    return letter ? `${letter}\u00a0·\u00a0${title(value)}` : title(value);
  };
  const footer = (s: ScreenState) => summarize(s, inputs.rankTouched(), lettered, inputs.recommended());
  const report = () => {
    const picked = inputs.choices();
    combined?.refresh(picked, inputs.mix(picked));
    comments.relayout();
    const s = state();
    post({ vc: "screen", type: "state", state: s, summary: footer(s) });
  };

  const ctx: RuntimeCtx = { doc, win, root, list, post, report };
  const inputs = installInputs(ctx);
  const comments = installComments(ctx);
  const draw = installDraw(ctx);
  installQuote(ctx);
  const edits = installEdits(ctx);
  const view = installView(ctx);
  const columns = installColumns(doc, () => comments.relayout());
  combined = installCombined(ctx, pristine, title);

  type ExtraScreenState = Pick<
    ScreenState,
    "tokens" | "viewport" | "theme" | "mix" | "drawings" | "scores" | "edits" | "confidence"
  > & { mixSeen?: true };

  const viewExtras = (): ExtraScreenState => {
    const out: ExtraScreenState = {};
    const tokens = view.changed();
    if (tokens) out.tokens = tokens;
    const viewport = view.viewport();
    if (viewport) out.viewport = viewport;
    const theme = view.theme();
    if (theme) out.theme = theme;
    return out;
  };

  const extraState = (picked: string[], rec: string[]): ExtraScreenState => {
    const out: ExtraScreenState = viewExtras();
    const m = inputs.mix(picked);
    if (m) out.mix = m;
    const shapes = draw.state();
    if (shapes.length) out.drawings = shapes;
    const sc = inputs.scores();
    if (sc) out.scores = sc;
    if (combined?.seen()) out.mixSeen = true;
    const changed = edits.state();
    if (changed.length) out.edits = changed;
    const confidence = rec.length ? inputs.confidence() : undefined;
    if (confidence) out.confidence = confidence;
    return out;
  };

  const state = (): ScreenState => {
    const picked = inputs.choices();
    const rec = inputs.recommended();
    const notes = comments.state();
    const extra = extraState(picked, rec);
    const named = [...picked, ...rec, ...notes.flatMap((n) => (n.choice ? [n.choice] : [])), ...namedChoices(extra)];
    return {
      choices: picked,
      fields: inputs.fields(),
      ranks: inputs.ranks(),
      sliders: inputs.sliders(),
      comments: notes,
      // Titles of every option the result names, so the decision log reads as words, not values.
      labels: Object.fromEntries([...new Set(named)].map((v) => [v, title(v)])),
      recommended: rec,
      ...extra,
    };
  };

  const postEditMode = () =>
    post({ vc: "screen", type: "edit-mode", on: edits.active(), available: edits.count() > 0 });
  /** Each mode's way of turning itself off, so the pane hears of it as it expects. */
  const leave: Record<FrameMode, () => void> = {
    comment: () => {
      if (!commenting) return;
      setCommentMode(false);
      post({ vc: "screen", type: "comment-mode", on: false });
    },
    draw: () => {
      if (!draw.active()) return;
      setDrawMode(false);
      draw.postMode();
    },
    edit: () => {
      if (!edits.active()) return;
      edits.setActive(false);
      postEditMode();
    },
  };
  /** One mode at a time (`exclusiveModes`): turning one on turns the others off, and the pane hears of it. */
  const leaveOthers = (mode: FrameMode) => {
    for (const m of exclusiveModes(mode)) leave[m]();
  };

  const setCommentMode = (on: boolean) => {
    commenting = on;
    doc.body.classList.toggle("vc-commenting", on);
    if (on) leaveOthers("comment");
  };

  const setDrawMode = (on: boolean, nextTool?: DrawTool) => {
    draw.setActive(on, nextTool);
    if (on) leaveOthers("draw");
  };

  const setEditMode = (on: boolean) => {
    edits.setActive(on);
    if (edits.active()) leaveOthers("edit");
  };

  const handleModeClick = (target: Element, e: Event): boolean => {
    if (draw.active()) {
      // A drag in draw mode makes a box; its click must not also pick an option.
      if (!target.closest(".vc-box-note")) {
        e.preventDefault();
        e.stopPropagation();
      }
      return true;
    }
    // Edit mode: clicks place the caret (on mousedown) and pick, press or follow nothing.
    if (edits.active()) {
      e.preventDefault();
      return true;
    }
    if (!commenting) return false;
    if (root.contains(target)) {
      e.preventDefault();
      e.stopPropagation();
      comments.add(target, (e as MouseEvent).clientX, (e as MouseEvent).clientY);
    }
    return true;
  };

  doc.addEventListener(
    "click",
    (e) => {
      const target = e.target as Element | null;
      if (!target || list.contains(target) || target.closest(".vc-comment")) return;
      if (combined?.handleClick(target, e) || inputs.handlePriorityClick(target, e)) return;
      if (handleModeClick(target, e)) return;
      inputs.handleChoiceClick(target);
    },
    true,
  );

  /** When Escape was last pressed in a field, for Esc Esc. */
  let lastFieldEsc = -Infinity;
  const handleTypingKey = (e: KeyboardEvent, t: HTMLElement): void => {
    const plainEsc = e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    if (!plainEsc) {
      lastFieldEsc = -Infinity;
      return;
    }
    // In Edit mode the focused field is the text being edited: one Esc ends Edit mode, as it does unfocused.
    if (edits.active() && t.isContentEditable) {
      lastFieldEsc = -Infinity;
      t.blur();
      setEditMode(false);
      postEditMode();
      return;
    }
    // Esc Esc leaves the field, as in the app.
    if (e.timeStamp - lastFieldEsc <= DOUBLE_ESC_MS) {
      lastFieldEsc = -Infinity;
      t.blur();
    } else lastFieldEsc = e.timeStamp;
  };

  const handleDrawKey = (e: KeyboardEvent): boolean => {
    if (!draw.active()) return false;
    if (e.key === "Escape") {
      setDrawMode(false);
      draw.postMode();
      return true;
    }
    const drawTool = !e.altKey ? DRAW_KEY_TOOL[e.key.toLowerCase()] : undefined;
    if (drawTool) {
      draw.setTool(drawTool);
      draw.postMode();
      return true;
    }
    if (!e.altKey && e.key.toLowerCase() === "z") {
      draw.undoPart();
      return true;
    }
    if (e.key === "Enter" && draw.hasOpenMark()) {
      draw.closeMark();
      return true;
    }
    return false;
  };

  const handleModeKey = (e: KeyboardEvent): boolean => {
    const lower = e.key.toLowerCase();
    if (!e.altKey && lower === "c") {
      setCommentMode(!commenting);
      post({ vc: "screen", type: "comment-mode", on: commenting });
      return true;
    }
    if (!e.altKey && lower === "e" && edits.count() > 0) {
      setEditMode(!edits.active());
      postEditMode();
      return true;
    }
    if (e.key === "Escape" && edits.active()) {
      setEditMode(false);
      postEditMode();
      return true;
    }
    if (!e.altKey && lower === "d") {
      setDrawMode(!draw.active());
      draw.postMode();
      return true;
    }
    return false;
  };

  doc.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement | null;
    if (isTypingTarget(t)) {
      handleTypingKey(e, t);
      return;
    }
    if (e.defaultPrevented || e.ctrlKey || e.metaKey) return;
    if (handleModeKey(e) || handleDrawKey(e)) return;
    if (e.key !== "Shift" && e.key !== "Alt") {
      // Keystrokes stay in the focused frame; pass this one up so the app's view hotkeys (F, Alt+[) work here too.
      post({ vc: "screen", type: "key", key: e.key, code: e.code, shift: e.shiftKey, alt: e.altKey });
    }
  });

  root.addEventListener("input", report);
  root.addEventListener("change", report);

  const apply = (raw: unknown, opts: { from?: string; carried?: boolean } = {}) => {
    if (!isRecord(raw)) return;
    inputs.apply(raw);
    edits.apply(raw);
    view.apply(raw);
    combined?.setOn(raw.mixSeen === true);
    draw.apply(raw);
    comments.apply(raw, opts);
    report();
  };

  /** Accept recommended needs a recommendation, and nothing the user must set themselves (Rec 4: choices only). */
  const acceptable = () =>
    inputs.recommended().length > 0 && !root.querySelector("[required], [data-rank], input[type=range]");

  const handleAcceptRecommended = () => {
    if (!acceptable()) return;
    inputs.apply({ choices: inputs.recommended() });
    report();
    const s: ScreenState = { ...state(), acceptedDefault: true };
    post({ vc: "screen", type: "collected", state: s, summary: footer(s) });
  };

  const handleCollect = () => {
    const s = state();
    const html = s.mixSeen ? (combined?.html() ?? null) : null;
    post({
      vc: "screen",
      type: "collected",
      state: s,
      summary: footer(s),
      ...(html !== null ? { combined: html } : {}),
    });
  };

  const handleView = (m: Extract<ParentMsg, { type: "view" }>) => {
    columns.set(m.layout === "columns" || m.layout === "scaled" ? m.layout : null);
    view.setView(typeof m.width === "number" ? m.width : null, m.dark === true);
  };

  const handleSetToken = (m: Extract<ParentMsg, { type: "set-token" }>) => {
    if (typeof m.name === "string" && (m.value === null || typeof m.value === "string")) {
      view.setToken(m.name, m.value);
    }
  };

  const handle = (m: ParentMsg) => {
    switch (m.type) {
      case "accept-recommended":
        handleAcceptRecommended();
        return;
      case "collect":
        handleCollect();
        return;
      case "comment-mode":
        setCommentMode(Boolean(m.on));
        return;
      case "draw-mode":
        setDrawMode(Boolean(m.on), (DRAW_TOOLS as readonly unknown[]).includes(m.tool) ? m.tool : undefined);
        return;
      case "edit-mode":
        setEditMode(Boolean(m.on));
        postEditMode();
        return;
      case "set-token":
        handleSetToken(m);
        return;
      case "view":
        handleView(m);
        return;
      case "restore":
        apply(m.state, { ...(typeof m.from === "string" ? { from: m.from } : {}), carried: m.carried === true });
        return;
    }
  };

  win.addEventListener("message", (e: MessageEvent) => {
    if (e.source !== win.parent) return;
    const d = e.data as ParentMsg | null;
    if (d && typeof d === "object" && d.vc === "parent") handle(d);
  });

  report();
  postEditMode();
  post({ vc: "screen", type: "accept", available: acceptable() });
  const heading = root.querySelector("h1, h2")?.textContent?.replace(/\s+/g, " ").trim();
  if (heading) post({ vc: "screen", type: "title", title: heading.slice(0, 120) });
  installPanZoom(doc, win, post);
  const asked = askedLayout(root);
  if (asked) post({ vc: "screen", type: "layout", layout: asked });
  return {
    state,
    setCommentMode,
    commentMode: () => commenting,
    setDrawMode,
    drawMode: () => draw.active(),
    setEditMode,
    editMode: () => edits.active(),
    handle,
    apply,
  };
}

if (typeof window !== "undefined" && window.parent !== window) {
  const start = () => install(document, (m) => window.parent.postMessage(m, "*"));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}
