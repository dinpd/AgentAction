"""AAuth key-bound receipts: thumbprints, provider verification, CLI flags, manifest schema, vectors."""

from __future__ import annotations

import copy
import json
import subprocess
import sys
from pathlib import Path

import pytest
import yaml
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from jsonschema import Draft202012Validator
from jwt.algorithms import RSAAlgorithm

from agentid.cli import main
from agentid.manifest import validate_manifest
from agentid.provider import (
    jwk_thumbprint,
    provider_receipt_failure_codes,
    sign_provider_receipt,
    sign_provider_receipt_jws,
    verify_provider_receipt,
)
from agentid.schema import load_schema

ROOT = Path(__file__).resolve().parent.parent
VECTORS = json.loads((ROOT / "fixtures" / "aauth-key-bound-receipt-v1" / "vectors.json").read_text(encoding="utf-8"))


def receipt() -> dict:
    return {
        "decision_id": "dec-aauth-1",
        "tenant_id": "tenant-a",
        "agent_id": "enterprise-support-agent",
        "tool": "provider.crm.update_customer",
        "action": "write",
        "resource": "provider/customer/cus_123",
        "issued_at": "2020-01-01T00:00:00Z",
        "expires_at": "2099-05-28T12:05:00Z",
    }


@pytest.fixture(scope="module")
def signing():
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("ascii")
    jwk = json.loads(RSAAlgorithm.to_jwk(private_key.public_key()))
    jwk.update({"kid": "gateway-1", "alg": "RS256", "use": "sig"})
    return pem, {"keys": [jwk]}


def signed_receipt(signing, jkt: str | None, body: dict | None = None) -> dict:
    pem, _ = signing
    return sign_provider_receipt_jws(
        body or receipt(),
        pem,
        issuer="https://gateway.example",
        audience="provider",
        key_id="gateway-1",
        agent_jkt=jkt,
    )


def verify(signing, value, **options):
    return verify_provider_receipt(
        value,
        jwks=signing[1],
        expected_issuer="https://gateway.example",
        expected_audience="provider",
        **options,
    )


def test_thumbprint_matches_rfc_8037_example():
    jwk = {"crv": "Ed25519", "kty": "OKP", "x": "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo"}

    assert jwk_thumbprint(jwk) == "kPrK_qmxVWaYVA9wwBF6Iuo3vVzz7TxHCTwXBygrS4k"
    # Optional and private members never change the thumbprint.
    assert jwk_thumbprint({**jwk, "alg": "Ed25519", "kid": "k", "d": "ignored"}) == jwk_thumbprint(jwk)


def test_thumbprint_of_ec_key_hashes_required_members_in_order():
    jwk = VECTORS["agents"]["es256"]["public_jwk"]
    import base64
    import hashlib

    canonical = json.dumps({"crv": jwk["crv"], "kty": "EC", "x": jwk["x"], "y": jwk["y"]}, separators=(",", ":"))
    expected = base64.urlsafe_b64encode(hashlib.sha256(canonical.encode()).digest()).rstrip(b"=").decode()

    assert jwk_thumbprint(jwk) == expected == VECTORS["agents"]["es256"]["jkt"]


@pytest.mark.parametrize("name", ["ed25519", "es256"])
def test_thumbprints_match_fixture_vectors(name):
    agent = VECTORS["agents"][name]

    assert jwk_thumbprint(agent["public_jwk"]) == agent["jkt"]


@pytest.mark.parametrize(
    "jwk",
    [{"kty": "RSA", "n": "abc", "e": "AQAB"}, {"kty": "OKP", "crv": "Ed25519"}, {"kty": "EC", "crv": "P-256", "x": "a"}, {}],
)
def test_thumbprint_rejects_unsupported_or_incomplete_keys(jwk):
    with pytest.raises(ValueError):
        jwk_thumbprint(jwk)


def test_vectors_are_reproducible_from_the_committed_generator():
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "generate_aauth_fixtures.py"), "--check"],
        capture_output=True,
        text=True,
    )

    assert result.returncode == 0, result.stderr


def test_verifier_accepts_receipt_bound_to_expected_key(signing):
    jkt = VECTORS["agents"]["ed25519"]["jkt"]

    result = verify(signing, signed_receipt(signing, jkt), expected_agent_jkt=jkt)

    assert result.ok
    assert result.findings == []
    assert result.claims["cnf"] == {"jkt": jkt}


