# FinnewsHunter 全局助手全能力调用（Master Plan）

Planned-with: Muse Ember 1.1
Suggested-Impl-Model: Muse Ember 1.1（全部 subplan 由用户指定同一模型实施；主智能体负责验收）
Author: Damon Li
Plan-Id: 2026-12-13-finnews-meta-agent-capabilities
Status: Verified 2026-12-13（SP1–SP4 全部验收通过；实机 V1/V2/V3/V4 通过；Computer Use 直控通道被「Mac 屏幕锁定 + Chrome 窗口跨多显示器」阻断，改用内置浏览器通道完成同脚本验证；MCP 平台投影在 research 模式下挂载，legacy 模式按设计不挂载）

## 背景与根因（截图复现）

用户在个股分析页问全局助手「最近他的新闻有多少？」，助手回复「上下文里没有数据、无法给出数字，建议去页面看」。根因三点（代码证据）：

1. 前端上下文只有路由快照，无页面数据：`frontend/src/components/GlobalAgentDrawer.tsx:128-138` `buildContext()` 仅发 `route/page/stockCode/appearanceMode/themePreference/language/settings`。
2. 后端动作白名单只有 5 个 UI 动作：`backend/app/api/v1/agents.py:1193-1205` `_META_AGENT_SYSTEM` 仅 `navigate/open_stock/set_theme/update_settings/reload_page`，且有规则「上下文 JSON 里没有的数据不要编造」——模型只能拒答。
3. 无工具循环：`backend/app/api/v1/agents.py:1317-1342` 单次 `llm_provider.stream()` 后解析末尾 `agent-actions` 文本块执行，工具结果永不回灌模型。

已有原子能力全部是 REST 接口（`stocks.py` 个股概览/新闻/趋势/K线/行情/搜索/定向爬取；`news.py` 列表/刷新/爬取；`analysis.py` 单条+批量情感分析；`tasks.py` 冷启动/实时爬取/统计；`agents.py` 辩论/追问/搜索执行），只是没有接给全局助手。另：`backend/app/mcp/finnews_server.py` 已有受保护 research MCP（5 工具，`research/contracts.py:623-649` 注册表），但不含平台能力、助手也不消费它。

**目标：平台本身即 agent。全局助手能调用全部底层原子能力（只读查询自动、写操作经确认）；同一工具注册表同源投影为原生工具（助手内）、MCP 工具（外部 Agent）、Skill 工作流（组合编排）。**

## 冻结契约（所有 subplan 共同遵守，禁止私自变更；变更须停下向主智能体报告）

### C1 工具调用文本协议（兼容任意模型的唯一协议）

模型需要数据时先输出正文前导一句 + 一个代码块（最多 3 个调用/轮），然后停止本轮，由后端执行并回灌结果，再继续对话（最多 4 轮工具循环）：

    ```agent-tools
    [{"name": "count_stock_news", "arguments": {"stock_code": "SH600519", "days": 30}}]
    ```

最终回答末尾的 ```agent-actions``` UI 动作协议保持不变（最多 3 个，白名单清洗沿用 `_validate_meta_actions` / `_sanitize_meta_settings_patch`）。

不采用原生 function calling：现 `llm_provider.stream()` 只吐 `delta.content` 且丢弃 `tool_calls`（`agenticx/llms/litellm_provider.py:294-339`），各 OpenAI 兼容网关对 `tools` 支持不一；文本协议与任意模型兼容、改动面最小。原生 tool_call 为后续可选升级，不在本计划范围。

### C2 SSE 事件契约（后端→抽屉）

保留：`start / chunk / actions / error / complete`。新增：

- `event: tool_call`，`data: {"id", "name", "arguments", "level"}`（id 为轮内序号字符串 `t{round}-{idx}`）
- `event: tool_result`，`data: {"id", "name", "ok", "summary"}`（summary 为后端生成的短文本，禁止把整表塞进 SSE）
- `event: confirm_required`，`data: {"calls": [{"id","name","arguments","level"}]}`（SP3）：出现该事件的回复以 `complete` 结束且 `data: {"pending_confirm": true}`

