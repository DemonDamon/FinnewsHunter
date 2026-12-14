---
name: finnews-platform
description: 调用 FinnewsHunter 平台原子能力（个股新闻查数、列表、情感趋势、定向爬取、情感分析、快速分析）。当用户询问某只 A 股的新闻数量/最新新闻/情感趋势，或要求补数爬取、分析新闻情感、做个股快速分析时使用。优先用 MCP 工具 finnews_platform.*，无 MCP 环境用 scripts/finnews_cli.py 走 REST。
---

# FinnewsHunter 平台能力（finnews-platform）

同一个工具注册表（`backend/app/meta_agent/tools.py` 的 `REGISTRY`）有三种投影：全局助手内建工具、MCP 工具 `finnews_platform.*`、本 Skill 的 CLI/工作流。工具名、参数与注册表同源，不要自创工具或参数。

## 接地规则（与全局助手 C6 一致）

- 数字与事实只能引用工具结果；结果为空/不足时明说「库里暂无足够数据」，不要编造数字、标题或行情。
- 用户问「最近」时写明时间窗：`count_stock_news` 同时返回总量、近 7 天、近 30 天与指定窗口数量，回答必须带时间窗说明。
- 名称类问题先用 `resolve_stock` 落地为完整代码（带 SH/SZ/BJ 前缀），不要凭记忆写代码。
- 问价格先 `get_realtime_quote`；行情为空，或用户要 K 线、走势、价量时改用 `get_kline`。没有工具结果就不要写价格或成交量。
- 写操作（`level=write`）必须先取得用户确认再调用；外部 Agent 侧由宿主的确认 UI 承担，无确认 UI 时必须在对话中先提议并等待用户回复「确认」。

## 工具对照表（注册表全集 15 个）

| 工具 | level | 参数 | 一句话说明 |
|---|---|---|---|
| `resolve_stock` | read | `keyword: str` | 按名称/代码查股票，返回 ≤5 个候选 `{code,name,market}` |
| `get_stock_overview` | read | `stock_code: str` | 个股概览：新闻总量、已分析数、平均/近 7 天情感、趋势、最新时间 |
| `count_stock_news` | read | `stock_code: str, days: int=30` | 新闻数量：总量/近7天/近30天/窗口数量/最新发布时间 |
| `list_stock_news` | read | `stock_code: str, limit: int=10, sentiment?: positive/negative/neutral, days?: int` | 个股新闻列表（时间倒序，可按情感与天数筛选） |
| `get_sentiment_trend` | read | `stock_code: str, days: int=30` | 每日情感趋势：日均情感分与正/负/中性计数 |
| `search_news` | read | `keyword: str, limit: int=10` | 按关键词搜新闻标题与正文 |
| `get_news_detail` | read | `news_id: int` | 单条新闻详情（正文截断 2000 字，含情感分） |
| `get_realtime_quote` | read | `stock_code: str` | 实时行情（可能为空，为空如实说明） |
| `get_kline` | read | `stock_code: str, limit: int=60` | 日线前复权价量摘要（区间、最新 OHLC、涨跌幅、均量）；`bars=0` 表示暂无 K 线 |
| `get_targeted_crawl_status` | read | `stock_code: str` | 最近一次定向爬取状态，无任务返回 `idle` |
| `trigger_targeted_crawl` | write | `stock_code: str, stock_name?: str, days: int=30` | 为个股触发定向爬取（须用户确认），有在跑任务则返回既有任务 |
| `trigger_realtime_crawl` | write | `source: str="sina", force_refresh: bool=false` | 触发一次实时新闻刷新爬取（须用户确认） |
| `analyze_news_sentiment` | write | `news_id: int` | 对单条新闻做情感分析（须用户确认） |
| `batch_analyze_stock_news` | write | `stock_code: str, limit: int=5, only_unanalyzed: bool=true` | 批量分析个股新闻情感（须用户确认） |
| `start_quick_analysis` | write | `stock_code: str` | 个股快速分析五段输出（须用户确认） |

## 工作流 A：个股新闻速览（只读）

1. 名称不确定时先 `resolve_stock(keyword)`，取候选的完整 `code`。
2. `count_stock_news(stock_code, days=30)` 拿到数字。
3. 直接回复数字（写明时间窗）；只有用户要求明细时才 `list_stock_news(stock_code, limit=…)` 展开列表。

## 工作流 B：补数并分析（写操作，须确认）

1. `count_stock_news` 发现数量不足（或用户明确要补数）→ 向用户提议定向爬取并等待确认。
2. 确认后 `trigger_targeted_crawl(stock_code, stock_name?, days)`。
3. 轮询 `get_targeted_crawl_status(stock_code)` 直到任务完成（`idle` 表示无任务，不要误报完成）。
4. `batch_analyze_stock_news(stock_code, limit=…)`（如需情感）→ `get_sentiment_trend(stock_code, days)` 汇总趋势后回答。

## 工作流 C：个股快速分析（写操作，须确认）

1. `resolve_stock` 落地代码 → `list_stock_news(stock_code, limit=5)` 看最新新闻（分析时引用这些标题/时间作为依据）。
2. 确认后 `start_quick_analysis(stock_code)`。
3. 汇总时带引用来源（新闻标题与发布时间），数字仍以工具结果为准，不自行推算。

## 接入方式

### MCP（Streamable HTTP）

端点：`/api/v1/mcp-platform`（完整地址如 `http://127.0.0.1:8000/api/v1/mcp-platform`），需 Bearer Token，与 research MCP（`/api/v1/mcp`）同源身份配置。工具名为 `finnews_platform.{registry_name}`，`tools/list` 与注册表全集一一对应。该端点的挂载仅在 research 模式启用且配置了 allowed hosts/origins 时存在（见 `backend/app/main.py`）。

### CLI（无 MCP 环境）

纯标准库脚本：`skills/finnews-platform/scripts/finnews_cli.py`。基址默认 `http://127.0.0.1:8000/api/v1`，可用环境变量 `FINNEWS_API_BASE_URL` 覆盖。

```bash
python skills/finnews-platform/scripts/finnews_cli.py resolve 贵州茅台
python skills/finnews-platform/scripts/finnews_cli.py count SH600519 --days 30
python skills/finnews-platform/scripts/finnews_cli.py overview SH600519
python skills/finnews-platform/scripts/finnews_cli.py news SH600519 --limit 5
python skills/finnews-platform/scripts/finnews_cli.py status SH600519
python skills/finnews-platform/scripts/finnews_cli.py meta-chat "贵州茅台最近的新闻有多少条？"
```

子命令到 REST 的映射：`resolve`→`GET /stocks/search/realtime`，`overview`/`count`→`GET /stocks/{code}`，`news`→`GET /stocks/{code}/news`，`status`→`GET /stocks/{code}/targeted-crawl/status`，`meta-chat`→`POST /agents/meta-agent/chat`（打印 SSE 原文）。HTTP 错误时打印状态码与响应体前 500 字并以非零码退出。
