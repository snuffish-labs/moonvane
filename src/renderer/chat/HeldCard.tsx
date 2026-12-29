import type { Card as AnyCard, ApprovalCard } from "@moonvane/core/protocol";
import { useEffect, useRef, useState } from "react";
import { oneLine, type Sending } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { BandHead } from "../../ui/components/Card.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";

/** What an approval's Deny denies, in words. */
export function deniedBy({ change, tool }: ApprovalCard): string {
  if (change) return "the change";
  return tool === "Bash" ? "the command" : "it";
}

/** What you did in Needs you. */
function didWords(card: AnyCard, { outcome }: Sending): string {
  if (card.kind === "approval") return `You ${outcome === "denied" ? "denied" : "allowed"} ${deniedBy(card)}`;
  if (card.kind === "trust") return outcome === "denied" ? "You chose User settings only" : "You trusted this folder";
  const count = card.kind === "question" ? card.questions.length : 1;
  return count > 1 ? `You answered ${count} questions` : "You answered";
}

/** Your answer, with what an approval or a trust card asked about, which the folded card no longer shows. */
function answerWords(card: AnyCard, { said }: Sending): string {
  const about = card.kind === "approval" ? card.detail : card.kind === "trust" ? card.cwd : null;
  return oneLine([said, about].filter(Boolean).join(" · "));
}

/** An answered card while Needs you holds the answer (board CT-held): what you answered, when it goes, and Undo. */
export function HeldCard({ card, held, more }: { card: AnyCard; held: Sending; more: number }) {
  const [now, setNow] = useState(Date.now);
  const [trouble, setTrouble] = useState<string | null>(null);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const undo = async () => {
    // Undo goes with this line, and the focus with it, so the card that opens again takes it.
    const band = box.current?.closest<HTMLElement>(".kd-band");
    try {
      if (await bridge().needsYou.undo(card.id)) band?.focus();
      else setTrouble("Too late to undo: that answer has left.");
    } catch (err) {
      setTrouble(`Couldn't undo: ${errorText(err)}`);
    }
  };
  const to = card.kind === "question" && card.coordinator ? "the coordinator" : "Claude";
  const left = Math.ceil((held.until - now) / 1000);
  const did = `${didWords(card, held)} in Needs you`;
  const words = answerWords(card, held);
  return (
    <section ref={box} className="kd-card" aria-label={did}>
      <BandHead
        ring="waiting"
        label={did}
        meta={left > 0 ? `goes to ${to} in ${left} s` : `going to ${to}`}
        more={more}
        counts
      />
      <div className="kd-band-held">
        <p className="kd-card-note" title={words}>
          {trouble ?? words}
        </p>
        <Button variant="secondary" onClick={() => void undo()}>
          Undo
        </Button>
      </div>
    </section>
  );
}
