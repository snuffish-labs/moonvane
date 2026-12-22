// People's pictures from Azure DevOps, for the window's avatars. The window gets a picture as a data URL, never an
// address or the sign-in. No Electron import: main passes `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { type Json, send } from "./get.js";

/** Which picture: the organization, and the person's descriptor in it, as `avatarOf` found them. */
type AvatarRef = { organization: string; descriptor: string };

const HREF = /\/_apis\/GraphProfile\/MemberAvatars\/(\w[\w.-]*)$/i;
const REF = /^([^/]+)\/(\w[\w.-]*)$/;
const PICTURE = /^image\/(png|jpeg|gif)$/;

/**
 * The name the window asks for a person's picture by, `organization/descriptor`; nothing when Azure DevOps links none.
 * Only the descriptor of the link is kept, so the sign-in never goes to an address an answer names.
 */
export function avatarOf(organization: string, identity: Json): { avatar?: string } {
  const links = isObject(identity._links) ? identity._links : {};
  const href = isObject(links.avatar) ? links.avatar.href : null;
  const descriptor = typeof href === "string" ? HREF.exec(href)?.[1] : undefined;
  return descriptor ? { avatar: `${organization}/${descriptor}` } : {};
}

/** An avatar's name from the window, checked where it enters main. */
export function avatarRefOf(value: unknown): AvatarRef {
  const [, organization, descriptor] = (typeof value === "string" && REF.exec(value)) || [];
  if (!organization || !descriptor) throw new Error("An avatar is named by its organization and descriptor");
  return { organization, descriptor };
}

/** The picture as a data URL, 44px square: twice the size an avatar shows at. */
export async function avatarPicture(ref: AvatarRef, auth: string, fetcher: typeof fetch): Promise<string> {
  const url = `https://dev.azure.com/${encodeURIComponent(ref.organization)}/_apis/GraphProfile/MemberAvatars/${ref.descriptor}?size=1`;
  const res = await send(url, auth, fetcher);
  // Azure DevOps adds its API version to the type: "image/png; api-version=7.1".
  const type = (res.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (!PICTURE.test(type)) throw new Error(`Azure DevOps sent ${type || "no type"} for a person's picture`);
  return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
}
