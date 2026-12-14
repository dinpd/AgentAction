// Starts the Worker locally with wrangler dev (plus a stub gateway Worker for the service binding)
// and checks /health and a real MCP session over streamable HTTP. Run with: npm run smoke
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const root = resolve(import.meta.dirname, "..");
const port = Number(process.env.SMOKE_PORT || 8799);
const base = `http://127.0.0.1:${port}`;
const auditKey = "aa_audit_" + "S".repeat(43);

function b64url(bytes: ArrayBuffer | Uint8Array | string): string {
  return Buffer.from(typeof bytes === "string" ? bytes : bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64url");
}

async function signedReceipt(): Promise<{ jws: string; publicJwk: string }> {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]) as unknown as { publicKey: CryptoKey; privateKey: CryptoKey };
  const publicJwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "smoke-key", alg: "RS256", use: "sig" };
  const now = Math.floor(Date.now() / 1000);
  const claims = { receipt: { schema_version: "agentpass.provider-authorization-receipt.v1", decision_id: "dec_smoke", tool: "refund" }, iss: "agentpass-cloudflare", aud: "agentpass-provider", iat: now, exp: now + 300, jti: "dec_smoke" };
  const input = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "smoke-key" }))}.${b64url(JSON.stringify(claims))}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(input));
  return { jws: `${input}.${b64url(signature)}`, publicJwk: JSON.stringify(publicJwk) };
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`smoke check failed: ${message}`);
}

async function waitForHealth(output: () => string, exited: () => boolean): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (exited()) throw new Error(`wrangler dev exited early:\n${output()}`);
    try {
      const response = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return;
    } catch { /* not listening yet */ }
    await new Promise((resolveWait) => setTimeout(resolveWait, 500));
  }
  throw new Error(`wrangler dev did not become ready:\n${output()}`);
}

const { jws, publicJwk } = await signedReceipt();
const scratch = mkdtempSync(join(tmpdir(), "agentaction-mcp-smoke-"));
const gatewayConfig = join(scratch, "wrangler.jsonc");
writeFileSync(gatewayConfig, JSON.stringify({
  name: "agentid-gateway", main: join(root, "scripts/stub-gateway/worker.js"), compatibility_date: "2026-09-18",
  vars: { SMOKE_PUBLIC_JWK: publicJwk, SMOKE_AUDIT_KEY: auditKey },
}));

let log = "";
const wranglerBin = join(root, "node_modules", "wrangler", "bin", "wrangler.js");
// Run wrangler directly in its own process group so the whole tree (esbuild, workerd) can be stopped.
const child = spawn(process.execPath, [wranglerBin, "dev", "-c", "wrangler.jsonc", "-c", gatewayConfig, "--port", String(port), "--ip", "127.0.0.1", "--inspector-port", "0", "--log-level", "warn"], {
  cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true", CI: "1", NO_COLOR: "1" }, stdio: ["ignore", "pipe", "pipe"], detached: true,
});
let exited = false;
child.on("exit", () => { exited = true; });
child.stdout.on("data", (chunk) => { log += chunk; });
child.stderr.on("data", (chunk) => { log += chunk; });

let failed = false;
try {
  await waitForHealth(() => log, () => exited);

  const health = await (await fetch(`${base}/health`)).json() as Record<string, unknown>;
  check(health.ok === true, "/health ok");
  check(health.audit_trail_configured === true, "/health audit_trail_configured (gateway binding present)");
  check(typeof health.version === "string", "/health version");

  const landing = await (await fetch(`${base}/`)).text();
  check(["verify_receipt", "get_audit_trail", "check_mcp_server", "/mcp"].every((word) => landing.includes(word)), "landing page names the tools and endpoint");

  const client = new Client({ name: "smoke", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${auditKey}` } } }));
  const { tools } = await client.listTools();
  check(JSON.stringify(tools.map((tool) => tool.name).sort()) === JSON.stringify(["check_mcp_server", "get_audit_trail", "verify_receipt"]), `tools/list shows the three tools (saw ${tools.map((t) => t.name)})`);

  const call = async (name: string, args: Record<string, unknown>) => await client.callTool({ name, arguments: args }) as { isError?: boolean; structuredContent?: Record<string, any> };
  const valid = await call("verify_receipt", { receipt: jws });
  check(valid.structuredContent?.valid === true, `verify_receipt accepts a signed receipt (${JSON.stringify(valid)})`);
  const [h, p, s] = jws.split(".");
  const tampered = `${h}.${b64url(JSON.stringify({ ...JSON.parse(Buffer.from(p, "base64url").toString()), exp: 4_000_000_000 }))}.${s}`;
  check((await call("verify_receipt", { receipt: tampered })).structuredContent?.valid === false, "verify_receipt rejects a tampered receipt");
  const trail = await call("get_audit_trail", { workspace_id: "smoke" });
  check(trail.structuredContent?.count === 1, `get_audit_trail reads through the service binding with the header key (${JSON.stringify(trail)})`);
  const refused = await call("check_mcp_server", { url: "https://169.254.169.254/mcp" });
  check(refused.isError === true, "check_mcp_server refuses a private target");
  await client.close();
  console.log("smoke ok: health, tools/list (3 tools), verify_receipt valid and tampered, get_audit_trail, check_mcp_server refusal");
} catch (error) {
  failed = true;
  console.error(error instanceof Error ? error.message : error);
  console.error("--- wrangler dev output ---\n" + log.slice(-4000));
} finally {
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    try { process.kill(-child.pid!, signal); } catch { /* already gone */ }
    if (signal === "SIGTERM") await new Promise((resolveWait) => setTimeout(resolveWait, 1500));
  }
}
rmSync(scratch, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
