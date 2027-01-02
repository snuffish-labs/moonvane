// The guided start (plan GS, boards GS-*): what a new user meets, one step at a time over the whole window. One AI
// provider (Claude or Antigravity) is needed; GitHub and Azure DevOps can wait. What is done is read from the sign-ins
// themselves, so quitting halfway loses nothing.

import type { DevOpsState } from "@moonvane/azure-devops/protocol";
import type { ProviderId } from "@moonvane/core/protocol";
import type { GitHubState } from "@moonvane/github/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ClaudeAccountState } from "../../main/settings/claude-token.js";
import type { SetupTools } from "../../main/setup/tools.js";
import type { ProviderStatus, SettingsSnapshot } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { bridge } from "../bridge.js";
import { Ground, Sky } from "../chat/EmptySession.js";
import { errorText } from "../error-text.js";
import { DevOpsAccount } from "../settings/Accounts.js";
import { AntigravityStep, antigravityWho } from "./AntigravityStep.js";
import { ClaudeStep, claudeWho } from "./ClaudeStep.js";
import { GitHubStep, gitHubWho } from "./GitHubStep.js";
import { type How, Mark, OutLink, Row, SignInCommand } from "./parts.js";
import "../settings/settings.css";
import "./setup.css";

const STEPS = ["claude", "github", "azure"] as const;
type Step = (typeof STEPS)[number];
type At = "welcome" | Step | "end";

const stepName = (step: Step, provider: ProviderId): string => {
  if (step === "claude") return provider === "antigravity" ? "Antigravity" : "Claude";
  return step === "github" ? "GitHub" : "Azure DevOps";
};

/** Where each sign-in is; null while it is asked. */
type Standing = {
  claude: ClaudeAccountState | null;
  antigravity: ProviderStatus | null;
  github: GitHubState | null;
  azure: DevOpsState | null;
};

/** What stands for a step whose sign-in works, by who it is; null while it doesn't. */
const whoIn = ({ claude, antigravity, github, azure }: Standing, provider: ProviderId, tracked: number): Who => ({
  claude:
    provider === "antigravity"
      ? antigravity?.installed && antigravity.signedIn
        ? antigravityWho(antigravity)
        : null
      : claude?.state === "signed-in"
        ? claudeWho(claude.account)
        : null,
  github: gitHubWho(github, tracked),
  azure: azure?.state === "signed-in" ? azure.account.name : null,
});

