# Agentic Identity Standards Crosswalk

**Status:** Experimental research and interoperability guidance

**Last reviewed:** 2026-12-15

**Scope:** Agent identity, delegation, runtime authorization, action-bound
evidence, provider enforcement, and execution closure

This document maps the current AgentAction authorization-evidence fields to
established standards, adopted working-group drafts, and exploratory proposals.
It is not a specification and does not claim that the AgentAction field names are
standardized.

## Maturity Labels

- **Established:** published RFC, W3C Recommendation, stable standard, or final
  OpenID specification.
- **Adopted draft:** an official working-group draft that remains work in
  progress.
- **Exploratory:** an individual Internet-Draft, W3C Community Group proposal,
  or young open protocol without formal adoption.
- **Gap / profile work:** no single source defines the required semantics;
  interoperable profiling or additional evidence is still needed.

## Layer Map

| Trust layer | Primary sources | Maturity | AgentAction use |
|---|---|---|---|
| Responsible principal | OpenID Connect; OAuth 2.x | Established | Establish the human, organization, or system represented by the action |
| Fine-grained and delegated authority | OAuth Token Exchange (RFC 8693); Rich Authorization Requests (RFC 9396) | Established | Carry actor/delegation context, audience/resource, and structured authorization details |
| Cross-domain and transaction context | OAuth Identity and Authorization Chaining; Transaction Tokens | Adopted drafts | Preserve downscoped identity and authorization through call chains |
| Runtime identity | SPIFFE; IETF WIMSE architecture, identifiers, credentials, and proof tokens | SPIFFE established; WIMSE adopted drafts | Identify and authenticate the executing workload rather than only the registered application |
| Policy decision | OpenID AuthZEN Authorization API 1.0 | Established final specification | Interoperate between a policy enforcement point and policy decision point |
| Approval and MCP mapping | AuthZEN AARP and COAZ | Adopted drafts | Represent prerequisites such as approval and map MCP calls into subject/action/resource/context |
| MCP connection and method authorization | MCP 2026-07-28 and MCP Authorization | Protocol specification | OAuth discovery, token acquisition, resource indicators, audience binding, stateless method routing, and extension-aware tasks |
| Agent-to-agent interaction | A2A 1.0 | Stable protocol specification | Exchange agent cards, messages, artifacts, and task state while keeping action authority independently enforceable |
| Agent identity and proof of possession | OpenID Foundation AAuth Protocol 1.0 (draft 00): signed requests, agent and auth tokens bound by `cnf.jwk` | Adopted draft | Identify the agent and bind each request to its key; AAuth does not bind action-level evidence |
| Delegation and runtime authorization | AAuth missions, Person Server permission endpoint, call chaining via `upstream_token` | Adopted draft | Mission approval and per-hop evaluation at the Person Server; AAuth does not enforce approved tools |
| Request integrity | HTTP Message Signatures (RFC 9421) | Established | Bind method, target, selected headers, and content digest |
| Signed authorization evidence | WIMSE Authorization Evidence; Authorization Receipts for High-Risk Agent Actions | Exploratory individual drafts | Adjacent proposals for exact-action authorization evidence, approval, consumption, and durable verification |
| Evidence transparency | COSE Receipts (RFC 9942); SCITT Architecture (RFC 9943) | Established proposed standards | Optionally register signed evidence in an append-only transparency service without changing the underlying action semantics |
| Dynamic risk and revocation | OpenID Shared Signals Framework, CAEP, and RISC | Established final specifications | Feed current posture or revocation into decisions and lifecycle handling |
| Portable declarations | W3C Verifiable Credentials 2.0; W3C agent Community Groups | VC established; agent groups exploratory | Carry relatively durable claims about an agent, operator, capability, or assurance |
| Execution provenance | W3C PROV-O | Established Recommendation | Exchange generic execution lineage; additional cryptographic and replay semantics remain necessary |

