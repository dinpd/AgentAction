/** Size and rate limits shared by every entry point. Documented in README.md. */
export const MAX_REQUEST_BYTES = 65_536;
export const MAX_RECEIPT_CHARS = 16_384;
export const MAX_JWKS_BYTES = 65_536;
export const MAX_JWKS_KEYS = 20;
export const MAX_GATEWAY_RESPONSE_BYTES = 1_048_576;
export const MAX_URL_CHARS = 2048;
export const AUDIT_KEY_PATTERN = /^aa_audit_[A-Za-z0-9_-]{43,512}$/;
export const WORKSPACE_ID_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/;
export const DEFAULT_AUDIT_LIMIT = 50;
export const MAX_AUDIT_LIMIT = 250;
/** Gateway receipts use these unless the gateway sets AGENTID_RECEIPT_ISSUER / AGENTID_RECEIPT_AUDIENCE. */
export const DEFAULT_RECEIPT_ISSUER = "agentpass-cloudflare";
export const DEFAULT_RECEIPT_AUDIENCE = "agentpass-provider";
