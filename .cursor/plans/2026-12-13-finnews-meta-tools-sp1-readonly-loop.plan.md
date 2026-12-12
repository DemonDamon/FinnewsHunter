# SP1：工具注册表 + 只读工具 + agent-tools 多轮循环（后端）

Planned-with: Muse Ember 1.1
Suggested-Impl-Model: Muse Ember 1.1
Author: Damon Li
Plan-Id: 2026-12-13-finnews-meta-tools-sp1-readonly-loop
Parent-Plan: .cursor/plans/2026-12-13-finnews-meta-agent-capabilities.plan.md
Status: Verified 2026-12-13（主智能体复核注册表/解析/循环，33 passed 联跑含 SP1 套件）

## 目标

把全局助手从「单次回复 + 末尾 agent-actions」升级为「agent-tools 工具循环 + 最终回答」，并注册全部只读工具（契约 C1/C2/C3/C4 只读部分/C6）。UI 动作协议保持不变。

## 唯一文件所有权

只改/新增：

- 新增 `backend/app/meta_agent/__init__.py`
- 新增 `backend/app/meta_agent/tools.py`
- 新增 `backend/app/meta_agent/loop.py`
- 改 `backend/app/api/v1/agents.py`：仅 meta-agent 区段（约 1159-1361 行 `_META_AGENT_SYSTEM`、`_validate_meta_actions` 可保留、`generate_meta_agent_stream`、`meta_agent_chat`）。禁止改 debate/search 等其他区段。
- 新增 `backend/tests/test_meta_agent_tools.py`
- 本计划 Status 行

禁止：改前端、改 `stocks.py/news.py/analysis.py` 等路由、改依赖锁、commit、重启 8000/3000 进程。

## tools.py 精确设计

```python
from pydantic import BaseModel, ConfigDict, Field
from dataclasses import dataclass
from typing import Callable, Literal

class ToolArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    args_model: type[BaseModel]
    handler: Callable  # async (ctx, args) -> dict
    level: Literal["read", "write"] = "read"

@dataclass
class ToolContext:
    db: AsyncSession | None
```

- `normalize_stock_code(code: str) -> tuple[str, str]`：strip+upper；已带 SH/SZ/BJ 前缀直透（short=去前缀）；裸码以 `6` 开头→`SH`、其余→`SZ`。含空串/非数字混合的兜底：仍按规则补前缀不抛错（校验交给 args 长度约束，前缀形态不额外发明）。
- 股票新闻过滤器统一用 `stocks.py:360-363` 同款：`text("stock_codes @> ARRAY[:code1]::varchar[] OR stock_codes @> ARRAY[:code2]::varchar[]")`。
- `REGISTRY: dict[str, ToolSpec]` 按 Master C4 登记 9 个只读工具：`resolve_stock / get_stock_overview / count_stock_news / list_stock_news / get_sentiment_trend / search_news / get_news_detail / get_realtime_quote`（共 8 个个股/新闻查询；状态类 `get_targeted_crawl_status` 在 SP3 登记，本期不做）。每个 args_model 按 Master 表格字段、档位、长度逐项落地，`stock_code: str = Field(min_length=1, max_length=20)`。
- handler 有序使用 `db.execute(...).scalar()` 风格返回纯 dict（list/dict/str/num/None），日期转 isoformat 字符串。`count_stock_news` 固定查询顺序：total_all → analyzed（`News.sentiment_score.isnot(None)`，与概览统计口径一致）→ last_7d → last_30d → window_count（days 参数）→ latest_publish_time；另返回 `code`(full)。名称尽力从 `Stock` 表补 `name`，补不到给 None 不报错。
- `resolve_stock`：先查 `Stock`（full_code==或 code==裸码 或 name ilike keyword 或 name==keyword），命中≤5 返回；未命中用 `FALLBACK_A_SHARE_STOCKS`（`services/stock_data_service.py` 既有导入）按 name 包含过滤；再未命中返回 `{"candidates": []}` 不抛错。
- `get_realtime_quote`：`await stock_data_service.get_realtime_quote(full)`，返回 `{"code": full, "quote": result}`（result 可为 None）。
- `get_sentiment_trend`：按 `publish_time >= now-days` 且 sentiment 非空分组（沿用 `stocks.py:469` 端点口径，读该端点实现后复刻为每日 count/avg，最多 180 点）。
- 每个 handler docstring 英文一句话；模块头英文 docstring + `Author: Damon Li`（遵仓库 Python 规范），但不要改动既有文件头。

## loop.py 精确设计

```python
AGENT_TOOLS_MARKER = "```agent-tools"
MAX_TOOL_ROUNDS = 4
MAX_CALLS_PER_ROUND = 3
RESULT_MAX_CHARS = 6000

def extract_agent_tools(text: str) -> list | None
    # 无标记→None；标记后取至下一个 ``` 做 json.loads；解析失败→None（不抛）；非 list→None

def validate_tool_calls(raw: list, registry) -> tuple[list[ValidatedCall], list[dict]]
    # 每项须 dict 且 name 在 registry、arguments 经 args_model.model_validate
    # 返回 (valid, rejected=[{"name","error"}])；valid 截断前 MAX_CALLS_PER_ROUND 项，超量忽略

async def execute_tool_calls(ctx, valid_calls) -> list[dict]
    # 逐个 await handler，单项异常→{"name","ok":False,"error":str(e)[:200]} 继续其余项

