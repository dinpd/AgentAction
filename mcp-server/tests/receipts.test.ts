import assert from "node:assert/strict";
import { test } from "node:test";
import { JwksCache, extractReceiptJws, gatewayJwks, verifyReceipt } from "../src/receipts.ts";
import { AUDIENCE, ISSUER, claimsAt, fakeGateway, jsonResponse, makeKey, sign, tamper } from "./helpers.ts";

const NOW = 1_800_000_000_000;
const seconds = NOW / 1000;
const key = await makeKey("kid-1");
const other = await makeKey("kid-1");
const keys = () => new JwksCache(async () => [key.jwk]);
const verify = (receipt: unknown, overrides: Partial<Parameters<typeof verifyReceipt>[1]> = {}) =>
  verifyReceipt(receipt, { keys: keys(), issuer: ISSUER, audience: AUDIENCE, now: () => NOW, ...overrides });

test("a receipt signed by the gateway key is valid and its claims are verified", async () => {
  const result = await verify(await sign(key, claimsAt(seconds)));
  assert.equal(result.valid, true);
  assert.equal(result.reason_code, "valid");
  assert.equal(result.claims_verified, true);
  assert.deepEqual(result.checks, { format: "pass", algorithm: "pass", signature: "pass", issuer: "pass", audience: "pass", expiry: "pass" });
  assert.equal((result.claims!.receipt as any).tool, "refund");
  assert.equal(result.expires_at, new Date((seconds + 300) * 1000).toISOString());
});

test("a tampered receipt is invalid and its claims are marked unverified", async () => {
  const jws = await sign(key, claimsAt(seconds));
  const result = await verify(tamper(jws, (claims) => { claims.receipt.amount = 25000; }));
  assert.equal(result.valid, false);
  assert.equal(result.reason_code, "signature_invalid");
  assert.equal(result.claims_verified, false);
  assert.equal(result.checks.signature, "fail");
});

