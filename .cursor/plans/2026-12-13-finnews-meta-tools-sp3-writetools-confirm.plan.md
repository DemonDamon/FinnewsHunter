# SP3：写工具（爬取/情感/快速分析）+ 确认门

Planned-with: Muse Ember 1.1
Suggested-Impl-Model: Muse Ember 1.1
Author: Damon Li
Plan-Id: 2026-12-13-finnews-meta-tools-sp3-writetools-confirm
Parent-Plan: .cursor/plans/2026-12-13-finnews-meta-agent-capabilities.plan.md
Status: Verified 2026-12-13（确认门两段协议实机通过：未确认零执行→确认执行任务 26825 落库→V4 情感分析 positive/+0.60 与库记录一致；两处越界最小改动经主智能体接受）

## 目标

按 Master C4/C5 登记写工具与状态工具，实现「未确认不执行、确认后执行并回灌」的两段确认门（后端 + 抽屉确认卡）。覆盖用户点名的触发爬取、触发情感分析、分析个股三类动作。

## 唯一文件所有权

- 改 `backend/app/meta_agent/tools.py`（追加写工具与 `get_targeted_crawl_status`，SP1 的 read 部分勿改语义）
- 改 `backend/app/meta_agent/loop.py`（确认分流纯函数与 summary 扩展）
- 改 `backend/app/api/v1/agents.py` 仅 meta 区段（`MetaAgentChatRequest`、`generate_meta_agent_stream`、`meta_agent_chat`）
- 改 `backend/app/api/v1/stocks.py`：仅把 `POST /{stock_code}/targeted-crawl`（约 674-749 行）的函数体抽取为模块级助手 `async def start_targeted_crawl_for_stock(db, code, stock_name, days) -> dict`，路由改为调用助手并保持 `TargetedCrawlResponse` 形状/文案/状态码完全一致；禁止其他改动。
- 改 `frontend/src/components/GlobalAgentDrawer.tsx`（确认卡 + send 扩展；SP2 的 toolCalls 渲染勿回退）
- 新增 `backend/tests/test_meta_agent_write_tools.py`
- 本计划 Status 行

禁止：改依赖、commit、重启 8000/3000、改 debate 路由行为、直接对运行库真实触发爬取/分析（验证只能用假对象/桩），禁止 import `agents.py` 进 tools.py（循环导入）。

## 后端精确设计

### tools.py 追加（参数见 Master C4 表，逐项照建，extra=forbid）

- `get_targeted_crawl_status(stock_code)` read：复刻 `stocks.py:751` 起的状态查询口径，返回最近任务 `{task_id,status,crawled_count,saved_count,started_at,completed_at,error_message}`，无任务返回 `{"status":"idle"}`。
- `trigger_targeted_crawl(stock_code, stock_name? , days=30)` write：
  - `full,_ = normalize_stock_code(...)`；`stock_name` 缺省时用 `resolve` 逻辑查 `Stock.name`（查不到用 full 代码）；
  - 调 `stocks.start_targeted_crawl_for_stock(db, full, name, days)`（在 handler 内延迟 import 避循环：`from app.api.v1.stocks import start_targeted_crawl_for_stock`，参照仓内既有延迟导入风格）；
  - 返回助手 dict（应含 success/message/task_id/celery_task_id）。
- `trigger_realtime_crawl(source="sina", force_refresh=false)` write：`from app.tasks.crawl_tasks import realtime_crawl_task`（延迟导入），`task = realtime_crawl_task.apply_async(args=(source, force_refresh))`，返回 `{"celery_task_id": task.id, "source": source}`。单测禁止真投递：handler 内经模块级小函数 `_enqueue_realtime_crawl(source, force_refresh)` 隔离投递点便于 monkeypatch。
- `analyze_news_sentiment(news_id)` write：延迟导入 `get_analysis_service`（`app/services/analysis_service.py:255` 单例工厂），`result = await svc.analyze_news(news_id, ctx.db)`，成功后 `await ctx.db.commit()`（analyze_service 内部是否提交以其实现为准——先读 35-125 行再决定是否额外 commit，不双提交未知语义，交接中注明依据）；返回 `{news_id, sentiment, sentiment_score, confidence, summary(截300字), success}`。
- `batch_analyze_stock_news(stock_code, limit=5, only_unanalyzed=true)` write：先以 ctx.db 查候选 ids（关联过滤同 SP1；`only_unanalyzed` 时加 `News.sentiment_score.is_(None)`）≤limit；逐条用 `AsyncSessionLocal`（`app/core/database.py` 既有导出，读后确认）新 session 调 analyze 并 commit（复刻 `analysis.py:119-160` 并发模式但串行即可，注释说明取舍：串行控 LLM 并发防限流）；返回 `{requested, succeeded, failed, results:[{news_id,success,sentiment?,error?}]}`。
- `start_quick_analysis(stock_code)` write：查 `Stock` 名 + 最新 5 条标题（无新闻则标题列表为空照样）；`stock_data_service.get_debate_context(full)` 取 summary（失败给空串，沿用 agents.py 既有容错）；在 handler 内构造与 `agents.py` quick_analysis 等价的最小 prompt（核心观点/看多/看空/建议/风险五段，中文）；`get_llm_provider()`（`app/services/llm_service.py:280`）collect `provider.stream(messages)`，用 `await asyncio.wait_for(asyncio.to_thread(collect), timeout=180)`；返回 `{"code": full, "analysis": text[:3000]}`。collect 小函数置于 loop.py 的 `collect_provider_text` 复用（SP1 已建则 import）。

