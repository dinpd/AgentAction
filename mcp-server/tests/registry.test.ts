import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (name: string) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));
const server = read("server.json");
const pkg = read("package.json");
const wrangler = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, ""));

test("server.json follows the MCP Registry rules for a DNS-verified remote server", () => {
  assert.equal(server.$schema, "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
  assert.match(server.name, /^dev\.agentaction\/[a-zA-Z0-9._-]+$/, "reverse-DNS namespace of agentaction.dev");
  assert.ok(server.description.length > 0 && server.description.length <= 100);
  assert.ok(server.title.length <= 100);
  assert.match(server.version, /^\d+\.\d+\.\d+$/);
  assert.equal(server.packages, undefined, "first listing is the remote server only");
  assert.deepEqual(server.remotes.map((r: any) => [r.type, r.url]), [["streamable-http", "https://mcp.agentaction.dev/mcp"]]);
  const header = server.remotes[0].headers[0];
  assert.equal(header.name, "Authorization");
  assert.equal(header.isRequired, false, "verify_receipt and check_mcp_server work without a key");
  assert.equal(header.isSecret, true);
  assert.equal(new TextEncoder().encode(JSON.stringify(server)).length < 131_072, true);
});

test("server.json, package.json and the Worker agree", () => {
  assert.equal(server.version, pkg.version);
  assert.equal(pkg.mcpName, server.name);
  assert.equal(wrangler.name, "agentaction-mcp");
  assert.deepEqual(wrangler.routes, [{ pattern: "mcp.agentaction.dev", custom_domain: true }]);
  assert.deepEqual(wrangler.services, [{ binding: "GATEWAY", service: "agentid-gateway" }]);
  assert.ok(wrangler.compatibility_flags.includes("global_fetch_strictly_public"));
  assert.deepEqual(wrangler.ratelimits.map((r: any) => r.name).sort(), ["AUDIT_LIMITER", "CHECK_LIMITER", "VERIFY_LIMITER"]);
  assert.equal(new Set(wrangler.ratelimits.map((r: any) => r.namespace_id)).size, 3);
  for (const script of ["test", "typecheck", "smoke"]) assert.ok(pkg.scripts[script], `deploy workflow runs npm run ${script}`);
});
