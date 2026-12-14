<p align="right">简体中文 · <a href="README.md">English</a></p>

<p align="center">
  <img src="assets/images/finnewshunter.svg" alt="FinnewsHunter" width="100%">
</p>

# FinnewsHunter｜从财经新闻到 A 股研究

**一条新闻传出来，市场怎么走？看多和看空的人，又各自忽略了什么？**

FinnewsHunter 是基于 [AgenticX](https://github.com/DemonDamon/AgenticX) 的开源 A 股研究工具。你可以让全局助手查找报道，打开个股 K 线核对价量，再让多空研究员围绕同一批材料独立分析。展开工具记录可以检查助手查了什么，回到新闻详情可以核对原文。

[快速开始](#快速开始) · [试一次个股研究](#试一次个股研究) · [个股分析模式](#个股分析模式) · [系统架构](#系统架构) · [开发与运维](#开发与运维)

## 快速开始

在仓库根目录执行以下命令。完整部署需要 Docker 和 Docker Compose；使用助手、情感分析和辩论还需要可用的模型服务。

```bash
# 已有 backend/.env 时保留原配置
test -f backend/.env || cp backend/env.example backend/.env
# 如使用默认的百炼服务，先在 backend/.env 中填写 DASHSCOPE_API_KEY
docker compose -f deploy/docker-compose.yml up -d --build
```

打开 [工作台](http://localhost:3000) · [API 文档](http://localhost:8000/docs) · [健康检查](http://localhost:8000/health)

在 [设置](http://localhost:3000/settings) 的「模型服务」中选择供应商、测试连接并保存默认模型。除了内置供应商，也可以从模板添加，或填写自定义 OpenAI 兼容服务的 Base URL 和所需密钥。如果上游支持 `/models`，可以获取列表并按需添加模型。内置服务的环境变量见 [backend/env.example](backend/env.example)。

## 试一次个股研究

从任意页面打开右下角的**全局助手**。以贵州茅台为例：

> 过去 7 天，库里有多少条贵州茅台（600519）的相关新闻？列出最近 3 条的标题、来源和发布时间。

1. **核对报道。** 展开回复中的工具记录，查看查询范围。统计只覆盖已入库的新闻。若结果很少，选择「继续爬取新闻」，核对股票与时间范围后再确认。可在 [任务管理](http://localhost:3000/tasks) 查看进度。
2. **对照走势。** 点击回复下方的 [个股 K 线与分析](http://localhost:3000/stock/SH600519#kline)，或选择「拉取价量并分析」。日线优先取腾讯行情，分钟线优先取新浪行情，两者获取失败时都会尝试 AkShare。没有可用数据时，K 线接口返回空数组，不用模拟价格补齐。
3. **检查分歧。** 在个股页标题栏打开「智能体辩论」，选择「并行分析」。等两方陈述完，试着追问：**“@空方 哪条证据最可能让你改变判断？”**

在 [新闻流](http://localhost:3000/news) 可以按来源和情感筛选、搜索标题和正文、批量分析，或打开详情查看原文。助手会直接执行查询；通过助手发起爬取、情感分析或个股快速分析时，需先确认工具卡片。

### 继续上次的对话

- **历史会话**保存在当前浏览器中，可按标题或正文搜索。追问会带上近期工具结果摘要。流式回复按发生顺序显示文字和工具调用，完成后可展开记录。
- **排队与停止**：生成中按 Enter 可将追问加入队列。当前回复正常结束后自动发送；手动停止会保留队列，不立即发送。
- **复制、重试与反馈**：可以复制回复、重试最后一轮，或点赞、点踩并补充文字。反馈会把会话标识和问答摘录提交到后端，请勿在反馈中填写密钥等敏感信息。

## 个股分析模式

![快速分析由单个分析师完成，并行分析和实时辩论由投资经理汇总多空观点](assets/images/analysis-modes-zh.svg)

**快速分析**适合先了解一只股票。**并行分析**同时流式展示多空两方的观点，投资经理等双方完成后再汇总。**实时辩论**让双方逐轮回应。输入 `@` 可选择要追问的角色，例如多方、空方或投资经理。

## 系统架构

![React 工作台通过 FastAPI 连接全局助手、个股研究和新闻采集，行情与已入库新闻来自不同数据源](assets/images/architecture-zh.svg)

图中是默认工作台（`APP_MODE=legacy`）的主要路径。助手和辩论通过 SSE 推送增量内容。新闻向量检索使用 Milvus，知识图谱使用 Neo4j；两者不等同于实时行情源。

- [全局助手](backend/app/meta_agent/)：工具注册、调用循环和个股后续操作。[前端抽屉](frontend/src/components/GlobalAgentDrawer.tsx) 管理会话、队列和反馈。
- [智能体接口](backend/app/api/v1/agents.py)：对话、辩论、追问与历史记录。[行情服务](backend/app/services/stock_data_service.py) 负责不同周期的 K 线。
- [外部智能体接入](skills/finnews-platform/SKILL.md)：平台 MCP 与内置助手共用工具定义。`/api/v1/mcp-platform` 仅在独立的研究模式中按条件挂载，需要启用研究功能、配置身份校验和允许的主机与来源。研究模式不加载常规工作台路由，详见 [应用入口](backend/app/main.py) 和 [研究契约](docs/contracts/research-v1.1/README.md)。

## 开发与运维

### 本地热更新

与完整部署二选一，避免占用相同端口。准备 Python 3.11+、Node.js（20.x 至少 20.19，或 22.12 及以上）、npm 和 Docker Compose。脚本会安装 [后端依赖](backend/requirements.txt)（含 AgenticX）和前端依赖。中间件、Celery Worker 和 Beat 运行在 Docker 中，API 和前端运行在本机。

```bash
bash scripts/dev-prepare.sh     # 首次准备，完成后检查 backend/.env
bash scripts/dev-up.sh          # 启动
bash scripts/dev-status.sh      # 查看状态
```

`bash scripts/dev-down.sh` 只停止本机进程；加 `--all` 会同时停止开发容器，保留数据卷。备份、迁移与恢复见 [本地开发指南](docs/DEV-START.md)。

### 检查数据与服务

```bash
curl -fsS http://localhost:8000/health
curl -fsS 'http://localhost:8000/api/v1/news/latest?limit=5'
curl -fsS 'http://localhost:8000/api/v1/stocks/SH600519/kline?period=daily&limit=30'
curl -fsS http://localhost:8000/api/v1/llm/config
```

网页路径是 `/stock/:code`，行情 API 的前缀是 `/api/v1/stocks/`。服务健康不代表已经采集到新闻，也不代表行情源或模型可用。

- **没有新闻**：先查任务状态，再检查 Beat 是否调度、Worker 是否收到任务。开发环境请把下面的文件名换成 `deploy/docker-compose.dev.yml`。
- **没有 K 线**：用上面的接口单独检查证券代码和周期，确认后端可访问对应行情源。
- **模型无响应**：在「模型服务」检查连接、默认模型和 Base URL。若服务运行在容器里，请确认该地址从容器内也能访问。

```bash
docker compose -f deploy/docker-compose.yml ps
docker compose -f deploy/docker-compose.yml logs --tail=100 celery-beat celery-worker
```

## 许可证

[Apache License 2.0](LICENSE) · [项目 Star 历史](https://star-history.com/#DemonDamon/FinnewsHunter&Date)

本项目仅供研究。新闻可能不完整，行情可能延迟，模型可能误读材料。请核对原始来源，分析结果不构成投资建议。
