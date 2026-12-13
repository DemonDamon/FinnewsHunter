# 全局助手升级：多会话历史 + 流式排队 + 工具证据归因

Planned-with: Muse Ember 1.1
Suggested-Impl-Model: Muse Ember 1.1
Author: Damon Li
Plan-Id: 2026-12-13-finnews-meta-sessions-queue
Parent-Plan: .cursor/plans/2026-12-13-finnews-meta-agent-capabilities.plan.md
Status: Verified 2026-12-13（E1 会话切换/头部ID、E2 排队自动续发、E3 停止保留队列、E4 工具证据归因、E5 刷新存活 全部浏览器实测通过；验收附带修复确认点击清空草稿）

## 目标（对齐 Near 助手体验的三个缺口）

1. **会话历史可见可切换**：抽屉顶部无会话标识、无历史列表，刷新后对话「消失」且无法找回。升级为多会话：顶部展示当前会话标题+短 ID，历史面板可搜索/切换/删除/新建。
2. **流式期间可输入排队**：当前输入框 `disabled={sending}`，生成中无法打字。改为输入常可用，流式中发送 = 入队（显示队列芯片），当前轮自然结束后自动续发；生成中有停止按钮。
3. **历史可供归因**：发给模型的 history 只有正文，工具调用证据跨轮丢失，模型无法回答「刚才的数字哪来的」。历史条目附工具证据摘要，后端放宽历史窗口。

## 前端设计（`frontend/src/components/GlobalAgentDrawer.tsx`，唯一主改文件）

### 存储模型 v2（替换 v1 单列表）

```ts
const SESSIONS_KEY = 'fh-global-agent-sessions-v2'
interface QueuedFollowUp { id: string; text: string; createdAt: number }
interface AgentSession {
  id: string; title: string; createdAt: number; updatedAt: number
  messages: UiMessage[]; queued: QueuedFollowUp[]
}
interface DrawerStoreV2 { version: 2; currentId: string; sessions: AgentSession[] }
```

- `makeSessionId()`：`crypto.randomUUID?.()` 回退 `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`。
- `loadDrawerStore()`：解析 v2 校验（sessions 数组非空、currentId 命中否则取第一个）；v2 不存在时读旧 v1（`fh-global-agent-messages-v1`）把消息包成一个会话（标题取首条用户消息前 24 字，缺省「新对话」），保存 v2 后 removeItem(v1)；都失败返回单空会话。
- `saveDrawerStore(store)`：序列化前收敛 —— 会话 ≤20（按 updatedAt 保留最近）、每会话 messages ≤60、queued ≤10、单条 content 截 4000；try/catch 忽略 quota。
- 组件状态：`const [store, setStore] = useState(loadDrawerStore)`；派生 `currentSession`、`messages = currentSession.messages`、`queued = currentSession.queued`；`setMessages` 用 `useCallback<Dispatch<SetStateAction<UiMessage[]>>>` 实现为作用于当前会话的 functional update（保持既有全部调用点签名不变），并在首条用户消息出现时按其前 24 字生成标题、同步 `updatedAt`。`storeRef` 镜像 + effect 落盘（合并原 messagesRef 同步 effect：messagesRef 由派生 messages 在 effect 中赋值）。
- 切换会话/`createSession` 前先 abort 进行中的流并复位 sending（既有 abortRef/sendingRef 机制）；旧流的尾部处理不得写入新会话：`sendNow` 在入口捕获 `ownerSessionId = storeRef.current.currentId`，队列续发仅当当前会话仍是 owner 时进行（见下）。

### 会话操作

- `switchSession(id)`：abort → setStore(currentId=id) → 关历史面板 → 清输入。
- `createSession()`（顶部 + 按钮）：abort → 新建空会话置前并切入 → 清输入（替代旧 handleNewConversation 的「清空当前」语义；旧会话保留在列表）。
- `deleteSession(id)`：abort（若删的是当前且在流式）→ 移除；删当前则切到 updatedAt 最近的会话，删光则自动建一个空会话。
- 标题默认：创建时按当前 lang 取「新对话」/「New session」。

### 头部（含 session ID）

左侧由「全局助手」单行改为两行：标题行 `Bot 图标 + 当前会话标题（truncate, 13px medium）`，副行 `#${id.slice(0, 8)} · {messages.length} 条消息`（在多会话时）/ 英文 `messages`。右侧按钮：历史（lucide `History`，toggle 面板）、新建（`Plus`，常驻）、收起（`X`）。aria-labels 双语。