test("a receipt with a damaged signature is invalid", async () => {
  const jws = await sign(key, claimsAt(seconds));
  const parts = jws.split(".");
  const flipped = (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
  assert.equal((await verify(`${parts[0]}.${parts[1]}.${flipped}`)).reason_code, "signature_invalid");
});

test("an expired receipt is invalid even though its signature is genuine", async () => {
  const result = await verify(await sign(key, claimsAt(seconds, { exp: seconds - 1 })));
  assert.equal(result.valid, false);
  assert.equal(result.reason_code, "expired");
  assert.equal(result.checks.signature, "pass");
  assert.equal(result.claims_verified, true);
});

test("a receipt without an expiry or issued in the future is invalid", async () => {
  assert.equal((await verify(await sign(key, claimsAt(seconds, { exp: undefined })))).reason_code, "missing_expiry");
  assert.equal((await verify(await sign(key, claimsAt(seconds, { iat: seconds + 3600 })))).reason_code, "not_yet_valid");
});

test("a receipt signed by a different key with the same kid is invalid", async () => {
  const result = await verify(await sign(other, claimsAt(seconds)));
  assert.equal(result.valid, false);
  assert.equal(result.reason_code, "signature_invalid");
});

test("a receipt whose kid is not in the key set is invalid", async () => {
  const result = await verify(await sign(await makeKey("rotated-away"), claimsAt(seconds)));
  assert.equal(result.reason_code, "key_not_found");
});

test("only RS256 is accepted: none and HS256 receipts are refused", async () => {
  const jws = await sign(key, claimsAt(seconds));
  const unsigned = tamper(jws, () => {}).split(".");
  const header = (alg: string) => Buffer.from(JSON.stringify({ alg, kid: "kid-1" })).toString("base64url");
  assert.equal((await verify(`${header("none")}.${unsigned[1]}.${unsigned[2]}`)).reason_code, "algorithm_not_allowed");
  assert.equal((await verify(`${header("HS256")}.${unsigned[1]}.${unsigned[2]}`)).reason_code, "algorithm_not_allowed");
});

test("issuer and audience must match", async () => {
  assert.equal((await verify(await sign(key, claimsAt(seconds, { iss: "someone-else" })))).reason_code, "issuer_mismatch");
  assert.equal((await verify(await sign(key, claimsAt(seconds, { aud: "other-provider" })))).reason_code, "audience_mismatch");
  assert.equal((await verify(await sign(key, claimsAt(seconds, { aud: ["x", AUDIENCE] })))).valid, true);
});

test("a receipt object missing from the signed claims is invalid", async () => {
  assert.equal((await verify(await sign(key, claimsAt(seconds, { receipt: undefined })))).reason_code, "missing_receipt");
  assert.equal((await verify(await sign(key, claimsAt(seconds, { jti: "dec_other" })))).reason_code, "claims_inconsistent");
});

test("malformed input is invalid, not an error", async () => {
  for (const input of ["", "not-a-jws", "a.b.c", "a.b", `${"x".repeat(20000)}`, 42, null, {}, { jws: 7 }]) {
    const result = await verify(input);
    assert.equal(result.valid, false);
    assert.equal(result.reason_code, "malformed");
  }
});

test("a receipt can be passed as a string, a jws object, an authorize response or JSON text", async () => {
  const jws = await sign(key, claimsAt(seconds));
  assert.equal(extractReceiptJws(jws), jws);
  for (const shape of [{ jws }, { allow: true, authorization_receipt: { jws } }, JSON.stringify({ jws }), `Bearer ${jws}`, `  ${jws}\n`]) {
    assert.equal((await verify(shape)).valid, true);
  }
});

test("the key set is cached, and an unknown kid refreshes it at most once per interval", async () => {
  let loads = 0, now = NOW;
  const rotated = await makeKey("kid-2");
  let current = [key.jwk];
  const cache = new JwksCache(async () => { loads++; return current; }, 300_000, 30_000, () => now);
  const run = (receipt: string) => verifyReceipt(receipt, { keys: cache, issuer: ISSUER, audience: AUDIENCE, now: () => NOW });

  assert.equal((await run(await sign(key, claimsAt(seconds)))).valid, true);
  assert.equal((await run(await sign(key, claimsAt(seconds)))).valid, true);
  assert.equal(loads, 1, "cached");

  const fresh = await sign(rotated, claimsAt(seconds));
  assert.equal((await run(fresh)).reason_code, "key_not_found");
  assert.equal(loads, 1, "no refresh inside the minimum interval");

  now += 31_000; current = [key.jwk, rotated.jwk];
  assert.equal((await run(fresh)).valid, true);
  assert.equal(loads, 2, "refreshed on an unknown kid");

  now += 301_000;
  await run(fresh);
  assert.equal(loads, 3, "refreshed after the ttl");
});

test("gatewayJwks reads the gateway key set through the gateway and keeps only RSA keys", async () => {
  const gateway = fakeGateway(() => jsonResponse({ keys: [key.jwk, { kty: "EC", kid: "ec" }, { kty: "RSA", kid: "no-modulus" }] }));
  const loaded = await gatewayJwks(gateway)();
  assert.deepEqual(gateway.calls.map((c) => c.path), ["/.well-known/jwks.json"]);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].kid, "kid-1");
});

test("a gateway failure while fetching keys is a tool failure, not an invalid receipt", async () => {
  await assert.rejects(gatewayJwks(fakeGateway(() => new Response("x", { status: 503 })))(), /key set is unavailable \(HTTP 503\)/);
  await assert.rejects(gatewayJwks(fakeGateway(() => { throw new Error("boom"); }))(), /could not be reached/);
  await assert.rejects(gatewayJwks(fakeGateway(() => new Response("<html>")))(), /not valid JSON/);
});

test("out-of-range timestamps give a structured result, not an error", async () => {
  const wild = await verify(await sign(key, claimsAt(seconds, { iat: 1e20, exp: 1e20 })));
  assert.equal(wild.valid, false);
  assert.equal(wild.reason_code, "invalid_timestamp");
  assert.equal(wild.issued_at, undefined);
  assert.equal(wild.expires_at, undefined);
  const tampered = await verify(tamper(await sign(key, claimsAt(seconds)), (claims) => { claims.exp = 1e20; claims.iat = -1e20; }));
  assert.equal(tampered.reason_code, "signature_invalid");
  const expired = await verify(await sign(key, claimsAt(seconds, { exp: -1e20 })));
  assert.equal(expired.reason_code, "invalid_timestamp");
});

test("a signed receipt with only an out-of-range expiry or not-before is invalid with a reason", async () => {
  for (const claim of ["exp", "nbf"]) for (const value of [1e20, -1e20]) {
    const result = await verify(await sign(key, claimsAt(seconds, { [claim]: value })));
    assert.equal(result.valid, false, `${claim}=${value}`);
    assert.match(result.reason_code, /invalid_timestamp|expired/);
  }
});
