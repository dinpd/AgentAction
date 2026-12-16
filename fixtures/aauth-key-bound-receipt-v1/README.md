# AAuth Key-Bound Receipt Vectors v1

`vectors.json` is the executable reference corpus for the preview AAuth key
binding described in [docs/aauth-key-bound-receipts.md](../../docs/aauth-key-bound-receipts.md).
It tracks AAuth Protocol 1.0 draft 00 and OpenID Signature Keys 1.0 draft 00.

**Every key in this directory is test-only.** Keys are derived from public labels
by `scripts/generate_aauth_fixtures.py`, so they offer no security. Never reuse
them, and never commit real or production key material here.

Regenerate or check the file with:

```bash
python scripts/generate_aauth_fixtures.py          # rewrite
python scripts/generate_aauth_fixtures.py --check  # fail if stale
```

Output is deterministic (Ed25519 and RFC 6979 ECDSA, fixed clock `now`), so the
check runs in the Python tests.

## Contents

- `aauth_config`: the manifest `aauth` block the gateway tests use.
- `agent_provider`: metadata (`/.well-known/aauth-agent.json`), JWKS (including
  one unusable member that must not break key selection) and the test signing keys.
- `agents`: an Ed25519 agent and an ES256 agent with their JWKs, agent tokens
  and expected RFC 7638 thumbprints (`jkt`).
- `request_cases`: complete signed requests (method, URL, headers, body) to
  `POST /authorize`, evaluated at `now`. Two are valid; the rest are negative:
  `tampered_body`, `stale_created`, `missing_signature_key_component`,
  `untrusted_provider`, `eddsa_alg_jwk`, `kty_crv_mismatch`, `unknown_kid` and
  `wrong_label`, each with the expected status and `Signature-Error` code.
- `receipt_cases`: provider-side checks for `expected_agent_jkt`: a matching key,
  a receipt verified against another agent's key (`agent_key_mismatch`) and a
  receipt with no binding (`missing_agent_key_binding`).

Used by `cloudflare/tests/worker.test.ts` (gateway) and
`tests/test_aauth_key_binding.py` (Python verifier, CLI, thumbprints).
