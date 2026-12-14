import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { getAuditTrail } from "./audit.ts";
import { CHECK_PROTOCOLS, checkMcpServer, type Inspect } from "./check.ts";
import { ToolFailure, type Gateway } from "./gateway.ts";
import { DEFAULT_AUDIT_LIMIT, DEFAULT_RECEIPT_AUDIENCE, DEFAULT_RECEIPT_ISSUER, MAX_AUDIT_LIMIT, MAX_RECEIPT_CHARS, MAX_URL_CHARS } from "./limits.ts";
import { gatewayJwks, JwksCache, verifyReceipt } from "./receipts.ts";
import { VERSION } from "./version.ts";

export type LimitScope = "verify" | "audit" | "check";

/** Everything a tool needs from its host (Worker or stdio). Built per request by the host. */
export interface ToolContext {
  gateway?: Gateway;
  /** Resolves false when the caller is over its limit. Absent for a self-hosted stdio server. */
  limit?: (scope: LimitScope) => Promise<boolean>;
  /** Audit key from the MCP request's Authorization header (or the stdio environment). */
  auditKey?: string;
  jwks?: JwksCache;
  receiptIssuer?: string;
  receiptAudience?: string;
  inspect?: Inspect;
  now?: () => number;
}

const SERVER_INSTRUCTIONS =
  "AgentAction tools. verify_receipt and check_mcp_server work without credentials. get_audit_trail needs a read-only workspace audit key (aa_audit_...), sent as an Authorization: Bearer header on this connection.";

function ok(structured: Record<string, unknown>): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(structured, null, 2) }], structuredContent: structured };
}

function toolError(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

/** Run a tool body. Only ToolFailure messages (written to be safe) reach the caller; anything else is generic. */
async function guarded(scope: LimitScope | undefined, context: ToolContext, body: () => Promise<Record<string, unknown>>): Promise<CallToolResult> {
  try {
    if (scope && context.limit && !(await context.limit(scope))) {
      return toolError(scope === "check"
        ? "Too many server checks from this address. Try again in one minute."
        : "Too many requests from this address. Try again in one minute.");
    }
    return ok(await body());
  } catch (error) {
    return toolError(error instanceof ToolFailure ? error.message : "The tool failed unexpectedly. Try again shortly.");
  }
}

export function createServer(context: ToolContext): McpServer {
  const server = new McpServer({ name: "agentaction", title: "AgentAction", version: VERSION }, { instructions: SERVER_INSTRUCTIONS });

  server.registerTool("verify_receipt", {
    title: "Verify an AgentAction receipt",
    description:
      "Check whether an AgentAction provider authorization receipt is genuine and current. Verifies the RS256 signature against the gateway's published keys, the issuer and audience, and the expiry. " +
      "Returns valid true or false, a reason, per-check results and the decoded claims; a tampered, expired or foreign receipt returns valid false. Claims of an invalid receipt are for diagnosis only and are marked unverified. Needs no credentials.",
    inputSchema: {
      receipt: z.union([
        z.string().min(1).max(MAX_RECEIPT_CHARS),
        z.looseObject({ jws: z.string().min(1).max(MAX_RECEIPT_CHARS) }),
        z.looseObject({ authorization_receipt: z.looseObject({ jws: z.string().min(1).max(MAX_RECEIPT_CHARS) }) }),
      ]).describe("The receipt: the compact signed token (header.payload.signature), the receipt object with a jws field, or the gateway's authorize response containing authorization_receipt."),
    },
    annotations: { title: "Verify an AgentAction receipt", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, ({ receipt }) => guarded("verify", context, async () => {
    if (!context.gateway) throw new ToolFailure("Receipt verification is not configured on this server: no gateway is connected.");
    const jwks = context.jwks ?? new JwksCache(gatewayJwks(context.gateway));
    return { ...await verifyReceipt(receipt, {
      keys: jwks, issuer: context.receiptIssuer ?? DEFAULT_RECEIPT_ISSUER, audience: context.receiptAudience ?? DEFAULT_RECEIPT_AUDIENCE, now: context.now,
    }) };
  }));

  server.registerTool("get_audit_trail", {
    title: "Read a workspace audit trail",
    description:
      "Read recent audit events (decisions, approvals, grants, receipts) for one AgentAction workspace, newest first. Requires a read-only workspace audit key (aa_audit_...): send it as an 'Authorization: Bearer' header on the MCP connection. " +
      "Clients that cannot set headers may pass it as audit_key, but then the key is visible to the model and the conversation log, so use a dedicated key and revoke it afterwards. A key reads only its own workspace. " +
      `Filter by type, agent_id, intent_id, tool, approval_id or jit_grant_id. Returns up to ${MAX_AUDIT_LIMIT} events and next_cursor; pass it as before to read older events.`,
    inputSchema: {
      workspace_id: z.string().min(1).max(128).describe("The workspace the audit key belongs to."),
      type: z.string().max(128).optional().describe("Event type, for example agentid.decision."),
      agent_id: z.string().max(256).optional(),
      intent_id: z.string().max(256).optional(),
      tool: z.string().max(256).optional(),
      approval_id: z.string().max(256).optional(),
      jit_grant_id: z.string().max(256).optional(),
      limit: z.number().int().min(1).max(MAX_AUDIT_LIMIT).optional().describe(`Events per page, default ${DEFAULT_AUDIT_LIMIT}, at most ${MAX_AUDIT_LIMIT}.`),
      before: z.string().max(256).optional().describe("Cursor: the next_cursor from a previous call, to read older events."),
      audit_key: z.string().max(600).optional().describe("Fallback for clients that cannot set an Authorization header. Prefer the header."),
    },
    annotations: { title: "Read a workspace audit trail", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, ({ audit_key, ...query }) => guarded("audit", context, async () => ({ ...await getAuditTrail(query, context.auditKey ?? audit_key, context.gateway) })));

  server.registerTool("check_mcp_server", {
    title: "Check a public MCP server",
    description:
      "Run AgentAction's public, credential-free pre-check on a remote MCP server: reachability, transport and protocol version, whether authentication is required, and the tool catalog. " +
      "Only public HTTPS endpoints are allowed; private, local and reserved addresses are refused. Sends no credentials and executes no tools. The result is a limited assessment, not a safety certification. Limited to 5 checks per minute per address.",
    inputSchema: {
      url: z.string().min(1).max(MAX_URL_CHARS).describe("The public https:// URL of the MCP endpoint, for example https://example.com/mcp."),
      protocol: z.enum(CHECK_PROTOCOLS).optional().describe(`MCP protocol version to request. Default ${CHECK_PROTOCOLS[0]}.`),
    },
    annotations: { title: "Check a public MCP server", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, ({ url, protocol }) => guarded("check", context, async () => ({ ...await checkMcpServer(url, protocol, context.inspect) })));

  return server;
}
