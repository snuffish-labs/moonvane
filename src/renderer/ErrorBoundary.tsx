import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "../ui/components/Button.js";
import { bridge } from "./bridge.js";

interface Props {
  /** What it holds, as its title and the log name it: "History". */
  view: string;
  /** Run when the view fails, for one that hides others while it shows. */
  onFail?: () => void;
  children: ReactNode;
}

interface State {
  /** What was thrown; null while the view draws. A box, since anything can be thrown. */
  failed: { error: unknown } | null;
  /** Where the log has it, or why it doesn't; "" until main has answered. */
  logged: string;
}

const textOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Keeps an error that a view throws while it draws to that view: without one, React takes down everything in the
 * window. In the view's place it says what failed, and draws it again on a press. A class, since only one can catch.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: null, logged: "" };

  static getDerivedStateFromError(error: unknown): State {
    return { failed: { error }, logged: "" };
  }

  override componentDidCatch(error: unknown, { componentStack }: ErrorInfo): void {
    this.props.onFail?.();
    const stack = error instanceof Error ? (error.stack ?? error.message) : String(error);
    bridge()
      .viewFailed(this.props.view, `${stack}${componentStack ?? ""}`)
      .then(
        (id) => this.setState({ logged: `It is in MoonVane's log as ${id}.` }),
        (err: unknown) => this.setState({ logged: `It couldn't be written to MoonVane's log: ${textOf(err)}` }),
      );
  }

  override render(): ReactNode {
    const { failed, logged } = this.state;
    if (failed === null) return this.props.children;
    return (
      <div className="kd-failed" role="alert">
        <h2 className="kd-failed-title">
          <span aria-hidden="true">✗</span> {this.props.view} couldn't be shown
        </h2>
        <p className="kd-failed-text">{textOf(failed.error)}</p>
        {logged && <p>{logged}</p>}
        <Button variant="secondary" onClick={() => this.setState({ failed: null, logged: "" })}>
          Show it again
        </Button>
      </div>
    );
  }
}
