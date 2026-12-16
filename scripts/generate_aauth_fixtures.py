#!/usr/bin/env python3
"""Generate the deterministic AAuth key-bound receipt vectors.

Writes ``fixtures/aauth-key-bound-receipt-v1/vectors.json``. Every key is derived
from a public label, so the keys are TEST-ONLY and offer no security. Ed25519 and
deterministic ECDSA (RFC 6979) make the output reproducible byte for byte.

    python scripts/generate_aauth_fixtures.py          # rewrite the vectors
    python scripts/generate_aauth_fixtures.py --check  # fail if they are stale

Tracks the OpenID AAuth Protocol 1.0 draft 00 and OpenID Signature Keys 1.0
draft 00. The documented behavior is in docs/aauth-key-bound-receipts.md.
"""

from __future__ import annotations

import argparse
import base64
import copy
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, ed25519
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat, PublicFormat

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "fixtures" / "aauth-key-bound-receipt-v1" / "vectors.json"

NOW = 1_800_000_000  # 2027-01-15T08:00:00Z, the clock the vectors assume
PROVIDER = "https://agents.aauth-fixture.example"
PROVIDER_DOMAIN = "agents.aauth-fixture.example"
GATEWAY_URL = "https://gateway.example.com/authorize"
SUBJECT_ED25519 = f"aauth:refund-bot@{PROVIDER_DOMAIN}"
SUBJECT_ES256 = f"aauth:refund-bot-hw@{PROVIDER_DOMAIN}"
MANIFEST_AGENT = "customer-support-refund-agent"
MISSION_TEXT = "Triage support tickets for the refund queue."
P256_ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551


def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def seed(label: str) -> bytes:
    return hashlib.sha256(f"agentaction-aauth-fixture:{label}".encode()).digest()


class KeyPair:
    def __init__(self, alg: str, label: str, kid: str | None = None) -> None:
        self.alg = alg
        self.kid = kid
        if alg == "Ed25519":
            self.private = ed25519.Ed25519PrivateKey.from_private_bytes(seed(label))
            raw = self.private.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
            self.public_jwk: dict[str, Any] = {"kty": "OKP", "crv": "Ed25519", "x": b64u(raw), "alg": "Ed25519"}
        elif alg == "ES256":
            value = int.from_bytes(seed(label), "big") % (P256_ORDER - 1) + 1
            self.private = ec.derive_private_key(value, ec.SECP256R1())
            numbers = self.private.public_key().public_numbers()
            self.public_jwk = {
                "kty": "EC",
                "crv": "P-256",
                "x": b64u(numbers.x.to_bytes(32, "big")),
                "y": b64u(numbers.y.to_bytes(32, "big")),
                "alg": "ES256",
            }
        else:
            raise ValueError(alg)
        if kid:
            self.public_jwk = {**self.public_jwk, "kid": kid}

    def sign(self, data: bytes) -> bytes:
        if self.alg == "Ed25519":
            return self.private.sign(data)
        der = self.private.sign(data, ec.ECDSA(hashes.SHA256(), deterministic_signing=True))
        r, s = decode_dss_signature(der)
        return r.to_bytes(32, "big") + s.to_bytes(32, "big")

    def private_jwk(self) -> dict[str, Any]:
        jwk = dict(self.public_jwk)
        if self.alg == "Ed25519":
            raw = self.private.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption())
            jwk["d"] = b64u(raw)
        else:
            jwk["d"] = b64u(self.private.private_numbers().private_value.to_bytes(32, "big"))
        return jwk


def thumbprint(jwk: dict[str, Any]) -> str:
    """RFC 7638 thumbprint with the required members in lexicographic order."""
    members = ["crv", "kty", "x"] if jwk["kty"] == "OKP" else ["crv", "kty", "x", "y"]
    canonical = json.dumps({name: jwk[name] for name in members}, separators=(",", ":"))
    return b64u(hashlib.sha256(canonical.encode()).digest())


def compact_json(value: Any) -> bytes:
    return json.dumps(value, separators=(",", ":"), sort_keys=True).encode()


def make_jwt(header: dict[str, Any], claims: dict[str, Any], signer: KeyPair) -> str:
    signing_input = f"{b64u(compact_json(header))}.{b64u(compact_json(claims))}"
    return f"{signing_input}.{b64u(signer.sign(signing_input.encode()))}"


