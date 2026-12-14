# 全局助手回复后操作：复制/重试/点赞点踩/文本反馈打标

Planned-with: Muse Ember 1.1
Suggested-Impl-Model: Muse Ember 1.1
Author: Damon Li
Plan-Id: 2026-12-13-finnews-meta-feedback
Parent-Plan: .cursor/plans/2026-12-13-finnews-meta-sessions-queue.plan.md
Status: Verified 2026-12-13（浏览器实测：点赞→文本提交→JSONL 落盘两条事件、刷新保持评级、取消评级落 null 事件、重试截断重生成完成）

## 目标（用户实测缺口）

回复完成后无任何辅助操作：不能复制、不能重试、没有点赞/点踩，文本反馈也无处提交到后台作打标数据。按 Near 助手习惯补齐：每条已完成助手消息下方操作条（复制 / 重试（仅最后一轮）/ 点赞 / 点踩），点赞点踩带可选文本反馈，提交后落盘后端供后续打标/归因分析。

## 后端（`backend/app/api/v1/agents.py` meta 区段）

新增端点 `POST /api/v1/agents/meta-agent/feedback`：

```python
class MetaFeedbackRequest(BaseModel):
    session_id: Optional[str] = Field(None, max_length=64)
    message_id: Optional[str] = Field(None, max_length=64)
    rating: Optional[str] = Field(None, pattern="^(up|down)$")  # None=取消评级事件
    text: Optional[str] = Field(None, max_length=2000)
    question: Optional[str] = Field(None, max_length=1000)
    answer: Optional[str] = Field(None, max_length=2000)

_FEEDBACK_PATH = Path(__file__).resolve().parents[3] / ".runtime" / "meta_agent_feedback.jsonl"
```

- 处理：组装 `{"ts": UTC ISO8601, session_id, message_id, rating, text, question, answer}` 一行 JSON（`ensure_ascii=False`）追加到 `_FEEDBACK_PATH`（父目录 `mkdir(parents=True, exist_ok=True)`；同步文件写可接受，单行小文件）；返回 `{"success": true}`。追加式日志即打标数据集：同 message_id 多条事件以最后一条为准（下游聚合时取 ts 最大）。
- 顶部 import 仅加 `timezone` 到既有 datetime 导入行 + meta 区段加 `from pathlib import Path`；handler 从模块全局读 `_FEEDBACK_PATH`（便于测试 monkeypatch）。

## 前端（`frontend/src/components/GlobalAgentDrawer.tsx`）

### 数据

`UiMessage.feedback?: { rating: 'up' | 'down' | null; text?: string; submittedAt?: number }`，随 v2 sessions 落盘自动持久化；`restoreMessages` 消毒：feedback 非对象或 rating 不在 up/down/null 则丢弃该字段。消息渲染 map 改带索引（`messages.map((message, msgIdx) => …)`，其余不变）。

### 操作条（每条已完成助手消息，渲染于 duration 行之后）

显示条件：`role==='assistant' && !message.streaming && (content 非空 || segments 非空)`。一行 flex：左侧耗时文本沿用现 duration 行；本行新增 `mt-1 flex items-center gap-1`：

- 复制（lucide `Copy`，点击后 1.5s 内切 `Check`+「已复制」）：纯文本 = `messageSegments(message)` 中 text 段以 `\n` 拼接（segments 缺失走 `content`），`navigator.clipboard.writeText`，失败 try/catch 吞掉（不弹错）。
- 重试（lucide `RotateCcw`，仅当该消息为当前会话最后一条且非发送中）：找其前最近的用户消息，`setMessages(prev => prev.slice(0, uIdx))` 截断（去掉该用户轮及其后全部），再 `void send(userText)` 走既有外层 send 重新生成。
-  spacer `flex-1` 后点赞（`ThumbsUp`）/点踩（`ThumbsDown`）切换按钮：已选状态用 `fill="currentColor"` + accent 色；aria-labels「点赞/点踩/取消点赞…」双语。

### 反馈交互与上报

组件级状态：`feedbackEditorMsgId: string | null`、`feedbackDraft: string`（单例编辑器，一次只开一条）。

- 点赞/点踩（未选或切换）：本地置 `feedback.rating`（保留既有 text/submittedAt 不动），打开编辑器（draft 初始化为既有 text 或空），立即上报一条事件（rating、text=`null`）。
- 点已选的同向按钮：取消评级（rating 置 null、关闭编辑器），上报 rating=`null` 事件。
- 编辑器（操作条下方展开）：textarea 两行、maxLength 2000、placeholder「补充你的反馈（可选），将提交后台标记…」；按钮「提交反馈」→ 上报 {rating, text:draft} 并本地置 `feedback={rating, text:draft, submittedAt: Date.now()}` 关闭编辑器；「收起」关闭不清空已存评级。已提交文本后再次点同向按钮不重复打开编辑器（仅切换取消打开）。切换会话/新建时关闭编辑器（state 复位）。
- 上报 helper `submitFeedback(message, rating, text?)`：payload `{session_id: currentSession.id, message_id: message.id, rating, text: text ?? null, question: <前一条用户消息 content 截1000> ?? null, answer: <纯文本截2000>}`，`fetch` POST `${API_BASE_URL}/agents/meta-agent/feedback`，失败仅 console.error 不回滚本地状态。session_id 从 storeRef 读当前会话（上报时机保证仍在该会话）。

## AC

后端（新增 `backend/tests/test_meta_agent_feedback.py`，TestClient + monkeypatch `_FEEDBACK_PATH` 到 tmp_path）：up 带文本落一行且字段齐全（ts/session/message/question/answer）、rating 非法 422、text 超长 422、rating=null 取消事件可落。
前端：`npx tsc --noEmit` 总数维持 51 基线（本文件仅既有 2 处、不新增）；`npx vite build` 成功。

实机（主智能体）：问一个问题 → 操作条出现（复制点击有已复制反馈；最后一轮有重试）→ 点赞开编辑器、填文本提交 → 后端 JSONL 出现对应记录 → 刷新页面点赞态仍高亮 → 再次点同向取消评级 → 点踩同样可切换 → 重试按钮能重新生成一轮回答。

## In / Out of scope

In：`agents.py` 反馈端点两处（模型+端点+2行import）、`GlobalAgentDrawer.tsx` 操作条/编辑器/上报/重试、`test_meta_agent_feedback.py`、本计划。
Out：采样率/自动打标策略、反馈管理后台页面、服务端会话存储、`ToolCallCard` 与流式逻辑改动。
