# Nia Connector Registry

[简体中文](./README_CN.md) · [Nia Connectors](https://github.com/nia-teams/nia-connectors)

A public catalog of hundreds of services (primarily Chinese services) for **Claude Code, Codex, Cursor, Antigravity**, and other global AI tools, built for [Nia Connectors](https://github.com/nia-teams/nia-connectors).

## Catalog

[Browse all connectors](./CONNECTORS.md) by category, name, kind, and authentication mode.

- [catalog.json](https://nia-teams.github.io/nia-connector-registry/catalog.json): bilingual connector metadata, connection settings, and optional examples and brand icons.
- [stats.json](https://nia-teams.github.io/nia-connector-registry/stats.json): live totals by kind, category, and authentication mode.

| Authentication | Configuration |
| --- | --- |
| `none` | No credential configured in the catalog. |
| `api-key` | Supply credentials through your local settings or secret store. |
| `mcp-oauth` | Use a client with MCP OAuth discovery, DCR, and PKCE S256. |
| `nia-oauth` | Use Nia Connectors for sign-in through the Nia Teams OAuth Broker. The broker holds the app secret. |
| `cli-auth` | Sign in with the provider's CLI. |

MCP entries define a remote HTTPS endpoint or local stdio command; CLI entries list local binaries and are not MCP servers. Catalog entries contain no credentials—fill `${FIELD_NAME}` placeholders locally and review provider commands before running them.

## Local build

With Node.js 20 or later, run from the repository root:

```sh
npm ci --ignore-scripts
npm run validate
npm test
npm run build
```

The build reads `connectors/` and `icons/` and writes `dist/catalog.json`, `dist/stats.json`, and `dist/icons/`. The Pages workflow deploys `dist/` on pushes to `main`.

See [Contributing](./CONTRIBUTING.md) for entry and icon guidelines.

[MIT license](./LICENSE) · [Nia Teams](https://nia-teams.com)
