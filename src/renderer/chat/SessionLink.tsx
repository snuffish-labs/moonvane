import { type HTMLAttributes, type ReactNode, useContext } from "react";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { NewestTurnContext, SessionLinksContext } from "./session-links.js";
import "./session-links.css";

/** What a coordinator names a session with: a button that opens it, or plain text once the session is gone. */
export function SessionLink({ link, children }: { link?: string; children?: ReactNode }) {
  const session = useContext(SessionLinksContext)?.(link ?? "");
  if (!session) return children;
  return (
    <button type="button" className="kd-session-link" onClick={session.open}>
      {children}
    </button>
  );
}

export const SessionRows = ({ children }: HTMLAttributes<HTMLElement>) => <ul className="kd-lines">{children}</ul>;

/** A line about a session, with that session's ring as it is now in place of the bullet, which one that is gone keeps. */
export function SessionRow({ link, children }: { link?: string; children?: ReactNode }) {
  const session = useContext(SessionLinksContext)?.(link ?? "");
  const isNewest = useContext(NewestTurnContext);
  return (
    <li>
      {session ? (
        session.ring === "working" ? (
          <Spark size={14} />
        ) : (
          <StatusRing state={session.ring} size={14} />
        )
      ) : (
        <span className="kd-lines-bullet" aria-hidden="true">
          •
        </span>
      )}
      <div>
        {session && <span className="kd-sr-only">{session.status}: </span>}
        {children}
        {isNewest && session?.now && <SessionMore>{session.now}</SessionMore>}
      </div>
    </li>
  );
}

export const SessionMore = ({ children }: HTMLAttributes<HTMLElement>) => (
  <div className="kd-lines-meta">{children}</div>
);