def test_verifier_rejects_receipt_bound_to_a_different_key(signing):
    result = verify(
        signing,
        signed_receipt(signing, VECTORS["agents"]["ed25519"]["jkt"]),
        expected_agent_jkt=VECTORS["agents"]["es256"]["jkt"],
    )

    assert not result.ok
    assert result.codes == ["agent_key_mismatch"]


def test_verifier_rejects_receipt_without_binding(signing):
    result = verify(signing, signed_receipt(signing, None), expected_agent_jkt=VECTORS["agents"]["ed25519"]["jkt"])

    assert not result.ok
    assert result.codes == ["missing_agent_key_binding"]


def test_verifier_rejects_non_jws_receipts_when_a_key_is_expected():
    result = verify_provider_receipt(
        sign_provider_receipt(receipt(), "secret"),
        secret="secret",
        expected_agent_jkt=VECTORS["agents"]["ed25519"]["jkt"],
    )

    assert result.codes == ["missing_agent_key_binding"]


def test_verifier_rejects_conflicting_declared_key(signing):
    jkt = VECTORS["agents"]["ed25519"]["jkt"]
    body = {**receipt(), "agent_jkt": VECTORS["agents"]["es256"]["jkt"]}

    result = verify(signing, signed_receipt(signing, jkt, body), expected_agent_jkt=jkt)

    assert result.codes == ["agent_key_mismatch"]


def test_verifier_without_expected_key_is_unchanged(signing):
    bound = verify(signing, signed_receipt(signing, VECTORS["agents"]["ed25519"]["jkt"]))
    unbound = verify(signing, signed_receipt(signing, None))

    assert bound.ok and unbound.ok
    assert bound.receipt == unbound.receipt == receipt()


@pytest.mark.parametrize("case", VECTORS["receipt_cases"], ids=lambda case: case["name"])
def test_receipt_vectors(signing, case):
    agent_jkt = VECTORS["agents"][case["agent"]]["jkt"] if case["agent"] else None
    expected = VECTORS["agents"][case["expected_jkt_of"]]["jkt"]

    result = verify(signing, signed_receipt(signing, agent_jkt), expected_agent_jkt=expected)

    assert result.ok is case["expect_ok"]
    assert result.codes == case.get("expect_codes", [])


def test_failure_codes_for_key_binding_findings():
    assert provider_receipt_failure_codes(
        ["receipt agent key binding is missing", "receipt agent key does not match the expected key"]
    ) == ["missing_agent_key_binding", "agent_key_mismatch"]


def write_receipt(tmp_path, signing, jkt):
    path = tmp_path / "receipt.json"
    path.write_text(json.dumps(signed_receipt(signing, jkt)), encoding="utf-8")
    jwks = tmp_path / "jwks.json"
    jwks.write_text(json.dumps(signing[1]), encoding="utf-8")
    return path, jwks


def cli(path, jwks, *extra, capsys):
    code = main(
        ["provider", "verify-receipt", str(path), "--jwks", str(jwks), "--issuer", "https://gateway.example",
         "--audience", "provider", "--json", *extra]
    )
    return code, json.loads(capsys.readouterr().out)


def test_cli_checks_expected_agent_jkt(tmp_path, signing, capsys):
    agent = VECTORS["agents"]["es256"]
    path, jwks = write_receipt(tmp_path, signing, agent["jkt"])

    code, payload = cli(path, jwks, "--expected-agent-jkt", agent["jkt"], capsys=capsys)
    assert (code, payload["ok"]) == (0, True)

    code, payload = cli(path, jwks, "--expected-agent-jkt", VECTORS["agents"]["ed25519"]["jkt"], capsys=capsys)
    assert (code, payload["codes"]) == (1, ["agent_key_mismatch"])

    code, payload = cli(path, jwks, capsys=capsys)
    assert (code, payload["ok"]) == (0, True)


