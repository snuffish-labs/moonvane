// The guided start (plan GS, boards GS-*): what a new user meets, one step at a time over the whole window. Claude is
// needed, GitHub and Azure DevOps can wait. What is done is read from the sign-ins themselves, so quitting halfway
// loses nothing.

import type { DevOpsState } from "@moonvane/azure-devops/protocol";
import type { GitHubState } from "@moonvane/github/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ClaudeAccountState } from "../../main/settings/claude-token.js";
import type { SetupTools } from "../../main/setup/tools.js";
import type { SettingsSnapshot } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { bridge } from "../bridge.js";
import { Ground, Sky } from "../chat/EmptySession.js";
import { errorText } from "../error-text.js";
import { DevOpsAccount } from "../settings/Accounts.js";
import { ClaudeStep, claudeWho } from "./ClaudeStep.js";
import { GitHubStep, gitHubWho } from "./GitHubStep.js";
import { type How, Mark, OutLink, Row, SignInCommand } from "./parts.js";
import "../settings/settings.css";
import "./setup.css";

const STEPS = ["claude", "github", "azure"] as const;
type Step = (typeof STEPS)[number];
type At = "welcome" | Step | "end";

const NAMES: Record<Step, string> = { claude: "Claude", github: "GitHub", azure: "Azure DevOps" };

/** Where each sign-in is; null while it is asked. */
type Standing = { claude: ClaudeAccountState | null; github: GitHubState | null; azure: DevOpsState | null };

/** What stands for a step whose sign-in works, by who it is; null while it doesn't. */
const whoIn = ({ claude, github, azure }: Standing, tracked: number): Who => ({
  claude: claude?.state === "signed-in" ? claudeWho(claude.account) : null,
  github: gitHubWho(github, tracked),
  azure: azure?.state === "signed-in" ? azure.account.name : null,
});

const failedIn = ({ claude, github, azure }: Standing): Record<Step, boolean> => ({
  claude: claude?.state === "error",
  github: github?.state === "on" && github.error !== null,
  azure: azure?.state === "error",
});