`complete` 现有形状 `{"success": true}` 保持；仅追加可选字段，不删除现有字段。

### C3 工具注册表（唯一数据源）

`backend/app/meta_agent/tools.py`：

```python
@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str            # 给模型看的用途说明，含参数语义
    args_model: type[BaseModel] # ConfigDict(extra="forbid")，严格档位/长度
    handler: Callable           # async handler(ctx: ToolContext, args) -> dict（可 JSON 序列化）
    level: Literal["read", "write"]

@dataclass
class ToolContext:
    db: AsyncSession
```

- 股票代码规范化收敛一处 `normalize_stock_code(code) -> (full, short)`：带前缀直透（含 BJ）；裸代码以 6 开头补 SH、其余补 SZ（沿用全仓既有语义，不新造 BJ 规则）。
- handler 直调服务层/DB，禁止 HTTP 自调用（禁止 httpx 回环打自己）。
- 工具结果回灌给模型时强制截断：字符串字段 ≤500 字、列表 ≤20 项、总 JSON ≤6000 字（`meta_agent/loop.py`）。

### C4 v1 工具目录（冻结；alpha-mining、knowledge-graph 不进 v1 注册表，后续按同一注册表扩展）

| 工具 | level | 参数（Pydantic） | 底层复用 |
|---|---|---|---|
| `resolve_stock` | read | `keyword: str(1..64)` | `Stock` 表名称/代码检索 → 回退 `FALLBACK_A_SHARE_STOCKS` 过滤；返回 ≤5 候选 `{code,name,market}` |
| `get_stock_overview` | read | `stock_code` | 复刻 `GET /stocks/{code}` 统计口径（`stocks.py:228-330`） |
| `count_stock_news` | read | `stock_code, days:int=30 (1..365)` | 返回 `total_all / last_7d / last_30d / window_count / analyzed_count / latest_publish_time`，数字只来自 DB；「最近」默认同时给 7/30 天，回答必须写明时间窗 |
| `list_stock_news` | read | `stock_code, limit:int=10 (1..50), sentiment?: positive/negative/neutral, days?: int (1..365)` | `stocks.py:333-409` 同一 `stock_codes @> ARRAY[...]` 过滤 |
| `get_sentiment_trend` | read | `stock_code, days:int=30 (1..180)` | `GET /stocks/{code}/sentiment-trend` 口径 |
| `search_news` | read | `keyword, limit:int=10 (1..50)` | `News.title/content ilike` |
| `get_news_detail` | read | `news_id: int` | 新闻详情 + sentiment（content 截 2000 字） |
| `get_realtime_quote` | read | `stock_code` | `stock_data_service.get_realtime_quote(full_code)` |
| `get_targeted_crawl_status` | read | `stock_code` | `stocks.py:751` 状态口径 |
| `trigger_targeted_crawl` | write | `stock_code, stock_name?: str, days:int=30 (1..90)` | 抽取的 `start_targeted_crawl_for_stock` 助手（SP3 自 `stocks.py:674` 路由抽取，路由行为不变）+ Celery `targeted_stock_crawl_task`；已有运行中任务则返回既有 task 不重复建 |
| `trigger_realtime_crawl` | write | `source:str="sina", force_refresh:bool=false` | `app.tasks.crawl_tasks.realtime_crawl_task.apply_async` |
| `analyze_news_sentiment` | write | `news_id: int` | `analysis_service.get_analysis_service().analyze_news(news_id, db)` + commit |
| `batch_analyze_stock_news` | write | `stock_code, limit:int=5 (1..20), only_unanalyzed:bool=true` | 未分析口径 `sentiment_score IS NULL`（与概览统计一致）；逐条独立 session（沿用 `analysis.py:119-160` 模式） |
| `start_quick_analysis` | write | `stock_code` | `stock_data_service.get_debate_context` + 最新 5 条标题 → LLM quick prompt（handler 内自带最小 prompt，禁止 import agents.py 避循环导入）；`asyncio.wait_for(..., timeout=180)`；只回 `analysis` 前 3000 字 |

