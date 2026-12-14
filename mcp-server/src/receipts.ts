import { MAX_JWKS_BYTES, MAX_JWKS_KEYS, MAX_RECEIPT_CHARS } from "./limits.ts";
import { boundedBody, ToolFailure, type Gateway } from "./gateway.ts";

export type Jwk = { kty?: string; kid?: string; alg?: string; n?: string; e?: string; use?: string };
export type CheckResult = "pass" | "fail" | "skipped";
export type ReceiptVerification = {
  valid: boolean;
  reason: string;
  reason_code: string;
  checks: { format: CheckResult; algorithm: CheckResult; signature: CheckResult; issuer: CheckResult; audience: CheckResult; expiry: CheckResult };
  header?: { alg?: unknown; kid?: unknown; typ?: unknown };
  /** True only when the signature verified. Claims of an invalid receipt are shown for diagnosis and must not be trusted. */
  claims_verified: boolean;
  claims?: Record<string, unknown>;
  issued_at?: string;
  expires_at?: string;
  checked_at: string;
};

const SKEW_SECONDS = 30;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** Accept a compact JWS, `{ jws }`, or a gateway authorize response carrying `authorization_receipt`. */
export function extractReceiptJws(input: unknown): string | undefined {
  if (typeof input === "string") {
    const text = input.trim();
    if (text.startsWith("{")) {
      try { return extractReceiptJws(JSON.parse(text)); } catch { return undefined; }
    }
    return text.replace(/^Bearer\s+/i, "");
  }
  if (!record(input)) return undefined;
  if (typeof input.jws === "string") return input.jws.trim();
  if (record(input.authorization_receipt) && typeof input.authorization_receipt.jws === "string") return input.authorization_receipt.jws.trim();
  return undefined;
}

function base64UrlBytes(value: string): Uint8Array<ArrayBuffer> | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(value) || value.length % 4 === 1) return undefined;
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  try {
    const raw = atob(padded);
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  } catch { return undefined; }
}

function jsonPart(value: string): Record<string, unknown> | undefined {
  const bytes = base64UrlBytes(value);
  if (!bytes) return undefined;
  try {
    const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return record(parsed) ? parsed : undefined;
  } catch { return undefined; }
}

const iso = (seconds: unknown): string | undefined => {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return undefined;
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};

/**
 * Keys come from the gateway's JWKS and are cached for a short time. An unknown `kid` forces one
 * refresh (rate limited) so a key rotation is picked up without waiting for the cache to expire.
 */
export class JwksCache {
  private keys: Jwk[] | undefined;
  private fetchedAt = 0;
  private pending: Promise<Jwk[]> | undefined;
  constructor(
    private readonly load: () => Promise<Jwk[]>,
    private readonly ttlMs = 5 * 60_000,
    private readonly minRefreshMs = 30_000,
    private readonly now: () => number = Date.now,
  ) {}

  private refresh(): Promise<Jwk[]> {
    this.pending ??= this.load().then((keys) => {
      this.keys = keys; this.fetchedAt = this.now(); return keys;
    }).finally(() => { this.pending = undefined; });
    return this.pending;
  }

  async keyFor(kid: string | undefined): Promise<Jwk | undefined> {
    const pick = (keys: Jwk[]) => (kid ? keys.find((key) => key.kid === kid) : keys.length === 1 ? keys[0] : undefined);
    const stale = !this.keys || this.now() - this.fetchedAt >= this.ttlMs;
    const found = pick(stale ? await this.refresh() : this.keys!);
    if (found || stale || this.now() - this.fetchedAt < this.minRefreshMs) return found;
    return pick(await this.refresh());
  }
}

export function gatewayJwks(gateway: Gateway): () => Promise<Jwk[]> {
  return async () => {
    let response: Response;
    try { response = await gateway.fetch("/.well-known/jwks.json", { headers: { accept: "application/json" } }); }
    catch { throw new ToolFailure("The AgentAction gateway could not be reached to fetch its signing keys. Try again shortly."); }
    if (!response.ok) { await response.body?.cancel(); throw new ToolFailure(`The gateway key set is unavailable (HTTP ${response.status}). Try again shortly.`); }
    let parsed: unknown;
    try { parsed = JSON.parse(await boundedBody(response, MAX_JWKS_BYTES)); }
    catch (error) {
      if (error instanceof ToolFailure) throw error;
      throw new ToolFailure("The gateway key set was not valid JSON.");
    }
    const keys = record(parsed) && Array.isArray(parsed.keys) ? parsed.keys : [];
    return keys.filter((key): key is Jwk => record(key) && key.kty === "RSA" && typeof key.n === "string" && typeof key.e === "string").slice(0, MAX_JWKS_KEYS);
  };
}

export type VerifyOptions = { keys: JwksCache; issuer: string; audience: string; now?: () => number };