### loop.py 确认分流（纯函数，便于单测）

```python
def split_calls_by_level(valid_calls) -> tuple[list, list]  # (read_calls, write_calls)

def build_confirm_payload(write_calls) -> dict
    # {"calls": [{"id","name","arguments","level"}]}
```

### agents.py 生成器接入（Master C5）

- `ConfirmedToolCall(BaseModel)`：`model_config=ConfigDict(extra="forbid")`，字段 `name: str`, `arguments: dict`。`MetaAgentChatRequest` 增 `confirmed_tool_calls: Optional[List[ConfirmedToolCall]] = None`。
- 生成器新增入参 `confirmed_tool_calls=None`。开头（拼 system/messages 后、第一轮 LLM 前）若携带：
  - 逐项过 `validate_tool_calls([{"name","arguments"}], registry)`（单项包装），合法项经 `execute_tool_calls` 执行，emit `tool_call`（id=`tc-{idx}`）与 `tool_result`；
  - 结果合并为一条 user 回灌消息内容：`build_tool_result_content(results)` + 前缀行「用户已确认执行以下工具，执行结果如下：」；非法的以 ok=false 附注。
- 主循环每轮验证后分流：若本轮含 write 调用 →
  - 先执行本轮 read 调用（emit tool_call/tool_result 并回灌，_messages 追加）；
  - emit `confirm_required`（data=build_confirm_payload(write_calls)），回答前导句一句话已 emit 的前提下直接 `yield complete{"success":true,"pending_confirm":true}` 并 return（不生成最终回答、不执行 write）。
  - 若本轮只有 write：emit 一句 chunk「这一步需要你先确认，我不会自动执行。」然后 confirm_required + complete return。
- 无 write 时行为与 SP1 完全一致（回归不破）。

## 前端精确改造（GlobalAgentDrawer.tsx）

1. `UiMessage` 增 `pendingConfirm?: {id,name,arguments,level}[]`；`handleSse` 增 `confirm_required` 分支写入该字段；`complete` 既有处理保持（streaming 关由现逻辑负责；核对现代码在 complete 时如何收尾——sp1 后端是显式 `complete` 事件，前端现有收尾挂在流 finally 设 streaming=false，勿改错位）。
2. 助手消息渲染区：`pendingConfirm` 非空时在 toolCalls 列表后渲染确认卡（琥珀色边框）：标题「需要你确认后执行」+ 每项一行（中文工具标签复用 SP2 映射并补 `trigger_targeted_crawl→触发定向爬取`、`trigger_realtime_crawl→触发实时刷新`、`analyze_news_sentiment→分析新闻情感`、`batch_analyze_stock_news→批量分析情感`、`start_quick_analysis→个股快速分析`）+ 参数摘要；按钮「确认执行」「取消」。
3. `send` 扩展签名 `send(rawText: string, opts?: {confirmedToolCalls?: {name:string; arguments:Record<string,unknown>}[]})`，请求体增 `confirmed_tool_calls: opts?.confirmedToolCalls`（undefined 时 JSON.stringify 自动省略即可）。
4. 确认点击：清掉该消息 pendingConfirm（防重复点）→ `void send('确认执行：' + 工具标签, {confirmedToolCalls: pending.map(({name,arguments}) => ({name,arguments}))})`。
5. 取消点击：清掉 pendingConfirm → `void send('取消执行刚才的操作')`（不带确认字段）。
6. placeholder 末尾提示在 SP1 文案基础上补「/触发爬取」仅当文案长度不溢出（保持单行省略现状，改 zh 为「问任何事，或让我查新闻/改设置/跳页面…」）。

## AC（逐条执行并回报）

1. `cd backend && python -m pytest tests/test_meta_agent_write_tools.py tests/test_meta_agent_tools.py -q` 全过，至少覆盖：
   - 未确认门：假 provider 首轮请求 `trigger_targeted_crawl` write 桩工具 → SSE 含 `confirm_required` 与 `pending_confirm`，桩 handler 调用次数=0；
   - 已确认执行：请求体带 `confirmed_tool_calls` 同名桩 → handler 调用 1 次，SSE 含其 tool_result，最终回答产生；
   - 同轮 read+write 混排：read 已执行（tool_result 在 confirm_required 之前）、write 未执行；
   - 非法确认项（未注册工具名）→ 不执行、不 500，ok=false 回灌；
   - `batch_analyze_stock_news` schema：limit=21 被拒、默认 limit=5；
   - `split_calls_by_level` 纯函数用例。
2. `cd backend && python -m pytest tests/test_custom_providers.py tests/test_llm_custom_provider_prefix.py -q` + 既有 stocks 相关测试若有（`ls tests` 后找到则跑并回报）不回归；`py_compile` 相关文件通过。
3. `cd frontend && npm run build` 成功。
4. `git diff --check`；`git status --short` 只含所有权内文件。特别证明 `stocks.py`  diff 仅为抽取助手+路由调用（贴 diff stat 给验收）。

## 停止条件

`start_targeted_crawl_for_stock` 抽取若改变路由响应任何字段/文案/状态码 → 回退该点停手报告；`analysis_service.analyze_news` 的提交语义读不明白 → 停手报告，不猜测双提交；确认门若需改动 SP1 生成器主干不止 meta 区段 → 停手报告。
