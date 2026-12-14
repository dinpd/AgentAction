import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Gateway } from "../src/gateway.ts";
import { createServer, type ToolContext } from "../src/server.ts";

export const ISSUER = "agentpass-cloudflare";
export const AUDIENCE = "agentpass-provider";
export const AUDIT_KEY = "aa_audit_" + "A".repeat(43);

const b64url = (bytes: ArrayBuffer | Uint8Array): string => Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64url");
const json = (value: unknown): string => b64url(new TextEncoder().encode(JSON.stringify(value)));

export type TestKey = { kid: string; privateKey: CryptoKey; jwk: Record<string, unknown> };

export async function makeKey(kid: string): Promise<TestKey> {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]) as unknown as { publicKey: CryptoKey; privateKey: CryptoKey };
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey) as Record<string, unknown>;
  return { kid, privateKey: pair.privateKey, jwk: { kty: jwk.kty, n: jwk.n, e: jwk.e, kid, alg: "RS256", use: "sig", key_ops: ["verify"] } };
}

export function claimsAt(nowSeconds: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    receipt: { schema_version: "agentpass.provider-authorization-receipt.v1", decision_id: "dec_1", tenant_id: "acme", agent_id: "agent-1", tool: "refund", action: "create", amount: 25, currency: "USD" },
    iss: ISSUER, aud: AUDIENCE, iat: nowSeconds - 10, exp: nowSeconds + 300, jti: "dec_1", ...overrides,
  };
}

export async function sign(key: TestKey, claims: Record<string, unknown>, header: Record<string, unknown> = {}): Promise<string> {
  const input = `${json({ alg: "RS256", typ: "JWT", kid: key.kid, ...header })}.${json(claims)}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key.privateKey, new TextEncoder().encode(input));
  return `${input}.${b64url(signature)}`;
}

/** Re-encode the claims of a signed receipt without re-signing: a tampered receipt. */
export function tamper(jws: string, change: (claims: Record<string, any>) => void): string {
  const [header, payload, signature] = jws.split(".");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
  change(claims);
  return `${header}.${json(claims)}.${signature}`;
}

export type Call = { path: string; headers: Record<string, string> };
export function fakeGateway(handler: (path: string, headers: Record<string, string>) => Response | Promise<Response>): Gateway & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async fetch(path, init) {
      const headers = Object.fromEntries(Object.entries(init?.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
      calls.push({ path, headers });
      return handler(path, headers);
    },
  };
}

export const jsonResponse = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export async function connect(context: ToolContext): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer(context).connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  return client;
}

export type ToolResult = { isError?: boolean; structuredContent?: Record<string, any>; content: Array<{ type: string; text: string }> };
export async function call(client: Client, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  return await client.callTool({ name, arguments: args }) as unknown as ToolResult;
}
