import { AUDIT_KEY_PATTERN, DEFAULT_AUDIT_LIMIT, MAX_AUDIT_LIMIT, WORKSPACE_ID_PATTERN } from "./limits.ts";
import { boundedBody, ToolFailure, type Gateway } from "./gateway.ts";

export type AuditQuery = {
  workspace_id: string; type?: string; agent_id?: string; intent_id?: string; tool?: string;
  approval_id?: string; jit_grant_id?: string; limit?: number; before?: string;
};
export type AuditTrail = { workspace_id: string; events: unknown[]; count: number; next_cursor: string | null };

const FILTERS = ["type", "agent_id", "intent_id", "tool", "approval_id", "jit_grant_id", "before"] as const;

/** Reads one workspace's audit events through the gateway with a read-only audit key. The key is never echoed. */
export async function getAuditTrail(query: AuditQuery, auditKey: string | undefined, gateway: Gateway | undefined): Promise<AuditTrail> {
  if (!auditKey) {
    throw new ToolFailure("An audit key is required. Send it as 'Authorization: Bearer aa_audit_...' on the MCP connection, or pass it in the audit_key argument. Create one under Workspace settings, Audit keys in the console.");
  }
  if (!AUDIT_KEY_PATTERN.test(auditKey)) {
    throw new ToolFailure("The audit key is not in the expected format (aa_audit_ followed by the key). Check that you copied the whole key.");
  }
  if (!WORKSPACE_ID_PATTERN.test(query.workspace_id)) throw new ToolFailure("workspace_id is not a valid workspace identifier.");
  if (!gateway) throw new ToolFailure("The audit trail is not configured on this server: no gateway is connected.");

  const search = new URLSearchParams();
  for (const name of FILTERS) {
    const value = query[name];
    if (value) search.set(name, value);
  }
  search.set("limit", String(Math.min(Math.max(Math.trunc(query.limit ?? DEFAULT_AUDIT_LIMIT), 1), MAX_AUDIT_LIMIT)));
  const path = `/tenants/${encodeURIComponent(query.workspace_id)}/audit/events?${search}`;

  let response: Response;
  try { response = await gateway.fetch(path, { headers: { authorization: `Bearer ${auditKey}`, accept: "application/json" } }); }
  catch { throw new ToolFailure("The AgentAction gateway could not be reached. Try again shortly."); }

  if (response.status === 401) { await response.body?.cancel(); throw new ToolFailure("The gateway rejected the audit key (401): it is unknown or has been revoked. Create a new key in the console."); }
  if (response.status === 403) { await response.body?.cancel(); throw new ToolFailure("The gateway refused this request (403). An audit key reads only its own workspace; check that workspace_id is the workspace the key was created in."); }
  if (response.status === 429) { await response.body?.cancel(); throw new ToolFailure("The gateway is rate limiting requests. Try again shortly."); }
  if (!response.ok) { await response.body?.cancel(); throw new ToolFailure(`The gateway could not return the audit trail (HTTP ${response.status}).`); }

  let body: unknown;
  try { body = JSON.parse(await boundedBody(response)); }
  catch (error) {
    if (error instanceof ToolFailure) throw error;
    throw new ToolFailure("The gateway returned a response that is not valid JSON.");
  }
  const record = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const events = Array.isArray(record.events) ? record.events : [];
  return {
    workspace_id: query.workspace_id,
    events,
    count: events.length,
    next_cursor: typeof record.next_cursor === "string" ? record.next_cursor : null,
  };
}
