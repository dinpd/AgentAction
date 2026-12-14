import assert from "node:assert/strict";
import { test } from "node:test";
import worker, { type Env } from "../src/worker.ts";
import { AUDIENCE, AUDIT_KEY, ISSUER, claimsAt, fakeGateway, jsonResponse, makeKey, sign, tamper } from "./helpers.ts";

const key = await makeKey("kid-1");

function limiter(allow: boolean | ((key: string) => boolean) = true) {
  const keys: string[] = [];
  return { keys, limit: async ({ key }: { key: string }) => { keys.push(key); return { success: typeof allow === "boolean" ? allow : allow(key) }; } };
}

function binding(handler: (request: Request) => Response | Promise<Response>) {
  const requests: Request[] = [];
  return { requests, fetch: async (input: Request | string) => { const request = typeof input === "string" ? new Request(input) : input; requests.push(request); return handler(request); } };
}

const gatewayBinding = () => binding((request) => {
  const url = new URL(request.url);
  if (url.pathname === "/.well-known/jwks.json") return jsonResponse({ keys: [key.jwk] });
  if (url.pathname === "/tenants/acme/audit/events") {
    return request.headers.get("authorization") === `Bearer ${AUDIT_KEY}` ? jsonResponse({ events: [{ audit_id: "a1" }], count: 1, next_cursor: null }) : jsonResponse({ error: "unauthorized" }, 401);
  }
  return jsonResponse({ error: "not found" }, 404);
});

function env(overrides: Partial<Env> = {}): Env & { VERIFY_LIMITER: ReturnType<typeof limiter>; AUDIT_LIMITER: ReturnType<typeof limiter>; CHECK_LIMITER: ReturnType<typeof limiter> } {
  return { GATEWAY: gatewayBinding(), VERIFY_LIMITER: limiter(), AUDIT_LIMITER: limiter(), CHECK_LIMITER: limiter(), RECEIPT_ISSUER: ISSUER, RECEIPT_AUDIENCE: AUDIENCE, ...overrides } as never;
}

const JSON_HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": "203.0.113.7" };

async function rpc(e: Env, method: string, params: unknown, headers: Record<string, string> = {}, id = 1): Promise<{ status: number; headers: Headers; body: any }> {
  const response = await worker.fetch(new Request("https://mcp.test/mcp", { method: "POST", headers: { ...JSON_HEADERS, ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) }), e);
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : undefined };
}
const callTool = (e: Env, name: string, args: unknown, headers: Record<string, string> = {}) => rpc(e, "tools/call", { name, arguments: args }, headers);

test("GET /health reports ok, the version and whether the gateway binding exists", async () => {
  const ready = await (await worker.fetch(new Request("https://mcp.test/health"), env())).json() as any;
  assert.deepEqual(Object.keys(ready).sort(), ["audit_trail_configured", "ok", "version"]);
  assert.equal(ready.ok, true);
  assert.equal(ready.audit_trail_configured, true);
  assert.match(ready.version, /^\d+\.\d+\.\d+$/);
  const unbound = await (await worker.fetch(new Request("https://mcp.test/health"), env({ GATEWAY: undefined }))).json() as any;
  assert.equal(unbound.ok, true);
  assert.equal(unbound.audit_trail_configured, false);
});

test("GET / is a short plain page naming the three tools, the endpoint and the docs", async () => {
  const response = await worker.fetch(new Request("https://mcp.test/"), env());
  const html = await response.text();
  assert.match(response.headers.get("content-type")!, /text\/html/);
  for (const name of ["verify_receipt", "get_audit_trail", "check_mcp_server", "https://mcp.agentaction.dev/mcp", "github.com/dinpd/agentaction/tree/main/mcp-server"]) assert.ok(html.includes(name), name);
  assert.ok(!/<script/i.test(html));
});

test("unknown paths are 404 and /mcp accepts only POST", async () => {
  assert.equal((await worker.fetch(new Request("https://mcp.test/other"), env())).status, 404);
  const get = await worker.fetch(new Request("https://mcp.test/mcp"), env());
  assert.equal(get.status, 405);
  assert.equal(get.headers.get("allow"), "POST, OPTIONS");
  const preflight = await worker.fetch(new Request("https://mcp.test/mcp", { method: "OPTIONS", headers: { origin: "https://client.example", "access-control-request-headers": "authorization" } }), env());
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("access-control-allow-headers")!, /authorization/);
});