Primary-source links are collected under [References](#references).

## Authorization Evidence Field Crosswalk

The MCP vector in
[`../fixtures/mcp-authorization-interoperability-v1/`](../fixtures/mcp-authorization-interoperability-v1/)
uses these fields as a concrete comparison point.

| AgentAction field | Closest source concept | Mapping assessment | Remaining interoperability question |
|---|---|---|---|
| `profile`, `schema_version` | OAuth/JOSE `typ`; media/profile identifiers; AuthZEN versioning | Profile work | Registry, discovery, and mandatory verifier behavior are not yet agreed |
| `issuer` | JWT `iss`; authorization server; Permit issuer | Direct concept | Providers still need issuer discovery, trust policy, and rotation rules |
| `decision_id` | JWT `jti`; WIMSE audit correlation; Permit/receipt identifier | Compatible extension | Decide whether identity, decision, and evidence identifiers are separate values |
| `outcome` | AuthZEN decision; AgentAction `ALLOW` / `REFER` / `DENY` | Profile work | AuthZEN core decision semantics and prerequisite states need a closed crosswalk |
| `tenant_id` | SSF subject identifiers; deployment/organization context | Extension | Cross-domain tenant naming and privacy rules are deployment-specific |
| `principal_id`, `user_id` | OIDC/OAuth `sub`; WIMSE delegated subject | Direct concept with privacy profile | Pairwise or pseudonymous identifiers may be required across providers |
| `agent_id` | OAuth `client_id`; WIMSE Agent Identifier | Ambiguous without profile | A registered agent application and an executing workload must not share one overloaded identifier |
| `agent_app_id` | A2A Agent Card identity; W3C agent metadata/declaration proposals | Exploratory mapping | No broadly adopted application-identity schema exists |
| `runtime_id` | SPIFFE ID; WIMSE Workload Identifier | Direct concept | Define how credential or attestation evidence is referenced and refreshed |
| `delegation_id` | RFC 8693 `act`; OAuth identity chaining; AAuth `upstream_token` (AAuth removed `act` and keeps the chain at the Person Server, Appendix C.1.11) | Compatible extension | An actor chain identifies hops but does not prove authority attenuation; under AAuth the resource sees no chain |
| `delegation_attenuation` | Delegation-chain and authorization-lineage proposals | Gap / profile work | Verifiers need explicit comparison rules and failure semantics |
| `task_id`, `job_id`, `case_id` | AuthZEN context; Transaction Token transaction context | Extension | Common names and disclosure rules vary by domain |
| `audience` | JWT `aud`; OAuth Resource Indicators; MCP protected-resource URI | Direct concept | Canonical provider/resource URI comparison must be exact |
| `tool`, `action`, `resource` | AuthZEN subject/action/resource/context; RAR `authorization_details`; COAZ MCP mapping; AAuth R3 operations | Strong composition point | Tool schemas need stable identifiers and parameter-sensitive resource mapping; AAuth rejects RAR as combinatorially explosive (Appendix C.3.5) in favor of R3 |
| `action_digest` | HTTP Message Signatures content digest; WIMSE Permit `binding_request_hash`; high-risk receipt `action_hash` | Strong overlap | Canonical MCP/HTTP action bytes and digest coverage require a shared profile |
| `canonicalization` | JCS-style canonical JSON or signed-message component rules | Gap / profile work | Algorithm/version agility and ambiguous numeric/Unicode inputs need test vectors |
| `policy_id`, `policy_hash` | AuthZEN context/decision metadata; high-risk receipt policy commitment | Compatible extension | Decide what is public, immutable, and safe to disclose to a provider |
| `approval_id`, `approval_evidence_ref` | AuthZEN AARP prerequisite/approval; high-risk action signoff | Strong overlap | Evidence retrieval, approver privacy, key custody, and stale approval behavior remain open |
| `jit_grant_id` | OAuth grant/token identifiers; AARP satisfied prerequisite | Extension | A grant reference alone must not be treated as proof without verification |
| `risk_state_ref` | Shared Signals / CAEP event and posture context | Compatible extension | Define freshness and behavior when state changes before execution |
| `idempotency_key` | Application idempotency; authorization-evidence consumption | Profile work | Replay prevention requires provider-side atomic state, not only a signed value |
| `issued_at`, `expires_at` | JWT `iat` / `exp`; OAuth token lifetime | Direct concept | Maximum lifetime and clock-skew rules should be profile-specific |
| signed envelope | JWS/JWKS; COSE/SCITT; HTTP Message Signatures | Multiple established building blocks | An interoperability profile should choose at least one mandatory envelope |

## AAuth Crosswalk

AAuth Protocol 1.0 draft 00 (December 6, 2026) is published by the
[OpenID Foundation AAuth Working Group](https://openid.net/wg/aauth/). It
replaced the IETF individual draft `draft-hardt-oauth-aauth-protocol`. Every
agent request is signed with HTTP Message Signatures and a `Signature-Key`
header, so no credential is a bearer credential. The charter also lists
Supervision, HTTP Signature Keys, Events, Rich Resource Requests (R3), and
Budgets as separate specifications, with the Protocol Implementers Draft
targeted for Q2 2027. Everything below maps against draft text that may change.

| AAuth concept | Closest AgentAction field or behavior | Mapping assessment | Remaining interoperability question |
|---|---|---|---|
| `mission_s256` (SHA-256 of the approved mission JSON) | `intent_digest`; `job_id` | Compatible extension | A mission digest identifies approved scope, not one exact action; `approved_tools` is not enforced by the protocol (Appendix C.1.10) |
| Person Server `permission_endpoint`, including deferred `202` responses | `/authorize` and approval requests | Strong overlap | AAuth covers actions no resource governs; the mapping of deferred polling to `REFER` and approval state is not defined |
| Person Server `audit_endpoint` (signed record sent by the agent; requires a mission) | Audit events and provider-verified execution closure | Partial overlap | An agent-reported record is not provider-verified; closure is written by the provider that executed the action |
| Agent token `cnf.jwk` key binding | Hosted gateway `aauth` mode: verifies the agent token and request signature; receipts carry `cnf.jkt`, `agent_jkt`, `aauth_subject` and `aauth_agent_provider` ([AAuth key-bound receipts](aauth-key-bound-receipts.md)) | Preview | Agent tokens only: auth tokens, person tokens and Person Server mission checks are not supported, and provider middleware does not check `cnf.jkt` yet |
| Supervision (chartered specification) | Policy evaluation and approval | Profile work | Draft text not yet reviewed against `policy_id`, `approval_id`, and `outcome` |
| Budgets (chartered specification) | `amount` and budget state in policy evaluation | Profile work | Draft text not yet available |
| R3 (chartered specification) | `tool`, `action`, `resource` | Profile work | Vocabulary-based operations replace `scope`; parameter-sensitive matching is not defined |
| Call chaining via `upstream_token`, evaluated at each hop by the Person Server | `delegation_id`; `delegation_attenuation` | Divergent model | The resource sees no chain, so a provider cannot verify attenuation from AAuth tokens alone |

The AAuth charter leaves out of scope how a Person Server or supervisor decides
to approve, and payment protocols. The protocol draft defines no receipts or
provider-verified action evidence. AgentAction adds provider-verified,
exact-action receipts and enforcement of approval decisions at the provider.
AAuth supplies the agent identity and token layer that those receipts can be
bound to; the hosted gateway does this in preview for agent tokens, tracking the
draft.

## Execution Closure Crosswalk

Authorization evidence proves what was allowed before dispatch. It does not
prove what the provider executed. AgentAction therefore keeps execution closure
as a separate, linked artifact.

| Closure field | Closest source concept | Mapping assessment |
|---|---|---|
| `closure_id` | WIMSE Permit Closure Record; provenance entity identifier | Compatible extension |
| `decision_id` | Authorization/audit correlation identifier | Strong composition point |
| `authorization_evidence_digest` | SCITT statement/receipt digest; provenance entity link | Profile work |
| `action_digest` | Dispatched-request digest; HTTP content/signature coverage | Strong overlap |
| `provider_id` | Workload/provider identity; PROV agent | Compatible extension |
| `status` | Execution receipt or closure lifecycle state | Profile work; common handling of partial execution is unresolved |
| `executed_at` | Audit/provenance generation time | Direct concept |
| `idempotency_key` | Provider idempotency and consumption state | Deployment mechanism with interoperable evidence value |
| `result_digest` | Closure/output digest; PROV generated entity | Compatible extension |

## Required Trust-Boundary Tests

An interoperable verifier should fail closed for at least:

1. a changed tool argument after authorization;
2. an evidence audience that differs from the executing provider;
3. reuse of already consumed single-use evidence;
4. missing or unverifiable parent delegation evidence;
5. expired approval, policy, runtime, or risk context;
6. unsupported profile, canonicalization, digest, or signature algorithm; and
7. execution closure whose decision or action digest does not match the
   authorization evidence.

The included v1 vector automates the first three negative cases and a valid
linked closure. Later vectors should add delegation attenuation, revocation,
partial execution, retry, and cross-format JWS/COSE cases.

## AgentAction Contribution Boundary

AgentAction should contribute interoperability code, mappings, negative fixtures,
and provider-verifier behavior before proposing a new receipt vocabulary. In
particular, the AgentAction evidence model should be compared with both active
individual IETF drafts that already address authorization evidence and
high-risk action receipts.

The project's positioning and testable success criteria are defined in
[Interoperability Positioning](interoperability-positioning.md). The
[MCP Authorization Conformance Suite v2](../fixtures/mcp-authorization-conformance-v2/)
turns this boundary into executable positive, trust-failure, lifecycle, and
closure cases.

The desired implementation seam is:

```text
OIDC/OAuth principal and delegation
  + SPIFFE/WIMSE runtime identity
  + AuthZEN decision, AARP approval, and COAZ MCP mapping
  -> canonical action-bound evidence
  -> independent provider verification and local business policy
  -> single-use execution closure and lifecycle signals
```

## References

- [OAuth 2.0 Token Exchange, RFC 8693](https://datatracker.ietf.org/doc/html/rfc8693)
- [OAuth 2.0 Rich Authorization Requests, RFC 9396](https://datatracker.ietf.org/doc/html/rfc9396)
- [HTTP Message Signatures, RFC 9421](https://datatracker.ietf.org/doc/html/rfc9421)
- [OAuth Identity and Authorization Chaining](https://datatracker.ietf.org/doc/draft-ietf-oauth-identity-chaining/)
- [OAuth Transaction Tokens](https://datatracker.ietf.org/doc/draft-ietf-oauth-transaction-tokens/)
- [IETF WIMSE documents](https://datatracker.ietf.org/wg/wimse/documents/)
- [AI Agent Authentication and Authorization](https://datatracker.ietf.org/doc/draft-klrc-aiagent-auth/)
- [Signed Authorization-Evidence Records for WIMSE-Authorized AI Agent Actions](https://datatracker.ietf.org/doc/draft-munoz-wimse-authorization-evidence/)
- [Authorization Receipts for High-Risk Agent Actions](https://datatracker.ietf.org/doc/draft-schrock-ep-authorization-receipts/)
- [OpenID AuthZEN Authorization API 1.0](https://openid.net/specs/authorization-api-1_0.html)
- [OpenID Foundation AAuth Working Group](https://openid.net/wg/aauth/) and [AAuth Protocol 1.0 draft 00](https://openid.github.io/aauth-protocol/main.html)
- [AuthZEN AARP and COAZ working-group drafts](https://openid.net/openid-foundation-advances-authorization-for-the-agent-era-with-new-authzen-working-group-drafts/)
- [OpenID Shared Signals Framework 1.0](https://openid.net/specs/openid-sharedsignals-framework-1_0-final.html)
- [SPIFFE standard](https://spiffe.io/docs/latest/spiffe-specs/)
- [MCP 2026-07-28 release](https://blog.modelcontextprotocol.io/posts/2026-07-28/)
- [MCP Authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- [A2A 1.0 specification](https://a2a-protocol.org/latest/specification/)
- [COSE Receipts, RFC 9942](https://www.rfc-editor.org/info/rfc9942/)
- [SCITT Architecture, RFC 9943](https://www.rfc-editor.org/info/rfc9943/)
- [W3C Verifiable Credentials Data Model 2.0](https://www.w3.org/TR/vc-data-model-2.0/)
- [W3C PROV-O](https://www.w3.org/TR/prov-o/)
- [W3C AI Agent Protocol Community Group](https://www.w3.org/groups/cg/agentprotocol/)
- [W3C Agent Identity Registry Protocol Community Group](https://www.w3.org/community/agent-identity/)
- [W3C Agent Declaration and Assurance Community Group](https://www.w3.org/community/adacg/)
- [W3C Agent Trust Protocol Community Group](https://www.w3.org/community/atp/)
- [NIST AI Agent Standards Initiative](https://www.nist.gov/artificial-intelligence/ai-agent-standards-initiative)
- [ISO/IEC 42001:2023](https://www.iso.org/standard/42001)