/** Where the tools are, looked for again whenever the user comes back from installing one. */
function useTools(onError: (error: string) => void) {
  const [tools, setTools] = useState<SetupTools | null>(null);
  const look = useCallback(
    () =>
      void bridge()
        .setup.tools()
        .then(setTools, (err: unknown) => onError(`Couldn't look for the tools: ${errorText(err)}`)),
    [onError],
  );
  useEffect(() => {
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [look]);
  return { tools, look };
}

/** The three sign-ins and the settings beside them. Claude's needs Claude Code, so it is asked once `claudeCode` is there. */
function useSignIns(claudeCode: string | null) {
  const accounts = bridge().settings;
  const [settings, setSettings] = useState<SettingsSnapshot | null>(null);
  const [claude, setClaude] = useState<ClaudeAccountState | null>(null);
  const [github, setGitHub] = useState<GitHubState | null>(null);
  const [azure, setAzure] = useState<DevOpsState | null>(null);
  useEffect(() => accounts.onChange(setSettings), [accounts]);
  useEffect(() => accounts.gitHub.onChange(setGitHub), [accounts]);
  /** Counts the answers asked for, so a slow check can't take the place of a token saved since. */
  const asked = useRef(0);
  const onClaude = useCallback((account: ClaudeAccountState | null) => {
    asked.current += 1;
    setClaude(account);
  }, []);
  const askClaude = useCallback(() => {
    onClaude(null);
    const mine = asked.current;
    void accounts.claude
      .account()
      .catch((err: unknown): ClaudeAccountState => ({ state: "error", via: null, error: errorText(err) }))
      .then((account) => mine === asked.current && setClaude(account));
  }, [accounts, onClaude]);
  useEffect(() => {
    if (claudeCode !== null) askClaude();
  }, [claudeCode, askClaude]);
  // The step for it asks again each time it opens: what is known stands until that is answered.
  const onAzure = useCallback((state: DevOpsState | null) => state && setAzure(state), []);
  useEffect(() => {
    accounts.devOps
      .account()
      .then(setAzure, (err: unknown) => setAzure({ state: "error", via: null, error: errorText(err) }));
  }, [accounts]);
  return { accounts, settings, standing: { claude, github, azure }, askClaude, onClaude, onAzure };
}

type SignIns = ReturnType<typeof useSignIns>;
type Who = Record<Step, string | null>;

const isStep = (at: At): at is Step => at !== "welcome" && at !== "end";

function howOf(step: Step, at: At, who: Who, failed: Record<Step, boolean>): How {
  if (who[step]) return "done";
  if (failed[step]) return "failed";
  return step === at ? "now" : "later";
}

/** All of the window but the title bar's own buttons, which close and minimise it on Linux. */
const BEHIND = ".kd-window > :not(.kd-titlebar), .kd-titlebar-start, .kd-titlebar-search, .kd-titlebar-end";

/** Takes the window behind out of reach, as a modal dialog would, but leaves its Close, Minimize and Maximize. */
function useWindowBehind() {
  useLayoutEffect(() => {
    const parts = document.querySelectorAll<HTMLElement>(BEHIND);
    for (const part of parts) part.inert = true;
    return () => {
      for (const part of parts) part.inert = false;
    };
  }, []);
}

/** The button that was pressed is gone, so each new step has the focus on its heading, unless its Next took it. */
function focusHeading(column: HTMLDivElement | null) {
  if (column && !column.contains(document.activeElement)) column.querySelector("h1")?.focus();
}

export function SetupView({
  mac,
  onDone,
}: {
  mac: boolean;
  /** Finished, on to a first session or the Tour, or skipped, back to what was open. */
  onDone: (to: "home" | "tour" | "back") => void;
}) {
  const [at, setAt] = useState<At>("welcome");
  const early = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const { tools, look } = useTools(setError);
  useWindowBehind();
  const signIns = useSignIns(tools && tools.claude);
  const who = whoIn(signIns.standing, Object.keys(signIns.settings?.trackedRepositories ?? {}).length);
  const failed = failedIn(signIns.standing);
  const how = (step: Step) => howOf(step, at, who, failed);
  /** The first step after `from` that still has something to do. */
  const goOn = (from: At) => {
    const next = STEPS.slice(STEPS.indexOf(from as Step) + 1).find((step) => !who[step]);
    early.current = next !== undefined && signIns.standing[next] === null;
    setError(null);
    setAt(next ?? "end");
  };
  // A step reached before its sign-in was answered is passed over all the same, if that turns out to work.
  useEffect(() => {
    if (!early.current || !isStep(at) || signIns.standing[at] === null) return;
    early.current = false;
    if (who[at]) goOn(at);
  });

  return (
    // Not dismissible: Esc in a field would lose a half-pasted token with the whole setup. Skip setup leaves it.
    // Not modal either, and in the body, out of the view that is put out of reach: see `useWindowBehind`.
    <Dialog open dismissible={false} modal="trap-focus" container={document.body}>
      <DialogBackdrop className="kd-scrim kd-setup-under" />
      <DialogContent
        className="kd-setup-view"
        aria-label="Set up MoonVane"
        initialFocus=".kd-setup-foot [data-variant=primary]"
      >
        <div className="kd-setup-sky">
          <Sky earlier={0} draft="" loaded />
        </div>
        <Ground />
        {isStep(at) && (
          <ol className="kd-setup-steps" aria-label="Steps">
            {STEPS.map((step) => (
              <li key={step} aria-current={step === at ? "step" : undefined}>
                <Mark how={how(step)} />
                {NAMES[step]}
              </li>
            ))}
          </ol>
        )}
        <div key={at} ref={focusHeading} className="kd-setup-column" data-step={isStep(at) ? "" : undefined}>
          {error && (
            <p className="kd-setup-error" role="alert">
              {error}
            </p>
          )}
          {at === "welcome" && (
            <Welcome
              claudeCode={tools && tools.claude !== null}
              how={how}
              who={who}
              onSkip={() => onDone("back")}
              onStart={() => goOn("welcome")}
            />
          )}
          {isStep(at) && (
            <>
              <StepBody step={at} {...{ mac, tools, look, signIns, who }} />
              <StepFoot
                step={at}
                done={who[at] !== null}
                onBack={() => setAt(STEPS[STEPS.indexOf(at) - 1] ?? "welcome")}
                onNext={() => goOn(at)}
                onSkipAll={() => onDone("back")}
              />
            </>
          )}
          {at === "end" && <End who={who} failed={failed} onDone={onDone} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Welcome(props: {
  /** Whether Claude Code is on this computer; null while it is looked for. */
  claudeCode: boolean | null;
  how: (step: Step) => How;
  who: Who;
  onSkip: () => void;
  onStart: () => void;
}) {
  const { claudeCode, how, who } = props;
  return (
    <>
      <h1 tabIndex={-1}>Welcome to MoonVane</h1>
      <p>
        Run Claude Code sessions side by side, answer them from one place and review what they change. Let's connect
        what you use.
      </p>
      <div className="kd-settings-rows">
        {claudeCode !== null && (
          <Row how={claudeCode ? "done" : "failed"} name="Claude Code">
            {claudeCode ? "Found on this computer" : "Not found on this computer. The first step helps."}
          </Row>
        )}
        <Row how={how("claude")} name="Claude">
          {who.claude ?? "Needed to start a session. About two minutes."}
        </Row>
        <Row how={how("github")} name="GitHub">
          {who.github ?? "Optional. Your pull requests and issues."}
        </Row>
        <Row how={how("azure")} name="Azure DevOps">
          {who.azure ?? "Optional. Your pull requests and work items."}
        </Row>
      </div>
      <footer className="kd-setup-foot">
        <Button variant="quiet" onClick={props.onSkip}>
          Skip setup
        </Button>
        <Button variant="primary" kbd="↵" autoFocus onClick={props.onStart}>
          Set up MoonVane
        </Button>
      </footer>
    </>
  );
}

function StepBody(props: {
  step: Step;
  mac: boolean;
  tools: SetupTools | null;
  look: () => void;
  signIns: SignIns;
  who: Who;
}) {
  const { tools, look, who } = props;
  const { accounts, settings, standing, askClaude, onClaude, onAzure } = props.signIns;
  if (props.step === "claude")
    return (
      <>
        <h1 tabIndex={-1}>Sign in to Claude</h1>
        <p>MoonVane runs Claude Code on your Claude subscription. It needs a token for that, once.</p>
        {tools && (
          <ClaudeStep
            account={standing.claude}
            path={tools.claude}
            onLook={look}
            onAsk={askClaude}
            onAccount={onClaude}
          />
        )}
      </>
    );
  if (props.step === "github")
    return (
      <>
        <h1 tabIndex={-1}>Connect GitHub</h1>
        <p>
          See your pull requests and issues in the repositories you pick. MoonVane uses the GitHub CLI's sign-in and
          keeps no token of its own.
        </p>
        {tools && standing.github && (
          <GitHubStep
            gitHub={accounts.gitHub}
            state={standing.github}
            tracked={settings?.trackedRepositories ?? {}}
            found={tools.gh !== null}
            mac={props.mac}
            onLook={look}
          />
        )}
      </>
    );
  return (
    <>
      <h1 tabIndex={-1}>Connect Azure DevOps</h1>
      <p>See the pull requests that wait for you and the work items that are yours.</p>
      {settings && (
        <DevOpsAccount devOps={accounts.devOps} team={settings.team} follow={accounts.follow} onState={onAzure}>
          {tools && !tools.az && !who.azure && (
            <div className="kd-setup-pair kd-settings-rows">
              <Row how="later" name="No Azure CLI on this computer">
                A token works without it. Once it is installed, MoonVane can use its sign-in.
              </Row>
              <OutLink href="https://learn.microsoft.com/cli/azure/install-azure-cli">How to install it</OutLink>
            </div>
          )}
          {tools?.az && !who.azure && (
            <div className="kd-settings-rows">
              <SignInCommand tool="az" command="az login" title="Signed out of the Azure CLI?">
                Sign in to it here, then press Use the Azure CLI.
              </SignInCommand>
            </div>
          )}
        </DevOpsAccount>
      )}
    </>
  );
}

function StepFoot(props: { step: Step; done: boolean; onBack: () => void; onNext: () => void; onSkipAll: () => void }) {
  // No session starts without Claude, so there is nothing to go on to from there.
  const [skip, skipped] =
    props.step === "claude" ? ["Skip setup", props.onSkipAll] : [`Skip ${NAMES[props.step]}`, props.onNext];
  return (
    <footer className="kd-setup-foot">
      <Button variant="quiet" onClick={props.onBack}>
        Back
      </Button>
      {props.done ? (
        <Button variant="primary" kbd="↵" autoFocus onClick={props.onNext}>
          Next
        </Button>
      ) : (
        <Button variant="secondary" onClick={skipped}>
          {skip}
        </Button>
      )}
    </footer>
  );
}

function End(props: { who: Who; failed: Record<Step, boolean>; onDone: (to: "home" | "tour") => void }) {
  const { who, failed, onDone } = props;
  return (
    <>
      <h1 tabIndex={-1}>You're ready</h1>
      <p>Pick a folder and tell Claude what to work on.</p>
      <div className="kd-settings-rows">
        {STEPS.map((step) => (
          <Row key={step} how={who[step] ? "done" : failed[step] ? "failed" : "skipped"} name={NAMES[step]}>
            {who[step] ??
              `${failed[step] ? "Doesn't work yet" : "Skipped"}. Connect it any time in Settings › Accounts.`}
          </Row>
        ))}
      </div>
      <footer className="kd-setup-foot">
        <Button variant="secondary" onClick={() => onDone("tour")}>
          Take the tour
        </Button>
        <Button variant="primary" kbd="↵" autoFocus onClick={() => onDone("home")}>
          Start your first session
        </Button>
      </footer>
    </>
  );
}
