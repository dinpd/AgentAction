import { inspectEndpoint, type PrecheckReport } from "../../console/src/mcp-precheck.ts";
import { RuntimeError } from "../../console/src/mcp-client.ts";
import { publicEndpointURL } from "../../console/src/endpoint-policy.ts";
import { READINESS_PROTOCOLS } from "../../console/src/mcp-readiness.ts";
import { MAX_URL_CHARS } from "./limits.ts";
import { ToolFailure } from "./gateway.ts";

/** The checker's own protocol list, newest first; the first entry is the checker's default. */
export const CHECK_PROTOCOLS = READINESS_PROTOCOLS;
export type CheckProtocol = typeof READINESS_PROTOCOLS[number];
const MAX_CONCURRENT_CHECKS = 3;
let active = 0;
export type Inspect = (endpoint: string, protocol?: string) => Promise<PrecheckReport>;

export type CheckReport = {
  endpoint: string; checked_at: string; protocol: string; reachable: boolean;
  server?: { name?: string; version?: string };
  authentication: PrecheckReport["authentication"]; visibility: PrecheckReport["visibility"];
  tool_count: number; tools: Array<{ name: string; description: string }>;
  oauth_scopes: string[];
  findings: Array<{ level: string; title: string; detail: string }>;
  readiness?: { ruleset: string; passed_checks: number; review: number; fail: number; untested: number };
  note: string;
};

/** Runs the same credential-free public precheck as the MCP readiness checker, with the same endpoint policy. */
export async function checkMcpServer(url: string, protocol: CheckProtocol = READINESS_PROTOCOLS[0], inspect: Inspect = (endpoint, p) => inspectEndpoint(endpoint, p)): Promise<CheckReport> {
  if (url.length > MAX_URL_CHARS) throw new ToolFailure("The URL is too long.");
  let endpoint: string;
  try { endpoint = publicEndpointURL(url); }
  catch (error) { throw new ToolFailure(error instanceof RuntimeError ? error.message : "Use a public HTTPS MCP endpoint."); }

  // Each check makes up to 16 outbound requests, so cap concurrent checks per isolate (the checker caps at 3).
  if (active >= MAX_CONCURRENT_CHECKS) throw new ToolFailure("The checker is busy. Try again shortly.");
  active++;
  let report: PrecheckReport;
  try { report = await inspect(endpoint, protocol); } finally { active--; }
  const reachable = report.evidence.some((item) => item.status > 0);
  const counts = report.readiness?.findingCounts;
  return {
    endpoint: report.endpoint,
    checked_at: report.checkedAt,
    protocol: report.protocol,
    reachable,
    ...(report.server ? { server: report.server } : {}),
    authentication: report.authentication,
    visibility: report.visibility,
    tool_count: report.toolCount,
    tools: report.tools.slice(0, 20).map((tool) => ({ name: tool.name, description: tool.description })),
    oauth_scopes: [...new Set([...report.scopes, ...report.challengedScopes])].slice(0, 32),
    findings: report.findings.map(({ level, title, detail }) => ({ level, title, detail })),
    ...(report.readiness && counts ? { readiness: { ruleset: report.readiness.ruleset, passed_checks: counts.observed, review: counts.review, fail: counts.fail, untested: counts.untested } } : {}),
    note: "Limited, credential-free assessment of public metadata. No tools were executed and no credentials were sent. It is not a safety certification.",
  };
}