### 历史面板（抽屉内覆盖层）

消息区容器 `relative`，`showHistory && open` 时绝对覆盖（`absolute inset-0 z-10 bg-[var(--fh-surface)]`）：标题行「历史会话」+关闭；搜索框（图标 `Search`，按标题/正文内容过滤）；列表按 updatedAt 倒序，每项：标题（truncate）、副行（时间 + `#{id8}` + 条数）、当前会话高亮、删除按钮（lucide `Trash2`，阻冒泡）。点击项切换并关面板。无匹配显示空态文案。建议问题点击时关闭面板。

### 输入/排队/停止

- 输入框去掉 `disabled={sending}`；placeholder 发送中切为「输入内容将排队，当前回复完成后自动发送…」。
- 发送按钮：`sending` 时不再是 submit，改渲染停止按钮（lucide `Square`，type=button，点击置 `stoppedByUserRef.current = true` 并 `abortRef.current?.abort()`）；非发送时为既有 submit（`!input.trim()` 才 disabled）。
- 队列芯片行：composer 上方渲染当前会话 queued（每项：文案截断 + `X` icon `X` 移除按钮 + 序号），双语标签「排队中」。
- `send` 重构为两层：内部 `sendNow(text, opts)` = 既有实现（不变语义，入口捕获 ownerSessionId）；外层 `send(text, opts)`：若 `sendingRef.current` 且无 `opts.fromQueue` → 入队当前会话（上限 10，clearInput）并 return；否则 `sendNowRef.current(text, opts)`。`sendNowRef` 用 ref 保存最新 sendNow（useEffect 同步）。三处既有调用（表单提交/建议问题/确认卡）继续调外层 `send`。
- `sendNow` 的 finally 尾部：复位 sending 后，若非用户停止（`stoppedByUserRef`）且当前会话仍是 owner 且该会话 queued 非空 → 摘除队首并 `void sendNowRef.current(nextText)` 自动续发。用户点停止时不自动续发，队列保留可手动删/下一轮发送时继续（下一次 sendNow 自然结束时同样触发续发逻辑）。
- 左下角提示文案发送中切为「Enter 排队 · 点方钮停止」/「Enter to queue · Square to stop」。

### 发给后端的历史（归因）

组装 history 时对 assistant 消息追加工具证据：`content + "\n[工具证据] " + toolCalls.map(t => \`${t.name}${t.summary ? ': ' + t.summary : ''}\`).join('; ') + actionResults.map(r => \`页面动作: ${r.label}\`).join('; ')`，证据后缀总长截 300 字；整体仍 `.slice(-10)` 条、每条截 2200 字。（后端窗口同步放宽见下。）

## 后端设计（`backend/app/api/v1/agents.py` meta 区段，仅两处数字）

- 历史注入：`(history or [])[-10:]` → `[-14:]`；`item.content[:1500]` → `[:2200]`。其余不动。

## 验收

自动：
1. 后端三套件不回归：`tests/test_meta_agent_actions_tolerant.py + test_meta_agent_tools.py + test_meta_agent_write_tools.py` 全过；py_compile。
2. 前端：`npx tsc --noEmit` 总数维持 51 基线（本文件仅既有 2 处、不新增）；`npx vite build` 成功。

实机（主智能体浏览器）：
- E1 新建第二个会话后顶部标题/短 ID 随会话变化；历史面板可见两条会话，搜索/切换/删除可用；切换后消息正确还原。
- E2 流式排队：发问进入流式期间输入框可打字，Enter 后出现队列芯片且不打断当前轮；当前轮完成自动续发排队问题并得到回答。
- E3 停止：流式中点停止按钮，生成中断、输入恢复可用、队列保留不自动续发。
- E4 归因：先问新闻数（工具证据卡），追问「你刚才的数字是哪个工具查的？」模型能指明工具与数字。
- E5 刷新：刷新页面重开抽屉，会话与消息仍在（v2 落盘）。

## In / Out of scope

In：`GlobalAgentDrawer.tsx` 会话/历史/队列/停止/头部改造、history 证据组装、`agents.py` 历史窗口两处数字、相关测试回归。
Out：服务端会话存储（后端仍 stateless，历史由前端携带）、消息编辑/重试/多选、跨设备同步、Near 桌面端代码。