export async function verifyReceipt(input: unknown, options: VerifyOptions): Promise<ReceiptVerification> {
  const nowMs = (options.now ?? Date.now)();
  const result: ReceiptVerification = {
    valid: false, reason: "", reason_code: "", claims_verified: false, checked_at: new Date(nowMs).toISOString(),
    checks: { format: "skipped", algorithm: "skipped", signature: "skipped", issuer: "skipped", audience: "skipped", expiry: "skipped" },
  };
  const fail = (code: string, reason: string): ReceiptVerification => {
    result.reason_code ||= code; result.reason ||= reason; return result;
  };

  const jws = extractReceiptJws(input);
  if (!jws || jws.length > MAX_RECEIPT_CHARS) {
    result.checks.format = "fail";
    return fail("malformed", jws ? "The receipt is larger than this server accepts." : "No receipt was found. Provide the compact JWS string, or an object with a jws field.");
  }
  const parts = jws.split(".");
  const header = parts.length === 3 ? jsonPart(parts[0]) : undefined;
  const claims = parts.length === 3 ? jsonPart(parts[1]) : undefined;
  const signature = parts.length === 3 ? base64UrlBytes(parts[2]) : undefined;
  if (!header || !claims || !signature || signature.length === 0) {
    result.checks.format = "fail";
    return fail("malformed", "The receipt is not a compact JWS with a JSON header, JSON claims and a signature.");
  }
  result.checks.format = "pass";
  result.header = { alg: header.alg, kid: header.kid, typ: header.typ };
  result.claims = claims;
  result.issued_at = iso(claims.iat);
  result.expires_at = iso(claims.exp);

  if (header.alg !== "RS256" || "crit" in header) {
    result.checks.algorithm = "fail";
    return fail("algorithm_not_allowed", `Only RS256 receipts are accepted; this one declares ${JSON.stringify(header.alg)}.`);
  }
  result.checks.algorithm = "pass";

  const kid = typeof header.kid === "string" ? header.kid : undefined;
  const jwk = await options.keys.keyFor(kid);
  if (!jwk) {
    result.checks.signature = "fail";
    return fail("key_not_found", kid ? `The gateway key set has no key with kid ${JSON.stringify(kid.slice(0, 80))}.` : "The receipt has no kid and the gateway key set has more than one key.");
  }
  let signatureOk = false;
  try {
    const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    signatureOk = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  } catch { signatureOk = false; }
  if (!signatureOk) {
    result.checks.signature = "fail";
    return fail("signature_invalid", "The signature does not match the gateway's public key. The receipt was altered or was not issued by this gateway.");
  }
  result.checks.signature = "pass";
  result.claims_verified = true;

  const nowSeconds = Math.floor(nowMs / 1000);
  result.checks.issuer = claims.iss === options.issuer ? "pass" : "fail";
  if (result.checks.issuer === "fail") fail("issuer_mismatch", `The issuer is ${JSON.stringify(String(claims.iss).slice(0, 120))}, not the expected ${JSON.stringify(options.issuer)}.`);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  result.checks.audience = audiences.includes(options.audience) ? "pass" : "fail";
  if (result.checks.audience === "fail") fail("audience_mismatch", `The audience does not include the expected ${JSON.stringify(options.audience)}.`);

  const unusable = (["exp", "iat", "nbf"] as const).filter((name) => claims[name] !== undefined && (typeof claims[name] !== "number" || iso(claims[name]) === undefined));
  if (unusable.length) {
    result.checks.expiry = "fail"; fail("invalid_timestamp", `The receipt's ${unusable.join(", ")} claim is not a usable time.`);
  } else if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp)) {
    result.checks.expiry = "fail"; fail("missing_expiry", "The receipt has no expiry time (exp), so it cannot be treated as current.");
  } else if (claims.exp <= nowSeconds) {
    result.checks.expiry = "fail"; fail("expired", `The receipt expired at ${result.expires_at}.`);
  } else if ((typeof claims.nbf === "number" && claims.nbf > nowSeconds + SKEW_SECONDS) || (typeof claims.iat === "number" && claims.iat > nowSeconds + SKEW_SECONDS)) {
    result.checks.expiry = "fail"; fail("not_yet_valid", "The receipt's issue or not-before time is in the future.");
  } else result.checks.expiry = "pass";

  const receipt = claims.receipt;
  if (!record(receipt)) fail("missing_receipt", "The signed claims do not contain a receipt object.");
  else if (typeof claims.jti === "string" && receipt.decision_id !== claims.jti) fail("claims_inconsistent", "The receipt's decision_id does not match its signed jti.");

  if (!result.reason_code) {
    result.valid = true; result.reason_code = "valid";
    result.reason = `Valid: signed by the AgentAction gateway key ${kid ?? ""}`.trim() + `, issuer and audience match, and not expired (expires ${result.expires_at}).`;
  }
  return result;
}
