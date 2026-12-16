// Preview verification of AAuth agent-signed requests for the hosted gateway.
//
// Tracks the OpenID Foundation AAuth Protocol 1.0 draft 00 and OpenID Signature
// Keys 1.0 draft 00. Only the `jwt` Signature-Key scheme with an `aa-agent+jwt`
// agent token is supported. Section numbers in comments refer to those drafts
// ("AAuth" and "SigKeys"). See docs/aauth-key-bound-receipts.md.

export type AAuthMode = "off" | "optional" | "required";
export type AAuthAlg = "Ed25519" | "ES256";

export type AAuthConfig = {
  mode: AAuthMode;
  trusted_agent_providers: string[];
  agent_mapping: Record<string, string>;
  allowed_algs: AAuthAlg[];
  signature_window_seconds: number;
};

export type AAuthVerified = {
  agent_id: string;
  subject: string;
  provider: string;
  agent_jkt: string;
  label: string;
};

export type AAuthDeps = {
  fetch?: typeof fetch;
  now?: () => number;
};

const SUPPORTED_ALGS: AAuthAlg[] = ["Ed25519", "ES256"];
const DEFAULT_WINDOW_SECONDS = 60;
const MAX_WINDOW_SECONDS = 300;
const FUTURE_SKEW_SECONDS = 5;
const AGENT_TOKEN_TYP = "aa-agent+jwt";
const AGENT_DWK = "aauth-agent.json";
const FETCH_TIMEOUT_MS = 5000;
const FETCH_MAX_BYTES = 64 * 1024;
const CACHE_TTL_MS = 300_000;
const CACHE_STALE_MS = 3_600_000;
const REFRESH_FLOOR_MS = 60_000;
const CACHE_MAX_ENTRIES = 64;

