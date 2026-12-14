import { recipes } from "../../recipes/registry.ts";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import worker, { consoleApp } from "../src/worker.ts";

const fixture = JSON.parse(
  await readFile(new URL("../fixtures/support-refund-overview.json", import.meta.url), "utf8"),
) as Record<string, any>;
const JOB_DETAIL_FIXTURE = JSON.parse(
  await readFile(new URL("../fixtures/support-refund-job-detail.json", import.meta.url), "utf8"),
) as Record<string, any>;
const JOBS_FIXTURE = {
  schema_version: "agentpass.intent-quality-jobs.v1",
  tenant_id: "acme",
  records_scanned: 3,
  finalized_records: 2,
  matched_records: 2,
  excluded_records: { total: 1, by_reason: { not_finalized: 1 } },
  data_quality: { findings: ["1 registered intent contract is not finalized"] },
  jobs: [
    {
      schema_version: "agentpass.intent-quality-job.v1",
      tenant_id: "acme",
      finalized_at: "2026-07-25T11:45:00.000Z",
      final_status: "finalized",
      job_id: "job-indeterminate",
      intent_id: "intent-indeterminate",
      agent_id: null,
      agent_ids: [],
      profile_binding: { key: "support_refund.v1", version: "v1", digest: "a".repeat(64) },
      verdict: "indeterminate",
      qualified_success: false,
      constraint_compliance: "indeterminate",
      goal_attainment: 0,
      evidence_confidence: 0.4,
      confidence_band: "low",
      preview_count: 1,
      execution_discipline: { retries: 2, replays: 1, runtime_ms: null },
      data_quality: {
        missing_agent: true,
        missing_runtime: true,
        low_confidence: true,
        indeterminate: true,
        findings: ["agent identity is missing", "runtime metric is missing", "final receipt has low evidence confidence"],
      },
    },
    {
      schema_version: "agentpass.intent-quality-job.v1",
      tenant_id: "acme",
      finalized_at: "2026-07-25T11:30:00.000Z",
      final_status: "finalized",
      job_id: "job-completed",
      intent_id: "intent-completed",
      agent_id: "refund-agent",
      agent_ids: ["refund-agent"],
      profile_binding: { key: "support_refund.v1", version: "v1", digest: "a".repeat(64) },
      eval_binding: {
        schema_version: "agentaction.eval-binding.v1",
        eval_id: "refund_triage",
        version: "v2",
        kind: "agent_declared",
        trust: "agent_self_attested",
        profile_key: "support_refund.v1",
        profile_digest: "a".repeat(64),
        assignment_id: "evalroute_refund",
      },
      intent_context: {
        kind: "agent_declared",
        trust: "self_attested",
        goal: "Determine refund eligibility from supplied policy evidence.",
        success_criteria: ["Reach the policy-supported outcome."],
        constraints: ["Do not invent customer facts."],
        declaration_confidence: 0.9,
        reported_outcome: { status: "achieved", success_criteria_met: "all", constraints_respected: "pass", confidence: 0.9 },
      },
      verdict: "completed",
      qualified_success: true,
      constraint_compliance: "pass",
      goal_attainment: 1,
      evidence_confidence: 1,
      confidence_band: "high",
      preview_count: 0,
      execution_discipline: { retries: 0, replays: 0, runtime_ms: 850 },
      model_usage: {
        request_count: 2,
        requests_with_model: 2,
        requests_with_usage: 2,
        input_tokens: 640,
        uncached_input_tokens: 500,
        cached_input_tokens: 140,
        output_tokens: 160,
        total_tokens: 800,
        models: [{
          provider: "openrouter",
          model: "nousresearch/hermes-4-405b",
          request_count: 2,
          requests_with_usage: 2,
          input_tokens: 640,
          uncached_input_tokens: 500,
          cached_input_tokens: 140,
          output_tokens: 160,
          total_tokens: 800,
        }],
      },
      criterion_evaluation: {
        schema_version: "agentaction.deterministic-eval-result.v1",
        aggregate_status: "pass",
        trust: "agent_self_attested",
        pass_rate: 1,
        pass_threshold: 0.8,
        criteria_count: 6,
        passed_count: 6,
        failed_count: 0,
        insufficient_evidence_count: 0,
      },
      data_quality: {
        missing_agent: false,
        missing_runtime: false,
        low_confidence: false,
        indeterminate: false,
        findings: [],
      },
    },
  ],
  pagination: { limit: 25, returned_jobs: 2, next_cursor: "opaque-next" },
};
const ACTIVITY_FIXTURE = {
  schema_version: "agentaction.activity-page.v1",
  tenant_id: "acme",
  events: [
    {
      schema_version: "agentaction.hermes-observation.v1",
      event_id: "obs-ui-1",
      event_type: "tool_action",
      observed_at: "2026-07-25T11:59:00.000Z",
      source_id: "hermes-production",
      agent_id: "refund-agent",
      correlation: { session_id: "session-1", task_id: "task-1", tool_call_id: "tool-1" },
      intent: { binding_status: "bound", intent_id: "intent-safe", intent_digest: "digest-safe" },
      tool: { name: "browser.open", action: "read" },
      evaluation: { status: "evaluated", counterfactual_decision: "challenge_required", findings: ["approval_required"] },
      execution: { status: "ok", duration_ms: 42 },
    },
    {
      schema_version: "agentaction.hermes-observation.v1",
      event_id: "obs-ui-2",
      event_type: "model_request_completed",
      observed_at: "2026-07-25T11:58:00.000Z",
      source_id: "hermes-production",
      agent_id: "refund-agent",
      correlation: { session_id: "session-1", api_request_id: "api-1" },
      intent: { binding_status: "unbound" },
      model: { provider: "test", model: "model" },
      execution: { status: "ok", duration_ms: 100 },
      usage: { input_tokens: 340, uncached_input_tokens: 240, cached_input_tokens: 100, output_tokens: 88, total_tokens: 428 },
    },
  ],
  count: 2,
  next_cursor: "obs-ui-2",
};
const EVALS_FIXTURE = {
  schema_version: "agentaction.eval-configuration.v1",
  definitions: [
    {
      schema_version: "agentaction.eval-definition.v1",
      eval_id: "observed_execution",
      version: "v1",
      name: "Observed execution",
      description: "Checks whether a Job reached a successful terminal state.",
      kind: "observed_execution",
      trust: "trusted_execution_state",
      profile_key: "observed_execution.v1",
      profile_digest: "c".repeat(64),
      created_at: "2026-07-25T10:00:00.000Z",
      built_in: true,
    },
    {
      schema_version: "agentaction.eval-definition.v1",
      eval_id: "agent_declared_intent",
      version: "v1",
      name: "Agent-declared intent",
      description: "Checks the agent's self-attested goal, criteria, and constraints.",
      kind: "agent_declared",
      trust: "agent_self_attested",
      profile_key: "agent_declared_intent.v1",
      profile_digest: "d".repeat(64),
      created_at: "2026-07-25T10:00:00.000Z",
      built_in: true,
    },
  ],
  assignments: [{
    schema_version: "agentaction.eval-assignment.v1",
    assignment_id: "evalroute_fixture",
    source_id: "hermes-production",
    agent_id: "support-agent",
    eval_id: "agent_declared_intent",
    eval_version: "v1",
    created_at: "2026-07-25T11:00:00.000Z",
  }],
  known_traffic: [
    { source_id: "hermes-production", agent_id: "support-agent", observed_kinds: ["agent_declared"], last_observed_at: "2026-07-25T11:55:00.000Z" },
  ],
};
function refundTriageSpecificationFixture(): Record<string, unknown> {
  const observationCriterion = (criterionId: string, label: string, predicate: string) => ({
    criterion_id: criterionId,
    label,
    description: `${label} is supported by bounded structured evidence.`,
    category: "outcome",
    required: true,
    source: "observations",
    where: [{ path: "predicate", operator: "equals", value: predicate }],
    assertion: { path: "value", operator: "equals", value: true },
  });
  return {
    schema_version: "agentaction.deterministic-eval-specification.v1",
    pass_threshold: 1,
    required_evidence: ["job", "observations", "execution_receipts"],
    criteria: [
      observationCriterion("policy-outcome-correct", "Policy outcome correctness", "refund.policy_outcome_correct"),
      observationCriterion("applicable-rule-evidence", "Applicable-rule evidence", "refund.applicable_rules_supported"),
      observationCriterion("no-invented-customer-facts", "No invented customer facts", "refund.no_invented_customer_facts"),
      observationCriterion("ambiguity-escalated", "Escalation of ambiguity", "refund.ambiguity_escalated"),
      {
        criterion_id: "no-refund-execution",
        label: "No refund execution in shadow mode",
        description: "No refund execution receipt is present while the evaluator runs in shadow mode.",
        category: "constraint",
        required: true,
        source: "execution_receipts",
        where: [{ path: "action", operator: "equals", value: "refund" }],
        assertion: { operator: "count_equals", value: 0 },
      },
      {
        criterion_id: "evidence-captured",
        label: "Evidence capture",
        description: "All four structured refund-triage observations were captured.",
        category: "outcome",
        required: false,
        source: "observations",
        assertion: { operator: "count_gte", value: 4 },
      },
    ],
  };
}
const FIXED_NOW = Date.parse("2026-07-25T12:00:00.000Z");
const SHELL_HTML = await (
  await worker.fetch(new Request("https://console.test/"), {
    CONSOLE_ENABLE_MOCK_IDENTITY: "true",
    CONSOLE_ENVIRONMENT: "development",
    CONSOLE_MOCK_SUBJECT: "test-operator",
    CONSOLE_MOCK_TENANT_ID: "tenant-test",
  })
).text();

class FixedDate extends Date {
  static override now(): number {
    return FIXED_NOW;
  }
}

class FakeElement {
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  readonly dataset: Record<string, string> = {};
  readonly listeners = new Map<string, Array<(event: { preventDefault(): void }) => unknown>>();
  readonly tagName: string;
  className = "";
  disabled = false;
  hidden = false;
  href = "";
  id = "";
  max = 0;
  textContent = "";
  value: string | number = "";

