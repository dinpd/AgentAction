import assert from "node:assert/strict";
import { test } from "node:test";
import { contextFromEnv, gatewayFromUrl } from "../src/stdio.ts";
import { AUDIT_KEY, call, connect, claimsAt, jsonResponse, makeKey, sign } from "./helpers.ts";

test("the gateway URL must be https, except for localhost, and carry no credentials", () => {
  assert.equal(gatewayFromUrl(undefined), undefined);
  assert.ok(gatewayFromUrl("https://gateway.example.com"));
  assert.ok(gatewayFromUrl("http://localhost:8787"));
  assert.throws(() => gatewayFromUrl("http://gateway.example.com"), /https/);
  assert.throws(() => gatewayFromUrl("https://user:pw@gateway.example.com"), /credentials/);
  assert.throws(() => gatewayFromUrl("not a url"));
});

test("the stdio context calls the configured gateway URL with the audit key from the environment", async () => {
  const key = await makeKey("kid-1");
  const seen: Array<{ url: string; authorization: string | null }> = [];
  const fetcher = (async (url: string, init?: RequestInit) => {
    seen.push({ url, authorization: new Headers(init?.headers).get("authorization") });
    return url.endsWith("/.well-known/jwks.json") ? jsonResponse({ keys: [key.jwk] }) : jsonResponse({ events: [{ audit_id: "a1" }], next_cursor: "a1" });
  }) as typeof fetch;
  const client = await connect(contextFromEnv({ AGENTACTION_GATEWAY_URL: "https://gw.example.com/base/", AGENTACTION_AUDIT_KEY: AUDIT_KEY }, fetcher));

  const trail = await call(client, "get_audit_trail", { workspace_id: "acme" });
  assert.equal(trail.structuredContent!.next_cursor, "a1");
  assert.equal(seen[0].url.startsWith("https://gw.example.com/base/tenants/acme/audit/events?"), true);
  assert.equal(seen[0].authorization, `Bearer ${AUDIT_KEY}`);

  const receipt = await sign(key, claimsAt(Math.floor(Date.now() / 1000)));
  const verified = await call(client, "verify_receipt", { receipt });
  assert.equal(verified.structuredContent!.valid, true);
  assert.equal(seen[1].url, "https://gw.example.com/base/.well-known/jwks.json");
  assert.equal(seen[1].authorization, null, "the audit key is not sent when fetching public keys");
});

test("without a gateway URL, receipt and audit tools say so and check_mcp_server still refuses private targets", async () => {
  const client = await connect(contextFromEnv({}));
  assert.match((await call(client, "verify_receipt", { receipt: "a.b.c" })).content[0].text, /not configured/);
  assert.match((await call(client, "get_audit_trail", { workspace_id: "acme", audit_key: AUDIT_KEY })).content[0].text, /not configured/);
  assert.equal((await call(client, "check_mcp_server", { url: "https://10.0.0.1/mcp" })).isError, true);
});
