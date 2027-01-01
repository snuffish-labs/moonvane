// The question a coordinator's session ended its turn with, over the message box (board CO-session-asks). It isn't a card:
// the turn is over, and an answer is a message like one you type.

import { useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { BandHead } from "../../ui/components/Card.js";
import { ChatMark } from "../help/ChatMark.js";
import { useWaited } from "./WaitingBand.js";

export interface AskedQuestion {
  /** Who asks, by its short name. */
  name: string;
  question: string;
  /** What one press answers; none for a question Claude only wrote in its reply. */
  answers: readonly string[];
  at: number;
}

interface AskedBandProps {
  asked: AskedQuestion;
  /** The session can't take a message now. */
  disabled: boolean;
  /** The last message didn't go through, so what was pressed can be pressed again. */
  failed: boolean;
  onAnswer: (answer: string) => void;
}

export function AskedBand({ asked: { name, question, answers, at }, disabled, failed, onAnswer }: AskedBandProps) {
  const time = useWaited(at);
  // The question goes once the session has the answer, and a second press until then would send another.
  const [answered, setAnswered] = useState(false);
  return (
    <section className="kd-band kd-asked-you" aria-label={`${name} asks you`}>
      <BandHead ring="waiting" label={`${name} asks you`} meta={time} more={0} help={<ChatMark part="chat.card" />} />
      <h3 className="kd-band-title">{question}</h3>
      <div className="kd-asked-you-answers">
        {answers.map((answer) => (
          <Button
            key={answer}
            variant="secondary"
            disabled={disabled || (answered && !failed)}
            onClick={() => {
              setAnswered(true);
              onAnswer(answer);
            }}
          >
            {answer}
          </Button>
        ))}
        <p>{answers.length > 0 ? "Or write your answer below." : "Write your answer below."}</p>
      </div>
    </section>
  );
}
