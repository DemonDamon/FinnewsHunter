# FinnewsHunter Baseline Index

这是 S2 的检索地图。符号和行号会变。引用任何能力前，用 Read/Grep 在当前工作区复核，并把实际 `path:lines + symbol` 写进 Gap 报告。本文件里的路径不能单独当 Evidence。

只检查与用户目标共享职责的表面。在 `Checked scope` 里写明查过和没查过的表面。

## Surfaces

### research

领域研究栈。公开契约、账本、证据、快照、身份都在这里。

- `backend/app/research/contracts.py`：`TOOL_REGISTRY` 与 C1 DTO。`contracts.py` 是唯一 DTO 源。
- `backend/app/research/ports.py`、`errors.py`：内部值对象、`Protocol`、`DomainError`。
- `backend/app/research/auth.py`：`LocalRS256IdentityVerifier`、`ResearchAuthorizer`。
- `backend/app/research/identity_context.py`：HTTP/MCP 身份绑定。客户端传来的 `principal_id` 不能变成 `Principal`。
- `backend/app/research/evidence.py`：`DeterministicEvidenceAdmission`、`EvidenceRegistrationService`。
- `backend/app/research/ledger.py`：`ResearchLedger`。
- `backend/app/research/snapshot.py`：`ResearchSnapshotService`。
- `backend/app/research/service.py`：`ResearchApplicationService`。
- `backend/app/research/models.py`、`db.py`、`repositories.py`：`research_` 表与独立 engine。
- `backend/app/research/composition.py`：`build_research_components`。
- `backend/app/api/v1/research.py`：`POST /runs`、`GET /runs/{id}`、`GET /runs/{id}/events`、`GET /evidence/{id}`。
- `backend/app/mcp/finnews_server.py`：`create_finnews_mcp_app`。`APP_MODE=research` 且研究启用时，`backend/app/main.py` 把它挂到 `{API_V1_PREFIX}/mcp`。
- `backend/tests/research/`：验收证据优先引用这里的现有测试，或写明提议的新测试文件。
- 契约说明：`docs/contracts/research-v1.1/README.md`、`docs/contracts/research-v1.1/ports.md`。生成物在 `schemas/`、`fixtures/`、`manifest.json`。不要手改第二套 schema。
- 产品不变量说明：`docs/architecture/agent-first.md`。它不是实现证据。

公开 MCP 工具只有这五个：`finnews.search_articles`、`finnews.get_evidence`、`finnews.get_market_snapshot`、`finnews.start_research`、`finnews.get_run`。

### legacy-news

旧新闻产品。只有用户目标涉及采集、分析、Agent、知识图谱或前端时才查。这里的缺口不是 research 栈的缺口。

- `backend/app/financial/`：provider 与新闻/股票模型。
- `backend/app/tools/`：各站点 crawler。
- `backend/app/agents/`、`backend/app/services/`、`backend/app/knowledge/`。
- `backend/app/api/v1/news.py`、`analysis.py`、`stocks.py`、`tasks.py`。
- `frontend/`。

### dependency

AGX 是锁版本的依赖，不是本仓库里的源码树。

- 先读 `docs/compatibility/agx-research-baseline.md`，记下文档里的 pin。文档不是运行时行为。
- 只有机制确实落在 AGX runtime（Flow、tool、hook、session）上时，才把兄弟检出 `/Users/damon/myWork/AgenticX` 当作外部上下文。记录那个检出自己的 SHA。不要用它代替 FinnewsHunter 的 baseline，也不要在那里改代码。

## Invariants

采纳方案必须守住这些边界。破坏任意一条时，Gap 的 `Invariant impact` 不能是 `none`，优先级不能高于 P2，除非用户在本次请求里明确打开了契约修订。

- `ResearchRun` 是领域运行的权威。AGX session、Celery result、模型 FinalEvent 都不能代替它。正式 Brief 只能由账本在校验后原子发布。
- 证据登记来源、许可、可得时点与版本。`published_at` 不等于系统首次取得该版本的 `available_at`。固定 `as_of` 只读已登记版本，不在查询里 live refresh。
- 快照冻结后不能追加资料。新资料需要新 run 和新 `request_id`。
- 事实主张必须引用同一 run 快照里的证据。
- 市场数字是十进制字符串，并带单位和币种。fixture、`is_mock`、随机行情、旧分析正文、向量 payload 不是生产证据。
- 模型只能生成候选和受约束审阅。身份、时间、许可、数值这些确定性检查不能被模型推翻。
- `license_revoked` 只出现在 `completed` run，且 `brief` 为 `null`。其他 `completed` run 必须有非空 Brief。
- 实体 ID 在 DTO 与 Evidence 内是 `CN.<market>.<six digits>`。`SH600519` 这类短码只在工具输入边界规范化。
- `Principal`、`BearerCredential`、`ExecutionToken`、`RunLease` 等内部类型不进入 C1 公开 DTO、MCP envelope、HTTP body、audit/event JSON、Celery payload 或日志。`ExecutionToken` 只持久化 fingerprint。
- 稳定失败是 `DomainError`。传输层只暴露 `as_contract_error()` 的安全码，不附 stack、token、SQL 或上游原文。

## Not evidence

- `README.md` 的功能清单和架构图。
- `.cursor/plans/` 里的计划状态。
- `origin=fixture`、`example.invalid`、`license_status=not_applicable` 的契约 fixture。
- 未在本次请求中实际执行的 pytest、Compose 或镜像构建。
- 模型、爬虫或搜索工具返回的行情与新闻正文。