### C5 写操作确认门（两段协议，禁止同请求阻塞等待）

1. 模型请求的工具含 write 且请求未携带确认 → 后端不执行任何 write（同轮 read 可先执行）， emit `confirm_required` 后结束本轮（`complete{pending_confirm:true}`）。
2. 前端在该条助手消息上渲染确认卡（工具名+参数+确认/取消）。
3. 用户点「确认执行」→ 前端以新请求发送：`message="确认执行：{工具中文名}"` + 新字段 `confirmed_tool_calls: [{"name","arguments"}]`。后端先校验并执行已确认工具（结果注入对话），再进入正常工具循环。
4. 用户点「取消」→ 前端发送普通消息「取消执行刚才的操作」，不带确认字段。
5. `MetaAgentChatRequest` 新增 `confirmed_tool_calls: Optional[List[ConfirmedToolCall]]`（`name:str, arguments:dict`，extra=forbid）；未在注册表或参数非法 → 忽略该项并在工具结果中说明，不执行、不 500。

### C6 回答接地规则（写入系统提示）

- 数字与事实只能引用工具结果；工具结果为空/不足时明说「库里暂无足够数据」并可提议触发爬取（write 须走确认门，不得自作主张）。
- 用户问「最近」而工具给了多时间窗时，回答写明各时间窗数字。
- 上下文 `stockCode` 作为默认标的；名称类问题先用 `resolve_stock` 落地为代码再查数，禁止凭模型记忆写数字。

## 需求（FR/NFR）与验收映射

- FR-1 只读工具循环：SP1。AC-1.1 `backend/tests/test_meta_agent_tools.py` 全过：规范化、schema 拒绝额外字段、文本块解析、假 provider 两轮脚本下 SSE 含 `tool_call→tool_result→chunk` 且最终回答含真实数字；AC-1.2 工具非法/执行失败时错误回灌不中断整轮。
- FR-2 抽屉工具卡片呈现：SP2。AC-2.1 前端 `npm run build` 成功；AC-2.2 工具调用在消息内以卡片渲染（运行态→完成态→摘要），空态文案与建议问题体现数据能力。
- FR-3 写工具 + 确认门：SP3。AC-3.1 `backend/tests/test_meta_agent_write_tools.py`：未确认时 `confirm_required` 且写 handler 零执行；携带 `confirmed_tool_calls` 时执行且结果回灌；批量上限、`trigger_targeted_crawl` 去重助手不破坏既有路由行为（既有相关测试不回归）；AC-3.2 前端 build 成功，确认卡可点确认/取消。
- FR-4 MCP 平台投影：SP4。AC-4.1 `backend/tests/test_meta_agent_mcp_platform.py`：`tools/list` 恰为注册表全集（前缀 `finnews_platform.`）、一次 read 调用 structuredContent 与文本 JSON 一致、异常不泄漏堆栈。
- FR-5 Skill 工作流包：SP4。AC-5.1 `skills/finnews-platform/SKILL.md` 存在且含工作流与工具清单；`scripts/finnews_cli.py` stdlib-only，`--help`/count 子命令对真实 API 可跑通。
- FR-6 全链路实机：主智能体验收。AC-6 Computer Use 按下方 V1–V4 脚本留证。
- NFR-1 不改既有 REST 路由外部行为（SP3 抽取助手为等价重构）；NFR-2 不改依赖锁、不新增第三方依赖；NFR-3 工具结果与参数全程有上限（防上下文/token 爆炸）；NFR-4 既有 `agent-actions` UI 动作行为不变。

## 子计划拆分（顺序实施，文件所有权互斥）

