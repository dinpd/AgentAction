// Runs the real gateway Worker (cloudflare/src/worker.ts) in memory and verifies the receipt it signs
// with this server's verifier, so a change to the gateway's receipt format or key set fails here.
// This file is excluded from `npm run typecheck`: the gateway source is typed for the Workers runtime.
import assert from "node:assert/strict";
import { test } from "node:test";
import gateway, { AgentIdJitGrants } from "../../cloudflare/src/worker.ts";
import { JwksCache, gatewayJwks, verifyReceipt } from "../src/receipts.ts";
import { DEFAULT_RECEIPT_AUDIENCE, DEFAULT_RECEIPT_ISSUER } from "../src/limits.ts";
import { call, connect, makeKey } from "./helpers.ts";

class MemoryNamespace {
  objects = new Map<string, AgentIdJitGrants>();
  idFromName(name: string): string { return name; }
  get(id: string): AgentIdJitGrants {
    let object = this.objects.get(id);
    if (!object) {
      const values = new Map<string, unknown>();
      async function get(key: string | string[]): Promise<unknown> {
        if (Array.isArray(key)) return new Map(key.flatMap((entry) => values.has(entry) ? [[entry, values.get(entry)]] : []));
        return values.get(key);
      }
      object = new (AgentIdJitGrants as any)({
        storage: {
          get,
          async list(options?: { prefix?: string }) {
            return new Map([...values.entries()].filter(([key]) => !options?.prefix || key.startsWith(options.prefix)));
          },
          async put(keyOrEntries: string | Record<string, unknown>, value?: unknown) {
            if (typeof keyOrEntries === "string") values.set(keyOrEntries, value);
            else for (const [key, entry] of Object.entries(keyOrEntries)) values.set(key, entry);
          },
          async delete(key: string) { return values.delete(key); },
        },
      });
      this.objects.set(id, object!);
    }
    return object!;
  }
}

const ctx = { waitUntil() {}, passThroughOnException() {} };

async function gatewayRequest(env: Record<string, unknown>, method: string, path: string, body?: unknown): Promise<Response> {
  return gateway.fetch(new Request(`https://gateway.example.com${path}`, {
    method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined,
  }), env as never, ctx as never);
}

async function privateJwk(kid: string): Promise<{ privateJwk: JsonWebKey; publicJwk: JsonWebKey }> {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]) as unknown as { publicKey: CryptoKey; privateKey: CryptoKey };
  const priv = await crypto.subtle.exportKey("jwk", pair.privateKey), pub = await crypto.subtle.exportKey("jwk", pair.publicKey);
  for (const jwk of [priv, pub]) { jwk.kid = kid; jwk.alg = "RS256"; jwk.use = "sig"; }
  return { privateJwk: priv, publicJwk: pub };
}

test("a receipt signed by the real gateway verifies with the default issuer and audience; a tampered copy does not", async () => {
  const old = await privateJwk("agentpass-2026-05"), active = await privateJwk("agentpass-2026-06");
  const env = {
    JIT_GRANTS: new MemoryNamespace(),
    AGENTID_RECEIPT_PRIVATE_JWK: JSON.stringify(active.privateJwk),
    AGENTID_RECEIPT_PUBLIC_JWKS: JSON.stringify({ keys: [old.publicJwk, active.publicJwk] }),
    AGENTID_RECEIPT_KEY_ID: "agentpass-2026-06",
  };
  const grantRequest = {
    tool: "stripe.create_refund", action: "write", resource: "refund/re_conf/customer/cus_1", approval_id: "approval-conf-1",
    user_id: "support-1", job_id: "case-conf", amount: 49, currency: "USD", idempotency_key: "refund-case-conf",
  };
  await gatewayRequest(env, "POST", "/approval-requests", { ...grantRequest, requested_by: "support-1", reason: "duplicate charge verified" });
  await gatewayRequest(env, "POST", "/approval-requests/approval-conf-1/approve", { decided_by: "manager-1", decision_reason: "verified" });
  const grant = await (await gatewayRequest(env, "POST", "/jit-grants", grantRequest)).json() as any;
  const decision = await gatewayRequest(env, "POST", "/authorize", { agent_id: "customer-support-refund-agent", ...grantRequest, approved: true, jit_grant_id: grant.jit_grant_id });
  assert.equal(decision.status, 200);
  const body = await decision.json() as any;
  const jws: string = body.authorization_receipt.jws;

  // The Worker's own gateway adapter shape: path in, Response out.
  const viaGateway = { fetch: (path: string) => gatewayRequest(env, "GET", path) };
  const keys = new JwksCache(gatewayJwks(viaGateway));
  const options = { keys, issuer: DEFAULT_RECEIPT_ISSUER, audience: DEFAULT_RECEIPT_AUDIENCE };

  const result = await verifyReceipt(jws, options);
  assert.equal(result.valid, true, result.reason);
  assert.equal(result.header?.kid, "agentpass-2026-06");
  assert.equal((result.claims!.receipt as any).approval_id, "approval-conf-1");

  // Through the MCP tool, using the authorize response as the input.
  const client = await connect({ gateway: viaGateway });
  const viaTool = await call(client, "verify_receipt", { receipt: body });
  assert.equal(viaTool.structuredContent!.valid, true);

  const [header, payload, signature] = jws.split(".");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
  claims.receipt.amount = 1;
  const tampered = `${header}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${signature}`;
  const bad = await verifyReceipt(tampered, options);
  assert.equal(bad.valid, false);
  assert.equal(bad.reason_code, "signature_invalid");

  const foreign = await makeKey("agentpass-2026-06");
  assert.equal((await verifyReceipt(jws, { ...options, keys: new JwksCache(async () => [foreign.jwk]) })).reason_code, "signature_invalid");
});
