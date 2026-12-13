# 修复：agent-actions 块泄漏上屏且不执行（组合请求场景）

Planned-with: Muse Ember 1.1
Suggested-Impl-Model: Muse Ember 1.1
Author: Damon Li
Plan-Id: 2026-12-13-finnews-meta-actions-fix
Parent-Plan: .cursor/plans/2026-12-13-finnews-meta-agent-capabilities.plan.md
Status: Verified 2026-12-13（主智能体真模型复现 + 浏览器界面复验通过；验收中追加两项根因修复见下方「验收追加」）

## 症状与根因（2026-12-13 用户实测截图）

用户在个股搜索页说「你先打开那个分析页，然后再进行批量情感分析」，助手回复正文里原样出现 `[{"type": "open_stock", ...}]` 代码块，页面没跳转、批量分析也没触发确认卡。复现（同历史 curl）抓到两个缺陷：

1. 模型把 `agent-actions` 块写在工具轮次的前导文本里，后端把 preamble 原样作为 chunk 发出（`agents.py` 工具轮 `preamble` 未做动作块剥离），JSON 上屏；随后 write 工具触发确认门直接 return，该动作块永不执行。
2. 最终轮动作解析只认字面标记 ` ```agent-actions `（`agents.py:1380,1578-1586`）；模型若用裸围栏或 ` ```json ` 围栏，动作不解析、JSON 原样上屏。

提示词同时缺少组合顺序规则：动作块与工具块同条消息共存、写工具只在正文宣称「已发起」而未走 agent-tools。

## 修复设计（仅后端，后端文件 `backend/app/api/v1/agents.py` meta 区段）

1. 新增 `_KNOWN_ACTION_TYPES` 与 `_extract_actions_tolerant(text) -> (actions, cleaned_text)`：
   - 含 ` ```agent-actions ` 标记时沿用现逻辑（split 标记取块解析，cleaned 为标记前文本）；
   - 否则扫描围栏块（正则 ` ```([^\n`]*)\n(.*?)``` `，DOTALL），跳过 `agent-tools` 围栏；内容须 JSON 解析为 list（或 dict 带 `actions`）且每项为 dict、`type` 全在已知动作集合；
   - `_validate_meta_actions` 校验非空才认定为动作块，并从 cleaned 中移除该围栏块（保留前后文本）；不满足形状的普通 JSON 代码块不处理、不剥离。
2. 工具轮 preamble 生成后先过 `_extract_actions_tolerant` 剥离动作块，剥离后的文本同时用于 chunk 下发与回灌 history 的 assistant 内容（两处+确认门分支共三处使用 `preamble` 变量，统一在赋值点剥离）。
3. 最终轮：先 `_strip_fenced_block(final_text, AGENT_TOOLS_MARKER)`，再 `_extract_actions_tolerant` 得到 actions 与 visible，visible 切片下发，actions 非空 emit `actions` 事件（替换现 1577-1586 行标记直查逻辑）。
4. 系统提示 `_META_AGENT_SYSTEM` 规则区追加四条（逐字落实）：
   - 「agent-actions 代码块只能出现在最终回答的末尾；不要把它写在 agent-tools 的同一条消息里（工具轮次的前导语只写纯文本说明，不要带任何代码块），否则该动作不会执行。」
   - 「agent-actions 的围栏头必须逐字写 agent-actions，不要用裸围栏或 ```json 围栏，否则动作不会被执行。」
   - 「可用工具中标记 (write) 的工具必须通过 agent-tools 发起；发出后系统会先请用户确认并暂停本轮，不要在正文里宣称写操作已执行或已发起。」
   - 「组合请求（同时要求打开页面等 UI 动作和写工具）顺序：先用 agent-tools 发起所需工具（write 工具先走确认），拿到工具结果后的最终回答里再附 agent-actions 执行 UI 动作。」
5. `loop.py` 与前端不动（工具块标记遵守度在全部探针中正常，本次不扩散修改）。

## AC（新增 `backend/tests/test_meta_agent_actions_tolerant.py`，假 provider 模式同 SP1 测试）

1. 裸围栏最终轮：`prose + ```\n[{"type":"open_stock","code":"SH600519"}]\n``` ` → SSE 含 `actions` 事件与 `open_stock`，全部 chunk 不含 `open_stock` 与三反引号。
2. ` ```json ` 围栏 navigate 动作 → 同上。
3. 标准 ` ```agent-actions ` set_theme → 行为与改前一致（回归）。
4. 工具轮前导泄漏：首轮文本 = 前导句 + agent-actions 块 + agent-tools read 调用（桩工具）→ chunk 不含 `open_stock`/`agent-actions`，`tool_call`/`tool_result` 正常，最终回答正常。
5. 确认门前导泄漏：首轮文本含动作块 + agent-tools write 调用（桩 write 工具）→ emit `confirm_required`，chunk 不含动作 JSON，write handler 零执行。
6. 普通 JSON 代码块（`{"hello": 1}`）→ 无 actions 事件，chunk 保留原文。
7. 既有套件不回归：`tests/test_meta_agent_tools.py + tests/test_meta_agent_write_tools.py` 全过；`py_compile` 通过。

## In / Out of scope

In：`agents.py` meta 区段的容错解析、前导剥离、提示词四条规则、上述测试、本计划。
Out：`loop.py` 工具提取容错、前端渲染、确认门协议变更、已提交的 SP1–SP4 代码其他部分。

## 验收追加（2026-12-13 主智能体复现中发现并修复）

1. 模型第二轮只用正文宣布「需要你确认」而不发写工具：提示词改为「直接发 agent-tools 触发确认框、正文询问不会触发、同轮可混合 read+write」，复现后确认门正确触发。
2. 跨请求动作丢失：工具轮 preamble 中被剥离的动作由后端攒入 pending（同请求最终合并执行），确认门随 confirm_required 下发 `pending_actions`，前端确认时以 `context.pendingUiActions` 回带、后端最终合并去重执行；页面动作不再依赖模型在确认后轮次的记忆。
3. `stock_codes @> ... OR stock_codes @> ...` 过滤器与后续 AND 条件组合存在 SQL 优先级 bug（行内同时存短码+全码时第一项短路，导致批量分析选满 20 条、概览已分析计数虚高）。六处同模式字符串全部加括号（`meta_agent/tools.py`、`api/v1/stocks.py` ×3、`api/v1/agents.py` ×2），无附加条件的查询语义不变。回归测试 `test_stock_codes_filter_is_parenthesized_before_and_conditions`。

验收证据：meta 三套件 40 passed；curl 同历史两段复现（resolve→批量确认门→执行 succeeded=2→actions open_stock）；浏览器抽屉同句复验（前导无 JSON、确认卡出现、计数修正 近7天=12）。
