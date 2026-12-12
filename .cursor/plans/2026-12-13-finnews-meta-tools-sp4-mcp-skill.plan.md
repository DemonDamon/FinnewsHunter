# SP4：MCP 平台投影 + Skill 工作流包

Planned-with: Muse Ember 1.1
Suggested-Impl-Model: Muse Ember 1.1
Author: Damon Li
Plan-Id: 2026-12-13-finnews-meta-tools-sp4-mcp-skill
Parent-Plan: .cursor/plans/2026-12-13-finnews-meta-agent-capabilities.plan.md
Status: Verified 2026-12-13（mcp==1.30.0 环境下 platform+research MCP 共 6 passed、CLI count/resolve 与地面真值一致；legacy 模式按设计不挂载 /mcp-platform，research 模式配置 hosts/origins 后挂载）

## 目标

同一个 `meta_agent.tools.REGISTRY` 除了喂全局助手，对外再投影为一台独立 MCP Server（`finnews_platform.*`），并打包一个 Skill 工作流（SKILL.md + stdlib CLI），使 Near/Cursor/Claude 等外部 Agent 与无 MCP 环境都能调用平台原子能力。research MCP 五工具与契约零改动。

## 唯一文件所有权

- 新增 `backend/app/mcp/platform_server.py`
- 改 `backend/app/mcp/__init__.py`（仅追加导出）
- 改 `backend/app/main.py`：仅在 research MCP 挂载区段附近（约 419-421 行）追加平台挂载数行；禁止其他改动
- 新增 `backend/tests/test_meta_agent_mcp_platform.py`
- 新增 `skills/finnews-platform/SKILL.md`
- 新增 `skills/finnews-platform/scripts/finnews_cli.py`
- 本计划 Status 行

禁止：改 `research/*`、`finnews_server.py`、`contracts.py`、`composition.py`、`config.py`、依赖锁；禁止 commit；禁止重启运行进程；CLI 只允许标准库（urllib），不得引入 httpx/requests（backend venv 有不代表外部 skill 环境有）。

## platform_server.py 精确设计（复刻 finnews_server.py 骨架，不复制其主体错误）

先通读 `backend/app/mcp/finnews_server.py` 与 `backend/tests/research/test_finnews_mcp_server.py`，按其实际 SDK 用法（mcp 1.30.0：`Server`、`StreamableHTTPSessionManager`、`StreamableHTTPASGIApp`、`TransportSecuritySettings`、`AuthenticationMiddleware` + `PrincipalContextMiddleware` + `ResearchBearerAuthBackend(ResearchTokenVerifier(...))`）实现工厂：

```python
def create_platform_mcp_app(*, session_factory, token_verifier, clock, allowed_hosts, allowed_origins, tool_registry=None) -> FinnewsPlatformMCPApp:
    # 返回 dataclass: app, manager, lifespan, readiness（镜像 FinnewsMCPApp 形状）
```

- `tool_registry` 缺省 `meta_agent.tools.REGISTRY`；工具定义遍历注册表：MCP 名 `finnews_platform.{name}`，description=ToolSpec.description，inputSchema=`spec.args_model.model_json_schema()`，断言根 `additionalProperties is False`（不满足直接 raise，fail-closed，同 finnews_server._schema）。
- `call_tool`：名不在映射→安全错误信封；`bind_mcp_principal_context(scope, clock)` 取 principal（与 research 同模式，principal 不入共享状态——本平台 handler 实际不按 principal 过滤数据，v1 为单租户本地应用，代码注释明示该限制与其同源风险面由同一 Bearer 大门把守）；`args_obj = spec.args_model.model_validate(arguments)`；`async with session_factory() as db: result = await spec.handler(ToolContext(db=db), args_obj)`。
- 成功：`structuredContent=result(dict)`，唯一 TextContent 为同一 dict 的紧凑 JSON，`isError=False`。
- 失败：`ValueError/TypeError→{"error":{"code":"invalid_request","message":"arguments invalid"}}`；其他异常→`{"code":"internal_error","message":"tool execution failed","retryable":true}`，`isError=True`；永不回显堆栈/SQL/原始输入。
- `allowed_hosts/allowed_origins` 空→raise（与 research 一致，拒绝无策略挂载）。
- lifespan 用 `manager.run()` exactly once 的 asynccontextmanager，readiness dict 同步翻转（镜像 research 实现细节，读源码后复刻）。

