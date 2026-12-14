import assert from "node:assert/strict";
import { test } from "node:test";
import { AUDIT_KEY, call, connect, fakeGateway, jsonResponse } from "./helpers.ts";

const events = [{ audit_id: "a2", type: "agentid.decision" }, { audit_id: "a1", type: "agentid.decision" }];
const ok = () => jsonResponse({ events, count: 2, next_cursor: "a1", tenant_id: "acme", auth: { method: "audit_key", key_id: "k1" } });

test("get_audit_trail without a key is a clear tool error and never calls the gateway", async () => {
  const gateway = fakeGateway(ok);
  const result = await call(await connect({ gateway }), "get_audit_trail", { workspace_id: "acme" });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /audit key is required/i);
  assert.equal(gateway.calls.length, 0);
});

test("the key from the Authorization header is sent to the gateway route for the workspace, and events and next_cursor come back", async () => {
  const gateway = fakeGateway(ok);
  const result = await call(await connect({ gateway, auditKey: AUDIT_KEY }), "get_audit_trail", { workspace_id: "acme" });
  assert.equal(result.isError, undefined);
  assert.equal(gateway.calls.length, 1);
  assert.match(gateway.calls[0].path, /^\/tenants\/acme\/audit\/events\?/);
  assert.equal(gateway.calls[0].headers.authorization, `Bearer ${AUDIT_KEY}`);
  assert.deepEqual(result.structuredContent, { workspace_id: "acme", events, count: 2, next_cursor: "a1" });
  assert.ok(!JSON.stringify(result).includes(AUDIT_KEY), "the key is not echoed");
  assert.equal((result.structuredContent as Record<string, unknown>).auth, undefined, "gateway auth context is not passed through");
});

test("filters, limit and the before cursor are passed through to the gateway", async () => {
  const gateway = fakeGateway(ok);
  await call(await connect({ gateway, auditKey: AUDIT_KEY }), "get_audit_trail", {
    workspace_id: "acme", type: "agentid.decision", agent_id: "agent-1", intent_id: "intent-1", tool: "refund",
    approval_id: "ap-1", jit_grant_id: "jit-1", limit: 25, before: "a1",
  });
  const query = new URL(`https://x${gateway.calls[0].path}`).searchParams;
  assert.deepEqual(Object.fromEntries(query), {
    type: "agentid.decision", agent_id: "agent-1", intent_id: "intent-1", tool: "refund", approval_id: "ap-1",
    jit_grant_id: "jit-1", before: "a1", limit: "25",
  });
});

test("the limit defaults to 50 and is capped at 250", async () => {
  const gateway = fakeGateway(ok);
  const client = await connect({ gateway, auditKey: AUDIT_KEY });
  await call(client, "get_audit_trail", { workspace_id: "acme" });
  assert.equal(new URL(`https://x${gateway.calls[0].path}`).searchParams.get("limit"), "50");
  const tooMany = await call(client, "get_audit_trail", { workspace_id: "acme", limit: 1000 });
  assert.equal(tooMany.isError, true, "an over-limit request is refused by the input schema");
  assert.equal(gateway.calls.length, 1);
});

test("the audit_key argument works when no header key is present, and the header wins when both are present", async () => {
  const argumentKey = "aa_audit_" + "B".repeat(43);
  const gateway = fakeGateway(ok);
  await call(await connect({ gateway }), "get_audit_trail", { workspace_id: "acme", audit_key: argumentKey });
  assert.equal(gateway.calls[0].headers.authorization, `Bearer ${argumentKey}`);
  await call(await connect({ gateway, auditKey: AUDIT_KEY }), "get_audit_trail", { workspace_id: "acme", audit_key: argumentKey });
  assert.equal(gateway.calls[1].headers.authorization, `Bearer ${AUDIT_KEY}`);
});

test("gateway 401 and 403 become clear tool errors that do not echo the key", async () => {
  const unauthorized = await call(await connect({ gateway: fakeGateway(() => jsonResponse({ error: "unauthorized" }, 401)), auditKey: AUDIT_KEY }), "get_audit_trail", { workspace_id: "acme" });
  assert.equal(unauthorized.isError, true);
  assert.match(unauthorized.content[0].text, /rejected the audit key \(401\).*revoked/);
  const forbidden = await call(await connect({ gateway: fakeGateway(() => jsonResponse({ error: "audit keys can only read", error_code: "audit_key_scope" }, 403)), auditKey: AUDIT_KEY }), "get_audit_trail", { workspace_id: "other" });
  assert.equal(forbidden.isError, true);
  assert.match(forbidden.content[0].text, /refused this request \(403\).*own workspace/);
  for (const result of [unauthorized, forbidden]) assert.ok(!JSON.stringify(result).includes(AUDIT_KEY));
});

test("other gateway failures and an unreachable gateway are tool errors", async () => {
  const server = await call(await connect({ gateway: fakeGateway(() => new Response("boom", { status: 500 })), auditKey: AUDIT_KEY }), "get_audit_trail", { workspace_id: "acme" });
  assert.match(server.content[0].text, /HTTP 500/);
  const down = await call(await connect({ gateway: fakeGateway(() => { throw new Error(`connect failed for ${AUDIT_KEY}`); }), auditKey: AUDIT_KEY }), "get_audit_trail", { workspace_id: "acme" });
  assert.equal(down.isError, true);
  assert.ok(!JSON.stringify(down).includes(AUDIT_KEY), "an underlying error message is never relayed");
  const noGateway = await call(await connect({ auditKey: AUDIT_KEY }), "get_audit_trail", { workspace_id: "acme" });
  assert.match(noGateway.content[0].text, /not configured/);
});

test("a malformed key or workspace id is refused before any gateway call, without echoing the key", async () => {
  const gateway = fakeGateway(ok);
  const client = await connect({ gateway, auditKey: "Bearer-token-that-is-not-an-audit-key-sk-secret" });
  const badKey = await call(client, "get_audit_trail", { workspace_id: "acme" });
  assert.match(badKey.content[0].text, /not in the expected format/);
  assert.ok(!JSON.stringify(badKey).includes("sk-secret"));
  const badWorkspace = await call(await connect({ gateway, auditKey: AUDIT_KEY }), "get_audit_trail", { workspace_id: "../other" });
  assert.match(badWorkspace.content[0].text, /not a valid workspace/);
  assert.equal(gateway.calls.length, 0);
});

test("an oversized audit_key argument is rejected by the schema without echoing it", async () => {
  const huge = "aa_audit_" + "C".repeat(700);
  const result = await call(await connect({ gateway: fakeGateway(ok) }), "get_audit_trail", { workspace_id: "acme", audit_key: huge });
  assert.equal(result.isError, true);
  assert.ok(!JSON.stringify(result).includes("CCCCCCCCCC"));
});

test("the workspace id is path-encoded", async () => {
  const gateway = fakeGateway(ok);
  await call(await connect({ gateway, auditKey: AUDIT_KEY }), "get_audit_trail", { workspace_id: "team:a.b" });
  assert.match(gateway.calls[0].path, /^\/tenants\/team%3Aa\.b\/audit\/events/);
});
