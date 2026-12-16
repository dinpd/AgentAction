# AAuth Key-Bound Receipts (Preview)

Status: **preview**. This feature tracks two draft specifications whose wire
details may still change:

- [AAuth Protocol 1.0 draft 00](https://openid.github.io/aauth-protocol/main.html)
  (OpenID Foundation AAuth Working Group), cited below as "AAuth".
- OpenID Signature Keys 1.0 draft 00, cited below as "SigKeys".

The hosted gateway can check that an authorization request was signed with the
agent's own key and bind the provider authorization receipt to that key. A
provider that knows the agent's key can then refuse a copied receipt, because a
receipt alone is otherwise a bearer artifact.

It is off by default. With `aauth.mode: off` (or no `aauth` block) the gateway,
its responses and its receipts are unchanged.

## What it adds

- A manifest `aauth` block that turns on verification of AAuth-signed requests
  at `POST /authorize` and `POST /tenants/<tenant-id>/authorize` (the same check
  also guards `POST /github-actions/dispatch`, which shares the authorization
  path; it issues no receipt).
- A verified agent identity: the AAuth agent identifier (`aauth:local@domain`)
  is mapped to a manifest agent, and the agent's key thumbprint is recorded.
- Receipts for verified requests that carry `cnf.jkt` (RFC 7800, RFC 7638) and
  the AAuth subject and provider.
- Provider-side verification in the Python verifier and
  `agentaction provider verify-receipt`.

Existing tenant, API key and OIDC authentication run first and are unchanged.
AAuth is an additional proof of the agent's identity layered after them.

## Configuration

```yaml
aauth:
  mode: required                 # off (default) | optional | required
  trusted_agent_providers:
    - https://agents.example     # HTTPS origin: no port, path or trailing slash
  agent_mapping:
    "aauth:refund-bot@agents.example": customer-support-refund-agent
  allowed_algs: [Ed25519, ES256] # default: both
  signature_window_seconds: 60   # 1 to 300, default 60
```

| Field | Meaning |
|---|---|
| `mode` | `off` skips all AAuth handling. `optional` verifies a request that presents a `Signature-Key` header and lets an unsigned request through without key binding. `required` rejects an unsigned request. |
| `trusted_agent_providers` | The only agent providers whose agent tokens are accepted. Metadata is fetched only from these origins, and the `jwks_uri` it names must also be on one of these origins (not necessarily the issuer's own). AAuth 11.1.1 defines a server identifier as scheme and host only, so ports are not allowed. |
| `agent_mapping` | Maps an AAuth agent identifier (AAuth 5.2) to the manifest agent id used for policy. An unmapped agent is refused. |
| `allowed_algs` | Accepted signature algorithms for agent tokens, provider keys and the agent's request key. Only fully specified `Ed25519` and `ES256` exist; the polymorphic `EdDSA` is always refused (SigKeys 3.4). |
| `signature_window_seconds` | How old the signature's `created` time may be (AAuth 11.3.4). |

A malformed block fails closed: an unknown `mode` behaves as `required`, and an
invalid algorithm list accepts nothing. `agentaction validate` and the JSON
schema (`schema/agentid.schema.json`) report these mistakes before deployment.

## Request walkthrough

1. The agent obtains an agent token (`typ: aa-agent+jwt`, AAuth 5.3) from its
   agent provider. The token's `cnf.jwk` carries the agent's public key.
2. The agent signs the request with RFC 9421 HTTP Message Signatures and sends
   the token in the `Signature-Key` header with the `jwt` scheme (AAuth 5.3.2,
   SigKeys 3.9):

   ```http
   POST /tenants/acme/authorize HTTP/1.1
   Content-Type: application/json
   Content-Digest: sha-256=:...:
   Signature-Key: sig=jwt;jwt="eyJ..."
   Signature-Input: sig=("@method" "@authority" "@path" "content-digest" "content-type" "signature-key");created=1800000000
   Signature: sig=:...:
   ```

   The signature must cover `@method`, `@authority`, `@path`, `signature-key`,
   `@query` when the URL has a query, and `content-digest` and `content-type`
   when the request has a body (AAuth 11.3.3.1). The three headers must use the
   same label, `Signature-Key` must have exactly one member, and `created` is
   required (AAuth 11.3.3.2, 11.3.4). `expires`, if present, is honored.
3. The gateway verifies, in this order and failing closed:
   - the three signature headers parse as RFC 9651 structured fields;
   - the scheme is `jwt` (SigKeys 3);
   - the covered components, the `created` window and `Content-Digest`
     (sha-256 or sha-512, RFC 9530) against the received body;
   - the agent token: `typ`, `alg`, `kid`, an issuer in
     `trusted_agent_providers`, `dwk: aauth-agent.json`, `exp`, `iat`, a
     `sub` that is a valid `aauth:local@domain` identifier in the issuer's
     domain, and `cnf.jwk` (AAuth 5.3.3, 11.5.2; SigKeys 3.9);
   - the provider's `/.well-known/aauth-agent.json` (its `issuer` must equal
     the token issuer) and the `jwks_uri` key selected by `kid` (AAuth 11.2,
     11.4);
   - the key rules of SigKeys 3.4: the JWK carries a fully specified `alg`,
     its `kty` and `crv` agree with it, and it is not polymorphic `EdDSA`;
   - the agent token signature, then the HTTP message signature with `cnf.jwk`.
4. The `sub` is mapped through `agent_mapping`. If the request body names an
   `agent_id`, it must equal the mapped agent. The mapped agent is the agent
   that policy is evaluated for.
5. The gateway computes `agent_jkt`, the base64url SHA-256 RFC 7638 thumbprint
   of `cnf.jwk`, and issues the receipt.

Provider metadata and keys are fetched over HTTPS only, without following
redirects, with a 5 second timeout and a 64 KiB limit, and cached in memory for
5 minutes (an expired entry is reused for up to an hour only while the provider
is unreachable). An unknown `kid` triggers at most one refresh per minute.

An optional `mission_s256` in the signed JSON body (a 43 character unpadded
base64url SHA-256, AAuth 8) is copied into the receipt only for a verified
request, because the body is covered by `Content-Digest`. A malformed value is
refused with 400.

## Receipt fields

For a verified request the receipt JWT gets a top-level `cnf` claim and the
`receipt` object gets the AAuth fields. Unverified requests produce receipts
with none of them.

```json
{
  "cnf": { "jkt": "<RFC 7638 thumbprint of the agent key>" },
  "receipt": {
    "agent_id": "customer-support-refund-agent",
    "agent_jkt": "<same thumbprint>",
    "aauth_subject": "aauth:refund-bot@agents.example",
    "aauth_agent_provider": "https://agents.example",
    "mission_s256": "<only when the signed request declared one>",
    "mission_assertion": "agent_declared"
  }
}
```

`mission_assertion: "agent_declared"` records that the agent stated the mission.
No Person Server has verified it. The `/authorize` response and the
`agentid.decision` audit event carry the same values in an `aauth` object. The
audit event `agentid.aauth.rejected` records each refused request with its error
code.

## Provider verification

A provider that knows the agent's key (or its thumbprint) passes it to the
verifier. The receipt must carry the same `cnf.jkt`:

```python
from agentid.provider import jwk_thumbprint, verify_provider_receipt

result = verify_provider_receipt(
    receipt,
    jwks=gateway_jwks,
    expected_issuer="https://gateway.example",
    expected_audience="provider",
    expected_agent_jkt=jwk_thumbprint(agent_public_jwk),
)
assert result.ok, result.codes
```

```bash
agentaction provider verify-receipt receipt.json --jwks gateway-jwks.json \
  --issuer https://gateway.example --audience provider \
  --agent-jwk agent-public.jwk.json          # or --expected-agent-jkt <thumbprint>
```

A receipt with no `cnf.jkt` fails with `missing_agent_key_binding`; a receipt
bound to another key, or whose `receipt.agent_jkt` disagrees with `cnf.jkt`,
fails with `agent_key_mismatch`. Without these options the verifier behaves as
before. The expected key must come from the provider's own relationship with the
agent, not from the request being checked. Proving that the caller holds the key
(a signed request to the provider) is a separate step this preview does not
perform for you.

## Error codes

Every signature failure is a 401 with a `Signature-Error: error=<code>` header
and a JSON body `{ "type": "urn:openid:sk:sig-error:<code>", "error": "<code>",
"detail": "...", "status": 401 }` (SigKeys 5, AAuth 11.3.4). The code comes from
the SigKeys registry:

| Code | Raised when |
|---|---|
| `invalid_signature` | A signature header is missing, malformed or duplicated; the label does not match; `created` is stale or missing; `expires` has passed; `Content-Digest` is absent, unsupported or does not match the body; the signature does not verify |
| `invalid_input` | A required covered component is missing (`required_input` lists them) |
| `clock_skew` | `created` is more than 5 seconds ahead of the gateway clock, or token `iat` is further ahead than the signature window |
| `unsupported_scheme` | `Signature-Key` is not `jwt` (`Accept-Signature-Scheme: jwt` is returned) |
| `unsupported_algorithm` | An `alg` is absent, `EdDSA`, or not in `allowed_algs` (`Accept-Signature-Alg` is returned) |
| `invalid_key` | The token issuer is not a trusted provider; `kty`/`crv` disagree with `alg`; a key has private members or bad coordinates; `jwks_uri` is not HTTPS |
| `unknown_key` | The `kid` is not in the provider's JWKS, or provider metadata or keys could not be fetched |
| `issuer_missing`, `issuer_mismatch` | The provider metadata has no `issuer`, or it differs from the token issuer |
| `invalid_jwt` | The agent token is malformed, has the wrong `typ` or `dwk`, no `kid`, `iat`, `cnf.jwk` or valid `sub`, or its signature does not verify |
| `expired_jwt` | The agent token `exp` has passed |

These gateway codes are not signature errors and carry no `Signature-Error`
header:

| Code | Status | Raised when |
|---|---|---|
| `aauth_signature_required` | 401 | `mode: required` and no `Signature-Key` header. The response carries `AAuth-Requirement: requirement=agent-token` (AAuth 6.1), `Accept-Signature-Scheme: jwt` and `Accept-Signature-Alg` |
| `aauth_agent_not_mapped` | 403 | The verified `sub` is not in `agent_mapping` (a verified request that is denied is a 403, AAuth 11.3.4) |
| `aauth_agent_mismatch` | 403 | The body `agent_id`, or an OIDC agent claim, differs from the mapped agent |
| `aauth_invalid_mission` | 400 | `mission_s256` is not a 43 character base64url value |

The provider-side codes `missing_agent_key_binding` and `agent_key_mismatch` are
added to the vocabulary in [receipt profiles](receipt-profiles.md).

## Test vectors

[`fixtures/aauth-key-bound-receipt-v1/`](../fixtures/aauth-key-bound-receipt-v1/)
holds deterministic vectors generated by `scripts/generate_aauth_fixtures.py`:
Ed25519 and ES256 agents, an agent provider with metadata and JWKS, signed
requests, expected thumbprints and negative cases. The gateway tests
(`cloudflare/tests/worker.test.ts`) and the Python tests
(`tests/test_aauth_key_binding.py`) both use them. All keys are test-only.

## Not supported yet

- Person tokens, auth tokens and resource tokens, and the `AAuth-Requirement`
  values other than `agent-token`.
- Person Server verification of missions. `mission_s256` is recorded as
  agent-declared only.
- Deferred `202` responses and polling.
- Discovery metadata for the gateway (`aauth-resource.json`) and
  `Accept-Signature` negotiation beyond the headers listed above.
- Signature-Key schemes other than `jwt` (`hwk`, `jwks_uri`, `jwks`, `self-jwt`,
  `x509`, `cached`), and the `cache` parameter.
- Revocation of agent tokens (`revoked_jwt`) and a signature replay cache; the
  `created` window is the only replay defense. Replaying an identical signed
  request within the window yields an identical decision.
- Sub-agent rules (`parent_agent`) beyond mapping each sub-agent identifier
  explicitly, and `agent-claims` requirements.
- Algorithms other than `Ed25519` and `ES256`, including RSA and post-quantum
  keys.
- A `keyid` signature parameter is ignored; the key always comes from
  `Signature-Key`.
- Express and FastAPI provider middleware do not check `cnf.jkt` yet. Use
  `expected_agent_jkt` in `verify_provider_receipt` or the CLI.
- The approval and JIT grant records do not store the AAuth fields; only the
  receipt, the response and the decision audit event do.
- Local (Python) gateway: only the hosted Cloudflare gateway verifies requests.