def truncate_for_model(value, max_chars=RESULT_MAX_CHARS) -> str  # json.dumps 后截断并加标记

def build_tool_result_content(results: list[dict]) -> str
    # "工具执行结果（JSON）：\n{...}" 供以 user role 回灌
```

`ValidatedCall` 用 dataclass：`id:str, name:str, arguments:dict, args_obj:BaseModel, level:str`，id=f"t{round_idx}-{idx}" 由调用方赋（loop.py 仅提供纯函数，最终组装在 agents.py 生成器内）。

## agents.py 生成器改造（before/after 意图）

before：`generate_meta_agent_stream` 一次 `llm_provider.stream` 流式直吐 + 尾解析 actions。

after（保持函数签名对外不变，追加可选注入参数便于测试）：

```python
async def generate_meta_agent_stream(message, context, history, llm_provider, *, db=None, tool_registry=None):
    registry = tool_registry or REGISTRY
    system = build 时把 registry 的工具目录（name + description + args JSON schema，去掉 $defs 膨胀）拼入 _META_AGENT_SYSTEM（新增静态段说明 agent-tools 协议、C6 接地规则；上下文 JSON 仍拼在末尾，上限 3000 字沿用）
    messages = [system] + history[-10:] + [user message]
    ctx = ToolContext(db=db)
    yield start
    final_text = ""
    for round_idx in range(MAX_TOOL_ROUNDS + 1):
        text = collect  # 同步迭代 llm_provider.stream(messages) 拼完整文本（不逐字 emit）
        raw_calls = extract_agent_tools(text)
        if raw_calls is None:
            final_text = text; break
        preamble = text.split(AGENT_TOOLS_MARKER)[0].strip()
        if preamble: yield chunk(preamble + "\n")
        valid, rejected = validate_tool_calls(raw_calls[:MAX_CALLS_PER_ROUND], registry)
        if not valid:
            messages.append({"role":"assistant","content": preamble or "调用工具"})
            messages.append({"role":"user","content": repair 提示：工具调用不合法({rejected})，请修正参数后重新输出 agent-tools 块，或直接给出最终回答。})
            continue
        for call in valid: yield tool_call{id,name,arguments,level}
        results = await execute_tool_calls(ctx, valid)
        for call,res in zip(valid,results): yield tool_result{id,name,ok,summary}
        messages.append({"role":"assistant","content": preamble or "调用工具"})
        messages.append({"role":"user","content": build_tool_result_content(results + rejected 一并以 ok=False 附入)})
    else:
        # 超过轮次：再 collect 一次，messages 末尾追加 user「工具轮次已用尽，请立即基于已有结果给出最终回答，不要再调用工具。」→ final_text
    # final_text 剥离残余 agent-tools 块；按 40 字切片 emit chunk；解析 agent-actions 后 emit actions；emit complete
```

summary 生成：`f"{name}: " + 短描述`——由结果 dict 取关键字段拼（count 类含数字、list 类含条数、失败含 error 前 80 字），在 loop.py 写 `summarize_result(name, result) -> str` 纯函数便于测试。

`meta_agent_chat` 改为注入 DB：`async def meta_agent_chat(request, db: AsyncSession = Depends(get_db))` 并传 `db=db`。（`get_db` 已在本文件导入。）注意非流式 collect 期间不挂任何 DB 长事务问题：handler 各自查询即返回。

系统提示静态段新增（中文，与现有风格一致）：agent-tools 格式示例、每轮最多 3 个、先写一句话前导、数字只能来自工具结果、结果为空明说、名称先 resolve、上下文 stockCode 为默认标的。删除或改写「上下文 JSON 里没有的数据不要编造」一句为「没有工具结果支撑的数字不要编造」。

流式体验变化（已知取舍，写进交接）：工具轮次期间不逐字输出，最终回答阶段才流式切片；前端 SP2 用 tool_call 卡片填充等待期。

## AC（逐条执行并回报命令/结果）

1. `cd backend && python -m pytest tests/test_meta_agent_tools.py -q` 全过，至少覆盖：
   - `normalize_stock_code`：`600519→(SH600519,600519)`、`sh600519`、`SZ000001`、`BJ430047` 直透；
   - args schema：`count_stock_news` 传未知字段/越界 days 被拒；
   - `extract_agent_tools`：正常块、标记后坏 JSON→None、无标记→None；
   - 循环集成（假 provider 类：首轮 stream yield 前导+agent-tools 块、次轮 yield 含数字的最终回答；假 registry 注册 stub 工具返回 `{"total_all":2,"last_7d":1}`）：断言 SSE 文本含 `tool_call`、`tool_result`、`2`，且无 `agent-tools` 原文泄漏到 chunk；
   - handler 失败回灌：stub 工具抛异常 → tool_result ok=false，最终回答仍能产生（假 provider 第二轮被回灌后给兜底句）。
2. `python -m py_compile app/meta_agent/tools.py app/meta_agent/loop.py app/api/v1/agents.py` 通过。
3. `python -m pytest tests/test_custom_providers.py tests/test_llm_custom_provider_prefix.py -q` 不回归。
4. `git diff --check` 通过；`git status --short` 只含所有权内文件（除本计划 Status 行）。

## 停止条件

handler 所需口径在既有端点中找不到对应实现、或 `stock_data_service`/`FALLBACK_A_SHARE_STOCKS` 实际签名与上文不符 → 停手报告真实签名，不私造降级。禁止改前端、禁止重启运行中进程、禁止 commit。
