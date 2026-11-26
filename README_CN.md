# Nia Connector Registry

[English](./README.md) · [Nia Connectors](https://github.com/nia-teams/nia-connectors)

让 **Claude Code、Codex、Cursor、Antigravity** 等海外 AI 用上数百个常用服务（以国内服务为主）的公开目录，配合 [Nia Connectors](https://github.com/nia-teams/nia-connectors) 使用。

## 连接器目录

[浏览全部连接器](./CONNECTORS.md)，按分类查看名称、类型和认证方式。

- [catalog.json](https://nia-teams.github.io/nia-connector-registry/catalog.json)：双语连接器信息、连接设置，以及可选的用法示例和品牌图标。
- [stats.json](https://nia-teams.github.io/nia-connector-registry/stats.json)：按连接器类型、分类和认证方式的实时统计。

| 认证方式 | 配置 |
| --- | --- |
| `none` | 无需在目录中配置凭据。 |
| `api-key` | 在本地配置或凭证管理器中填写凭据。 |
| `mcp-oauth` | 使用支持 MCP OAuth 发现、动态客户端注册（DCR）和 S256 PKCE 的客户端。 |
| `nia-oauth` | 在 Nia Connectors 中通过 Nia Teams OAuth 代理登录。代理保管应用密钥。 |
| `cli-auth` | 使用服务商的命令行工具登录。 |

MCP 条目定义远程 HTTPS 端点或本地 stdio 命令；命令行条目列出本地可执行程序，不属于 MCP 服务。目录不含真实凭据，需在本地填写 `${FIELD_NAME}` 占位字段，并在执行前核对服务商命令。

## 本地构建

使用 Node.js 20 或更新版本，在仓库根目录运行：

```sh
npm ci --ignore-scripts
npm run validate
npm test
npm run build
```

构建读取 `connectors/` 和 `icons/`，生成 `dist/catalog.json`、`dist/stats.json` 和 `dist/icons/`。推送 `main` 后，工作流会将 `dist/` 发布到 GitHub Pages。

条目与图标规范见[贡献指南](./CONTRIBUTING.md)。

[MIT 许可证](./LICENSE) · [Nia Teams](https://nia-teams.com)
