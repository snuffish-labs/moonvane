import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "../ui/components/Button.js";
import { EmptyPicture } from "../ui/components/EmptyState.js";
import { bridge } from "./bridge.js";
import { errorText } from "./error-text.js";
import { forgetFailedLoads } from "./lazy-view.js";

interface Props {
  /** What it holds, as its title and the log name it: "History". */
  view: string;
  /** What still works without it. */
  line?: string;
  /** Told when the view fails and when it no longer stands failed, for one that can hide others. */
  onFailed?: (failed: boolean) => void;
  children: ReactNode;
}

interface State {
  /** What was thrown; null while the view draws. A box, since anything can be thrown. */
  failed: { error: unknown } | null;
  /** Where the log has it, or why it doesn't; "" until main has answered. */
  logged: string;
  /** Whether What went wrong is open. */
  open: boolean;
}

/**
 * Keeps an error that a view throws while it draws to that view: without one, React takes down everything in the
 * window. In the view's place it says so, and draws it again on a press. A class, since only one can catch.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: null, logged: "", open: false };

  static getDerivedStateFromError(error: unknown): State {
    return { failed: { error }, logged: "", open: false };
  }

  override componentDidCatch(error: unknown, { componentStack }: ErrorInfo): void {
    this.props.onFailed?.(true);
    const stack = error instanceof Error ? (error.stack ?? error.message) : String(error);
    bridge()
      .viewFailed(this.props.view, `${stack}${componentStack ?? ""}`)
      .then(
        (id) => this.setState({ logged: `It is in MoonVane's log as ${id}.` }),
        (err: unknown) => this.setState({ logged: `It couldn't be written to MoonVane's log: ${errorText(err)}` }),
      );
  }

  override componentWillUnmount(): void {
    if (this.state.failed) this.props.onFailed?.(false);
  }

  private readonly again = (): void => {
    forgetFailedLoads();
    this.props.onFailed?.(false);
    this.setState({ failed: null });
  };

  override render(): ReactNode {
    const { failed, logged, open } = this.state;
    if (failed === null) return this.props.children;
    return (
      <div className="kd-failed" role="alert">
        <div className="kd-empty">
          <EmptyPicture scene="failed" />
          <h2 className="kd-failed-title">{this.props.view} couldn't be shown</h2>
          <p className="kd-empty-text">{this.props.line ?? "The rest of MoonVane still works."}</p>
          <Button variant="secondary" onClick={this.again}>
            Show it again
          </Button>
          <button
            type="button"
            className="kd-failed-more"
            aria-expanded={open}
            onClick={() => this.setState({ open: !open })}
          >
            <span aria-hidden="true">{open ? "▾" : "▸"}</span> What went wrong
          </button>
          {open && (
            <>
              <p className="kd-failed-text">{errorText(failed.error)}</p>
              {logged && <p className="kd-failed-log">{logged}</p>}
            </>
          )}
        </div>
      </div>
    );
  }
}
