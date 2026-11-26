# Maintaining Nia Connector Registry

Publish only public connection metadata: the hub sends MCP traffic to providers locally, and pre-registered app secrets live only on the stateless OAuth broker.

## Catalog contract

- `connectors/` and `icons/` are sources; `schema/connector.schema.json` and `scripts/validate.mjs` define the contract and publishing checks. `dist/` is a generated Pages artifact.
- [Nia Connectors](https://github.com/nia-teams/nia-connectors) owns connector execution, local credentials, and the single downstream Streamable HTTP `/mcp` endpoint. Registry entries describe upstream connections; CLI entries are metadata only.
- Keep `client_secret` and real credentials out of entries and assets. Use stable IDs, bilingual display text, public vendor docs, and self-contained icons.

## Entry verification

- For `nia-oauth`, confirm the connector ID already has a matching provider entry on the `nia-teams.com` OAuth broker. Without that configuration, the broker rejects token exchange even if the registry entry validates.
- For `mcp-oauth`, finding `registration_endpoint` in `.well-known` is not enough. Check discovery and PKCE S256, make an authorized test DCR `POST`, and confirm the `/authorize` page accepts the hub redirect URI before adding the entry.
- `npm run validate` performs static schema, content, and asset checks; it never executes stdio or CLI commands. For new or changed stdio/CLI entries, verify package names, binaries, and arguments against official or trusted sources. Check for shell injection and suspicious paths.

## Sync and verify

Sync schema or auth changes with the validator, build, tests, and the hub's `shared/catalog.ts`. Check compatibility with the generated catalog. When entries change, regenerate `CONNECTORS.md` and update counts in both READMEs and the hub READMEs.

From the repository root with Node.js 20 or later:

```sh
npm ci --ignore-scripts
npm run validate
npm test
npm run build
node scripts/generate-connectors-md.mjs
```

In a new GitHub repository, set **Settings → Pages → Source** to **GitHub Actions** before deployment.
