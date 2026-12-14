<p align="right"><a href="README_zn.md">简体中文</a> · English</p>

<p align="center">
  <img src="assets/images/finnewshunter.svg" alt="FinnewsHunter" width="100%">
</p>

# FinnewsHunter | Chinese A-share research from financial news

**How did the market react to a headline? What might the bulls and bears each be missing?**

FinnewsHunter is an open-source research workspace built on [AgenticX](https://github.com/DemonDamon/AgenticX). Ask the global assistant to find coverage of a company, check price and volume on its chart, then have two analysts make opposing cases from the same material. Expand the tool history to see what the assistant looked up, or open a news item to check the original source.

[Quick start](#quick-start) · [Research a stock](#research-a-stock) · [Analysis modes](#analysis-modes) · [Architecture](#architecture) · [Development and operations](#development-and-operations)

## Quick start

Run these commands from the repository root with Docker and Docker Compose installed. The assistant, sentiment analysis and debates also need a working model provider.

```bash
# Keep any existing configuration
test -f backend/.env || cp backend/env.example backend/.env
# For the default Bailian provider, set DASHSCOPE_API_KEY in backend/.env before starting
docker compose -f deploy/docker-compose.yml up -d --build
```

Open the [workspace](http://localhost:3000) · [API docs](http://localhost:8000/docs) · [Health check](http://localhost:8000/health)

In [Settings](http://localhost:3000/settings), open **Model Providers**, test the connection and save a default model. Choose a built-in provider, start from a template or add an OpenAI-compatible endpoint with its base URL and any required key. If the endpoint supports `/models`, fetch the list and add the models you need. See [backend/env.example](backend/env.example) for built-in provider settings.

## Research a stock

Open the **global assistant** at the bottom right of any page. Try this question about Kweichow Moutai:

> How many articles about Kweichow Moutai (600519) are in the database from the last 7 days? List the titles, sources and publication times of the 3 most recent ones.

1. **Check the coverage.** Expand the tool history to see the scope of the query. Counts only include articles already in the database. If coverage is sparse, choose **Crawl more news**, review the ticker and time window, then confirm. Track progress in [Tasks](http://localhost:3000/tasks).
2. **Compare price and volume.** Open the [stock chart](http://localhost:3000/stock/SH600519#kline) from the reply or choose **Pull price & volume**. The first choice is Tencent for daily bars and Sina for intraday bars. Both use AkShare as a fallback. When no bars are available, the chart API returns an empty array instead of synthetic prices.
3. **Challenge the argument.** Open **Agent Debate** in the stock page header and choose **Parallel**. After both analysts finish, try asking: **“@bear What evidence would change your view?”**

The [news feed](http://localhost:3000/news) supports source and sentiment filters, title and body search, batch analysis and links to original articles. The assistant runs lookups directly. It asks for confirmation before launching a crawl, running sentiment analysis or starting a quick stock analysis.

### Pick up where you left off

- **Session history** stays in the current browser. Search titles or message text to reopen a conversation. Follow-ups include summaries of recent tool results. Text and tool calls appear in execution order as the reply streams, with an expandable trace when it finishes.
- **Queue and stop:** press Enter while the assistant is replying to queue a follow-up. It goes out when the reply finishes normally. Stopping generation keeps queued messages unsent.
- **Copy, retry and feedback:** copy an answer, retry the last turn or rate a reply with an optional note. Feedback sends session identifiers and excerpts of the question and answer to the backend. Keep sensitive information out of feedback.

## Analysis modes

![Quick analysis uses one analyst. In parallel analysis and live debate, the investment manager summarizes both cases.](assets/images/analysis-modes-en.svg)

Use **Quick** for a first pass. **Parallel** streams the bull and bear cases concurrently, then the investment manager weighs both arguments. **Live debate** lets the two sides respond to each other over multiple rounds. Type `@` to direct a follow-up to the bull, bear or investment manager.

## Architecture

![React connects to the assistant, stock research and news collection through FastAPI. Market feeds and stored articles supply the research data.](assets/images/architecture-en.svg)

The diagram shows the main paths in the default workspace (`APP_MODE=legacy`). The assistant and debate endpoints stream updates over Server-Sent Events (SSE). Milvus supports vector search and Neo4j stores graph data. Neither supplies live market prices.

- [Global assistant](backend/app/meta_agent/): tool registry, execution loop and stock follow-ups. The [drawer](frontend/src/components/GlobalAgentDrawer.tsx) handles sessions, queues and feedback.
- [Agent endpoints](backend/app/api/v1/agents.py): chat, debates, follow-ups and history. The [market data service](backend/app/services/stock_data_service.py) retrieves daily and intraday bars.
- [External agents](skills/finnews-platform/SKILL.md): the platform MCP server shares tool definitions with the assistant. `/api/v1/mcp-platform` mounts only in separate research mode with research enabled, identity verification and allowed hosts and origins configured. Research mode does not load the regular workspace routes. See the [application entry point](backend/app/main.py) and [research contracts](docs/contracts/research-v1.1/README.md).

## Development and operations

### Local development with hot reload

Use this **instead of** the full Compose stack to avoid port conflicts. Install Python 3.11+, Node.js 20.19+ (20.x) or 22.12+, npm and Docker Compose. The scripts install the [backend dependencies](backend/requirements.txt), including AgenticX, and the frontend dependencies. Docker runs the data services, Celery worker and Beat. The API and frontend run on the host.

```bash
bash scripts/dev-prepare.sh     # First run; review backend/.env afterwards
bash scripts/dev-up.sh          # Start services
bash scripts/dev-status.sh      # Check status
```

`bash scripts/dev-down.sh` stops only the local processes. Add `--all` to stop the development containers as well, keeping data volumes. See the [local development guide](docs/DEV-START.md) (Chinese) for backup, migration and restore instructions.

### Check data and services

```bash
curl -fsS http://localhost:8000/health
curl -fsS 'http://localhost:8000/api/v1/news/latest?limit=5'
curl -fsS 'http://localhost:8000/api/v1/stocks/SH600519/kline?period=daily&limit=30'
curl -fsS http://localhost:8000/api/v1/llm/config
```

The web route is `/stock/:code`, while the market data API uses `/api/v1/stocks/`. A healthy process does not guarantee that news has arrived or that market data and model providers are reachable.

- **Empty feed:** check task status, then verify that Beat schedules jobs and the worker receives them. For local development, substitute `deploy/docker-compose.dev.yml` in the commands below.
- **Empty chart:** check the ticker and interval with the chart endpoint above, then verify that the backend can reach the corresponding market data provider.
- **No model response:** check connectivity, the default model and the base URL under **Model Providers**. If the backend runs in a container, the endpoint must be reachable from that container.

```bash
docker compose -f deploy/docker-compose.yml ps
docker compose -f deploy/docker-compose.yml logs --tail=100 celery-beat celery-worker
```

## License

[Apache License 2.0](LICENSE) · [Star history](https://star-history.com/#DemonDamon/FinnewsHunter&Date)

For research only. Coverage can be incomplete, prices delayed and model interpretations wrong. Check the original sources. The analysis is not investment advice.
