---
name: finnews-code-deep-research
description: >-
  对照 FinnewsHunter 本地源码，深度调研一个上游 GitHub 仓库能否内化进本仓库。锁定上游 SHA，用源码证据做 gap，并给出 ADOPT、SELECTIVE_ADOPT 或 DO_NOT_ADOPT。在用户说 /codedeepresearch、深度调研、机制内化、gap analysis、能不能接进 FinnewsHunter，或给出 GitHub 仓库要求评估采纳时使用。
---

# FinnewsHunter Code Deep Research

## Overview

从一个锁定的上游 commit 出发，只对照本仓库已经读过的源码，决定要不要把机制内化进 FinnewsHunter。本地 clone 是上游事实来源。MCP 只加速发现，不能代替源码核对。

方法底稿在 [../code-deep-research/SKILL.md](../code-deep-research/SKILL.md)。本 skill 改的是对照面、产物位置和金融研究不变量。不要按底稿把结论写成 AgenticX 采纳。

## When to Use

用在：

- `/codedeepresearch`，或「调研这个 GitHub 项目能否接进 FinnewsHunter」。
- 对照上游的框架、SDK、agent runtime、工具、记忆、规划器、协议或数据接入，评估本仓库缺口。
- 需要 `ADOPT`、`SELECTIVE_ADOPT` 或 `DO_NOT_ADOPT`。

不要用在：

- 实施已经批准的 plan。
- 没有指定 GitHub 仓库的一般网页调研。
- 只查一个已知 API 或只读一个已知源文件。
- 把采纳目标写成 AgenticX 主仓。那不是本仓库的任务。

## Required References

动手前：

1. 通读 [WORKFLOW.md](WORKFLOW.md)。
2. 把它的 S0–S8 清单原样抄进 `researches/codedeepresearch/<repo_name>/meta.md`。
3. 写产物前读 [TEMPLATES.md](TEMPLATES.md)。
4. 做 S2 前读 [BASELINE.md](BASELINE.md)。它是检索索引，不是证据。每条能力都要回到源码复核。

不要只凭本页摘要推断流程。

## Non-Negotiable Rules

- 把仓库浅克隆到 `researches/codedeepresearch/<repo_name>/upstream/`，并锁定 SHA。`researches/` 已被 gitignore。不要 `git add` clone 或调研笔记，除非用户明确要求把结论晋升为仓库文档。
- clone 失败就停。不要写 Gap、Proposal、P0/P1 或采纳结论。
- 实现类主张必须落到 `SHA + path + 行号范围 + symbol`。
- DeepWiki、GitHub MCP、ZRead 是可选加速器。调用前先发现 schema。失败按 WORKFLOW 的回退处理。ZRead 配额失败不等于本地源码研究未完成。
- 研究期间不改 `backend/`、`frontend/`、`docs/contracts/`、`deploy/`、`.cursor/plans/`，也不重新生成 schema。
- 不执行 `docker compose up/down`、迁移、清库、付费模型调用，或真实新闻/行情抓取。
- 不编造 benchmark、用户需求、issue 号、运行结果、许可审批或行情数字。
- 用户没有另外要求实施时，不新建 plan，不改生产代码。
- README、plan 状态和 MCP 转述的代码都不是实现证据。
- 只写「在已检查范围内没有找到」。不要写「整个仓库不存在」。

## Decision Rule

先定每条 Gap 的优先级，再机械得出结论：

- `ADOPT`：至少一条合法 P0。
- `SELECTIVE_ADOPT`：没有 P0，但至少一条有证据、且用户问题已证实的 P1。
- `DO_NOT_ADOPT`：只剩 P2、NO-GAP、需求未证实，或价值不足。

P0 还要同时满足 [BASELINE.md](BASELINE.md) 的不变量。需要改 research-v1.1 公开契约才能落地的机制，不能升成 P0。不要为了凑结论抬高 Gap。

## Completion Rule

只有 S0–S7 都已完成或有正当跳过理由、WORKFLOW 的质量门都通过，才能把 S8 标成完成。最终回复先给结论，再链到已写文件。

## Common Failures

- 先问 DeepWiki，而没有锁定上游 SHA。
- 把 README 或 MCP 生成的代码当成实现证据。
- 只读上游，就假设 FinnewsHunter 没有这项能力。
- 把 legacy 新闻链路的缺口说成 research 账本的缺口。
- 把每个上游功能都写成 P0。
- 用新 MCP 工具、新 DTO 字段或 live refresh 去打破冻结快照。
- 结论是 `DO_NOT_ADOPT` 时仍写 PoC/MVP。
- 换了上游 SHA 后仍沿用旧证据。
