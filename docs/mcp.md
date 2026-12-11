# 模型调用 MCP

端点：`POST /mcp`，Streamable HTTP（单次 JSON 响应，无会话或 SSE）。不需要给模型管理员账户，浏览器登录 Cookie 不能用于 MCP。模型客户端必须从自己的密钥库把独立的 MCP 令牌传入 `Authorization: Bearer …`。在远程部署时必须使用 HTTPS；不要把令牌放在 URL、提交记录、截图或模型消息里。未配置 MCP 令牌时不能访问该端点。浏览器发来的 `Origin` 只在与服务配置匹配时允许；原生 MCP 客户端通常不发送该头。

支持：

| 工具 | 用途 |
| --- | --- |
| `get_workbench` | 读取草稿版本、候选工作项、版本修订号和当前规则 |
| `create_release` | 新增工作台版本草稿，不会在 GitHub 发版 |
| `add_release_pr` / `add_release_issue` | 传 GitHub 链接，把已有 PR 或 Issue 加入工作台，默认待处理。依赖和解决关系填同一版本内的工作项 ID |
| `upload_test_record` | 提交本次实测结论，附 Markdown、文本或 PNG/JPEG；文件用标准 Base64 编码，不加 Data URL 前缀。使用实际测试的版本修订号，可用 `item_id` 关联条目；单项通过不等于整批通过 |

不能替代管理员审批、改规则，不能创建/更改/合并远程 PR 或 Issue，也不能执行命令、对任意 URL 发请求或发布版本。截图和报告只应使用经过授权的测试数据。

## 客户端配置

选择 Streamable HTTP transport，将地址设为 `https://<your-host>/mcp`，把独立令牌放在客户端的请求头密钥配置中。客户端初始化完成后通过 `tools/list` 获取准确的参数定义。以下用于本地验证，设 `DESK_MCP_URL`（例如 `http://127.0.0.1:8080/mcp`）和已注入到环境的 `DESK_MCP_TOKEN`：

```sh
curl -fsS "$DESK_MCP_URL" \
  -H "Authorization: Bearer $DESK_MCP_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}}'
```

根据初始化返回的版本，在后续请求里带 `MCP-Protocol-Version`。例如按标准握手先发送 `notifications/initialized`（无 `id`），再列工具：

```sh
curl -fsS "$DESK_MCP_URL" \
  -H "Authorization: Bearer $DESK_MCP_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2025-11-25' \
  --data '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
```

调用示例：

```json
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"create_release","arguments":{"version":"v0.2.0-rc.1","summary":"前后端 RC 草稿"}}}
```

建议顺序：先读取规则和版本 → 加入候选 → 重新读取最新修订号 → 在云端实际测试 → 上传测试记录 → 由管理员在页面上复核。已过期的测试不能作为发版依据。