| 子计划 | 内容 | 唯一文件所有权 | 依赖 |
|---|---|---|---|
| SP1 `2026-12-13-finnews-meta-tools-sp1-readonly-loop.plan.md` | 注册表 + 8 只读工具 + 循环 + 系统提示 | 新增 `backend/app/meta_agent/{__init__,tools,loop}.py`；改 `backend/app/api/v1/agents.py` 仅 meta-agent 区段（约 1159-1361 行）；新增 `backend/tests/test_meta_agent_tools.py` | 无 |
| SP2 `2026-12-13-finnews-meta-tools-sp2-frontend-toolcards.plan.md` | 抽屉工具卡片 + SSE 消费 + 文案 | 改 `frontend/src/components/GlobalAgentDrawer.tsx`；可新增 `frontend/src/components/meta-agent/ToolCallCard.tsx` | SP1 的 C2 契约 |
| SP3 `2026-12-13-finnews-meta-tools-sp3-writetools-confirm.plan.md` | 5 写工具 + 1 状态工具 + 确认门后端 + 确认卡前端 | 改 `tools.py/loop.py/agents.py` meta 区段；`stocks.py` 抽取助手一处；`GlobalAgentDrawer.tsx` 确认卡；新增 `backend/tests/test_meta_agent_write_tools.py` | SP1、SP2 |
| SP4 `2026-12-13-finnews-meta-tools-sp4-mcp-skill.plan.md` | MCP 平台投影 + Skill 包 + CLI | 新增 `backend/app/mcp/platform_server.py`；改 `backend/app/mcp/__init__.py`、`backend/app/main.py` 挂载数行；新增 `backend/tests/test_meta_agent_mcp_platform.py`、`skills/finnews-platform/{SKILL.md,scripts/finnews_cli.py}` | SP1 注册表（SP3 后全集） |

实施约束（全部子计划）：不得 commit/push；不得重启/杀掉正在运行的后端 8000 与前端 3000 进程；不得改依赖锁；完成后更新本子计划 Status 行并逐条回报 AC 命令与结果；发现契约冲突停手报告，不私自变更 C1–C6。

## 最终实机验收脚本（主智能体，Computer Use）

前置：记录地面真值 `curl /api/v1/stocks/SH600519`（验收时点 total_news=2、最新 2026-12-09）；重启后端使新代码生效（cwd `backend`，`/opt/miniconda3/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`），前端 vite 3000 保持不动靠 HMR。

- V1 查数：打开 `http://localhost:3000/stock/SH600519` → 开全局助手 → 问「贵州茅台最近的新闻有多少条？」→ 预期出现 `count_stock_news` 工具卡片，回答数字与地面真值一致（总量/近窗/最新时间）。
- V2 名称落地：问「打开宁德时代的个股分析」→ 预期 `resolve_stock` 工具卡片 + 已打开 SZ300750 的动作 pill，页面跳转。
- V3 写确认：问「帮贵州茅台触发一次定向爬取」→ 预期确认卡 → 点「确认执行」→ 工具结果出现 task_id；再问「爬取进度怎么样」→ `get_targeted_crawl_status` 给出状态。（若执行环境无 Celery worker，只验收「已创建任务记录并返回 task_id」为止，如实记录。）
- V4 情感分析：问「分析一下贵州茅台最新那条新闻的情感」→ 确认卡 → 确认 → 回答含情感结论与分数（依赖真实 LLM；失败则如实记录错误证据，不假装通过）。

## In scope / Out of scope

In：全局助手工具循环、只读 9 工具、写工具 5+状态 1、确认门、抽屉工具卡片与确认卡、MCP 平台投影、Skill 包与 CLI、对应测试。
Out：原生 function calling 迁移；alpha-mining/knowledge-graph 工具化；debate 全流程多轮工具化（v1 只做 `start_quick_analysis`）；research MCP 五工具与 DTO 契约变更；任何既有页面功能改版；部署/生产配置。

## 风险与停止条件

- 模型不按 ```agent-tools 格式输出 → 解析失败走 repair 回灌一轮，仍失败则当最终回答（剥离残块）；禁止整轮 500。
- 假 provider 测试只证明循环逻辑；真模型遵从度由 V1–V4 实机兜底。
- Postgres `ARRAY @>` 语法不可用于 sqlite，handler 测试用伪 session，不引入测试 DB 迁移。
- 任一子计划触碰所有权外文件、需改依赖、需改 C1–C6 契约 → 停止并报告根因。
