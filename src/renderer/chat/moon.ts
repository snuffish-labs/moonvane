// The moon over an empty session (DESIGN.md "What moves"): it rises once, its vane sways while you type, and when you
// send it becomes the Spark beside Working while your colour draws back to your side.

import { useEffect, useLayoutEffect, useRef } from "react";
import { motionOn } from "../motion-on.js";
import { mayMove, play } from "./motion.js";

/** The moon on its way out of each chat, and its setting, until there is a Spark for it to become. */
const leaving = new WeakMap<Element, { moon: SVGSVGElement; setting: Animation }>();

const waits = (el: Element) => el.closest("[data-waiting]") !== null;

/** The sky's drawing, with the moon in it once the session is `loaded`: a chat with messages has no moon to raise. */
export function useMoon(draft: string, loaded: boolean) {
  const sky = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const picture = sky.current;
    const moon = picture?.querySelector(".kd-sky-moon");
    if (!loaded || !picture || !moon) return;
    const rises = [{ opacity: 0, transform: "translateY(40px)" }, {}];
    if (motionOn() && !waits(picture)) play(moon, rises, "--motion-rise", "ease-out");
    // Runs while the drawing is still in the page, where it was.
    return () => leave(picture);
  }, [loaded]);

  const typed = useRef(draft);
  const sways = useRef(false);
  useEffect(() => {
    if (typed.current === draft) return;
    typed.current = draft;
    const vane = sky.current?.querySelector(".kd-sky-vane");
    if (!vane || sways.current || !mayMove(vane) || waits(vane)) return;
    sways.current = true;
    const turns = [0, -22, 12, -12, 7, 0].map((deg) => ({ transform: `rotate(${deg}deg)` }));
    play(vane, turns, "--motion-sway", "ease-in-out").onfinish = () => {
      sways.current = false;
    };
  }, [draft]);
  return sky;
}

function leave(picture: SVGSVGElement): void {
  const column = picture.closest(".kd-column");
  if (!column || !mayMove(picture) || waits(picture)) return;
  const from = picture.getBoundingClientRect();
  const { left, top } = column.getBoundingClientRect();
  const ghost = document.createElement("div");
  ghost.className = "kd-sky-leaving";
  ghost.inert = true;
  ghost.ariaHidden = "true";
  const moon = picture.cloneNode(true) as SVGSVGElement;
  for (const part of [...moon.children]) if (!part.matches(".kd-sky-moon")) part.remove();
  Object.assign(moon.style, { left: `${from.left - left}px`, top: `${from.top - top}px`, width: `${from.width}px` });
  ghost.append(moon);
  column.append(ghost);
  // Claude may take a moment to start, or not start at all.
  const setting = play(moon, [{}, { opacity: 0 }], "--motion-rise", "ease-in");
  setting.onfinish = () => ghost.remove();
  leaving.set(column, { moon, setting });
  requestAnimationFrame(() => {
    const claudes = column.querySelector(".kd-turn-claude")?.getBoundingClientRect();
    const log = column.querySelector(".kd-chat")?.getBoundingClientRect();
    // In a narrow chat your side stands on top, and has nothing to draw back from.
    if (!claudes || !log || claudes.left <= left || !ghost.isConnected) return;
    const cover = document.createElement("div");
    const place = { left: claudes.left - left, top: claudes.top - top, width: claudes.width };
    for (const [side, px] of Object.entries(place)) cover.style.setProperty(side, `${px}px`);
    cover.style.height = `${log.bottom - claudes.top}px`;
    ghost.prepend(cover);
    const drawsBack = [{ clipPath: "inset(0)" }, { clipPath: "inset(0 100% 0 0)" }];
    play(cover, drawsBack, "--motion-send", "ease-in-out").onfinish = () => cover.remove();
  });
}

/** On the line that says Working: the moon that is leaving the chat flies to its Spark and becomes it. */
export function useBecomesSpark() {
  const line = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const spark = line.current?.querySelector(".kd-spark");
    const column = spark?.closest(".kd-column");
    if (!spark || !column) return;
    const left = leaving.get(column);
    if (!left?.moon.isConnected) return;
    leaving.delete(column);
    // It may have started to fade already.
    const { opacity } = getComputedStyle(left.moon);
    left.setting.cancel();
    becomeSpark(left.moon, spark, opacity);
  }, []);
  return line;
}

function becomeSpark(moon: SVGSVGElement, spark: Element, opacity: string): void {
  const sky = moon.getBoundingClientRect();
  // The crescents land on each other: a spinner draws its own smaller than the Spark is.
  const from = moon.querySelector(".kd-spark-star")?.getBoundingClientRect() ?? sky;
  const to = (spark.querySelector(".kd-spark-star") ?? spark).getBoundingClientRect();
  const [x, y] = [from.left + from.width / 2, from.top + from.height / 2];
  const [dx, dy] = [to.left + to.width / 2 - x, to.top + to.height / 2 - y];
  moon.style.transformOrigin = `${x - sky.left}px ${y - sky.top}px`;
  const lands = { opacity: 1, transform: `translate(${dx}px, ${dy}px) scale(${to.width / from.width})` };
  play(spark, [{ opacity: 0 }, { opacity: 0 }], "--motion-send", "ease-in-out");
  const face = moon.querySelector(".kd-sky-face");
  if (face) play(face, [{}, { opacity: 0 }], "--motion-send", "ease-in-out");
  play(moon, [{ opacity, transform: "none" }, lands], "--motion-send", "ease-in-out").onfinish = () =>
    moon.parentElement?.remove();
}
