# 全局助手消息改为有序 segments 交错渲染（ReAct 顺序）

Planned-with: Muse Ember 1.1
Suggested-Impl-Model: Muse Ember 1.1
Author: Damon Li
Plan-Id: 2026-12-13-finnews-meta-segments-interleave
Parent-Plan: .cursor/plans/2026-12-13-finnews-meta-sessions-queue.plan.md
Status: Verified 2026-12-13（浏览器实测交错顺序与刷新保持：前导→count/trend/realtime 三卡→中场→list 卡→最终正文）

## 症状与根因

工具调用卡片全部渲染在助手消息正文的最底部（截图：先读完整回答、再从下往上看到三张工具卡），阅读顺序颠倒。后端 SSE 本就按发生顺序下发（chunk 前导 → tool_call → tool_result → 下一轮 chunk 前导 → … → 最终 chunk），但前端 `UiMessage` 把文本与工具调用拆成 `content`、`toolCalls[]` 两个字段，渲染时先整段正文、后集中列表，时序丢失。期望 Near 式 ReAct 呈现：思考/前导文本与工具卡按回合交错推进。

## 修复设计（仅 `frontend/src/components/GlobalAgentDrawer.tsx`，后端零改动）

### 数据模型：有序 segments（与存量字段双写）

```ts
type MessageSegment =
  | { kind: 'text'; text: string }
  | { kind: 'tool'; call: ToolCallView }

interface UiMessage {
  // 既有字段保留：content/toolCalls 继续双写，供 history 证据组装与旧数据兼容
  segments?: MessageSegment[]
}
```

模块级纯函数（置于类型定义附近）：

- `appendTextSegment(segments, delta)`：`delta` 为空原样返回；末段为 text 则合并追加，否则新增 text 段。
- `upsertToolSegment(segments, call)`：同 id 已存在则替换，否则尾部追加 tool 段。
- `updateToolSegment(segments, id, patch)`：按 id 更新 tool 段的 status/summary。
- `messageSegments(m)`：有 `segments`（非空）直接用；否则合成降级序列 `[text(content)?, ...toolCalls]`（旧存量消息按「正文在前、卡片在后」渲染，仅兼容兜底）。

### 流式写入（`handleSse` 三个分支同步双写）

- `chunk`：既有 `content += delta` 不变，追加 `segments: appendTextSegment(m.segments ?? [], delta)`。
- `tool_call`：既有 `toolCalls` 去重追加不变，追加 `segments: upsertToolSegment(m.segments ?? [], call)`。
- `tool_result`：既有 `toolCalls` map 更新不变，追加 `segments: updateToolSegment(...)` 同步 status/summary。

确认预执行（confirmed 路径）的 tool_call 事件在首个 LLM chunk 之前到达，自然形成 tool 段在首个文本段之前，无需特殊处理。

### 渲染（助手消息气泡区）

以 `messageSegments(message)` 为准顺序渲染（容器改为纵向 flex 列，`gap-1.5`，宽度继承消息列）：

- text 段：独立气泡（沿用现有气泡类：`rounded-2xl rounded-tl-sm border bg-[var(--fh-surface)] px-4 py-2.5 text-sm shadow-sm`），内含 `fh-markdown` 的 ReactMarkdown；流式光标仅当该段为最后一段且 `message.streaming` 时渲染在文本后。
- tool 段：复用既有 `ToolCallCard`（`key=call.id`）。
- `segs` 为空时（刚发送待生成/纯错误兜底）：保留既有「思考中…」行与空内容气泡逻辑不变。
- `pendingConfirm` 确认卡、`actionResults` pills、`durationMs` 行位置不变（仍在全部 segments 之后）。

### 持久化

segments 随 UiMessage 自动入 v2 localStorage；`loadDrawerStore` 的消息消毒环节对 `segments` 做轻校验：非数组、或任一项结构非法（text 段 text 非字符串 / tool 段 call.id 或 call.name 非字符串）时丢弃整个 `segments` 字段（渲染走降级合成），合法则原样保留。

## AC（自动）

1. `cd frontend && npx tsc --noEmit` 错误总数维持 51 基线不新增（本文件仅既有 2 处）；`npx vite build` 成功。
2. 后端零改动：`git diff --stat` 不含 `backend/` 文件（history 证据组装在前端、读的仍是既有 content/toolCalls 双写字段）。

实机（主智能体）：多工具问题（如近90天数量+趋势+实时行情+标题列表）的回复应呈现 前导文本 → 工具卡 → 前导文本 → 工具卡 → … → 最终正文气泡 的交错顺序；刷新后顺序保持；确认卡仍在全部 segments 之后、duration 行位置不变。

## In / Out of scope

In：`GlobalAgentDrawer.tsx` 的类型/纯函数/handleSse 双写/渲染段落/存量消毒、本计划。
Out：后端 SSE 协议、ToolCallCard 视觉、history 证据格式、Near 桌面端代码。