const ORIGIN_PATTERN = /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const AGENT_IDENTIFIER_PATTERN = /^aauth:([A-Za-z0-9_+.-]{1,255})@([a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*)$/;
const MISSION_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// AAuth 11.3.4 and SigKeys 5.4 error codes, plus gateway-specific codes.
export class AAuthError extends Error {
  readonly code: string;
  readonly status: number;
  readonly headers: Record<string, string>;

  constructor(code: string, detail: string, status = 401, headers: Record<string, string> = {}) {
    super(detail);
    this.code = code;
    this.status = status;
    this.headers = headers;
  }
}

function signatureError(code: string, detail: string, extra: Record<string, string> = {}, member = ""): AAuthError {
  return new AAuthError(code, detail, 401, {
    "signature-error": `error=${code}${member}`,
    ...extra,
  });
}

function acceptAlgHeader(config: AAuthConfig): Record<string, string> {
  return { "accept-signature-alg": config.allowed_algs.join(", ") };
}

export function aauthConfig(manifest: Record<string, unknown>): AAuthConfig {
  const raw = manifest.aauth;
  const config: AAuthConfig = {
    mode: "off",
    trusted_agent_providers: [],
    agent_mapping: {},
    allowed_algs: [...SUPPORTED_ALGS],
    signature_window_seconds: DEFAULT_WINDOW_SECONDS,
  };
  if (raw === undefined || raw === null) return config;
  // A malformed block never silently disables the check: it fails closed.
  if (typeof raw !== "object" || Array.isArray(raw)) return { ...config, mode: "required", allowed_algs: [] };
  const block = raw as Record<string, unknown>;
  if (block.mode === undefined) config.mode = "off";
  else if (block.mode === "off" || block.mode === "optional" || block.mode === "required") config.mode = block.mode;
  else config.mode = "required";
  if (Array.isArray(block.trusted_agent_providers)) {
    config.trusted_agent_providers = block.trusted_agent_providers
      .filter((value): value is string => typeof value === "string" && ORIGIN_PATTERN.test(value));
  }
  const mapping = block.agent_mapping;
  if (mapping && typeof mapping === "object" && !Array.isArray(mapping)) {
    for (const [subject, agentId] of Object.entries(mapping as Record<string, unknown>)) {
      if (AGENT_IDENTIFIER_PATTERN.test(subject) && typeof agentId === "string" && agentId) {
        config.agent_mapping[subject] = agentId;
      }
    }
  }
  if (block.allowed_algs !== undefined) {
    config.allowed_algs = Array.isArray(block.allowed_algs)
      ? SUPPORTED_ALGS.filter((alg) => (block.allowed_algs as unknown[]).includes(alg))
      : [];
  }
  const window = block.signature_window_seconds;
  if (typeof window === "number" && Number.isInteger(window) && window >= 1 && window <= MAX_WINDOW_SECONDS) {
    config.signature_window_seconds = window;
  }
  return config;
}

// AAuth 6.1: tell an agent that a signed request with an agent token is needed.
export function aauthRequiredError(config: AAuthConfig): AAuthError {
  return new AAuthError(
    "aauth_signature_required",
    "this gateway requires an AAuth-signed request carrying an agent token in Signature-Key",
    401,
    {
      "aauth-requirement": "requirement=agent-token",
      "accept-signature-scheme": "jwt",
      ...acceptAlgHeader(config),
    },
  );
}

export function aauthMissionError(): AAuthError {
  return new AAuthError("aauth_invalid_mission", "mission_s256 must be a 43-character unpadded base64url SHA-256 value", 400);
}

export function validMissionDigest(value: unknown): value is string {
  return typeof value === "string" && MISSION_PATTERN.test(value);
}

// ---------------------------------------------------------------------------
// Structured Field Values (RFC 9651) - a strict subset sufficient for the
// Signature-Key, Signature-Input, Signature and Content-Digest headers.
// Integers, decimals, strings, tokens, byte sequences, booleans, inner lists and
// parameters are supported. Dates and display strings, duplicate keys and
// malformed input are rejected.
// ---------------------------------------------------------------------------

export class SfError extends Error {}
export class SfToken {
  readonly value: string;
  constructor(value: string) {
    this.value = value;
  }
}
export type SfBareItem = string | number | boolean | SfToken | Uint8Array;
export type SfParams = Map<string, SfBareItem>;
export type SfItem = { value: SfBareItem; params: SfParams };
export type SfInnerList = { items: SfItem[]; params: SfParams };
export type SfMember = { value: SfItem | SfInnerList; raw: string };

const TCHAR = /[!#$%&'*+\-.^_`|~0-9A-Za-z]/;

class SfParser {
  private i = 0;
  private readonly s: string;

  constructor(input: string) {
    this.s = input;
  }

  private fail(message: string): never {
    throw new SfError(`${message} at offset ${this.i}`);
  }

  private skipSp(): void {
    while (this.s[this.i] === " ") this.i++;
  }

  private skipOws(): void {
    while (this.s[this.i] === " " || this.s[this.i] === "\t") this.i++;
  }

  dictionary(): Map<string, SfMember> {
    const out = new Map<string, SfMember>();
    this.skipSp();
    if (this.i >= this.s.length) return out;
    for (;;) {
      const key = this.key();
      if (out.has(key)) this.fail(`duplicate dictionary key ${key}`);
      const start = this.i + (this.s[this.i] === "=" ? 1 : 0);
      let value: SfItem | SfInnerList;
      if (this.s[this.i] === "=") {
        this.i++;
        value = this.itemOrInnerList();
      } else {
        value = { value: true, params: this.params() };
      }
      out.set(key, { value, raw: this.s.slice(start, this.i) });
      this.skipOws();
      if (this.i >= this.s.length) return out;
      if (this.s[this.i] !== ",") this.fail("expected comma");
      this.i++;
      this.skipOws();
      if (this.i >= this.s.length) this.fail("trailing comma");
    }
  }

  private itemOrInnerList(): SfItem | SfInnerList {
    if (this.s[this.i] === "(") return this.innerList();
    return this.item();
  }

  private innerList(): SfInnerList {
    this.i++;
    const items: SfItem[] = [];
    for (;;) {
      this.skipSp();
      if (this.i >= this.s.length) this.fail("unterminated inner list");
      if (this.s[this.i] === ")") {
        this.i++;
        return { items, params: this.params() };
      }
      items.push(this.item());
      const next = this.s[this.i];
      if (next !== " " && next !== ")") this.fail("expected space or close paren");
    }
  }

  private item(): SfItem {
    const value = this.bareItem();
    return { value, params: this.params() };
  }

  private params(): SfParams {
    const out: SfParams = new Map();
    while (this.s[this.i] === ";") {
      this.i++;
      this.skipSp();
      const key = this.key();
      if (out.has(key)) this.fail(`duplicate parameter ${key}`);
      let value: SfBareItem = true;
      if (this.s[this.i] === "=") {
        this.i++;
        value = this.bareItem();
      }
      out.set(key, value);
    }
    return out;
  }

  private key(): string {
    const start = this.i;
    const first = this.s[this.i];
    if (!first || !/[a-z*]/.test(first)) this.fail("invalid key");
    this.i++;
    while (this.i < this.s.length && /[a-z0-9_\-.*]/.test(this.s[this.i])) this.i++;
    return this.s.slice(start, this.i);
  }

  private bareItem(): SfBareItem {
    const c = this.s[this.i];
    if (c === undefined) this.fail("unexpected end");
    if (c === "-" || (c >= "0" && c <= "9")) return this.number();
    if (c === '"') return this.string();
    if (/[A-Za-z*]/.test(c)) return this.token();
    if (c === ":") return this.bytes();
    if (c === "?") return this.boolean();
    return this.fail("unsupported item type");
  }

  private number(): number {
    const start = this.i;
    if (this.s[this.i] === "-") this.i++;
    const digitsStart = this.i;
    while (this.s[this.i] >= "0" && this.s[this.i] <= "9") this.i++;
    const intDigits = this.i - digitsStart;
    if (intDigits === 0) this.fail("invalid number");
    if (this.s[this.i] === ".") {
      if (intDigits > 12) this.fail("decimal too long");
      this.i++;
      const fracStart = this.i;
      while (this.s[this.i] >= "0" && this.s[this.i] <= "9") this.i++;
      const frac = this.i - fracStart;
      if (frac < 1 || frac > 3) this.fail("invalid decimal");
    } else if (intDigits > 15) {
      this.fail("integer too long");
    }
    return Number(this.s.slice(start, this.i));
  }

  private string(): string {
    this.i++;
    let out = "";
    for (;;) {
      if (this.i >= this.s.length) this.fail("unterminated string");
      const c = this.s[this.i++];
      if (c === "\\") {
        const escaped = this.s[this.i++];
        if (escaped !== '"' && escaped !== "\\") this.fail("invalid string escape");
        out += escaped;
      } else if (c === '"') {
        return out;
      } else {
        const code = c.charCodeAt(0);
        if (code < 0x20 || code > 0x7e) this.fail("invalid string character");
        out += c;
      }
    }
  }

  private token(): SfToken {
    const start = this.i;
    this.i++;
    while (this.i < this.s.length && (TCHAR.test(this.s[this.i]) || this.s[this.i] === ":" || this.s[this.i] === "/")) {
      this.i++;
    }
    return new SfToken(this.s.slice(start, this.i));
  }

  private bytes(): Uint8Array {
    this.i++;
    const end = this.s.indexOf(":", this.i);
    if (end < 0) this.fail("unterminated byte sequence");
    const body = this.s.slice(this.i, end);
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(body)) this.fail("invalid byte sequence");
    this.i = end + 1;
    const padded = body.padEnd(Math.ceil(body.length / 4) * 4, "=");
    try {
      return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    } catch {
      return this.fail("invalid base64");
    }
  }

  private boolean(): boolean {
    const text = this.s.slice(this.i, this.i + 2);
    if (text !== "?0" && text !== "?1") this.fail("invalid boolean");
    this.i += 2;
    return text === "?1";
  }
}

export function parseSfDictionary(input: string): Map<string, SfMember> {
  return new SfParser(input).dictionary();
}

function isInnerList(value: SfItem | SfInnerList): value is SfInnerList {
  return Array.isArray((value as SfInnerList).items);
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const encoder = new TextEncoder();

function base64UrlToBytes(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(value) || value.length % 4 === 1) throw new Error("invalid base64url");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a[index] ^ b[index];
  return diff === 0;
}

function decodeJsonObject(segment: string, what: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(base64UrlToBytes(segment)));
  } catch {
    throw signatureError("invalid_jwt", `agent token ${what} is not valid base64url JSON`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw signatureError("invalid_jwt", `agent token ${what} must be a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

function sfString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

// RFC 7638 JWK thumbprint (base64url, no padding) for OKP and EC public keys.
export async function jwkThumbprint(jwk: Record<string, unknown>): Promise<string> {
  let canonical: string;
  if (jwk.kty === "OKP") {
    canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x });
  } else if (jwk.kty === "EC") {
    canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
  } else {
    throw new Error(`unsupported key type for thumbprint: ${String(jwk.kty)}`);
  }
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(canonical));
  return bytesToBase64Url(new Uint8Array(digest));
}

// ---------------------------------------------------------------------------
// Keys (SigKeys 3.4 Algorithm Determination)
// ---------------------------------------------------------------------------

type AlgSpec = {
  kty: string;
  crv: string;
  coordinates: string[];
  importAlgorithm: Record<string, unknown>;
  verifyAlgorithm: Record<string, unknown>;
};

const ALG_SPECS: Record<AAuthAlg, AlgSpec> = {
  Ed25519: {
    kty: "OKP",
    crv: "Ed25519",
    coordinates: ["x"],
    importAlgorithm: { name: "Ed25519" },
    verifyAlgorithm: { name: "Ed25519" },
  },
  ES256: {
    kty: "EC",
    crv: "P-256",
    coordinates: ["x", "y"],
    importAlgorithm: { name: "ECDSA", namedCurve: "P-256" },
    verifyAlgorithm: { name: "ECDSA", hash: "SHA-256" },
  },
};

const PRIVATE_MEMBERS = ["d", "p", "q", "dp", "dq", "qi", "oth", "k"];

function validateJwk(value: unknown, config: AAuthConfig, subject: string): { jwk: Record<string, unknown>; alg: AAuthAlg } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw signatureError("invalid_key", `${subject} must be a JWK object`);
  }
  const jwk = value as Record<string, unknown>;
  const alg = jwk.alg;
  // SigKeys 3.4: the alg member is required and must be fully specified.
  if (typeof alg !== "string" || !alg) {
    throw signatureError("unsupported_algorithm", `${subject} has no alg member`, acceptAlgHeader(config));
  }
  if (!(alg in ALG_SPECS) || !config.allowed_algs.includes(alg as AAuthAlg)) {
    throw signatureError(
      "unsupported_algorithm",
      alg === "EdDSA"
        ? `${subject} uses the polymorphic EdDSA identifier; use Ed25519`
        : `${subject} alg ${alg} is not accepted`,
      acceptAlgHeader(config),
    );
  }
  const spec = ALG_SPECS[alg as AAuthAlg];
  if (jwk.kty !== spec.kty || jwk.crv !== spec.crv) {
    throw signatureError("invalid_key", `${subject} kty/crv do not match alg ${alg}`);
  }
  if (PRIVATE_MEMBERS.some((member) => member in jwk)) {
    throw signatureError("invalid_key", `${subject} must not contain private key members`);
  }
  for (const coordinate of spec.coordinates) {
    const member = jwk[coordinate];
    let decoded: Uint8Array | undefined;
    try {
      decoded = typeof member === "string" ? base64UrlToBytes(member) : undefined;
    } catch {
      decoded = undefined;
    }
    if (!decoded || decoded.length !== 32) {
      throw signatureError("invalid_key", `${subject} member ${coordinate} is not a 32-byte base64url value`);
    }
  }
  return { jwk, alg: alg as AAuthAlg };
}

async function importPublicKey(jwk: Record<string, unknown>, alg: AAuthAlg, subject: string): Promise<CryptoKey> {
  const spec = ALG_SPECS[alg];
  const material: Record<string, unknown> = { kty: spec.kty, crv: spec.crv };
  for (const coordinate of spec.coordinates) material[coordinate] = jwk[coordinate];
  try {
    return await crypto.subtle.importKey("jwk", material as JsonWebKey, spec.importAlgorithm as never, false, ["verify"]);
  } catch {
    throw signatureError("invalid_key", `${subject} could not be imported`);
  }
}

async function verifyRaw(key: CryptoKey, alg: AAuthAlg, signature: Uint8Array, data: Uint8Array): Promise<boolean> {
  if (signature.length !== 64) return false;
  try {
    return await crypto.subtle.verify(ALG_SPECS[alg].verifyAlgorithm as never, key, signature, data);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Agent provider discovery (AAuth 11.2, 11.4; SigKeys 3.9)
// ---------------------------------------------------------------------------

type ProviderKeys = { keys: unknown[]; fetchedAt: number; jwksOrigin: string; lastAttemptAt?: number };
const providerCache = new Map<string, ProviderKeys>();

export function resetAAuthCache(): void {
  providerCache.clear();
}

async function fetchLimitedJson(url: string, deps: AAuthDeps): Promise<Record<string, unknown>> {
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const response = await fetchFn(url, {
    headers: { accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > FETCH_MAX_BYTES) throw new Error("response is too large");
  let bytes: Uint8Array;
  const reader = response.body?.getReader();
  if (reader) {
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > FETCH_MAX_BYTES) {
        await reader.cancel();
        throw new Error("response is too large");
      }
      chunks.push(value);
    }
    bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
  } else {
    bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > FETCH_MAX_BYTES) throw new Error("response is too large");
  }
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("response is not a JSON object");
  return parsed as Record<string, unknown>;
}

async function discoverProviderKeys(
  issuer: string,
  trustedProviders: string[],
  deps: AAuthDeps,
  now: number,
): Promise<ProviderKeys> {
  let metadata: Record<string, unknown>;
  try {
    metadata = await fetchLimitedJson(`${issuer}/.well-known/${AGENT_DWK}`, deps);
  } catch (error) {
    throw signatureError("unknown_key", `agent provider metadata could not be fetched: ${(error as Error).message}`);
  }
  // AAuth 11.2: the issuer member must exist and equal the origin it was fetched from.
  if (typeof metadata.issuer !== "string" || !metadata.issuer) {
    throw signatureError("issuer_missing", "agent provider metadata has no issuer member");
  }
  if (metadata.issuer !== issuer) {
    throw signatureError("issuer_mismatch", "agent provider metadata issuer does not match the token issuer");
  }
  let jwksUri: URL;
  try {
    jwksUri = new URL(String(metadata.jwks_uri));
  } catch {
    throw signatureError("invalid_key", "agent provider metadata has no valid jwks_uri");
  }
  if (jwksUri.protocol !== "https:" || jwksUri.username || jwksUri.password) {
    throw signatureError("invalid_key", "agent provider jwks_uri must be an https URL without credentials");
  }
  // The JWKS may live on another trusted provider origin, never on an arbitrary one (an explicit port changes the origin).
  if (!trustedProviders.includes(jwksUri.origin)) {
    throw signatureError("invalid_key", "agent provider jwks_uri must be on a trusted agent provider origin");
  }
  let jwks: Record<string, unknown>;
  try {
    jwks = await fetchLimitedJson(jwksUri.toString(), deps);
  } catch (error) {
    throw signatureError("unknown_key", `agent provider JWKS could not be fetched: ${(error as Error).message}`);
  }
  if (!Array.isArray(jwks.keys)) throw signatureError("unknown_key", "agent provider JWKS has no keys array");
  const entry = { keys: jwks.keys, fetchedAt: now, jwksOrigin: jwksUri.origin };
  providerCache.set(issuer, entry);
  while (providerCache.size > CACHE_MAX_ENTRIES) {
    const oldest = providerCache.keys().next().value as string;
    providerCache.delete(oldest);
  }
  return entry;
}

function keyForKid(entry: ProviderKeys, kid: string): Record<string, unknown> | undefined {
  // AAuth 11.4: select by kid without requiring other members to be usable.
  return entry.keys.find((key): key is Record<string, unknown> =>
    Boolean(key) && typeof key === "object" && (key as Record<string, unknown>).kid === kid);
}

async function resolveProviderKey(
  issuer: string,
  kid: string,
  trustedProviders: string[],
  deps: AAuthDeps,
  now: number,
): Promise<Record<string, unknown>> {
  let entry = providerCache.get(issuer);
  const backedOff = (cached: ProviderKeys): boolean =>
    cached.lastAttemptAt !== undefined && now - cached.lastAttemptAt < REFRESH_FLOOR_MS;
  if (!entry || (now - entry.fetchedAt >= CACHE_TTL_MS && !(backedOff(entry) && now - entry.fetchedAt < CACHE_STALE_MS))) {
    try {
      entry = await discoverProviderKeys(issuer, trustedProviders, deps, now);
    } catch (error) {
      // Reuse a recently expired key set when the provider is unreachable (AAuth 11.4).
      const stale = providerCache.get(issuer);
      const unreachable = error instanceof AAuthError && error.code === "unknown_key";
      if (!stale || !unreachable || now - stale.fetchedAt >= CACHE_STALE_MS) throw error;
      stale.lastAttemptAt = now;
      entry = stale;
    }
  }
  // The cache is shared across configs, so re-check the origin for every entry that is about to be used.
  if (!trustedProviders.includes(entry.jwksOrigin)) {
    throw signatureError("invalid_key", "agent provider jwks_uri must be on a trusted agent provider origin");
  }
  let key = keyForKid(entry, kid);
  if (!key && now - Math.max(entry.fetchedAt, entry.lastAttemptAt ?? 0) >= REFRESH_FLOOR_MS) {
    // One refresh per minute at most on an unknown kid, counting failed attempts.
    try {
      entry = await discoverProviderKeys(issuer, trustedProviders, deps, now);
    } catch (error) {
      if (error instanceof AAuthError && error.code === "unknown_key") entry.lastAttemptAt = now;
      throw error;
    }
    key = keyForKid(entry, kid);
  }
  if (!key) throw signatureError("unknown_key", `agent provider has no key with kid ${kid}`);
  return key;
}

// ---------------------------------------------------------------------------
// Agent token (AAuth 5.3.3, 11.5.2; SigKeys 3.9)
// ---------------------------------------------------------------------------

async function verifyAgentToken(
  token: string,
  config: AAuthConfig,
  deps: AAuthDeps,
  nowSeconds: number,
): Promise<{ claims: Record<string, unknown>; agentJwk: Record<string, unknown>; agentAlg: AAuthAlg }> {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !part)) {
    throw signatureError("invalid_jwt", "agent token is not a compact JWS");
  }
  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodeJsonObject(encodedHeader, "header");
  const claims = decodeJsonObject(encodedPayload, "payload");

  if (header.typ !== AGENT_TOKEN_TYP) throw signatureError("invalid_jwt", `agent token typ must be ${AGENT_TOKEN_TYP}`);
  const headerAlg = header.alg;
  if (typeof headerAlg !== "string" || !(headerAlg in ALG_SPECS) || !config.allowed_algs.includes(headerAlg as AAuthAlg)) {
    throw signatureError(
      "unsupported_algorithm",
      headerAlg === "EdDSA"
        ? "agent token alg is the polymorphic EdDSA identifier; use Ed25519"
        : `agent token alg ${String(headerAlg)} is not accepted`,
      acceptAlgHeader(config),
    );
  }
  const kid = header.kid;
  if (typeof kid !== "string" || !kid) throw signatureError("invalid_jwt", "agent token header has no kid");

  const issuer = claims.iss;
  if (typeof issuer !== "string" || !config.trusted_agent_providers.includes(issuer)) {
    throw signatureError("invalid_key", "agent token issuer is not a trusted agent provider");
  }
  if (claims.dwk !== AGENT_DWK) throw signatureError("invalid_jwt", `agent token dwk must be ${AGENT_DWK}`);
  if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp)) {
    throw signatureError("invalid_jwt", "agent token has no exp claim");
  }
  if (claims.exp <= nowSeconds) throw signatureError("expired_jwt", "agent token has expired");
  if (typeof claims.iat !== "number" || !Number.isFinite(claims.iat)) {
    throw signatureError("invalid_jwt", "agent token has no iat claim");
  }
  if (claims.iat - nowSeconds > config.signature_window_seconds) {
    throw signatureError("clock_skew", "agent token iat is ahead of the gateway clock");
  }
  const subject = claims.sub;
  const parsedSubject = typeof subject === "string" ? AGENT_IDENTIFIER_PATTERN.exec(subject) : null;
  if (!parsedSubject || parsedSubject[2] !== new URL(issuer).hostname) {
    throw signatureError("invalid_jwt", "agent token sub must be an aauth:local@domain identifier in the issuer's domain");
  }
  const cnf = claims.cnf;
  if (!cnf || typeof cnf !== "object" || Array.isArray(cnf) || !(cnf as Record<string, unknown>).jwk) {
    throw signatureError("invalid_jwt", "agent token has no cnf.jwk claim");
  }

  const providerKey = await resolveProviderKey(issuer, kid, config.trusted_agent_providers, deps, nowSeconds * 1000);
  const provider = validateJwk(providerKey, config, "agent provider key");
  if (provider.alg !== headerAlg) throw signatureError("invalid_jwt", "agent token alg does not match the provider key alg");
  const verifyKey = await importPublicKey(provider.jwk, provider.alg, "agent provider key");
  let signature: Uint8Array;
  try {
    signature = base64UrlToBytes(encodedSignature);
  } catch {
    throw signatureError("invalid_jwt", "agent token signature is not base64url");
  }
  if (!(await verifyRaw(verifyKey, provider.alg, signature, encoder.encode(`${encodedHeader}.${encodedPayload}`)))) {
    throw signatureError("invalid_jwt", "agent token signature does not verify");
  }

  const agent = validateJwk((cnf as Record<string, unknown>).jwk, config, "cnf.jwk");
  return { claims, agentJwk: agent.jwk, agentAlg: agent.alg };
}

// ---------------------------------------------------------------------------
// HTTP Message Signature (RFC 9421; AAuth 11.3)
// ---------------------------------------------------------------------------

function componentValue(request: Request, url: URL, name: string): string | undefined {
  switch (name) {
    case "@method":
      return request.method;
    case "@authority":
      return url.host;
    case "@path":
      return url.pathname || "/";
    case "@query": {
      const raw = request.url;
      const hash = raw.indexOf("#");
      const withoutFragment = hash >= 0 ? raw.slice(0, hash) : raw;
      return withoutFragment.includes("?") ? (url.search || "?") : undefined;
    }
    case "@scheme":
      return url.protocol.replace(/:$/, "");
    case "@target-uri":
      return url.toString();
    case "@request-target":
      return `${url.pathname || "/"}${url.search}`;
    default:
      if (name.startsWith("@")) return undefined;
      return request.headers.get(name) ?? undefined;
  }
}

async function verifyContentDigest(header: string, body: Uint8Array): Promise<void> {
  let dictionary: Map<string, SfMember>;
  try {
    dictionary = parseSfDictionary(header);
  } catch {
    throw signatureError("invalid_signature", "Content-Digest is not a valid structured field dictionary");
  }
  let checked = 0;
  for (const [name, hash] of [["sha-256", "SHA-256"], ["sha-512", "SHA-512"]] as const) {
    const member = dictionary.get(name);
    if (!member) continue;
    const expected = !isInnerList(member.value) && member.value.value instanceof Uint8Array ? member.value.value : undefined;
    if (!expected) throw signatureError("invalid_signature", `Content-Digest ${name} is not a byte sequence`);
    const actual = new Uint8Array(await crypto.subtle.digest(hash, body));
    if (!bytesEqual(actual, expected)) throw signatureError("invalid_signature", `Content-Digest ${name} does not match the request body`);
    checked++;
  }
  if (checked === 0) throw signatureError("invalid_signature", "Content-Digest has no sha-256 or sha-512 member");
}

export async function verifyAAuthRequest(
  input: { request: Request; body: Uint8Array; config: AAuthConfig },
  deps: AAuthDeps = {},
): Promise<AAuthVerified> {
  const { request, body, config } = input;
  const now = deps.now ? deps.now() : Date.now();
  const nowSeconds = Math.floor(now / 1000);
  const url = new URL(request.url);

  const signatureKeyHeader = request.headers.get("signature-key");
  const signatureInputHeader = request.headers.get("signature-input");
  const signatureHeader = request.headers.get("signature");
  if (!signatureKeyHeader || !signatureInputHeader || !signatureHeader) {
    throw signatureError("invalid_signature", "Signature, Signature-Input and Signature-Key headers are all required");
  }

  // SigKeys 3 / AAuth 11.3.4 step 1: a single dictionary member whose label names the signature.
  let keyDictionary: Map<string, SfMember>;
  let inputDictionary: Map<string, SfMember>;
  let signatureDictionary: Map<string, SfMember>;
  try {
    keyDictionary = parseSfDictionary(signatureKeyHeader);
    inputDictionary = parseSfDictionary(signatureInputHeader);
    signatureDictionary = parseSfDictionary(signatureHeader);
  } catch (error) {
    throw signatureError("invalid_signature", `a signature header is malformed: ${(error as Error).message}`);
  }
  if (keyDictionary.size !== 1) throw signatureError("invalid_signature", "Signature-Key must have exactly one member");
  const [label, keyMember] = [...keyDictionary.entries()][0];
  if (isInnerList(keyMember.value) || !(keyMember.value.value instanceof SfToken)) {
    throw signatureError("invalid_key", "Signature-Key member must be a scheme token with parameters");
  }
  const scheme = keyMember.value.value.value;
  if (scheme !== "jwt") {
    throw signatureError("unsupported_scheme", `Signature-Key scheme ${scheme} is not supported`, {
      "accept-signature-scheme": "jwt",
    });
  }
  const jwtParam = keyMember.value.params.get("jwt");
  if (typeof jwtParam !== "string" || !jwtParam) throw signatureError("invalid_key", "Signature-Key jwt parameter must be a string");

  const inputMember = inputDictionary.get(label);
  const signatureMember = signatureDictionary.get(label);
  if (!inputMember || !isInnerList(inputMember.value)) {
    throw signatureError("invalid_signature", `Signature-Input has no signature labeled ${label}`);
  }
  if (!signatureMember || isInnerList(signatureMember.value) || !(signatureMember.value.value instanceof Uint8Array)) {
    throw signatureError("invalid_signature", `Signature has no byte sequence labeled ${label}`);
  }
  const signatureBytes = signatureMember.value.value;

  // AAuth 11.3.3.1 required covered components.
  const covered: string[] = [];
  for (const item of inputMember.value.items) {
    if (typeof item.value !== "string" || item.params.size > 0) {
      throw signatureError("invalid_input", "covered components must be plain strings without parameters");
    }
    covered.push(item.value);
  }
  const required = ["@method", "@authority", "@path", "signature-key"];
  const hasQuery = componentValue(request, url, "@query") !== undefined;
  if (hasQuery) required.push("@query");
  if (body.length > 0) required.push("content-digest", "content-type");
  const missing = required.filter((name) => !covered.includes(name));
  if (missing.length > 0) {
    throw signatureError(
      "invalid_input",
      `Signature-Input does not cover: ${missing.join(", ")}`,
      {},
      `, required_input=(${required.map(sfString).join(" ")})`,
    );
  }

  // created (required) and expires (optional), AAuth 11.3.3.2 and 11.3.4.2.
  const params = inputMember.value.params;
  const created = params.get("created");
  if (typeof created !== "number" || !Number.isInteger(created)) {
    throw signatureError("invalid_signature", "Signature-Input created parameter is required");
  }
  if (nowSeconds - created > config.signature_window_seconds) {
    throw signatureError("invalid_signature", "signature created is older than the validity window");
  }
  if (created - nowSeconds > FUTURE_SKEW_SECONDS) {
    throw signatureError("clock_skew", "signature created is ahead of the gateway clock");
  }
  if (params.has("expires")) {
    const expires = params.get("expires");
    if (typeof expires !== "number" || !Number.isInteger(expires)) {
      throw signatureError("invalid_signature", "Signature-Input expires parameter must be an integer");
    }
    if (expires <= nowSeconds) throw signatureError("invalid_signature", "signature has expired");
  }

  if (body.length > 0) {
    const digestHeader = request.headers.get("content-digest");
    if (!digestHeader) throw signatureError("invalid_signature", "Content-Digest header is required for a request body");
    await verifyContentDigest(digestHeader, body);
  }

  const { claims, agentJwk, agentAlg } = await verifyAgentToken(jwtParam, config, deps, nowSeconds);

  // RFC 9421 2.5 signature base.
  const lines: string[] = [];
  for (const name of covered) {
    const value = componentValue(request, url, name);
    if (value === undefined) throw signatureError("invalid_signature", `covered component ${name} is not present in the request`);
    lines.push(`${sfString(name.toLowerCase())}: ${value}`);
  }
  lines.push(`"@signature-params": ${inputMember.raw}`);
  const agentKey = await importPublicKey(agentJwk, agentAlg, "cnf.jwk");
  if (!(await verifyRaw(agentKey, agentAlg, signatureBytes, encoder.encode(lines.join("\n"))))) {
    throw signatureError("invalid_signature", "HTTP message signature does not verify");
  }

  const subject = String(claims.sub);
  const agentId = config.agent_mapping[subject];
  if (!agentId) {
    throw new AAuthError("aauth_agent_not_mapped", `AAuth agent ${subject} is not mapped to a manifest agent`, 403);
  }
  return {
    agent_id: agentId,
    subject,
    provider: String(claims.iss),
    agent_jkt: await jwkThumbprint(agentJwk),
    label,
  };
}
