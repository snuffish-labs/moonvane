// What Claude is writing in a sheet, with how long it has taken. Only the words are a status, or a screen reader would
// hear the line again each second.

import { useEffect, useState } from "react";
import { Spark } from "../../ui/components/Spark.js";
import { elapsed } from "../chat/turn.js";

export function Working({ children }: { children: string }) {
  const [since] = useState(Date.now);
  const [now, setNow] = useState(since);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const secs = Math.floor((now - since) / 1000);
  return (
    <div className="kd-working">
      <Spark size={14} spinner="working" />
      <span role="status">{children}</span>
      {secs >= 2 && <span className="kd-working-time">{elapsed(secs)}</span>}
    </div>
  );
}