def test_cli_computes_thumbprint_from_agent_jwk(tmp_path, signing, capsys):
    agent = VECTORS["agents"]["ed25519"]
    path, jwks = write_receipt(tmp_path, signing, agent["jkt"])
    agent_jwk = tmp_path / "agent.jwk.json"
    agent_jwk.write_text(json.dumps(agent["public_jwk"]), encoding="utf-8")
    other_jwk = tmp_path / "other.jwk.json"
    other_jwk.write_text(json.dumps(VECTORS["agents"]["es256"]["public_jwk"]), encoding="utf-8")

    code, payload = cli(path, jwks, "--agent-jwk", str(agent_jwk), capsys=capsys)
    assert (code, payload["ok"]) == (0, True)

    code, payload = cli(path, jwks, "--agent-jwk", str(other_jwk), capsys=capsys)
    assert (code, payload["codes"]) == (1, ["agent_key_mismatch"])

    unbound, _ = write_receipt(tmp_path, signing, None)
    code, payload = cli(unbound, jwks, "--agent-jwk", str(agent_jwk), capsys=capsys)
    assert (code, payload["codes"]) == (1, ["missing_agent_key_binding"])


def test_cli_rejects_unusable_or_conflicting_agent_key_options(tmp_path, signing, capsys):
    agent = VECTORS["agents"]["ed25519"]
    path, jwks = write_receipt(tmp_path, signing, agent["jkt"])
    agent_jwk = tmp_path / "agent.jwk.json"
    agent_jwk.write_text(json.dumps(agent["public_jwk"]), encoding="utf-8")
    rsa_jwk = tmp_path / "rsa.jwk.json"
    rsa_jwk.write_text(json.dumps(signing[1]["keys"][0]), encoding="utf-8")
    base = ["provider", "verify-receipt", str(path), "--jwks", str(jwks)]

    assert main([*base, "--agent-jwk", str(tmp_path / "missing.json")]) == 2
    assert main([*base, "--agent-jwk", str(rsa_jwk)]) == 2
    assert main([*base, "--agent-jwk", str(agent_jwk), "--expected-agent-jkt", "something-else"]) == 2
    capsys.readouterr()


def manifest_with(aauth: dict) -> dict:
    manifest = yaml.safe_load((ROOT / "examples" / "customer-support-refund-agent.yaml").read_text(encoding="utf-8"))
    manifest = json.loads(json.dumps(manifest, default=str))
    manifest["aauth"] = aauth
    return manifest


VALID_AAUTH = VECTORS["aauth_config"]


def test_schema_accepts_valid_aauth_blocks():
    validator = Draft202012Validator(load_schema())

    for block in [VALID_AAUTH, {"mode": "off"}, {}, {**VALID_AAUTH, "allowed_algs": ["ES256"], "signature_window_seconds": 300}]:
        validator.validate(manifest_with(block))
        result = validate_manifest(manifest_with(block))
        assert not [error for error in result.errors if "aauth" in error], result.errors


@pytest.mark.parametrize(
    "change",
    [
        {"mode": "always"},
        {"unknown": True},
        {"trusted_agent_providers": ["http://agents.example"]},
        {"trusted_agent_providers": ["https://agents.example/path"]},
        {"trusted_agent_providers": ["https://Agents.example"]},
        {"trusted_agent_providers": ["https://agents.example:8443"]},
        {"trusted_agent_providers": ["https://agents.example/"]},
        {"agent_mapping": {"not-an-aauth-id": "agent"}},
        {"agent_mapping": {"aauth:bot@agents.example": ""}},
        {"allowed_algs": ["EdDSA"]},
        {"allowed_algs": ["RS256"]},
        {"signature_window_seconds": 0},
        {"signature_window_seconds": 301},
        {"signature_window_seconds": "60"},
    ],
)
def test_schema_and_validator_reject_invalid_aauth_blocks(change):
    block = {**copy.deepcopy(VALID_AAUTH), **change}

    schema_errors = list(Draft202012Validator(load_schema()).iter_errors(manifest_with(block)))
    result = validate_manifest(manifest_with(block))

    assert schema_errors
    assert any("aauth" in error for error in result.errors), result.errors


def test_validator_requires_providers_and_mapping_when_enabled():
    result = validate_manifest(manifest_with({"mode": "required"}))

    assert "aauth.trusted_agent_providers is required when aauth.mode is optional or required." in result.errors
    assert "aauth.agent_mapping is required when aauth.mode is optional or required." in result.errors
    assert validate_manifest(manifest_with({"mode": "off"})).errors == validate_manifest(
        yaml.safe_load((ROOT / "examples" / "customer-support-refund-agent.yaml").read_text(encoding="utf-8"))
    ).errors
