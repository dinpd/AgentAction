// A stand-in for agentid-gateway used only by `npm run smoke`. It serves a fixed public key set and one
// audit route that accepts one fixed key. Nothing here is used in production.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/.well-known/jwks.json") return Response.json({ keys: [JSON.parse(env.SMOKE_PUBLIC_JWK)] });
    if (url.pathname === "/tenants/smoke/audit/events") {
      if (request.headers.get("authorization") !== `Bearer ${env.SMOKE_AUDIT_KEY}`) return Response.json({ error: "unauthorized" }, { status: 401 });
      return Response.json({ events: [{ audit_id: "evt_smoke", type: "agentid.decision", tenant_id: "smoke" }], count: 1, next_cursor: null });
    }
    return Response.json({ error: "not found" }, { status: 404 });
  },
};