def agent_token(
    signer: KeyPair,
    agent: KeyPair,
    subject: str,
    *,
    issuer: str = PROVIDER,
    kid: str | None = None,
    agent_jwk: dict[str, Any] | None = None,
    alg: str | None = None,
) -> str:
    header = {"alg": alg or signer.alg, "typ": "aa-agent+jwt", "kid": kid or signer.kid}
    claims = {
        "iss": issuer,
        "dwk": "aauth-agent.json",
        "sub": subject,
        "jti": f"jti-{hashlib.sha256(subject.encode()).hexdigest()[:12]}",
        "iat": NOW - 30,
        "exp": NOW + 3600,
        "cnf": {"jwk": agent_jwk if agent_jwk is not None else agent.public_jwk},
    }
    return make_jwt(header, claims, signer)


def sf_string(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def signed_request(
    agent: KeyPair,
    token: str,
    body: str,
    *,
    created: int = NOW,
    label: str = "sig",
    key_label: str | None = None,
    covered: tuple[str, ...] = ("@method", "@authority", "@path", "content-digest", "content-type", "signature-key"),
    url: str = GATEWAY_URL,
) -> dict[str, Any]:
    """Build a request signed per RFC 9421 with AAuth's Signature-Key jwt scheme."""
    from urllib.parse import urlsplit

    parts = urlsplit(url)
    digest = base64.b64encode(hashlib.sha256(body.encode()).digest()).decode()
    headers = {
        "content-type": "application/json",
        "content-digest": f"sha-256=:{digest}:",
        "signature-key": f'{key_label or label}=jwt;jwt="{token}"',
    }
    values = {
        "@method": "POST",
        "@authority": parts.netloc,
        "@path": parts.path,
        "content-digest": headers["content-digest"],
        "content-type": headers["content-type"],
        "signature-key": headers["signature-key"],
    }
    params = f"({' '.join(sf_string(name) for name in covered)});created={created}"
    base = "\n".join([f"{sf_string(name)}: {values[name]}" for name in covered] + [f'"@signature-params": {params}'])
    headers["signature-input"] = f"{label}={params}"
    headers["signature"] = f"{label}=:{base64.b64encode(agent.sign(base.encode())).decode()}:"
    return {"method": "POST", "url": url, "headers": headers, "body": body}


def build() -> dict[str, Any]:
    ap_ed = KeyPair("Ed25519", "ap-ed25519", "ap-key-1")
    ap_es = KeyPair("ES256", "ap-es256", "ap-key-2")
    agent_ed = KeyPair("Ed25519", "agent-ed25519")
    agent_es = KeyPair("ES256", "agent-es256")
    mission = b64u(hashlib.sha256(MISSION_TEXT.encode()).digest())
    body = json.dumps(
        {"tool": "zendesk.search_tickets", "action": "read", "resource": "ticket/123", "mission_s256": mission},
        separators=(",", ":"),
    )

    ed_token = agent_token(ap_ed, agent_ed, SUBJECT_ED25519)
    es_token = agent_token(ap_es, agent_es, SUBJECT_ES256)
    valid_ed = signed_request(agent_ed, ed_token, body)
    valid_es = signed_request(agent_es, es_token, body)

    tampered = copy.deepcopy(valid_ed)
    tampered["body"] = body.replace("ticket/123", "ticket/999")

    cases: list[dict[str, Any]] = [
        {"name": "valid_ed25519", "agent": "ed25519", "request": valid_ed, "expect": {"status": 200}},
        {"name": "valid_es256", "agent": "es256", "request": valid_es, "expect": {"status": 200}},
        {"name": "tampered_body", "request": tampered, "expect": {"status": 401, "error": "invalid_signature"}},
        {
            "name": "stale_created",
            "request": signed_request(agent_ed, ed_token, body, created=NOW - 3600),
            "expect": {"status": 401, "error": "invalid_signature"},
        },
        {
            "name": "missing_signature_key_component",
            "request": signed_request(
                agent_ed, ed_token, body,
                covered=("@method", "@authority", "@path", "content-digest", "content-type"),
            ),
            "expect": {"status": 401, "error": "invalid_input"},
        },
        {
            "name": "untrusted_provider",
            "request": signed_request(
                agent_ed,
                agent_token(ap_ed, agent_ed, "aauth:refund-bot@rogue.example", issuer="https://rogue.example"),
                body,
            ),
            "expect": {"status": 401, "error": "invalid_key"},
        },
        {
            "name": "eddsa_alg_jwk",
            "request": signed_request(
                agent_ed, agent_token(ap_ed, agent_ed, SUBJECT_ED25519, agent_jwk={**agent_ed.public_jwk, "alg": "EdDSA"}), body
            ),
            "expect": {"status": 401, "error": "unsupported_algorithm"},
        },
        {
            "name": "kty_crv_mismatch",
            "request": signed_request(
                agent_ed,
                agent_token(ap_ed, agent_ed, SUBJECT_ED25519, agent_jwk={**agent_es.public_jwk, "alg": "Ed25519"}),
                body,
            ),
            "expect": {"status": 401, "error": "invalid_key"},
        },
        {
            "name": "unknown_kid",
            "request": signed_request(agent_ed, agent_token(ap_ed, agent_ed, SUBJECT_ED25519, kid="ap-key-unknown"), body),
            "expect": {"status": 401, "error": "unknown_key"},
        },
        {
            "name": "wrong_label",
            "request": signed_request(agent_ed, ed_token, body, label="sig2", key_label="sig"),
            "expect": {"status": 401, "error": "invalid_signature"},
        },
    ]

    return {
        "schema_version": "agentaction.aauth-key-bound-receipt-vectors.v1",
        "notice": (
            "TEST ONLY. Every key in this file is derived from a public label by "
            "scripts/generate_aauth_fixtures.py and offers no security. Do not reuse any of it."
        ),
        "tracks": ["OpenID AAuth Protocol 1.0 draft 00", "OpenID Signature Keys 1.0 draft 00"],
        "now": NOW,
        "gateway_url": GATEWAY_URL,
        "manifest_agent_id": MANIFEST_AGENT,
        "aauth_config": {
            "mode": "required",
            "trusted_agent_providers": [PROVIDER],
            "agent_mapping": {SUBJECT_ED25519: MANIFEST_AGENT, SUBJECT_ES256: MANIFEST_AGENT},
            "allowed_algs": ["Ed25519", "ES256"],
            "signature_window_seconds": 60,
        },
        "mission": {"text": MISSION_TEXT, "mission_s256": mission},
        "agent_provider": {
            "origin": PROVIDER,
            "metadata_url": f"{PROVIDER}/.well-known/aauth-agent.json",
            "metadata": {
                "issuer": PROVIDER,
                "jwks_uri": f"{PROVIDER}/.well-known/jwks.json",
                "name": "AAuth fixture agent provider",
            },
            "jwks": {
                "keys": [
                    ap_ed.public_jwk,
                    ap_es.public_jwk,
                    # An unusable member must not break selection of another kid (AAuth 11.4).
                    {"kty": "RSA", "kid": "legacy-rsa", "n": "sXchDaQebHnPiGvyDOAT4saGEUetSyo9MKLOoWFsueri23bOdgWp4Dy1Wl", "e": "AQAB"},
                ]
            },
            "signing_keys": {"ap-key-1": ap_ed.private_jwk(), "ap-key-2": ap_es.private_jwk()},
        },
        "agents": {
            "ed25519": {
                "subject": SUBJECT_ED25519,
                "private_jwk": agent_ed.private_jwk(),
                "public_jwk": agent_ed.public_jwk,
                "jkt": thumbprint(agent_ed.public_jwk),
                "agent_token": ed_token,
            },
            "es256": {
                "subject": SUBJECT_ES256,
                "private_jwk": agent_es.private_jwk(),
                "public_jwk": agent_es.public_jwk,
                "jkt": thumbprint(agent_es.public_jwk),
                "agent_token": es_token,
            },
        },
        "request_cases": cases,
        "receipt_cases": [
            {"name": "matching_jkt", "agent": "ed25519", "expected_jkt_of": "ed25519", "expect_ok": True},
            {
                "name": "wrong_expected_jkt",
                "agent": "ed25519",
                "expected_jkt_of": "es256",
                "expect_ok": False,
                "expect_codes": ["agent_key_mismatch"],
            },
            {
                "name": "receipt_without_binding",
                "agent": None,
                "expected_jkt_of": "ed25519",
                "expect_ok": False,
                "expect_codes": ["missing_agent_key_binding"],
            },
        ],
    }


def render() -> str:
    return json.dumps(build(), indent=2, sort_keys=False) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="Fail when the committed vectors are stale.")
    args = parser.parse_args(argv)
    rendered = render()
    if args.check:
        if not OUTPUT.exists() or OUTPUT.read_text(encoding="utf-8") != rendered:
            print(f"{OUTPUT.relative_to(ROOT)} is stale; run scripts/generate_aauth_fixtures.py", file=sys.stderr)
            return 1
        return 0
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(rendered, encoding="utf-8")
    print(f"Wrote {OUTPUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
