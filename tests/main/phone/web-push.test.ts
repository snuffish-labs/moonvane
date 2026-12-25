import { createPublicKey, verify } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { encrypted, newSigningKey, push, pushToOf, signature } from "../../../src/main/phone/web-push.js";

const bytes = (text: string) => Buffer.from(text, "base64url");
// RFC 8291, section 5.
const BROWSER = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};
const APPLE = "https://web.push.apple.com/QGuQ";
afterEach(() => vi.unstubAllGlobals());

it("encrypts a message as RFC 8291's example has it, and never the same way twice", () => {
  const text = "When I grow up, I want to be a watermelon";
  const fixed = { key: bytes("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), salt: bytes("DGv6ra1nlYgDCS1FRnbzlw") };
  expect(encrypted(text, BROWSER, fixed).toString("base64url")).toBe(
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  );
  expect(encrypted(text, BROWSER)).not.toEqual(encrypted(text, BROWSER));
});

it("signs for the push service with a key that checks out, for less than a day", () => {
  const key = newSigningKey();
  const [, token = "", shown] = /^vapid t=(.+), k=(.+)$/.exec(signature(APPLE, key, 1_000_000)) ?? [];
  expect(shown).toBe(key.publicKey);
  const [head = "", claims = "", signed = ""] = token.split(".");
  expect(JSON.parse(bytes(claims).toString())).toEqual({
    aud: "https://web.push.apple.com",
    exp: 1000 + 12 * 3600,
    sub: "https://github.com/snuffish-labs/moonvane",
  });
  const point = bytes(key.publicKey);
  const [x, y] = [point.toString("base64url", 1, 33), point.toString("base64url", 33)];
  const check = createPublicKey({ key: { kty: "EC", crv: "P-256", x, y }, format: "jwk" });
  const said = Buffer.from(`${head}.${claims}`);
  expect(verify("sha256", said, { key: check, dsaEncoding: "ieee-p1363" }, bytes(signed))).toBe(true);
});

it("takes only an address of Apple's push service, with whole keys", () => {
  const given = (endpoint: string, keys: object = BROWSER) => pushToOf({ endpoint, keys });
  expect(given(APPLE)).toEqual({ endpoint: APPLE, ...BROWSER });
  for (const url of [
    "http://web.push.apple.com/x",
    "https://web.push.apple.com:8443/x",
    "https://push.apple.com.example.com/x",
    "https://evilpush.apple.com/x",
    "https://127.0.0.1/x",
    "nonsense",
  ])
    expect([url, given(url)]).toEqual([url, null]);
  expect(given(APPLE, { ...BROWSER, auth: "short" })).toBeNull();
  expect(given(APPLE, { ...BROWSER, p256dh: BROWSER.auth })).toBeNull();
  expect(pushToOf(null)).toBeNull();
});

it("sends it sealed, says when the phone no longer takes any, and fails on any other refusal", async () => {
  const asked: [string, RequestInit][] = [];
  let status = 201;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    asked.push([url, init]);
    return new Response(status === 201 ? null : "BadJwtToken", { status });
  });
  const send = () => push("Refund table needs you", { endpoint: APPLE, ...BROWSER }, newSigningKey());
  expect(await send()).toBe(true);
  const [url, init] = asked[0] ?? [];
  expect([url, init?.redirect]).toEqual([APPLE, "error"]);
  expect(Buffer.from(init?.body as Uint8Array).includes("Refund")).toBe(false);
  status = 410;
  expect(await send()).toBe(false);
  status = 403;
  await expect(send()).rejects.toThrow("The push service answered 403: BadJwtToken");
});
