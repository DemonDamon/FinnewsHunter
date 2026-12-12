# SP2：全局助手抽屉工具卡片（前端）

Planned-with: Muse Ember 1.1
Suggested-Impl-Model: Muse Ember 1.1
Author: Damon Li
Plan-Id: 2026-12-13-finnews-meta-tools-sp2-frontend-toolcards
Parent-Plan: .cursor/plans/2026-12-13-finnews-meta-agent-capabilities.plan.md
Status: Verified 2026-12-13（工具卡片实机呈现；`vite build` 通过；仓库 51 个既有 TS 错误未新增，本次文件仅命中其中 2 处既有行）

## 目标

抽屉消费 SP1 新增的 `tool_call` / `tool_result` SSE 事件：助手查数全程可见（调用了什么工具、参数、成败、摘要），等待期不再只有空白转圈；同时更新空态文案与建议问题，体现「能查数据」。

## 唯一文件所有权

- 改 `frontend/src/components/GlobalAgentDrawer.tsx`
- 可新增 `frontend/src/components/meta-agent/ToolCallCard.tsx`（仅当抽屉内联渲染过长时；组件须自包含，props 为单个工具调用视图模型）
- 本计划 Status 行

禁止：改后端、改其他页面/组件、改 vite 配置、新增依赖、commit、重启 vite 进程（构建验证用 `npm run build`，不得 kill 现有 3000 端口进程）。

## 冻结契约（SP1 已实现，照此消费，勿改名）

- `event: tool_call`，`data: {"id","name","arguments","level"}`
- `event: tool_result`，`data: {"id","name","ok","summary"}`
- 既有 `chunk/actions/error/complete` 不变。

## GlobalAgentDrawer.tsx 精确改造点

1. 类型（文件顶部类型区，约 `AgentAction`/`UiMessage` 附近）新增：

```ts
interface ToolCallView {
  id: string
  name: string
  arguments?: Record<string, unknown>
  level?: string
  status: 'running' | 'done' | 'error'
  summary?: string
}
// UiMessage 增加可选字段 toolCalls?: ToolCallView[]
```

2. `handleSse`（约 230-240 行）新增两分支（与现有 `chunk/actions/error` 同风格，`setMessages` 按 `asstId` 定位）：

- `tool_call`：向该消息 `toolCalls` 追加 `{id,name,arguments,level,status:'running'}`（id 已存在则忽略，防重放）；
- `tool_result`：按 id 更新对应项 `status = ok ? 'done' : 'error'`、`summary = data.summary`。

3. 渲染：助手消息气泡下方、`actionResults` pills 上方渲染工具卡片列表（消息已有 `actionResults` 的同位置，约 429-446 行渲染区）：
   - 行结构：状态图标（running=Loader2 spin，done=CheckCircle2 绿，error=XCircle 红）+ 工具中文标签 + 参数摘要小字 + summary（有则显示，单行截断 title 全文）；
   - 工具中文标签映射（未知工具回落英文名）：`resolve_stock→解析股票`、`get_stock_overview→查个股概览`、`count_stock_news→数个股新闻`、`list_stock_news→查相关新闻`、`get_sentiment_trend→查情感趋势`、`search_news→搜新闻`、`get_news_detail→看新闻详情`、`get_realtime_quote→查实时行情`；
   - 参数摘要：对 `stock_code/stockCode`、`keyword`、`news_id`、`days/limit` 取值拼接，如 `SH600519 · 近30天`；数值/字符串一律 `String(v)`，对象 JSON 化截 60 字；
   - 若抽屉行内实现超过约 80 行则拆到 `ToolCallCard.tsx`（props: `{call: ToolCallView, zh: boolean}`），拆分后抽屉仅负责 map。
4. 空态文案（约 370-375 行）：第二段改为随语言切换的两句——zh：「我能感知你所在的页面，还能直接查个股新闻数量与行情、搜新闻、看情感趋势，并帮你改设置/切主题/跳页面。」en 对应英文。
5. 建议问题 zh 改为 `['贵州茅台最近有多少条新闻？', '查一下 SH600519 的个股概览', '打开贵州茅台的个股分析', '把界面切换到深色主题']`；en 改为对应四条。输入框 placeholder 不变（SP3 再加触发类提示）。
6. 不动 `buildContext/executeAction/send` 主干逻辑（SP3 才动 send 与确认卡）；`toolCalls` 不进入发往后端的 history（history 仍只取 content，现状即如此，勿改）。

## AC（逐条执行并回报）

1. `cd frontend && npm run build` 成功（记录输出尾部）。
2. 若 `package.json` 有 `typecheck`/`lint` 脚本则运行并回报；没有则在交接中明说「无该脚本」不私造。
3. 自查：`tool_call/tool_result` 事件名与字段名与 SP1 后端逐字一致（贴 grep 证据行）；无新增依赖（`git diff frontend/package.json frontend/package-lock.json` 为空）。
4. `git diff --check` 通过；`git status --short` 只含所有权内文件（除本计划 Status 行）。

## 停止条件

SP1 契约与本文不符（事件名/字段名）→ 停手报告后端实际形状，不私自改名适配；出现与数据卡无关的既有渲染 bug → 只记录不顺手改（no-scope-creep）。
