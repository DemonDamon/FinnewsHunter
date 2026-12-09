# FinnewsHunter Code Deep Research Workflow

按顺序执行。每完成一个阶段就更新 `meta.md`。

## Status semantics

- `[ ]` 未做。最终交付时不允许留下。
- `[x]` 已完成，并有证据或产物。
- `[-]` 不适用或跳过。同一行写上原因。
- `[!]` 阻塞。停下所有依赖它的阶段并报告。

```markdown
## Research Status
- [ ] S0 Scope, workspace, and tool availability confirmed
- [ ] S1 Upstream cloned and commit SHA locked
- [ ] S2 FinnewsHunter baseline verified
- [ ] S3 Upstream execution path verified from local source
- [ ] S4 Applicable DeepWiki and extra URL sources processed
- [ ] S5 Candidate claims cross-checked against source
- [ ] S6 Gap analysis and verdict derived
- [ ] S7 Proposal and evaluation gates written
- [ ] S8 Final quality gates passed
```

S8 只在复核完 S0–S7 之后勾选。它不是自己的输入。

## S0 — Scope, workspace, tools

解析 GitHub URL 和可选的额外 URL。`repo_name` 取 URL 最后一段：去掉 `/` 和 `.git`，保留大小写，把字母、数字、`.`、`_`、`-` 以外的字符换成 `-`。

用户没写时用这些默认值，并记在 `Assumptions`：

- 只调研，不改 FinnewsHunter 实现。
- 优先零新依赖。
- 可维护性、控制权和回归安全优先于延迟和成本。
- 只分析与用户目标相关的模块。
- 不打开 research-v1.1 契约修订。

只有缺失选择会改变产品方向、允许的依赖或是否修订契约时，才问一个聚焦问题。

工作区根目录必须有 `backend/app/`。不要求存在 `agenticx/`。创建 `researches/codedeepresearch/<repo_name>/` 和 `meta.md`。

调用 MCP 前先发现 server/tool schema：

- DeepWiki：架构和设计理由。
- GitHub MCP：issue、PR、commit、远端文件样本。只用读工具。
- ZRead：可选的 tree/read/search 加速。

发现不到就标该 MCP 不可用，不要猜工具名。同一类 MCP 失败最多用修正后的参数重试一次。

## S1 — Lock upstream source

目标目录：`researches/codedeepresearch/<repo_name>/upstream/`。

- 新 clone：浅克隆。记录 remote、branch/tag、SHA、license、语言、是否 monorepo。
- 已有 clone：核对 remote、SHA 和工作区是否干净。remote 与 SHA 都匹配且干净时，不 pull，直接复用。
- remote 不对，或本地有修改：标阻塞并询问用户。不要 reset、clean 或覆盖。
- clone 失败：S1 标 `[!]`，停止正常流程，不产出 Gap、Proposal 或结论。

已有调研产物：

- SHA 相同：原地更新，保留 Evidence ID。
- SHA 不同：先把旧 Markdown 归档到 `archive/<old-sha>/`，再写当前证据。移动可能影响未提交工作时，先问用户。
- 旧 SHA 无法确定：停止，不要覆盖。

## S2 — Verify FinnewsHunter baseline

读 [BASELINE.md](BASELINE.md)，只选与用户目标共享职责的表面，再读对应实现。

最低证据：

1. 相关契约、port 或架构文档。
2. 对应实现文件和 symbol。

在 Gap 报告里建 `FinnewsHunter Evidence` 表：能力、路径、symbol、当前行为。记录搜索过的路径和搜索词。只写「在已检查范围内没有找到」。

legacy-news 与 research 分开记录。一边的缺口不能写成另一边的缺口。

只有机制落在 AGX runtime 上时，才按 BASELINE 的 dependency 表面记录 pin，以及可选兄弟检出的 SHA。那个检出不是本仓库 baseline。

## S3 — Verify upstream source

上游事实以本地 Read/Glob/Grep 为准。Shell 只用于 git、隔离环境、示例和测试，不用于一般读文件。

至少覆盖六类证据：

1. 公开入口或 API。
2. 核心抽象。
3. 主执行路径实现。
4. 错误与回退。
5. 扩展点。
6. 相关测试或示例。

每个候选机制都要定位，或明确写下没找到：

- API 或配置入口。
- 核心执行函数。
- 状态或数据模型。
- 失败处理。
- 测试或示例。

运行验证：

- 默认 `runtime_validation = static_only`。
- 不安装全局依赖，不跑任意安装脚本，不用 sudo，不初始化付费或破坏性服务。
- 不在本仓库执行 Compose、迁移、清库、付费模型或真实金融数据请求。
- 用户批准的上游试跑必须留在 `upstream/` 的隔离环境里。单次首次运行最长五分钟。
- 缺凭据或服务时保持静态核对，并记录 `static_only` 或 `blocked_or_timeout`。

创建：

- `<repo_name>_source_notes.md`
- `<repo_name>_code_index.md`

