#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer, type ToolContext } from "./server.ts";
import { JwksCache, gatewayJwks } from "./receipts.ts";
import type { Gateway } from "./gateway.ts";
import { DEFAULT_RECEIPT_AUDIENCE, DEFAULT_RECEIPT_ISSUER } from "./limits.ts";

/**
 * Self-hosted entry point. Reads its settings from the environment:
 *   AGENTACTION_GATEWAY_URL        base URL of your AgentAction gateway (required for verify_receipt and get_audit_trail)
 *   AGENTACTION_AUDIT_KEY          workspace audit key (aa_audit_...) used by get_audit_trail
 *   AGENTACTION_RECEIPT_ISSUER     expected receipt issuer (default agentpass-cloudflare)
 *   AGENTACTION_RECEIPT_AUDIENCE   expected receipt audience (default agentpass-provider)
 * Nothing is written to stdout except protocol messages.
 */
export function gatewayFromUrl(value: string | undefined, fetcher: typeof fetch = fetch): Gateway | undefined {
  if (!value) return undefined;
  const base = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && local)) throw new Error("AGENTACTION_GATEWAY_URL must be an https:// URL (http:// is allowed only for localhost).");
  if (base.username || base.password) throw new Error("AGENTACTION_GATEWAY_URL must not contain credentials.");
  const prefix = base.href.replace(/\/+$/, "");
  return { fetch: (path, init) => fetcher(`${prefix}${path}`, { method: "GET", headers: init?.headers, redirect: "manual", signal: AbortSignal.timeout(15_000) }) };
}

export function contextFromEnv(env: NodeJS.ProcessEnv = process.env, fetcher: typeof fetch = fetch): ToolContext {
  const gateway = gatewayFromUrl(env.AGENTACTION_GATEWAY_URL, fetcher);
  return {
    gateway,
    auditKey: env.AGENTACTION_AUDIT_KEY || undefined,
    jwks: gateway ? new JwksCache(gatewayJwks(gateway)) : undefined,
    receiptIssuer: env.AGENTACTION_RECEIPT_ISSUER || DEFAULT_RECEIPT_ISSUER,
    receiptAudience: env.AGENTACTION_RECEIPT_AUDIENCE || DEFAULT_RECEIPT_AUDIENCE,
  };
}

async function main(): Promise<void> {
  const server = createServer(contextFromEnv());
  await server.connect(new StdioServerTransport());
}

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
// Start only when run as the program (also through the npm bin symlink), not when imported by tests.
const entry = process.argv[1] ? realpathSync(process.argv[1]) : "";
if (entry === realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((error: unknown) => {
    process.stderr.write(`agentaction-mcp: ${error instanceof Error ? error.message : "failed to start"}\n`);
    process.exit(1);
  });
}
