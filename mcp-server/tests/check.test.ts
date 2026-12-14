import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrecheckReport } from "../../console/src/mcp-precheck.ts";
import { checkMcpServer } from "../src/check.ts";
import { call, connect } from "./helpers.ts";

const refusals = [
  "https://10.0.0.1/mcp", "https://192.168.1.10/mcp", "https://127.0.0.1/mcp", "https://169.254.169.254/latest/meta-data", "https://[::1]/mcp",
  "https://localhost/mcp", "https://intranet.internal/mcp", "https://printer.local/mcp", "https://user:pw@example.com/mcp", "http://example.com/mcp",
  "file:///etc/passwd", "ftp://example.com/mcp", "https://example.com:8443/mcp", "https://single-label/mcp", "javascript:alert(1)", "https://example.com/{x}",
];

test("private, local, non-HTTPS and malformed targets are refused before any request is made", async () => {
  let calls = 0;
  const original = globalThis.fetch;
  globalThis.fetch = (async () => { calls++; throw new Error("network must not be used"); }) as typeof fetch;
  try {
    const client = await connect({ inspect: async () => { calls++; throw new Error("inspect must not be used"); } });
    for (const url of refusals) {
      const result = await call(client, "check_mcp_server", { url });
      assert.equal(result.isError, true, url);
      assert.match(result.content[0].text, /public|HTTPS|unambiguous/i, url);
    }
    assert.equal(calls, 0);
  } finally { globalThis.fetch = original; }
});

test("a hostname that resolves to a private address is blocked by the shared precheck and the endpoint is never contacted", async () => {
  const original = globalThis.fetch;
  const contacted: string[] = [];
  globalThis.fetch = (async (input: Request | string | URL) => {
    const url = new URL(String(input));
    contacted.push(url.host);
    if (url.host === "cloudflare-dns.com") {
      const type = url.searchParams.get("type");
      return Response.json({ Status: 0, Answer: type === "A" ? [{ name: url.searchParams.get("name"), type: 1, data: "10.1.2.3" }] : [] });
    }
    throw new Error("the private endpoint must not be contacted");
  }) as typeof fetch;
  try {
    const report = await checkMcpServer("https://rebind.example.org/mcp");
    assert.equal(report.reachable, false);
    assert.equal(report.tool_count, 0);
    assert.ok(report.findings.some((f) => f.level === "blocked" && /public/i.test(f.title + f.detail)));
    assert.deepEqual([...new Set(contacted)], ["cloudflare-dns.com"]);
  } finally { globalThis.fetch = original; }
});

function fakeReport(overrides: Partial<PrecheckReport> = {}): PrecheckReport {
  return {
    endpoint: "https://example.com/mcp", checkedAt: "2026-12-14T00:00:00.000Z", protocol: "2025-11-25", authentication: "not-observed", visibility: "public-tools",
    toolCount: 2, tools: [{ name: "search", description: "Search docs", inputs: ["q"] }, { name: "fetch", description: "Fetch a page", inputs: ["url"] }],
    providers: [], scopes: ["read"], challengedScopes: [], evidence: [{ url: "https://example.com/mcp", status: 200 }],
    findings: [{ level: "info", title: "Public HTTPS destination", detail: "ok" }], server: { name: "demo", version: "1.2.3" },
    readiness: { findingCounts: { observed: 1, review: 2, fail: 0, untested: 1 }, ruleset: "r1" } as PrecheckReport["readiness"],
    ...overrides,
  };
}

test("a public endpoint returns a concise report from the same precheck", async () => {
  const seen: Array<[string, string | undefined]> = [];
  const client = await connect({ inspect: async (endpoint, protocol) => { seen.push([endpoint, protocol]); return fakeReport(); } });
  const result = await call(client, "check_mcp_server", { url: "https://example.com/mcp", protocol: "2025-06-18" });
  assert.equal(result.isError, undefined);
  assert.deepEqual(seen, [["https://example.com/mcp", "2025-06-18"]]);
  const report = result.structuredContent!;
  assert.equal(report.reachable, true);
  assert.equal(report.tool_count, 2);
  assert.deepEqual(report.tools.map((t: any) => t.name), ["search", "fetch"]);
  assert.deepEqual(report.readiness, { ruleset: "r1", passed_checks: 1, review: 2, fail: 0, untested: 1 });
  assert.equal(report.inputs, undefined);
  assert.match(report.note, /not a safety certification/);
});

test("an authentication-required server is reported, not treated as an error", async () => {
  const client = await connect({ inspect: async () => fakeReport({ authentication: "required", visibility: "authentication-required", toolCount: 0, tools: [], evidence: [{ url: "https://example.com/mcp", status: 401 }] }) });
  const result = await call(client, "check_mcp_server", { url: "https://example.com/mcp" });
  assert.equal(result.structuredContent!.authentication, "required");
  assert.equal(result.structuredContent!.reachable, true);
});

test("an unsupported protocol version is refused by the input schema", async () => {
  const result = await call(await connect({ inspect: async () => fakeReport() }), "check_mcp_server", { url: "https://example.com/mcp", protocol: "1999-01-01" });
  assert.equal(result.isError, true);
});

test("check_mcp_server is limited per caller", async () => {
  let inspected = 0;
  const client = await connect({ limit: async (scope) => scope !== "check", inspect: async () => { inspected++; return fakeReport(); } });
  const limited = await call(client, "check_mcp_server", { url: "https://example.com/mcp" });
  assert.equal(limited.isError, true);
  assert.match(limited.content[0].text, /Too many server checks/);
  assert.equal(inspected, 0);
});

test("the real precheck inspects a public server whose DNS is public and lists its tools without credentials", async () => {
  const original = globalThis.fetch;
  const seen: Array<{ url: string; method: string; headers: Headers; body: string }> = [];
  globalThis.fetch = (async (input: Request | string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    seen.push({ url: url.href, method: init.method ?? "GET", headers: new Headers(init.headers), body: String(init.body ?? "") });
    if (url.host === "cloudflare-dns.com") {
      return Response.json({ Status: 0, Answer: url.searchParams.get("type") === "A" ? [{ name: url.searchParams.get("name"), type: 1, data: "93.184.216.34" }] : [] });
    }
    if (url.pathname.startsWith("/.well-known/")) return new Response("not found", { status: 404 });
    const rpc = JSON.parse(String(init.body)) as { id?: number; method: string };
    if (rpc.method === "initialize") return Response.json({ jsonrpc: "2.0", id: rpc.id, result: { protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "stub-server", version: "9.9.9" } } });
    if (rpc.method === "notifications/initialized") return new Response(null, { status: 202 });
    return Response.json({ jsonrpc: "2.0", id: rpc.id, result: { tools: [{ name: "echo", description: "Echo text", inputSchema: { type: "object", properties: { text: { type: "string" } } } }] } });
  }) as typeof fetch;
  try {
    const report = await checkMcpServer("https://stub.example.org/mcp", "2025-11-25");
    assert.equal(report.reachable, true);
    assert.equal(report.visibility, "public-tools");
    assert.equal(report.authentication, "not-observed");
    assert.equal(report.tool_count, 1);
    assert.deepEqual(report.server, { name: "stub-server", version: "9.9.9" });
    assert.equal(report.tools[0].name, "echo");
    assert.ok(seen.every((request) => !request.headers.has("authorization") && !request.headers.has("cookie")), "no credentials are sent");
    assert.ok(!seen.some((request) => request.body.includes("tools/call")), "no tool is executed");
  } finally { globalThis.fetch = original; }
});
