# Listing in the official MCP Registry

The first public listing is the official MCP Registry
(`registry.modelcontextprotocol.io`) only. npm, a container registry and other
directories come later. The server is now listed there as `dev.agentaction/mcp`;
these are the steps used to publish it and to publish later versions (see
[`DEPLOY.md`](DEPLOY.md)).

[`server.json`](server.json) describes a remote server:

- name `dev.agentaction/mcp`: the reverse-DNS namespace of `agentaction.dev`;
- one remote, `streamable-http` at `https://mcp.agentaction.dev/mcp`, with an
  optional secret `Authorization` header for the audit key;
- no `packages` entry, because no package is published yet.

It is written against the schema
`https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json`,
the current published version in the registry repository when this was written
(`docs/reference/server-json/` in `modelcontextprotocol/registry`) and
validates against it. Before publishing, check that the `$schema` URL is still
the newest the registry documents, and update `version` in `server.json` to the
version you are listing (it matches `package.json` today).

## 1. Install the publisher

```bash
brew install mcp-publisher
# or download a release binary from https://github.com/modelcontextprotocol/registry/releases
mcp-publisher --help
```

## 2. Prove you own agentaction.dev with DNS

A `dev.agentaction/...` name must be proven with a DNS TXT record on the
**apex** of `agentaction.dev`. A record under a selector such as
`_mcp-auth.agentaction.dev` does not work.

Generate an Ed25519 key pair somewhere outside this repository. OpenSSL 3 is
required; macOS ships LibreSSL, so use `brew install openssl@3` and call that
binary instead.

```bash
MY_DOMAIN="agentaction.dev"
openssl genpkey -algorithm Ed25519 -out key.pem
PUBLIC_KEY="$(openssl pkey -in key.pem -pubout -outform DER | tail -c 32 | base64)"
echo "${MY_DOMAIN}. IN TXT \"v=MCPv1; k=ed25519; p=${PUBLIC_KEY}\""
```

Add the printed record as a TXT record on the root of `agentaction.dev` in
Cloudflare DNS (name `@`). Wait a few minutes for it to propagate, and confirm:

```bash
dig +short TXT agentaction.dev
```

Keep `key.pem` in a secret manager. Anyone who holds it can publish under
`dev.agentaction/`. Never commit it. If you rotate the key, delete the old TXT
record: a stale record is tried first and makes verification fail.

## 3. Log in and publish

From `mcp-server/`:

```bash
MY_DOMAIN="agentaction.dev"
MCP_PRIVATE_KEY="$(openssl pkey -in key.pem -noout -text | sed -n '/priv:/,/pub:/p' | sed '1d;$d' | tr -d ' :\n')" \
  mcp-publisher login dns --domain "${MY_DOMAIN}"
mcp-publisher publish
```

The private key is passed through the environment, not the command line.
`mcp-publisher publish` reads `server.json` in the current directory and prints
the published name and version.

## 4. Verify

```bash
curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=dev.agentaction/mcp"
```

The result should list `dev.agentaction/mcp` with the remote
`https://mcp.agentaction.dev/mcp`. Registry records are identified by name and
version, not by URL.

## Later changes

- **New version.** Raise `version` in `server.json` (and `package.json`) and run
  `mcp-publisher publish` again. A published version cannot be republished with
  the same number.
- **Withdrawing.** Use the publisher's status command
  (`mcp-publisher --help` lists it for the installed version) to mark a version
  deprecated or deleted, rather than deleting the Worker first.
- **npm and containers.** When the package is published, add a `packages` entry
  to `server.json`. npm ownership is proven by `mcpName` in `package.json`,
  which is already set to `dev.agentaction/mcp`; container images need a label.
  Do that as a separate reviewed change.
