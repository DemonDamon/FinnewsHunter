# 修复：正文宣布未发工具 + 抽屉状态刷新丢失

Planned-with: Muse Ember 1.1
Suggested-Impl-Model: Muse Ember 1.1
Author: Damon Li
Plan-Id: 2026-12-13-finnews-meta-announce-repair
Parent-Plan: .cursor/plans/2026-12-13-finnews-meta-actions-fix.plan.md
Status: Verified 2026-12-13（真模型同句复现到达确认门；浏览器验证确认卡刷新恢复、取消后零执行）

## 症状与根因（2026-12-13 17:27 用户实测）

用户说「打开彩讯股份的分析页并批量分析未分析的新闻」：助手调了 `resolve_stock`，随后最终回复只写「现在发起批量分析未分析新闻」便结束（2.0s）——没有发出写工具、没有确认卡、没有打开页面。刷新后抽屉回到空态，对话与 pending 状态全丢。

根因：文本协议完全依赖模型遵从，模型在 read 轮后常以「宣布意图」收尾而非再发一轮 `agent-tools`（上一轮修复的提示词只能降低概率）；抽屉消息仅存 React 状态，无落盘，刷新即丢（含确认门 pending 状态）。

## 修复设计

### 后端：announce-without-emit 修复轮（`backend/app/api/v1/agents.py` meta 区段）

1. 新增纯函数 `_looks_like_unexecuted_write_announcement(text: str) -> bool`：
   - 完成态标记命中任一直接 False：`已完成`、`已启动`、`已执行`、`执行成功`、`分析完成`、`completed`、`successfully`（大小写不敏感）；
   - 宣布标记（任一命中）且动作宾语标记（任一命中）才 True：
     - 宣布：`现在发起`、`我来发起`、`这就发起`、`即将发起`、`我来触发`、`这就触发`、`马上执行`、`我来执行`、`这就执行`、`需要你确认`、`请在确认框`、`确认框里确认`、`确认框里点确认`、`now initiating`、`launching`、`please confirm`、`needs your confirmation`；
     - 宾语：`批量`、`情感分析`、`定向爬取`、`实时爬取`、`快速分析`、`爬取`、`batch`、`sentiment`、`crawl`、`quick analysis`。
2. 主循环中 `raw_calls is None` 的最终轮分支：若未用过修复（`repair_used` 初始 False）且 `round_idx < MAX_TOOL_ROUNDS - 1` 且本轮尚未有 write 工具被执行/确认（`any_write_executed` 标记：confirmed 预执行、任意轮次 execute 过 write 调用时置 True）且 `_looks_like_unexecuted_write_announcement(text)` 为 True，则：
   - 先用 `_extract_actions_tolerant(text)` 把该 final 文本里可能携带的动作并入 `pending_actions`；
   - append assistant(text) 与 user 修复指令后 `continue`（不 emit 该 text 为 chunk——与既有 repair 分支一致：仅 preamble 型文本才下发；修复轮的宣布文本不作为 chunk，最终下发的是修复后轮次的文本）：
     `检测到你上一条回复只用正文宣布了写操作，但没有发出 agent-tools 调用，该操作不会发生。请立即输出一个 agent-tools 代码块发起对应的写工具调用（工具名与参数严格按可用工具清单；write 工具将由系统弹出确认框，发出后不要再用正文询问）。如果还有打开页面等 UI 动作需求，请留到最终回答末尾的 agent-actions 代码块再写，不要放在本轮。`
   - `repair_used = True`（每轮对话最多修复 1 次）；`any_write_executed` 在 confirmed 预执行分支与任意 execute_tool_calls 含 write 时置位。
3. 不新增 SSE 事件、不改协议字段。

### 前端：抽屉对话落盘（`frontend/src/components/GlobalAgentDrawer.tsx`）

1. 常量 `STORAGE_KEY = 'fh-global-agent-messages-v1'`；模块级纯函数 `loadStoredMessages(): UiMessage[]`（try/catch，JSON.parse 后校验数组与每项 role/content，`createdAt` 转 Date，`streaming` 强制 false，截取最后 20 条）与 `saveStoredMessages(messages)`（单条 content 截 4000 字，只存最近 20 条，try/catch 忽略 quota 错误）。
2. `useState<UiMessage[]>(() => loadStoredMessages())` 初始化；`useEffect` 在 messages 变化时 saveStoredMessages（与既有 messagesRef 同步 effect 合并或并列）。
3. 「新建对话」按钮处理函数内同步 `localStorage.removeItem(STORAGE_KEY)`。
4. pendingConfirm/pendingActions 随消息对象自然落盘，刷新后确认卡可恢复并继续确认/取消（confirmed_tool_calls 执行不依赖卡片来源）。
5. 不改发送/渲染主干；不新增依赖。

## AC

后端（新增用例并入 `backend/tests/test_meta_agent_actions_tolerant.py`，假 provider）：
1. 宣布未发修复轮：脚本 [resolve-read 工具轮， 宣布型最终文本（「现在发起批量分析未分析新闻。」），含 write agent-tools 文本] → emit `confirm_required`，write handler 零执行，chunk 不含宣布文本中的三反引号动作 JSON（如有）。
2. 已完成报告不修复：最终文本「批量情感分析已完成，成功 2 条。」→ 无修复、无 confirm_required，原文下发。
3. 提问式征询不修复：最终文本「需要我执行批量情感分析吗？」→ 不修复。
4. 已执行过 write 后不修复：confirmed 预执行或前轮 write 已执行时，最终宣布文本直接下发。
5. 既有三套件不回归（`test_meta_agent_actions_tolerant + test_meta_agent_tools + test_meta_agent_write_tools`）。

前端：
6. `npx tsc --noEmit` 错误总数维持 51 基线（本文件仅既有 2 处）；`npx vite build` 成功。

实机（主智能体）：同句「打开彩讯股份的分析页并批量分析未分析的新闻」curl 复现应跨过宣布轮到达确认门；浏览器抽屉验证确认卡出现 → 刷新页面 → 重开抽屉确认卡仍在 → 点取消无执行。

## In / Out of scope

In：`agents.py` meta 区段检测+修复轮、`GlobalAgentDrawer.tsx` 落盘、上述测试、本计划。
Out：意图分类前置调用、原生 function calling、`loop.py` 协议变更、对话服务端持久化（localStorage 为 v1 落点）。