test("initialize and tools/list work and list exactly the three tools with read-only annotations", async () => {
  const e = env();
  const init = await rpc(e, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.equal(init.status, 200);
  assert.equal(init.body.result.serverInfo.name, "agentaction");
  assert.equal(init.headers.get("cache-control"), "no-store");
  const list = await rpc(e, "tools/list", {});
  const tools = list.body.result.tools as any[];
  assert.deepEqual(tools.map((t) => t.name).sort(), ["check_mcp_server", "get_audit_trail", "verify_receipt"]);
  for (const tool of tools) {
    assert.equal(tool.annotations.readOnlyHint, true, tool.name);
    assert.equal(tool.annotations.destructiveHint, false, tool.name);
    assert.ok(tool.description.length > 80, tool.name);
    assert.equal(tool.inputSchema.type, "object");
  }
  assert.equal(tools.find((t) => t.name === "check_mcp_server").annotations.openWorldHint, true);
  assert.equal(tools.find((t) => t.name === "verify_receipt").annotations.openWorldHint, false);
});

test("verify_receipt through HTTP: valid and tampered, using the gateway only through the service binding", async () => {
  const e = env();
  const nowSeconds = Math.floor(Date.now() / 1000);
  const jws = await sign(key, claimsAt(nowSeconds));
  const valid = await callTool(e, "verify_receipt", { receipt: jws });
  assert.equal(valid.body.result.structuredContent.valid, true);
  const bad = await callTool(e, "verify_receipt", { receipt: tamper(jws, (claims) => { claims.receipt.amount = 1; }) });
  assert.equal(bad.body.result.structuredContent.valid, false);
  assert.equal(bad.body.result.structuredContent.reason_code, "signature_invalid");
  const requests = (e.GATEWAY as unknown as ReturnType<typeof gatewayBinding>).requests;
  assert.equal(requests.length, 1, "key set is cached between calls");
  assert.equal(new URL(requests[0].url).pathname, "/.well-known/jwks.json");
});

test("get_audit_trail reads the key from the Authorization header and scopes the gateway call with it", async () => {
  const e = env();
  const withKey = await callTool(e, "get_audit_trail", { workspace_id: "acme" }, { authorization: `Bearer ${AUDIT_KEY}` });
  assert.equal(withKey.body.result.structuredContent.count, 1);
  const requests = (e.GATEWAY as unknown as ReturnType<typeof gatewayBinding>).requests;
  assert.equal(requests[0].headers.get("authorization"), `Bearer ${AUDIT_KEY}`);
  assert.equal(new URL(requests[0].url).pathname, "/tenants/acme/audit/events");

  const noKey = await callTool(e, "get_audit_trail", { workspace_id: "acme" });
  assert.equal(noKey.body.result.isError, true);
  assert.match(noKey.body.result.content[0].text, /audit key is required/i);
  assert.equal(requests.length, 1, "no key, no gateway call");

  const wrong = await callTool(e, "get_audit_trail", { workspace_id: "acme" }, { authorization: "Bearer aa_audit_" + "Z".repeat(43) });
  assert.match(wrong.body.result.content[0].text, /rejected the audit key \(401\)/);
});

test("anonymous tools are limited per client IP, and a limit hit is a tool error", async () => {
  const verify = limiter((ip) => ip !== "203.0.113.7");
  const e = env({ VERIFY_LIMITER: verify });
  const limited = await callTool(e, "verify_receipt", { receipt: "a.b.c" });
  assert.equal(limited.body.result.isError, true);
  assert.match(limited.body.result.content[0].text, /Too many requests/);
  assert.deepEqual(verify.keys, ["203.0.113.7"]);
  const other = await callTool(e, "verify_receipt", { receipt: "a.b.c" }, { "cf-connecting-ip": "198.51.100.9" });
  assert.equal(other.body.result.structuredContent.valid, false);
  assert.equal(other.body.result.isError, undefined);

  const check = await callTool(env({ CHECK_LIMITER: limiter(false) }), "check_mcp_server", { url: "https://example.com/mcp" });
  assert.match(check.body.result.content[0].text, /Too many server checks/);
  const audit = await callTool(env({ AUDIT_LIMITER: limiter(false) }), "get_audit_trail", { workspace_id: "acme" }, { authorization: `Bearer ${AUDIT_KEY}` });
  assert.match(audit.body.result.content[0].text, /Too many requests/);
});

test("without a limiter binding or a client address the tools refuse (fail closed)", async () => {
  const noLimiter = await callTool(env({ VERIFY_LIMITER: undefined }), "verify_receipt", { receipt: "a.b.c" });
  assert.equal(noLimiter.body.result.isError, true);
  const noAddress = await rpc(env(), "tools/call", { name: "verify_receipt", arguments: { receipt: "a.b.c" } }, { "cf-connecting-ip": "" });
  assert.equal(noAddress.body.result.isError, true);
});

test("check_mcp_server refuses a private target through HTTP", async () => {
  const result = await callTool(env(), "check_mcp_server", { url: "https://169.254.169.254/mcp" });
  assert.equal(result.body.result.isError, true);
  assert.match(result.body.result.content[0].text, /public/i);
});

test("a body over the size limit is refused with 413, and invalid JSON with 400", async () => {
  const big = await worker.fetch(new Request("https://mcp.test/mcp", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { pad: "x".repeat(70_000) } }) }), env());
  assert.equal(big.status, 413);
  const streamed = await worker.fetch(new Request("https://mcp.test/mcp", { method: "POST", headers: JSON_HEADERS, body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("x".repeat(70_000))); c.close(); } }), duplex: "half" } as RequestInit), env());
  assert.equal(streamed.status, 413);
  const bad = await worker.fetch(new Request("https://mcp.test/mcp", { method: "POST", headers: JSON_HEADERS, body: "{nope" }), env());
  assert.equal(bad.status, 400);
  assert.equal((await bad.json() as any).error.code, -32700);
});

test("an oversized receipt is rejected by the tool schema", async () => {
  const result = await callTool(env(), "verify_receipt", { receipt: "a".repeat(17_000) });
  assert.equal(result.body.result.isError, true);
});

test("the audit key is never logged or returned, even when a tool fails", async () => {
  const lines: string[] = [];
  const saved = { log: console.log, error: console.error, warn: console.warn, info: console.info, debug: console.debug };
  for (const name of Object.keys(saved) as Array<keyof typeof saved>) console[name] = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  try {
    const failing = env({ GATEWAY: binding(() => { throw new Error(`upstream said ${AUDIT_KEY}`); }) });
    const response = await worker.fetch(new Request("https://mcp.test/mcp", { method: "POST", headers: { ...JSON_HEADERS, authorization: `Bearer ${AUDIT_KEY}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_audit_trail", arguments: { workspace_id: "acme" } } }) }), failing);
    const text = await response.text();
    assert.ok(!text.includes(AUDIT_KEY));
    assert.equal(JSON.parse(text).result.isError, true);
  } finally { Object.assign(console, saved); }
  assert.ok(!lines.join("\n").includes(AUDIT_KEY));
});
