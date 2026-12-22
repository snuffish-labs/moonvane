// @vitest-environment jsdom
import type { Work, WorkTrouble } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkBand } from "../../../src/renderer/devops/WorkBand.js";

const time = (at: Date) => at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const read = new Date(2026, 0, 20, 9, 12);
const next = new Date(2026, 0, 20, 9, 17);
const now = new Date(2026, 0, 20, 9, 13).getTime();
const fine = { error: null, signInRefused: false, offline: false, next: null } as const;

function show(
  trouble: Partial<WorkTrouble>,
  failures: { organization: string; error: string; partial: boolean }[] = [],
) {
  const work = {
    state: "synced",
    at: read.toISOString(),
    items: [],
    failures,
    ...fine,
    ...trouble,
  } as Extract<Work, { state: "synced" }>;
  const onRetry = vi.fn();
  const onSignIn = vi.fn();
  render(<WorkBand work={work} now={now} onRetry={onRetry} onSignIn={onSignIn} />);
  return { onRetry, onSignIn };
}

afterEach(cleanup);

describe("the band over what was read", () => {
  it("isn't there while the latest read is the one shown", () => {
    show({});
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says you are offline and when the list was read", () => {
    show({ error: "MoonVane can't reach Azure DevOps", offline: true, next: next.toISOString() });
    expect(screen.getByRole("status").textContent).toContain(
      `You are offline. This is what was read at ${time(read)}.`,
    );
  });

  it("names the day when the list was read before today", () => {
    render(
      <WorkBand
        work={{
          state: "synced",
          at: read.toISOString(),
          items: [],
          failures: [],
          error: "x",
          signInRefused: false,
          offline: true,
          next: null,
        }}
        now={new Date(2026, 0, 22, 9).getTime()}
        onRetry={vi.fn()}
        onSignIn={vi.fn()}
      />,
    );
    const day = read.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
    expect(screen.getByRole("status").textContent).toContain(`read ${day}, ${time(read)}.`);
  });

  it("says which error Azure DevOps gave and when the next try is, and tries again on the button", () => {
    const { onRetry } = show({
      error: "Azure DevOps answered 503 Service Unavailable for /shop/_apis/wit/wiql",
      next: next.toISOString(),
    });
    const band = screen.getByRole("status").textContent;
    expect(band).toContain("Azure DevOps answered with an error (503).");
    expect(band).toContain(`Next try at ${time(next)}.`);
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("says an error of any other kind in its own words", () => {
    show({ error: "The Azure DevOps sync stopped (exit code 1)" });
    expect(screen.getByRole("status").textContent).toContain("The Azure DevOps sync stopped (exit code 1)");
  });

  it("asks for a new sign-in when this one has run out", () => {
    const { onSignIn } = show({ error: "Azure DevOps refused the sign-in", signInRefused: true });
    expect(screen.getByRole("status").textContent).toContain("Your Azure DevOps sign-in has run out.");
    fireEvent.click(screen.getByRole("button", { name: /^Sign in/ }));
    expect(onSignIn).toHaveBeenCalledOnce();
  });

  it("says which token works when Azure DevOps refused this one", () => {
    const why = "A token needs to be made for shop, with Code (Read & write).";
    show({ error: `Azure DevOps refused the sign-in. ${why}`, signInRefused: true });
    expect(screen.getByRole("status").textContent).toContain(`has run out. ${why} This is what was read`);
  });

  it("names an organization that couldn't be read beside the ones that could", () => {
    show({}, [{ organization: "club", error: "Azure DevOps answered 503", partial: false }]);
    expect(screen.getByRole("status").textContent).toContain("club couldn't be read.");
    cleanup();
    show({}, [{ organization: "club", error: "Payments no longer has the state Doing", partial: true }]);
    expect(screen.getByRole("status").textContent).toContain("Some of your items in club are left out.");
  });

  it("keeps the reason Azure DevOps gave, without the address", () => {
    const error = "Azure DevOps answered 403 Forbidden for /club/_apis/wit/wiql: You can't read work items here";
    show({ error });
    expect(screen.getByRole("status").textContent).toContain(
      "Azure DevOps answered with an error (403). You can't read work items here.",
    );
    cleanup();
    show({}, [{ organization: "club", error, partial: false }]);
    const band = screen.getByRole("status").textContent;
    expect(band).toContain("You can't read work items here.");
    expect(band).not.toContain("_apis");
  });

  it("says to run az login when the Azure CLI's sign-in ran out, and tries again after it", () => {
    const { onRetry } = show({
      error: "The Azure CLI has no sign-in MoonVane can use. Run az login, then try again. AADSTS700082: expired",
      signInRefused: true,
    });
    const band = screen.getByRole("status").textContent;
    expect(band).toContain("Your Azure DevOps sign-in has run out.");
    expect(band).toContain("Run az login, then try again. AADSTS700082: expired.");
    expect(screen.queryByRole("button", { name: /^Sign in/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("names the organizations the last good read couldn't read", () => {
    show({ error: "MoonVane can't reach Azure DevOps", offline: true }, [
      { organization: "club", error: "Azure DevOps answered 503", partial: false },
      { organization: "shop", error: "Payments no longer has the state Doing", partial: true },
    ]);
    const band = screen.getByRole("status").textContent;
    expect(band).toContain("Items in club are from an earlier read, or missing.");
    expect(band).toContain("Some of your items in shop are left out.");
  });
});