每条影响决策的主张都要有 Evidence ID：

```markdown
| Evidence ID | Claim | Source type | Exact location | SHA/number | Confidence |
|-------------|-------|-------------|----------------|------------|------------|
| E-001 | ... | local-source | SHA + path:lines + symbol | ... | high |
```

置信度：

- `high`：锁定的本地源码证明了实现。issue/PR 只有在证明维护者意图或历史时才能是 high。
- `medium`：官方文档加上部分本地源码支持。
- `low`：DeepWiki、博客或推断，没有直接实现证明。

P0/P1 的实现主张必须是 `local-source high`。

代码索引要包含工具可用性、2–3 层核心树、实际读过的文件、带行号范围的关键 symbol、搜索词，以及拿到的高信号 issue/PR。

主执行路径如果用图才能看清，用 Mermaid。不要用 ASCII 流程图。

## S4 — Process external sources

DeepWiki 可用时，每个主题只问一个问题：

1. 架构与数据流。
2. 扩展机制。
3. 可靠性。
4. 性能与成本。
5. 设计取舍与限制。
6. 与 BASELINE 不变量的契合点：ResearchRun 权威、冻结快照、许可、十进制行情、五个公开 MCP 工具。

只在矛盾或关键缺口上追问。每条回答标 `verified`、`partially_verified` 或 `unverified`，并挂 Evidence ID。未核实主张不能进入 P0/P1。

每个额外 URL 在 `sources/` 下存一份 Markdown，写明作者或机构、证据质量和与锁定源码是否一致。在 `meta.md` 记录每条来源的状态。没有适用来源时，S4 标 `[-]` 并写原因。

## S5 — Cross-check

在 source notes 里建表：

```markdown
| Claim | Evidence | Result (yes/no/partial) | Corrected wording |
|-------|----------|-------------------------|-------------------|
```

覆盖每个候选机制，不只覆盖好核实的主张。冲突时的优先级：

`锁定的本地源码 > 同一 SHA 的官方 issue/PR > 官方文档 > DeepWiki > 第三方文章`。

issue/PR 证明意图和历史，不证明当前实现。没有外部来源时，仍要复核每条候选主张，并把 S5 标 `[x]`，注明 `local-only; no external claims`。

## S6 — Gap analysis and verdict

每个候选都用 TEMPLATES.md 的 Gap 模板。

`User problem` 必须来自用户原话、本仓库已有故障、用户指出的既有需求，或可复现实验。否则写 `unvalidated hypothesis`，优先级最高 P2。

P0 必须同时满足：

- 真实用户问题。
- 上游证据是 `local-source high`。
- 已检查范围内有代码级缺口。
- 两周内有可验证的收口路径。
- `Invariant impact` 为 `none`。
- 不新增或修改公开 MCP 工具、C1 DTO 字段或生成 schema。
- 不把模型输出、fixture、向量 payload 或 live refresh 变成生产证据。
- 不用 AGX session、Celery result 或模型终态事件替换 `ResearchRun`。

唯一落地方式是修订契约时：`Decision` 为 P2，`Actual gap` 写明 `needs explicit contract revision`。它不能支撑 `ADOPT`。

然后机械得出结论：

- 有合法 P0 → `ADOPT`。
- 没有 P0，但有至少一条有证据且用户问题已证实的 P1 → `SELECTIVE_ADOPT`。
- 只剩 P2、NO-GAP 或价值未证实 → `DO_NOT_ADOPT`。

## S7 — Proposal and next steps

只用 TEMPLATES.md 里的一个 Proposal 模板。

- `ADOPT` / `SELECTIVE_ADOPT`：用实施导向模板，必须有评估节。
- `DO_NOT_ADOPT`：用拒绝采纳模板。不要编 PoC/MVP。

用户没有另外要求实施时，不创建 `.cursor/plans/`，也不开实现任务。

Proposal 最后一节固定为「下一步规划调整」，并在最终回复里摘要这一节。

## S8 — Quality gate

全部通过才算完成：

- `upstream/` 存在，`meta.md` 有锁定 SHA。
- S0–S7 都是 `[x]` 或正当的 `[-]`，没有 `[ ]` 或 `[!]`。
- 六类上游证据都查过。
- Gap/Proposal 里的 Evidence ID 都能回到精确源码位置。
- 代码索引写了 local、GitHub、ZRead 的来源。
- 每个候选都做过交叉核对。
- 写了 FinnewsHunter 的检查路径、搜索词和未检查表面。
- 每条 P0/P1 都有 Gap ID、验收证据、范围边界，且 `Invariant impact` 为 `none`。
- 结论与 Gap 优先级一致。
- 没跑的示例、没拿到的 issue/PR、没核实的机制都写明了。
- ZRead 失败没有被当成源码研究不完整。
- 研究没有改本仓库生产代码、契约或 plan。

先修掉失败项，再把 S8 标 `[x]`。不要先声称完成。
