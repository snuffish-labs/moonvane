import { type ReactNode, Suspense } from "react";

/**
 * An open entry that is answered elsewhere (board needs-you, plan DO8): what it is about, who it is from and
 * what is new.
 */
export function SaidView(props: {
  title: string;
  from: string | null;
  /** What was written, as its author wrote it. */
  children?: ReactNode;
}) {
  const { title, from, children } = props;
  return (
    <>
      <h2 className="kd-needs-said-to-you">{title}</h2>
      {from !== null && <p className="kd-card-note">{from}</p>}
      <Suspense fallback={null}>{children}</Suspense>
    </>
  );
}