const failedIn = ({ claude, antigravity, github, azure }: Standing, provider: ProviderId): Record<Step, boolean> => ({
  claude: provider === "antigravity" ? Boolean(antigravity && !antigravity.installed) : claude?.state === "error",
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

/** Checks AI provider CLIs (including `agy`), refreshed whenever the window regains focus. */
function useAntigravityStatus(onError: (error: string) => void) {
  const [antigravity, setAntigravity] = useState<ProviderStatus | null>(null);
  const checkProviders = useCallback(() => {
    const status = bridge().providers?.status;
    if (!status) return;
    void status().then(
      (list) => setAntigravity(list.find((p) => p.id === "antigravity") ?? null),
      (err: unknown) => onError(`Couldn't check provider status: ${errorText(err)}`),
    );
  }, [onError]);
  useEffect(() => {
    checkProviders();
    window.addEventListener("focus", checkProviders);
    return () => window.removeEventListener("focus", checkProviders);
  }, [checkProviders]);
  return { antigravity, checkProviders };
}

/** The sign-ins and the settings beside them. Claude's needs Claude Code, so it is asked once `claudeCode` is there. */
function useSignIns(claudeCode: string | null, antigravity: ProviderStatus | null) {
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
  return { accounts, settings, standing: { claude, antigravity, github, azure }, askClaude, onClaude, onAzure };
}

type SignIns = ReturnType<typeof useSignIns>;
type Who = Record<Step, string | null>;

const isStep = (at: At): at is Step => at !== "welcome" && at !== "end";

function howOf(step: Step, at: At, who: Who, failed: Record<Step, boolean>): How {
  if (who[step]) return "done";
  if (failed[step]) return "failed";
  return step === at ? "now" : "later";
}

function standingOf(step: Step, standing: Standing, provider: ProviderId): unknown {
  if (step === "claude") return provider === "antigravity" ? standing.antigravity : standing.claude;
  return standing[step];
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
  const [pickedProvider, setPickedProvider] = useState<ProviderId | null>(null);
  const { tools, look } = useTools(setError);
  const { antigravity, checkProviders } = useAntigravityStatus(setError);
  useWindowBehind();
  const signIns = useSignIns(tools && tools.claude, antigravity);
  const provider: ProviderId = pickedProvider ?? signIns.settings?.defaultProvider ?? "claude";
  const pickProvider = (next: ProviderId) => {
    early.current = false;
    setError(null);
    const save = signIns.accounts.set;
    if (!save) {
      setPickedProvider(next);
      return;
    }
    void save("defaultProvider", next).then(
      () => setPickedProvider(next),
      (err: unknown) => setError(`Couldn't save default provider: ${errorText(err)}`),
    );
  };
  const who = whoIn(signIns.standing, provider, Object.keys(signIns.settings?.trackedRepositories ?? {}).length);
  const failed = failedIn(signIns.standing, provider);
  const how = (step: Step) => howOf(step, at, who, failed);
  /** The first step after `from` that still has something to do. */
  const goOn = (from: At) => {
    const next = STEPS.slice(STEPS.indexOf(from as Step) + 1).find((step) => !who[step]);
    early.current = next !== undefined && standingOf(next, signIns.standing, provider) === null;
    setError(null);
    setAt(next ?? "end");
  };
  // A step reached before its sign-in was answered is passed over all the same, if that turns out to work.
  useEffect(() => {
    if (!early.current || !isStep(at) || standingOf(at, signIns.standing, provider) === null) return;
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
                {stepName(step, provider)}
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
              antigravity={antigravity}
              provider={provider}
              how={how}
              who={who}
              onSkip={() => onDone("back")}
              onStart={() => goOn("welcome")}
            />
          )}
          {isStep(at) && (
            <>
              <StepBody
                step={at}
                {...{ mac, tools, look, signIns, who, provider, onPickProvider: pickProvider, checkProviders }}
              />
              <StepFoot
                step={at}
                provider={provider}
                done={who[at] !== null}
                onBack={() => setAt(STEPS[STEPS.indexOf(at) - 1] ?? "welcome")}
                onNext={() => goOn(at)}
                onSkipAll={() => onDone("back")}
              />
            </>
          )}
          {at === "end" && <End provider={provider} who={who} failed={failed} onDone={onDone} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function welcomeAntigravityNote(antigravity: ProviderStatus): string {
  if (antigravity.installed && antigravity.signedIn) return antigravityWho(antigravity);
  if (antigravity.installed) return "Installed. Optional, or run agy auth login to use instead of Claude.";
  return "Optional. Install agy to run Antigravity sessions.";
}

function Welcome(props: {
  /** Whether Claude Code is on this computer; null while it is looked for. */
  claudeCode: boolean | null;
  antigravity: ProviderStatus | null;
  provider: ProviderId;
  how: (step: Step) => How;
  who: Who;
  onSkip: () => void;
  onStart: () => void;
}) {
  const { claudeCode, antigravity, provider, how, who } = props;
  const claudeNote =
    provider === "claude"
      ? (who.claude ?? "Needed to start a session. About two minutes.")
      : "Optional while Antigravity is your default provider.";
  return (
    <>
      <h1 tabIndex={-1}>Welcome to MoonVane</h1>
      <p>
        Run AI coding sessions side by side, answer them from one place and review what they change. Let's connect what
        you use.
      </p>
      <div className="kd-settings-rows">
        {claudeCode !== null && (
          <Row how={claudeCode ? "done" : "failed"} name="Claude Code">
            {claudeCode ? "Found on this computer" : "Not found on this computer. The first step helps."}
          </Row>
        )}
        <Row how={provider === "claude" ? how("claude") : "later"} name="Claude">
          {claudeNote}
        </Row>
        {antigravity !== null && (
          <Row how={antigravity.installed && antigravity.signedIn ? "done" : "later"} name="Antigravity">
            {welcomeAntigravityNote(antigravity)}
          </Row>
        )}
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

function ProviderSwitch({ provider, onPick }: { provider: ProviderId; onPick: (provider: ProviderId) => void }) {
  return (
    <div className="kd-settings-rows">
      <div className="kd-settings-row">
        <div className="kd-settings-text">
          <span className="kd-settings-label" id="kd-setup-provider">
            Default provider
          </span>
          <span className="kd-settings-note">
            Choose which AI provider new sessions start with. You can switch any time in Settings › Accounts.
          </span>
        </div>
        <RadioGroup
          className="kd-segmented"
          aria-labelledby="kd-setup-provider"
          value={provider}
          onValueChange={(value) => {
            if (value === "claude" || value === "antigravity") onPick(value);
          }}
        >
          {/* biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names. */}
          <label className="kd-segment">
            <Radio value="claude" className="kd-sr-only" />
            Claude
          </label>
          {/* biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names. */}
          <label className="kd-segment">
            <Radio value="antigravity" className="kd-sr-only" />
            Antigravity
          </label>
        </RadioGroup>
      </div>
    </div>
  );
}

function StepBody(props: {
  step: Step;
  mac: boolean;
  tools: SetupTools | null;
  look: () => void;
  signIns: SignIns;
  who: Who;
  provider: ProviderId;
  onPickProvider: (provider: ProviderId) => void;
  checkProviders: () => void;
}) {
  const { tools, look, who, provider, onPickProvider, checkProviders } = props;
  const { accounts, settings, standing, askClaude, onClaude, onAzure } = props.signIns;
  if (props.step === "claude")
    return (
      <>
        <h1 tabIndex={-1}>{provider === "antigravity" ? "Connect Antigravity" : "Sign in to Claude"}</h1>
        <p>
          {provider === "antigravity"
            ? "MoonVane runs Antigravity sessions through the agy CLI and never reads your login."
            : "MoonVane runs Claude Code on your Claude subscription. It needs a token for that, once."}
        </p>
        <ProviderSwitch provider={provider} onPick={onPickProvider} />
        {provider === "antigravity" ? (
          <AntigravityStep status={standing.antigravity} onCheck={checkProviders} />
        ) : (
          tools && (
            <ClaudeStep
              account={standing.claude}
              path={tools.claude}
              onLook={look}
              onAsk={askClaude}
              onAccount={onClaude}
            />
          )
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

function StepFoot(props: {
  step: Step;
  provider: ProviderId;
  done: boolean;
  onBack: () => void;
  onNext: () => void;
  onSkipAll: () => void;
}) {
  // No session starts without an AI provider, so there is nothing to go on to from step 1.
  const [skip, skipped] =
    props.step === "claude"
      ? ["Skip setup", props.onSkipAll]
      : [`Skip ${stepName(props.step, props.provider)}`, props.onNext];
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

function End(props: {
  provider: ProviderId;
  who: Who;
  failed: Record<Step, boolean>;
  onDone: (to: "home" | "tour") => void;
}) {
  const { provider, who, failed, onDone } = props;
  return (
    <>
      <h1 tabIndex={-1}>You're ready</h1>
      <p>Pick a folder and tell {provider === "antigravity" ? "Antigravity" : "Claude"} what to work on.</p>
      <div className="kd-settings-rows">
        {STEPS.map((step) => (
          <Row
            key={step}
            how={who[step] ? "done" : failed[step] ? "failed" : "skipped"}
            name={stepName(step, provider)}
          >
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