## main.py 挂载（数行，条件与 research 同源）

research 组件存在且 identity_verifier 可得、且 `settings.RESEARCH_MCP_ALLOWED_HOSTS/ORIGINS` 非空时才构造 platform app 并 `app.mount(f"{settings.API_V1_PREFIX}/mcp-platform", platform_app.app)`；lifespan 需把 platform lifespan 并入既有 lifespan——先读 `main.py` 现lifespan 组装方式（约 398-430 行与 composition 的 lifespan 返回），若需改 composition 则**停手报告**（所有权外），改为在 main.py 层以 `AsyncExitStack` 同时进入两个 lifespan（仅动 main.py）。`session_factory` 用 `app.core.database.AsyncSessionLocal`（读确认导出名）。

## 测试（test_meta_agent_mcp_platform.py）

复刻 research MCP 测试的 ASGI 客户端模式（读该文件后照其 fixture/token 桩做法）：
- `tools/list` 名称集合恰等于 `{f"finnews_platform.{n}" for n in REGISTRY}` 且数量=注册表大小；
- 用注入的桩注册表（含 1 个 read 桩工具返回 `{"total_all": 2}`）call 成功：structuredContent==json.loads(text)、isError=false；
- 未知工具名→isError=true 且文本无堆栈字样；参数非法→isError=true；
- 无 token→被拒（401/403 其一，按既有中间件实际行为断言，不猜）。

## SKILL.md 与 CLI

`skills/finnews-platform/SKILL.md`（frontmatter 含 `name: finnews-platform`、`description:` 触发场景）正文含：
- 能力与工具对照表（注册表全集 + level + 参数一句话）；
- 工作流 A「个股新闻速览」：resolve_stock→count_stock_news→(回复数字;用户要求明细再 list_stock_news)；
- 工作流 B「补数并分析」：count 不足→提议并经确认 trigger_targeted_crawl→轮询 get_targeted_crawl_status→batch_analyze_stock_news→get_sentiment_trend 汇总；
- 工作流 C「个股快速分析」：resolve→list 最新新闻→start_quick_analysis→带引用汇总（写操作须用户确认，外部 Agent 侧由宿主确认 UI 承担）；
- 接地规则同 Master C6；MCP 端点（`/api/v1/mcp-platform`，Streamable HTTP，需 Bearer 与 research 同源配置）与 CLI 两种接入说明。

`scripts/finnews_cli.py`：纯标准库 `urllib.request`；环境变量 `FINNEWS_API_BASE_URL`（缺省 `http://127.0.0.1:8000/api/v1`）；子命令 argparse：
`resolve <keyword>` / `overview <code>` / `count <code> [--days N]` / `news <code> [--limit N]` / `status <code>` / `meta-chat <message>`（POST /agents/meta-agent/chat 后打印 SSE 原文；注意该端点名以实际 router prefix 为准——先核 `api/v1/__init__.py` 与 main 的 prefix 拼法再写默认路径）；
输出 JSON 美化；HTTP 错误打印 status+body 前 500 字并 exit!=0。

## AC（逐条执行并回报）

1. `cd backend && python -m pytest tests/test_meta_agent_mcp_platform.py tests/test_meta_agent_tools.py tests/test_meta_agent_write_tools.py -q` 全过；research MCP 既有测试 `tests/research/test_finnews_mcp_server.py` 不回归。
2. `python -m py_compile app/mcp/platform_server.py app/main.py` 通过；`python skills/finnews-platform/scripts/finnews_cli.py --help` 成功；对运行中后端（只读命令）跑 `count SH600519` 与 `resolve 贵州茅台` 各一次，输出与 `curl /stocks/SH600519` 地面真值一致（**注意：8000 上跑的是旧进程，本期新代码未重启；CLI 走 REST 的命令不受影响， meta-chat 命令为旧行为，记录即可**）。
3. `git diff --stat` 证明 research/* 零改动；`git diff --check` 通过。

## 停止条件

main.py 挂载若必须改 composition/config 才能成立 → 停手报告并给出最小替代方案，不越权改文件；SDK 用法与 finnews_server 实际代码不一致处以源码为准并在交接注明差异；禁止为让测试过而放宽 allowed_hosts/origins 或关闭鉴权。
