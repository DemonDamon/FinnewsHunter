# FinnewsHunter Code Deep Research Templates

按这些结构写。只省略明确标成 optional 的字段。

## Required artifacts

```text
researches/codedeepresearch/<repo_name>/
├── meta.md
├── upstream/
├── <repo_name>_source_notes.md
├── <repo_name>_code_index.md
├── <repo_name>_deepwiki.md              # 只有 DeepWiki 可用时
├── <repo_name>_finnews_gap_analysis.md
├── <repo_name>_proposal.md
├── <repo_name>_eval_plan.md             # optional；Proposal 里的评估节仍然必填
└── sources/                              # 只有用户给了额外 URL 时
```

`researches/` 被 gitignore。默认不提交 clone 和笔记。

## meta.md

```markdown
# <repo_name> Research Meta

## Research Status
<从 WORKFLOW.md 原样抄入 S0–S8>

## Scope
- User goal:
- Requested depth:
- Constraints:
- Priority:
- Contract revision authorized: no

## Assumptions
- ...

## Upstream
- URL:
- Branch/tag:
- Locked SHA:
- License:
- Main languages:
- Monorepo: yes/no
- Runtime validation: static_only/executed/blocked_or_timeout

## FinnewsHunter baseline
- Workspace:
- Surfaces checked:
- Surfaces not checked:
- AGX pin source:
- AGX checkout SHA: not used / <sha>

## Tool Availability
- DeepWiki: available/skipped/failed — reason
- GitHub MCP: available/skipped/failed — reason
- ZRead: available/skipped/failed — reason
- MCP assist: full/partial/none

## External Source Status
- DeepWiki: completed/skipped/failed
- <extra URL>: completed/skipped/failed
```

## Source notes

```markdown
# <repo_name> Source Notes

## Problem and boundaries
### Solves
### Does not solve

## Runtime validation
- Command:
- Result/exit code:
- If not run, reason:

## Core abstractions
| Name | Responsibility | Exact source location |

## Main execution path
<路径需要图示时用 Mermaid>

## Failure and fallback behavior
| Failure | Handling | Evidence ID |

## Extension points
| Extension | Contract | Evidence ID |

## Evidence
| Evidence ID | Claim | Source type | Exact location | SHA/number | Confidence |

## Cross-check
| Claim | Evidence | Result (yes/no/partial) | Corrected wording |
```

## Code index

```markdown
# <repo_name> Code Index

## Provenance
- local clone SHA:
- GitHub MCP:
- ZRead:

## Core tree
<2–3 层；标出关键包>

## Files actually read
| File | Evidence category | Symbols inspected |

## Key symbols
| Symbol | SHA + path:line-range | Responsibility |

## Search coverage
- Paths:
- Exact symbols:
- Synonyms:
- Protocol/config fields:

## High-signal Issue/PR history
- #<number> <title> — <one-sentence relevance> — <URL>
<!-- 没取到时写 “not retrieved”。 -->
```

## FinnewsHunter evidence

放在 Gap 报告开头：

```markdown
## FinnewsHunter Evidence
| Capability | Surface | Path | Symbol | Current behavior |

## Checked scope
- Surfaces:
- Paths:
- Search terms:
- Not checked:
- Scope limitation: 结论只覆盖上面写明的检查范围。
```

## Gap

```markdown
### G-001 <name>
- User problem: <有证据的问题，或 “unvalidated hypothesis”>
- Surface: research | legacy-news | frontend | dependency
- Upstream evidence: E-xxx
- FinnewsHunter current state: <path + symbol + behavior>
- Actual gap: <具体缺失行为，或 NO-GAP，或 needs explicit contract revision>
- Invariant impact: none | needs contract revision | breaks ledger/evidence/license rule
- Value: high/medium/low
- Cost: high/medium/low
- Regression risk: high/medium/low
- Decision: P0/P1/P2/NO-GAP
- Minimal adoption: <最小机制，或 “no implementation”>
- Scope boundary: <明确排除的相邻工作>
- Acceptance evidence: <backend/tests/research/ 下的现有或拟新增测试、断言点；不要写实盘演示>
```

`Invariant impact` 不是 `none` 时，`Decision` 最高 P2。

## Proposal decision header

```markdown
## Decision
- Verdict: ADOPT | SELECTIVE_ADOPT | DO_NOT_ADOPT
- Why:
  - <Evidence ID / Gap ID + reason；最多 3 条>
- Now: <一个 1–2 周动作，或 “none”>
- Later: <P1/P2，或空>
- Explicitly not doing:
  - ...
```

## Proposal A — ADOPT / SELECTIVE_ADOPT

```markdown
# <repo_name> FinnewsHunter Proposal

<Decision header>

## 1. Background and boundaries
## 2. Verified upstream mechanisms
## 3. Minimal transferable principles and invariants
## 4. FinnewsHunter design
### API/SDK contract
### Modules and data flow
### Algorithms/policies
### Errors and observability
## 5. Integration phases: PoC → MVP → stabilization
## 6. Evaluation: tasks, metrics, regression gates
## 7. Risks and rollback
## 8. 下一步规划调整
```

每个实施项引用一条 Gap ID。`SELECTIVE_ADOPT` 必须列出故意不接的上游模块。

设计节只能落到已检查表面里的现有模块，例如 `ResearchLedger`、`ResearchSnapshotService`、`DeterministicEvidenceAdmission`、`finnews_server` 或对应 legacy provider。不要新开应用、研究控制台、客户端、身份平台或第二套网关。

`API/SDK contract` 必须写「不改 C1 / 五个 MCP 工具 / 四个 HTTP 路径」，或写明这不是 P0，因为需要用户另行授权的契约修订。

评估节至少给出：

- 现有或拟新增的 `backend/tests/research/` 测试文件。
- 要守住的不变量。
- 明确不跑的实盘、付费模型和 Compose 动作。

## Proposal B — DO_NOT_ADOPT

```markdown
# <repo_name> FinnewsHunter Research Decision

<Decision header>

## 1. Background and research boundary
## 2. Reusable upstream knowledge
## 3. FinnewsHunter capability and NO-GAP/P2 findings
## 4. Why not adopt: value, cost, regression risk
## 5. Explicit exclusions: not entering implementation queue
## 6. Re-evaluation triggers
## 7. 下一步规划调整
```

Proposal B 不加 PoC/MVP 阶段。

## Final response

```markdown
结论：<ADOPT / SELECTIVE_ADOPT / DO_NOT_ADOPT + 一句话>

- 关键依据：<Evidence/Gap>
- 当前动作：<一个动作，或 “归档研究，不进入实施队列”>
- 主要产物：<paths>
- 未验证项：<无，或简短列表>
- 不变量：<none，或哪条 Gap 被契约/账本边界挡住>
```
