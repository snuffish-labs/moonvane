// @vitest-environment jsdom
import type { Discussions, ExplainedBuild, Inbox, Work } from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { narrowTo, useNarrowed } from "../../../src/renderer/places/narrowed.js";
import { PlaceSwitch } from "../../../src/renderer/places/PlaceSwitch.js";
import { placesAmong } from "../../../src/renderer/places/places.js";
import { keyText } from "../../../src/shared/key-map.js";
import { onGitHub } from "../../../src/shared/place.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const synced = (items: object[]) => ({ state: "synced", items }) as object;
const item = (organization: string, project: string) => ({ organization, project });

describe("the places there are", () => {
  it("are those of all that was read, the fullest first, a project once with its repositories", () => {
    const pull = (repository: string) => ({ organization: "harbor", project: "Map", repository });
    const places = placesAmong({
      work: synced([item("example-labs/atlas", "atlas"), item("Harbor", "Map")]) as Work,
      discussions: synced([item("Example-Labs/Atlas", "Atlas")]) as Discussions,
      inbox: { state: "synced", pulls: [pull("tiles"), pull("Map"), { ...pull("atlas"), host: "github" }] } as Inbox,
      builds: [{ ...item("harbor", "Map"), repository: "api" } as ExplainedBuild],
      others: [{ id: "/Users/me/dotfiles", name: "dotfiles" }],
    });
    expect(places).toEqual([
      { id: "dev.azure.com/harbor/map", name: "Map", repositories: ["api", "tiles"] },
      // Another owner has one of the same name.
      { id: "github.com/example-labs/atlas", name: "example-labs/atlas", repositories: [] },
      { id: "github.com/harbor/atlas", name: "harbor/atlas", repositories: [] },
      { id: "/Users/me/dotfiles", name: "dotfiles", repositories: [] },
    ]);
  });
});

const Repository = () => <i>{useNarrowed()?.repository?.name ?? "whole"}</i>;
const Shown = () => <p>{useNarrowed()?.place.name ?? "all"}</p>;

describe("the switch", () => {
  const atlas = { ...onGitHub("example-labs", "atlas"), repositories: [] };
  const map = { id: "dev.azure.com/harbor/map", name: "Map", repositories: ["api", "tiles"] };
  const show = (places = [map, atlas]) =>
    render(
      <>
        <PlaceSwitch places={places} mac />
        <Shown />
        <input aria-label="Find" />
      </>,
    );
  const button = () => screen.queryByRole("button", { name: /^Show: / });
  const pick = (name: RegExp) =>
    act(async () => void fireEvent.click(await screen.findByRole("menuitemradio", { name })));

  it("narrows every list to one place, says which, and has them all back", async () => {
    show();
    expect(button()?.textContent).toBe("Everywhere⇧F");
    fireEvent.click(button() as HTMLElement);
    expect((await screen.findByRole("menuitemradio", { name: /^Map/ })).textContent).toBe("Mapapi, tiles");
    await pick(/^atlas/);
    expect(button()?.textContent).toBe("atlas⇧F");
    expect(screen.getByText("atlas", { selector: "p" })).toBeTruthy();
    // The next start shows the same.
    cleanup();
    show();
    expect(button()?.textContent).toBe("atlas⇧F");
    fireEvent.click(button() as HTMLElement);
    await pick(/^Everywhere/);
    expect(screen.getByText("all")).toBeTruthy();
  });

  it("brings a whole project back when one of its repositories was picked", async () => {
    narrowTo(map, { id: "r-api", name: "api" });
    show();
    render(<Repository />);
    expect(screen.getByText("api", { selector: "i" })).toBeTruthy();
    fireEvent.click(button() as HTMLElement);
    await pick(/^Map/);
    expect(screen.getByText("whole")).toBeTruthy();
    expect(button()?.textContent).toBe("Map⇧F");
  });

  it("isn't there with one place, unless that would leave no way back from another", () => {
    show([atlas]);
    expect(button()).toBeNull();
    act(() => narrowTo(onGitHub("example-labs", "gone")));
    expect(button()?.textContent).toBe("gone⇧F");
  });

  it.each(["Shift+F", ...NEW_KEYS])("opens with %s, but not while you type", async (key) => {
    bindKeys({ "window.place": key });
    show();
    expect(button()?.textContent).toBe(`Everywhere${keyText(key, true)}`);
    if (key === "Shift+F") {
      screen.getByRole("textbox").focus();
      pressKey(key);
      expect(screen.queryByRole("menu")).toBeNull();
      screen.getByRole("textbox").blur();
    }
    pressKey(key);
    expect(await screen.findByRole("menu", { name: "Show" })).toBeTruthy();
  });
});