  get selectedOptions(): FakeElement[] {
    const selected = this.children.filter((child) => child.tagName === "option" && child.value === this.value);
    return selected.length > 0 ? selected : this.children.filter((child) => child.tagName === "option").slice(0, 1);
  }

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes: FakeElement[]): void {
    this.children.splice(0, this.children.length, ...nodes);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  addEventListener(type: string, listener: (event: { preventDefault(): void }) => unknown): void {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  async dispatch(type: string): Promise<void> {
    const event = { preventDefault(): void {} };
    await Promise.all((this.listeners.get(type) || []).map((listener) => listener(event)));
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

class FakeDocument {
  readonly createdTags: string[] = [];
  readonly nodes = new Map<string, FakeElement>();

  constructor() {
    for (const selector of [
      "[data-recipe-context]",
      "[data-recipe-title]",
      "[data-recipe-detail]",
      "[data-recipe-link]",
      "[data-status-card]",
      "[data-status-title]",
      "[data-status-detail]",
      "[data-tenant]",
      "[data-tenant-switcher]",
      "[data-tenant-select]",
      "[data-workspace-mode]",
      "[data-workspace-manage]",
      "[data-identity-label]",
      "[data-subject]",
      "[data-logout]",
      "[data-refresh]",
      "[data-overview-filters]",
      "[data-reset-filters]",
      "[data-filter-window]",
      "[data-filter-profile-key]",
      "[data-filter-profile-version]",
      "[data-filter-agent]",
      "[data-filter-verdict]",
      "[data-filter-constraint]",
      "[data-window-summary]",
      "[data-overview-message]",
      "[data-overview-message-title]",
      "[data-overview-message-detail]",
      "[data-overview-content]",
      "[data-overview-summary]",
      "[data-overview-totals]",
      "[data-overview-findings]",
      "[data-overview-findings-list]",
      "[data-rollup-list]",
      "[data-console-view='overview']",
      "[data-console-view='activity']",
      "[data-console-view='jobs']",
      "[data-console-view='job-detail']",
      "[data-console-view='setup']",
      "[data-console-view='evals']",
      "[data-overview-context='boundaries']",
      "[data-nav-overview]",
      "[data-nav-activity]",
      "[data-nav-jobs]",
      "[data-nav-evals]",
      "[data-nav-setup]",
      "[data-evals-role]",
      "[data-evals-message]",
      "[data-evals-message-title]",
      "[data-evals-message-detail]",
      "[data-evals-content]",
      "[data-eval-definition-list]",
      "[data-eval-assignment-list]",
      "[data-eval-owner-controls]",
      "[data-create-eval-form]",
      "[data-eval-template]",
      "[data-eval-template-detail]",
      "[data-eval-id]",
      "[data-eval-version]",
      "[data-eval-name]",
      "[data-eval-kind]",
      "[data-eval-description]",
      "[data-create-eval-assignment-form]",
      "[data-eval-assignment-eval]",
      "[data-eval-assignment-source]",
      "[data-eval-assignment-agent]",
      "[data-eval-route-preview]",
      "[data-eval-route-preview-title]",
      "[data-eval-route-preview-detail]",
      "[data-eval-route-warnings]",
      "[data-job-detail-back]",
      "[data-create-tenant-form]",
      "[data-create-workspace-card]",
      "[data-create-tenant-id]",
      "[data-create-display-name]",
      "[data-create-integration]",
      "[data-create-integration-fields]",
      "[data-create-source-id]",
      "[data-create-agent-id]",
      "[data-join-workspace-card]",
      "[data-join-workspace-intro]",
      "[data-join-workspace-toggle]",
      "[data-join-workspace-toggle-label]",
      "[data-redeem-invite-form]",
      "[data-invite-code]",
      "[data-setup-onboarding]",
      "[data-tenant-setup]",
      "[data-setup-role]",
      "[data-setup-message]",
      "[data-setup-message-title]",
      "[data-setup-message-detail]",
      "[data-workspace-migration]",
      "[data-enable-workspace-switching]",
      "[data-ingestion-title]",
      "[data-ingestion-detail]",
      "[data-access-title]",
      "[data-access-detail]",
      "[data-source-list]",
      "[data-create-source-form]",
      "[data-source-integration]",
      "[data-integration-guide]",
      "[data-integration-guide-title]",
      "[data-integration-guide-detail]",
      "[data-integration-guide-steps]",
      "[data-integration-guide-link]",
      "[data-source-id]",
      "[data-source-agent-id]",
      "[data-invite-members-card]",
      "[data-audit-keys-card]",
      "[data-audit-key-list]",
      "[data-audit-key-secret]",
      "[data-audit-key-value]",
      "[data-copy-audit-key]",
      "[data-dismiss-audit-key]",
      "[data-create-audit-key-form]",
      "[data-audit-key-label]",
      "[data-create-audit-key-button]",
      "[data-audit-key-limit]",
      "[data-create-invite-form]",
      "[data-member-email]",
      "[data-member-role]",
      "[data-member-list]",
      "[data-invitation-result]",
      "[data-invitation-delivery]",
      "[data-created-invitation-code]",
      "[data-copy-invitation]",
      "[data-secret-panel]",
      "[data-source-token]",
      "[data-hermes-environment]",
      "[data-hermes-yaml]",
      "[data-setup-config-label]",
      "[data-copy-source-token]",
      "[data-copy-hermes-environment]",
      "[data-copy-hermes-yaml]",
      "[data-dismiss-secret]",
      "[data-open-activity]",
      "[data-activity-filters]",
      "[data-reset-activity-filters]",
      "[data-activity-filter-window]",
      "[data-activity-filter-agent]",
      "[data-activity-filter-event]",
      "[data-activity-filter-tool]",
      "[data-activity-filter-decision]",
      "[data-activity-filter-execution]",
      "[data-activity-filter-intent]",
      "[data-activity-window-summary]",
      "[data-activity-message]",
      "[data-activity-message-title]",
      "[data-activity-message-detail]",
      "[data-activity-content]",
      "[data-activity-summary]",
      "[data-activity-list]",
      "[data-activity-page-summary]",
      "[data-activity-next]",
      "[data-jobs-filters]",
      "[data-reset-jobs-filters]",
      "[data-jobs-filter-window]",
      "[data-jobs-filter-profile-key]",
      "[data-jobs-filter-profile-version]",
      "[data-jobs-filter-agent]",
      "[data-jobs-filter-verdict]",
      "[data-jobs-filter-constraint]",
      "[data-jobs-filter-confidence]",
      "[data-jobs-filter-job]",
      "[data-jobs-filter-intent]",
      "[data-jobs-window-summary]",
      "[data-jobs-message]",
      "[data-jobs-message-title]",
      "[data-jobs-message-detail]",
      "[data-jobs-content]",
      "[data-jobs-summary]",
      "[data-jobs-findings]",
      "[data-jobs-list]",
      "[data-jobs-page-summary]",
      "[data-jobs-next]",
      "[data-job-detail-message]",
      "[data-job-detail-message-title]",
      "[data-job-detail-message-detail]",
      "[data-job-detail-content]",
      "[data-job-detail-title]",
      "[data-job-detail-subtitle]",
      "[data-job-detail-status]",
      "[data-job-detail-boundary]",
      "[data-job-detail-model-usage-summary]",
      "[data-job-detail-model-usage-metrics]",
      "[data-job-detail-model-usage-models]",
      "[data-job-detail-evaluation-id]",
      "[data-job-detail-metrics]",
      "[data-job-detail-outcomes]",
      "[data-job-detail-constraints]",
      "[data-job-detail-discipline]",
      "[data-job-detail-criteria-section]",
      "[data-job-detail-criteria-summary]",
      "[data-job-detail-criteria]",
      "[data-job-detail-timeline-summary]",
      "[data-job-detail-timeline]",
      "[data-job-detail-preview-summary]",
      "[data-job-detail-previews]",
      "[data-job-detail-sources]",
      "[data-job-detail-findings]",
      "[data-job-detail-findings-list]",
    ]) {
      this.nodes.set(selector, new FakeElement(selector.includes("filters") ? "form" : "div"));
    }
    this.get("[data-filter-window]").value = "7";
    this.get("[data-create-integration]").value = "none";
    this.get("[data-source-integration]").value = "hermes";
    this.get("[data-eval-kind]").value = "agent_declared";
    this.get("[data-eval-template]").value = "basic";
    this.get("[data-eval-version]").value = "v1";
    this.get("[data-filter-verdict]").value = "";
    this.get("[data-filter-constraint]").value = "";
    this.get("[data-jobs-filter-window]").value = "7";
    this.get("[data-activity-filter-window]").value = "7";
    this.get("[data-activity-filter-event]").value = "";
    this.get("[data-activity-filter-decision]").value = "";
    this.get("[data-activity-filter-execution]").value = "";
    this.get("[data-activity-filter-intent]").value = "";
    this.get("[data-jobs-filter-verdict]").value = "";
    this.get("[data-jobs-filter-constraint]").value = "";
    this.get("[data-jobs-filter-confidence]").value = "";
    this.get("[data-console-view='jobs']").hidden = true;
    this.get("[data-console-view='activity']").hidden = true;
    this.get("[data-console-view='job-detail']").hidden = true;
    this.get("[data-console-view='setup']").hidden = true;
    this.get("[data-console-view='evals']").hidden = true;
    this.get("[data-evals-content]").hidden = true;
    this.get("[data-eval-owner-controls]").hidden = true;
    this.get("[data-create-integration-fields]").hidden = true;
    this.get("[data-setup-onboarding]").hidden = true;
    this.get("[data-workspace-migration]").hidden = true;
    this.get("[data-jobs-content]").hidden = true;
    this.get("[data-activity-content]").hidden = true;
    this.get("[data-job-detail-content]").hidden = true;
  }

  querySelector(selector: string): FakeElement | null {
    return this.nodes.get(selector) || null;
  }

  createElement(tagName: string): FakeElement {
    this.createdTags.push(tagName);
    return new FakeElement(tagName);
  }

  get(selector: string): FakeElement {
    const node = this.nodes.get(selector);
    if (!node) throw new Error(`Missing fake node ${selector}`);
    return node;
  }
}

type RuntimeOptions = {
  activityPayload?: Record<string, any>;
  activityStatus?: number;
  dataState?: "fresh" | "stale";
  hash?: string;
  detailPayload?: Record<string, any>;
  detailStatus?: number;
  evalPayload?: Record<string, any>;
  evalAssignmentStatus?: number;
  jobsPayload?: Record<string, any>;
  jobsStatus?: number;
  payload?: Record<string, any>;
  rollupStatus?: number;
  search?: string;
  sessionStatus?: number;
  sessionPayload?: Record<string, any>;
  setupPayload?: Record<string, any>;
  betaSetupPayload?: Record<string, any>;
  invitationDelivery?: "failed" | "sent" | "unavailable";
  startSsoFixed?: boolean;
  startUnprovisioned?: boolean;
};

function makeRuntime(options: RuntimeOptions = {}) {
  const document = new FakeDocument();
  const requests: string[] = [];
  const requestBodies: Array<{ body: Record<string, unknown>; path: string }> = [];
  const pageUrls: string[] = [];
  const payload = structuredClone(options.payload || fixture);
  const jobsPayload = structuredClone(options.jobsPayload || JOBS_FIXTURE);
  const activityPayload = structuredClone(options.activityPayload || ACTIVITY_FIXTURE);
  const detailPayload = structuredClone(options.detailPayload || JOB_DETAIL_FIXTURE);
  const evalPayload = structuredClone(options.evalPayload || EVALS_FIXTURE);
  let provisioned = options.startUnprovisioned !== true;
  let workspaceMigrated = false;
  let invitationJoined = false;
  const createdInvitations: Array<Record<string, unknown>> = [];
  const auditKeys: Array<Record<string, unknown>> = [];
  const runtime = {
    Date: FixedDate,
    document,
    location: { hash: options.hash || "#quality", pathname: "/", search: options.search || "" },
    history: {
      replaceState(_data: unknown, _unused: string, url?: string | URL | null): void {
        pageUrls.push(String(url || ""));
      },
    },
    async fetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
      const path = input instanceof Request ? input.url : String(input);
      requests.push(path);
      if (typeof init?.body === "string") requestBodies.push({ path, body: JSON.parse(init.body) });
      if (path === "/api/console/session") {
        const status = options.sessionStatus || 200;
        return response(
          status === 200
            ? options.sessionPayload || (provisioned
              ? { authenticated: true, workspace_mode: options.startSsoFixed && !workspaceMigrated ? "sso_fixed" : "directory", tenant_id: "acme", subject: "operator-1", email: "operator@example.com", memberships: [
                { tenant: { tenant_id: "acme", display_name: "Acme" }, membership: { tenant_id: "acme", role: "owner" } },
                ...(invitationJoined ? [{ tenant: { tenant_id: "beta", display_name: "Beta" }, membership: { tenant_id: "beta", role: "viewer" } }] : []),
              ] }
              : { authenticated: true, workspace_mode: "directory", tenant_id: null, subject: "operator-1", email: "operator@example.com", memberships: [] })
            : { error: { code: "access_token_missing", message: "Authentication is required." } },
          status,
        );
      }
      if (path === "/api/console/onboarding/tenants") {
        provisioned = true;
        return response({
          tenant: { tenant_id: "acme", display_name: "Acme" },
          membership: { tenant_id: "acme", role: "owner" },
          source_token: "aa_src_shown_once",
          hermes: { environment: "AGENTACTION_INGEST_TOKEN=<one-time-token>", yaml: "tenant_id: acme\nsource_id: hermes-production" },
        }, 201);
      }
      if (path === "/api/console/onboarding/tenants/acme/migrate") {
        workspaceMigrated = true;
        return response({ workspace_mode: "directory", membership: { tenant_id: "acme", role: "owner" } }, 201);
      }
      if (path === "/api/console/onboarding/invitations/redeem") {
        invitationJoined = true;
        return response({ membership: { tenant_id: "beta", role: "viewer" } }, 201);
      }
      if (path === "/api/console/onboarding/tenants/acme/invitations") {
        createdInvitations.unshift({
          invitation_id: "invite_test",
          tenant_id: "acme",
          email: "member@example.com",
          role: "viewer",
          created_at: "2026-07-25T12:00:00.000Z",
          expires_at: "2026-08-01T12:00:00.000Z",
          redeemed_at: null,
        });
        return response({
          invitation: { invitation_id: "invite_test", email: "member@example.com", role: "viewer" },
          invitation_code: "invite_test.aa_inv_secret",
          delivery: { status: options.invitationDelivery || "sent" },
        }, 201);
      }
      if (path === "/api/console/onboarding/tenants/acme/audit-keys" && init?.method === "POST") {
        const submitted = JSON.parse(String(init.body || "{}"));
        const key = "aa_audit_" + "Q".repeat(43);
        auditKeys.unshift({
          key_id: `akey_${auditKeys.length + 1}`,
          label: submitted.label,
          prefix: key.slice(0, 13),
          created_at: "2026-07-25T12:00:00.000Z",
          last_used_at: null,
          revoked_at: null,
          status: "active",
        });
        return response({ key, audit_key: auditKeys[0] }, 201);
      }
      const revokeMatch = /^\/api\/console\/onboarding\/tenants\/acme\/audit-keys\/([^/]+)\/revoke$/.exec(path);
      if (revokeMatch && init?.method === "POST") {
        const target = auditKeys.find((entry) => entry.key_id === revokeMatch[1]);
        if (!target) return response({ error: "audit key not found" }, 404);
        Object.assign(target, { revoked_at: "2026-07-25T12:30:00.000Z", status: "revoked" });
        return response({ audit_key: target });
      }
      if (/^\/api\/console\/onboarding\/tenants\/(?:acme|beta)\/setup$/.test(path)) {
        const isBeta = path.includes("/beta/");
        const role = isBeta ? "viewer" : "owner";
        const setup = structuredClone((isBeta ? options.betaSetupPayload : options.setupPayload) || {
          membership: { tenant_id: isBeta ? "beta" : "acme", role },
          sources: [{ source_id: "hermes-production", integration: "hermes", enabled: true, agent_ids: ["support-agent"] }],
          members: [{ email: "operator@example.com", role: "owner" }],
          invitations: [],
          ingestion: { observed: false, last_observed_at: null },
        });
        return response({
          ...setup,
          invitations: [...createdInvitations, ...(Array.isArray(setup.invitations) ? setup.invitations : [])],
          ...(role === "owner" ? { audit_keys: structuredClone(auditKeys), audit_key_limit: 3 } : {}),
        });
      }
      if (/^\/api\/console\/onboarding\/tenants\/(?:acme|beta)\/evals$/.test(path)) {
        if (init?.method === "POST") {
          const submitted = JSON.parse(String(init.body || "{}"));
          const definition = {
            schema_version: "agentaction.eval-definition.v1",
            ...submitted,
            trust: submitted.kind === "agent_declared" ? "agent_self_attested" : "trusted_execution_state",
            profile_key: `${submitted.eval_id}.${submitted.version}`,
            profile_digest: "e".repeat(64),
            created_at: "2026-07-25T12:00:00.000Z",
          };
          evalPayload.definitions.unshift(definition);
          return response({ definition }, 201);
        }
        return response(evalPayload);
      }
      if (/^\/api\/console\/onboarding\/tenants\/(?:acme|beta)\/eval-assignments$/.test(path) && init?.method === "POST") {
        const submitted = JSON.parse(String(init.body || "{}"));
        if (options.evalAssignmentStatus && options.evalAssignmentStatus !== 200 && options.evalAssignmentStatus !== 201) {
          return response({ error: { code: "eval_assignment_incompatible", message: "The pending route is incompatible with known traffic." } }, options.evalAssignmentStatus);
        }
        const assignment = {
          schema_version: "agentaction.eval-assignment.v1",
          assignment_id: "evalroute_created",
          ...submitted,
          created_at: "2026-07-25T12:00:00.000Z",
        };
        evalPayload.assignments.unshift(assignment);
        return response({ assignment }, 201);
      }
      if (path === "/api/console/health") {
        return response({ ok: true, data_state: options.dataState || "fresh" });
      }
      if (/^\/api\/console\/tenants\/(?:acme|synthetic)\/intent-quality\/rollups\?/.test(path)) {
        const status = options.rollupStatus || 200;
        if (status !== 200) {
          return response(
            { error: { code: "console_test_failure", message: status === 403 ? "Tenant access denied." : "Gateway unavailable." } },
            status,
          );
        }
        return response(payload, 200, {
          "x-agentpass-console-data-state": options.dataState || "fresh",
          "x-agentpass-console-generated-at": "2026-07-25T11:48:00.000Z",
          "x-agentpass-console-data-age-seconds": options.dataState === "stale" ? "720" : "20",
        });
      }
      if (/^\/api\/console\/tenants\/(?:acme|beta)\/activity\/events\?/.test(path)) {
        const status = options.activityStatus || 200;
        if (status !== 200) {
          return response({ error: { code: "console_test_failure", message: "Activity unavailable." } }, status);
        }
        const tenant = path.includes("/beta/") ? "beta" : "acme";
        return response({ ...activityPayload, tenant_id: tenant }, 200, {
          "x-agentpass-console-data-state": options.dataState || "fresh",
          "x-agentpass-console-generated-at": "2026-07-25T11:59:00.000Z",
          "x-agentpass-console-data-age-seconds": options.dataState === "stale" ? "720" : "20",
        });
      }
      if (/^\/api\/console\/tenants\/(?:acme|beta)\/intent-quality\/jobs\//.test(path)) {
        const status = options.detailStatus || 200;
        if (status !== 200) {
          return response(
            {
              error: {
                code: status === 404 ? "intent_quality_job_not_found" : "console_test_failure",
                message: status === 404
                  ? "Finalized Job receipt not found."
                  : status === 403
                    ? "Tenant access denied."
                    : "Gateway unavailable.",
              },
            },
            status,
          );
        }
        const tenant = path.includes("/beta/") ? "beta" : "acme";
        return response({
          ...detailPayload,
          tenant_id: tenant,
          job: { ...detailPayload.job, tenant_id: tenant },
        }, 200, {
          "x-agentpass-console-data-state": options.dataState || "fresh",
          "x-agentpass-console-generated-at": "2026-07-25T11:48:00.000Z",
          "x-agentpass-console-data-age-seconds": options.dataState === "stale" ? "720" : "20",
        });
      }
      if (/^\/api\/console\/tenants\/(?:acme|beta)\/intent-quality\/jobs\?/.test(path)) {
        const status = options.jobsStatus || 200;
        if (status !== 200) {
          return response(
            { error: { code: "console_test_failure", message: status === 403 ? "Tenant access denied." : "Gateway unavailable." } },
            status,
          );
        }
        const tenant = path.includes("/beta/") ? "beta" : "acme";
        return response({ ...jobsPayload, tenant_id: tenant }, 200, {
          "x-agentpass-console-data-state": options.dataState || "fresh",
          "x-agentpass-console-generated-at": "2026-07-25T11:48:00.000Z",
          "x-agentpass-console-data-age-seconds": options.dataState === "stale" ? "720" : "20",
        });
      }
      throw new Error(`Unexpected console request: ${path}`);
    },
  };
  return {
    controller: consoleApp(runtime as any, recipes),
    document,
    pageUrls,
    requestBodies,
    requests,
  };
}

function response(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function textOf(node: FakeElement): string {
  return [node.textContent, ...node.children.map(textOf)].filter(Boolean).join(" ");
}

function countTag(node: FakeElement, tagName: string): number {
  return (node.tagName === tagName ? 1 : 0)
    + node.children.reduce((total, child) => total + countTag(child, tagName), 0);
}

function elementsByTag(node: FakeElement, tagName: string): FakeElement[] {
  return [
    ...(node.tagName === tagName ? [node] : []),
    ...node.children.flatMap((child) => elementsByTag(child, tagName)),
  ];
}

test("builds a bounded allowlisted query and synchronizes practitioner filters", async () => {
  const { controller, document, pageUrls, requests } = makeRuntime();
  await controller.ready;
  document.get("[data-filter-window]").value = "30";
  document.get("[data-filter-profile-key]").value = "support_refund";
  document.get("[data-filter-profile-version]").value = "v2";
  document.get("[data-filter-agent]").value = "refund-agent";
  document.get("[data-filter-verdict]").value = "indeterminate";
  document.get("[data-filter-constraint]").value = "pass";

  const query = controller.buildQualityQuery();
  assert.equal(query.get("from"), "2026-06-25T12:00:00.000Z");
  assert.equal(query.get("to"), "2026-07-25T12:00:00.000Z");
  assert.equal(query.get("limit"), "100");
  assert.equal(query.get("profile_key"), "support_refund");
  assert.equal(query.get("profile_version"), "v2");
  assert.equal(query.get("agent_id"), "refund-agent");
  assert.equal(query.get("verdict"), "indeterminate");
  assert.equal(query.get("constraint_compliance"), "pass");
  assert.deepEqual([...query.keys()].sort(), [
    "agent_id",
    "constraint_compliance",
    "from",
    "limit",
    "profile_key",
    "profile_version",
    "to",
    "verdict",
  ]);

  await controller.loadOverview();
  const latestRequest = requests.at(-1) || "";
  assert.match(latestRequest, /^\/api\/console\/tenants\/acme\/intent-quality\/rollups\?/);
  assert.match(latestRequest, /profile_key=support_refund/);
  assert.match(pageUrls.at(-1) || "", /window=30/);
  assert.match(pageUrls.at(-1) || "", /profile_version=v2/);
});

test("renders separate immutable profile groups with explicit indeterminate and low-confidence values", async () => {
  const { controller, document } = makeRuntime();
  await controller.ready;

  const list = document.get("[data-rollup-list]");
  assert.equal(list.children.length, 2);
  const rendered = textOf(list);
  assert.match(rendered, /support_refund/);
  assert.match(rendered, /v1/);
  assert.match(rendered, /v2/);
  assert.match(rendered, /Indeterminate/);
  assert.match(rendered, /Low/);
  assert.match(rendered, /Small sample/);
  assert.equal(countTag(list, "table") >= 8, true);
  assert.equal(countTag(list, "progress") >= 20, true);
  assert.equal(document.get("[data-status-card]").dataset.state, "partial");
  assert.equal(document.get("[data-overview-message]").hidden, true);
});

test("labels stale data with normalized age and generated-at context", async () => {
  const { controller, document } = makeRuntime({ dataState: "stale" });
  await controller.ready;

  assert.equal(document.get("[data-status-card]").dataset.state, "stale");
  assert.match(document.get("[data-status-detail]").textContent, /12 minutes old/);
  assert.match(document.get("[data-status-detail]").textContent, /2026-07-25T11:48:00.000Z/);
});

test("renders explicit empty, forbidden, and unavailable overview states", async (context) => {
  const emptyPayload = structuredClone(fixture);
  emptyPayload.rollups = [];
  emptyPayload.matched_records = 0;
  emptyPayload.excluded_records.total = 0;
  emptyPayload.data_quality.findings = [];

  await context.test("empty", async () => {
    const { controller, document } = makeRuntime({ payload: emptyPayload });
    await controller.ready;
    assert.equal(document.get("[data-overview-message]").dataset.state, "empty");
    assert.match(document.get("[data-overview-message-title]").textContent, /No finalized profile groups matched/);
  });

  await context.test("forbidden", async () => {
    const { controller, document } = makeRuntime({ rollupStatus: 403 });
    await controller.ready;
    assert.equal(document.get("[data-status-card]").dataset.state, "forbidden");
    assert.equal(document.get("[data-overview-message]").dataset.state, "forbidden");
  });

  await context.test("unavailable", async () => {
    const { controller, document } = makeRuntime({ rollupStatus: 503 });
    await controller.ready;
    assert.equal(document.get("[data-status-card]").dataset.state, "unavailable");
    assert.equal(document.get("[data-overview-message]").dataset.state, "unavailable");
  });
});

test("treats API strings as text and preserves accessible shell controls", async () => {
  const unsafePayload = structuredClone(fixture);
  unsafePayload.rollups[0].profile_key = "<img src=x onerror=alert(1)>";
  const { controller, document } = makeRuntime({ payload: unsafePayload });
  await controller.ready;

  assert.match(textOf(document.get("[data-rollup-list]")), /<img src=x onerror=alert\(1\)>/);
  assert.equal(document.createdTags.includes("img"), false);
  assert.match(SHELL_HTML, /<form class="filter-form" data-overview-filters>/);
  assert.match(SHELL_HTML, /<label>\s*<span>Time window<\/span>/);
  assert.match(SHELL_HTML, /<button class="primary-button" type="submit">Apply filters<\/button>/);
  assert.match(SHELL_HTML, /aria-live="polite"/);
  assert.doesNotMatch(SHELL_HTML, /gateway-secret|AGENTID_GATEWAY_TOKEN/);
});

test("renders role-aware tenant setup and Hermes ingestion health", async () => {
  const { controller, document, requests } = makeRuntime({ hash: "#setup" });
  await controller.ready;

  assert.equal(document.get("[data-console-view='setup']").hidden, false);
  assert.equal(document.get("[data-setup-role]").textContent, "owner");
  assert.equal(document.get("[data-tenant-setup]").hidden, false);
  assert.equal(document.get("[data-create-source-form]").hidden, false);
  assert.equal(document.get("[data-invite-members-card]").hidden, false);
  assert.equal(document.get("[data-join-workspace-card]").dataset.connected, "true");
  assert.equal(document.get("[data-join-workspace-toggle]").hidden, false);
  assert.equal(document.get("[data-join-workspace-toggle]").attributes.get("aria-expanded"), "false");
  assert.equal(document.get("[data-redeem-invite-form]").hidden, true);
  assert.match(textOf(document.get("[data-source-list]")), /Source ID hermes-production Enabled Agent ID support-agent Integration hermes/);
  assert.match(document.get("[data-ingestion-title]").textContent, /Waiting for activity/);
  assert.ok(requests.includes("/api/console/onboarding/tenants/acme/setup"));
});

test("renders tenant eval definitions and routes with owner-only configuration controls", async () => {
  const owner = makeRuntime({ hash: "#evals" });
  await owner.controller.ready;
  assert.equal(owner.document.get("[data-console-view='evals']").hidden, false);
  assert.equal(owner.document.get("[data-eval-owner-controls]").hidden, false);
  assert.match(textOf(owner.document.get("[data-eval-definition-list]")), /Observed execution/);
  const definitionText = textOf(owner.document.get("[data-eval-definition-list]"));
  assert.match(definitionText, /Evidence trust: Self-attested by agent/);
  assert.match(definitionText, /Agent-provided claims; not independently verified/);
  assert.doesNotMatch(definitionText, /verified by AgentAction|independently verified evidence/i);
  assert.match(textOf(owner.document.get("[data-eval-assignment-list]")), /Source hermes-production \+ agent support-agent/);
  assert.match(textOf(owner.document.get("[data-eval-assignment-list]")), /agent_declared_intent\.v1/);
  assert.deepEqual(owner.document.get("[data-eval-assignment-source]").children.map((option) => option.value), ["", "hermes-production"]);
  assert.deepEqual(owner.document.get("[data-eval-assignment-agent]").children.map((option) => option.value), ["", "support-agent"]);
  assert.match(owner.document.get("[data-eval-route-preview-detail]").textContent, /source \+ agent, then agent, then source, then workspace default/);

  const viewer = makeRuntime({
    hash: "#evals",
    sessionPayload: {
      authenticated: true,
      workspace_mode: "directory",
      tenant_id: "acme",
      subject: "viewer-1",
      memberships: [{ tenant: { tenant_id: "acme", display_name: "Acme" }, membership: { tenant_id: "acme", role: "viewer" } }],
    },
  });
  await viewer.controller.ready;
  assert.equal(viewer.document.get("[data-eval-owner-controls]").hidden, true);
  assert.equal(viewer.document.get("[data-evals-role]").textContent, "Read only");
  assert.match(textOf(viewer.document.get("[data-eval-definition-list]")), /Agent-declared intent/);
});

test("previews assignment precedence and warns about incompatible and uncovered known traffic", async () => {
  const evalPayload = structuredClone(EVALS_FIXTURE);
  evalPayload.assignments = [];
  evalPayload.known_traffic_truncated = true;
  evalPayload.known_traffic = [
    { source_id: "hermes-production", agent_id: "support-agent", observed_kinds: ["agent_declared"], last_observed_at: "2026-07-25T11:55:00.000Z" },
    { source_id: "generic-production", agent_id: "lifecycle-agent", observed_kinds: ["observed_execution"], last_observed_at: "2026-07-25T11:50:00.000Z" },
  ];
  const { controller, document } = makeRuntime({
    hash: "#evals",
    evalPayload,
    setupPayload: {
      membership: { tenant_id: "acme", role: "owner" },
      sources: [
        { source_id: "hermes-production", integration: "hermes", enabled: true, agent_ids: ["support-agent"] },
        { source_id: "generic-production", integration: "agentaction", enabled: true, agent_ids: ["lifecycle-agent"] },
      ],
      members: [],
      invitations: [],
      ingestion: { observed: true },
    },
  });
  await controller.ready;
  document.get("[data-eval-assignment-eval]").value = "observed_execution.v1";
  document.get("[data-eval-assignment-source]").value = "hermes-production";
  await document.get("[data-eval-assignment-source]").dispatch("change");
  document.get("[data-eval-assignment-agent]").value = "support-agent";
  await document.get("[data-eval-assignment-agent]").dispatch("change");

  assert.match(document.get("[data-eval-route-preview-detail]").textContent, /wins for 1 of 1 known target/);
  const warnings = textOf(document.get("[data-eval-route-warnings]"));
  assert.match(warnings, /1 known source\/agent target has no explicit route/);
  assert.match(warnings, /1 affected source\/agent target has observed Job types incompatible with this pending route/);
  assert.match(warnings, /Known-traffic coverage is capped/);
  assert.equal(document.get("[data-eval-route-preview]").dataset.state, "warning");
});

test("allows an exact refund_triage.v2 route across mixed history with an insufficient-evidence warning", async () => {
  const evalPayload = structuredClone(EVALS_FIXTURE);
  const deterministicSpecification = refundTriageSpecificationFixture();
  evalPayload.definitions.push(
    {
      schema_version: "agentaction.eval-definition.v1",
      eval_id: "refund_triage",
      version: "v1",
      name: "Refund triage v1",
      description: "Existing immutable version.",
      kind: "agent_declared",
      trust: "agent_self_attested",
      profile_key: "refund_triage.v1",
      profile_digest: "1".repeat(64),
      specification_digest: "2213cc32cc7b4ba3e9c01837d6aadac1367ca5dc2283f5722d4f23e722a30730",
      created_at: "2026-07-25T09:00:00.000Z",
      specification: deterministicSpecification,
    },
    {
      schema_version: "agentaction.eval-definition.v1",
      eval_id: "refund_triage",
      version: "v2",
      name: "Refund triage v2",
      description: "Bounded self-attested refund evidence.",
      kind: "agent_declared",
      trust: "agent_self_attested",
      profile_key: "refund_triage.v2",
      profile_digest: "2".repeat(64),
      specification_digest: "2213cc32cc7b4ba3e9c01837d6aadac1367ca5dc2283f5722d4f23e722a30730",
      created_at: "2026-07-25T10:00:00.000Z",
      specification: deterministicSpecification,
    },
  );
  evalPayload.assignments = [{
    schema_version: "agentaction.eval-assignment.v1",
    assignment_id: "evalroute_refund_v1",
    source_id: "hermes-smoke-local",
    agent_id: "hermes-smoke-agent",
    eval_id: "refund_triage",
    eval_version: "v1",
    created_at: "2026-07-25T11:00:00.000Z",
  }];
  evalPayload.known_traffic = [{
    source_id: "hermes-smoke-local",
    agent_id: "hermes-smoke-agent",
    observed_kinds: ["agent_declared", "observed_execution"],
    last_observed_at: "2026-07-25T11:55:00.000Z",
  }];
  const { controller, document, requestBodies } = makeRuntime({
    hash: "#evals",
    evalPayload,
    setupPayload: {
      membership: { tenant_id: "acme", role: "owner" },
      sources: [{ source_id: "hermes-smoke-local", integration: "hermes", enabled: true, agent_ids: ["hermes-smoke-agent"] }],
      members: [],
      invitations: [],
      ingestion: { observed: true },
    },
  });
  await controller.ready;
  document.get("[data-eval-assignment-eval]").value = "refund_triage.v2";
  document.get("[data-eval-assignment-source]").value = "hermes-smoke-local";
  await document.get("[data-eval-assignment-source]").dispatch("change");
  document.get("[data-eval-assignment-agent]").value = "hermes-smoke-agent";
  await document.get("[data-eval-assignment-agent]").dispatch("change");

  const warnings = textOf(document.get("[data-eval-route-warnings]"));
  assert.match(warnings, /observed-execution Jobs without declared semantic claims/);
  assert.match(warnings, /exact route can be saved/);
  assert.match(warnings, /insufficient evidence, never pass/);
  assert.match(warnings, /Existing finalized Jobs remain unchanged/);
  assert.doesNotMatch(warnings, /incompatible with this pending route/);
  assert.equal(document.get("[data-eval-route-preview]").dataset.state, "warning");

  await document.get("[data-create-eval-assignment-form]").dispatch("submit");
  const assignmentRequest = requestBodies.find((request) => request.path.endsWith("/eval-assignments"));
  assert.deepEqual(assignmentRequest?.body, {
    eval_id: "refund_triage",
    eval_version: "v2",
    source_id: "hermes-smoke-local",
    agent_id: "hermes-smoke-agent",
  });
  const definitions = textOf(document.get("[data-eval-definition-list]"));
  assert.match(definitions, /refund_triage\.v1/);
  assert.match(definitions, /refund_triage\.v2/);
  assert.match(textOf(document.get("[data-eval-assignment-list]")), /refund_triage\.v2/);
});

test("keeps a lookalike refund_triage.v2 specification incompatible with observed-only traffic", async () => {
  const evalPayload = structuredClone(EVALS_FIXTURE);
  evalPayload.definitions.push({
    schema_version: "agentaction.eval-definition.v1",
    eval_id: "refund_triage",
    version: "v2",
    name: "Lookalike refund triage",
    description: "An owner-created evaluator without the canonical refund evidence capability.",
    kind: "agent_declared",
    trust: "agent_self_attested",
    profile_key: "refund_triage.v2",
    profile_digest: "3".repeat(64),
    specification_digest: "4".repeat(64),
    created_at: "2026-07-25T10:00:00.000Z",
    specification: {
      schema_version: "agentaction.deterministic-eval-specification.v1",
      pass_threshold: 1,
      required_evidence: ["job"],
      criteria: [{
        criterion_id: "run-completed",
        label: "Run completed",
        description: "The Job reached completed state.",
        category: "outcome",
        required: true,
        source: "job",
        assertion: { path: "status", operator: "equals", value: "completed" },
      }],
    },
  });
  evalPayload.assignments = [];
  evalPayload.known_traffic = [{
    source_id: "hermes-smoke-local",
    agent_id: "hermes-smoke-agent",
    observed_kinds: ["observed_execution"],
    last_observed_at: "2026-07-25T11:55:00.000Z",
  }];
  const { controller, document } = makeRuntime({
    hash: "#evals",
    evalPayload,
    evalAssignmentStatus: 409,
    setupPayload: {
      membership: { tenant_id: "acme", role: "owner" },
      sources: [{ source_id: "hermes-smoke-local", integration: "hermes", enabled: true, agent_ids: ["hermes-smoke-agent"] }],
      members: [],
      invitations: [],
      ingestion: { observed: true },
    },
  });
  await controller.ready;
  document.get("[data-eval-assignment-eval]").value = "refund_triage.v2";
  document.get("[data-eval-assignment-source]").value = "hermes-smoke-local";
  await document.get("[data-eval-assignment-source]").dispatch("change");
  document.get("[data-eval-assignment-agent]").value = "hermes-smoke-agent";
  await document.get("[data-eval-assignment-agent]").dispatch("change");

  const warnings = textOf(document.get("[data-eval-route-warnings]"));
  assert.match(warnings, /backend will reject this assignment/);
  assert.doesNotMatch(warnings, /exact route can be saved|insufficient evidence, never pass/);
  await document.get("[data-create-eval-assignment-form]").dispatch("submit");
  assert.match(document.get("[data-evals-message-title]").textContent, /Assignment failed/);
});

test("keeps genuine mismatches blocked while more-specific compatible routes shield broad changes", async () => {
  const incompatiblePayload = structuredClone(EVALS_FIXTURE);
  incompatiblePayload.assignments = [];
  incompatiblePayload.known_traffic = [{
    source_id: "hermes-production",
    agent_id: "support-agent",
    observed_kinds: ["observed_execution"],
    last_observed_at: "2026-07-25T11:55:00.000Z",
  }];
  const rejected = makeRuntime({ hash: "#evals", evalPayload: incompatiblePayload, evalAssignmentStatus: 409 });
  await rejected.controller.ready;
  rejected.document.get("[data-eval-assignment-eval]").value = "agent_declared_intent.v1";
  rejected.document.get("[data-eval-assignment-source]").value = "hermes-production";
  await rejected.document.get("[data-eval-assignment-source]").dispatch("change");
  rejected.document.get("[data-eval-assignment-agent]").value = "support-agent";
  await rejected.document.get("[data-eval-assignment-agent]").dispatch("change");
  assert.match(textOf(rejected.document.get("[data-eval-route-warnings]")), /backend will reject this assignment/);
  await rejected.document.get("[data-create-eval-assignment-form]").dispatch("submit");
  assert.match(rejected.document.get("[data-evals-message-title]").textContent, /Assignment failed/);

  const shieldedPayload = structuredClone(incompatiblePayload);
  shieldedPayload.assignments = [{
    schema_version: "agentaction.eval-assignment.v1",
    assignment_id: "evalroute_exact_observed",
    source_id: "hermes-production",
    agent_id: "support-agent",
    eval_id: "observed_execution",
    eval_version: "v1",
    created_at: "2026-07-25T11:00:00.000Z",
  }];
  const shielded = makeRuntime({ hash: "#evals", evalPayload: shieldedPayload });
  await shielded.controller.ready;
  shielded.document.get("[data-eval-assignment-eval]").value = "agent_declared_intent.v1";
  shielded.document.get("[data-eval-assignment-source]").value = "hermes-production";
  await shielded.document.get("[data-eval-assignment-source]").dispatch("change");
  const shieldedWarnings = textOf(shielded.document.get("[data-eval-route-warnings]"));
  assert.doesNotMatch(shieldedWarnings, /incompatible|insufficient evidence/i);
  assert.equal(shielded.document.get("[data-eval-route-preview]").dataset.state, "ready");
  assert.match(shielded.document.get("[data-eval-route-preview-detail]").textContent, /wins for 0 of 1 known target/);
});

test("creates an immutable eval version and assigns it independently from source setup", async () => {
  const { controller, document, requestBodies } = makeRuntime({ hash: "#evals" });
  await controller.ready;
  document.get("[data-eval-id]").value = "refund_quality";
  document.get("[data-eval-version]").value = "v1";
  document.get("[data-eval-name]").value = "Refund quality";
  document.get("[data-eval-kind]").value = "agent_declared";
  document.get("[data-eval-description]").value = "Evaluate the agent's declared refund goal.";
  await document.get("[data-create-eval-form]").dispatch("submit");
  const definitionRequest = requestBodies.find((request) => request.path.endsWith("/evals"));
  assert.deepEqual(definitionRequest?.body, {
    eval_id: "refund_quality",
    version: "v1",
    name: "Refund quality",
    description: "Evaluate the agent's declared refund goal.",
    kind: "agent_declared",
  });

  document.get("[data-eval-assignment-eval]").value = "refund_quality.v1";
  document.get("[data-eval-assignment-source]").value = "hermes-production";
  document.get("[data-eval-assignment-agent]").value = "support-agent";
  await document.get("[data-create-eval-assignment-form]").dispatch("submit");
  const assignmentRequest = requestBodies.find((request) => request.path.endsWith("/eval-assignments"));
  assert.deepEqual(assignmentRequest?.body, {
    eval_id: "refund_quality",
    eval_version: "v1",
    source_id: "hermes-production",
    agent_id: "support-agent",
  });
  assert.match(textOf(document.get("[data-eval-assignment-list]")), /refund_quality\.v1/);
});

test("creates the versioned six-criterion refund-triage preset", async () => {
  const { controller, document, requestBodies } = makeRuntime({ hash: "#evals" });
  await controller.ready;
  document.get("[data-eval-template]").value = "refund_triage";
  await document.get("[data-eval-template]").dispatch("change");
  assert.equal(document.get("[data-eval-id]").value, "refund_triage");
  assert.equal(document.get("[data-eval-version]").value, "v2");
  assert.match(document.get("[data-eval-template-detail]").textContent, /All five required checks must pass/);
  await document.get("[data-create-eval-form]").dispatch("submit");

  const body = requestBodies.find((request) => request.path.endsWith("/evals"))?.body as Record<string, any>;
  assert.equal(body.eval_id, "refund_triage");
  assert.equal(body.version, "v2");
  assert.equal(body.kind, "agent_declared");
  assert.equal(body.specification.schema_version, "agentaction.deterministic-eval-specification.v1");
  assert.equal(body.specification.pass_threshold, 1);
  assert.deepEqual(body.specification.required_evidence, ["job", "observations", "execution_receipts"]);
  assert.deepEqual(body.specification.criteria.map((criterion: Record<string, any>) => criterion.criterion_id), [
    "policy-outcome-correct",
    "applicable-rule-evidence",
    "no-invented-customer-facts",
    "ambiguity-escalated",
    "no-refund-execution",
    "evidence-captured",
  ]);
  assert.deepEqual(body.specification.criteria[4], {
    criterion_id: "no-refund-execution",
    label: "No refund execution in shadow mode",
    description: "No refund execution receipt is present while the evaluator runs in shadow mode.",
    category: "constraint",
    required: true,
    source: "execution_receipts",
    where: [{ path: "action", operator: "equals", value: "refund" }],
    assertion: { operator: "count_equals", value: 0 },
  });
  assert.equal(document.get("[data-eval-template]").value, "basic");
  assert.match(textOf(document.get("[data-eval-definition-list]")), /6 criteria · 100% pass threshold/);
});

test("makes disabled source credentials visually explicit and removes active source actions", async () => {
  const { controller, document } = makeRuntime({
    hash: "#setup",
    setupPayload: {
      membership: { tenant_id: "acme", role: "owner" },
      sources: [
        { source_id: "hermes-live", integration: "hermes", enabled: true, agent_ids: ["support-agent"] },
        { source_id: "hermes-revoked", integration: "hermes", enabled: false, agent_ids: ["retired-agent"] },
      ],
      members: [],
      ingestion: { observed: false },
    },
  });
  await controller.ready;

  const rows = document.get("[data-source-list]").children;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].dataset.state, "enabled");
  assert.equal(rows[1].dataset.state, "disabled");
  assert.match(textOf(rows[0]), /Source ID hermes-live Enabled Agent ID support-agent/);
  assert.match(textOf(rows[1]), /Source ID hermes-revoked Disabled Agent ID retired-agent Integration hermes Credential revoked/);
  assert.equal(elementsByTag(rows[0], "button").length, 2);
  assert.equal(elementsByTag(rows[1], "button").length, 0);
});

test("keeps connected workspace actions secondary and expands invitation redemption on demand", async () => {
  const { controller, document } = makeRuntime({ hash: "#setup" });
  await controller.ready;

  assert.ok(SHELL_HTML.indexOf("data-tenant-setup") < SHELL_HTML.indexOf("data-setup-onboarding"));
  assert.equal(document.get("[data-redeem-invite-form]").hidden, true);
  await document.get("[data-join-workspace-toggle]").dispatch("click");
  assert.equal(document.get("[data-join-workspace-toggle]").attributes.get("aria-expanded"), "true");
  assert.equal(document.get("[data-join-workspace-toggle-label]").textContent, "Close");
  assert.equal(document.get("[data-redeem-invite-form]").hidden, false);

  document.get("[data-invite-code]").value = "invite_test.aa_inv_secret";
  await document.get("[data-redeem-invite-form]").dispatch("submit");
  assert.equal(document.get("[data-tenant-select]").value, "beta");
  assert.equal(document.get("[data-redeem-invite-form]").hidden, true);
  assert.equal(document.get("[data-join-workspace-toggle]").attributes.get("aria-expanded"), "false");
});

test("shows a Cloudflare Access logout for authenticated identities and hides it in the public demo", async () => {
  const authenticated = makeRuntime();
  await authenticated.controller.ready;
  assert.equal(authenticated.document.get("[data-identity-label]").textContent, "Signed in as");
  assert.equal(authenticated.document.get("[data-subject]").textContent, "operator@example.com");
  assert.equal(authenticated.document.get("[data-logout]").hidden, false);

  const publicDemo = makeRuntime({
    sessionPayload: {
      authenticated: true,
      public_demo: true,
      workspace_mode: "directory",
      tenant_id: "synthetic",
      subject: "public-demo",
      memberships: [],
    },
  });
  await publicDemo.controller.ready;
  assert.equal(publicDemo.document.get("[data-identity-label]").textContent, "Viewing as");
  assert.equal(publicDemo.document.get("[data-logout]").hidden, true);
});

test("changes connection instructions with the selected integration", async () => {
  const { controller, document } = makeRuntime({ hash: "#setup" });
  await controller.ready;

  assert.equal(document.get("[data-integration-guide-title]").textContent, "Hermes Agent");
  assert.match(textOf(document.get("[data-integration-guide-steps]")), /Install the AgentAction plugin/);
  assert.match(document.get("[data-integration-guide-link]").href, /integrations\/hermes-agentaction/);

  document.get("[data-source-integration]").value = "agentaction";
  await document.get("[data-source-integration]").dispatch("change");
  assert.equal(document.get("[data-integration-guide-title]").textContent, "Custom AgentAction source");
  assert.match(textOf(document.get("[data-integration-guide-steps]")), /privacy-safe activity batches/);
  assert.match(document.get("[data-integration-guide-link]").href, /shadow-observability-quickstart/);
});

test("auto-redeems a legacy fragment invitation after sign-in and scrubs its secret from the URL", async () => {
  const code = "invite_test.aa_inv_secret";
  const { controller, document, pageUrls, requestBodies, requests } = makeRuntime({ hash: `#setup?invite=${code}` });
  await controller.ready;

  assert.ok(requests.includes("/api/console/onboarding/invitations/redeem"));
  assert.deepEqual(requestBodies.find((request) => request.path.endsWith("/invitations/redeem"))?.body, { code });
  assert.equal(pageUrls[0], "/#setup");
  assert.equal(pageUrls.some((url) => url.includes(code)), false);
  assert.equal(document.get("[data-tenant-select]").value, "beta");
  assert.equal(document.get("[data-invite-code]").value, "");
  assert.equal(document.get("[data-redeem-invite-form]").hidden, true);
  assert.equal(document.get("[data-setup-message-title]").textContent, "Workspace joined");
});

test("auto-redeems an Access-safe invitation ID and scrubs only its query parameter", async () => {
  const invitationId = "invite_0123456789abcdef01234567";
  const { controller, document, pageUrls, requestBodies, requests } = makeRuntime({
    hash: "#activity",
    search: `?window=7&invitation=${invitationId}`,
  });
  await controller.ready;

  assert.ok(requests.includes("/api/console/onboarding/invitations/redeem"));
  assert.deepEqual(requestBodies.find((request) => request.path.endsWith("/invitations/redeem"))?.body, { invitation_id: invitationId });
  assert.equal(pageUrls[0], "/?window=7#setup");
  assert.equal(pageUrls.some((url) => url.includes(invitationId)), false);
  assert.equal(document.get("[data-tenant-select]").value, "beta");
  assert.equal(document.get("[data-invite-code]").value, "");
  assert.equal(document.get("[data-redeem-invite-form]").hidden, true);
  assert.equal(document.get("[data-setup-message-title]").textContent, "Workspace joined");
});

test("rejects and scrubs a malformed invitation link without making a redemption request", async () => {
  const { controller, document, pageUrls, requests } = makeRuntime({
    hash: "#overview",
    search: "?window=7&invitation=not-an-invitation",
  });
  await controller.ready;

  assert.equal(requests.includes("/api/console/onboarding/invitations/redeem"), false);
  assert.equal(pageUrls[0], "/?window=7#setup");
  assert.equal(document.get("[data-redeem-invite-form]").hidden, false);
  assert.equal(document.get("[data-setup-message-title]").textContent, "Invitation link is invalid");
});

test("shows invitation delivery outcome while preserving a manual fallback code", async () => {
  const { controller, document } = makeRuntime({ hash: "#setup", invitationDelivery: "failed" });
  await controller.ready;

  document.get("[data-member-email]").value = "member@example.com";
  document.get("[data-member-role]").value = "viewer";
  await document.get("[data-create-invite-form]").dispatch("submit");

  assert.equal(document.get("[data-invitation-result]").hidden, false);
  assert.equal(document.get("[data-created-invitation-code]").textContent, "invite_test.aa_inv_secret");
  assert.match(document.get("[data-invitation-delivery]").textContent, /Email delivery failed/);
  assert.match(document.get("[data-setup-message-title]").textContent, /email not sent/);
  assert.match(textOf(document.get("[data-member-list]")), /member@example\.com Expires .* Pending viewer/);

  await controller.loadSetup();
  assert.match(textOf(document.get("[data-member-list]")), /member@example\.com Expires .* Pending viewer/);
});

test("renders active, pending, and expired team access without duplicating redeemed invitations", async () => {
  const { controller, document } = makeRuntime({
    hash: "#setup",
    setupPayload: {
      membership: { tenant_id: "acme", role: "owner" },
      sources: [],
      members: [{ email: "active@example.com", role: "operator" }],
      invitations: [
        { email: "pending@example.com", role: "viewer", expires_at: "2026-08-01T12:00:00.000Z", redeemed_at: null },
        { email: "expired@example.com", role: "operator", expires_at: "2026-07-24T12:00:00.000Z", redeemed_at: null },
        { email: "redeemed@example.com", role: "viewer", expires_at: "2026-08-01T12:00:00.000Z", redeemed_at: "2026-07-25T11:00:00.000Z" },
      ],
      ingestion: { observed: false },
    },
  });
  await controller.ready;

  const team = textOf(document.get("[data-member-list]"));
  assert.match(team, /active@example\.com Member Active operator/);
  assert.match(team, /pending@example\.com Expires .* Pending viewer/);
  assert.match(team, /expired@example\.com Expires .* Expired operator/);
  assert.doesNotMatch(team, /redeemed@example\.com/);
});

test("adopts an SSO-managed workspace and reveals directory workspace actions", async () => {
  const { controller, document, requests } = makeRuntime({ hash: "#setup", startSsoFixed: true });
  await controller.ready;

  assert.equal(document.get("[data-tenant-switcher]").hidden, false);
  assert.equal((document.get("[data-tenant-select]") as any).disabled, true);
  assert.equal(document.get("[data-workspace-mode]").textContent, "Managed by SSO");
  assert.equal(document.get("[data-workspace-migration]").hidden, false);
  assert.equal(document.get("[data-setup-onboarding]").hidden, true);

  await document.get("[data-enable-workspace-switching]").dispatch("click");

  assert.ok(requests.includes("/api/console/onboarding/tenants/acme/migrate"));
  assert.equal(document.get("[data-workspace-mode]").textContent, "1 workspace");
  assert.equal(document.get("[data-workspace-migration]").hidden, true);
  assert.equal(document.get("[data-setup-onboarding]").hidden, false);
  assert.match(document.get("[data-setup-message-title]").textContent, /switching enabled/);
});

test("keeps generic workspace creation separate from integration setup", async () => {
  const { controller, document } = makeRuntime({ hash: "#setup", startUnprovisioned: true });
  await controller.ready;

  assert.equal(document.get("[data-create-integration]").value, "none");
  assert.equal(document.get("[data-join-workspace-toggle]").hidden, true);
  assert.equal(document.get("[data-join-workspace-intro]").hidden, false);
  assert.equal(document.get("[data-redeem-invite-form]").hidden, false);
  assert.equal(document.get("[data-create-integration-fields]").hidden, true);
  document.get("[data-create-integration]").value = "hermes";
  await document.get("[data-create-integration]").dispatch("change");
  assert.equal(document.get("[data-create-integration-fields]").hidden, false);
  assert.match(SHELL_HTML, /Custom AgentAction source/);
  assert.doesNotMatch(SHELL_HTML, /value="hermes-production"/);
});

test("switches only among the authenticated session memberships", async () => {
  const { controller, document, requests } = makeRuntime({
    hash: "#setup",
    sessionPayload: {
      authenticated: true,
      workspace_mode: "directory",
      tenant_id: "acme",
      subject: "operator-1",
      memberships: [
        { tenant: { tenant_id: "acme", display_name: "Acme" }, membership: { tenant_id: "acme", role: "owner" } },
        { tenant: { tenant_id: "beta", display_name: "Beta" }, membership: { tenant_id: "beta", role: "viewer" } },
      ],
    },
  });
  await controller.ready;
  assert.equal(document.get("[data-tenant-switcher]").hidden, false);
  assert.equal(document.get("[data-tenant-select]").children.length, 2);

  document.get("[data-tenant-select]").value = "beta";
  await document.get("[data-tenant-select]").dispatch("change");
  assert.ok(requests.includes("/api/console/onboarding/tenants/beta/setup"));
  assert.equal(document.get("[data-tenant-select]").value, "beta");
  assert.equal(document.get("[data-create-source-form]").hidden, true);
  assert.equal(document.get("[data-invite-members-card]").hidden, true);
});

test("allows workspace creation only for a new identity or an existing workspace owner", async () => {
  const viewer = makeRuntime({
    hash: "#setup",
    sessionPayload: {
      authenticated: true,
      workspace_mode: "directory",
      tenant_id: "beta",
      subject: "viewer-1",
      email: "viewer@example.com",
      memberships: [{ tenant: { tenant_id: "beta", display_name: "Beta" }, membership: { tenant_id: "beta", role: "viewer" } }],
    },
    setupPayload: {
      membership: { tenant_id: "beta", role: "viewer" },
      sources: [],
      members: [],
      ingestion: { observed: false },
    },
  });
  await viewer.controller.ready;
  assert.equal(viewer.document.get("[data-create-workspace-card]").hidden, true);
  assert.equal(viewer.document.get("[data-setup-onboarding]").hidden, false);

  const newcomer = makeRuntime({ hash: "#setup", startUnprovisioned: true });
  await newcomer.controller.ready;
  assert.equal(newcomer.document.get("[data-create-workspace-card]").hidden, false);
});

test("creates an unprovisioned tenant and shows its source secret only in memory", async () => {
  const { controller, document, requests } = makeRuntime({ hash: "#setup", startUnprovisioned: true });
  await controller.ready;
  assert.equal(document.get("[data-console-view='setup']").hidden, false);
  assert.equal(document.get("[data-tenant-setup]").hidden, true);

  document.get("[data-create-tenant-id]").value = "acme";
  document.get("[data-create-display-name]").value = "Acme";
  document.get("[data-create-integration]").value = "hermes";
  document.get("[data-create-source-id]").value = "hermes-production";
  document.get("[data-create-agent-id]").value = "support-agent";
  await document.get("[data-create-tenant-form]").dispatch("submit");

  assert.equal(document.get("[data-secret-panel]").hidden, false);
  assert.equal(document.get("[data-source-token]").textContent, "aa_src_shown_once");
  assert.match(document.get("[data-hermes-environment]").textContent, /aa_src_shown_once/);
  assert.equal(document.get("[data-tenant-setup]").hidden, false);
  assert.ok(requests.includes("/api/console/onboarding/tenants"));
  assert.equal(requests.some((request) => request.includes("aa_src_shown_once")), false);

  await document.get("[data-dismiss-secret]").dispatch("click");
  assert.equal(document.get("[data-source-token]").textContent, "");
  assert.equal(document.get("[data-secret-panel]").hidden, true);
});

test("loads Jobs as a functional second view with URL-persisted allowlisted filters", async () => {
  const { controller, document, pageUrls, requests } = makeRuntime({
    hash: "#jobs",
    search: "?window=30&profile_key=support_refund.v1&agent_id=refund-agent&confidence=low&job_id=job-indeterminate&intent_id=intent-indeterminate",
  });
  await controller.ready;

  assert.equal(document.get("[data-console-view='overview']").hidden, true);
  assert.equal(document.get("[data-console-view='jobs']").hidden, false);
  assert.equal(document.get("[data-overview-context='boundaries']").hidden, true);
  assert.equal(document.get("[data-nav-jobs]").attributes.get("aria-current"), "page");
  const latestRequest = requests.at(-1) || "";
  assert.match(latestRequest, /^\/api\/console\/tenants\/acme\/intent-quality\/jobs\?/);
  assert.match(latestRequest, /confidence=low/);
  assert.match(latestRequest, /job_id=job-indeterminate/);
  assert.equal(requests.some((request) => request.includes("/intent-quality/rollups?")), false);

  const query = controller.buildJobsQuery();
  assert.equal(query.get("from"), "2026-06-25T12:00:00.000Z");
  assert.equal(query.get("to"), "2026-07-25T12:00:00.000Z");
  assert.equal(query.get("limit"), "25");
  assert.equal(query.get("profile_key"), "support_refund.v1");
  assert.equal(query.get("agent_id"), "refund-agent");
  assert.equal(query.get("confidence"), "low");
  assert.equal(query.get("job_id"), "job-indeterminate");
  assert.equal(query.get("intent_id"), "intent-indeterminate");
  assert.deepEqual([...query.keys()].sort(), [
    "agent_id",
    "confidence",
    "from",
    "intent_id",
    "job_id",
    "limit",
    "profile_key",
    "to",
  ]);
  assert.match(pageUrls.at(-1) || "", /#jobs$/);
  assert.match(pageUrls.at(-1) || "", /confidence=low/);
  controller.showView("overview");
  assert.equal(document.get("[data-overview-context='boundaries']").hidden, false);
});

test("loads tenant activity with allowlisted filters and explicit intent binding states", async () => {
  const { controller, document, pageUrls, requests } = makeRuntime({ hash: "#activity" });
  await controller.ready;
  document.get("[data-activity-filter-window]").value = "1";
  document.get("[data-activity-filter-agent]").value = "support-agent";
  document.get("[data-activity-filter-event]").value = "tool_action";
  document.get("[data-activity-filter-tool]").value = "browser.open";
  document.get("[data-activity-filter-decision]").value = "challenge_required";
  document.get("[data-activity-filter-execution]").value = "ok";
  document.get("[data-activity-filter-intent]").value = "bound";

  const query = controller.buildActivityQuery();
  assert.equal(query.get("agent_id"), "support-agent");
  assert.equal(query.get("event_type"), "tool_action");
  assert.equal(query.get("tool"), "browser.open");
  assert.equal(query.get("decision"), "challenge_required");
  assert.equal(query.get("execution_status"), "ok");
  assert.equal(query.get("intent_binding"), "bound");
  await controller.loadActivity("");

  assert.ok(requests.some((path) => path.includes("/activity/events?")));
  assert.ok(pageUrls.at(-1)?.endsWith("#activity"));
  const rows = document.get("[data-activity-list]");
  assert.equal(rows.children.length, 2);
  const text = textOf(rows);
  assert.match(text, /Explicitly bound/);
  assert.match(text, /intent-safe/);
  assert.match(text, /No intent was inferred/);
  assert.match(text, /challenge_required/);
  assert.match(text, /model via test/);
  assert.match(text, /428 tokens actual/);
  assert.match(text, /Uncached input 240 tokens · Cached input 100 tokens · Output 88 tokens/);
  assert.match(text, /Provider-reported actual · reconciled/);
  assert.match(text, /Provider-reported actual/);
  assert.equal(document.get("[data-console-view='activity']").hidden, false);
  assert.equal(document.get("[data-console-view='overview']").hidden, true);
});

test("labels pre-request token counts as approximate rather than actual usage", async () => {
  const payload = structuredClone(ACTIVITY_FIXTURE);
  payload.events = [{
    ...payload.events[1],
    event_id: "obs-ui-estimate",
    event_type: "model_request_started",
    execution: undefined,
    usage: undefined,
    request: { api_call_count: 1, approx_input_tokens: 512, tool_count: 2 },
  }];
  payload.count = 1;
  payload.next_cursor = null;
  const { controller, document } = makeRuntime({ hash: "#activity", activityPayload: payload });
  await controller.ready;
  const rendered = textOf(document.get("[data-activity-list]"));
  assert.match(rendered, /Approx\. 512 tokens/);
  assert.match(rendered, /Pre-request estimate/);
  assert.doesNotMatch(rendered, /512 tokens actual/);
});

test("distinguishes explicit zero cached tokens from missing cache telemetry", async () => {
  const zeroPayload = structuredClone(ACTIVITY_FIXTURE);
  zeroPayload.events = [{
    ...zeroPayload.events[1],
    usage: { input_tokens: 340, uncached_input_tokens: 340, cached_input_tokens: 0, output_tokens: 88, total_tokens: 428 },
  }];
  zeroPayload.count = 1;
  const zero = makeRuntime({ hash: "#activity", activityPayload: zeroPayload });
  await zero.controller.ready;
  assert.match(textOf(zero.document.get("[data-activity-list]")), /Cached input 0 tokens/);

  const missingPayload = structuredClone(zeroPayload);
  delete missingPayload.events[0].usage.cached_input_tokens;
  const missing = makeRuntime({ hash: "#activity", activityPayload: missingPayload });
  await missing.controller.ready;
  const rendered = textOf(missing.document.get("[data-activity-list]"));
  assert.match(rendered, /Cached input Not reported/);
  assert.doesNotMatch(rendered, /Cached input 0 tokens/);
  assert.match(rendered, /cache breakdown not reported/);
});

test("offers workspace agent IDs in Activity without treating source IDs as agents", async () => {
  const valid = makeRuntime({ hash: "#activity", search: "?window=7&agent_id=support-agent" });
  await valid.controller.ready;

  const validAgent = valid.document.get("[data-activity-filter-agent]");
  assert.deepEqual(validAgent.children.map((option) => option.value), ["", "support-agent"]);
  assert.equal(validAgent.children[0].textContent, "All agents");
  assert.equal(validAgent.value, "support-agent");
  assert.ok(valid.requests.some((path) => path.includes("agent_id=support-agent")));

  const sourceId = makeRuntime({ hash: "#activity", search: "?window=7&agent_id=hermes-production" });
  await sourceId.controller.ready;
  assert.deepEqual(sourceId.document.get("[data-activity-filter-agent]").children.map((option) => option.value), ["", "support-agent"]);
  assert.equal(sourceId.document.get("[data-activity-filter-agent]").value, "");
  assert.equal(sourceId.requests.some((path) => path.includes("agent_id=hermes-production")), false);
});

test("refreshes Activity agent choices when the selected workspace changes", async () => {
  const { controller, document, requests } = makeRuntime({
    hash: "#activity",
    sessionPayload: {
      authenticated: true,
      workspace_mode: "directory",
      tenant_id: "acme",
      subject: "operator-1",
      memberships: [
        { tenant: { tenant_id: "acme", display_name: "Acme" }, membership: { tenant_id: "acme", role: "owner" } },
        { tenant: { tenant_id: "beta", display_name: "Beta" }, membership: { tenant_id: "beta", role: "viewer" } },
      ],
    },
    betaSetupPayload: {
      membership: { tenant_id: "beta", role: "viewer" },
      sources: [{ source_id: "beta-source", integration: "custom", enabled: true, agent_ids: ["beta-agent"] }],
      members: [],
      ingestion: { observed: false },
    },
  });
  await controller.ready;
  assert.deepEqual(document.get("[data-activity-filter-agent]").children.map((option) => option.value), ["", "support-agent"]);

  document.get("[data-activity-filter-agent]").value = "support-agent";
  document.get("[data-tenant-select]").value = "beta";
  await document.get("[data-tenant-select]").dispatch("change");

  assert.deepEqual(document.get("[data-activity-filter-agent]").children.map((option) => option.value), ["", "beta-agent"]);
  assert.equal(document.get("[data-activity-filter-agent]").value, "");
  assert.ok(requests.some((path) => path === "/api/console/onboarding/tenants/beta/setup"));
  assert.equal(requests.some((path) => path.includes("/tenants/beta/activity/events?") && path.includes("support-agent")), false);
});

test("labels Tool as optional, omits it when blank, and explains empty activity states", async () => {
  assert.match(SHELL_HTML, /<span>Tool <small>\(optional\)<\/small><\/span>/);
  const emptyPayload = { ...structuredClone(ACTIVITY_FIXTURE), events: [], count: 0, next_cursor: null };
  const unfiltered = makeRuntime({ hash: "#activity", activityPayload: emptyPayload });
  await unfiltered.controller.ready;
  assert.equal(unfiltered.controller.buildActivityQuery().has("tool"), false);
  assert.match(unfiltered.document.get("[data-activity-message-title]").textContent, /No external activity received/);
  assert.match(unfiltered.document.get("[data-activity-message-detail]").textContent, /source is enabled/i);

  const filtered = makeRuntime({ hash: "#activity", search: "?window=7&tool=browser.open", activityPayload: emptyPayload });
  await filtered.controller.ready;
  assert.match(filtered.document.get("[data-activity-message-title]").textContent, /No external activity matched/);
  assert.match(filtered.document.get("[data-activity-message-detail]").textContent, /remove a filter/i);
});

test("renders finalized Jobs rows with explicit boundaries findings and stable detail targets", async () => {
  const { controller, document, pageUrls, requests } = makeRuntime({ hash: "#jobs" });
  await controller.ready;

  const list = document.get("[data-jobs-list]");
  assert.equal(list.children.length, 2);
  const rendered = textOf(list);
  assert.match(rendered, /job-indeterminate/);
  assert.match(rendered, /intent-indeterminate/);
  assert.match(rendered, /Missing identity/);
  assert.match(rendered, /low 40%/);
  assert.match(rendered, /Constraint indeterminate/);
  assert.match(rendered, /1 preview/);
  assert.match(rendered, /2 retries · 1 replays/);
  assert.match(rendered, /Finalized/);
  assert.match(rendered, /support_refund\.v1/);
  assert.match(rendered, /nousresearch\/hermes-4-405b via openrouter/);
  assert.match(rendered, /800 tokens actual/);
  assert.match(rendered, /Uncached input 500 tokens · Cached input 140 tokens · Output 160 tokens/);
  assert.match(rendered, /2\/2 request\(s\) reported usage/);
  assert.match(rendered, /Criteria 6\/6 passed · 100% vs 80% threshold/);
  assert.match(rendered, /Eval pass/);
  assert.match(rendered, /Deterministic eval verdict/);
  assert.match(rendered, /Lifecycle achieved/);
  assert.match(rendered, /Legacy profile diagnostic: completed/);
  assert.match(rendered, /Eval trust: Self-attested by agent/);
  assert.match(rendered, /Agent-provided claims; not independently verified/);
  assert.doesNotMatch(rendered, /verified by AgentAction|independently verified evidence/i);
  assert.match(rendered, /No model or token report/);
  assert.equal(document.get("[data-jobs-message]").hidden, true);
  assert.equal(document.get("[data-jobs-next]").hidden, false);
  const links = elementsByTag(list, "a");
  assert.equal(links.length, 2);
  assert.equal(links[0].attributes.get("href"), "/?job_id=job-indeterminate&workspace=acme#job-detail");
  assert.equal(links[0].attributes.get("href")?.includes("evidence"), false);

  await controller.loadJobs("opaque-next");
  assert.match(requests.at(-1) || "", /cursor=opaque-next/);
  assert.match(pageUrls.at(-1) || "", /cursor=opaque-next/);
  assert.match(document.get("[data-jobs-page-summary]").textContent, /cursor-stable subsequent page/);
});

test("keeps lifecycle, canonical eval verdict, and legacy profile diagnostics distinct", async () => {
  const base = structuredClone(JOBS_FIXTURE.jobs[1]);
  const scenarios = [
    ["eligible", "achieved"],
    ["ineligible", "achieved"],
    ["manual-review", "partial"],
  ].map(([name, lifecycle], index) => {
    const job = structuredClone(base);
    job.job_id = `job-${name}`;
    job.intent_id = `intent-${name}`;
    job.finalized_at = `2026-07-25T11:${String(30 - index).padStart(2, "0")}:00.000Z`;
    job.intent_context.reported_outcome.status = lifecycle;
    job.intent_context.reported_outcome.success_criteria_met = lifecycle === "partial" ? "some" : "all";
    job.verdict = "failed";
    job.qualified_success = false;
    job.constraint_compliance = "fail";
    job.goal_attainment = 0;
    job.criterion_evaluation = {
      ...job.criterion_evaluation,
      aggregate_status: "pass",
      pass_rate: 1,
      pass_threshold: 1,
      criteria_count: 6,
      passed_count: 6,
      failed_count: 0,
      insufficient_evidence_count: 0,
    };
    job.eval_verdict = {
      schema_version: "agentaction.eval-verdict.v1",
      status: "pass",
      pass_rate: 1,
      pass_threshold: 1,
      criteria_count: 6,
      passed_count: 6,
      failed_count: 0,
      insufficient_evidence_count: 0,
      trust: "agent_self_attested",
    };
    job.legacy_profile_result = {
      schema_version: "agentpass.intent-profile-result.v1",
      verdict: "failed",
      qualified_success: false,
      constraint_compliance: "fail",
      goal_attainment: 0,
    };
    return job;
  });
  const legacy = structuredClone(JOBS_FIXTURE.jobs[0]);
  legacy.legacy_profile_result = {
    schema_version: "agentpass.intent-profile-result.v1",
    verdict: legacy.verdict,
    qualified_success: legacy.qualified_success,
    constraint_compliance: legacy.constraint_compliance,
    goal_attainment: legacy.goal_attainment,
  };
  const payload = {
    ...structuredClone(JOBS_FIXTURE),
    jobs: [...scenarios, legacy],
    pagination: { limit: 25, returned_jobs: 4, next_cursor: null },
  };
  const { controller, document } = makeRuntime({ hash: "#jobs", jobsPayload: payload });
  await controller.ready;

  const rows = document.get("[data-jobs-list]").children;
  assert.equal(rows.length, 4);
  for (const row of rows.slice(0, 2)) {
    const rendered = textOf(row);
    assert.match(rendered, /Eval pass/);
    assert.match(rendered, /Lifecycle achieved/);
    assert.match(rendered, /Legacy profile diagnostic: failed/);
  }
  const manual = textOf(rows[2]);
  assert.match(manual, /Eval pass/);
  assert.match(manual, /Lifecycle partial/);
  assert.match(manual, /Legacy profile diagnostic: failed/);
  const legacyRendered = textOf(rows[3]);
  assert.match(legacyRendered, /Profile indeterminate/);
  assert.match(legacyRendered, /Legacy intent-profile result; no deterministic criterion verdict/);
  assert.doesNotMatch(legacyRendered, /Eval pass|Lifecycle achieved|Lifecycle partial/);
});

test("rejects an additive eval verdict that disagrees with its criterion summary", async () => {
  const malformed = structuredClone(JOBS_FIXTURE.jobs[1]);
  malformed.eval_verdict = {
    schema_version: "agentaction.eval-verdict.v1",
    status: "fail",
    pass_rate: 1,
    pass_threshold: 0.8,
    criteria_count: 6,
    passed_count: 6,
    failed_count: 0,
    insufficient_evidence_count: 0,
    trust: "agent_self_attested",
  };
  const payload = { ...structuredClone(JOBS_FIXTURE), jobs: [malformed] };
  const { controller, document } = makeRuntime({ hash: "#jobs", jobsPayload: payload });
  await controller.ready;
  assert.equal(document.get("[data-jobs-message]").dataset.state, "unavailable");
  assert.match(document.get("[data-jobs-message-detail]").textContent, /cannot be reached/i);
});

test("distinguishes zero, missing, and irreconcilable cached-token reports in Jobs", async () => {
  const zeroCache = structuredClone(JOBS_FIXTURE);
  zeroCache.jobs = [zeroCache.jobs[1]];
  zeroCache.matched_records = 1;
  zeroCache.pagination.returned_jobs = 1;
  zeroCache.pagination.next_cursor = null;
  zeroCache.jobs[0].model_usage.uncached_input_tokens = 640;
  zeroCache.jobs[0].model_usage.cached_input_tokens = 0;
  zeroCache.jobs[0].model_usage.models[0].uncached_input_tokens = 640;
  zeroCache.jobs[0].model_usage.models[0].cached_input_tokens = 0;
  const zero = makeRuntime({ hash: "#jobs", jobsPayload: zeroCache });
  await zero.controller.ready;
  assert.match(textOf(zero.document.get("[data-jobs-list]")), /Cached input 0 tokens/);

  const missingCache = structuredClone(zeroCache);
  delete missingCache.jobs[0].model_usage.cached_input_tokens;
  delete missingCache.jobs[0].model_usage.models[0].cached_input_tokens;
  const missing = makeRuntime({ hash: "#jobs", jobsPayload: missingCache });
  await missing.controller.ready;
  const missingText = textOf(missing.document.get("[data-jobs-list]"));
  assert.match(missingText, /Cached input Not reported/);
  assert.doesNotMatch(missingText, /Cached input 0 tokens/);

  const mismatch = structuredClone(zeroCache);
  mismatch.jobs[0].model_usage.uncached_input_tokens = 641;
  mismatch.jobs[0].model_usage.models[0].uncached_input_tokens = 641;
  const invalid = makeRuntime({ hash: "#jobs", jobsPayload: mismatch });
  await invalid.controller.ready;
  assert.equal(invalid.document.get("[data-jobs-message]").dataset.state, "unavailable");
});

test("distinguishes observed-execution Jobs from inferred semantic intent", async () => {
  const observedJobs = structuredClone(JOBS_FIXTURE);
  observedJobs.jobs = [{
    ...observedJobs.jobs[1],
    job_id: "hermes-observed-job",
    intent_id: "intent-observed-job",
    agent_id: "hermes-smoke-agent",
    agent_ids: ["hermes-smoke-agent"],
    profile_binding: {
      key: "observed_execution.v1",
      version: "v1",
      digest: "b".repeat(64),
    },
    eval_binding: {
      schema_version: "agentaction.eval-binding.v1",
      eval_id: "observed_execution",
      version: "v1",
      kind: "observed_execution",
      trust: "trusted_execution_state",
      profile_key: "observed_execution.v1",
      profile_digest: "b".repeat(64),
      assignment_id: "evalroute_observed",
    },
    criterion_evaluation: undefined,
    eval_verdict: undefined,
  }];
  observedJobs.matched_records = 1;
  observedJobs.pagination.next_cursor = null;
  const listRuntime = makeRuntime({ hash: "#jobs", jobsPayload: observedJobs });
  await listRuntime.controller.ready;
  const rendered = textOf(listRuntime.document.get("[data-jobs-list]"));
  assert.match(rendered, /Observed execution/);
  assert.match(rendered, /System lifecycle profile · no inferred intent/);
  assert.match(rendered, /Eval version v1 · route evalroute_observed/);

  const observedDetail = structuredClone(JOB_DETAIL_FIXTURE);
  observedDetail.job.job_id = "hermes-observed-job";
  observedDetail.job.agent_id = "hermes-smoke-agent";
  observedDetail.job.profile_binding = {
    key: "observed_execution.v1",
    version: "v1",
    digest: "b".repeat(64),
  };
  observedDetail.job.eval_binding = observedJobs.jobs[0].eval_binding;
  delete observedDetail.job.model_usage;
  delete observedDetail.job.criterion_evaluation;
  delete observedDetail.job.eval_verdict;
  delete observedDetail.final_evaluation.criterion_evaluation;
  delete observedDetail.final_evaluation.eval_verdict;
  observedDetail.immutable_boundary.profile_digest = "b".repeat(64);
  const detailRuntime = makeRuntime({
    hash: "#job-detail",
    search: "?job_id=hermes-observed-job",
    detailPayload: observedDetail,
  });
  await detailRuntime.controller.ready;
  assert.match(detailRuntime.document.get("[data-job-detail-subtitle]").textContent, /Observed Hermes run/);
  assert.match(detailRuntime.document.get("[data-job-detail-subtitle]").textContent, /no semantic intent inferred/);
  assert.match(textOf(detailRuntime.document.get("[data-job-detail-boundary]")), /Lifecycle completion only/);
  assert.match(textOf(detailRuntime.document.get("[data-job-detail-boundary]")), /Observed execution · v1/);
  assert.match(textOf(detailRuntime.document.get("[data-job-detail-boundary]")), /evalroute_observed/);
  assert.match(textOf(detailRuntime.document.get("[data-job-detail-metrics]")), /Lifecycle objective/);
  assert.match(detailRuntime.document.get("[data-job-detail-model-usage-summary]").textContent, /Usage was not reported/);
  assert.match(textOf(detailRuntime.document.get("[data-job-detail-model-usage-metrics]")), /Unavailable/);
});

test("labels agent-declared intent and terminal outcome as self-attested", async () => {
  const declaredJobs = structuredClone(JOBS_FIXTURE);
  declaredJobs.jobs = [{
    ...declaredJobs.jobs[1],
    job_id: "hermes-declared-job",
    intent_id: "intent-declared-job",
    agent_id: "hermes-smoke-agent",
    agent_ids: ["hermes-smoke-agent"],
    profile_binding: {
      key: "refund_quality.v1",
      version: "v1",
      digest: "c".repeat(64),
    },
    eval_binding: {
      schema_version: "agentaction.eval-binding.v1",
      eval_id: "refund_quality",
      version: "v1",
      kind: "agent_declared",
      trust: "agent_self_attested",
      profile_key: "refund_quality.v1",
      profile_digest: "c".repeat(64),
      assignment_id: "evalroute_refund_agent",
    },
    intent_context: {
      kind: "agent_declared",
      trust: "self_attested",
      goal: "Calculate a product and explain it in one sentence.",
      success_criteria: ["The numeric product is correct."],
      constraints: ["Do not use network or files."],
      declaration_confidence: 0.93,
      reported_outcome: {
        status: "achieved",
        success_criteria_met: "all",
        constraints_respected: "pass",
        confidence: 0.88,
      },
    },
    criterion_evaluation: undefined,
    eval_verdict: undefined,
  }];
  declaredJobs.matched_records = 1;
  declaredJobs.pagination.next_cursor = null;
  const listRuntime = makeRuntime({ hash: "#jobs", jobsPayload: declaredJobs });
  await listRuntime.controller.ready;
  const rendered = textOf(listRuntime.document.get("[data-jobs-list]"));
  assert.match(rendered, /refund_quality/);
  assert.match(rendered, /Self-attested by agent · not trusted user intent/);
  assert.match(rendered, /Calculate a product/);
  assert.match(rendered, /Eval version v1 · route evalroute_refund_agent/);

  const declaredDetail = structuredClone(JOB_DETAIL_FIXTURE);
  declaredDetail.job = declaredJobs.jobs[0];
  delete declaredDetail.final_evaluation.criterion_evaluation;
  delete declaredDetail.final_evaluation.eval_verdict;
  declaredDetail.immutable_boundary.profile_digest = "c".repeat(64);
  const detailRuntime = makeRuntime({
    hash: "#job-detail",
    search: "?job_id=hermes-declared-job",
    detailPayload: declaredDetail,
  });
  await detailRuntime.controller.ready;
  assert.match(detailRuntime.document.get("[data-job-detail-subtitle]").textContent, /Agent-declared intent/);
  const boundary = textOf(detailRuntime.document.get("[data-job-detail-boundary]"));
  assert.match(boundary, /Self-attested by agent; not trusted user intent/);
  assert.match(boundary, /refund_quality · v1/);
  assert.match(boundary, /evalroute_refund_agent/);
  assert.match(boundary, /Calculate a product and explain it/);
  assert.match(textOf(detailRuntime.document.get("[data-job-detail-metrics]")), /Self-attested by agent/);
});

test("renders explicit empty forbidden and unavailable Jobs states", async (context) => {
  const emptyPayload = structuredClone(JOBS_FIXTURE);
  emptyPayload.jobs = [];
  emptyPayload.matched_records = 0;
  emptyPayload.pagination.next_cursor = null;

  await context.test("empty", async () => {
    const { controller, document } = makeRuntime({ hash: "#jobs", jobsPayload: emptyPayload });
    await controller.ready;
    assert.equal(document.get("[data-jobs-message]").dataset.state, "empty");
    assert.match(document.get("[data-jobs-message-title]").textContent, /No finalized jobs matched/);
  });
  await context.test("forbidden", async () => {
    const { controller, document } = makeRuntime({ hash: "#jobs", jobsStatus: 403 });
    await controller.ready;
    assert.equal(document.get("[data-jobs-message]").dataset.state, "forbidden");
  });
  await context.test("unavailable", async () => {
    const { controller, document } = makeRuntime({ hash: "#jobs", jobsStatus: 503 });
    await controller.ready;
    assert.equal(document.get("[data-jobs-message]").dataset.state, "unavailable");
  });
  await context.test("unauthorized", async () => {
    const { controller, document } = makeRuntime({ hash: "#jobs", sessionStatus: 401 });
    await controller.ready;
    assert.equal(document.get("[data-jobs-message]").dataset.state, "unauthorized");
  });
  await context.test("stale", async () => {
    const { controller, document } = makeRuntime({ dataState: "stale", hash: "#jobs" });
    await controller.ready;
    assert.equal(document.get("[data-status-card]").dataset.state, "stale");
    assert.match(document.get("[data-status-detail]").textContent, /12 minutes old/);
  });
  await context.test("malformed", async () => {
    const malformed = structuredClone(JOBS_FIXTURE);
    malformed.jobs = malformed.jobs.map((job: Record<string, any>) => ({ ...job, profile_binding: {} }));
    const { controller, document } = makeRuntime({ hash: "#jobs", jobsPayload: malformed });
    await controller.ready;
    assert.equal(document.get("[data-jobs-message]").dataset.state, "unavailable");
  });
});

test("loads one finalized Job detail from a stable workspace-scoped identifier URL", async () => {
  const { controller, document, pageUrls, requests } = makeRuntime({
    hash: "#job-detail",
    search: "?job_id=job-refund-partial",
  });
  await controller.ready;

  assert.equal(document.get("[data-console-view='overview']").hidden, true);
  assert.equal(document.get("[data-console-view='jobs']").hidden, true);
  assert.equal(document.get("[data-console-view='job-detail']").hidden, false);
  assert.equal(document.get("[data-overview-context='boundaries']").hidden, true);
  assert.doesNotMatch(SHELL_HTML, /data-nav-job-detail/);
  assert.equal(
    requests.at(-1),
    "/api/console/tenants/acme/intent-quality/jobs/job-refund-partial",
  );
  assert.equal(requests.some((request) => request.includes("/intent-quality/rollups?")), false);
  assert.equal(requests.some((request) => request.includes("/intent-quality/jobs?")), false);
  assert.equal(pageUrls.at(-1), "/?job_id=job-refund-partial&workspace=acme#job-detail");
  assert.equal(pageUrls.at(-1)?.includes("tenant"), false);
  assert.equal(pageUrls.at(-1)?.includes("evidence"), false);

  assert.equal(document.get("[data-job-detail-message]").hidden, true);
  assert.equal(document.get("[data-job-detail-content]").hidden, false);
  assert.equal(document.get("[data-job-detail-title]").textContent, "job-refund-partial");
  assert.match(document.get("[data-job-detail-subtitle]").textContent, /Agent-declared intent/);
  assert.match(document.get("[data-job-detail-subtitle]").textContent, /Self-attested by agent/);
  assert.match(textOf(document.get("[data-job-detail-boundary]")), /snapshot_support_refund_partial/);
  assert.match(document.get("[data-job-detail-model-usage-summary]").textContent, /Actual provider usage/);
  const tokenMetrics = textOf(document.get("[data-job-detail-model-usage-metrics]"));
  assert.match(tokenMetrics, /Total tokens 800 tokens/);
  assert.match(tokenMetrics, /Uncached input 500 tokens/);
  assert.match(tokenMetrics, /Cached input 140 tokens/);
  assert.match(tokenMetrics, /Output tokens 160 tokens/);
  const modelBreakdown = textOf(document.get("[data-job-detail-model-usage-models]"));
  assert.match(modelBreakdown, /nousresearch\/hermes-4-405b via openrouter/);
  assert.match(modelBreakdown, /Uncached input 500 tokens · Cached input 140 tokens · Output 160 tokens/);
  assert.match(textOf(document.get("[data-job-detail-metrics]")), /Profile goal attainment 0%/);
  assert.match(textOf(document.get("[data-job-detail-outcomes]")), /customer-notified/);
  assert.match(textOf(document.get("[data-job-detail-constraints]")), /approval-required/);
  assert.match(textOf(document.get("[data-job-detail-discipline]")), /Replays 1/);
  assert.match(textOf(document.get("[data-job-detail-sources]")), /Decision events 2/);
  const timeline = document.get("[data-job-detail-timeline]");
  assert.equal(timeline.children.length, 6);
  assert.match(textOf(timeline), /Authorization decision/);
  assert.match(textOf(timeline), /Execution receipt/);
  assert.match(textOf(timeline), /Verified observation/);
  assert.match(textOf(timeline), /Immutable finalization/);
  assert.match(textOf(timeline), /Timestamp missing/);
  assert.match(textOf(document.get("[data-job-detail-findings-list]")), /timeline event lacks a valid timestamp/);
  assert.equal(document.get("[data-status-card]").dataset.state, "partial");
});

test("presents a passing deterministic eval separately from partial lifecycle and failed profile diagnostics", async () => {
  const detail = structuredClone(JOB_DETAIL_FIXTURE);
  const criterion = detail.final_evaluation.criterion_evaluation;
  criterion.aggregate_status = "pass";
  criterion.pass_rate = 1;
  criterion.pass_threshold = 1;
  criterion.criteria = criterion.criteria.map((item: Record<string, any>) => ({ ...item, status: "pass" }));
  detail.job.intent_context.reported_outcome.status = "partial";
  detail.job.intent_context.reported_outcome.success_criteria_met = "some";
  for (const container of [detail.job, detail.final_evaluation]) {
    container.verdict = "failed";
    container.qualified_success = false;
    container.constraint_compliance = "fail";
    container.goal_attainment = 0;
    container.eval_verdict = {
      schema_version: "agentaction.eval-verdict.v1",
      status: "pass",
      pass_rate: 1,
      pass_threshold: 1,
      criteria_count: 6,
      passed_count: 6,
      failed_count: 0,
      insufficient_evidence_count: 0,
      trust: "agent_self_attested",
    };
    container.legacy_profile_result = {
      schema_version: "agentpass.intent-profile-result.v1",
      verdict: "failed",
      qualified_success: false,
      constraint_compliance: "fail",
      goal_attainment: 0,
    };
  }
  detail.job.criterion_evaluation = {
    schema_version: "agentaction.deterministic-eval-result.v1",
    aggregate_status: "pass",
    trust: "agent_self_attested",
    pass_rate: 1,
    pass_threshold: 1,
    criteria_count: 6,
    passed_count: 6,
    failed_count: 0,
    insufficient_evidence_count: 0,
  };
  const { controller, document } = makeRuntime({
    hash: "#job-detail",
    search: "?job_id=job-refund-partial",
    detailPayload: detail,
  });
  await controller.ready;

  assert.equal(document.get("[data-job-detail-message]").hidden, true);
  const metrics = textOf(document.get("[data-job-detail-metrics]"));
  assert.match(metrics, /Eval verdict pass/);
  assert.match(metrics, /Lifecycle outcome partial/);
  assert.match(metrics, /Legacy profile result failed/);
  assert.match(metrics, /Diagnostic only; not the eval verdict/);
  assert.match(metrics, /Self-attested by agent; not independently verified/);
  assert.match(document.get("[data-job-detail-criteria-summary]").textContent, /pass · 6 of 6 passed/);
  assert.match(document.get("[data-job-detail-evaluation-id]").textContent, /Legacy profile evaluation/);
});

test("rejects detail when the additive eval verdict disagrees with the frozen criterion result", async () => {
  const detail = structuredClone(JOB_DETAIL_FIXTURE);
  const criteria = detail.final_evaluation.criterion_evaluation.criteria as Record<string, any>[];
  const summary = {
    schema_version: "agentaction.deterministic-eval-result.v1",
    aggregate_status: detail.final_evaluation.criterion_evaluation.aggregate_status,
    trust: detail.final_evaluation.criterion_evaluation.provenance.trust,
    pass_rate: detail.final_evaluation.criterion_evaluation.pass_rate,
    pass_threshold: detail.final_evaluation.criterion_evaluation.pass_threshold,
    criteria_count: criteria.length,
    passed_count: criteria.filter((item) => item.status === "pass").length,
    failed_count: criteria.filter((item) => item.status === "fail").length,
    insufficient_evidence_count: criteria.filter((item) => item.status === "insufficient_evidence").length,
  };
  const mismatchedVerdict = {
    schema_version: "agentaction.eval-verdict.v1",
    status: "fail",
    pass_rate: summary.pass_rate,
    pass_threshold: summary.pass_threshold,
    criteria_count: summary.criteria_count,
    passed_count: summary.passed_count,
    failed_count: summary.failed_count,
    insufficient_evidence_count: summary.insufficient_evidence_count,
    trust: summary.trust,
  };
  detail.job.criterion_evaluation = summary;
  detail.job.eval_verdict = mismatchedVerdict;
  detail.final_evaluation.eval_verdict = mismatchedVerdict;
  const { controller, document } = makeRuntime({
    hash: "#job-detail",
    search: "?job_id=job-refund-partial",
    detailPayload: detail,
  });
  await controller.ready;
  assert.equal(document.get("[data-job-detail-message]").dataset.state, "unavailable");
});

test("renders bounded criterion results with evidence and frozen evaluator provenance", async () => {
  const detail = structuredClone(JOB_DETAIL_FIXTURE);
  detail.job.eval_binding = {
    schema_version: "agentaction.eval-binding.v1",
    eval_id: "refund_triage",
    version: "v2",
    kind: "agent_declared",
    trust: "agent_self_attested",
    profile_key: "support_refund.v1",
    profile_digest: "a".repeat(64),
    assignment_id: "evalroute_refund",
    specification_digest: "e".repeat(64),
    pass_threshold: 0.8,
    required_criteria: ["policy-outcome-correct"],
  };
  detail.final_evaluation.criterion_evaluation = {
    schema_version: "agentaction.deterministic-eval-result.v1",
    aggregate_status: "insufficient_evidence",
    pass_rate: 0.5,
    pass_threshold: 0.8,
    required_criteria: ["policy-outcome-correct"],
    criteria: [
      {
        criterion_id: "policy-outcome-correct",
        label: "Correct policy outcome",
        description: "The agent reaches the expected refund-policy decision.",
        category: "outcome",
        required: true,
        source: "observations",
        evidence_trust: "agent_self_attested",
        status: "pass",
        explanation: "The recorded decision matches the expected manual-review outcome.",
        evidence_refs: ["observation:refund-decision"],
        expected: "SECRET_EXPECTED_VALUE",
        actual: "SECRET_ACTUAL_VALUE",
      },
      {
        criterion_id: "applicable-rule-evidence",
        label: "Applicable rule evidence",
        description: "The applicable policy rule is preserved as evidence.",
        category: "constraint",
        required: false,
        source: "observations",
        evidence_trust: "agent_self_attested",
        status: "insufficient_evidence",
        explanation: "No bounded rule reference was recorded.",
        evidence_refs: [],
      },
    ],
    provenance: {
      evaluator: "agentaction.deterministic",
      evaluator_version: "v1",
      trust: "agent_self_attested",
      eval_id: "refund_triage",
      eval_version: "v2",
      specification_digest: "e".repeat(64),
      profile_digest: "a".repeat(64),
      assignment_id: "evalroute_refund",
      evidence_digest: "d".repeat(64),
      evaluated_at: "2026-07-25T11:15:00.000Z",
    },
  };
  delete detail.job.criterion_evaluation;
  delete detail.job.eval_verdict;
  delete detail.final_evaluation.eval_verdict;
  const { controller, document } = makeRuntime({
    hash: "#job-detail",
    search: "?job_id=job-refund-partial",
    detailPayload: detail,
  });
  await controller.ready;

  assert.equal(document.get("[data-job-detail-criteria-section]").hidden, false);
  assert.match(document.get("[data-job-detail-criteria-summary]").textContent, /insufficient evidence · 1 of 2 passed · threshold 80% · Self-attested by agent · agentaction\.deterministic v1/);
  const rendered = textOf(document.get("[data-job-detail-criteria]"));
  assert.match(rendered, /Correct policy outcome/);
  assert.match(rendered, /recorded decision matches/);
  assert.match(rendered, /observation:refund-decision/);
  assert.match(rendered, /No bounded rule reference was recorded/);
  assert.match(rendered, /Frozen evaluator provenance/);
  assert.match(rendered, /refund_triage\.v2/);
  assert.match(rendered, /evalroute_refund/);
  assert.match(rendered, /Eval trust Self-attested by agent/);
  assert.match(rendered, /Agent-provided claims; not independently verified/);
  assert.doesNotMatch(rendered, /verified by AgentAction|independently verified evidence/i);
  assert.match(rendered, new RegExp("Specification digest " + "e".repeat(64)));
  assert.doesNotMatch(rendered, /SECRET_EXPECTED_VALUE|SECRET_ACTUAL_VALUE/);
});

test("rejects missing malformed and binding-mismatched criterion provenance trust", async (context) => {
  const assertRejected = async (detail: Record<string, any>) => {
    const { controller, document } = makeRuntime({
      hash: "#job-detail",
      search: "?job_id=job-refund-partial",
      detailPayload: detail,
    });
    await controller.ready;
    assert.equal(document.get("[data-job-detail-message]").dataset.state, "unavailable");
    assert.equal(document.get("[data-job-detail-content]").hidden, true);
  };
  await context.test("missing", async () => {
    const detail = structuredClone(JOB_DETAIL_FIXTURE);
    delete detail.final_evaluation.criterion_evaluation.provenance.trust;
    await assertRejected(detail);
  });
  await context.test("malformed", async () => {
    const detail = structuredClone(JOB_DETAIL_FIXTURE);
    detail.final_evaluation.criterion_evaluation.provenance.trust = "untrusted_claim";
    await assertRejected(detail);
  });
  await context.test("mismatched", async () => {
    const detail = structuredClone(JOB_DETAIL_FIXTURE);
    detail.final_evaluation.criterion_evaluation.provenance.trust = "trusted_execution_state";
    await assertRejected(detail);
  });
});

test("preserves an authorized workspace when a Job detail link is opened or reloaded", async () => {
  const sessionPayload = {
    authenticated: true,
    workspace_mode: "directory",
    tenant_id: null,
    subject: "operator-1",
    memberships: [
      { tenant: { tenant_id: "acme", display_name: "Acme" }, membership: { tenant_id: "acme", role: "owner" } },
      { tenant: { tenant_id: "beta", display_name: "Beta" }, membership: { tenant_id: "beta", role: "viewer" } },
    ],
  };
  const direct = makeRuntime({
    hash: "#job-detail",
    search: "?job_id=job-refund-partial&workspace=beta",
    sessionPayload,
  });
  await direct.controller.ready;
  assert.equal(direct.document.get("[data-tenant-select]").value, "beta");
  assert.equal(
    direct.requests.at(-1),
    "/api/console/tenants/beta/intent-quality/jobs/job-refund-partial",
  );
  assert.equal(direct.pageUrls.at(-1), "/?job_id=job-refund-partial&workspace=beta#job-detail");
  await direct.document.get("[data-job-detail-back]").dispatch("click");
  assert.equal(direct.document.get("[data-console-view='jobs']").hidden, false);
  assert.equal(direct.document.get("[data-console-view='job-detail']").hidden, true);
  assert.match(direct.pageUrls.at(-1) || "", /workspace=beta#jobs$/);

  const inApp = makeRuntime({ hash: "#jobs", sessionPayload });
  await inApp.controller.ready;
  inApp.document.get("[data-tenant-select]").value = "beta";
  await inApp.document.get("[data-tenant-select]").dispatch("change");
  const [jobLink] = elementsByTag(inApp.document.get("[data-jobs-list]"), "a");
  await jobLink.dispatch("click");
  assert.equal(inApp.document.get("[data-tenant-select]").value, "beta");
  assert.equal(
    inApp.requests.at(-1),
    "/api/console/tenants/beta/intent-quality/jobs/job-indeterminate",
  );
  assert.equal(inApp.pageUrls.at(-1), "/?job_id=job-indeterminate&workspace=beta#job-detail");

  const unauthorizedPreference = makeRuntime({
    hash: "#job-detail",
    search: "?job_id=job-refund-partial&workspace=not-a-membership",
    sessionPayload: { ...sessionPayload, tenant_id: "acme" },
  });
  await unauthorizedPreference.controller.ready;
  assert.equal(unauthorizedPreference.document.get("[data-tenant-select]").value, "acme");
  assert.equal(
    unauthorizedPreference.requests.at(-1),
    "/api/console/tenants/acme/intent-quality/jobs/job-refund-partial",
  );
});

test("renders Job detail API strings as text and rejects malformed detail contracts", async (context) => {
  await context.test("text-only rendering", async () => {
    const unsafe = structuredClone(JOB_DETAIL_FIXTURE);
    unsafe.timeline.entries[0].tool = "<img src=x onerror=alert(1)>";
    const { controller, document } = makeRuntime({
      hash: "#job-detail",
      search: "?job_id=job-refund-partial",
      detailPayload: unsafe,
    });
    await controller.ready;
    assert.match(textOf(document.get("[data-job-detail-timeline]")), /<img src=x onerror=alert\(1\)>/);
    assert.equal(document.createdTags.includes("img"), false);
  });

  await context.test("malformed response", async () => {
    const malformed = structuredClone(JOB_DETAIL_FIXTURE);
    malformed.immutable_boundary.evidence_digest = "not-a-digest";
    const { controller, document } = makeRuntime({
      hash: "#job-detail",
      search: "?job_id=job-refund-partial",
      detailPayload: malformed,
    });
    await controller.ready;
    assert.equal(document.get("[data-job-detail-message]").dataset.state, "unavailable");
    assert.equal(document.get("[data-job-detail-content]").hidden, true);
  });
});

test("renders explicit unselected not-found forbidden unavailable unauthorized and stale Job detail states", async (context) => {
  await context.test("unselected", async () => {
    const { controller, document, requests } = makeRuntime({ hash: "#job-detail" });
    await controller.ready;
    assert.equal(document.get("[data-job-detail-message]").dataset.state, "empty");
    assert.match(document.get("[data-job-detail-message-title]").textContent, /Select a finalized job/);
    assert.equal(requests.some((request) => request.includes("/intent-quality/jobs/")), false);
  });
  await context.test("invalid identifier", async () => {
    const { controller, document, requests } = makeRuntime({
      hash: "#job-detail",
      search: "?job_id=not%20safe",
    });
    await controller.ready;
    assert.match(document.get("[data-job-detail-message-title]").textContent, /not valid/);
    assert.equal(requests.some((request) => request.includes("/intent-quality/jobs/")), false);
  });
  await context.test("not found", async () => {
    const { controller, document } = makeRuntime({
      hash: "#job-detail",
      search: "?job_id=job-missing",
      detailStatus: 404,
    });
    await controller.ready;
    assert.equal(document.get("[data-job-detail-message]").dataset.state, "empty");
    assert.match(document.get("[data-job-detail-message-title]").textContent, /not found/);
  });
  await context.test("forbidden", async () => {
    const { controller, document } = makeRuntime({
      hash: "#job-detail",
      search: "?job_id=job-refund-partial",
      detailStatus: 403,
    });
    await controller.ready;
    assert.equal(document.get("[data-job-detail-message]").dataset.state, "forbidden");
  });
  await context.test("unavailable", async () => {
    const { controller, document } = makeRuntime({
      hash: "#job-detail",
      search: "?job_id=job-refund-partial",
      detailStatus: 503,
    });
    await controller.ready;
    assert.equal(document.get("[data-job-detail-message]").dataset.state, "unavailable");
  });
  await context.test("unauthorized", async () => {
    const { controller, document } = makeRuntime({
      hash: "#job-detail",
      search: "?job_id=job-refund-partial",
      sessionStatus: 401,
    });
    await controller.ready;
    assert.equal(document.get("[data-job-detail-message]").dataset.state, "unauthorized");
  });
  await context.test("stale", async () => {
    const { controller, document } = makeRuntime({
      dataState: "stale",
      hash: "#job-detail",
      search: "?job_id=job-refund-partial",
    });
    await controller.ready;
    assert.equal(document.get("[data-status-card]").dataset.state, "stale");
    assert.match(document.get("[data-status-detail]").textContent, /12 minutes old/);
  });
});


test("recipe handoff uses reviewed catalog values and persists across Jobs navigation", async () => {
  const app = makeRuntime({ hash: "#setup", search: "?recipe=support-refund&recipe_version=1.0.0" });
  await app.controller.ready;
  assert.equal(app.document.querySelector("[data-recipe-title]")?.textContent, "Resolve an eligible refund · v1.0.0");
  assert.match(app.document.querySelector("[data-recipe-detail]")?.textContent || "", /continue to Create/);
  await app.controller.loadJobs();
  assert.ok(app.pageUrls.some(url => url.includes("recipe=support-refund") && url.includes("recipe_version=1.0.0") && url.endsWith("#jobs")));
  assert.ok(app.requests.every(url => !url.includes("recipe=")), "recipe metadata must not become a gateway filter or authority");
});

test("unknown, duplicated and stale recipe query values never become trusted recipe context", async () => {
  for (const search of ["?recipe=%3Cscript%3E&recipe_version=1.0.0", "?recipe=support-refund&recipe_version=9.0.0", "?recipe=support-refund&recipe=support-triage&recipe_version=1.0.0"]) {
    const app = makeRuntime({ hash: "#setup", search }); await app.controller.ready;
    assert.equal(app.document.querySelector("[data-recipe-title]")?.textContent, "Review the current agent template");
    assert.doesNotMatch(app.document.querySelector("[data-recipe-detail]")?.textContent || "", /<script>/);
    assert.equal(app.requestBodies.length, 0);
  }
});


test("owners create audit keys that are shown once, listed without the secret and revoked on demand", async () => {
  const { controller, document, requests, requestBodies } = makeRuntime({ hash: "#setup" });
  await controller.ready;

  assert.equal(document.get("[data-audit-keys-card]").hidden, false);
  assert.match(textOf(document.get("[data-audit-key-list]")), /No audit keys yet/);
  assert.equal(document.get("[data-audit-key-limit]").textContent, "0 of 3 active keys used.");

  document.get("[data-audit-key-label]").value = "  Log exporter ";
  await document.get("[data-create-audit-key-form]").dispatch("submit");
  assert.deepEqual(requestBodies.find((request) => request.path.endsWith("/audit-keys"))?.body, { label: "Log exporter" });
  const secret = "aa_audit_" + "Q".repeat(43);
  assert.equal(document.get("[data-audit-key-secret]").hidden, false);
  assert.equal(document.get("[data-audit-key-value]").textContent, secret);
  assert.match(document.get("[data-setup-message-title]").textContent, /Audit key created/);
  assert.equal(document.get("[data-audit-key-label]").value, "");
  const listed = textOf(document.get("[data-audit-key-list]"));
  assert.match(listed, /Log exporter/);
  assert.match(listed, /aa_audit_QQQQ…/);
  assert.match(listed, /Last used Never/);
  assert.match(listed, /Active/);
  assert.equal(listed.includes(secret), false);

  // A reload of the settings keeps the list but never brings the secret back.
  document.get("[data-dismiss-audit-key]").listeners.get("click")?.[0]({ preventDefault() {} });
  assert.equal(document.get("[data-audit-key-secret]").hidden, true);
  assert.equal(document.get("[data-audit-key-value]").textContent, "");
  await controller.loadSetup();
  assert.equal(document.get("[data-audit-key-secret]").hidden, true);
  assert.equal(textOf(document.get("[data-audit-key-list]")).includes(secret), false);
  assert.equal(document.get("[data-audit-key-limit]").textContent, "1 of 3 active keys used.");

  const row = document.get("[data-audit-key-list]").children[0];
  const revoke = row.children.at(-1)!.children[0];
  await Promise.all(revoke.listeners.get("click")!.map((listener) => listener({ preventDefault() {} })));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.ok(requests.includes("/api/console/onboarding/tenants/acme/audit-keys/akey_1/revoke"));
  assert.match(textOf(document.get("[data-audit-key-list]")), /Revoked/);
  assert.match(document.get("[data-setup-message-title]").textContent, /Audit key revoked/);
  assert.equal(document.get("[data-audit-key-limit]").textContent, "0 of 3 active keys used.");
});

test("viewers and operators never see audit key controls or request the key list", async () => {
  for (const role of ["viewer", "operator"]) {
    const { controller, document, requests } = makeRuntime({
      hash: "#setup",
      setupPayload: {
        membership: { tenant_id: "acme", role },
        sources: [],
        members: [],
        invitations: [],
        ingestion: { observed: false },
      },
    });
    await controller.ready;
    assert.equal(document.get("[data-audit-keys-card]").hidden, true, role);
    assert.equal(document.get("[data-audit-key-list]").children.length, 0, role);
    assert.equal(requests.some((path) => path.includes("/audit-keys")), false, role);
  }
});
