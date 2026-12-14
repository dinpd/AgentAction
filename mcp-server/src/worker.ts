import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createServer, type LimitScope, type ToolContext } from "./server.ts";
import { JwksCache, gatewayJwks } from "./receipts.ts";
import type { Gateway } from "./gateway.ts";
import { DEFAULT_RECEIPT_AUDIENCE, DEFAULT_RECEIPT_ISSUER, MAX_REQUEST_BYTES } from "./limits.ts";
import { VERSION } from "./version.ts";

interface RateLimit { limit(options: { key: string }): Promise<{ success: boolean }> }
interface ServiceBinding { fetch(input: Request | string, init?: RequestInit): Promise<Response> }

export interface Env {
  /** Service binding to the agentid-gateway Worker. The only way this Worker reaches the gateway. */
  GATEWAY?: ServiceBinding;
  VERIFY_LIMITER?: RateLimit;
  AUDIT_LIMITER?: RateLimit;
  CHECK_LIMITER?: RateLimit;
  RECEIPT_ISSUER?: string;
  RECEIPT_AUDIENCE?: string;
}

const DOCS_URL = "https://github.com/dinpd/agentaction/tree/main/mcp-server#readme";
const ENDPOINT = "https://mcp.agentaction.dev/mcp";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, accept, mcp-protocol-version, mcp-session-id",
  "access-control-expose-headers": "mcp-session-id",
  "access-control-max-age": "86400",
};
const SECURITY = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

function respond(body: string | null, status = 200, type = "application/json; charset=utf-8", extra: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { "content-type": type, ...SECURITY, ...CORS, ...extra } });
}
function rpcError(status: number, code: number, message: string, extra: Record<string, string> = {}): Response {
  return respond(JSON.stringify({ jsonrpc: "2.0", error: { code, message }, id: null }), status, undefined, extra);
}

const LANDING = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>AgentAction MCP server</title></head>
<body>
<h1>AgentAction MCP server</h1>
<p>A hosted Model Context Protocol server that lets AI assistants work with AgentAction evidence.</p>
<p>Endpoint (streamable HTTP): <code>${ENDPOINT}</code></p>
<h2>Tools</h2>
<ul>
<li><strong>verify_receipt</strong>: check that an AgentAction receipt is genuine, current and untampered. No key needed.</li>
<li><strong>get_audit_trail</strong>: read a workspace's audit events with a read-only audit key sent as a Bearer token.</li>
<li><strong>check_mcp_server</strong>: run the public, credential-free pre-check on a public MCP server. No key needed.</li>
</ul>
<p><a href="${DOCS_URL}">Documentation</a> &middot; <a href="/health">Health</a></p>
</body></html>
`;

async function boundedText(request: Request, limit: number): Promise<string | undefined> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return undefined;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); return undefined; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

function bearer(request: Request): string | undefined {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
  return match?.[1];
}

let jwksCache: { binding: ServiceBinding; cache: JwksCache } | undefined;

export function gatewayFor(binding: ServiceBinding): Gateway {
  return {
    // The host name is a placeholder: a service binding routes by binding, not by DNS.
    fetch: (path, init) => binding.fetch(new Request(`https://agentid-gateway.internal${path}`, { method: "GET", headers: init?.headers })),
  };
}

/** Anonymous scopes are limited per client IP. Without a limiter binding or an address the tool refuses (fail closed). */
export function limiterFor(env: Env, request: Request): ToolContext["limit"] {
  const address = request.headers.get("cf-connecting-ip");
  return async (scope: LimitScope) => {
    const limiter = scope === "verify" ? env.VERIFY_LIMITER : scope === "audit" ? env.AUDIT_LIMITER : env.CHECK_LIMITER;
    if (!limiter || !address) return false;
    return (await limiter.limit({ key: address })).success;
  };
}

export function contextFor(env: Env, request: Request): ToolContext {
  let jwks: JwksCache | undefined;
  if (env.GATEWAY) {
    if (jwksCache?.binding !== env.GATEWAY) jwksCache = { binding: env.GATEWAY, cache: new JwksCache(gatewayJwks(gatewayFor(env.GATEWAY))) };
    jwks = jwksCache.cache;
  }
  return {
    gateway: env.GATEWAY ? gatewayFor(env.GATEWAY) : undefined,
    limit: limiterFor(env, request),
    auditKey: bearer(request),
    jwks,
    receiptIssuer: env.RECEIPT_ISSUER || DEFAULT_RECEIPT_ISSUER,
    receiptAudience: env.RECEIPT_AUDIENCE || DEFAULT_RECEIPT_AUDIENCE,
  };
}

async function handleMcp(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return rpcError(405, -32000, "Method not allowed. This server accepts POST on /mcp.", { allow: "POST, OPTIONS" });
  const text = await boundedText(request, MAX_REQUEST_BYTES);
  if (text === undefined) return rpcError(413, -32600, `Request body exceeds ${MAX_REQUEST_BYTES} bytes.`);
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return rpcError(400, -32700, "Parse error: the request body is not valid JSON."); }

  const server = createServer(contextFor(env, request));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request, { parsedBody: parsed });
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries({ ...SECURITY, ...CORS })) headers.set(name, value);
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return rpcError(500, -32603, "Internal error.");
  } finally {
    await server.close().catch(() => undefined);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...SECURITY, ...CORS } });
    if (url.pathname === "/mcp") return handleMcp(request, env);
    if (request.method === "GET" || request.method === "HEAD") {
      if (url.pathname === "/health") return respond(JSON.stringify({ ok: true, version: VERSION, audit_trail_configured: Boolean(env.GATEWAY) }));
      if (url.pathname === "/") return respond(LANDING, 200, "text/html; charset=utf-8");
    }
    return respond(JSON.stringify({ error: "Not found." }), 404);
  },
};
